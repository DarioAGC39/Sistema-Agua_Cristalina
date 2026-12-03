import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  createSessionToken,
  hashPassword,
  requireAuth,
  requirePermission,
  requireRole,
  verifyPassword,
  type AuthenticatedRequest,
} from './server/auth.ts';
import {
  getAppConfigValue,
  getColombiaDate,
  getColombiaTimestamp,
  getDb,
  getEffectiveMotoRentalRate,
  getEffectiveProductsForDate,
  logActivity,
  seedDemoOperations,
} from './server/db.ts';
import {
  ROLE_DEFAULT_PERMISSIONS,
  type AuthUser,
  type PermissionKey,
  type ProductCode,
  type UserRole,
} from './src/types.ts';

const PORT = Number(process.env.PORT || 3000);

function isDayClosed(db: ReturnType<typeof getDb>, businessDate: string): boolean {
  const row = db
    .prepare("SELECT status FROM daily_closings WHERE business_date = ? AND status = 'cerrado'")
    .get(businessDate) as { status: string } | undefined;
  return Boolean(row);
}

function toSafeInt(value: unknown, fallback = 0): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.floor(n);
}

function buildClosingSummary(db: ReturnType<typeof getDb>, businessDate: string) {
  const products = getEffectiveProductsForDate(db, businessDate);
  const commercialProducts = products.filter((p) => p.hasCommercialInventory);

  const closingRow = db
    .prepare('SELECT status, snapshot_json, closed_by_name, closed_at, notes FROM daily_closings WHERE business_date = ?')
    .get(businessDate) as
    | { status: 'abierto' | 'cerrado'; snapshot_json: string; closed_by_name: string; closed_at: string; notes: string }
    | undefined;

  const corrections = db
    .prepare(
      'SELECT id, reason, corrected_by_name as correctedByName, created_at as createdAt FROM closing_corrections WHERE business_date = ? ORDER BY id DESC'
    )
    .all(businessDate) as Array<{ id: number; reason: string; correctedByName: string; createdAt: string }>;

  const entriesRows = db
    .prepare(
      'SELECT product_code, COALESCE(SUM(quantity), 0) as total FROM inventory_entries WHERE business_date = ? GROUP BY product_code'
    )
    .all(businessDate) as Array<{ product_code: string; total: number }>;
  const entriesSummary: Record<string, number> = {};
  for (const r of entriesRows) entriesSummary[r.product_code] = r.total;

  const directTotals = db
    .prepare(
      `SELECT COALESCE(SUM(hielo_qty), 0) as hielo, COALESCE(SUM(paca_qty), 0) as pacas, COALESCE(SUM(bolsa_6l_qty), 0) as bolsa6l,
              COALESCE(SUM(total_amount), 0) as totalAmount
       FROM direct_sales WHERE business_date = ?`
    )
    .get(businessDate) as { hielo: number; pacas: number; bolsa6l: number; totalAmount: number };

  const driverTotals = db
    .prepare(
      `SELECT COALESCE(SUM(hielo_sold), 0) as hielo, COALESCE(SUM(pacas_sold), 0) as pacas, COALESCE(SUM(bolsas_6l_sold), 0) as bolsa6l,
              COALESCE(SUM(public_total), 0) as publicTotal, COALESCE(SUM(company_total), 0) as companyTotal, COALESCE(SUM(driver_margin), 0) as marginTotal
       FROM delivery_returns WHERE business_date = ?`
    )
    .get(businessDate) as {
    hielo: number;
    pacas: number;
    bolsa6l: number;
    publicTotal: number;
    companyTotal: number;
    marginTotal: number;
  };

  const settlementTotals = db
    .prepare(
      `SELECT COALESCE(SUM(moto_rental_fee), 0) as motoTotal, COALESCE(SUM(cash_delivered), 0) as cashDelivered
       FROM driver_settlements WHERE business_date = ?`
    )
    .get(businessDate) as { motoTotal: number; cashDelivered: number };

  const prevClosing = db
    .prepare("SELECT snapshot_json FROM daily_closings WHERE business_date < ? AND status = 'cerrado' ORDER BY business_date DESC LIMIT 1")
    .get(businessDate) as { snapshot_json: string } | undefined;
  let prevClosingMap: Record<string, number> = {};
  if (prevClosing) {
    try {
      const parsed = JSON.parse(prevClosing.snapshot_json) as { closingBalances?: Record<string, { closing?: number } | number> };
      if (parsed.closingBalances) {
        for (const [k, v] of Object.entries(parsed.closingBalances)) {
          prevClosingMap[k] = typeof v === 'number' ? v : Number(v?.closing ?? 0);
        }
      }
    } catch {
      prevClosingMap = {};
    }
  }

  const closingBalances: Record<string, { opening: number; entries: number; directSold: number; driversSold: number; closing: number }> = {};
  for (const p of commercialProducts) {
    const entries = entriesSummary[p.code] ?? 0;
    const directSold =
      p.code === 'hielo_3kg' ? directTotals.hielo : p.code === 'paca_24' ? directTotals.pacas : directTotals.bolsa6l;
    const driversSold =
      p.code === 'hielo_3kg' ? driverTotals.hielo : p.code === 'paca_24' ? driverTotals.pacas : driverTotals.bolsa6l;
    const closing = p.currentStock;
    // If previous closing snapshot exists, use it; otherwise derive opening = closing - entries + directSold + driversSold
    const opening =
      prevClosingMap[p.code] !== undefined ? prevClosingMap[p.code] : Math.max(0, closing - entries + directSold + driversSold);
    closingBalances[p.code] = { opening, entries, directSold, driversSold, closing };
  }

  const physicalCounts = db
    .prepare('SELECT product_code, difference, status FROM physical_counts WHERE business_date = ?')
    .all(businessDate) as Array<{ product_code: string; difference: number; status: string }>;
  const physicalCountsConfirmed =
    commercialProducts.every((p) => physicalCounts.some((c) => c.product_code === p.code && c.status === 'confirmado'));
  const hasInventoryDiscrepancy = physicalCounts.some((c) => c.difference !== 0);

  const cashRow = db
    .prepare('SELECT counted_cash, next_day_base, surplus_to_company FROM cash_sessions WHERE business_date = ?')
    .get(businessDate) as { counted_cash: number | null; next_day_base: number; surplus_to_company: number | null } | undefined;

  const matRow = db
    .prepare('SELECT bandas_used, tapas_final FROM materials_daily WHERE business_date = ?')
    .get(businessDate) as { bandas_used: number; tapas_final: number } | undefined;

  const expensesTotal = (
    db.prepare('SELECT COALESCE(SUM(amount), 0) as total FROM expenses WHERE business_date = ?').get(businessDate) as {
      total: number;
    }
  ).total;
  const advancesTotal = (
    db.prepare('SELECT COALESCE(SUM(amount), 0) as total FROM salary_advances WHERE business_date = ?').get(businessDate) as {
      total: number;
    }
  ).total;

  return {
    businessDate,
    status: closingRow?.status ?? 'abierto',
    closedByName: closingRow?.closed_by_name ?? null,
    closedAt: closingRow?.closed_at ?? null,
    entriesSummary,
    closingBalances,
    directSalesTotal: directTotals.totalAmount,
    driversPublicTotal: driverTotals.publicTotal,
    driversCompanyTotal: driverTotals.companyTotal,
    driversMarginTotal: driverTotals.marginTotal,
    driversMotoTotal: settlementTotals.motoTotal,
    driversCashDelivered: settlementTotals.cashDelivered,
    physicalCountsConfirmed,
    hasInventoryDiscrepancy,
    cashCounted: cashRow?.counted_cash ?? null,
    cashNextBase: cashRow?.next_day_base ?? Number(getAppConfigValue(db, 'cash_base_amount', '50000')),
    cashSurplus: cashRow?.surplus_to_company ?? null,
    bandasUsed: matRow?.bandas_used ?? null,
    tapasFinal: matRow?.tapas_final ?? null,
    expensesTotal,
    advancesTotal,
    notes: closingRow?.notes ?? '',
    corrections,
  };
}

function buildDriverSettlements(db: ReturnType<typeof getDb>, businessDate: string) {
  const globalMotoRate = getEffectiveMotoRentalRate(db, businessDate);
  const drivers = db
    .prepare(
      'SELECT id, full_name, vehicle_plate, moto_rental_rate, active FROM drivers ORDER BY active DESC, full_name ASC'
    )
    .all() as Array<{
    id: number;
    full_name: string;
    vehicle_plate: string;
    moto_rental_rate: number | null;
    active: number;
  }>;

  return drivers
    .filter((d) => {
      if (d.active) return true;
      const hasActivity = db
        .prepare('SELECT COUNT(*) as c FROM delivery_dispatches WHERE business_date = ? AND driver_id = ?')
        .get(businessDate, d.id) as { c: number };
      return hasActivity.c > 0;
    })
    .map((d) => {
      const dispatches = db
        .prepare(
          'SELECT id, botellones_out, hielo_out, pacas_out, bolsas_6l_out FROM delivery_dispatches WHERE business_date = ? AND driver_id = ?'
        )
        .all(businessDate, d.id) as Array<{
        id: number;
        botellones_out: number;
        hielo_out: number;
        pacas_out: number;
        bolsas_6l_out: number;
      }>;

      const returns = db
        .prepare('SELECT * FROM delivery_returns WHERE business_date = ? AND driver_id = ?')
        .all(businessDate, d.id) as Array<{
        dispatch_id: number;
        botellones_empty_returned: number;
        botellones_full_returned: number;
        botellones_new_sold: number;
        botellones_exchange_sold: number;
        hielo_returned: number;
        pacas_returned: number;
        bolsas_6l_returned: number;
        hielo_sold: number;
        pacas_sold: number;
        bolsas_6l_sold: number;
        public_total: number;
        company_total: number;
        driver_margin: number;
      }>;

      const settlement = db
        .prepare('SELECT * FROM driver_settlements WHERE business_date = ? AND driver_id = ?')
        .get(businessDate, d.id) as
        | {
            id: number;
            moto_rental_fee: number;
            cash_delivered: number;
            pending_difference: number;
            settled_by_name: string;
            notes: string;
          }
        | undefined;

      const botellonesOut = dispatches.reduce((s, r) => s + r.botellones_out, 0);
      const hieloOut = dispatches.reduce((s, r) => s + r.hielo_out, 0);
      const pacasOut = dispatches.reduce((s, r) => s + r.pacas_out, 0);
      const bolsas6lOut = dispatches.reduce((s, r) => s + r.bolsas_6l_out, 0);

      const botellonesExchangeSold = returns.reduce((s, r) => s + r.botellones_exchange_sold, 0);
      const botellonesNewSold = returns.reduce((s, r) => s + r.botellones_new_sold, 0);
      const botellonesEmptyReturned = returns.reduce((s, r) => s + r.botellones_empty_returned, 0);
      const botellonesFullReturned = returns.reduce((s, r) => s + r.botellones_full_returned, 0);
      const hieloReturned = returns.reduce((s, r) => s + r.hielo_returned, 0);
      const pacasReturned = returns.reduce((s, r) => s + r.pacas_returned, 0);
      const bolsas6lReturned = returns.reduce((s, r) => s + r.bolsas_6l_returned, 0);
      const hieloSold = returns.reduce((s, r) => s + r.hielo_sold, 0);
      const pacasSold = returns.reduce((s, r) => s + r.pacas_sold, 0);
      const bolsas6lSold = returns.reduce((s, r) => s + r.bolsas_6l_sold, 0);

      const totalPublicSales = returns.reduce((s, r) => s + r.public_total, 0);
      const totalCompanyProductsDue = returns.reduce((s, r) => s + r.company_total, 0);
      const driverGrossMargin = returns.reduce((s, r) => s + r.driver_margin, 0);

      // Charge moto rental when driver had dispatches or explicit settlement
      const motoRentalFee =
        settlement?.moto_rental_fee ?? (dispatches.length > 0 ? d.moto_rental_rate ?? globalMotoRate : 0);
      const totalDueToCompany = totalCompanyProductsDue + motoRentalFee;
      const cashDelivered = settlement?.cash_delivered ?? 0;
      const pendingDifference = totalDueToCompany - cashDelivered;

      return {
        driverId: d.id,
        driverName: d.full_name,
        vehiclePlate: d.vehicle_plate,
        tripsCount: dispatches.length,
        returnsCount: returns.length,
        pendingReturnsCount: Math.max(0, dispatches.length - returns.length),
        botellonesOut,
        botellonesExchangeSold,
        botellonesNewSold,
        botellonesEmptyReturned,
        botellonesFullReturned,
        hieloOut,
        hieloReturned,
        hieloSold,
        pacasOut,
        pacasReturned,
        pacasSold,
        bolsas6lOut,
        bolsas6lReturned,
        bolsas6lSold,
        totalPublicSales,
        totalCompanyProductsDue,
        driverGrossMargin,
        motoRentalFee,
        totalDueToCompany,
        cashDelivered,
        pendingDifference,
        settled: Boolean(settlement),
        settlementId: settlement?.id ?? null,
        settledByName: settlement?.settled_by_name ?? null,
        notes: settlement?.notes ?? '',
      };
    });
}

function buildCashSummary(db: ReturnType<typeof getDb>, businessDate: string) {
  const defaultBase = Number(getAppConfigValue(db, 'cash_base_amount', '50000')) || 50000;
  const session = db.prepare('SELECT * FROM cash_sessions WHERE business_date = ?').get(businessDate) as
    | {
        business_date: string;
        opening_base: number;
        counted_cash: number | null;
        expected_cash: number | null;
        difference: number | null;
        next_day_base: number;
        surplus_to_company: number | null;
        status: 'abierta' | 'cerrada';
        closed_by_name: string | null;
        closed_at: string | null;
        notes: string;
      }
    | undefined;

  const directSalesCash = (
    db.prepare('SELECT COALESCE(SUM(total_amount), 0) as total FROM direct_sales WHERE business_date = ?').get(businessDate) as {
      total: number;
    }
  ).total;
  const driverCashDelivered = (
    db
      .prepare('SELECT COALESCE(SUM(cash_delivered), 0) as total FROM driver_settlements WHERE business_date = ?')
      .get(businessDate) as { total: number }
  ).total;

  const movements = db
    .prepare(
      `SELECT id, business_date as businessDate, movement_type as movementType, concept, amount,
              recorded_by_name as recordedByName, notes, created_at as createdAt
       FROM cash_movements WHERE business_date = ? ORDER BY id DESC`
    )
    .all(businessDate) as Array<{
    id: number;
    businessDate: string;
    movementType: 'ingreso' | 'gasto' | 'retiro' | 'anticipo';
    concept: string;
    amount: number;
    recordedByName: string;
    notes: string;
    createdAt: string;
  }>;

  const manualIncome = movements.filter((m) => m.movementType === 'ingreso').reduce((s, m) => s + m.amount, 0);
  const expensesTotal = movements.filter((m) => m.movementType === 'gasto').reduce((s, m) => s + m.amount, 0);
  const withdrawalsTotal = movements.filter((m) => m.movementType === 'retiro').reduce((s, m) => s + m.amount, 0);
  const advancesTotal = movements.filter((m) => m.movementType === 'anticipo').reduce((s, m) => s + m.amount, 0);

  const openingBase = session?.opening_base ?? defaultBase;
  const nextDayBase = session?.next_day_base ?? defaultBase;
  const expectedCash =
    openingBase + directSalesCash + driverCashDelivered + manualIncome - expensesTotal - withdrawalsTotal - advancesTotal;
  const countedCash = session?.counted_cash ?? null;
  const difference = countedCash !== null ? countedCash - expectedCash : null;
  const surplusToCompany = countedCash !== null ? countedCash - nextDayBase : null;

  return {
    businessDate,
    openingBase,
    directSalesCash,
    driverCashDelivered,
    manualIncome,
    expensesTotal,
    withdrawalsTotal,
    advancesTotal,
    expectedCash,
    countedCash,
    difference,
    nextDayBase,
    surplusToCompany,
    status: session?.status ?? 'abierta',
    closedByName: session?.closed_by_name ?? null,
    closedAt: session?.closed_at ?? null,
    notes: session?.notes ?? '',
    movements,
  };
}

