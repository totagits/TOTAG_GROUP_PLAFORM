import { pool } from './db';
import { customerAccountsEnabled, type CustomerMail } from './customerAccounts';
import { sendSaaSEmail } from './emailService';

export async function deliverQuoteNotification(sendMail: CustomerMail = sendSaaSEmail) {
  const { rows: [notice] } = await pool.query<{
    event_key: string; rfq_id: string; kind: string; email: string; attempts: number;
  }>(`WITH pending AS (
    SELECT event_key FROM public.merchandise_quote_notifications
    WHERE sent_at IS NULL AND next_attempt_at<=now()
    ORDER BY next_attempt_at,event_key LIMIT 1 FOR UPDATE SKIP LOCKED
  ), reserved AS (
    UPDATE public.merchandise_quote_notifications n
    SET attempts=n.attempts+1,next_attempt_at=now()+interval '5 minutes'
    FROM pending WHERE n.event_key=pending.event_key RETURNING n.*
  ) SELECT r.event_key,r.rfq_id,r.kind,r.attempts,a.email
    FROM reserved r JOIN public.customer_accounts a ON a.id=r.account_id`);
  if (!notice) return false;

  const publicOrigin = new URL(process.env.TOTAG_CUSTOMER_PUBLIC_URL || 'https://totaggroup.com');
  if (publicOrigin.protocol !== 'https:') throw new Error('Customer email links require HTTPS.');
  const link = new URL('/general-merchandise', publicOrigin.origin);
  link.searchParams.set('view', 'quotes');
  link.searchParams.set('request', notice.rfq_id);
  const subject = notice.kind === 'reply' ? 'You have a reply from TOTAG Merchandise' : 'Your TOTAG Merchandise quote is ready';
  const sent = await sendMail({
    to: notice.email,
    subject,
    htmlContent: `<p>${subject}.</p><p><a href="${link.href.replaceAll('&', '&amp;')}">Open My Account to view it</a></p>`,
  }).catch(() => false);
  if (sent) {
    await pool.query(`UPDATE public.merchandise_quote_notifications SET sent_at=now()
      WHERE event_key=$1 AND attempts=$2`, [notice.event_key, notice.attempts]);
  } else {
    const delayMinutes = Math.min(360, 5 * 2 ** Math.min(notice.attempts, 7));
    await pool.query(`UPDATE public.merchandise_quote_notifications SET next_attempt_at=now()+$3::int*interval '1 minute'
      WHERE event_key=$1 AND attempts=$2`, [notice.event_key, notice.attempts, delayMinutes]);
  }
  return true;
}

export function startQuoteNotifications() {
  if (!customerAccountsEnabled()) return;
  let running = false;
  let lastCleanup = 0;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      for (let sent = 0; sent < 20; sent++) {
        if (!await deliverQuoteNotification()) break;
      }
      if (Date.now() - lastCleanup >= 3600_000) {
        await pool.query(`DELETE FROM public.customer_email_challenges WHERE expires_at<=now();
          DELETE FROM public.customer_account_limits WHERE expires_at<=now();
          DELETE FROM public.customer_account_sessions WHERE expires_at<=now();
          DELETE FROM public.merchandise_quote_notifications WHERE sent_at<now()-interval '30 days';`);
        lastCleanup = Date.now();
      }
    } catch (error) {
      console.error('Customer account background tasks unavailable', error instanceof Error ? error.name : 'Unknown error');
    } finally {
      running = false;
    }
  };
  setInterval(() => { void run(); }, 30_000).unref();
}
