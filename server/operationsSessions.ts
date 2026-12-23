import { isServiceDirector, serviceUsername } from './services/release.mjs';
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, isNull, lte, or, sql } from 'drizzle-orm';
import type { Express, Request, RequestHandler, Response } from 'express';
import { z } from 'zod';
import { cateringStaff, operationsIdentityLinks, operationsSessions, users } from '@shared/schema';
import { verifyPassword } from './core/passwords';
import { db } from './db';
import { storage } from './storage';

type Subsidiary = 'services' | 'cargo' | 'farm' | 'merchandise';

const farmRoles = ['admin', 'manager', 'staff'];
const merchandiseRoles = [
  'general_manager', 'warehouse_staff', 'delivery_staff', 'sales_team',
  'wholesale_head', 'retail_head', 'inventory_manager', 'logistics_manager', 'finance_hr',
];
const merchandiseTitles: Record<string, string> = {
  general_manager: 'General Manager',
  warehouse_staff: 'Warehouse Staff',
  delivery_staff: 'Delivery Staff',
  sales_team: 'Sales Team',
};
const workspaces = z.enum(['services','cargo','farm', 'merchant', 'tgm']);
const loginInput = z.object({
  username: z.string().trim().min(1).max(128),
  password: z.string().min(1).refine(value => Buffer.byteLength(value, 'utf8') <= 72),
  workspace: workspaces,
});
const loginWindowMs = 5 * 60 * 1000;
const loginAttempts = new Map<string, number>();
let loginWindowStartedAt = Date.now();

function mayTryLogin(username: string) {
  const now = Date.now();
  if (now - loginWindowStartedAt >= loginWindowMs) {
    loginAttempts.clear();
    loginWindowStartedAt = now;
  }
  const key = username.toLowerCase();
  const count = loginAttempts.get(key) ?? 0;
  if (count >= 8 || (count === 0 && loginAttempts.size >= 4096)) return false;
  loginAttempts.set(key, count + 1);
  return true;
}

const sessionLifetime = 8 * 60 * 60 * 1000;
const secureCookie = process.env.NODE_ENV === 'production';
const cookieName = secureCookie ? '__Host-totag-operations' : 'totag-operations';
const cookieOptions = { httpOnly: true, sameSite: 'strict' as const, secure: secureCookie, path: '/' };
const staffFields = {
  id: users.id, username: users.username, firstName: users.firstName, lastName: users.lastName,
  role: users.role, department: users.department, isActive: users.isActive,
};
type Staff = Pick<typeof users.$inferSelect, keyof typeof staffFields>;

function normalize(value: string | null) {
  return value?.trim().toLowerCase().replace(/[\s-]+/g, '_') ?? '';
}

function scopeFor(staff: Staff): Subsidiary | null {
  const department = normalize(staff.department);
  const role = normalize(staff.role);
  if (process.env.SERVICE_PORTAL === 'on' && department === 'services' &&
      ['service_director','service_training','service_digital','service_diaspora'].includes(role)) return 'services';
  if (process.env.CARGO_PARKING_MODE === 'staff' && department === 'cargo' && ['parking_gate','parking_finance','parking_security','parking_owner'].includes(role)) return 'cargo';
  if (['farm', 'totag_farm'].includes(department) && farmRoles.includes(role)) return 'farm';
  if (['tgm', 'merchandise', 'general_merchandise'].includes(department) && merchandiseRoles.includes(role)) {
    return 'merchandise';
  }
  return null;
}

function compatibleWorkspace(staff: Staff, workspace: z.infer<typeof workspaces>) {
  const role = normalize(staff.role);
  const scope = scopeFor(staff);
  if (workspace === 'services') return scope === 'services' || isServiceDirector(staff);
  if (workspace === 'cargo') return scope === 'cargo';
  if (workspace === 'farm') return scope === 'farm';
  if (workspace === 'merchant') return scope === 'merchandise' && Object.hasOwn(merchandiseTitles, role);
  return scope === 'merchandise';
}

function profile(staff: Staff, workspace: z.infer<typeof workspaces>) {
  const role = normalize(staff.role);
  const { id, username, firstName, lastName, department, isActive } = staff;
  return { id, username, firstName, lastName, department, isActive, role: workspace === 'services' && isServiceDirector(staff) ? 'service_director' : workspace === 'merchant' ? merchandiseTitles[role] : role };
}

function tokenHash(req: Request): string | null {
  const cookie = req.get('cookie')?.split(';').map(item => item.trim())
    .find(item => item.startsWith(cookieName + '='));
  const token = cookie?.slice(cookieName.length + 1);
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? digest(token) : null;
}

