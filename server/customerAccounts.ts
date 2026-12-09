import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Router, type Express, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { hashPassword, verifyPassword } from './core/passwords';
import { pool } from './db';
import { sendSaaSEmail } from './emailService';
import { rejectOrigin } from './operationsSessions';

const emailInput = z.string().trim().max(254).email().transform(email => email.toLowerCase());
const passwordInput = z.string().min(1).refine(password => Buffer.byteLength(password) <= 72);
const purposeInput = z.enum(['register', 'reset']);
const tokenInput = z.string().trim().regex(/^[A-Za-z0-9_-]{22}$/);
const secure = process.env.NODE_ENV === 'production';
const cookieName = secure ? '__Host-totag-customer' : 'totag-customer';
const cookie = { httpOnly: true, secure, sameSite: 'strict' as const, path: '/' };
const sessionMs = 30 * 24 * 3600 * 1000;
const dummyHash = '$2b$12$' + '.'.repeat(53);
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

type Account = { id: string; email: string; name: string };
export type CustomerMail = typeof sendSaaSEmail;
export const customerAccountsEnabled = () => process.env.TOTAG_CUSTOMER_ACCOUNTS === 'true';
export const quoteBuyerId = (accountId: string) => 'account:' + accountId;

function sessionHash(req: Request) {
  const token = req.get('cookie')?.split(';').map(part => part.trim())
    .find(part => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? digest(token) : null;
}

export async function readCustomerAccount(req: Request): Promise<Account | null> {
  const hash = sessionHash(req);
  if (!hash || !customerAccountsEnabled()) return null;
  const { rows: [account] } = await pool.query<Account>(`SELECT a.id,a.email,a.name
    FROM public.customer_account_sessions s JOIN public.customer_accounts a ON a.id=s.account_id
    WHERE s.token_hash=$1 AND s.expires_at>now()`, [hash]);
  return account ?? null;
}

async function countAttempt(key: string, limit: number, minutes: number) {
  const result = await pool.query(`INSERT INTO public.customer_account_limits AS limits(key,attempts,expires_at)
    VALUES($1,1,now()+$3::int*interval '1 minute')
    ON CONFLICT(key) DO UPDATE SET
      attempts=CASE WHEN limits.expires_at<=now() THEN 1 ELSE limits.attempts+1 END,
      expires_at=CASE WHEN limits.expires_at<=now() THEN excluded.expires_at ELSE limits.expires_at END
    WHERE limits.expires_at<=now() OR limits.attempts<$2
    RETURNING attempts`, [digest(key), limit, minutes]);
  return !!result.rowCount;
}

async function allowed(action: string, email: string, individual: number, total: number, minutes: number) {
  return await countAttempt(action + ':all', total, minutes) &&
    await countAttempt(action + ':' + email, individual, minutes);
}

const parse = <T extends z.ZodTypeAny>(schema: T, req: Request) => schema.strict().safeParse(req.body);
const fail = (res: Response, status: number, error: string) => res.status(status).json({ error });
const wrap = (handler: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => { void handler(req, res).catch(next); };

export function registerCustomerAccounts(app: Express, sendMail: CustomerMail = sendSaaSEmail) {
  const router = Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (rejectOrigin(req, res)) return;
    if (!customerAccountsEnabled() && req.path !== '/session') return fail(res, 404, 'Customer accounts are unavailable.');
    next();
  });

  router.get('/session', wrap(async (req, res) =>
    res.json({ enabled: customerAccountsEnabled(), account: await readCustomerAccount(req) })));

  router.post('/email-code', wrap(async (req, res) => {
    const input = parse(z.object({ email: emailInput, purpose: purposeInput }), req);
    if (!input.success) return fail(res, 400, 'Enter a valid email address.');
    const { email, purpose } = input.data;
    if (!await allowed('customer-email', email, 4, 100, 15)) return fail(res, 429, 'Please wait before requesting another code.');
    const code = randomBytes(16).toString('base64url');
    const codeHash = digest(code);
    const saved = await pool.query(`INSERT INTO public.customer_email_challenges AS challenge(email,purpose,token_hash,expires_at)
      VALUES($1,$2,$3,now()+interval '20 minutes')
      ON CONFLICT(email) DO UPDATE SET purpose=excluded.purpose, token_hash=excluded.token_hash, expires_at=excluded.expires_at
      WHERE challenge.expires_at<=now()+interval '19 minutes'
      RETURNING email`, [email, purpose, codeHash]);
    if (!saved.rowCount) return fail(res, 429, 'Wait one minute before requesting a new code.');
    const sent = await sendMail({
      to: email,
      subject: purpose === 'register' ? 'Verify your TOTAG customer email' : 'Reset your TOTAG customer password',
      htmlContent: `<p>Enter this code in your TOTAG customer form:</p><p><strong>${code}</strong></p>
        <p>This code expires in 20 minutes. If you did not request it, you can disregard this message.</p>`,
    }).catch(() => false);
    if (!sent) {
      await pool.query('DELETE FROM public.customer_email_challenges WHERE email=$1 AND token_hash=$2', [email, codeHash]);
      return fail(res, 503, 'We could not send a verification email. Please try again later.');
    }
    return res.sendStatus(204);
  }));

  router.post('/password', wrap(async (req, res) => {
    const input = parse(z.object({
      email: emailInput, purpose: purposeInput, code: tokenInput, password: passwordInput,
      name: z.string().trim().min(1).max(100).optional(),
    }), req);
    if (!input.success || input.data.password.length < 12 || (input.data.purpose === 'register' && !input.data.name)) {
      return fail(res, 400, 'Check your verification code and use a password with at least 12 characters and at most 72 UTF-8 bytes.');
    }
    const { email, purpose, code, password, name } = input.data;
    if (!await allowed('customer-password', email, 12, 240, 15)) return fail(res, 429, 'Please wait before trying again.');

    const db = await pool.connect();
    const token = randomBytes(32).toString('base64url');
    let committed = false;
    try {
      await db.query('BEGIN');
      const used = await db.query(`DELETE FROM public.customer_email_challenges
        WHERE email=$1 AND purpose=$2 AND token_hash=$3 AND expires_at>now() RETURNING email`, [email, purpose, digest(code)]);
      if (!used.rowCount) return fail(res, 400, 'This code is invalid or expired. Request a new code.');
      const passwordHash = await hashPassword(password);
      const result = purpose === 'register'
        ? await db.query<Account>(`INSERT INTO public.customer_accounts(id,email,name,password_hash)
            VALUES($1,$2,$3,$4) ON CONFLICT(email) DO NOTHING RETURNING id,email,name`,
          [randomUUID(), email, name, passwordHash])
        : await db.query<Account>(`UPDATE public.customer_accounts SET password_hash=$2 WHERE email=$1 RETURNING id,email,name`,
          [email, passwordHash]);
      const account = result.rows[0];
      if (account) {
        if (purpose === 'reset') await db.query('DELETE FROM public.customer_account_sessions WHERE account_id=$1', [account.id]);
        await db.query('DELETE FROM public.customer_account_sessions WHERE token_hash=$1', [sessionHash(req)]);
        await db.query(`INSERT INTO public.customer_account_sessions(token_hash,account_id,expires_at)
          VALUES($1,$2,$3)`, [digest(token), account.id, new Date(Date.now() + sessionMs)]);
      }
      await db.query('COMMIT');
      committed = true;
      if (!account) return fail(res, 409, purpose === 'register'
        ? 'This email already has an account. Sign in or reset your password.'
        : 'No customer account exists for this email. Create an account to continue.');
      res.cookie(cookieName, token, { ...cookie, maxAge: sessionMs });
      return res.json({ account });
    } finally {
      try { if (!committed) await db.query('ROLLBACK'); } finally { db.release(); }
    }
  }));

  router.post('/login', wrap(async (req, res) => {
    const input = parse(z.object({ email: emailInput, password: passwordInput }), req);
    if (!input.success) return fail(res, 400, 'Enter a valid email address and password.');
    const { email, password } = input.data;
    if (!await allowed('customer-login', email, 12, 480, 15)) return fail(res, 429, 'Please wait before trying again.');
    const { rows: [account] } = await pool.query<Account & { password_hash: string }>(
      'SELECT id,email,name,password_hash FROM public.customer_accounts WHERE email=$1', [email]);
    if (!await verifyPassword(password, account?.password_hash ?? dummyHash) || !account) {
      return fail(res, 401, 'The email address or password is incorrect.');
    }

    const token = randomBytes(32).toString('base64url');
    const db = await pool.connect();
    let committed = false;
    try {
      await db.query('BEGIN');
      // Serialize session issuance with password resets and check that authentication is still current.
      const current = await db.query('SELECT id FROM public.customer_accounts WHERE id=$1 AND password_hash=$2 FOR UPDATE',
        [account.id, account.password_hash]);
      if (!current.rowCount) return fail(res, 401, 'The email address or password is incorrect.');
      await db.query('DELETE FROM public.customer_account_sessions WHERE token_hash=$1', [sessionHash(req)]);
      await db.query(`INSERT INTO public.customer_account_sessions(token_hash,account_id,expires_at)
        VALUES($1,$2,$3)`, [digest(token), account.id, new Date(Date.now() + sessionMs)]);
      await db.query('COMMIT');
      committed = true;
      res.cookie(cookieName, token, { ...cookie, maxAge: sessionMs });
      return res.json({ account: { id: account.id, email: account.email, name: account.name } });
    } finally {
      try { if (!committed) await db.query('ROLLBACK'); } finally { db.release(); }
    }
  }));

  router.post('/logout', wrap(async (req, res) => {
    const hash = sessionHash(req);
    if (hash) await pool.query('DELETE FROM public.customer_account_sessions WHERE token_hash=$1', [hash]);
    res.clearCookie(cookieName, cookie);
    return res.sendStatus(204);
  }));

  const base = '/api/tgm/quote-requests/account';
  app.use(base, router);
  app.use(base, (error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(error);
    console.error('Customer account service unavailable', error instanceof Error ? error.name : 'Unknown error');
    fail(res, 503, 'Customer accounts are temporarily unavailable.');
  });
}
