import { getApiUrl } from "./config";
import { z } from 'zod';

const responseSchema = z.object({
  success: z.literal(true),
  token: z.string().min(1),
  user: z.object({
    id: z.number().int().positive(), username: z.string().min(1),
    firstName: z.string(), lastName: z.string(), role: z.string().min(1),
    email: z.string().optional(), phone: z.string().nullable().optional(),
  }),
});

export async function loginCatering(username: string, password: string, request: typeof fetch = fetch) {
  const response = await request(getApiUrl('/api/catering/auth/login'), {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) throw new Error('Sign-in failed');
  const parsed = responseSchema.safeParse(await response.json());
  if (!parsed.success) throw new Error('Sign-in failed');
  return parsed.data;
}
