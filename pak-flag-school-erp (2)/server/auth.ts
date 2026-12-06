import crypto from 'crypto';
import type {NextFunction, Request, Response} from 'express';
import type {Database} from 'sql.js';
import type {AuthUser, UserRole} from '../src/types/erp';
import {queryOne} from './db';

const TOKEN_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');

export function hashPassword(password: string, existingSalt?: string): {hash: string; salt: string} {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return {hash, salt};
}

export function verifyPassword(password: string, hash: string, salt: string): boolean {
  const computed = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(hash, 'hex');
  if (computed.length !== stored.length) return false;
  return crypto.timingSafeEqual(computed, stored);
}

export function signToken(user: AuthUser): string {
  const payload = {
    sub: user.id,
    username: user.username,
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    linkedStaffId: user.linkedStaffId ?? null,
    linkedStudentId: user.linkedStudentId ?? null,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7, // 7 days
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyToken(token: string): AuthUser | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as {
      sub: number;
      username: string;
      fullName: string;
      email: string;
      role: UserRole;
      linkedStaffId?: number | null;
      linkedStudentId?: number | null;
      exp: number;
    };
    if (Date.now() > payload.exp) return null;
    return {
      id: payload.sub,
      username: payload.username,
      fullName: payload.fullName,
      email: payload.email,
      role: payload.role,
      linkedStaffId: payload.linkedStaffId ?? null,
      linkedStudentId: payload.linkedStudentId ?? null,
    };
  } catch {
    return null;
  }
}

export interface AuthedRequest extends Request {
  authUser?: AuthUser;
}

export function hasAdminClaimed(db: Database): boolean {
  const row = queryOne<{cnt: number}>(db, "SELECT COUNT(*) as cnt FROM users WHERE role = 'admin' AND active = 1");
  return Number(row?.cnt ?? 0) > 0;
}

export function hasEnvAdminPasscode(): boolean {
  return Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({error: 'Authentication required. Please sign in.'});
    return;
  }
  const token = header.slice(7).trim();
  const user = verifyToken(token);
  if (!user) {
    res.status(401).json({error: 'Session expired or invalid token. Please sign in again.'});
    return;
  }
  req.authUser = user;
  next();
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    if (!roles.includes(req.authUser.role)) {
      res.status(403).json({error: 'Insufficient permissions for this operation.'});
      return;
    }
    next();
  };
}
