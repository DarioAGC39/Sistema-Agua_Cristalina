import type {
  ActivityLog,
  AuthUser,
  CashSessionSummary,
  ChemicalStatus,
  DailyClosingSummary,
  DeliveryDispatch,
  DirectSale,
  Driver,
  DriverSettlementSummary,
  EmployeeRecord,
  ExpenseRecord,
  InventoryEntry,
  InventoryMovement,
  MaterialsDailyRecord,
  PhysicalCount,
  PriceHistoryEntry,
  Product,
  PurchaseRecord,
  SalaryAdvance,
  SalaryPayment,
  SupplyRequest,
} from '../types';

const TOKEN_STORAGE_KEY = 'ac_auth_token';

function readStoredToken(): string | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(TOKEN_STORAGE_KEY) : null;
  } catch {
    return null;
  }
}

let inMemoryToken: string | null = readStoredToken();

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
  try {
    if (typeof window !== 'undefined') {
      if (token) {
        window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
      } else {
        window.localStorage.removeItem(TOKEN_STORAGE_KEY);
      }
    }
  } catch {
    // Ignore storage access errors in restricted iframes
  }
}

export function getAuthToken(): string | null {
  if (!inMemoryToken) {
    inMemoryToken = readStoredToken();
  }
  return inMemoryToken;
}

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (inMemoryToken) {
    headers.Authorization = `Bearer ${inMemoryToken}`;
  }

  const res = await fetch(path, { ...options, headers });
  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    const cleanText = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    data = { error: cleanText ? cleanText.slice(0, 180) : `Error ${res.status} del servidor.` };
  }

  if (!res.ok) {
    const errMsg = (data as { error?: string })?.error || `Error ${res.status}`;
    throw new Error(errMsg);
  }
  return data as T;
}

