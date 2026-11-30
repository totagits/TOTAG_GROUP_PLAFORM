import type { Request, Response, NextFunction } from 'express';
import { readBearerToken } from './bearer';
import { verifyCateringAccessToken } from './accessTokens';

export interface CateringAuthenticatedRequest extends Request {
  staffUser?: { id: number; role: string; username: string; firstName: string; lastName: string };
}

export function createCateringAuthenticator(key: string) {
  return (req: CateringAuthenticatedRequest, res: Response, next: NextFunction) => {
    const token = readBearerToken(req.headers.authorization);
    const identity = token ? verifyCateringAccessToken(token, key) : null;
    if (!identity) return res.status(401).json({ success: false, error: 'Invalid or missing access token' });
    req.staffUser = {
      id: identity.staffId, role: identity.role, username: identity.username,
      firstName: identity.firstName, lastName: identity.lastName,
    };
    next();
  };
}
