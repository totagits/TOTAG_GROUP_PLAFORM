import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']),
  DATABASE_URL: z.string().url().refine(value => {
    try {
      const url = new URL(value);
      return ['postgres:', 'postgresql:'].includes(url.protocol) && Boolean(url.hostname && url.pathname.length > 1);
    } catch { return false; }
  }),
  JWT_SECRET: z.string().min(32).refine(value => !/^(dev-secret|totag-enterprise|change-me|replace-me)/i.test(value)),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  HOST: z.enum(['127.0.0.1', '0.0.0.0']).default('127.0.0.1'),
  PUBLIC_BASE_URL: z.string().url().optional(),
});

export function loadRuntimeConfig(env: Record<string, string | undefined>) {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    // Zod issues can contain input values in some versions. Only disclose field names.
    const fields = [...new Set(parsed.error.issues.map(issue => issue.path.join('.')))];
    throw new Error(`Invalid application configuration: ${fields.join(', ')}`);
  }
  return Object.freeze(parsed.data);
}

export function getRuntimeConfig() {
  return loadRuntimeConfig(process.env);
}
