export type UserRole = 'jefe' | 'admin_semana' | 'admin_domingo' | 'operario' | 'domiciliario';

export type PermissionKey =
  | 'view_private_finance'
  | 'manage_prices'
  | 'manage_users'
  | 'manage_purchases'
  | 'manage_payroll'
  | 'confirm_advances'
  | 'authorize_closing_correction'
  | 'register_sales'
  | 'register_inventory'
  | 'participate_physical_count'
  | 'register_deliveries'
  | 'register_cash'
  | 'register_expenses'
  | 'register_advances'
  | 'register_materials'
  | 'request_supplies';

export interface AuthUser {
  id: number;
  username: string;
  fullName: string;
  role: UserRole;
  active: boolean;
  permissions: PermissionKey[];
  isDemo?: boolean;
  createdAt: string;
}

export type ProductCode = 'botellon_agua' | 'hielo_3kg' | 'paca_24' | 'bolsa_6l';

export interface Product {
  code: ProductCode;
  name: string;
  description: string;
  unitLabel: string;
  hasCommercialInventory: boolean;
  publicPrice: number | null;
  preferentialPrice: number | null;
  containerPrice: number | null;
  currentStock: number;
}

export interface PriceHistoryEntry {
  id: number;
  productCode: string;
  productName: string;
  priceType: 'public' | 'preferential' | 'container' | 'moto_rental';
  oldPrice: number | null;
  newPrice: number | null;
  effectiveFrom: string;
  changedByName: string;
  notes: string;
  createdAt: string;
}

export interface InventoryEntry {
  id: number;
  businessDate: string;
  productCode: ProductCode;
  productName: string;
  quantity: number;
  balanceBefore: number;
  balanceAfter: number;
  deliveredByNote: string;
  recordedByName: string;
  notes: string;
  createdAt: string;
}

export interface InventoryMovement {
  id: number;
  businessDate: string;
  productCode: ProductCode;
  productName: string;
  movementType:
    | 'entrada_empleados'
    | 'venta_directa'
    | 'salida_domiciliario'
    | 'retorno_domiciliario'
    | 'ajuste_autorizado';
  quantityDelta: number;
  balanceBefore: number;
  balanceAfter: number;
  referenceType: string;
  referenceId: number | null;
  userName: string;
  notes: string;
  createdAt: string;
}

export interface PhysicalCount {
  id: number;
  businessDate: string;
  productCode: ProductCode;
  productName: string;
  systemStock: number;
  physicalStock: number;
  difference: number;
  status: 'pendiente' | 'en_revision' | 'confirmado';
  employeesParticipating: string;
  observations: string;
  recordedByName: string;
  confirmedByName: string | null;
  confirmedAt: string | null;
}

export interface DirectSale {
  id: number;
  businessDate: string;
  botellonExchangeQty: number;
  botellonExchangeUnitPrice: number;
  botellonNewQty: number;
  botellonNewWaterPrice: number;
  botellonNewContainerPrice: number;
  hieloQty: number;
  hieloUnitPrice: number;
  pacaQty: number;
  pacaUnitPrice: number;
  bolsa6lQty: number;
  bolsa6lUnitPrice: number;
  totalAmount: number;
  recordedByName: string;
  notes: string;
  createdAt: string;
}

export interface Driver {
  id: number;
  fullName: string;
  documentNumber: string;
  phone: string;
  vehiclePlate: string;
  motoRentalRate: number | null;
  active: boolean;
  linkedUserId: number | null;
  isDemo?: boolean;
}

export interface DeliveryDispatch {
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
  returnRecord: DeliveryReturn | null;
}

export interface DeliveryReturn {
  id: number;
  dispatchId: number;
  businessDate: string;
  driverId: number;
  returnedAt: string;
  botellonesEmptyReturned: number;
  botellonesFullReturned: number;
  botellonesNewSold: number;
  botellonesExchangeSold: number;
  hieloReturned: number;
  pacasReturned: number;
  bolsas6lReturned: number;
  hieloSold: number;
  pacasSold: number;
  bolsas6lSold: number;
  publicTotal: number;
  companyTotal: number;
  driverMargin: number;
  recordedByName: string;
  notes: string;
}

export interface DriverSettlementSummary {
  driverId: number;
  driverName: string;
  vehiclePlate: string;
  tripsCount: number;
  returnsCount: number;
  pendingReturnsCount: number;
  botellonesOut: number;
  botellonesExchangeSold: number;
  botellonesNewSold: number;
  botellonesEmptyReturned: number;
  botellonesFullReturned: number;
  hieloOut: number;
  hieloReturned: number;
  hieloSold: number;
  pacasOut: number;
  pacasReturned: number;
  pacasSold: number;
  bolsas6lOut: number;
  bolsas6lReturned: number;
  bolsas6lSold: number;
  totalPublicSales: number;
  totalCompanyProductsDue: number;
  driverGrossMargin: number;
  motoRentalFee: number;
  totalDueToCompany: number;
  cashDelivered: number;
  pendingDifference: number;
  settled: boolean;
  settlementId: number | null;
  settledByName: string | null;
  notes: string;
}

export interface MaterialsDailyRecord {
  id: number;
  businessDate: string;
  bandasPreviousEmployees: number;
  bandasReceivedFromBoss: number;
  bandasDeliveredToEmployees: number;
  bandasFinalAvailable: number;
  bandasUsed: number;
  tapasPrevious: number;
  tapasEntered: number;
  tapasUsed: number;
  tapasFinal: number;
  verifiedWithEmployees: string;
  notes: string;
  recordedByName: string;
  updatedAt: string;
}

