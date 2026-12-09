import 'dotenv/config';
import pg from 'pg';
import { createRequire } from 'node:module';
import * as schema from '../shared/schema';

const require = createRequire(import.meta.url);
const { generateDrizzleJson, generateMigration } = require('drizzle-kit/api') as typeof import('drizzle-kit/api');

const mode = process.argv[2];
const scope = process.argv[3];
if (process.argv.length > 4 || !['--check', '--apply'].includes(mode) || (scope && scope !== '--operations')) {
  throw new Error('Usage: tsx scripts/prepare-platform-database.ts --check | --apply [--operations]');
}

const url = process.env.DATABASE_URL?.trim();
if (!url) throw new Error('DATABASE_URL is required.');

const desired = generateDrizzleJson(schema);
const operationsTables = [
  'merchandise_rfqs', 'merchandise_rfq_messages', 'merchandise_quote_versions',
  'merchandise_quote_handoffs', 'merchandise_rfq_audit',
  'merchandise_accepted_quotations',
  'merchandise_handoff_activity',
  'merchandise_catalog_details',
  'merchandise_catalog_upload_parts',
  'customer_accounts', 'customer_account_sessions', 'customer_email_challenges',
  'customer_account_limits', 'merchandise_quote_notifications',
  'users', 'operations_sessions', 'operations_identity_links', 'catering_staff',
  'livestock', 'crops', 'equipment', 'tasks', 'activities', 'inventory', 'market_products',
  'market_orders', 'market_order_items', 'products', 'customers', 'orders', 'order_items',
  'payments', 'deliveries', 'blockchain_transactions', 'creditors', 'credit_payments',
  'tgm_wholesale_orders', 'tgm_retail_sales', 'tgm_inventory', 'tgm_suppliers',
  'tgm_deliveries', 'tgm_activity_logs',
];
const selected = new Set<string>();
const tableByName = new Map(Object.values(desired.tables).map(table => [table.name, table]));
function selectTable(name: string) {
  if (selected.has(name)) return;
  const table = tableByName.get(name);
  if (!table) throw new Error(`Unrecognized platform table: ${name}`);
  selected.add(name);
  for (const relation of Object.values(table.foreignKeys)) selectTable(relation.tableTo);
}
for (const name of scope ? operationsTables : tableByName.keys()) selectTable(name);

const statements = await generateMigration(generateDrizzleJson({}), desired);
const plan = statements.map(statement => {
  const sql = statement.trim();
  const create = /^CREATE TABLE "([a-z][a-z0-9_]*)"/i.exec(sql);
  if (create) return { sql, table: create[1], createsTable: true };

  const alter = /^ALTER TABLE "([a-z][a-z0-9_]*)" ADD CONSTRAINT /i.exec(sql);
  const index = /^CREATE (?:UNIQUE )?INDEX "[^"]+" ON "([a-z][a-z0-9_]*)"/i.exec(sql);
  const table = (alter ?? index)?.[1];
  if (!table) throw new Error('Unexpected statement in the generated platform schema.');
  return { sql, table, createsTable: false };
});

const { Client } = pg;
const client = new Client({ connectionString: url, connectionTimeoutMillis: 5000 });
await client.connect();
try {
  await client.query('BEGIN');
  await client.query("SET LOCAL lock_timeout = '5s'");
  await client.query("SET LOCAL statement_timeout = '60s'");
  await client.query('SET LOCAL search_path TO public');
  await client.query('SELECT pg_advisory_xact_lock($1)', [841972135]);

  const existing = await client.query<{ table_name: string; column_name: string }>(`
    SELECT column_info.table_name, column_info.column_name
    FROM information_schema.columns column_info
    JOIN information_schema.tables table_info
      ON table_info.table_schema = column_info.table_schema
      AND table_info.table_name = column_info.table_name
    WHERE column_info.table_schema = 'public' AND table_info.table_type = 'BASE TABLE'
  `);
  const columnsByTable = new Map<string, Set<string>>();
  for (const { table_name, column_name } of existing.rows) {
    const columns = columnsByTable.get(table_name) ?? new Set<string>();
    columns.add(column_name);
    columnsByTable.set(table_name, columns);
  }

  const missing = new Set<string>();
  const incompatible: string[] = [];
  for (const table of Object.values(desired.tables)) {
    if (!selected.has(table.name)) continue;
    const columns = columnsByTable.get(table.name);
    if (!columns) {
      missing.add(table.name);
      continue;
    }
    for (const column of Object.values(table.columns)) {
      if (!columns.has(column.name)) incompatible.push(`${table.name}.${column.name}`);
    }
  }

  if (incompatible.length) {
    throw new Error(`Existing tables need an explicit migration for: ${incompatible.sort().join(', ')}`);
  }

  const generatedTables = new Set(plan.filter(step => step.createsTable).map(step => step.table));
  if ([...missing].some(table => !generatedTables.has(table))) {
    throw new Error('The generated plan omitted a required table.');
  }

  for (const { table, sql } of plan) {
    if (missing.has(table)) await client.query(sql);
  }
  await client.query(mode === '--apply' ? 'COMMIT' : 'ROLLBACK');
  console.log(`${mode === '--apply' ? 'Applied' : 'Validated and rolled back'}: ${missing.size} new platform tables.`);
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  await client.end();
}
