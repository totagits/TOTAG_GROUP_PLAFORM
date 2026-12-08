import 'dotenv/config';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { z } from 'zod';

const assignment = z.object({
  firstName: z.string().trim().min(1),
  lastName: z.string().trim().min(1),
  sourceRole: z.string().trim().min(1),
  subsidiary: z.enum(['farm', 'merchandise']),
  role: z.enum(['admin', 'manager', 'staff', 'general_manager', 'warehouse_staff', 'sales_team', 'finance_hr']),
}).refine(entry => entry.subsidiary === 'farm' ? ['admin', 'manager', 'staff'].includes(entry.role) : !['admin', 'manager', 'staff'].includes(entry.role));
const roster = z.array(assignment).min(1).max(50).parse(JSON.parse(readFileSync(0, 'utf8')));
const mode = process.argv[2];
if (process.argv.length !== 3 || !['--check', '--apply'].includes(mode)) throw new Error('Pass --check or --apply.');
const url = process.env.DATABASE_URL?.trim();
if (!url) throw new Error('DATABASE_URL is required.');

const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5000 });
await client.connect();
try {
  await client.query('BEGIN');
  await client.query("SET LOCAL lock_timeout = '5s'");
  await client.query('SELECT pg_advisory_xact_lock($1)', [841972135]);

  let created = 0;
  for (const entry of roster) {
    const source = await client.query<{ id: number; first_name: string; last_name: string }>(`
      SELECT id, first_name, last_name
      FROM public.catering_staff
      WHERE lower(trim(first_name)) = lower($1) AND lower(trim(last_name)) = lower($2)
        AND role = $3 AND is_active
        AND password ~ '^[$]2[ab][$](1[0-5])[$][./A-Za-z0-9]{53}$'
    `, [entry.firstName, entry.lastName, entry.sourceRole]);
    if (source.rows.length !== 1) {
      throw new Error(`Expected one active account for ${entry.firstName} ${entry.lastName}.`);
    }
    const person = source.rows[0];
    const current = await client.query<{ role: string; department: string; is_active: boolean }>(`
      SELECT account.role, account.department, account.is_active
      FROM public.operations_identity_links link JOIN public.users account ON account.id = link.user_id
      WHERE link.catering_staff_id = $1 AND link.subsidiary = $2
    `, [person.id, entry.subsidiary]);
    if (current.rows.length) {
      const account = current.rows[0];
      if (account.role !== entry.role || account.department !== entry.subsidiary || !account.is_active) {
        throw new Error(`The existing ${entry.subsidiary} assignment differs for ${entry.firstName} ${entry.lastName}.`);
      }
      continue;
    }

    const account = await client.query<{ id: number }>(`
      INSERT INTO public.users (username, password, first_name, last_name, role, department, is_active)
      VALUES ($1, '!linked-catering-login', $2, $3, $4, $5, true)
      RETURNING id
    `, [`linked-operations-${person.id}-${entry.subsidiary}`, person.first_name.trim(),
      person.last_name.trim(), entry.role, entry.subsidiary]);
    await client.query(`
      INSERT INTO public.operations_identity_links (user_id, catering_staff_id, subsidiary)
      VALUES ($1, $2, $3)
    `, [account.rows[0].id, person.id, entry.subsidiary]);
    created++;
  }
  await client.query(mode === '--apply' ? 'COMMIT' : 'ROLLBACK');
  console.log(`${mode === '--apply' ? 'Applied' : 'Rehearsed'} ${created} new staff assignments across ${roster.length} requested roles.`);
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  await client.end();
}
