export function readBearerToken(header: unknown): string | null {
  if (typeof header !== 'string') return null;
  return /^Bearer ([^\s,]+)$/i.exec(header)?.[1] ?? null;
}
