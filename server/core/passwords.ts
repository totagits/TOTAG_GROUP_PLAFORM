import bcrypt from 'bcrypt';

const MAX_PASSWORD_BYTES = 72;
const bcryptHash = /^\$2[ab]\$(\d{2})\$[./A-Za-z0-9]{53}$/;
function supportedPassword(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && Buffer.byteLength(value, 'utf8') <= MAX_PASSWORD_BYTES;
}
export async function hashPassword(password: unknown): Promise<string> {
  if (!supportedPassword(password)) throw new Error('Password must be non-empty and at most 72 UTF-8 bytes');
  return bcrypt.hash(password, 12);
}
export async function verifyPassword(password: unknown, storedHash: unknown): Promise<boolean> {
  if (!supportedPassword(password) || typeof storedHash !== 'string') return false;
  const match = bcryptHash.exec(storedHash);
  if (!match || Number(match[1]) < 10 || Number(match[1]) > 15) return false;
  try { return await bcrypt.compare(password, storedHash); } catch { return false; }
}
