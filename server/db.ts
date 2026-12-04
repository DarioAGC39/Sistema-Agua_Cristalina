import Database from 'better-sqlite3';
import os from 'os';
import path from 'path';
import type { Product, ProductCode } from '../src/types.js';
import { ROLE_DEFAULT_PERMISSIONS } from '../src/types.js';
import { hashPassword } from './auth.js';

let dbInstance: Database.Database | null = null;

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

export function getDb(): Database.Database {
  if (dbInstance) return dbInstance;

  const defaultDbPath = process.env.VERCEL
    ? path.join(os.tmpdir(), 'agua_cristalina.db')
    : path.resolve(process.cwd(), 'agua_cristalina.db');
  const dbPath = process.env.DB_PATH || defaultDbPath;
  const db = new Database(dbPath);
  db.pragma(process.env.VERCEL ? 'journal_mode = DELETE' : 'journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  initializeSchema(db);
  seedCoreCatalog(db);

  dbInstance = db;
  return db;
}

function initializeSchema(db: Database.Database) {
  db.exec(`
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
  const usersTableSql = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .get() as { sql: string } | undefined;
  if (usersTableSql && !usersTableSql.sql.includes("'operario'")) {
    db.pragma('foreign_keys = OFF');
    db.transaction(() => {
      db.exec(`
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
    })();
    db.pragma('foreign_keys = ON');
  }

  // Safe idempotent migration for employees.linked_user_id
  const empCols = db.prepare('PRAGMA table_info(employees)').all() as Array<{ name: string }>;
  if (!empCols.some((c) => c.name === 'linked_user_id')) {
    db.exec('ALTER TABLE employees ADD COLUMN linked_user_id INTEGER;');
  }
}