export interface ChemicalStatus {
  code: 'polimero' | 'sulfato_aluminio' | 'dioxido_cloro';
  name: string;
  status: 'disponible' | 'por_agotarse' | 'agotado';
  updatedByName: string;
  updatedAt: string;
  notes: string;
}

export interface SupplyRequest {
  id: number;
  businessDate: string;
  category: 'empaque' | 'sellado' | 'limpieza' | 'quimico';
  itemName: string;
  quantityNote: string;
  urgency: 'normal' | 'urgente';
  status: 'solicitado_operario' | 'solicitado_al_jefe' | 'comprado_atendido';
  requestedByName: string;
  forwardedByName: string | null;
  resolvedByName: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface CashMovement {
  id: number;
  businessDate: string;
  movementType: 'ingreso' | 'gasto' | 'retiro' | 'anticipo';
  concept: string;
  amount: number;
  recordedByName: string;
  notes: string;
  createdAt: string;
}

export interface CashSessionSummary {
  businessDate: string;
  openingBase: number;
  directSalesCash: number;
  driverCashDelivered: number;
  manualIncome: number;
  expensesTotal: number;
  withdrawalsTotal: number;
  advancesTotal: number;
  expectedCash: number;
  countedCash: number | null;
  difference: number | null;
  nextDayBase: number;
  surplusToCompany: number | null;
  status: 'abierta' | 'cerrada';
  closedByName: string | null;
  closedAt: string | null;
  notes: string;
  movements: CashMovement[];
}

export interface PurchaseRecord {
  id: number;
  businessDate: string;
  category: string;
  itemName: string;
  quantity: number;
  unitLabel: string;
  totalCost: number;
  paymentMethod: string;
  supplier: string;
  recordedByName: string;
  notes: string;
  createdAt: string;
}

export interface ExpenseRecord {
  id: number;
  businessDate: string;
  category: 'energia_electrica' | 'agua_cruda' | 'limpieza' | 'operacion_otros';
  description: string;
  amount: number;
  recordedByName: string;
  notes: string;
  createdAt: string;
}

export interface EmployeeRecord {
  id: number;
  fullName: string;
  documentNumber: string;
  position: string;
  monthlySalary?: number;
  linkedUserId?: number | null;
  linkedUsername?: string | null;
  active: boolean;
  isDemo?: boolean;
}

export interface SalaryAdvance {
  id: number;
  businessDate: string;
  employeeId: number;
  employeeName: string;
  amount: number;
  status: 'pendiente_confirmacion' | 'confirmado' | 'descontado';
  recordedByName: string;
  confirmedByName: string | null;
  confirmedAt: string | null;
  notes: string;
  createdAt: string;
}

export interface SalaryPayment {
  id: number;
  periodMonth: string;
  employeeId: number;
  employeeName: string;
  baseSalary: number;
  advancesDeducted: number;
  netPaid: number;
  paidAt: string;
  paidByName: string;
  notes: string;
}

export interface DailyClosingSummary {
  businessDate: string;
  status: 'abierto' | 'cerrado';
  closedByName: string | null;
  closedAt: string | null;
  entriesSummary: Record<string, number>;
  closingBalances: Record<string, { opening: number; entries: number; directSold: number; driversSold: number; closing: number }>;
  directSalesTotal: number;
  driversPublicTotal: number;
  driversCompanyTotal: number;
  driversMarginTotal: number;
  driversMotoTotal: number;
  driversCashDelivered: number;
  physicalCountsConfirmed: boolean;
  hasInventoryDiscrepancy: boolean;
  cashCounted: number | null;
  cashNextBase: number;
  cashSurplus: number | null;
  bandasUsed: number | null;
  tapasFinal: number | null;
  expensesTotal: number;
  advancesTotal: number;
  notes: string;
  corrections: Array<{
    id: number;
    reason: string;
    correctedByName: string;
    createdAt: string;
  }>;
}

export interface ActivityLog {
  id: number;
  userId: number | null;
  userName: string;
  userRole: string;
  actionType: string;
  entityType: string;
  entityId: string | null;
  summary: string;
  amountCop: number | null;
  businessDate: string;
  createdAt: string;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  jefe: 'Jefe / Propietario',
  admin_semana: 'Administrador Entre Semana',
  admin_domingo: 'Administrador del Domingo',
  operario: 'Operario / Empleado Interno de Planta',
  domiciliario: 'Domiciliario',
};

export const ROLE_DEFAULT_PERMISSIONS: Record<UserRole, PermissionKey[]> = {
  jefe: [
    'view_private_finance',
    'manage_prices',
    'manage_users',
    'manage_purchases',
    'manage_payroll',
    'confirm_advances',
    'authorize_closing_correction',
    'register_sales',
    'register_inventory',
    'participate_physical_count',
    'register_deliveries',
    'register_cash',
    'register_expenses',
    'register_advances',
    'register_materials',
    'request_supplies',
  ],
  admin_semana: [
    'register_sales',
    'register_inventory',
    'participate_physical_count',
    'register_deliveries',
    'register_cash',
    'register_expenses',
    'register_advances',
    'register_materials',
    'request_supplies',
  ],
  admin_domingo: [
    'register_sales',
    'register_inventory',
    'participate_physical_count',
    'register_deliveries',
    'register_cash',
    'register_expenses',
    'register_advances',
    'register_materials',
    'request_supplies',
  ],
  operario: [
    'participate_physical_count',
    'register_materials',
    'request_supplies',
  ],
  domiciliario: [],
};

export function formatCOP(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return 'Pendiente';
  }
  const rounded = Math.round(value);
  const absFormatted = Math.abs(rounded).toLocaleString('es-CO', {
    maximumFractionDigits: 0,
  });
  return rounded < 0 ? `-$${absFormatted}` : `$${absFormatted}`;
}
