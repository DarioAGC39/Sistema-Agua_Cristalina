import { createClient, type Client, type InValue } from '@libsql/client';
import os from 'os';
import path from 'path';
import type { Product, ProductCode } from '../src/types.js';

export interface DbExecResult {
  lastInsertRowid: number;
  changes: number;
}

export interface DbExecutor {
  get<T = Record<string, unknown>>(sql: string, ...args: unknown[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, ...args: unknown[]): Promise<T[]>;
  run(sql: string, ...args: unknown[]): Promise<DbExecResult>;
  exec(sql: string): Promise<void>;
}

export interface AppDb extends DbExecutor {
  transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T>;
}

let dbPromise: Promise<AppDb> | null = null;

function toArgs(args: unknown[]): InValue[] {
  return args.map((v) => {
    if (v === undefined || v === null) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (typeof v === 'bigint') return Number(v);
    return v as InValue;
  });
}

function wrapExecutor(target: Pick<Client, 'execute' | 'executeMultiple'>): DbExecutor {
  return {
    async get<T = Record<string, unknown>>(sql: string, ...args: unknown[]): Promise<T | undefined> {
      const res = await target.execute({ sql, args: toArgs(args) });
      return res.rows[0] as unknown as T | undefined;
    },
    async all<T = Record<string, unknown>>(sql: string, ...args: unknown[]): Promise<T[]> {
      const res = await target.execute({ sql, args: toArgs(args) });
      return res.rows as unknown as T[];
    },
    async run(sql: string, ...args: unknown[]): Promise<DbExecResult> {
      const res = await target.execute({ sql, args: toArgs(args) });
      return {
        lastInsertRowid: Number(res.lastInsertRowid ?? 0),
        changes: res.rowsAffected,
      };
    },
    async exec(sql: string): Promise<void> {
      await target.executeMultiple(sql);
    },
  };
}

export function isEphemeralVercelDb(): boolean {
  return Boolean(process.env.VERCEL && !process.env.TURSO_DATABASE_URL && !process.env.DB_PATH);
}

export function getColombiaDate(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function getColombiaTimestamp(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  return `${map.year}-${map.month}-${map.day} ${map.hour}:${map.minute}:${map.second}`;
}

export function getPreviousColombiaDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d - 1));
  return utc.toISOString().slice(0, 10);
}

export function getDb(): Promise<AppDb> {
  if (dbPromise) return dbPromise;

  dbPromise = (async () => {
    const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();
    const tursoAuthToken = process.env.TURSO_AUTH_TOKEN?.trim();

    let client: Client;
    if (tursoUrl) {
      client = createClient({
        url: tursoUrl,
        authToken: tursoAuthToken || undefined,
      });
    } else {
      const defaultDbPath = process.env.VERCEL
        ? path.join(os.tmpdir(), 'agua_cristalina.db')
        : path.resolve(process.cwd(), 'agua_cristalina.db');
      const dbPath = process.env.DB_PATH || defaultDbPath;
      client = createClient({
        url: `file:${dbPath}`,
      });
    }

    const baseExec = wrapExecutor(client);
    const db: AppDb = {
      ...baseExec,
      async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
        const tx = await client.transaction('write');
        try {
          const result = await fn(wrapExecutor(tx));
          await tx.commit();
          return result;
        } catch (err) {
          try {
            await tx.rollback();
          } catch {
            // ignore rollback failure if already closed
          }
          throw err;
        }
      },
    };

    if (!tursoUrl) {
      await db.exec(process.env.VERCEL ? 'PRAGMA journal_mode = DELETE;' : 'PRAGMA journal_mode = WAL;');
    }
    await db.exec('PRAGMA foreign_keys = ON;');

    await initializeSchema(db);
    await seedCoreCatalog(db);
    return db;
  })().catch((err) => {
    dbPromise = null;
    throw err;
  });

  return dbPromise;
}