async function startServer() {
  const db = getDb();
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // ==================== AUTH & SETUP ====================
  app.get('/api/v1/auth/status', (_req, res) => {
    const count = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
    const demoCount = (db.prepare('SELECT COUNT(*) as c FROM users WHERE is_demo = 1').get() as { c: number }).c;
    res.json({
      initialized: count > 0,
      hasDemoData: demoCount > 0,
      colombiaDate: getColombiaDate(),
      colombiaTime: getColombiaTimestamp(),
    });
  });

  app.post('/api/v1/auth/setup', (req, res) => {
    const existingCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
    if (existingCount > 0) {
      res.status(409).json({ error: 'El sistema ya fue inicializado. Inicie sesión con su cuenta.' });
      return;
    }

    const username = String(req.body?.username || '').trim().toLowerCase();
    const fullName = String(req.body?.fullName || '').trim();
    const password = String(req.body?.password || '');
    const loadDemoData = Boolean(req.body?.loadDemoData);
    const demoAdminPassword = String(req.body?.demoAdminPassword || password);

    if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
      res.status(400).json({ error: 'El usuario debe tener entre 3 y 32 caracteres (letras, números, . _ -).' });
      return;
    }
    if (fullName.length < 2 || fullName.length > 80) {
      res.status(400).json({ error: 'Ingrese el nombre completo del Jefe / Propietario.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres.' });
      return;
    }
    if (loadDemoData && demoAdminPassword.length < 6) {
      res.status(400).json({ error: 'La contraseña de las cuentas de demostración debe tener al menos 6 caracteres.' });
      return;
    }

    const now = getColombiaTimestamp();
    const today = getColombiaDate();
    const perms = ROLE_DEFAULT_PERMISSIONS.jefe;

    const tx = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO users (username, full_name, password_hash, role, permissions_json, active, is_demo, created_at)
           VALUES (?, ?, ?, 'jefe', ?, 1, 0, ?)`
        )
        .run(username, fullName, hashPassword(password), JSON.stringify(perms), now);
      const userId = Number(info.lastInsertRowid);

      if (loadDemoData) {
        seedDemoOperations(db, userId, fullName, demoAdminPassword);
      } else {
        db.prepare(`INSERT OR IGNORE INTO cash_sessions (business_date, opening_base, next_day_base, status) VALUES (?, 50000, 50000, 'abierta')`).run(today);
      }

      logActivity(db, {
        userId,
        userName: fullName,
        userRole: 'jefe',
        actionType: 'configuracion_inicial',
        entityType: 'users',
        entityId: userId,
        summary: `Cuenta inicial de Jefe / Propietario creada (${username})`,
        businessDate: today,
      });

      const user: AuthUser = {
        id: userId,
        username,
        fullName,
        role: 'jefe',
        active: true,
        permissions: perms,
        isDemo: false,
        createdAt: now,
      };
      return user;
    });

    const user = tx();
    const token = createSessionToken(user.id, user.role);
    res.status(201).json({ token, user });
  });

  app.post('/api/v1/auth/login', (req, res) => {
    const username = String(req.body?.username || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!username || !password) {
      res.status(400).json({ error: 'Ingrese usuario y contraseña.' });
      return;
    }

    const row = db
      .prepare('SELECT id, username, full_name, password_hash, role, permissions_json, active, is_demo, created_at FROM users WHERE username = ?')
      .get(username) as
      | {
          id: number;
          username: string;
          full_name: string;
          password_hash: string;
          role: UserRole;
          permissions_json: string;
          active: number;
          is_demo: number;
          created_at: string;
        }
      | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
      return;
    }
    if (!row.active) {
      res.status(403).json({ error: 'Esta cuenta está desactivada. Contacte al Jefe.' });
      return;
    }

    let permissions: PermissionKey[] = [];
    try {
      permissions = JSON.parse(row.permissions_json) as PermissionKey[];
    } catch {
      permissions = [];
    }

    const user: AuthUser = {
      id: row.id,
      username: row.username,
      fullName: row.full_name,
      role: row.role,
      active: Boolean(row.active),
      permissions,
      isDemo: Boolean(row.is_demo),
      createdAt: row.created_at,
    };
    const token = createSessionToken(user.id, user.role);

    logActivity(db, {
      userId: user.id,
      userName: user.fullName,
      userRole: user.role,
      actionType: 'inicio_sesion',
      entityType: 'auth',
      entityId: user.id,
      summary: `Inicio de sesión de ${user.fullName} (${user.username})`,
      businessDate: getColombiaDate(),
    });

    res.json({ token, user });
  });

  app.get('/api/v1/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user, colombiaDate: getColombiaDate() });
  });

  // ==================== USERS & PERMISSIONS (JEFE ONLY) ====================
  app.get('/api/v1/users', requireAuth, requireRole('jefe'), (_req, res) => {
    const rows = db
      .prepare(
        'SELECT id, username, full_name, role, permissions_json, active, is_demo, created_at FROM users ORDER BY id ASC'
      )
      .all() as Array<{
      id: number;
      username: string;
      full_name: string;
      role: UserRole;
      permissions_json: string;
      active: number;
      is_demo: number;
      created_at: string;
    }>;

    res.json({
      users: rows.map((r) => ({
        id: r.id,
        username: r.username,
        fullName: r.full_name,
        role: r.role,
        active: Boolean(r.active),
        permissions: JSON.parse(r.permissions_json || '[]'),
        isDemo: Boolean(r.is_demo),
        createdAt: r.created_at,
      })),
    });
  });

  app.post('/api/v1/users', requireAuth, requireRole('jefe'), (req: AuthenticatedRequest, res) => {
    const username = String(req.body?.username || '').trim().toLowerCase();
    const fullName = String(req.body?.fullName || '').trim();
    const password = String(req.body?.password || '');
    const role = req.body?.role as UserRole;
    const permissions = Array.isArray(req.body?.permissions)
      ? (req.body.permissions as PermissionKey[])
      : ROLE_DEFAULT_PERMISSIONS[role] ?? [];

    if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
      res.status(400).json({ error: 'Usuario inválido (3-32 caracteres alfanuméricos, . _ -).' });
      return;
    }
    if (!fullName || password.length < 6) {
      res.status(400).json({ error: 'Nombre completo y contraseña (mínimo 6 caracteres) son obligatorios.' });
      return;
    }
    if (!['jefe', 'admin_semana', 'admin_domingo', 'operario', 'domiciliario'].includes(role)) {
      res.status(400).json({ error: 'Rol inválido.' });
      return;
    }

    const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (exists) {
      res.status(409).json({ error: 'Ya existe un usuario con ese nombre de acceso.' });
      return;
    }

    const now = getColombiaTimestamp();
    const info = db
      .prepare(
        `INSERT INTO users (username, full_name, password_hash, role, permissions_json, active, is_demo, created_at)
         VALUES (?, ?, ?, ?, ?, 1, 0, ?)`
      )
      .run(username, fullName, hashPassword(password), role, JSON.stringify(permissions), now);

    logActivity(db, {
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      actionType: 'crear_usuario',
      entityType: 'users',
      entityId: info.lastInsertRowid,
      summary: `Usuario creado: ${fullName} (${username}) con rol ${role}`,
      businessDate: getColombiaDate(),
    });

    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  app.patch('/api/v1/users/:id', requireAuth, requireRole('jefe'), (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as
      | { id: number; username: string; full_name: string; role: UserRole; permissions_json: string; active: number }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Usuario no encontrado.' });
      return;
    }

    const fullName = req.body?.fullName ? String(req.body.fullName).trim() : existing.full_name;
    const role = (req.body?.role as UserRole) || existing.role;
    if (!['jefe', 'admin_semana', 'admin_domingo', 'operario', 'domiciliario'].includes(role)) {
      res.status(400).json({ error: 'Rol inválido.' });
      return;
    }
    const active = req.body?.active !== undefined ? (req.body.active ? 1 : 0) : existing.active;
    const permissions = Array.isArray(req.body?.permissions)
      ? JSON.stringify(req.body.permissions)
      : existing.permissions_json;
    const newPassword = req.body?.newPassword ? String(req.body.newPassword) : '';

    if (id === req.user!.id && active === 0) {
      res.status(400).json({ error: 'No puede desactivar su propia cuenta activa.' });
      return;
    }

    if (newPassword && newPassword.length < 6) {
      res.status(400).json({ error: 'La nueva contraseña debe tener al menos 6 caracteres.' });
      return;
    }

    db.prepare('UPDATE users SET full_name = ?, role = ?, active = ?, permissions_json = ? WHERE id = ?').run(
      fullName,
      role,
      active,
      permissions,
      id
    );
    if (newPassword) {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), id);
    }

    logActivity(db, {
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      actionType: 'actualizar_usuario',
      entityType: 'users',
      entityId: id,
      summary: `Usuario actualizado: ${fullName} (${existing.username}), activo=${Boolean(active)}`,
      businessDate: getColombiaDate(),
    });

    res.json({ ok: true });
  });

  // ==================== PRODUCTS & PRICES ====================
  app.get('/api/v1/products', requireAuth, (req: AuthenticatedRequest, res) => {
    const targetDate = String(req.query.date || getColombiaDate());
    const rawProducts = getEffectiveProductsForDate(db, targetDate);
    const isOperario = req.user!.role === 'operario';
    const products = isOperario
      ? rawProducts.map((p) => ({ ...p, publicPrice: null, preferentialPrice: null, containerPrice: null }))
      : rawProducts;
    const motoRentalRate = isOperario ? 0 : getEffectiveMotoRentalRate(db, targetDate);
    const cashBaseAmount = isOperario ? 0 : Number(getAppConfigValue(db, 'cash_base_amount', '50000')) || 50000;
    res.json({ businessDate: targetDate, products, motoRentalRate, cashBaseAmount });
  });

  app.get('/api/v1/prices/history', requireAuth, requireRole('jefe', 'admin_semana', 'admin_domingo'), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT ph.id, ph.product_code as productCode,
                COALESCE(p.name, CASE WHEN ph.product_code = 'moto_rental' THEN 'Alquiler Diario Motocicleta' ELSE ph.product_code END) as productName,
                ph.price_type as priceType, ph.old_price as oldPrice, ph.new_price as newPrice,
                ph.effective_from as effectiveFrom, ph.changed_by_name as changedByName,
                ph.notes, ph.created_at as createdAt
         FROM price_history ph
         LEFT JOIN products p ON p.code = ph.product_code
         ORDER BY ph.id DESC LIMIT 100`
      )
      .all();
    res.json({ history: rows });
  });

  app.post('/api/v1/prices/update', requireAuth, requireRole('jefe'), (req: AuthenticatedRequest, res) => {
    const productCode = String(req.body?.productCode || '');
    const priceType = String(req.body?.priceType || '');
    const newPriceRaw = req.body?.newPrice;
    const effectiveFrom = String(req.body?.effectiveFrom || getColombiaDate());
    const notes = String(req.body?.notes || '').trim();
    const today = getColombiaDate();

    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom)) {
      res.status(400).json({ error: 'Fecha de vigencia inválida (YYYY-MM-DD).' });
      return;
    }

    const newPrice = newPriceRaw === null || newPriceRaw === '' ? null : Number(newPriceRaw);
    if (newPrice !== null && (!Number.isFinite(newPrice) || newPrice < 0)) {
      res.status(400).json({ error: 'El precio debe ser un valor numérico en COP válido (>= 0).' });
      return;
    }

    if (productCode === 'moto_rental' && priceType === 'moto_rental') {
      if (newPrice === null) {
        res.status(400).json({ error: 'El alquiler de moto debe tener un valor numérico.' });
        return;
      }
      const oldVal = Number(getAppConfigValue(db, 'moto_rental_rate', '3000'));
      const now = getColombiaTimestamp();
      db.transaction(() => {
        if (effectiveFrom <= today) {
          db.prepare('INSERT OR REPLACE INTO app_config (key, value, updated_at) VALUES (?, ?, ?)').run(
            'moto_rental_rate',
            String(Math.round(newPrice)),
            now
          );
        }
        db.prepare(
          `INSERT INTO price_history (product_code, price_type, old_price, new_price, effective_from, changed_by, changed_by_name, notes, created_at)
           VALUES ('moto_rental', 'moto_rental', ?, ?, ?, ?, ?, ?, ?)`
        ).run(oldVal, Math.round(newPrice), effectiveFrom, req.user!.id, req.user!.fullName, notes, now);

        logActivity(db, {
          userId: req.user!.id,
          userName: req.user!.fullName,
          userRole: req.user!.role,
          actionType: 'modificar_precio',
          entityType: 'prices',
          entityId: 'moto_rental',
          summary: `Tarifa alquiler moto actualizada de ${oldVal} a ${Math.round(newPrice)} COP (vigencia ${effectiveFrom})`,
          amountCop: Math.round(newPrice),
          businessDate: today,
        });
      })();
      res.json({ ok: true });
      return;
    }

    const product = db.prepare('SELECT * FROM products WHERE code = ?').get(productCode) as
      | {
          code: ProductCode;
          name: string;
          public_price: number | null;
          preferential_price: number | null;
          container_price: number | null;
        }
      | undefined;

    if (!product) {
      res.status(404).json({ error: 'Producto no encontrado.' });
      return;
    }
    if (!['public', 'preferential', 'container'].includes(priceType)) {
      res.status(400).json({ error: 'Tipo de precio inválido.' });
      return;
    }
    if (priceType === 'container' && productCode !== 'botellon_agua') {
      res.status(400).json({ error: 'Solo el botellón de agua tiene precio de envase nuevo separado.' });
      return;
    }

    const oldPrice =
      priceType === 'public'
        ? product.public_price
        : priceType === 'preferential'
        ? product.preferential_price
        : product.container_price;

    const now = getColombiaTimestamp();
    const roundedNew = newPrice === null ? null : Math.round(newPrice);

    db.transaction(() => {
      if (effectiveFrom <= today) {
        const col =
          priceType === 'public' ? 'public_price' : priceType === 'preferential' ? 'preferential_price' : 'container_price';
        db.prepare(`UPDATE products SET ${col} = ?, updated_at = ? WHERE code = ?`).run(roundedNew, now, productCode);
      }

      db.prepare(
        `INSERT INTO price_history (product_code, price_type, old_price, new_price, effective_from, changed_by, changed_by_name, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(productCode, priceType, oldPrice, roundedNew, effectiveFrom, req.user!.id, req.user!.fullName, notes, now);

      logActivity(db, {
        userId: req.user!.id,
        userName: req.user!.fullName,
        userRole: req.user!.role,
        actionType: 'modificar_precio',
        entityType: 'prices',
        entityId: productCode,
        summary: `Precio ${priceType} de ${product.name} cambiado de ${oldPrice ?? 'Pendiente'} a ${roundedNew ?? 'Pendiente'} COP (vigencia ${effectiveFrom})`,
        amountCop: roundedNew,
        businessDate: today,
      });
    })();

    res.json({ ok: true });
  });

  // ==================== COMMERCIAL INVENTORY ====================
  app.get('/api/v1/inventory/overview', requireAuth, (req: AuthenticatedRequest, res) => {
    const businessDate = String(req.query.date || getColombiaDate());
    const isOperario = req.user!.role === 'operario';
    const rawProducts = getEffectiveProductsForDate(db, businessDate).filter((p) => p.hasCommercialInventory);
    const products = isOperario
      ? rawProducts.map((p) => ({ ...p, publicPrice: null, preferentialPrice: null, containerPrice: null }))
      : rawProducts;

    const entries = db
      .prepare(
        `SELECT ie.id, ie.business_date as businessDate, ie.product_code as productCode, p.name as productName,
                ie.quantity, ie.balance_before as balanceBefore, ie.balance_after as balanceAfter,
                ie.delivered_by_note as deliveredByNote, ie.recorded_by_name as recordedByName,
                ie.notes, ie.created_at as createdAt
         FROM inventory_entries ie
         JOIN products p ON p.code = ie.product_code
         WHERE ie.business_date = ?
         ORDER BY ie.id DESC`
      )
      .all(businessDate);

    const movements = db
      .prepare(
        `SELECT im.id, im.business_date as businessDate, im.product_code as productCode, p.name as productName,
                im.movement_type as movementType, im.quantity_delta as quantityDelta,
                im.balance_before as balanceBefore, im.balance_after as balanceAfter,
                im.reference_type as referenceType, im.reference_id as referenceId,
                im.user_name as userName, im.notes, im.created_at as createdAt
         FROM inventory_movements im
         JOIN products p ON p.code = im.product_code
         WHERE im.business_date = ?
         ORDER BY im.id DESC LIMIT 100`
      )
      .all(businessDate);

    const physicalCounts = db
      .prepare(
        `SELECT pc.id, pc.business_date as businessDate, pc.product_code as productCode, p.name as productName,
                pc.system_stock as systemStock, pc.physical_stock as physicalStock, pc.difference,
                pc.status, pc.employees_participating as employeesParticipating, pc.observations,
                pc.recorded_by_name as recordedByName, pc.confirmed_by_name as confirmedByName,
                pc.confirmed_at as confirmedAt
         FROM physical_counts pc
         JOIN products p ON p.code = pc.product_code
         WHERE pc.business_date = ?`
      )
      .all(businessDate);

    const closingSummary = buildClosingSummary(db, businessDate);

    res.json({
      businessDate,
      dayClosed: isDayClosed(db, businessDate),
      products,
      entries,
      movements,
      physicalCounts,
      openingBalances: closingSummary.closingBalances,
    });
  });

  app.post('/api/v1/inventory/entries', requireAuth, requirePermission('register_inventory'), (req: AuthenticatedRequest, res) => {
    const businessDate = String(req.body?.businessDate || getColombiaDate());
    const productCode = String(req.body?.productCode || '') as ProductCode;
    const quantity = toSafeInt(req.body?.quantity, 0);
    const deliveredByNote = String(req.body?.deliveredByNote || '').trim();
    const notes = String(req.body?.notes || '').trim();

    if (isDayClosed(db, businessDate)) {
      res.status(409).json({ error: `La jornada ${businessDate} ya está cerrada. Solicite corrección al Jefe si requiere cambios.` });
      return;
    }
    if (quantity <= 0) {
      res.status(400).json({ error: 'La cantidad ingresada debe ser mayor a cero.' });
      return;
    }

    const product = db.prepare('SELECT code, name, has_commercial_inventory, current_stock FROM products WHERE code = ?').get(productCode) as
      | { code: string; name: string; has_commercial_inventory: number; current_stock: number }
      | undefined;

    if (!product || !product.has_commercial_inventory) {
      res.status(400).json({ error: 'Solo los productos con inventario comercial (hielo, pacas, bolsas 6L) admiten entradas.' });
      return;
    }

    const now = getColombiaTimestamp();
    const entryId = db.transaction(() => {
      const fresh = db.prepare('SELECT current_stock FROM products WHERE code = ?').get(productCode) as { current_stock: number };
      const before = fresh.current_stock;
      const after = before + quantity;

      db.prepare('UPDATE products SET current_stock = ?, updated_at = ? WHERE code = ?').run(after, now, productCode);
      const info = db
        .prepare(
          `INSERT INTO inventory_entries (business_date, product_code, quantity, balance_before, balance_after, delivered_by_note, recorded_by, recorded_by_name, notes, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(businessDate, productCode, quantity, before, after, deliveredByNote, req.user!.id, req.user!.fullName, notes, now);
      const id = Number(info.lastInsertRowid);

      db.prepare(
        `INSERT INTO inventory_movements (business_date, product_code, movement_type, quantity_delta, balance_before, balance_after, reference_type, reference_id, user_id, user_name, notes, created_at)
         VALUES (?, ?, 'entrada_empleados', ?, ?, ?, 'inventory_entry', ?, ?, ?, ?, ?)`
      ).run(businessDate, productCode, quantity, before, after, id, req.user!.id, req.user!.fullName, deliveredByNote || notes, now);

      logActivity(db, {
        userId: req.user!.id,
        userName: req.user!.fullName,
        userRole: req.user!.role,
        actionType: 'entrada_inventario',
        entityType: 'inventory_entries',
        entityId: id,
        summary: `Entrada de ${quantity} ${product.name} (${before} -> ${after})`,
        businessDate,
      });

      return id;
    })();

    res.status(201).json({ id: entryId });
  });

  app.post('/api/v1/inventory/physical-counts', requireAuth, (req: AuthenticatedRequest, res) => {
    const canAdminInventory = req.user!.role === 'jefe' || req.user!.permissions.includes('register_inventory');
    const canParticipateCount = canAdminInventory || req.user!.permissions.includes('participate_physical_count');
    if (!canParticipateCount) {
      res.status(403).json({ error: 'Permiso insuficiente para registrar o participar en conteos físicos.' });
      return;
    }

    const businessDate = String(req.body?.businessDate || getColombiaDate());
    const productCode = String(req.body?.productCode || '') as ProductCode;
    const physicalStock = toSafeInt(req.body?.physicalStock, -1);
    const requestedStatus = String(req.body?.status || 'en_revision') as 'pendiente' | 'en_revision' | 'confirmado';
    const employeesParticipating = String(req.body?.employeesParticipating || '').trim();
    const observations = String(req.body?.observations || '').trim();

    if (isDayClosed(db, businessDate)) {
      res.status(409).json({ error: `La jornada ${businessDate} ya está cerrada.` });
      return;
    }
    if (physicalStock < 0) {
      res.status(400).json({ error: 'El conteo físico debe ser mayor o igual a 0.' });
      return;
    }
    if (!['pendiente', 'en_revision', 'confirmado'].includes(requestedStatus)) {
      res.status(400).json({ error: 'Estado de conteo inválido.' });
      return;
    }

    // Operarios participate jointly with the Admin; only Admin or Jefe can finalize 'confirmado'
    const status: 'pendiente' | 'en_revision' | 'confirmado' =
      requestedStatus === 'confirmado' && !canAdminInventory ? 'en_revision' : requestedStatus;
    const effectiveParticipants =
      !canAdminInventory && !employeesParticipating
        ? req.user!.fullName
        : employeesParticipating;

    const product = db.prepare('SELECT code, name, has_commercial_inventory, current_stock FROM products WHERE code = ?').get(productCode) as
      | { code: string; name: string; has_commercial_inventory: number; current_stock: number }
      | undefined;

    if (!product || !product.has_commercial_inventory) {
      res.status(400).json({ error: 'Producto no válido para conteo físico comercial.' });
      return;
    }

    const difference = physicalStock - product.current_stock;
    if (status === 'confirmado' && !effectiveParticipants) {
      res.status(400).json({ error: 'Indique los nombres de los empleados que participaron en el conteo físico de cierre.' });
      return;
    }
    if (status === 'confirmado' && difference !== 0 && !observations) {
      res.status(400).json({ error: 'Existe una diferencia de inventario. Debe registrar observaciones detalladas antes de confirmar.' });
      return;
    }

    const now = getColombiaTimestamp();
    db.prepare(
      `INSERT INTO physical_counts (business_date, product_code, system_stock, physical_stock, difference, status, employees_participating, observations, recorded_by, recorded_by_name, confirmed_by, confirmed_by_name, confirmed_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(business_date, product_code) DO UPDATE SET
         system_stock = excluded.system_stock,
         physical_stock = excluded.physical_stock,
         difference = excluded.difference,
         status = excluded.status,
         employees_participating = excluded.employees_participating,
         observations = excluded.observations,
         confirmed_by = excluded.confirmed_by,
         confirmed_by_name = excluded.confirmed_by_name,
         confirmed_at = excluded.confirmed_at`
    ).run(
      businessDate,
      productCode,
      product.current_stock,
      physicalStock,
      difference,
      status,
      effectiveParticipants,
      observations,
      req.user!.id,
      req.user!.fullName,
      status === 'confirmado' ? req.user!.id : null,
      status === 'confirmado' ? req.user!.fullName : null,
      status === 'confirmado' ? now : null,
      now
    );

    logActivity(db, {
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      actionType: 'conteo_fisico',
      entityType: 'physical_counts',
      entityId: `${businessDate}:${productCode}`,
      summary: `Conteo físico ${product.name}: sistema=${product.current_stock}, físico=${physicalStock}, dif=${difference} (${status})`,
      businessDate,
    });

    res.json({ ok: true, difference, status });
  });

  app.post('/api/v1/inventory/authorized-adjustment', requireAuth, requireRole('jefe'), (req: AuthenticatedRequest, res) => {
    const businessDate = String(req.body?.businessDate || getColombiaDate());
    const productCode = String(req.body?.productCode || '') as ProductCode;
    const newStock = toSafeInt(req.body?.newStock, -1);
    const reason = String(req.body?.reason || '').trim();

    if (newStock < 0 || reason.length < 5) {
      res.status(400).json({ error: 'Debe especificar el nuevo saldo válido y una justificación detallada (mín. 5 caracteres).' });
      return;
    }

    const product = db.prepare('SELECT code, name, has_commercial_inventory, current_stock FROM products WHERE code = ?').get(productCode) as
      | { code: string; name: string; has_commercial_inventory: number; current_stock: number }
      | undefined;
    if (!product || !product.has_commercial_inventory) {
      res.status(400).json({ error: 'Producto inválido para ajuste de inventario comercial.' });
      return;
    }

    const now = getColombiaTimestamp();
    db.transaction(() => {
      const before = product.current_stock;
      const delta = newStock - before;
      db.prepare('UPDATE products SET current_stock = ?, updated_at = ? WHERE code = ?').run(newStock, now, productCode);
      db.prepare(
        `INSERT INTO inventory_movements (business_date, product_code, movement_type, quantity_delta, balance_before, balance_after, reference_type, reference_id, user_id, user_name, notes, created_at)
         VALUES (?, ?, 'ajuste_autorizado', ?, ?, ?, 'authorized_adjustment', NULL, ?, ?, ?, ?)`
      ).run(businessDate, productCode, delta, before, newStock, req.user!.id, req.user!.fullName, reason, now);

      logActivity(db, {
        userId: req.user!.id,
        userName: req.user!.fullName,
        userRole: req.user!.role,
        actionType: 'ajuste_inventario_autorizado',
        entityType: 'products',
        entityId: productCode,
        summary: `Ajuste autorizado por Jefe en ${product.name}: ${before} -> ${newStock}. Motivo: ${reason}`,
        businessDate,
      });
    })();

    res.json({ ok: true });
  });

  // ==================== DIRECT SALES ====================
  app.get('/api/v1/sales', requireAuth, requireRole('jefe', 'admin_semana', 'admin_domingo'), (req, res) => {
    const businessDate = String(req.query.date || getColombiaDate());
    const sales = db
      .prepare(
        `SELECT id, business_date as businessDate,
                botellon_exchange_qty as botellonExchangeQty, botellon_exchange_unit_price as botellonExchangeUnitPrice,
                botellon_new_qty as botellonNewQty, botellon_new_water_price as botellonNewWaterPrice, botellon_new_container_price as botellonNewContainerPrice,
                hielo_qty as hieloQty, hielo_unit_price as hieloUnitPrice,
                paca_qty as pacaQty, paca_unit_price as pacaUnitPrice,
                bolsa_6l_qty as bolsa6lQty, bolsa_6l_unit_price as bolsa6lUnitPrice,
                total_amount as totalAmount, recorded_by_name as recordedByName, notes, created_at as createdAt
         FROM direct_sales WHERE business_date = ? ORDER BY id DESC`
      )
      .all(businessDate);
    res.json({ businessDate, sales });
  });

  app.post('/api/v1/sales', requireAuth, requirePermission('register_sales'), (req: AuthenticatedRequest, res) => {
    const businessDate = String(req.body?.businessDate || getColombiaDate());
    if (isDayClosed(db, businessDate)) {
      res.status(409).json({ error: `La jornada ${businessDate} ya está cerrada.` });
      return;
    }

    const botellonExchangeQty = toSafeInt(req.body?.botellonExchangeQty, 0);
    const botellonNewQty = toSafeInt(req.body?.botellonNewQty, 0);
    const hieloQty = toSafeInt(req.body?.hieloQty, 0);
    const pacaQty = toSafeInt(req.body?.pacaQty, 0);
    const bolsa6lQty = toSafeInt(req.body?.bolsa6lQty, 0);
    const notes = String(req.body?.notes || '').trim();

    if (botellonExchangeQty + botellonNewQty + hieloQty + pacaQty + bolsa6lQty === 0) {
      res.status(400).json({ error: 'Debe registrar al menos una unidad vendida.' });
      return;
    }

    const products = getEffectiveProductsForDate(db, businessDate);
    const map = Object.fromEntries(products.map((p) => [p.code, p])) as Record<ProductCode, (typeof products)[0]>;

    if (pacaQty > 0 && map.paca_24.publicPrice === null) {
      res.status(400).json({
        error: 'El precio público de la Paca de Agua (24 uds) está pendiente por definir por el Jefe en el módulo PRECIOS.',
      });
      return;
    }
    if (botellonNewQty > 0 && map.botellon_agua.containerPrice === null) {
      res.status(400).json({ error: 'El precio del envase nuevo de botellón está pendiente por definir por el Jefe.' });
      return;
    }

    const botWaterPrice = map.botellon_agua.publicPrice ?? 5000;
    const botContainerPrice = map.botellon_agua.containerPrice ?? 0;
    const hieloPrice = map.hielo_3kg.publicPrice ?? 5000;
    const pacaPrice = map.paca_24.publicPrice ?? 0;
    const bolsa6lPrice = map.bolsa_6l.publicPrice ?? 2000;

    const totalAmount =
      botellonExchangeQty * botWaterPrice +
      botellonNewQty * (botWaterPrice + botContainerPrice) +
      hieloQty * hieloPrice +
      pacaQty * pacaPrice +
      bolsa6lQty * bolsa6lPrice;

    const now = getColombiaTimestamp();

    try {
      const saleId = db.transaction(() => {
        const checkAndDeduct = (code: ProductCode, qty: number, refId: number) => {
          if (qty <= 0) return;
          const row = db.prepare('SELECT name, current_stock FROM products WHERE code = ?').get(code) as {
            name: string;
            current_stock: number;
          };
          if (row.current_stock < qty) {
            throw new Error(`Stock insuficiente de ${row.name}: disponibles ${row.current_stock}, intentado vender ${qty}.`);
          }
          const after = row.current_stock - qty;
          db.prepare('UPDATE products SET current_stock = ?, updated_at = ? WHERE code = ?').run(after, now, code);
          db.prepare(
            `INSERT INTO inventory_movements (business_date, product_code, movement_type, quantity_delta, balance_before, balance_after, reference_type, reference_id, user_id, user_name, notes, created_at)
             VALUES (?, ?, 'venta_directa', ?, ?, ?, 'direct_sale', ?, ?, ?, ?, ?)`
          ).run(businessDate, code, -qty, row.current_stock, after, refId, req.user!.id, req.user!.fullName, notes || 'Venta directa administrador', now);
        };

        const info = db
          .prepare(
            `INSERT INTO direct_sales (
               business_date, botellon_exchange_qty, botellon_exchange_unit_price,
               botellon_new_qty, botellon_new_water_price, botellon_new_container_price,
               hielo_qty, hielo_unit_price, paca_qty, paca_unit_price, bolsa_6l_qty, bolsa_6l_unit_price,
               total_amount, recorded_by, recorded_by_name, notes, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            businessDate,
            botellonExchangeQty,
            botWaterPrice,
            botellonNewQty,
            botWaterPrice,
            botContainerPrice,
            hieloQty,
            hieloPrice,
            pacaQty,
            pacaPrice,
            bolsa6lQty,
            bolsa6lPrice,
            totalAmount,
            req.user!.id,
            req.user!.fullName,
            notes,
            now
          );
        const id = Number(info.lastInsertRowid);

        checkAndDeduct('hielo_3kg', hieloQty, id);
        checkAndDeduct('paca_24', pacaQty, id);
        checkAndDeduct('bolsa_6l', bolsa6lQty, id);

        logActivity(db, {
          userId: req.user!.id,
          userName: req.user!.fullName,
          userRole: req.user!.role,
          actionType: 'venta_directa',
          entityType: 'direct_sales',
          entityId: id,
          summary: `Venta directa registrada por ${totalAmount} COP (Botellones=${botellonExchangeQty + botellonNewQty}, Hielo=${hieloQty}, Pacas=${pacaQty}, 6L=${bolsa6lQty})`,
          amountCop: totalAmount,
          businessDate,
        });

        return id;
      })();

      res.status(201).json({ id: saleId, totalAmount });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Error al registrar venta directa.' });
    }
  });

  // ==================== DRIVERS & DELIVERIES ====================
  app.get('/api/v1/drivers', requireAuth, requireRole('jefe', 'admin_semana', 'admin_domingo'), (_req, res) => {
    const drivers = db
      .prepare(
        `SELECT id, full_name as fullName, document_number as documentNumber, phone, vehicle_plate as vehiclePlate,
                moto_rental_rate as motoRentalRate, active, linked_user_id as linkedUserId, is_demo as isDemo
         FROM drivers ORDER BY active DESC, full_name ASC`
      )
      .all() as Array<{
      id: number;
      fullName: string;
      documentNumber: string;
      phone: string;
      vehiclePlate: string;
      motoRentalRate: number | null;
      active: number;
      linkedUserId: number | null;
      isDemo: number;
    }>;

    res.json({
      drivers: drivers.map((d) => ({ ...d, active: Boolean(d.active), isDemo: Boolean(d.isDemo) })),
    });
  });

  app.post('/api/v1/drivers', requireAuth, requirePermission('register_deliveries'), (req: AuthenticatedRequest, res) => {
    const fullName = String(req.body?.fullName || '').trim();
    const documentNumber = String(req.body?.documentNumber || '').trim();
    const phone = String(req.body?.phone || '').trim();
    const vehiclePlate = String(req.body?.vehiclePlate || '').trim().toUpperCase();
    const motoRentalRate =
      req.body?.motoRentalRate === null || req.body?.motoRentalRate === '' || req.body?.motoRentalRate === undefined
        ? null
        : toSafeInt(req.body.motoRentalRate, 0);

    if (fullName.length < 3) {
      res.status(400).json({ error: 'Ingrese el nombre completo del domiciliario.' });
      return;
    }

    const now = getColombiaTimestamp();
    const info = db
      .prepare(
        `INSERT INTO drivers (full_name, document_number, phone, vehicle_plate, moto_rental_rate, active, is_demo, created_at)
         VALUES (?, ?, ?, ?, ?, 1, 0, ?)`
      )
      .run(fullName, documentNumber, phone, vehiclePlate, motoRentalRate, now);

    logActivity(db, {
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      actionType: 'registrar_domiciliario',
      entityType: 'drivers',
      entityId: info.lastInsertRowid,
      summary: `Domiciliario registrado: ${fullName} (Placa ${vehiclePlate || 'N/A'})`,
      businessDate: getColombiaDate(),
    });

    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  app.patch('/api/v1/drivers/:id', requireAuth, requirePermission('register_deliveries'), (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM drivers WHERE id = ?').get(id) as
      | { id: number; full_name: string; active: number }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Domiciliario no encontrado.' });
      return;
    }
    const active = req.body?.active !== undefined ? (req.body.active ? 1 : 0) : existing.active;
    const phone = req.body?.phone !== undefined ? String(req.body.phone).trim() : undefined;
    const vehiclePlate = req.body?.vehiclePlate !== undefined ? String(req.body.vehiclePlate).trim().toUpperCase() : undefined;
    const motoRentalRate =
      req.body?.motoRentalRate !== undefined
        ? req.body.motoRentalRate === null || req.body.motoRentalRate === ''
          ? null
          : toSafeInt(req.body.motoRentalRate, 0)
        : undefined;

    db.prepare(
      `UPDATE drivers SET active = ?,
         phone = COALESCE(?, phone),
         vehicle_plate = COALESCE(?, vehicle_plate),
         moto_rental_rate = CASE WHEN ? = 1 THEN ? ELSE moto_rental_rate END
       WHERE id = ?`
    ).run(active, phone ?? null, vehiclePlate ?? null, motoRentalRate !== undefined ? 1 : 0, motoRentalRate ?? null, id);

    res.json({ ok: true });
  });

  app.get('/api/v1/deliveries/day', requireAuth, requireRole('jefe', 'admin_semana', 'admin_domingo'), (req, res) => {
    const businessDate = String(req.query.date || getColombiaDate());
    const dispatchesRaw = db
      .prepare(
        `SELECT dd.id, dd.business_date as businessDate, dd.driver_id as driverId, d.full_name as driverName,
                dd.trip_number as tripNumber, dd.dispatched_at as dispatchedAt,
                dd.botellones_out as botellonesOut, dd.hielo_out as hieloOut, dd.pacas_out as pacasOut, dd.bolsas_6l_out as bolsas6lOut,
                dd.recorded_by_name as recordedByName, dd.notes
         FROM delivery_dispatches dd
         JOIN drivers d ON d.id = dd.driver_id
         WHERE dd.business_date = ?
         ORDER BY dd.id DESC`
      )
      .all(businessDate) as Array<{
      id: number;
      businessDate: string;
      driverId: number;
      driverName: string;
      tripNumber: number;
      dispatchedAt: string;
      botellonesOut: number;
      hieloOut: number;
      pacasOut: number;
      bolsas6lOut: number;
      recordedByName: string;
      notes: string;
    }>;

    const returnsRaw = db
      .prepare(
        `SELECT id, dispatch_id as dispatchId, business_date as businessDate, driver_id as driverId, returned_at as returnedAt,
                botellones_empty_returned as botellonesEmptyReturned, botellones_full_returned as botellonesFullReturned,
                botellones_new_sold as botellonesNewSold, botellones_exchange_sold as botellonesExchangeSold,
                hielo_returned as hieloReturned, pacas_returned as pacasReturned, bolsas_6l_returned as bolsas6lReturned,
                hielo_sold as hieloSold, pacas_sold as pacasSold, bolsas_6l_sold as bolsas6lSold,
                public_total as publicTotal, company_total as companyTotal, driver_margin as driverMargin,
                recorded_by_name as recordedByName, notes
         FROM delivery_returns WHERE business_date = ?`
      )
      .all(businessDate) as Array<{ dispatchId: number } & Record<string, unknown>>;

    const returnByDispatch = new Map<number, unknown>();
    for (const r of returnsRaw) returnByDispatch.set(r.dispatchId, r);

    const dispatches = dispatchesRaw.map((d) => ({
      ...d,
      returnRecord: returnByDispatch.get(d.id) ?? null,
    }));

    const settlements = buildDriverSettlements(db, businessDate);
    res.json({ businessDate, dayClosed: isDayClosed(db, businessDate), dispatches, settlements });
  });

  app.post('/api/v1/deliveries/dispatches', requireAuth, requirePermission('register_deliveries'), (req: AuthenticatedRequest, res) => {
    const businessDate = String(req.body?.businessDate || getColombiaDate());
    if (isDayClosed(db, businessDate)) {
      res.status(409).json({ error: `La jornada ${businessDate} ya está cerrada.` });
      return;
    }

    const driverId = Number(req.body?.driverId);
    const botellonesOut = toSafeInt(req.body?.botellonesOut, 0);
    const hieloOut = toSafeInt(req.body?.hieloOut, 0);
    const pacasOut = toSafeInt(req.body?.pacasOut, 0);
    const bolsas6lOut = toSafeInt(req.body?.bolsas6lOut, 0);
    const notes = String(req.body?.notes || '').trim();

    if (botellonesOut > 5) {
      res.status(400).json({ error: 'Capacidad máxima superada: un domiciliario puede transportar máximo 5 botellones por viaje.' });
      return;
    }
    if (botellonesOut + hieloOut + pacasOut + bolsas6lOut === 0) {
      res.status(400).json({ error: 'La salida debe incluir al menos un producto.' });
      return;
    }

    const driver = db.prepare('SELECT id, full_name, active FROM drivers WHERE id = ?').get(driverId) as
      | { id: number; full_name: string; active: number }
      | undefined;
    if (!driver || !driver.active) {
      res.status(400).json({ error: 'Domiciliario inválido o inactivo.' });
      return;
    }

    const now = getColombiaTimestamp();

    try {
      const dispatchInfo = db.transaction(() => {
        const tripRow = db
          .prepare('SELECT COALESCE(MAX(trip_number), 0) as maxTrip FROM delivery_dispatches WHERE business_date = ? AND driver_id = ?')
          .get(businessDate, driverId) as { maxTrip: number };
        const tripNumber = tripRow.maxTrip + 1;

        const info = db
          .prepare(
            `INSERT INTO delivery_dispatches (business_date, driver_id, trip_number, dispatched_at, botellones_out, hielo_out, pacas_out, bolsas_6l_out, recorded_by, recorded_by_name, notes)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(businessDate, driverId, tripNumber, now, botellonesOut, hieloOut, pacasOut, bolsas6lOut, req.user!.id, req.user!.fullName, notes);
        const id = Number(info.lastInsertRowid);

        const deduct = (code: ProductCode, qty: number) => {
          if (qty <= 0) return;
          const prod = db.prepare('SELECT name, current_stock FROM products WHERE code = ?').get(code) as {
            name: string;
            current_stock: number;
          };
          if (prod.current_stock < qty) {
            throw new Error(`Inventario insuficiente de ${prod.name}: disponibles ${prod.current_stock}, requeridos ${qty}.`);
          }
          const after = prod.current_stock - qty;
          db.prepare('UPDATE products SET current_stock = ?, updated_at = ? WHERE code = ?').run(after, now, code);
          db.prepare(
            `INSERT INTO inventory_movements (business_date, product_code, movement_type, quantity_delta, balance_before, balance_after, reference_type, reference_id, user_id, user_name, notes, created_at)
             VALUES (?, ?, 'salida_domiciliario', ?, ?, ?, 'delivery_dispatch', ?, ?, ?, ?, ?)`
          ).run(businessDate, code, -qty, prod.current_stock, after, id, req.user!.id, req.user!.fullName, `Salida Viaje #${tripNumber} - ${driver.full_name}`, now);
        };

        deduct('hielo_3kg', hieloOut);
        deduct('paca_24', pacasOut);
        deduct('bolsa_6l', bolsas6lOut);

        logActivity(db, {
          userId: req.user!.id,
          userName: req.user!.fullName,
          userRole: req.user!.role,
          actionType: 'salida_domiciliario',
          entityType: 'delivery_dispatches',
          entityId: id,
          summary: `Salida Viaje #${tripNumber} (${driver.full_name}): Bot=${botellonesOut}, Hielo=${hieloOut}, Pacas=${pacasOut}, 6L=${bolsas6lOut}`,
          businessDate,
        });

        return { id, tripNumber };
      })();

      res.status(201).json(dispatchInfo);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Error al registrar salida.' });
    }
  });

  app.post('/api/v1/deliveries/returns', requireAuth, requirePermission('register_deliveries'), (req: AuthenticatedRequest, res) => {
    const dispatchId = Number(req.body?.dispatchId);
    const dispatch = db.prepare('SELECT * FROM delivery_dispatches WHERE id = ?').get(dispatchId) as
      | {
          id: number;
          business_date: string;
          driver_id: number;
          trip_number: number;
          botellones_out: number;
          hielo_out: number;
          pacas_out: number;
          bolsas_6l_out: number;
        }
      | undefined;

    if (!dispatch) {
      res.status(404).json({ error: 'Salida de domiciliario no encontrada.' });
      return;
    }
    if (isDayClosed(db, dispatch.business_date)) {
      res.status(409).json({ error: `La jornada ${dispatch.business_date} ya está cerrada.` });
      return;
    }
    const existingRet = db.prepare('SELECT id FROM delivery_returns WHERE dispatch_id = ?').get(dispatchId);
    if (existingRet) {
      res.status(409).json({ error: 'Este viaje ya tiene un retorno registrado.' });
      return;
    }

    const botellonesFullReturned = toSafeInt(req.body?.botellonesFullReturned, 0);
    const botellonesNewSold = toSafeInt(req.body?.botellonesNewSold, 0);
    const botellonesEmptyReturned = toSafeInt(req.body?.botellonesEmptyReturned, 0);
    const hieloReturned = toSafeInt(req.body?.hieloReturned, 0);
    const pacasReturned = toSafeInt(req.body?.pacasReturned, 0);
    const bolsas6lReturned = toSafeInt(req.body?.bolsas6lReturned, 0);
    const notes = String(req.body?.notes || '').trim();

    if (botellonesFullReturned + botellonesNewSold > dispatch.botellones_out) {
      res.status(400).json({
        error: `Los botellones llenos devueltos (${botellonesFullReturned}) más botellones nuevos vendidos (${botellonesNewSold}) no pueden superar los ${dispatch.botellones_out} retirados.`,
      });
      return;
    }
    const botellonesExchangeSold = dispatch.botellones_out - botellonesFullReturned - botellonesNewSold;
    if (botellonesEmptyReturned > dispatch.botellones_out - botellonesFullReturned) {
      res.status(400).json({ error: 'Los botellones vacíos devueltos superan los botellones vendidos.' });
      return;
    }
    if (hieloReturned > dispatch.hielo_out || pacasReturned > dispatch.pacas_out || bolsas6lReturned > dispatch.bolsas_6l_out) {
      res.status(400).json({ error: 'Las unidades devueltas no pueden superar las cantidades retiradas en este viaje.' });
      return;
    }

    const hieloSold = dispatch.hielo_out - hieloReturned;
    const pacasSold = dispatch.pacas_out - pacasReturned;
    const bolsas6lSold = dispatch.bolsas_6l_out - bolsas6lReturned;

    const products = getEffectiveProductsForDate(db, dispatch.business_date);
    const map = Object.fromEntries(products.map((p) => [p.code, p])) as Record<ProductCode, (typeof products)[0]>;

    const botPublic = map.botellon_agua.publicPrice ?? 5000;
    const botPref = map.botellon_agua.preferentialPrice ?? 5000;
    const botContainer = map.botellon_agua.containerPrice ?? 18000;
    const hieloPublic = map.hielo_3kg.publicPrice ?? 5000;
    const hieloPref = map.hielo_3kg.preferentialPrice ?? 4500;
    const pacaPref = map.paca_24.preferentialPrice ?? 5000;
    const pacaPublic = map.paca_24.publicPrice ?? pacaPref; // Pending public price falls back to pref for margin calc until Jefe sets public price
    const bolsa6lPublic = map.bolsa_6l.publicPrice ?? 2000;
    const bolsa6lPref = map.bolsa_6l.preferentialPrice ?? 1700;

    const publicTotal =
      botellonesExchangeSold * botPublic +
      botellonesNewSold * (botPublic + botContainer) +
      hieloSold * hieloPublic +
      pacasSold * pacaPublic +
      bolsas6lSold * bolsa6lPublic;

    const companyTotal =
      botellonesExchangeSold * botPref +
      botellonesNewSold * (botPref + botContainer) +
      hieloSold * hieloPref +
      pacasSold * pacaPref +
      bolsas6lSold * bolsa6lPref;

    const driverMargin = publicTotal - companyTotal;
    const now = getColombiaTimestamp();

    const returnId = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO delivery_returns (
             dispatch_id, business_date, driver_id, returned_at,
             botellones_empty_returned, botellones_full_returned, botellones_new_sold, botellones_exchange_sold,
             hielo_returned, pacas_returned, bolsas_6l_returned,
             hielo_sold, pacas_sold, bolsas_6l_sold,
             public_total, company_total, driver_margin, recorded_by, recorded_by_name, notes
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          dispatchId,
          dispatch.business_date,
          dispatch.driver_id,
          now,
          botellonesEmptyReturned,
          botellonesFullReturned,
          botellonesNewSold,
          botellonesExchangeSold,
          hieloReturned,
          pacasReturned,
          bolsas6lReturned,
          hieloSold,
          pacasSold,
          bolsas6lSold,
          publicTotal,
          companyTotal,
          driverMargin,
          req.user!.id,
          req.user!.fullName,
          notes
        );
      const id = Number(info.lastInsertRowid);

      const restock = (code: ProductCode, qty: number) => {
        if (qty <= 0) return;
        const prod = db.prepare('SELECT current_stock FROM products WHERE code = ?').get(code) as { current_stock: number };
        const after = prod.current_stock + qty;
        db.prepare('UPDATE products SET current_stock = ?, updated_at = ? WHERE code = ?').run(after, now, code);
        db.prepare(
          `INSERT INTO inventory_movements (business_date, product_code, movement_type, quantity_delta, balance_before, balance_after, reference_type, reference_id, user_id, user_name, notes, created_at)
           VALUES (?, ?, 'retorno_domiciliario', ?, ?, ?, 'delivery_return', ?, ?, ?, ?, ?)`
        ).run(dispatch.business_date, code, qty, prod.current_stock, after, id, req.user!.id, req.user!.fullName, `Retorno no vendido Viaje #${dispatch.trip_number}`, now);
      };

      restock('hielo_3kg', hieloReturned);
      restock('paca_24', pacasReturned);
      restock('bolsa_6l', bolsas6lReturned);

      logActivity(db, {
        userId: req.user!.id,
        userName: req.user!.fullName,
        userRole: req.user!.role,
        actionType: 'retorno_domiciliario',
        entityType: 'delivery_returns',
        entityId: id,
        summary: `Retorno Viaje #${dispatch.trip_number}: venta público=${publicTotal} COP, empresa=${companyTotal} COP, margen=${driverMargin} COP`,
        amountCop: companyTotal,
        businessDate: dispatch.business_date,
      });

      return id;
    })();

    res.status(201).json({ id: returnId, publicTotal, companyTotal, driverMargin });
  });

  app.post('/api/v1/deliveries/settlements', requireAuth, requirePermission('register_deliveries'), (req: AuthenticatedRequest, res) => {
    const businessDate = String(req.body?.businessDate || getColombiaDate());
    if (isDayClosed(db, businessDate)) {
      res.status(409).json({ error: `La jornada ${businessDate} ya está cerrada.` });
      return;
    }
    const driverId = Number(req.body?.driverId);
    const cashDelivered = toSafeInt(req.body?.cashDelivered, 0);
    const notes = String(req.body?.notes || '').trim();

    const summary = buildDriverSettlements(db, businessDate).find((s) => s.driverId === driverId);
    if (!summary) {
      res.status(404).json({ error: 'Domiciliario no encontrado.' });
      return;
    }
    if (summary.pendingReturnsCount > 0) {
      res.status(400).json({ error: 'Debe registrar el retorno de todos los viajes del domiciliario antes de liquidar.' });
      return;
    }

    const motoRentalFee =
      req.body?.motoRentalFee !== undefined ? toSafeInt(req.body.motoRentalFee, summary.motoRentalFee) : summary.motoRentalFee;
    const totalDueToCompany = summary.totalCompanyProductsDue + motoRentalFee;
    const pendingDifference = totalDueToCompany - cashDelivered;
    const now = getColombiaTimestamp();

    db.prepare(
      `INSERT INTO driver_settlements (
         business_date, driver_id, total_public_sales, total_company_products_due, driver_gross_margin,
         moto_rental_fee, total_due_to_company, cash_delivered, pending_difference, settled_by, settled_by_name, notes, settled_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(business_date, driver_id) DO UPDATE SET
         total_public_sales = excluded.total_public_sales,
         total_company_products_due = excluded.total_company_products_due,
         driver_gross_margin = excluded.driver_gross_margin,
         moto_rental_fee = excluded.moto_rental_fee,
         total_due_to_company = excluded.total_due_to_company,
         cash_delivered = excluded.cash_delivered,
         pending_difference = excluded.pending_difference,
         settled_by = excluded.settled_by,
         settled_by_name = excluded.settled_by_name,
         notes = excluded.notes,
         settled_at = excluded.settled_at`
    ).run(
      businessDate,
      driverId,
      summary.totalPublicSales,
      summary.totalCompanyProductsDue,
      summary.driverGrossMargin,
      motoRentalFee,
      totalDueToCompany,
      cashDelivered,
      pendingDifference,
      req.user!.id,
      req.user!.fullName,
      notes,
      now
    );

    logActivity(db, {
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      actionType: 'liquidacion_domiciliario',
      entityType: 'driver_settlements',
      entityId: `${businessDate}:${driverId}`,
      summary: `Liquidación ${summary.driverName}: a entregar=${totalDueToCompany} COP (incl. moto=${motoRentalFee}), entregado=${cashDelivered} COP, saldo=${pendingDifference} COP`,
      amountCop: cashDelivered,
      businessDate,
    });

    res.json({ ok: true, totalDueToCompany, pendingDifference });
  });

  // ==================== PHASE 2: MATERIALS (TAPAS, BANDAS, CHEMICALS) ====================
  app.get('/api/v1/materials', requireAuth, (req: AuthenticatedRequest, res) => {
    const businessDate = String(req.query.date || getColombiaDate());
    const isOperario = req.user!.role === 'operario';
    const current = db.prepare('SELECT * FROM materials_daily WHERE business_date = ?').get(businessDate) as
      | Record<string, unknown>
      | undefined;

    const prev = db
      .prepare('SELECT bandas_final_available, tapas_final FROM materials_daily WHERE business_date < ? ORDER BY business_date DESC LIMIT 1')
      .get(businessDate) as { bandas_final_available: number; tapas_final: number } | undefined;

    const chemicals = db
      .prepare('SELECT code, name, status, updated_by_name as updatedByName, notes, updated_at as updatedAt FROM chemical_statuses')
      .all();

    const record = current
      ? {
          id: current.id,
          businessDate: current.business_date,
          bandasPreviousEmployees: current.bandas_previous_employees,
          bandasReceivedFromBoss: isOperario ? 0 : current.bandas_received_from_boss,
          bandasDeliveredToEmployees: current.bandas_delivered_to_employees,
          bandasFinalAvailable: current.bandas_final_available,
          bandasUsed: current.bandas_used,
          tapasPrevious: current.tapas_previous,
          tapasEntered: current.tapas_entered,
          tapasUsed: current.tapas_used,
          tapasFinal: current.tapas_final,
          verifiedWithEmployees: current.verified_with_employees,
          notes: current.notes,
          recordedByName: current.recorded_by_name,
          updatedAt: current.updated_at,
        }
      : {
          id: 0,
          businessDate,
          bandasPreviousEmployees: prev?.bandas_final_available ?? 0,
          bandasReceivedFromBoss: 0,
          bandasDeliveredToEmployees: 0,
          bandasFinalAvailable: prev?.bandas_final_available ?? 0,
          bandasUsed: 0,
          tapasPrevious: prev?.tapas_final ?? 0,
          tapasEntered: 0,
          tapasUsed: 0,
          tapasFinal: prev?.tapas_final ?? 0,
          verifiedWithEmployees: '',
          notes: '',
          recordedByName: '',
          updatedAt: '',
        };

    res.json({ businessDate, dayClosed: isDayClosed(db, businessDate), record, chemicals });
  });

  app.post('/api/v1/materials', requireAuth, requirePermission('register_materials'), (req: AuthenticatedRequest, res) => {
    const businessDate = String(req.body?.businessDate || getColombiaDate());
    if (isDayClosed(db, businessDate)) {
      res.status(409).json({ error: `La jornada ${businessDate} ya está cerrada.` });
      return;
    }

    const isOperario = req.user!.role === 'operario';
    const existingRow = db
      .prepare('SELECT bandas_received_from_boss, tapas_previous, tapas_entered FROM materials_daily WHERE business_date = ?')
      .get(businessDate) as { bandas_received_from_boss: number; tapas_previous: number; tapas_entered: number } | undefined;

    const prevRow = db
      .prepare('SELECT tapas_final FROM materials_daily WHERE business_date < ? ORDER BY business_date DESC LIMIT 1')
      .get(businessDate) as { tapas_final: number } | undefined;

    const bandasPreviousEmployees = toSafeInt(req.body?.bandasPreviousEmployees, 0);
    // Only Administrator or Jefe records packages of bandas received from the Jefe
    const bandasReceivedFromBoss = isOperario
      ? existingRow?.bandas_received_from_boss ?? 0
      : toSafeInt(req.body?.bandasReceivedFromBoss, 0);
    const bandasDeliveredToEmployees = toSafeInt(req.body?.bandasDeliveredToEmployees, 0);
    const bandasFinalAvailable = toSafeInt(req.body?.bandasFinalAvailable, 0);

    // Only plant employees (operario) register and count tapas; Admin/Jefe do not modify tapas counts
    const tapasPrevious = isOperario
      ? toSafeInt(req.body?.tapasPrevious, 0)
      : existingRow
        ? existingRow.tapas_previous
        : (prevRow?.tapas_final ?? 0);
    const tapasEntered = isOperario
      ? toSafeInt(req.body?.tapasEntered, 0)
      : existingRow
        ? existingRow.tapas_entered
        : 0;

    const verifiedWithEmployees = String(req.body?.verifiedWithEmployees || '').trim();
    const notes = String(req.body?.notes || '').trim();

    const bandasUsed = bandasPreviousEmployees + bandasDeliveredToEmployees - bandasFinalAvailable;
    if (bandasUsed < 0) {
      res.status(400).json({ error: 'Las bandas finales disponibles superan las bandas anteriores más las entregadas.' });
      return;
    }
    const tapasUsed = bandasUsed;
    const tapasFinal = tapasPrevious + tapasEntered - tapasUsed;
    if (isOperario && tapasFinal < 0) {
      res.status(400).json({ error: 'Las tapas utilizadas (según bandas) superan las tapas anteriores más las ingresadas.' });
      return;
    }

    const now = getColombiaTimestamp();
    db.prepare(
      `INSERT INTO materials_daily (
         business_date, bandas_previous_employees, bandas_received_from_boss, bandas_delivered_to_employees,
         bandas_final_available, bandas_used, tapas_previous, tapas_entered, tapas_used, tapas_final,
         verified_with_employees, notes, recorded_by, recorded_by_name, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(business_date) DO UPDATE SET
         bandas_previous_employees = excluded.bandas_previous_employees,
         bandas_received_from_boss = excluded.bandas_received_from_boss,
         bandas_delivered_to_employees = excluded.bandas_delivered_to_employees,
         bandas_final_available = excluded.bandas_final_available,
         bandas_used = excluded.bandas_used,
         tapas_previous = excluded.tapas_previous,
         tapas_entered = excluded.tapas_entered,
         tapas_used = excluded.tapas_used,
         tapas_final = excluded.tapas_final,
         verified_with_employees = excluded.verified_with_employees,
         notes = excluded.notes,
         recorded_by = excluded.recorded_by,
         recorded_by_name = excluded.recorded_by_name,
         updated_at = excluded.updated_at`
    ).run(
      businessDate,
      bandasPreviousEmployees,
      bandasReceivedFromBoss,
      bandasDeliveredToEmployees,
      bandasFinalAvailable,
      bandasUsed,
      tapasPrevious,
      tapasEntered,
      tapasUsed,
      tapasFinal,
      verifiedWithEmployees,
      notes,
      req.user!.id,
      req.user!.fullName,
      now
    );

    logActivity(db, {
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      actionType: 'control_tapas_bandas',
      entityType: 'materials_daily',
      entityId: businessDate,
      summary: isOperario
        ? `Registro de tapas y bandas ${businessDate}: bandas usadas=${bandasUsed}, tapas finales=${tapasFinal}`
        : `Control de bandas ${businessDate}: bandas usadas=${bandasUsed} (saldo de tapas sujeto a conteo de empleados)`,
      businessDate,
    });

    res.json({ ok: true, bandasUsed, tapasUsed, tapasFinal });
  });

  app.patch('/api/v1/materials/chemicals/:code', requireAuth, requirePermission('register_materials'), (req: AuthenticatedRequest, res) => {
    const code = String(req.params.code);
    const status = String(req.body?.status || '');
    const notes = String(req.body?.notes || '').trim();
    if (!['disponible', 'por_agotarse', 'agotado'].includes(status)) {
      res.status(400).json({ error: 'Estado de químico inválido.' });
      return;
    }
    const existing = db.prepare('SELECT name FROM chemical_statuses WHERE code = ?').get(code) as { name: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Químico no encontrado.' });
      return;
    }
    db.prepare('UPDATE chemical_statuses SET status = ?, updated_by = ?, updated_by_name = ?, notes = ?, updated_at = ? WHERE code = ?').run(
      status,
      req.user!.id,
      req.user!.fullName,
      notes,
      getColombiaTimestamp(),
      code
    );
    logActivity(db, {
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      actionType: 'estado_quimico',
      entityType: 'chemical_statuses',
      entityId: code,
      summary: `Estado químico ${existing.name} actualizado a "${status}"`,
      businessDate: getColombiaDate(),
    });
    res.json({ ok: true });
  });

  // ==================== SUPPLY / PACKAGING REPLENISHMENT REQUESTS ====================
  app.get(
    '/api/v1/materials/supply-requests',
    requireAuth,
    requireRole('jefe', 'admin_semana', 'admin_domingo', 'operario'),
    (_req, res) => {
      const requests = db
        .prepare(
          `SELECT id, business_date as businessDate, category, item_name as itemName,
                  quantity_note as quantityNote, urgency, status,
                  requested_by_name as requestedByName, forwarded_by_name as forwardedByName,
                  resolved_by_name as resolvedByName, notes,
                  created_at as createdAt, updated_at as updatedAt
           FROM supply_requests
           ORDER BY CASE status WHEN 'solicitado_operario' THEN 1 WHEN 'solicitado_al_jefe' THEN 2 ELSE 3 END, id DESC
           LIMIT 80`
        )
        .all();
      res.json({ requests });
    }
  );

  app.post('/api/v1/materials/supply-requests', requireAuth, requirePermission('request_supplies'), (req: AuthenticatedRequest, res) => {
    const businessDate = String(req.body?.businessDate || getColombiaDate());
    const category = String(req.body?.category || 'empaque');
    const itemName = String(req.body?.itemName || '').trim();
    const quantityNote = String(req.body?.quantityNote || '').trim();
    const urgency = String(req.body?.urgency || 'normal');
    const notes = String(req.body?.notes || '').trim();

    if (!['empaque', 'sellado', 'limpieza', 'quimico'].includes(category)) {
      res.status(400).json({ error: 'Categoría de insumo inválida.' });
      return;
    }
    if (!itemName || itemName.length < 3) {
      res.status(400).json({ error: 'Indique el material de empaque o insumo requerido.' });
      return;
    }
    if (!['normal', 'urgente'].includes(urgency)) {
      res.status(400).json({ error: 'Nivel de urgencia inválido.' });
      return;
    }

    const now = getColombiaTimestamp();
    const isAdminOrBoss = req.user!.role !== 'operario';
    const initialStatus = isAdminOrBoss ? 'solicitado_al_jefe' : 'solicitado_operario';
    const forwardedBy = isAdminOrBoss ? req.user!.id : null;
    const forwardedByName = isAdminOrBoss ? req.user!.fullName : null;

    const info = db
      .prepare(
        `INSERT INTO supply_requests (business_date, category, item_name, quantity_note, urgency, status, requested_by, requested_by_name, forwarded_by, forwarded_by_name, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        businessDate,
        category,
        itemName,
        quantityNote,
        urgency,
        initialStatus,
        req.user!.id,
        req.user!.fullName,
        forwardedBy,
        forwardedByName,
        notes,
        now,
        now
      );

    logActivity(db, {
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      actionType: 'solicitar_insumo',
      entityType: 'supply_requests',
      entityId: info.lastInsertRowid,
      summary: `Solicitud de insumo (${urgency}): ${itemName}${quantityNote ? ` (${quantityNote})` : ''}`,
      businessDate,
    });

    res.status(201).json({ id: Number(info.lastInsertRowid), status: initialStatus });
  });

  app.patch(
    '/api/v1/materials/supply-requests/:id',
    requireAuth,
    requireRole('jefe', 'admin_semana', 'admin_domingo'),
    (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      const nextStatus = String(req.body?.status || '');
      const notes = req.body?.notes !== undefined ? String(req.body.notes).trim() : undefined;

      if (!['solicitado_al_jefe', 'comprado_atendido'].includes(nextStatus)) {
        res.status(400).json({ error: 'Estado de solicitud inválido.' });
        return;
      }
      if (nextStatus === 'comprado_atendido' && req.user!.role !== 'jefe') {
        res.status(403).json({ error: 'Solo el Jefe / Propietario confirma la compra y entrega del insumo.' });
        return;
      }

      const existing = db.prepare('SELECT * FROM supply_requests WHERE id = ?').get(id) as
        | { id: number; item_name: string; status: string; notes: string; business_date: string }
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Solicitud de insumo no encontrada.' });
        return;
      }

      const now = getColombiaTimestamp();
      if (nextStatus === 'solicitado_al_jefe') {
        db.prepare(
          `UPDATE supply_requests SET status = 'solicitado_al_jefe', forwarded_by = ?, forwarded_by_name = ?, notes = COALESCE(?, notes), updated_at = ? WHERE id = ?`
        ).run(req.user!.id, req.user!.fullName, notes ?? null, now, id);
      } else {
        db.prepare(
          `UPDATE supply_requests SET status = 'comprado_atendido', resolved_by = ?, resolved_by_name = ?, notes = COALESCE(?, notes), updated_at = ? WHERE id = ?`
        ).run(req.user!.id, req.user!.fullName, notes ?? null, now, id);
      }

      logActivity(db, {
        userId: req.user!.id,
        userName: req.user!.fullName,
        userRole: req.user!.role,
        actionType: 'actualizar_solicitud_insumo',
        entityType: 'supply_requests',
        entityId: id,
        summary: `Solicitud #${id} (${existing.item_name}) -> ${nextStatus}`,
        businessDate: getColombiaDate(),
      });

      res.json({ ok: true });
    }
  );

  // ==================== PHASE 2: CASH REGISTER (CAJA) ====================
  app.get('/api/v1/cash', requireAuth, requireRole('jefe', 'admin_semana', 'admin_domingo'), (req, res) => {
    const businessDate = String(req.query.date || getColombiaDate());
    res.json({ ...buildCashSummary(db, businessDate), dayClosed: isDayClosed(db, businessDate) });
  });

  app.post('/api/v1/cash/movements', requireAuth, requirePermission('register_cash'), (req: AuthenticatedRequest, res) => {
    const businessDate = String(req.body?.businessDate || getColombiaDate());
    if (isDayClosed(db, businessDate)) {
      res.status(409).json({ error: `La jornada ${businessDate} ya está cerrada.` });
      return;
    }
    const movementType = String(req.body?.movementType || '');
    const concept = String(req.body?.concept || '').trim();
    const amount = toSafeInt(req.body?.amount, 0);
    const notes = String(req.body?.notes || '').trim();

    if (!['ingreso', 'gasto', 'retiro', 'anticipo'].includes(movementType)) {
      res.status(400).json({ error: 'Tipo de movimiento inválido.' });
      return;
    }
    if (!concept || amount <= 0) {
      res.status(400).json({ error: 'Concepto y valor mayor a cero son obligatorios.' });
      return;
    }

    const base = Number(getAppConfigValue(db, 'cash_base_amount', '50000')) || 50000;
    db.prepare(`INSERT OR IGNORE INTO cash_sessions (business_date, opening_base, next_day_base, status) VALUES (?, ?, ?, 'abierta')`).run(
      businessDate,
      base,
      base
    );

    const info = db
      .prepare(
        `INSERT INTO cash_movements (business_date, movement_type, concept, amount, recorded_by, recorded_by_name, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(businessDate, movementType, concept, amount, req.user!.id, req.user!.fullName, notes, getColombiaTimestamp());

    logActivity(db, {
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      actionType: `caja_${movementType}`,
      entityType: 'cash_movements',
      entityId: info.lastInsertRowid,
      summary: `Movimiento de caja (${movementType}): ${concept} por ${amount} COP`,
      amountCop: amount,
      businessDate,
    });

    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  app.post('/api/v1/cash/close', requireAuth, requirePermission('register_cash'), (req: AuthenticatedRequest, res) => {
    const businessDate = String(req.body?.businessDate || getColombiaDate());
    if (isDayClosed(db, businessDate)) {
      res.status(409).json({ error: `La jornada ${businessDate} ya está cerrada.` });
      return;
    }
    const countedCash = toSafeInt(req.body?.countedCash, -1);
    const notes = String(req.body?.notes || '').trim();
    if (countedCash < 0) {
      res.status(400).json({ error: 'El efectivo contado debe ser mayor o igual a cero.' });
      return;
    }

    const summary = buildCashSummary(db, businessDate);
    const nextDayBase = summary.nextDayBase;
    const difference = countedCash - summary.expectedCash;
    const surplusToCompany = countedCash - nextDayBase;
    const now = getColombiaTimestamp();

    db.prepare(
      `INSERT INTO cash_sessions (business_date, opening_base, counted_cash, expected_cash, difference, next_day_base, surplus_to_company, status, closed_by, closed_by_name, closed_at, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'cerrada', ?, ?, ?, ?)
       ON CONFLICT(business_date) DO UPDATE SET
         counted_cash = excluded.counted_cash,
         expected_cash = excluded.expected_cash,
         difference = excluded.difference,
         next_day_base = excluded.next_day_base,
         surplus_to_company = excluded.surplus_to_company,
         status = 'cerrada',
         closed_by = excluded.closed_by,
         closed_by_name = excluded.closed_by_name,
         closed_at = excluded.closed_at,
         notes = excluded.notes`
    ).run(
      businessDate,
      summary.openingBase,
      countedCash,
      summary.expectedCash,
      difference,
      nextDayBase,
      surplusToCompany,
      req.user!.id,
      req.user!.fullName,
      now,
      notes
    );

    logActivity(db, {
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      actionType: 'arqueo_caja',
      entityType: 'cash_sessions',
      entityId: businessDate,
      summary: `Arqueo de caja ${businessDate}: contado=${countedCash}, esperado=${summary.expectedCash}, base=${nextDayBase}, sobrante=${surplusToCompany} COP`,
      amountCop: countedCash,
      businessDate,
    });

    res.json({ ok: true, difference, surplusToCompany });
  });

  // ==================== PHASE 2: PURCHASES & EXPENSES ====================
  app.get('/api/v1/finance/purchases', requireAuth, requireRole('jefe'), (req, res) => {
    const month = String(req.query.month || getColombiaDate().slice(0, 7));
    const purchases = db
      .prepare(
        `SELECT id, business_date as businessDate, category, item_name as itemName, quantity, unit_label as unitLabel,
                total_cost as totalCost, payment_method as paymentMethod, supplier, recorded_by_name as recordedByName, notes, created_at as createdAt
         FROM purchases WHERE substr(business_date, 1, 7) = ? ORDER BY business_date DESC, id DESC`
      )
      .all(month);
    res.json({ month, purchases });
  });

  app.post('/api/v1/finance/purchases', requireAuth, requireRole('jefe'), (req: AuthenticatedRequest, res) => {
    const businessDate = String(req.body?.businessDate || getColombiaDate());
    const category = String(req.body?.category || '').trim();
    const itemName = String(req.body?.itemName || '').trim();
    const quantity = Number(req.body?.quantity || 0);
    const unitLabel = String(req.body?.unitLabel || 'unidad').trim();
    const totalCost = toSafeInt(req.body?.totalCost, -1);
    const supplier = String(req.body?.supplier || '').trim();
    const notes = String(req.body?.notes || '').trim();

    if (!category || !itemName || quantity <= 0 || totalCost < 0) {
      res.status(400).json({ error: 'Complete categoría, material/insumo, cantidad (>0) y valor total.' });
      return;
    }

    const info = db
      .prepare(
        `INSERT INTO purchases (business_date, category, item_name, quantity, unit_label, total_cost, payment_method, supplier, recorded_by, recorded_by_name, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'contado', ?, ?, ?, ?, ?)`
      )
      .run(businessDate, category, itemName, quantity, unitLabel, totalCost, supplier, req.user!.id, req.user!.fullName, notes, getColombiaTimestamp());

    logActivity(db, {
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      actionType: 'compra_contado',
      entityType: 'purchases',
      entityId: info.lastInsertRowid,
      summary: `Compra de contado: ${quantity} ${unitLabel} de ${itemName} por ${totalCost} COP`,
      amountCop: totalCost,
      businessDate,
    });

    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  app.get('/api/v1/finance/expenses', requireAuth, requireRole('jefe', 'admin_semana', 'admin_domingo'), (req: AuthenticatedRequest, res) => {
    const date = req.query.date ? String(req.query.date) : null;
    const month = String(req.query.month || getColombiaDate().slice(0, 7));

    // Admins only see daily operational expenses ('operacion_otros') for their shift date; Jefe can query all categories by month
    const expenses =
      req.user!.role === 'jefe' && !date
        ? db
            .prepare(
              `SELECT id, business_date as businessDate, category, description, amount, recorded_by_name as recordedByName, notes, created_at as createdAt
               FROM expenses WHERE substr(business_date, 1, 7) = ? ORDER BY business_date DESC, id DESC`
            )
            .all(month)
        : req.user!.role === 'jefe'
          ? db
              .prepare(
                `SELECT id, business_date as businessDate, category, description, amount, recorded_by_name as recordedByName, notes, created_at as createdAt
                 FROM expenses WHERE business_date = ? ORDER BY id DESC`
              )
              .all(date || getColombiaDate())
          : db
              .prepare(
                `SELECT id, business_date as businessDate, category, description, amount, recorded_by_name as recordedByName, notes, created_at as createdAt
                 FROM expenses WHERE business_date = ? AND category = 'operacion_otros' ORDER BY id DESC`
              )
              .all(date || getColombiaDate());

    res.json({ expenses });
  });

  app.post('/api/v1/finance/expenses', requireAuth, requirePermission('register_expenses'), (req: AuthenticatedRequest, res) => {
    const businessDate = String(req.body?.businessDate || getColombiaDate());
    const category = String(req.body?.category || '');
    const description = String(req.body?.description || '').trim();
    const amount = toSafeInt(req.body?.amount, 0);
    const notes = String(req.body?.notes || '').trim();
    const deductFromCash = Boolean(req.body?.deductFromCash);

    if (!['energia_electrica', 'agua_cruda', 'limpieza', 'operacion_otros'].includes(category)) {
      res.status(400).json({ error: 'Categoría de gasto inválida.' });
      return;
    }
    if (req.user!.role !== 'jefe' && ['energia_electrica', 'agua_cruda', 'limpieza'].includes(category)) {
      res.status(403).json({
        error:
          'Solo el Jefe registra pagos de energía eléctrica, agua cruda, jabón y elementos de limpieza. El administrador solo puede registrar gastos de operación.',
      });
      return;
    }
    if (!description || amount <= 0) {
      res.status(400).json({ error: 'Descripción y valor mayor a cero son obligatorios.' });
      return;
    }

    const now = getColombiaTimestamp();
    const expId = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO expenses (business_date, category, description, amount, recorded_by, recorded_by_name, notes, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(businessDate, category, description, amount, req.user!.id, req.user!.fullName, notes, now);

      if (deductFromCash && !isDayClosed(db, businessDate)) {
        const base = Number(getAppConfigValue(db, 'cash_base_amount', '50000')) || 50000;
        db.prepare(`INSERT OR IGNORE INTO cash_sessions (business_date, opening_base, next_day_base, status) VALUES (?, ?, ?, 'abierta')`).run(
          businessDate,
          base,
          base
        );
        db.prepare(
          `INSERT INTO cash_movements (business_date, movement_type, concept, amount, recorded_by, recorded_by_name, notes, created_at)
           VALUES (?, 'gasto', ?, ?, ?, ?, ?, ?)`
        ).run(businessDate, `Gasto: ${description}`, amount, req.user!.id, req.user!.fullName, notes, now);
      }

      logActivity(db, {
        userId: req.user!.id,
        userName: req.user!.fullName,
        userRole: req.user!.role,
        actionType: 'registrar_gasto',
        entityType: 'expenses',
        entityId: info.lastInsertRowid,
        summary: `Gasto (${category}): ${description} por ${amount} COP`,
        amountCop: amount,
        businessDate,
      });

      return Number(info.lastInsertRowid);
    })();

    res.status(201).json({ id: expId });
  });

  // ==================== PHASE 2: PAYROLL & ADVANCES ====================
  app.get('/api/v1/payroll/employees', requireAuth, requireRole('jefe', 'admin_semana', 'admin_domingo'), (req: AuthenticatedRequest, res) => {
    const isJefe = req.user!.role === 'jefe';
    const rows = db
      .prepare(
        `SELECT e.id, e.full_name, e.document_number, e.position, e.monthly_salary, e.linked_user_id, u.username as linked_username, e.active, e.is_demo
         FROM employees e
         LEFT JOIN users u ON u.id = e.linked_user_id
         ORDER BY e.active DESC, e.full_name ASC`
      )
      .all() as Array<{
      id: number;
      full_name: string;
      document_number: string;
      position: string;
      monthly_salary: number;
      linked_user_id: number | null;
      linked_username: string | null;
      active: number;
      is_demo: number;
    }>;

    res.json({
      employees: rows.map((e) => ({
        id: e.id,
        fullName: e.full_name,
        documentNumber: e.document_number,
        position: e.position,
        linkedUserId: e.linked_user_id,
        linkedUsername: e.linked_username,
        // Strictly hide private monthly salary from non-Jefe users!
        ...(isJefe ? { monthlySalary: e.monthly_salary } : {}),
        active: Boolean(e.active),
        isDemo: Boolean(e.is_demo),
      })),
    });
  });

  app.post('/api/v1/payroll/employees', requireAuth, requireRole('jefe'), (req: AuthenticatedRequest, res) => {
    const fullName = String(req.body?.fullName || '').trim();
    const documentNumber = String(req.body?.documentNumber || '').trim();
    const position = String(req.body?.position || 'Operario de planta').trim();
    const monthlySalary = toSafeInt(req.body?.monthlySalary, 0);
    const linkedUserId = req.body?.linkedUserId ? Number(req.body.linkedUserId) : null;

    if (fullName.length < 3 || monthlySalary <= 0) {
      res.status(400).json({ error: 'Nombre completo y salario mensual (>0) son obligatorios.' });
      return;
    }

    if (linkedUserId) {
      const userRow = db.prepare('SELECT id FROM users WHERE id = ?').get(linkedUserId);
      if (!userRow) {
        res.status(400).json({ error: 'La cuenta de usuario vinculada no existe.' });
        return;
      }
      db.prepare('UPDATE employees SET linked_user_id = NULL WHERE linked_user_id = ?').run(linkedUserId);
    }

    const info = db
      .prepare(
        `INSERT INTO employees (full_name, document_number, position, monthly_salary, linked_user_id, active, is_demo, created_at)
         VALUES (?, ?, ?, ?, ?, 1, 0, ?)`
      )
      .run(fullName, documentNumber, position, monthlySalary, linkedUserId, getColombiaTimestamp());

    logActivity(db, {
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      actionType: 'registrar_empleado',
      entityType: 'employees',
      entityId: info.lastInsertRowid,
      summary: `Empleado registrado: ${fullName} (${position})`,
      businessDate: getColombiaDate(),
    });

    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  app.patch('/api/v1/payroll/employees/:id', requireAuth, requireRole('jefe'), (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const monthlySalary = req.body?.monthlySalary !== undefined ? toSafeInt(req.body.monthlySalary, 0) : undefined;
    const active = req.body?.active !== undefined ? (req.body.active ? 1 : 0) : undefined;
    const position = req.body?.position !== undefined ? String(req.body.position).trim() : undefined;
    const hasLinkedUser = req.body?.linkedUserId !== undefined;
    const linkedUserId = req.body?.linkedUserId ? Number(req.body.linkedUserId) : null;

    if (hasLinkedUser && linkedUserId) {
      const userRow = db.prepare('SELECT id FROM users WHERE id = ?').get(linkedUserId);
      if (!userRow) {
        res.status(400).json({ error: 'La cuenta de usuario vinculada no existe.' });
        return;
      }
      db.prepare('UPDATE employees SET linked_user_id = NULL WHERE linked_user_id = ? AND id != ?').run(linkedUserId, id);
    }

    db.prepare(
      `UPDATE employees SET
         monthly_salary = COALESCE(?, monthly_salary),
         active = COALESCE(?, active),
         position = COALESCE(?, position),
         linked_user_id = CASE WHEN ? = 1 THEN ? ELSE linked_user_id END
       WHERE id = ?`
    ).run(monthlySalary ?? null, active ?? null, position ?? null, hasLinkedUser ? 1 : 0, linkedUserId, id);

    res.json({ ok: true });
  });

  app.get('/api/v1/payroll/advances', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.user!.role === 'operario') {
      const linkedEmp = db
        .prepare('SELECT id, full_name as fullName, position FROM employees WHERE linked_user_id = ? AND active = 1')
        .get(req.user!.id) as { id: number; fullName: string; position: string } | undefined;

      if (!linkedEmp) {
        res.json({ advances: [], linkedEmployee: null });
        return;
      }

      const ownAdvances = db
        .prepare(
          `SELECT sa.id, sa.business_date as businessDate, sa.employee_id as employeeId, e.full_name as employeeName,
                  sa.amount, sa.status, sa.recorded_by_name as recordedByName, sa.confirmed_by_name as confirmedByName,
                  sa.confirmed_at as confirmedAt, sa.notes, sa.created_at as createdAt
           FROM salary_advances sa
           JOIN employees e ON e.id = sa.employee_id
           WHERE sa.employee_id = ?
           ORDER BY sa.id DESC LIMIT 50`
        )
        .all(linkedEmp.id);

      res.json({ advances: ownAdvances, linkedEmployee: linkedEmp });
      return;
    }

    if (!['jefe', 'admin_semana', 'admin_domingo'].includes(req.user!.role)) {
      res.status(403).json({ error: 'Acceso restringido.' });
      return;
    }

    const rows = db
      .prepare(
        `SELECT sa.id, sa.business_date as businessDate, sa.employee_id as employeeId, e.full_name as employeeName,
                sa.amount, sa.status, sa.recorded_by_name as recordedByName, sa.confirmed_by_name as confirmedByName,
                sa.confirmed_at as confirmedAt, sa.notes, sa.created_at as createdAt
         FROM salary_advances sa
         JOIN employees e ON e.id = sa.employee_id
         ORDER BY sa.id DESC LIMIT 100`
      )
      .all();
    res.json({ advances: rows });
  });

  app.post('/api/v1/payroll/advances', requireAuth, requirePermission('register_advances'), (req: AuthenticatedRequest, res) => {
    const businessDate = String(req.body?.businessDate || getColombiaDate());
    const employeeId = Number(req.body?.employeeId);
    const amount = toSafeInt(req.body?.amount, 0);
    const notes = String(req.body?.notes || '').trim();
    const deductFromCash = Boolean(req.body?.deductFromCash);

    const emp = db.prepare('SELECT id, full_name, active FROM employees WHERE id = ?').get(employeeId) as
      | { id: number; full_name: string; active: number }
      | undefined;
    if (!emp || !emp.active || amount <= 0) {
      res.status(400).json({ error: 'Empleado activo y valor mayor a cero son obligatorios.' });
      return;
    }

    const now = getColombiaTimestamp();
    const advId = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO salary_advances (business_date, employee_id, amount, status, recorded_by, recorded_by_name, notes, created_at)
           VALUES (?, ?, ?, 'pendiente_confirmacion', ?, ?, ?, ?)`
        )
        .run(businessDate, employeeId, amount, req.user!.id, req.user!.fullName, notes, now);

      if (deductFromCash && !isDayClosed(db, businessDate)) {
        const base = Number(getAppConfigValue(db, 'cash_base_amount', '50000')) || 50000;
        db.prepare(`INSERT OR IGNORE INTO cash_sessions (business_date, opening_base, next_day_base, status) VALUES (?, ?, ?, 'abierta')`).run(
          businessDate,
          base,
          base
        );
        db.prepare(
          `INSERT INTO cash_movements (business_date, movement_type, concept, amount, recorded_by, recorded_by_name, notes, created_at)
           VALUES (?, 'anticipo', ?, ?, ?, ?, ?, ?)`
        ).run(businessDate, `Anticipo: ${emp.full_name}`, amount, req.user!.id, req.user!.fullName, notes, now);
      }

      logActivity(db, {
        userId: req.user!.id,
        userName: req.user!.fullName,
        userRole: req.user!.role,
        actionType: 'registrar_anticipo',
        entityType: 'salary_advances',
        entityId: info.lastInsertRowid,
        summary: `Anticipo registrado para ${emp.full_name} por ${amount} COP (pendiente confirmación Jefe)`,
        amountCop: amount,
        businessDate,
      });

      return Number(info.lastInsertRowid);
    })();

    res.status(201).json({ id: advId });
  });

  app.post('/api/v1/payroll/advances/:id/confirm', requireAuth, requireRole('jefe'), (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const adv = db.prepare("SELECT * FROM salary_advances WHERE id = ? AND status = 'pendiente_confirmacion'").get(id) as
      | { id: number; amount: number; employee_id: number }
      | undefined;
    if (!adv) {
      res.status(404).json({ error: 'Anticipo no encontrado o ya fue confirmado/descontado.' });
      return;
    }
    const now = getColombiaTimestamp();
    db.prepare("UPDATE salary_advances SET status = 'confirmado', confirmed_by = ?, confirmed_by_name = ?, confirmed_at = ? WHERE id = ?").run(
      req.user!.id,
      req.user!.fullName,
      now,
      id
    );
    logActivity(db, {
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      actionType: 'confirmar_anticipo',
      entityType: 'salary_advances',
      entityId: id,
      summary: `Anticipo #${id} confirmado por Jefe (${adv.amount} COP)`,
      amountCop: adv.amount,
      businessDate: getColombiaDate(),
    });
    res.json({ ok: true });
  });

  app.get('/api/v1/payroll/payments', requireAuth, requireRole('jefe'), (_req, res) => {
    const payments = db
      .prepare(
        `SELECT sp.id, sp.period_month as periodMonth, sp.employee_id as employeeId, e.full_name as employeeName,
                sp.base_salary as baseSalary, sp.advances_deducted as advancesDeducted, sp.net_paid as netPaid,
                sp.paid_at as paidAt, sp.paid_by_name as paidByName, sp.notes
         FROM salary_payments sp
         JOIN employees e ON e.id = sp.employee_id
         ORDER BY sp.id DESC LIMIT 100`
      )
      .all();
    res.json({ payments });
  });

  app.post('/api/v1/payroll/payments', requireAuth, requireRole('jefe'), (req: AuthenticatedRequest, res) => {
    const employeeId = Number(req.body?.employeeId);
    const periodMonth = String(req.body?.periodMonth || getColombiaDate().slice(0, 7));
    const notes = String(req.body?.notes || '').trim();

    if (!/^\d{4}-\d{2}$/.test(periodMonth)) {
      res.status(400).json({ error: 'Período mensual inválido (YYYY-MM).' });
      return;
    }

    const emp = db.prepare('SELECT id, full_name, monthly_salary FROM employees WHERE id = ?').get(employeeId) as
      | { id: number; full_name: string; monthly_salary: number }
      | undefined;
    if (!emp) {
      res.status(404).json({ error: 'Empleado no encontrado.' });
      return;
    }

    const now = getColombiaTimestamp();
    const result = db.transaction(() => {
      const confirmedAdvances = db
        .prepare("SELECT id, amount FROM salary_advances WHERE employee_id = ? AND status = 'confirmado'")
        .all(employeeId) as Array<{ id: number; amount: number }>;

      const advancesDeducted = confirmedAdvances.reduce((s, a) => s + a.amount, 0);
      const netPaid = Math.max(0, emp.monthly_salary - advancesDeducted);

      const info = db
        .prepare(
          `INSERT INTO salary_payments (period_month, employee_id, base_salary, advances_deducted, net_paid, paid_at, paid_by, paid_by_name, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(periodMonth, employeeId, emp.monthly_salary, advancesDeducted, netPaid, now, req.user!.id, req.user!.fullName, notes);

      for (const adv of confirmedAdvances) {
        db.prepare("UPDATE salary_advances SET status = 'descontado' WHERE id = ?").run(adv.id);
      }

      logActivity(db, {
        userId: req.user!.id,
        userName: req.user!.fullName,
        userRole: req.user!.role,
        actionType: 'pago_salario',
        entityType: 'salary_payments',
        entityId: info.lastInsertRowid,
        summary: `Pago salario ${periodMonth} a ${emp.full_name}: base=${emp.monthly_salary}, anticipos=${advancesDeducted}, neto=${netPaid} COP`,
        amountCop: netPaid,
        businessDate: getColombiaDate(),
      });

      return { id: Number(info.lastInsertRowid), baseSalary: emp.monthly_salary, advancesDeducted, netPaid };
    })();

    res.status(201).json(result);
  });

  // ==================== DAILY CLOSING ====================
  app.get('/api/v1/closings/summary', requireAuth, requireRole('jefe', 'admin_semana', 'admin_domingo'), (req, res) => {
    const businessDate = String(req.query.date || getColombiaDate());
    const summary = buildClosingSummary(db, businessDate);
    const history = db
      .prepare(
        'SELECT business_date as businessDate, status, closed_by_name as closedByName, closed_at as closedAt, notes FROM daily_closings ORDER BY business_date DESC LIMIT 20'
      )
      .all();
    res.json({ summary, history });
  });

  app.post('/api/v1/closings/confirm', requireAuth, requirePermission('register_inventory'), (req: AuthenticatedRequest, res) => {
    const businessDate = String(req.body?.businessDate || getColombiaDate());
    const notes = String(req.body?.notes || '').trim();

    if (isDayClosed(db, businessDate)) {
      res.status(409).json({ error: `La jornada ${businessDate} ya se encuentra cerrada.` });
      return;
    }

    const settlements = buildDriverSettlements(db, businessDate);
    const pendingTrips = settlements.filter((s) => s.pendingReturnsCount > 0);
    if (pendingTrips.length > 0) {
      res.status(400).json({
        error: `Hay domiciliarios con viajes sin retorno registrado (${pendingTrips.map((p) => p.driverName).join(', ')}). Registre todos los retornos antes de cerrar el día.`,
      });
      return;
    }

    const summary = buildClosingSummary(db, businessDate);
    if (!summary.physicalCountsConfirmed) {
      res.status(400).json({
        error: 'Debe confirmar el conteo físico de cierre de Hielo 3kg, Pacas y Bolsas 6L junto con los empleados antes de cerrar la jornada.',
      });
      return;
    }

    const now = getColombiaTimestamp();
    db.prepare(
      `INSERT INTO daily_closings (business_date, status, snapshot_json, closed_by, closed_by_name, closed_at, notes)
       VALUES (?, 'cerrado', ?, ?, ?, ?, ?)
       ON CONFLICT(business_date) DO UPDATE SET
         status = 'cerrado',
         snapshot_json = excluded.snapshot_json,
         closed_by = excluded.closed_by,
         closed_by_name = excluded.closed_by_name,
         closed_at = excluded.closed_at,
         notes = excluded.notes`
    ).run(businessDate, JSON.stringify(summary), req.user!.id, req.user!.fullName, now, notes);

    logActivity(db, {
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      actionType: 'cierre_diario',
      entityType: 'daily_closings',
      entityId: businessDate,
      summary: `Cierre diario confirmado para ${businessDate}. Ventas directas=${summary.directSalesTotal} COP, Domiciliarios empresa=${summary.driversCompanyTotal} COP`,
      amountCop: summary.directSalesTotal + summary.driversCompanyTotal,
      businessDate,
    });

    res.json({ ok: true, summary: buildClosingSummary(db, businessDate) });
  });

  app.post('/api/v1/closings/:date/correct', requireAuth, requireRole('jefe'), (req: AuthenticatedRequest, res) => {
    const businessDate = String(req.params.date);
    const reason = String(req.body?.reason || '').trim();
    const reopenDay = Boolean(req.body?.reopenDay);

    if (reason.length < 8) {
      res.status(400).json({ error: 'Debe ingresar una justificación detallada (mínimo 8 caracteres) para corregir un cierre.' });
      return;
    }

    const existing = db.prepare('SELECT business_date FROM daily_closings WHERE business_date = ?').get(businessDate);
    if (!existing) {
      res.status(404).json({ error: 'Cierre diario no encontrado.' });
      return;
    }

    const now = getColombiaTimestamp();
    db.transaction(() => {
      db.prepare(
        `INSERT INTO closing_corrections (business_date, reason, changes_json, corrected_by, corrected_by_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(businessDate, reason, JSON.stringify({ reopenDay }), req.user!.id, req.user!.fullName, now);

      if (reopenDay) {
        db.prepare("UPDATE daily_closings SET status = 'abierto' WHERE business_date = ?").run(businessDate);
      }

      logActivity(db, {
        userId: req.user!.id,
        userName: req.user!.fullName,
        userRole: req.user!.role,
        actionType: 'correccion_cierre',
        entityType: 'daily_closings',
        entityId: businessDate,
        summary: `Corrección autorizada por Jefe en cierre ${businessDate} (reabrir=${reopenDay}). Motivo: ${reason}`,
        businessDate,
      });
    })();

    res.json({ ok: true });
  });

  // ==================== DASHBOARD, REPORTS, AUDIT & ANDROID READINESS ====================
  app.get('/api/v1/dashboard', requireAuth, (req: AuthenticatedRequest, res) => {
    const businessDate = String(req.query.date || getColombiaDate());
    const monthPrefix = businessDate.slice(0, 7);
    const isJefe = req.user!.role === 'jefe';
    const isOperario = req.user!.role === 'operario';

    const rawProducts = getEffectiveProductsForDate(db, businessDate);
    const products = isOperario
      ? rawProducts.map((p) => ({ ...p, publicPrice: null, preferentialPrice: null, containerPrice: null }))
      : rawProducts;

    const entriesToday = db
      .prepare(
        `SELECT product_code as productCode, COALESCE(SUM(quantity), 0) as qty
         FROM inventory_entries WHERE business_date = ? GROUP BY product_code`
      )
      .all(businessDate);

    const recentMovements = db
      .prepare(
        `SELECT im.id, im.business_date as businessDate, p.name as productName, im.movement_type as movementType,
                im.quantity_delta as quantityDelta, im.balance_after as balanceAfter, im.user_name as userName, im.created_at as createdAt
         FROM inventory_movements im
         JOIN products p ON p.code = im.product_code
         ORDER BY im.id DESC LIMIT 12`
      )
      .all();

    if (isOperario) {
      const physicalCounts = db
        .prepare(
          `SELECT pc.product_code as productCode, p.name as productName, pc.system_stock as systemStock,
                  pc.physical_stock as physicalStock, pc.difference, pc.status, pc.employees_participating as employeesParticipating
           FROM physical_counts pc
           JOIN products p ON p.code = pc.product_code
           WHERE pc.business_date = ?`
        )
        .all(businessDate);
      const chemicals = db
        .prepare('SELECT code, name, status, updated_by_name as updatedByName, updated_at as updatedAt FROM chemical_statuses')
        .all();
      const matRow = db
        .prepare('SELECT bandas_final_available as bandasFinalAvailable, tapas_final as tapasFinal, bandas_used as bandasUsed FROM materials_daily WHERE business_date = ?')
        .get(businessDate) as { bandasFinalAvailable: number; tapasFinal: number; bandasUsed: number } | undefined;
      const pendingSupplyRequestsCount = (
        db.prepare("SELECT COUNT(*) as c FROM supply_requests WHERE status != 'comprado_atendido'").get() as { c: number }
      ).c;
      const linkedEmp = db
        .prepare('SELECT id, full_name as fullName, position FROM employees WHERE linked_user_id = ? AND active = 1')
        .get(req.user!.id) as { id: number; fullName: string; position: string } | undefined;

      res.json({
        businessDate,
        products,
        todayDirectSales: { total: 0, botellones: 0, hielo: 0, pacas: 0, bolsas6l: 0 },
        todayDrivers: {
          companyProductsTotal: 0,
          publicTotal: 0,
          motoRentalTotal: 0,
          driverMarginTotal: 0,
          activeTripsCount: 0,
          pendingReturnsCount: 0,
          breakdown: [],
        },
        entriesToday,
        cashSummary: {
          openingBase: 0,
          expectedCash: 0,
          status: 'restringido',
          surplusToCompany: null,
        },
        dayClosed: isDayClosed(db, businessDate),
        recentMovements,
        bossPrivateFinance: null,
        operarioSummary: {
          physicalCounts,
          chemicals,
          materials: matRow ?? null,
          pendingSupplyRequestsCount,
          linkedEmployee: linkedEmp ?? null,
        },
      });
      return;
    }

    const directToday = db
      .prepare(
        `SELECT COALESCE(SUM(total_amount), 0) as total,
                COALESCE(SUM(botellon_exchange_qty + botellon_new_qty), 0) as botellones,
                COALESCE(SUM(hielo_qty), 0) as hielo,
                COALESCE(SUM(paca_qty), 0) as pacas,
                COALESCE(SUM(bolsa_6l_qty), 0) as bolsas6l
         FROM direct_sales WHERE business_date = ?`
      )
      .get(businessDate) as { total: number; botellones: number; hielo: number; pacas: number; bolsas6l: number };

    const driverSettlements = buildDriverSettlements(db, businessDate);
    const driversCompanyToday = driverSettlements.reduce((s, d) => s + d.totalCompanyProductsDue, 0);
    const driversPublicToday = driverSettlements.reduce((s, d) => s + d.totalPublicSales, 0);
    const driversMotoToday = driverSettlements.reduce((s, d) => s + d.motoRentalFee, 0);
    const driversMarginToday = driverSettlements.reduce((s, d) => s + d.driverGrossMargin, 0);

    const cashSummary = buildCashSummary(db, businessDate);
    const closingSummary = buildClosingSummary(db, businessDate);

    // Private Boss financial data strictly gated to role === 'jefe'
    let bossPrivateFinance: Record<string, unknown> | null = null;
    if (isJefe) {
      const monthDirect = (
        db
          .prepare('SELECT COALESCE(SUM(total_amount), 0) as total FROM direct_sales WHERE substr(business_date, 1, 7) = ?')
          .get(monthPrefix) as { total: number }
      ).total;
      const monthDrivers = (
        db
          .prepare('SELECT COALESCE(SUM(company_total), 0) as total FROM delivery_returns WHERE substr(business_date, 1, 7) = ?')
          .get(monthPrefix) as { total: number }
      ).total;
      const monthMoto = (
        db
          .prepare('SELECT COALESCE(SUM(moto_rental_fee), 0) as total FROM driver_settlements WHERE substr(business_date, 1, 7) = ?')
          .get(monthPrefix) as { total: number }
      ).total;
      const monthPurchases = (
        db
          .prepare('SELECT COALESCE(SUM(total_cost), 0) as total FROM purchases WHERE substr(business_date, 1, 7) = ?')
          .get(monthPrefix) as { total: number }
      ).total;
      const monthExpenses = (
        db
          .prepare('SELECT COALESCE(SUM(amount), 0) as total FROM expenses WHERE substr(business_date, 1, 7) = ?')
          .get(monthPrefix) as { total: number }
      ).total;
      const monthPayroll = (
        db
          .prepare('SELECT COALESCE(SUM(net_paid), 0) as total FROM salary_payments WHERE period_month = ?')
          .get(monthPrefix) as { total: number }
      ).total;
      const pendingAdvancesCount = (
        db.prepare("SELECT COUNT(*) as c FROM salary_advances WHERE status = 'pendiente_confirmacion'").get() as { c: number }
      ).c;

      const monthRevenue = monthDirect + monthDrivers + monthMoto;
      const monthCosts = monthPurchases + monthExpenses + monthPayroll;
      bossPrivateFinance = {
        monthPrefix,
        monthDirectSales: monthDirect,
        monthDriversCompanySales: monthDrivers,
        monthMotoRental: monthMoto,
        monthRevenue,
        monthPurchases,
        monthExpenses,
        monthPayroll,
        monthEstimatedProfit: monthRevenue - monthCosts,
        pendingAdvancesCount,
      };
    }

    res.json({
      businessDate,
      products,
      todayDirectSales: directToday,
      todayDrivers: {
        companyProductsTotal: driversCompanyToday,
        publicTotal: driversPublicToday,
        motoRentalTotal: driversMotoToday,
        driverMarginTotal: driversMarginToday,
        activeTripsCount: driverSettlements.reduce((s, d) => s + d.tripsCount, 0),
        pendingReturnsCount: driverSettlements.reduce((s, d) => s + d.pendingReturnsCount, 0),
        breakdown: driverSettlements,
      },
      entriesToday,
      cashSummary: {
        openingBase: cashSummary.openingBase,
        expectedCash: cashSummary.expectedCash,
        status: cashSummary.status,
        surplusToCompany: cashSummary.surplusToCompany,
      },
      dayClosed: closingSummary.status === 'cerrado',
      recentMovements,
      bossPrivateFinance,
      operarioSummary: null,
    });
  });

  app.get('/api/v1/reports', requireAuth, requireRole('jefe'), (req, res) => {
    const period = String(req.query.period || 'monthly');
    const targetDate = String(req.query.date || getColombiaDate());
    const year = targetDate.slice(0, 4);
    const month = targetDate.slice(0, 7);

    let filterClause = 'business_date = ?';
    let filterParam = targetDate;
    let payrollClause = 'period_month = ?';
    let payrollParam = month;

    if (period === 'weekly') {
      const d = new Date(`${targetDate}T12:00:00Z`);
      const weekAgo = new Date(d.getTime() - 6 * 86400000).toISOString().slice(0, 10);
      filterClause = 'business_date >= ? AND business_date <= ?';
      filterParam = weekAgo;
    } else if (period === 'monthly') {
      filterClause = 'substr(business_date, 1, 7) = ?';
      filterParam = month;
    } else if (period === 'annual') {
      filterClause = 'substr(business_date, 1, 4) = ?';
      filterParam = year;
      payrollClause = 'substr(period_month, 1, 4) = ?';
      payrollParam = year;
    }

    const params = period === 'weekly' ? [filterParam, targetDate] : [filterParam];

    const directSales = db
      .prepare(
        `SELECT COALESCE(SUM(total_amount), 0) as total,
                COALESCE(SUM(botellon_exchange_qty), 0) as botExchange,
                COALESCE(SUM(botellon_new_qty), 0) as botNew,
                COALESCE(SUM(hielo_qty), 0) as hielo,
                COALESCE(SUM(paca_qty), 0) as pacas,
                COALESCE(SUM(bolsa_6l_qty), 0) as bolsa6l
         FROM direct_sales WHERE ${filterClause}`
      )
      .get(...params) as Record<string, number>;

    const driverSales = db
      .prepare(
        `SELECT COALESCE(SUM(company_total), 0) as companyTotal,
                COALESCE(SUM(public_total), 0) as publicTotal,
                COALESCE(SUM(driver_margin), 0) as marginTotal,
                COALESCE(SUM(botellones_exchange_sold), 0) as botExchange,
                COALESCE(SUM(botellones_new_sold), 0) as botNew,
                COALESCE(SUM(hielo_sold), 0) as hielo,
                COALESCE(SUM(pacas_sold), 0) as pacas,
                COALESCE(SUM(bolsas_6l_sold), 0) as bolsa6l
         FROM delivery_returns WHERE ${filterClause}`
      )
      .get(...params) as Record<string, number>;

    const motoTotal = (
      db.prepare(`SELECT COALESCE(SUM(moto_rental_fee), 0) as total FROM driver_settlements WHERE ${filterClause}`).get(...params) as {
        total: number;
      }
    ).total;
    const purchasesTotal = (
      db.prepare(`SELECT COALESCE(SUM(total_cost), 0) as total FROM purchases WHERE ${filterClause}`).get(...params) as { total: number }
    ).total;
    const expensesTotal = (
      db.prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM expenses WHERE ${filterClause}`).get(...params) as { total: number }
    ).total;
    const payrollTotal =
      period === 'daily' || period === 'weekly'
        ? 0
        : (
            db.prepare(`SELECT COALESCE(SUM(net_paid), 0) as total FROM salary_payments WHERE ${payrollClause}`).get(payrollParam) as {
              total: number;
            }
          ).total;

    const totalRevenue = (directSales.total || 0) + (driverSales.companyTotal || 0) + motoTotal;
    const totalOutflows = purchasesTotal + expensesTotal + payrollTotal;

    const closings = db
      .prepare(
        `SELECT business_date as businessDate, status, closed_by_name as closedByName, closed_at as closedAt, notes
         FROM daily_closings WHERE ${filterClause} ORDER BY business_date DESC`
      )
      .all(...params);

    res.json({
      period,
      targetDate,
      directSales,
      driverSales,
      motoTotal,
      purchasesTotal,
      expensesTotal,
      payrollTotal,
      totalRevenue,
      totalOutflows,
      estimatedNetProfit: totalRevenue - totalOutflows,
      closings,
    });
  });

  app.get('/api/v1/audit', requireAuth, (req: AuthenticatedRequest, res) => {
    const isJefe = req.user!.role === 'jefe';
    const isOperario = req.user!.role === 'operario';

    const logs = isJefe
      ? db
          .prepare(
            `SELECT id, user_id as userId, user_name as userName, user_role as userRole, action_type as actionType,
                    entity_type as entityType, entity_id as entityId, summary, amount_cop as amountCop,
                    business_date as businessDate, created_at as createdAt
             FROM activity_logs ORDER BY id DESC LIMIT 120`
          )
          .all()
      : isOperario
      ? db
          .prepare(
            `SELECT id, user_id as userId, user_name as userName, user_role as userRole, action_type as actionType,
                    entity_type as entityType, entity_id as entityId, summary, NULL as amountCop,
                    business_date as businessDate, created_at as createdAt
             FROM activity_logs
             WHERE entity_type IN ('inventory_entries', 'physical_counts', 'materials_daily', 'chemical_statuses', 'supply_requests')
                OR (entity_type = 'auth' AND user_id = ?)
             ORDER BY id DESC LIMIT 80`
          )
          .all(req.user!.id)
      : db
          .prepare(
            `SELECT id, user_id as userId, user_name as userName, user_role as userRole, action_type as actionType,
                    entity_type as entityType, entity_id as entityId, summary, amount_cop as amountCop,
                    business_date as businessDate, created_at as createdAt
             FROM activity_logs
             WHERE entity_type NOT IN ('purchases', 'salary_payments', 'employees')
             ORDER BY id DESC LIMIT 80`
          )
          .all();

    res.json({ logs });
  });

  app.get('/api/v1/system/android-readiness', requireAuth, (_req, res) => {
    res.json({
      apiVersion: 'v1',
      timezone: 'America/Bogota',
      currency: 'COP',
      authScheme: 'Bearer HMAC-SHA256 Token',
      plannedModules: [
        {
          targetApp: 'App Android Administradores',
          status: 'API REST lista (Fase 1 & 2)',
          endpoints: ['/api/v1/auth/login', '/api/v1/inventory/entries', '/api/v1/sales', '/api/v1/deliveries/dispatches', '/api/v1/deliveries/returns', '/api/v1/cash/close'],
        },
        {
          targetApp: 'App Android Operarios de Planta',
          status: 'Rol operativo y endpoints de cierre listos (Fase 3)',
          endpoints: ['/api/v1/auth/login', '/api/v1/inventory/physical-counts', '/api/v1/materials', '/api/v1/materials/chemicals/:code', '/api/v1/materials/supply-requests'],
        },
        {
          targetApp: 'App Android Domiciliarios',
          status: 'Estructura de cuentas y vehículos preparada (Fase 3)',
          endpoints: ['/api/v1/auth/login', '/api/v1/deliveries/day', '/api/v1/products'],
        },
        {
          targetApp: 'App Android Clientes & Pagos Digitales',
          status: 'Pendiente Fase 3 (Efectivo, Nequi, Bre-B)',
          endpoints: ['/api/v1/products', '/api/v1/orders (Fase 3)', '/api/v1/payments/nequi (Fase 3)', '/api/v1/payments/bre-b (Fase 3)'],
        },
      ],
    });
  });

  // ==================== VITE / STATIC SERVING ====================
  const distDir = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (isProd) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Agua Cristalina server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Agua Cristalina server:', err);
  process.exit(1);
});