function seedCoreCatalog(db: Database.Database) {
  const now = getColombiaTimestamp();

  const existingProducts = (db.prepare('SELECT COUNT(*) as c FROM products').get() as { c: number }).c;
  if (existingProducts === 0) {
    const insertProd = db.prepare(`
      INSERT INTO products (code, name, description, unit_label, has_commercial_inventory, public_price, preferential_price, container_price, current_stock, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertProd.run(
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
    insertProd.run(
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
    insertProd.run(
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
    insertProd.run(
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

  const insertConfig = db.prepare(`
    INSERT OR IGNORE INTO app_config (key, value, updated_at) VALUES (?, ?, ?)
  `);
  insertConfig.run('moto_rental_rate', '3000', now);
  insertConfig.run('cash_base_amount', '50000', now);

  const insertChem = db.prepare(`
    INSERT OR IGNORE INTO chemical_statuses (code, name, status, updated_by_name, notes, updated_at)
    VALUES (?, ?, 'disponible', 'Sistema', 'Estado inicial de planta', ?)
  `);
  insertChem.run('polimero', 'Polímero', now);
  insertChem.run('sulfato_aluminio', 'Sulfato de aluminio', now);
  insertChem.run('dioxido_cloro', 'Dióxido de cloro', now);
}

export function getAppConfigValue(db: Database.Database, key: string, fallback: string): string {
  const row = db.prepare('SELECT value FROM app_config WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? row.value : fallback;
}

export function getEffectiveProductsForDate(db: Database.Database, targetDate: string): Product[] {
  const rows = db
    .prepare(
      'SELECT code, name, description, unit_label, has_commercial_inventory, public_price, preferential_price, container_price, current_stock FROM products ORDER BY CASE code WHEN \'botellon_agua\' THEN 1 WHEN \'hielo_3kg\' THEN 2 WHEN \'paca_24\' THEN 3 ELSE 4 END'
    )
    .all() as Array<{
    code: ProductCode;
    name: string;
    description: string;
    unit_label: string;
    has_commercial_inventory: number;
    public_price: number | null;
    preferential_price: number | null;
    container_price: number | null;
    current_stock: number;
  }>;

  // Apply any scheduled price_history entries whose effective_from <= targetDate
  return rows.map((p) => {
    let publicPrice = p.public_price;
    let preferentialPrice = p.preferential_price;
    let containerPrice = p.container_price;

    const latestPublic = db
      .prepare(
        'SELECT new_price FROM price_history WHERE product_code = ? AND price_type = \'public\' AND effective_from <= ? ORDER BY effective_from DESC, id DESC LIMIT 1'
      )
      .get(p.code, targetDate) as { new_price: number | null } | undefined;
    if (latestPublic) publicPrice = latestPublic.new_price;

    const latestPref = db
      .prepare(
        'SELECT new_price FROM price_history WHERE product_code = ? AND price_type = \'preferential\' AND effective_from <= ? ORDER BY effective_from DESC, id DESC LIMIT 1'
      )
      .get(p.code, targetDate) as { new_price: number | null } | undefined;
    if (latestPref) preferentialPrice = latestPref.new_price;

    const latestContainer = db
      .prepare(
        'SELECT new_price FROM price_history WHERE product_code = ? AND price_type = \'container\' AND effective_from <= ? ORDER BY effective_from DESC, id DESC LIMIT 1'
      )
      .get(p.code, targetDate) as { new_price: number | null } | undefined;
    if (latestContainer) containerPrice = latestContainer.new_price;

    return {
      code: p.code,
      name: p.name,
      description: p.description,
      unitLabel: p.unit_label,
      hasCommercialInventory: Boolean(p.has_commercial_inventory),
      publicPrice,
      preferentialPrice,
      containerPrice,
      currentStock: p.current_stock,
    };
  });
}

export function getEffectiveMotoRentalRate(db: Database.Database, targetDate: string): number {
  const latest = db
    .prepare(
      'SELECT new_price FROM price_history WHERE product_code = \'moto_rental\' AND price_type = \'moto_rental\' AND effective_from <= ? ORDER BY effective_from DESC, id DESC LIMIT 1'
    )
    .get(targetDate) as { new_price: number | null } | undefined;
  if (latest && latest.new_price !== null) return latest.new_price;
  return Number(getAppConfigValue(db, 'moto_rental_rate', '3000')) || 3000;
}

export function logActivity(
  db: Database.Database,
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
) {
  db.prepare(
    `INSERT INTO activity_logs (user_id, user_name, user_role, action_type, entity_type, entity_id, summary, amount_cop, business_date, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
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

export function seedDemoOperations(
  db: Database.Database,
  jefeUserId: number,
  jefeName: string,
  demoAdminPassword: string
) {
  const today = getColombiaDate();
  const yesterday = getPreviousColombiaDate(today);
  const now = getColombiaTimestamp();

  // Create demo week & Sunday administrators with user-supplied password (no hardcoded secret)
  const adminHash = hashPassword(demoAdminPassword);
  const insertUser = db.prepare(`
    INSERT INTO users (username, full_name, password_hash, role, permissions_json, active, is_demo, created_at)
    VALUES (?, ?, ?, ?, ?, 1, 1, ?)
  `);
  const adminWeekRes = insertUser.run(
    'admin_semana',
    'Carlos Méndez [DEMO]',
    adminHash,
    'admin_semana',
    JSON.stringify(ROLE_DEFAULT_PERMISSIONS.admin_semana),
    now
  );
  const adminWeekId = Number(adminWeekRes.lastInsertRowid);

  insertUser.run(
    'admin_domingo',
    'Laura Gómez [DEMO]',
    adminHash,
    'admin_domingo',
    JSON.stringify(ROLE_DEFAULT_PERMISSIONS.admin_domingo),
    now
  );

  const operarioRes = insertUser.run(
    'operario_planta',
    'Mateo Silva [DEMO]',
    adminHash,
    'operario',
    JSON.stringify(ROLE_DEFAULT_PERMISSIONS.operario),
    now
  );
  const operarioUserId = Number(operarioRes.lastInsertRowid);

  // Demo drivers
  const insertDriver = db.prepare(`
    INSERT INTO drivers (full_name, document_number, phone, vehicle_plate, moto_rental_rate, active, is_demo, created_at)
    VALUES (?, ?, ?, ?, ?, 1, 1, ?)
  `);
  const d1 = Number(
    insertDriver.run('Andrés Felipe Rojas [DEMO]', '1088234510', '3104558899', 'KLT-45D', null, now).lastInsertRowid
  );
  const d2 = Number(
    insertDriver.run('Jhonathan Vargas [DEMO]', '1088991234', '3207781122', 'MNP-82E', null, now).lastInsertRowid
  );

  // Demo plant employees
  const insertEmp = db.prepare(`
    INSERT INTO employees (full_name, document_number, position, monthly_salary, linked_user_id, active, is_demo, created_at)
    VALUES (?, ?, ?, ?, ?, 1, 1, ?)
  `);
  const emp1 = Number(insertEmp.run('Mateo Silva [DEMO]', '1087654321', 'Operario de llenado', 1450000, operarioUserId, now).lastInsertRowid);
  insertEmp.run('Sofía Morales [DEMO]', '1087112233', 'Operaria de empaque y hielo', 1450000, null, now);

  // Demo supply request from plant operario
  db.prepare(
    `INSERT INTO supply_requests (business_date, category, item_name, quantity_note, urgency, status, requested_by, requested_by_name, notes, created_at, updated_at)
     VALUES (?, 'empaque', 'Paquetes de bolsas para hielo de 3 kg', '5 paquetes', 'normal', 'solicitado_operario', ?, 'Mateo Silva [DEMO]', '[DEMO] Queda stock para 2 días en planta', ?, ?)`
  ).run(today, operarioUserId, now, now);

  // Set initial continuous commercial inventory from yesterday's closed shift
  // Yesterday: Hielo 3kg -> 25 final, Pacas -> 18 final, Bolsas 6L -> 40 final
  const setStock = db.prepare('UPDATE products SET current_stock = ?, updated_at = ? WHERE code = ?');
  setStock.run(25, now, 'hielo_3kg');
  setStock.run(18, now, 'paca_24');
  setStock.run(40, now, 'bolsa_6l');

  // Yesterday's closed inventory entries & movements for continuity proof
  const insertEntry = db.prepare(`
    INSERT INTO inventory_entries (business_date, product_code, quantity, balance_before, balance_after, delivered_by_note, recorded_by, recorded_by_name, notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertMove = db.prepare(`
    INSERT INTO inventory_movements (business_date, product_code, movement_type, quantity_delta, balance_before, balance_after, reference_type, reference_id, user_id, user_name, notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const e1 = Number(insertEntry.run(yesterday, 'hielo_3kg', 25, 0, 25, 'Mateo Silva [DEMO]', adminWeekId, 'Carlos Méndez [DEMO]', 'Saldo inicial de demostración jornada anterior', now).lastInsertRowid);
  insertMove.run(yesterday, 'hielo_3kg', 'entrada_empleados', 25, 0, 25, 'inventory_entry', e1, adminWeekId, 'Carlos Méndez [DEMO]', '[DEMO] Saldo jornada anterior', now);

  const e2 = Number(insertEntry.run(yesterday, 'paca_24', 18, 0, 18, 'Sofía Morales [DEMO]', adminWeekId, 'Carlos Méndez [DEMO]', 'Saldo inicial de demostración jornada anterior', now).lastInsertRowid);
  insertMove.run(yesterday, 'paca_24', 'entrada_empleados', 18, 0, 18, 'inventory_entry', e2, adminWeekId, 'Carlos Méndez [DEMO]', '[DEMO] Saldo jornada anterior', now);

  const e3 = Number(insertEntry.run(yesterday, 'bolsa_6l', 40, 0, 40, 'Sofía Morales [DEMO]', adminWeekId, 'Carlos Méndez [DEMO]', 'Saldo inicial de demostración jornada anterior', now).lastInsertRowid);
  insertMove.run(yesterday, 'bolsa_6l', 'entrada_empleados', 40, 0, 40, 'inventory_entry', e3, adminWeekId, 'Carlos Méndez [DEMO]', '[DEMO] Saldo jornada anterior', now);

  // Yesterday's closed daily closing snapshot so today clearly shows inherited opening stock
  const yesterdaySnapshot = {
    businessDate: yesterday,
    openingBalances: { hielo_3kg: 0, paca_24: 0, bolsa_6l: 0 },
    closingBalances: { hielo_3kg: 25, paca_24: 18, bolsa_6l: 40 },
    directSalesTotal: 85000,
    driversPublicTotal: 112000,
    driversCompanyTotal: 102000,
    cashSurplus: 187000,
    demo: true,
  };
  db.prepare(
    `INSERT INTO daily_closings (business_date, status, snapshot_json, closed_by, closed_by_name, closed_at, notes)
     VALUES (?, 'cerrado', ?, ?, ?, ?, ?)`
  ).run(yesterday, JSON.stringify(yesterdaySnapshot), adminWeekId, 'Carlos Méndez [DEMO]', now, '[DEMO] Cierre de jornada anterior');

  // Seed yesterday's materials closing so today's tapas/bandas carry over continuously
  db.prepare(
    `INSERT INTO materials_daily (business_date, bandas_previous_employees, bandas_received_from_boss, bandas_delivered_to_employees, bandas_final_available, bandas_used, tapas_previous, tapas_entered, tapas_used, tapas_final, verified_with_employees, notes, recorded_by, recorded_by_name, updated_at)
     VALUES (?, 50, 200, 100, 90, 60, 180, 100, 60, 220, 'Mateo Silva [DEMO]', '[DEMO] Saldo continuo de tapas y bandas', ?, ?, ?)`
  ).run(yesterday, adminWeekId, 'Carlos Méndez [DEMO]', now);

  // Today's demo operations: 1 employee entry for hielo_3kg (+30 -> 55), 1 dispatch for Driver 1 (5 botellones, 8 hielo, 3 pacas, 10 bolsas 6L)
  const eToday = Number(insertEntry.run(today, 'hielo_3kg', 30, 25, 55, 'Sofía Morales [DEMO]', adminWeekId, 'Carlos Méndez [DEMO]', '[DEMO] Entrega de hielo turno mañana', now).lastInsertRowid);
  insertMove.run(today, 'hielo_3kg', 'entrada_empleados', 30, 25, 55, 'inventory_entry', eToday, adminWeekId, 'Carlos Méndez [DEMO]', '[DEMO] Entrega turno mañana', now);

  const dispRes = db
    .prepare(
      `INSERT INTO delivery_dispatches (business_date, driver_id, trip_number, dispatched_at, botellones_out, hielo_out, pacas_out, bolsas_6l_out, recorded_by, recorded_by_name, notes)
       VALUES (?, ?, 1, ?, 5, 8, 3, 10, ?, ?, ?)`
    )
    .run(today, d1, now, adminWeekId, 'Carlos Méndez [DEMO]', '[DEMO] Viaje 1 ruta centro');
  const dispId = Number(dispRes.lastInsertRowid);

  // Deduct dispatched commercial stock (55->47 hielo, 18->15 pacas, 40->30 bolsa_6l)
  setStock.run(47, now, 'hielo_3kg');
  setStock.run(15, now, 'paca_24');
  setStock.run(30, now, 'bolsa_6l');
  insertMove.run(today, 'hielo_3kg', 'salida_domiciliario', -8, 55, 47, 'delivery_dispatch', dispId, adminWeekId, 'Carlos Méndez [DEMO]', '[DEMO] Salida Viaje 1 - Andrés Felipe Rojas', now);
  insertMove.run(today, 'paca_24', 'salida_domiciliario', -3, 18, 15, 'delivery_dispatch', dispId, adminWeekId, 'Carlos Méndez [DEMO]', '[DEMO] Salida Viaje 1 - Andrés Felipe Rojas', now);
  insertMove.run(today, 'bolsa_6l', 'salida_domiciliario', -10, 40, 30, 'delivery_dispatch', dispId, adminWeekId, 'Carlos Méndez [DEMO]', '[DEMO] Salida Viaje 1 - Andrés Felipe Rojas', now);

  // Also add a second driver dispatch already returned so settlement calculation is visible immediately
  const disp2Res = db
    .prepare(
      `INSERT INTO delivery_dispatches (business_date, driver_id, trip_number, dispatched_at, botellones_out, hielo_out, pacas_out, bolsas_6l_out, recorded_by, recorded_by_name, notes)
       VALUES (?, ?, 1, ?, 4, 5, 2, 5, ?, ?, ?)`
    )
    .run(today, d2, now, adminWeekId, 'Carlos Méndez [DEMO]', '[DEMO] Viaje 1 zona norte');
  const disp2Id = Number(disp2Res.lastInsertRowid);
  setStock.run(42, now, 'hielo_3kg');
  setStock.run(13, now, 'paca_24');
  setStock.run(25, now, 'bolsa_6l');
  insertMove.run(today, 'hielo_3kg', 'salida_domiciliario', -5, 47, 42, 'delivery_dispatch', disp2Id, adminWeekId, 'Carlos Méndez [DEMO]', '[DEMO] Salida Viaje 1 - Jhonathan Vargas', now);
  insertMove.run(today, 'paca_24', 'salida_domiciliario', -2, 15, 13, 'delivery_dispatch', disp2Id, adminWeekId, 'Carlos Méndez [DEMO]', '[DEMO] Salida Viaje 1 - Jhonathan Vargas', now);
  insertMove.run(today, 'bolsa_6l', 'salida_domiciliario', -5, 30, 25, 'delivery_dispatch', disp2Id, adminWeekId, 'Carlos Méndez [DEMO]', '[DEMO] Salida Viaje 1 - Jhonathan Vargas', now);

  // Return for driver 2: returned 1 hielo unsold, 0 pacas, 1 bolsa 6l unsold, 4 empty botellones
  db.prepare(
    `INSERT INTO delivery_returns (dispatch_id, business_date, driver_id, returned_at, botellones_empty_returned, botellones_full_returned, botellones_new_sold, botellones_exchange_sold, hielo_returned, pacas_returned, bolsas_6l_returned, hielo_sold, pacas_sold, bolsas_6l_sold, public_total, company_total, driver_margin, recorded_by, recorded_by_name, notes)
     VALUES (?, ?, ?, ?, 4, 0, 0, 4, 1, 0, 1, 4, 2, 4, 58000, 54800, 3200, ?, ?, ?)`
  ).run(disp2Id, today, d2, now, adminWeekId, 'Carlos Méndez [DEMO]', '[DEMO] Retorno Viaje 1 con 1 hielo y 1 bolsa 6L devueltas');
  setStock.run(43, now, 'hielo_3kg');
  setStock.run(26, now, 'bolsa_6l');
  insertMove.run(today, 'hielo_3kg', 'retorno_domiciliario', 1, 42, 43, 'delivery_return', disp2Id, adminWeekId, 'Carlos Méndez [DEMO]', '[DEMO] Retorno no vendido Viaje 1 - Jhonathan Vargas', now);
  insertMove.run(today, 'bolsa_6l', 'retorno_domiciliario', 1, 25, 26, 'delivery_return', disp2Id, adminWeekId, 'Carlos Méndez [DEMO]', '[DEMO] Retorno no vendido Viaje 1 - Jhonathan Vargas', now);

  // Open today's cash session with $50.000 base
  db.prepare(`INSERT OR IGNORE INTO cash_sessions (business_date, opening_base, next_day_base, status) VALUES (?, 50000, 50000, 'abierta')`).run(today);

  // Demo advance pending Boss confirmation
  db.prepare(
    `INSERT INTO salary_advances (business_date, employee_id, amount, status, recorded_by, recorded_by_name, notes, created_at)
     VALUES (?, ?, 100000, 'pendiente_confirmacion', ?, ?, '[DEMO] Anticipo quincenal pendiente de confirmación del Jefe', ?)`
  ).run(today, emp1, adminWeekId, 'Carlos Méndez [DEMO]', now);

  logActivity(db, {
    userId: jefeUserId,
    userName: jefeName,
    userRole: 'jefe',
    actionType: 'inicializacion_demo',
    entityType: 'system',
    summary: 'Sistema inicializado con datos de demostración [DEMO] claramente identificados',
    businessDate: today,
  });
}