async function initializeSchema(db: AppDb) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('jefe', 'admin_semana', 'admin_domingo', 'operario', 'domiciliario')),
      permissions_json TEXT NOT NULL DEFAULT '[]',
      active INTEGER NOT NULL DEFAULT 1,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      unit_label TEXT NOT NULL,
      has_commercial_inventory INTEGER NOT NULL,
      public_price INTEGER,
      preferential_price INTEGER,
      container_price INTEGER,
      current_stock INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS price_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_code TEXT NOT NULL,
      price_type TEXT NOT NULL CHECK(price_type IN ('public', 'preferential', 'container', 'moto_rental')),
      old_price INTEGER,
      new_price INTEGER,
      effective_from TEXT NOT NULL,
      changed_by INTEGER NOT NULL,
      changed_by_name TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS inventory_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      business_date TEXT NOT NULL,
      product_code TEXT NOT NULL REFERENCES products(code),
      quantity INTEGER NOT NULL CHECK(quantity > 0),
      balance_before INTEGER NOT NULL,
      balance_after INTEGER NOT NULL,
      delivered_by_note TEXT NOT NULL DEFAULT '',
      recorded_by INTEGER NOT NULL,
      recorded_by_name TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS inventory_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      business_date TEXT NOT NULL,
      product_code TEXT NOT NULL REFERENCES products(code),
      movement_type TEXT NOT NULL,
      quantity_delta INTEGER NOT NULL,
      balance_before INTEGER NOT NULL,
      balance_after INTEGER NOT NULL,
      reference_type TEXT NOT NULL,
      reference_id INTEGER,
      user_id INTEGER NOT NULL,
      user_name TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS physical_counts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      business_date TEXT NOT NULL,
      product_code TEXT NOT NULL REFERENCES products(code),
      system_stock INTEGER NOT NULL,
      physical_stock INTEGER NOT NULL,
      difference INTEGER NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('pendiente', 'en_revision', 'confirmado')),
      employees_participating TEXT NOT NULL DEFAULT '',
      observations TEXT NOT NULL DEFAULT '',
      recorded_by INTEGER NOT NULL,
      recorded_by_name TEXT NOT NULL,
      confirmed_by INTEGER,
      confirmed_by_name TEXT,
      confirmed_at TEXT,
      created_at TEXT NOT NULL,
      UNIQUE(business_date, product_code)
    );

    CREATE TABLE IF NOT EXISTS direct_sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      business_date TEXT NOT NULL,
      botellon_exchange_qty INTEGER NOT NULL DEFAULT 0,
      botellon_exchange_unit_price INTEGER NOT NULL,
      botellon_new_qty INTEGER NOT NULL DEFAULT 0,
      botellon_new_water_price INTEGER NOT NULL,
      botellon_new_container_price INTEGER NOT NULL,
      hielo_qty INTEGER NOT NULL DEFAULT 0,
      hielo_unit_price INTEGER NOT NULL,
      paca_qty INTEGER NOT NULL DEFAULT 0,
      paca_unit_price INTEGER NOT NULL DEFAULT 0,
      bolsa_6l_qty INTEGER NOT NULL DEFAULT 0,
      bolsa_6l_unit_price INTEGER NOT NULL,
      total_amount INTEGER NOT NULL,
      recorded_by INTEGER NOT NULL,
      recorded_by_name TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS drivers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      document_number TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      vehicle_plate TEXT NOT NULL DEFAULT '',
      moto_rental_rate INTEGER,
      active INTEGER NOT NULL DEFAULT 1,
      linked_user_id INTEGER,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS delivery_dispatches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      business_date TEXT NOT NULL,
      driver_id INTEGER NOT NULL REFERENCES drivers(id),
      trip_number INTEGER NOT NULL,
      dispatched_at TEXT NOT NULL,
      botellones_out INTEGER NOT NULL DEFAULT 0 CHECK(botellones_out >= 0 AND botellones_out <= 5),
      hielo_out INTEGER NOT NULL DEFAULT 0 CHECK(hielo_out >= 0),
      pacas_out INTEGER NOT NULL DEFAULT 0 CHECK(pacas_out >= 0),
      bolsas_6l_out INTEGER NOT NULL DEFAULT 0 CHECK(bolsas_6l_out >= 0),
      recorded_by INTEGER NOT NULL,
      recorded_by_name TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS delivery_returns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      dispatch_id INTEGER NOT NULL UNIQUE REFERENCES delivery_dispatches(id),
      business_date TEXT NOT NULL,
      driver_id INTEGER NOT NULL REFERENCES drivers(id),
      returned_at TEXT NOT NULL,
      botellones_empty_returned INTEGER NOT NULL DEFAULT 0,
      botellones_full_returned INTEGER NOT NULL DEFAULT 0,
      botellones_new_sold INTEGER NOT NULL DEFAULT 0,
      botellones_exchange_sold INTEGER NOT NULL DEFAULT 0,
      hielo_returned INTEGER NOT NULL DEFAULT 0,
      pacas_returned INTEGER NOT NULL DEFAULT 0,
      bolsas_6l_returned INTEGER NOT NULL DEFAULT 0,
      hielo_sold INTEGER NOT NULL DEFAULT 0,
      pacas_sold INTEGER NOT NULL DEFAULT 0,
      bolsas_6l_sold INTEGER NOT NULL DEFAULT 0,
      public_total INTEGER NOT NULL DEFAULT 0,
      company_total INTEGER NOT NULL DEFAULT 0,
      driver_margin INTEGER NOT NULL DEFAULT 0,
      recorded_by INTEGER NOT NULL,
      recorded_by_name TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS driver_settlements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      business_date TEXT NOT NULL,
      driver_id INTEGER NOT NULL REFERENCES drivers(id),
      total_public_sales INTEGER NOT NULL,
      total_company_products_due INTEGER NOT NULL,
      driver_gross_margin INTEGER NOT NULL,
      moto_rental_fee INTEGER NOT NULL,
      total_due_to_company INTEGER NOT NULL,
      cash_delivered INTEGER NOT NULL,
      pending_difference INTEGER NOT NULL,
      settled_by INTEGER NOT NULL,
      settled_by_name TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      settled_at TEXT NOT NULL,
      UNIQUE(business_date, driver_id)
    );

    CREATE TABLE IF NOT EXISTS materials_daily (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      business_date TEXT NOT NULL UNIQUE,
      bandas_previous_employees INTEGER NOT NULL DEFAULT 0,
      bandas_received_from_boss INTEGER NOT NULL DEFAULT 0,
      bandas_delivered_to_employees INTEGER NOT NULL DEFAULT 0,
      bandas_final_available INTEGER NOT NULL DEFAULT 0,
      bandas_used INTEGER NOT NULL DEFAULT 0,
      tapas_previous INTEGER NOT NULL DEFAULT 0,
      tapas_entered INTEGER NOT NULL DEFAULT 0,
      tapas_used INTEGER NOT NULL DEFAULT 0,
      tapas_final INTEGER NOT NULL DEFAULT 0,
      verified_with_employees TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      recorded_by INTEGER NOT NULL,
      recorded_by_name TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chemical_statuses (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('disponible', 'por_agotarse', 'agotado')),
      updated_by INTEGER,
      updated_by_name TEXT NOT NULL DEFAULT 'Sistema',
      notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cash_sessions (
      business_date TEXT PRIMARY KEY,
      opening_base INTEGER NOT NULL DEFAULT 50000,
      counted_cash INTEGER,
      expected_cash INTEGER,
      difference INTEGER,
      next_day_base INTEGER NOT NULL DEFAULT 50000,
      surplus_to_company INTEGER,
      status TEXT NOT NULL CHECK(status IN ('abierta', 'cerrada')) DEFAULT 'abierta',
      closed_by INTEGER,
      closed_by_name TEXT,
      closed_at TEXT,
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS cash_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      business_date TEXT NOT NULL,
      movement_type TEXT NOT NULL CHECK(movement_type IN ('ingreso', 'gasto', 'retiro', 'anticipo')),
      concept TEXT NOT NULL,
      amount INTEGER NOT NULL CHECK(amount > 0),
      recorded_by INTEGER NOT NULL,
      recorded_by_name TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS purchases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      business_date TEXT NOT NULL,
      category TEXT NOT NULL,
      item_name TEXT NOT NULL,
      quantity REAL NOT NULL CHECK(quantity > 0),
      unit_label TEXT NOT NULL,
      total_cost INTEGER NOT NULL CHECK(total_cost >= 0),
      payment_method TEXT NOT NULL DEFAULT 'contado',
      supplier TEXT NOT NULL DEFAULT '',
      recorded_by INTEGER NOT NULL,
      recorded_by_name TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      business_date TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('energia_electrica', 'agua_cruda', 'limpieza', 'operacion_otros')),
      description TEXT NOT NULL,
      amount INTEGER NOT NULL CHECK(amount > 0),
      recorded_by INTEGER NOT NULL,
      recorded_by_name TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS employees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      document_number TEXT NOT NULL DEFAULT '',
      position TEXT NOT NULL DEFAULT 'Operario de planta',
      monthly_salary INTEGER NOT NULL DEFAULT 0,
      linked_user_id INTEGER,
      active INTEGER NOT NULL DEFAULT 1,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS salary_advances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      business_date TEXT NOT NULL,
      employee_id INTEGER NOT NULL REFERENCES employees(id),
      amount INTEGER NOT NULL CHECK(amount > 0),
      status TEXT NOT NULL CHECK(status IN ('pendiente_confirmacion', 'confirmado', 'descontado')) DEFAULT 'pendiente_confirmacion',
      recorded_by INTEGER NOT NULL,
      recorded_by_name TEXT NOT NULL,
      confirmed_by INTEGER,
      confirmed_by_name TEXT,
      confirmed_at TEXT,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS salary_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      period_month TEXT NOT NULL,
      employee_id INTEGER NOT NULL REFERENCES employees(id),
      base_salary INTEGER NOT NULL,
      advances_deducted INTEGER NOT NULL,
      net_paid INTEGER NOT NULL,
      paid_at TEXT NOT NULL,
      paid_by INTEGER NOT NULL,
      paid_by_name TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS daily_closings (
      business_date TEXT PRIMARY KEY,
      status TEXT NOT NULL CHECK(status IN ('abierto', 'cerrado')),
      snapshot_json TEXT NOT NULL,
      closed_by INTEGER NOT NULL,
      closed_by_name TEXT NOT NULL,
      closed_at TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS closing_corrections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      business_date TEXT NOT NULL REFERENCES daily_closings(business_date),
      reason TEXT NOT NULL,
      changes_json TEXT NOT NULL DEFAULT '{}',
      corrected_by INTEGER NOT NULL,
      corrected_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL,
      action_type TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      summary TEXT NOT NULL,
      amount_cop INTEGER,
      business_date TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS supply_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      business_date TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('empaque', 'sellado', 'limpieza', 'quimico')),
      item_name TEXT NOT NULL,
      quantity_note TEXT NOT NULL DEFAULT '',
      urgency TEXT NOT NULL CHECK(urgency IN ('normal', 'urgente')) DEFAULT 'normal',
      status TEXT NOT NULL CHECK(status IN ('solicitado_operario', 'solicitado_al_jefe', 'comprado_atendido')) DEFAULT 'solicitado_operario',
      requested_by INTEGER NOT NULL,
      requested_by_name TEXT NOT NULL,
      forwarded_by INTEGER,
      forwarded_by_name TEXT,
      resolved_by INTEGER,
      resolved_by_name TEXT,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // Safe idempotent migration if existing SQLite users table lacks 'operario' role in CHECK constraint
  const usersTableSql = await db.get<{ sql: string }>(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'"
  );
  if (usersTableSql && !usersTableSql.sql.includes("'operario'")) {
    await db.exec('PRAGMA foreign_keys = OFF;');
    await db.transaction(async (tx) => {
      await tx.exec(`
        CREATE TABLE users_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT NOT NULL UNIQUE,
          full_name TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL CHECK(role IN ('jefe', 'admin_semana', 'admin_domingo', 'operario', 'domiciliario')),
          permissions_json TEXT NOT NULL DEFAULT '[]',
          active INTEGER NOT NULL DEFAULT 1,
          is_demo INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );
        INSERT INTO users_new (id, username, full_name, password_hash, role, permissions_json, active, is_demo, created_at)
        SELECT id, username, full_name, password_hash, role, permissions_json, active, is_demo, created_at FROM users;
        DROP TABLE users;
        ALTER TABLE users_new RENAME TO users;
      `);
    });
    await db.exec('PRAGMA foreign_keys = ON;');
  }

  // Safe idempotent migration for employees.linked_user_id
  const empCols = await db.all<{ name: string }>('PRAGMA table_info(employees)');
  if (!empCols.some((c) => c.name === 'linked_user_id')) {
    await db.exec('ALTER TABLE employees ADD COLUMN linked_user_id INTEGER;');
  }
}

