import jwt from 'jsonwebtoken';
import { z } from 'zod';

export const ACCESS_ISSUER = 'totag-enterprise-platform';
export const SAAS_AUDIENCE = 'totag-saas-api';
export const CATERING_AUDIENCE = 'totag-catering-api';
const MAX_LIFETIME_SECONDS = 3600;
const MAX_TOKEN_LENGTH = 8192;

function boundedToken(token: string): string {
  if (token.length > MAX_TOKEN_LENGTH) throw new Error('Access identity exceeds token size limit');
  return token;
}

const identifier = z.string().trim().min(1).max(128);
const saasIdentity = z.object({
  userId: identifier, tenantId: identifier, email: z.string().email().max(254),
  firstName: z.string().max(100).optional(), lastName: z.string().max(100).optional(),
  role: z.string().trim().min(1).max(100),
  permissions: z.array(z.string().min(1).max(120)).max(256),
  isTenantAdmin: z.boolean(),
});
const cateringIdentity = z.object({
  staffId: z.number().int().positive(), role: z.string().trim().min(1).max(100),
  username: identifier, firstName: z.string().max(100), lastName: z.string().max(100),
});
export type SaasAccessIdentity = z.infer<typeof saasIdentity>;
export type CateringAccessIdentity = z.infer<typeof cateringIdentity>;

function assertSigningConfiguration(key: string, lifetime: number) {
  if (typeof key !== 'string' || Buffer.byteLength(key, 'utf8') < 32) throw new Error('Signing key unavailable');
  if (!Number.isInteger(lifetime) || lifetime < 60 || lifetime > MAX_LIFETIME_SECONDS) throw new Error('Invalid access-token lifetime');
}

function verify<T extends z.ZodTypeAny>(token: string, key: string, audience: string, purpose: string, schema: T): { identity: z.infer<T>; subject: string; payload: jwt.JwtPayload } | null {
  try {
    assertSigningConfiguration(key, 900);
    if (typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH) return null;
    const decoded = jwt.verify(token, key, { algorithms: ['HS256'], issuer: ACCESS_ISSUER, audience });
    if (typeof decoded === 'string') return null;
    const envelope = z.object({
      iss: z.literal(ACCESS_ISSUER), aud: z.literal(audience), sub: identifier,
      token_use: z.literal(purpose), iat: z.number().int().nonnegative(), exp: z.number().int().positive(),
    }).safeParse(decoded);
    const identity = schema.safeParse(decoded);
    if (!envelope.success || !identity.success) return null;
    const { iat, exp, sub } = envelope.data;
    if (iat > Math.floor(Date.now() / 1000) + 30 || exp <= iat || exp - iat > MAX_LIFETIME_SECONDS) return null;
    return { identity: identity.data, subject: sub, payload: decoded };
  } catch { return null; }
}

export function issueSaasAccessToken(input: SaasAccessIdentity, key: string, lifetime = 900): string {
  assertSigningConfiguration(key, lifetime);
  const identity = saasIdentity.parse(input);
  return boundedToken(jwt.sign({ ...identity, token_use: 'saas_access' }, key, {
    algorithm: 'HS256', issuer: ACCESS_ISSUER, audience: SAAS_AUDIENCE,
    subject: identity.userId, expiresIn: lifetime,
  }));
}
export function verifySaasAccessToken(token: string, key: string): SaasAccessIdentity | null {
  const decoded = verify(token, key, SAAS_AUDIENCE, 'saas_access', saasIdentity);
  return decoded && decoded.subject === decoded.identity.userId ? decoded.identity : null;
}

export function issueCateringAccessToken(input: CateringAccessIdentity, key: string, lifetime = 900): string {
  assertSigningConfiguration(key, lifetime);
  const identity = cateringIdentity.parse(input);
  return boundedToken(jwt.sign({ ...identity, type: 'catering_staff', token_use: 'catering_access' }, key, {
    algorithm: 'HS256', issuer: ACCESS_ISSUER, audience: CATERING_AUDIENCE,
    subject: String(identity.staffId), expiresIn: lifetime,
  }));
}
export function verifyCateringAccessToken(token: string, key: string): CateringAccessIdentity | null {
  const decoded = verify(token, key, CATERING_AUDIENCE, 'catering_access', cateringIdentity);
  return decoded && decoded.subject === String(decoded.identity.staffId) && decoded.payload.type === 'catering_staff'
    ? decoded.identity : null;
}
