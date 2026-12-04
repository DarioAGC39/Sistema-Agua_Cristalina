import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import type { AuthUser, PermissionKey, UserRole } from '../src/types.js';
import { getDb } from './db.js';

const FALLBACK_EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

async function getSessionSecret(): Promise<string> {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  try {
    const db = await getDb();
    const row = await db.get<{ value: string }>(
      "SELECT value FROM app_config WHERE key = 'session_secret'"
    );
    if (row?.value && row.value.length >= 16) {
      return row.value;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    await db.run(
      "INSERT OR IGNORE INTO app_config (key, value, updated_at) VALUES ('session_secret', ?, datetime('now'))",
      generated
    );
    const saved = await db.get<{ value: string }>(
      "SELECT value FROM app_config WHERE key = 'session_secret'"
    );
    return saved?.value || generated;
  } catch {
    return FALLBACK_EPHEMERAL_SECRET;
  }
}

const TOKEN_TTL_MS = 1000 * 60 * 60 * 14; // 14 hours shift session

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

interface TokenPayload {
  uid: number;
  role: UserRole;
  exp: number;
}

export async function createSessionToken(userId: number, role: UserRole): Promise<string> {
  const payload: TokenPayload = {
    uid: userId,
    role,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const secret = await getSessionSecret();
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export async function verifySessionToken(token: string): Promise<TokenPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const secret = await getSessionSecret();
  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed.uid || !parsed.exp || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  (async () => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Sesión requerida. Por favor inicie sesión.' });
      return;
    }
    const token = authHeader.slice(7).trim();
    const payload = await verifySessionToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Sesión inválida o expirada. Inicie sesión nuevamente.' });
      return;
    }

    const db = await getDb();
    const row = await db.get<{
      id: number;
      username: string;
      full_name: string;
      role: UserRole;
      permissions_json: string;
      active: number;
      is_demo: number;
      created_at: string;
    }>(
      'SELECT id, username, full_name, role, permissions_json, active, is_demo, created_at FROM users WHERE id = ?',
      payload.uid
    );

    if (!row || !row.active) {
      res.status(401).json({ error: 'Usuario inactivo o no encontrado.' });
      return;
    }

    let permissions: PermissionKey[] = [];
    try {
      permissions = JSON.parse(row.permissions_json) as PermissionKey[];
    } catch {
      permissions = [];
    }

    req.user = {
      id: row.id,
      username: row.username,
      fullName: row.full_name,
      role: row.role,
      active: Boolean(row.active),
      permissions,
      isDemo: Boolean(row.is_demo),
      createdAt: row.created_at,
    };
    next();
  })().catch(next);
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: 'No autenticado.' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: 'No tiene permisos de rol para ejecutar esta operación.' });
      return;
    }
    next();
  };
}

export function requirePermission(permission: PermissionKey) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: 'No autenticado.' });
      return;
    }
    if (req.user.role === 'jefe' || req.user.permissions.includes(permission)) {
      next();
      return;
    }
    res.status(403).json({ error: 'Permiso insuficiente para realizar esta acción.' });
  };
}