async function seedCoreCatalog(db: AppDb) {
  const now = getColombiaTimestamp();

  const existingRow = await db.get<{ c: number }>('SELECT COUNT(*) as c FROM products');
  const existingProducts = Number(existingRow?.c ?? 0);
  if (existingProducts === 0) {
    const insertSql = `
      INSERT INTO products (code, name, description, unit_label, has_commercial_inventory, public_price, preferential_price, container_price, current_stock, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;
    await db.run(
      insertSql,
      'botellon_agua',
      'Botellón de Agua Potable',
      'Botellón por intercambio (vacío por lleno) o venta de envase nuevo separado del agua. Sin conteo diario obligatorio.',
      'botellón',
      0,
      5000,
      5000,
      18000,
      0,
      now
    );
    await db.run(
      insertSql,
      'hielo_3kg',
      'Bolsa de Hielo 3 kg',
      'Bolsa individual con hielo en cubitos de 3 kilogramos.',
      'bolsa',
      1,
      5000,
      4500,
      null,
      0,
      now
    );
    await db.run(
      insertSql,
      'paca_24',
      'Paca de Agua (24 bolsitas)',
      'Paca completa de 24 bolsitas pequeñas. Precio público configurable (pendiente de establecer por el Jefe).',
      'paca',
      1,
      null,
      5000,
      null,
      0,
      now
    );
    await db.run(
      insertSql,
      'bolsa_6l',
      'Bolsa de Agua 6 Litros',
      'Bolsa de agua potable de 6 litros.',
      'bolsa',
      1,
      2000,
      1700,
      null,
      0,
      now
    );
  }

  const configSql = `INSERT OR IGNORE INTO app_config (key, value, updated_at) VALUES (?, ?, ?)`;
  await db.run(configSql, 'moto_rental_rate', '3000', now);
  await db.run(configSql, 'cash_base_amount', '50000', now);

  const chemSql = `
    INSERT OR IGNORE INTO chemical_statuses (code, name, status, updated_by_name, notes, updated_at)
    VALUES (?, ?, 'disponible', 'Sistema', 'Estado inicial de planta', ?)
  `;
  await db.run(chemSql, 'polimero', 'Polímero', now);
  await db.run(chemSql, 'sulfato_aluminio', 'Sulfato de aluminio', now);
  await db.run(chemSql, 'dioxido_cloro', 'Dióxido de cloro', now);
}

export async function getAppConfigValue(db: DbExecutor, key: string, fallback: string): Promise<string> {
  const row = await db.get<{ value: string }>('SELECT value FROM app_config WHERE key = ?', key);
  return row ? row.value : fallback;
}

export async function getEffectiveProductsForDate(db: DbExecutor, targetDate: string): Promise<Product[]> {
  const rows = await db.all<{
    code: ProductCode;
    name: string;
    description: string;
    unit_label: string;
    has_commercial_inventory: number;
    public_price: number | null;
    preferential_price: number | null;
    container_price: number | null;
    current_stock: number;
  }>(
    "SELECT code, name, description, unit_label, has_commercial_inventory, public_price, preferential_price, container_price, current_stock FROM products ORDER BY CASE code WHEN 'botellon_agua' THEN 1 WHEN 'hielo_3kg' THEN 2 WHEN 'paca_24' THEN 3 ELSE 4 END"
  );

  const result: Product[] = [];
  for (const p of rows) {
    let publicPrice = p.public_price;
    let preferentialPrice = p.preferential_price;
    let containerPrice = p.container_price;

    const latestPublic = await db.get<{ new_price: number | null }>(
      "SELECT new_price FROM price_history WHERE product_code = ? AND price_type = 'public' AND effective_from <= ? ORDER BY effective_from DESC, id DESC LIMIT 1",
      p.code,
      targetDate
    );
    if (latestPublic) publicPrice = latestPublic.new_price;

    const latestPref = await db.get<{ new_price: number | null }>(
      "SELECT new_price FROM price_history WHERE product_code = ? AND price_type = 'preferential' AND effective_from <= ? ORDER BY effective_from DESC, id DESC LIMIT 1",
      p.code,
      targetDate
    );
    if (latestPref) preferentialPrice = latestPref.new_price;

    const latestContainer = await db.get<{ new_price: number | null }>(
      "SELECT new_price FROM price_history WHERE product_code = ? AND price_type = 'container' AND effective_from <= ? ORDER BY effective_from DESC, id DESC LIMIT 1",
      p.code,
      targetDate
    );
    if (latestContainer) containerPrice = latestContainer.new_price;

    result.push({
      code: p.code,
      name: p.name,
      description: p.description,
      unitLabel: p.unit_label,
      hasCommercialInventory: Boolean(p.has_commercial_inventory),
      publicPrice,
      preferentialPrice,
      containerPrice,
      currentStock: p.current_stock,
    });
  }
  return result;
}

export async function getEffectiveMotoRentalRate(db: DbExecutor, targetDate: string): Promise<number> {
  const latest = await db.get<{ new_price: number | null }>(
    "SELECT new_price FROM price_history WHERE product_code = 'moto_rental' AND price_type = 'moto_rental' AND effective_from <= ? ORDER BY effective_from DESC, id DESC LIMIT 1",
    targetDate
  );
  if (latest && latest.new_price !== null) return latest.new_price;
  return Number(await getAppConfigValue(db, 'moto_rental_rate', '3000')) || 3000;
}

export async function logActivity(
  db: DbExecutor,
  params: {
    userId: number | null;
    userName: string;
    userRole: string;
    actionType: string;
    entityType: string;
    entityId?: string | number | bigint | null;
    summary: string;
    amountCop?: number | null;
    businessDate: string;
  }
): Promise<void> {
  await db.run(
    `INSERT INTO activity_logs (user_id, user_name, user_role, action_type, entity_type, entity_id, summary, amount_cop, business_date, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params.userId,
    params.userName,
    params.userRole,
    params.actionType,
    params.entityType,
    params.entityId !== undefined && params.entityId !== null ? String(params.entityId) : null,
    params.summary,
    params.amountCop ?? null,
    params.businessDate,
    getColombiaTimestamp()
  );
}