function digest(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

async function sessionStaff(req: Request): Promise<Staff | null> {
  const hash = tokenHash(req);
  if (!hash) return null;
  const [staff] = await db.select({
    ...staffFields,
    username: sql<string>`coalesce(${cateringStaff.username}, ${users.username})`,
    linkedSubsidiary: operationsIdentityLinks.subsidiary,
  }).from(operationsSessions)
    .innerJoin(users, eq(operationsSessions.userId, users.id))
    .leftJoin(operationsIdentityLinks, eq(operationsIdentityLinks.userId, users.id))
    .leftJoin(cateringStaff, eq(operationsIdentityLinks.cateringStaffId, cateringStaff.id))
    .where(and(
      eq(operationsSessions.tokenHash, hash), gt(operationsSessions.expiresAt, new Date()), eq(users.isActive, true),
      or(isNull(operationsIdentityLinks.userId), eq(cateringStaff.isActive, true)),
    ))
    .limit(1);
  if (!staff || (staff.linkedSubsidiary && staff.linkedSubsidiary !== scopeFor(staff))) return null;
  return staff;
}

async function authenticateOperations(username: string, password: string, workspace: z.infer<typeof workspaces>) {
  if (workspace === 'services') {
    if (process.env.SERVICE_PORTAL !== 'on') return null;
    const staff = await storage.validateLogin(serviceUsername(username), password);
    return staff && compatibleWorkspace(staff, workspace) ? staff : null;
  }
  if (workspace === 'cargo') {
    if (process.env.CARGO_PARKING_MODE !== 'staff') return null;
    const staff = await storage.validateLogin(username, password);
    return staff && compatibleWorkspace(staff, workspace) ? staff : null;
  }
  const subsidiary = workspace === 'farm' ? 'farm' : 'merchandise';
  const [linked] = await db.select({
    ...staffFields, username: cateringStaff.username, sourceActive: cateringStaff.isActive,
    sourceHash: cateringStaff.password,
  }).from(cateringStaff)
    .innerJoin(operationsIdentityLinks, eq(operationsIdentityLinks.cateringStaffId, cateringStaff.id))
    .innerJoin(users, eq(operationsIdentityLinks.userId, users.id))
    .where(and(eq(cateringStaff.username, username), eq(operationsIdentityLinks.subsidiary, subsidiary)))
    .limit(1);
  if (linked) {
    if (!linked.sourceActive || !linked.isActive || !compatibleWorkspace(linked, workspace)) return null;
    return await verifyPassword(password, linked.sourceHash) ? linked : null;
  }
  const staff = await storage.validateLogin(username, password);
  return staff && compatibleWorkspace(staff, workspace) ? staff : null;
}

const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

function sameOrigin(req: Request): boolean {
  const fetchSite = req.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') return false;
  const origin = req.get('origin');
  if (!origin) return true;
  try {
    const url = new URL(origin);
    return url.host === req.get('host') && (secureCookie ? url.protocol === 'https:' : /^https?:$/.test(url.protocol));
  } catch {
    return false;
  }
}

export function rejectOrigin(req: Request, res: Response) {
  if (sameOrigin(req)) return false;
  res.status(403).json({ success: false, message: 'This action must originate in the TOTAG workspace.' });
  return true;
}

function unavailable(res: Response) {
  res.status(503).json({ success: false, message: 'Staff sign-in is temporarily unavailable.' });
}

export function requireOperationsAccess(subsidiary: Subsidiary, roles: string[] = []): RequestHandler {
  return async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!safeMethods.has(req.method) && rejectOrigin(req, res)) return;
    try {
      const staff = await sessionStaff(req);
      if (!staff) {
        res.status(401).json({ success: false, message: 'Sign in with your TOTAG staff account.' });
        return;
      }
      if (subsidiary === 'services' && isServiceDirector(staff) && (!roles.length || roles.includes('service_director'))) {
        res.locals.operationsStaffId = staff.id;
        res.locals.operationsStaffRole = 'service_director';
        return next();
      }
      if (scopeFor(staff) !== subsidiary || (roles.length > 0 && !roles.includes(normalize(staff.role)))) {
        res.status(403).json({ success: false, message: 'Your staff assignment does not allow this action.' });
        return;
      }
      res.locals.operationsStaffId = staff.id;
      res.locals.operationsStaffRole = normalize(staff.role);
      next();
    } catch {
      unavailable(res);
    }
  };
}

export function registerOperationsSessions(app: Express) {
  app.post('/api/auth/login', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (rejectOrigin(req, res)) return;
    const input = loginInput.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ success: false, message: 'Enter your staff username and password.' });
      return;
    }
    try {
      const { username, password, workspace } = input.data;
      if (!mayTryLogin(username)) {
        res.set('Retry-After', '300');
        res.status(429).json({ success: false, message: 'Too many sign-in attempts. Try again in a few minutes.' });
        return;
      }
      const staff = await authenticateOperations(username, password, workspace);
      if (!staff) {
        res.status(401).json({ success: false, message: 'These credentials do not grant access to this workspace.' });
        return;
      }
      loginAttempts.delete(username.toLowerCase());
      const now = new Date();
      const token = randomBytes(32).toString('base64url');
      const previous = tokenHash(req);
      await db.transaction(async tx => {
        await tx.delete(operationsSessions).where(lte(operationsSessions.expiresAt, now));
        if (previous) await tx.delete(operationsSessions).where(eq(operationsSessions.tokenHash, previous));
        await tx.insert(operationsSessions).values({
          tokenHash: digest(token), userId: staff.id, expiresAt: new Date(now.getTime() + sessionLifetime),
        });
      });
      res.cookie(cookieName, token, { ...cookieOptions, maxAge: sessionLifetime });
      res.json({ success: true, user: profile(staff, workspace) });
    } catch {
      unavailable(res);
    }
  });

  app.get('/api/auth/session', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const workspace = workspaces.safeParse(req.query.workspace);
    if (!workspace.success) {
      res.status(400).json({ success: false, message: 'Select a staff workspace.' });
      return;
    }
    try {
      const staff = await sessionStaff(req);
      if (!staff) {
        res.status(401).json({ success: false, message: 'Your staff session has ended.' });
        return;
      }
      if (!compatibleWorkspace(staff, workspace.data)) {
        res.status(403).json({ success: false, message: 'This session belongs to a different workspace.' });
        return;
      }
      res.json({ success: true, user: profile(staff, workspace.data) });
    } catch {
      unavailable(res);
    }
  });

  app.post('/api/auth/logout', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (rejectOrigin(req, res)) return;
    try {
      const hash = tokenHash(req);
      if (hash) await db.delete(operationsSessions).where(eq(operationsSessions.tokenHash, hash));
      res.clearCookie(cookieName, cookieOptions);
      res.json({ success: true });
    } catch {
      unavailable(res);
    }
  });
}
