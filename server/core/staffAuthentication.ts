import bcrypt from 'bcrypt';
import { z } from 'zod';

const credentials = z.object({
  username: z.string().trim().min(1).max(128),
  password: z.string().min(1).refine(value => Buffer.byteLength(value, 'utf8') <= 72),
});

export async function authenticateStaff<T extends { password: string; isActive: boolean }>(
  input: unknown,
  findByUsername: (username: string) => Promise<T | undefined>,
): Promise<T | null> {
  const parsed = credentials.safeParse(input);
  if (!parsed.success) return null;
  const staff = await findByUsername(parsed.data.username);
  if (!staff?.isActive || !/^\$2[aby]\$\d{2}\$/.test(staff.password)) return null;
  try {
    return await bcrypt.compare(parsed.data.password, staff.password) ? staff : null;
  } catch { return null; }
}