export const api = {
  // Auth
  getAuthStatus: () =>
    apiFetch<{ initialized: boolean; ephemeralDb?: boolean; colombiaDate: string; colombiaTime: string }>(
      '/api/v1/auth/status'
    ),
  setupInitialBoss: (payload: {
    username: string;
    fullName: string;
    password: string;
  }) => apiFetch<{ token: string; user: AuthUser }>('/api/v1/auth/setup', { method: 'POST', body: JSON.stringify(payload) }),
  login: (username: string, password: string) =>
    apiFetch<{ token: string; user: AuthUser }>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  me: () => apiFetch<{ user: AuthUser; colombiaDate: string }>('/api/v1/auth/me'),

  // Users (Jefe)
  getUsers: () => apiFetch<{ users: AuthUser[] }>('/api/v1/users'),
  createUser: (payload: {
    username: string;
    fullName: string;
    password: string;
    role: string;
    permissions: string[];
  }) => apiFetch<{ id: number }>('/api/v1/users', { method: 'POST', body: JSON.stringify(payload) }),
  updateUser: (
    id: number,
    payload: { fullName?: string; role?: string; active?: boolean; permissions?: string[]; newPassword?: string }
  ) => apiFetch<{ ok: boolean }>(`/api/v1/users/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),

  // Dashboard
  getDashboard: (date: string) =>
    apiFetch<{
      businessDate: string;
      products: Product[];
      todayDirectSales: { total: number; botellones: number; hielo: number; pacas: number; bolsas6l: number };
      todayDrivers: {
        companyProductsTotal: number;
        publicTotal: number;
        motoRentalTotal: number;
        driverMarginTotal: number;
        activeTripsCount: number;
        pendingReturnsCount: number;
        breakdown: DriverSettlementSummary[];
      };
      entriesToday: Array<{ productCode: string; qty: number }>;
      cashSummary: { openingBase: number; expectedCash: number; status: string; surplusToCompany: number | null };
      dayClosed: boolean;
      recentMovements: Array<{
        id: number;
        businessDate: string;
        productName: string;
        movementType: string;
        quantityDelta: number;
        balanceAfter: number;
        userName: string;
        createdAt: string;
      }>;
      bossPrivateFinance: {
        monthPrefix: string;
        monthDirectSales: number;
        monthDriversCompanySales: number;
        monthMotoRental: number;
        monthRevenue: number;
        monthPurchases: number;
        monthExpenses: number;
        monthPayroll: number;
        monthEstimatedProfit: number;
        pendingAdvancesCount: number;
      } | null;
      operarioSummary?: {
        physicalCounts: Array<{
          productCode: string;
          productName: string;
          systemStock: number;
          physicalStock: number;
          difference: number;
          status: string;
          employeesParticipating: string;
        }>;
        chemicals: Array<{
          code: string;
          name: string;
          status: string;
          updatedByName: string;
          updatedAt: string;
        }>;
        materials: {
          bandasFinalAvailable: number;
          tapasFinal: number;
          bandasUsed: number;
        } | null;
        pendingSupplyRequestsCount: number;
        linkedEmployee: { id: number; fullName: string; position: string } | null;
      } | null;
    }>(`/api/v1/dashboard?date=${encodeURIComponent(date)}`),

  // Products & Prices
  getProducts: (date: string) =>
    apiFetch<{ businessDate: string; products: Product[]; motoRentalRate: number; cashBaseAmount: number }>(
      `/api/v1/products?date=${encodeURIComponent(date)}`
    ),
  getPriceHistory: () => apiFetch<{ history: PriceHistoryEntry[] }>('/api/v1/prices/history'),
  updatePrice: (payload: {
    productCode: string;
    priceType: 'public' | 'preferential' | 'container' | 'moto_rental';
    newPrice: number | null;
    effectiveFrom: string;
    notes: string;
  }) => apiFetch<{ ok: boolean }>('/api/v1/prices/update', { method: 'POST', body: JSON.stringify(payload) }),

  // Commercial Inventory
  getInventoryOverview: (date: string) =>
    apiFetch<{
      businessDate: string;
      dayClosed: boolean;
      products: Product[];
      entries: InventoryEntry[];
      movements: InventoryMovement[];
      physicalCounts: PhysicalCount[];
      openingBalances: Record<string, { opening: number; entries: number; directSold: number; driversSold: number; closing: number }>;
    }>(`/api/v1/inventory/overview?date=${encodeURIComponent(date)}`),
  createInventoryEntry: (payload: {
    businessDate: string;
    productCode: string;
    quantity: number;
    deliveredByNote: string;
    notes: string;
  }) => apiFetch<{ id: number }>('/api/v1/inventory/entries', { method: 'POST', body: JSON.stringify(payload) }),
  savePhysicalCount: (payload: {
    businessDate: string;
    productCode: string;
    physicalStock: number;
    status: 'pendiente' | 'en_revision' | 'confirmado';
    employeesParticipating: string;
    observations: string;
  }) => apiFetch<{ ok: boolean; difference: number; status?: string }>('/api/v1/inventory/physical-counts', { method: 'POST', body: JSON.stringify(payload) }),
  authorizedInventoryAdjustment: (payload: {
    businessDate: string;
    productCode: string;
    newStock: number;
    reason: string;
  }) =>
    apiFetch<{ ok: boolean }>('/api/v1/inventory/authorized-adjustment', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Direct Sales
  getDirectSales: (date: string) =>
    apiFetch<{ businessDate: string; sales: DirectSale[] }>(`/api/v1/sales?date=${encodeURIComponent(date)}`),
  createDirectSale: (payload: {
    businessDate: string;
    botellonExchangeQty: number;
    botellonNewQty: number;
    hieloQty: number;
    pacaQty: number;
    bolsa6lQty: number;
    notes: string;
  }) => apiFetch<{ id: number; totalAmount: number }>('/api/v1/sales', { method: 'POST', body: JSON.stringify(payload) }),

  // Drivers & Deliveries
  getDrivers: () => apiFetch<{ drivers: Driver[] }>('/api/v1/drivers'),
  createDriver: (payload: {
    fullName: string;
    documentNumber: string;
    phone: string;
    vehiclePlate: string;
    motoRentalRate: number | null;
  }) => apiFetch<{ id: number }>('/api/v1/drivers', { method: 'POST', body: JSON.stringify(payload) }),
  updateDriver: (
    id: number,
    payload: { active?: boolean; phone?: string; vehiclePlate?: string; motoRentalRate?: number | null }
  ) => apiFetch<{ ok: boolean }>(`/api/v1/drivers/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  getDeliveriesDay: (date: string) =>
    apiFetch<{
      businessDate: string;
      dayClosed: boolean;
      dispatches: DeliveryDispatch[];
      settlements: DriverSettlementSummary[];
    }>(`/api/v1/deliveries/day?date=${encodeURIComponent(date)}`),
  createDispatch: (payload: {
    businessDate: string;
    driverId: number;
    botellonesOut: number;
    hieloOut: number;
    pacasOut: number;
    bolsas6lOut: number;
    notes: string;
  }) => apiFetch<{ id: number; tripNumber: number }>('/api/v1/deliveries/dispatches', { method: 'POST', body: JSON.stringify(payload) }),
  createReturn: (payload: {
    dispatchId: number;
    botellonesEmptyReturned: number;
    botellonesFullReturned: number;
    botellonesNewSold: number;
    hieloReturned: number;
    pacasReturned: number;
    bolsas6lReturned: number;
    notes: string;
  }) =>
    apiFetch<{ id: number; publicTotal: number; companyTotal: number; driverMargin: number }>(
      '/api/v1/deliveries/returns',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  saveDriverSettlement: (payload: {
    businessDate: string;
    driverId: number;
    cashDelivered: number;
    motoRentalFee: number;
    notes: string;
  }) =>
    apiFetch<{ ok: boolean; totalDueToCompany: number; pendingDifference: number }>('/api/v1/deliveries/settlements', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Materials (Phase 2)
  getMaterials: (date: string) =>
    apiFetch<{
      businessDate: string;
      dayClosed: boolean;
      record: MaterialsDailyRecord;
      chemicals: ChemicalStatus[];
    }>(`/api/v1/materials?date=${encodeURIComponent(date)}`),
  saveMaterials: (payload: {
    businessDate: string;
    bandasPreviousEmployees: number;
    bandasReceivedFromBoss: number;
    bandasDeliveredToEmployees: number;
    bandasFinalAvailable: number;
    tapasPrevious: number;
    tapasEntered: number;
    verifiedWithEmployees: string;
    notes: string;
  }) =>
    apiFetch<{ ok: boolean; bandasUsed: number; tapasUsed: number; tapasFinal: number }>('/api/v1/materials', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateChemicalStatus: (code: string, payload: { status: string; notes: string }) =>
    apiFetch<{ ok: boolean }>(`/api/v1/materials/chemicals/${code}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  getSupplyRequests: () => apiFetch<{ requests: SupplyRequest[] }>('/api/v1/materials/supply-requests'),
  createSupplyRequest: (payload: {
    businessDate: string;
    category: 'empaque' | 'sellado' | 'limpieza' | 'quimico';
    itemName: string;
    quantityNote: string;
    urgency: 'normal' | 'urgente';
    notes: string;
  }) => apiFetch<{ id: number; status: string }>('/api/v1/materials/supply-requests', { method: 'POST', body: JSON.stringify(payload) }),
  updateSupplyRequest: (id: number, payload: { status: 'solicitado_al_jefe' | 'comprado_atendido'; notes?: string }) =>
    apiFetch<{ ok: boolean }>(`/api/v1/materials/supply-requests/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),

  // Cash Register (Phase 2)
  getCash: (date: string) => apiFetch<CashSessionSummary & { dayClosed: boolean }>(`/api/v1/cash?date=${encodeURIComponent(date)}`),
  createCashMovement: (payload: {
    businessDate: string;
    movementType: 'ingreso' | 'gasto' | 'retiro' | 'anticipo';
    concept: string;
    amount: number;
    notes: string;
  }) => apiFetch<{ id: number }>('/api/v1/cash/movements', { method: 'POST', body: JSON.stringify(payload) }),
  closeCash: (payload: { businessDate: string; countedCash: number; notes: string }) =>
    apiFetch<{ ok: boolean; difference: number; surplusToCompany: number }>('/api/v1/cash/close', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Purchases & Expenses (Phase 2)
  getPurchases: (month: string) =>
    apiFetch<{ month: string; purchases: PurchaseRecord[] }>(`/api/v1/finance/purchases?month=${encodeURIComponent(month)}`),
  createPurchase: (payload: {
    businessDate: string;
    category: string;
    itemName: string;
    quantity: number;
    unitLabel: string;
    totalCost: number;
    supplier: string;
    notes: string;
  }) => apiFetch<{ id: number }>('/api/v1/finance/purchases', { method: 'POST', body: JSON.stringify(payload) }),
  getExpenses: (params: { date?: string; month?: string }) =>
    apiFetch<{ expenses: ExpenseRecord[] }>(
      `/api/v1/finance/expenses?${params.date ? `date=${encodeURIComponent(params.date)}` : `month=${encodeURIComponent(params.month || '')}`}`
    ),
  createExpense: (payload: {
    businessDate: string;
    category: string;
    description: string;
    amount: number;
    notes: string;
    deductFromCash: boolean;
  }) => apiFetch<{ id: number }>('/api/v1/finance/expenses', { method: 'POST', body: JSON.stringify(payload) }),

  // Payroll & Advances (Phase 2)
  getEmployees: () => apiFetch<{ employees: EmployeeRecord[] }>('/api/v1/payroll/employees'),
  createEmployee: (payload: {
    fullName: string;
    documentNumber: string;
    position: string;
    monthlySalary: number;
    linkedUserId?: number | null;
  }) => apiFetch<{ id: number }>('/api/v1/payroll/employees', { method: 'POST', body: JSON.stringify(payload) }),
  updateEmployee: (
    id: number,
    payload: { monthlySalary?: number; active?: boolean; position?: string; linkedUserId?: number | null }
  ) => apiFetch<{ ok: boolean }>(`/api/v1/payroll/employees/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  getAdvances: () =>
    apiFetch<{
      advances: SalaryAdvance[];
      linkedEmployee?: { id: number; fullName: string; position: string } | null;
    }>('/api/v1/payroll/advances'),
  createAdvance: (payload: {
    businessDate: string;
    employeeId: number;
    amount: number;
    notes: string;
    deductFromCash: boolean;
  }) => apiFetch<{ id: number }>('/api/v1/payroll/advances', { method: 'POST', body: JSON.stringify(payload) }),
  confirmAdvance: (id: number) => apiFetch<{ ok: boolean }>(`/api/v1/payroll/advances/${id}/confirm`, { method: 'POST' }),
  getSalaryPayments: () => apiFetch<{ payments: SalaryPayment[] }>('/api/v1/payroll/payments'),
  createSalaryPayment: (payload: { employeeId: number; periodMonth: string; notes: string }) =>
    apiFetch<{ id: number; baseSalary: number; advancesDeducted: number; netPaid: number }>('/api/v1/payroll/payments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Daily Closing
  getClosingSummary: (date: string) =>
    apiFetch<{
      summary: DailyClosingSummary;
      history: Array<{ businessDate: string; status: string; closedByName: string; closedAt: string; notes: string }>;
    }>(`/api/v1/closings/summary?date=${encodeURIComponent(date)}`),
  confirmClosing: (payload: { businessDate: string; notes: string }) =>
    apiFetch<{ ok: boolean; summary: DailyClosingSummary }>('/api/v1/closings/confirm', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  correctClosing: (date: string, payload: { reason: string; reopenDay: boolean }) =>
    apiFetch<{ ok: boolean }>(`/api/v1/closings/${encodeURIComponent(date)}/correct`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Reports, Audit & Android Readiness
  getReports: (period: 'daily' | 'weekly' | 'monthly' | 'annual', date: string) =>
    apiFetch<{
      period: string;
      targetDate: string;
      directSales: Record<string, number>;
      driverSales: Record<string, number>;
      motoTotal: number;
      purchasesTotal: number;
      expensesTotal: number;
      payrollTotal: number;
      totalRevenue: number;
      totalOutflows: number;
      estimatedNetProfit: number;
      closings: Array<{ businessDate: string; status: string; closedByName: string; closedAt: string; notes: string }>;
    }>(`/api/v1/reports?period=${period}&date=${encodeURIComponent(date)}`),
  getAuditLogs: () => apiFetch<{ logs: ActivityLog[] }>('/api/v1/audit'),
  getAndroidReadiness: () =>
    apiFetch<{
      apiVersion: string;
      timezone: string;
      currency: string;
      authScheme: string;
      plannedModules: Array<{ targetApp: string; status: string; endpoints: string[] }>;
    }>('/api/v1/system/android-readiness'),
};
