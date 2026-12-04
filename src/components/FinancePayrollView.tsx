import React, { useEffect, useState } from 'react';
import { Banknote, CheckCircle2, Receipt, ShoppingBag, Users } from 'lucide-react';
import { api } from '../lib/api';
import type { AuthUser, EmployeeRecord, ExpenseRecord, PurchaseRecord, SalaryAdvance, SalaryPayment } from '../types';
import { formatCOP } from '../types';

interface FinancePayrollViewProps {
  user: AuthUser;
  businessDate: string;
}

const EXPENSE_CAT_LABELS: Record<string, string> = {
  energia_electrica: 'Energía eléctrica',
  agua_cruda: 'Agua cruda municipio',
  limpieza: 'Jabón y elementos de limpieza',
  operacion_otros: 'Gastos de operación',
};

const PURCHASE_CATALOG = [
  'Paquetes de bolsas para hielo de 3 kg',
  'Rollos para máquina de bolsitas pequeñas',
  'Paquetes de bolsas para empacar pacas',
  'Bolsas para agua de 6 litros',
  'Tapas para botellones',
  'Bandas de seguridad',
  'Jabón en barra para lavar botellones',
  'Polímero (tratamiento agua)',
  'Sulfato de aluminio (tratamiento agua)',
  'Dióxido de cloro (tratamiento agua)',
];

export const FinancePayrollView: React.FC<FinancePayrollViewProps> = ({ user, businessDate }) => {
  const isJefe = user.role === 'jefe';
  const isOperario = user.role === 'operario';
  const monthPrefix = businessDate.slice(0, 7);

  const [tab, setTab] = useState<'gastos' | 'anticipos' | 'compras' | 'salarios'>('gastos');
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [advances, setAdvances] = useState<SalaryAdvance[]>([]);
  const [linkedEmployee, setLinkedEmployee] = useState<{ id: number; fullName: string; position: string } | null>(null);
  const [operarioUsers, setOperarioUsers] = useState<AuthUser[]>([]);
  const [payments, setPayments] = useState<SalaryPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Expense form
  const [expCat, setExpCat] = useState<'energia_electrica' | 'agua_cruda' | 'limpieza' | 'operacion_otros'>('operacion_otros');
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expNotes, setExpNotes] = useState('');
  const [expFromCash, setExpFromCash] = useState(true);

  // Advance form
  const [advEmpId, setAdvEmpId] = useState<number>(0);
  const [advAmount, setAdvAmount] = useState('');
  const [advNotes, setAdvNotes] = useState('');
  const [advFromCash, setAdvFromCash] = useState(true);

  // Purchase form (Jefe)
  const [purCategory, setPurCategory] = useState('Insumos de empaque');
  const [purItem, setPurItem] = useState(PURCHASE_CATALOG[0]);
  const [purQty, setPurQty] = useState('1');
  const [purUnit, setPurUnit] = useState('paquete');
  const [purCost, setPurCost] = useState('');
  const [purSupplier, setPurSupplier] = useState('');
  const [purNotes, setPurNotes] = useState('');

  // Employee & Salary payment form (Jefe)
  const [newEmpName, setNewEmpName] = useState('');
  const [newEmpDoc, setNewEmpDoc] = useState('');
  const [newEmpPos, setNewEmpPos] = useState('Operario de planta');
  const [newEmpSalary, setNewEmpSalary] = useState('');
  const [newEmpUserId, setNewEmpUserId] = useState<string>('');
  const [payPeriod, setPayPeriod] = useState(monthPrefix);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      if (isOperario) {
        const advRes = await api.getAdvances();
        setAdvances(advRes.advances);
        setLinkedEmployee(advRes.linkedEmployee ?? null);
        return;
      }

      const [expRes, empRes, advRes] = await Promise.all([
        api.getExpenses(isJefe ? { month: monthPrefix } : { date: businessDate }),
        api.getEmployees(),
        api.getAdvances(),
      ]);
      setExpenses(expRes.expenses);
      setEmployees(empRes.employees);
      setAdvances(advRes.advances);
      if (!advEmpId && empRes.employees.some((e) => e.active)) {
        setAdvEmpId(empRes.employees.find((e) => e.active)!.id);
      }

      if (isJefe) {
        const [purRes, payRes, usrRes] = await Promise.all([
          api.getPurchases(monthPrefix),
          api.getSalaryPayments(),
          api.getUsers(),
        ]);
        setPurchases(purRes.purchases);
        setPayments(payRes.payments);
        setOperarioUsers(usrRes.users.filter((u) => u.role === 'operario' && u.active));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar datos financieros.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    setPayPeriod(businessDate.slice(0, 7));
  }, [businessDate, isJefe, isOperario]);

  const handleExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    try {
      await api.createExpense({
        businessDate,
        category: isJefe ? expCat : 'operacion_otros',
        description: expDesc,
        amount: Number(expAmount),
        notes: expNotes,
        deductFromCash: expFromCash,
      });
      setExpDesc('');
      setExpAmount('');
      setExpNotes('');
      setSuccessMsg('Gasto registrado correctamente (sin alterar inventario comercial).');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al registrar gasto.');
    }
  };

  const handleAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    try {
      await api.createAdvance({
        businessDate,
        employeeId: advEmpId,
        amount: Number(advAmount),
        notes: advNotes,
        deductFromCash: advFromCash,
      });
      setAdvAmount('');
      setAdvNotes('');
      setSuccessMsg('Anticipo registrado. Queda pendiente de confirmación por el Jefe al cierre de mes.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al registrar anticipo.');
    }
  };

  const handleConfirmAdvance = async (id: number) => {
    setError(null);
    setSuccessMsg(null);
    try {
      await api.confirmAdvance(id);
      setSuccessMsg('Anticipo confirmado por el Jefe.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al confirmar anticipo.');
    }
  };

  const handlePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    try {
      await api.createPurchase({
        businessDate,
        category: purCategory,
        itemName: purItem,
        quantity: Number(purQty),
        unitLabel: purUnit,
        totalCost: Number(purCost),
        supplier: purSupplier,
        notes: purNotes,
      });
      setPurCost('');
      setPurSupplier('');
      setPurNotes('');
      setSuccessMsg('Compra de contado registrada correctamente.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al registrar compra.');
    }
  };

  const handleCreateEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    try {
      await api.createEmployee({
        fullName: newEmpName,
        documentNumber: newEmpDoc,
        position: newEmpPos,
        monthlySalary: Number(newEmpSalary),
        linkedUserId: newEmpUserId ? Number(newEmpUserId) : null,
      });
      setNewEmpName('');
      setNewEmpDoc('');
      setNewEmpSalary('');
      setNewEmpUserId('');
      setSuccessMsg('Empleado registrado en nómina privada.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al registrar empleado.');
    }
  };

  const handleLinkEmployeeUser = async (employeeId: number, userIdStr: string) => {
    setError(null);
    setSuccessMsg(null);
    try {
      await api.updateEmployee(employeeId, { linkedUserId: userIdStr ? Number(userIdStr) : null });
      setSuccessMsg('Cuenta de usuario vinculada al empleado.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo vincular la cuenta.');
    }
  };

  const handlePaySalary = async (employeeId: number) => {
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await api.createSalaryPayment({
        employeeId,
        periodMonth: payPeriod,
        notes: `Pago nómina ${payPeriod}`,
      });
      setSuccessMsg(
        `Pago de salario registrado: Base ${formatCOP(res.baseSalary)} - Anticipos confirmados ${formatCOP(res.advancesDeducted)} = Neto ${formatCOP(res.netPaid)}.`
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al registrar pago de salario.');
    }
  };

  if (loading && !isOperario && employees.length === 0) {
    return <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }

  if (isOperario) {
    return (
      <div className="space-y-6">
        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700" role="alert">
            {error}
          </div>
        )}
        <div className="bg-white border border-[#9CD8F4] rounded-xl p-5 sm:p-6 shadow-sm space-y-4">
          <div className="border-b border-[#DDF1FA] pb-3">
            <h2 className="text-lg font-semibold text-[#1D2362]">Mis Anticipos Personales</h2>
            <p className="text-xs text-[#1D2362]/70 mt-0.5">
              Consulta privada de sus anticipos registrados por el Administrador y confirmados por el Jefe.
            </p>
          </div>

          {!linkedEmployee ? (
            <div className="p-4 rounded-xl bg-[#E3F3FB] border border-[#9CD8F4] text-xs text-[#1D2362]">
              Su usuario aún no está vinculado a una ficha de empleado. Solicite al Jefe asociar su cuenta de acceso en el módulo de Salarios y Nómina.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="text-xs text-slate-600">
                Empleado vinculado: <strong className="text-[#1D2362]">{linkedEmployee.fullName}</strong> ({linkedEmployee.position})
              </div>
              {advances.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">No tiene anticipos registrados hasta la fecha.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-[#E3F3FB] border-b border-[#9CD8F4] text-xs text-[#1D2362]">
                        <th className="py-2 px-2 text-left font-semibold">Fecha</th>
                        <th className="py-2 text-right font-semibold">Valor</th>
                        <th className="py-2 text-left font-semibold pl-4">Registró</th>
                        <th className="py-2 text-left font-semibold">Estado</th>
                        <th className="py-2 pr-2 text-left font-semibold">Notas</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {advances.map((a) => (
                        <tr key={a.id}>
                          <td className="py-2.5 px-2 text-xs text-slate-500 tabular-nums">{a.businessDate}</td>
                          <td className="py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {formatCOP(a.amount)}
                          </td>
                          <td className="py-2.5 pl-4 text-xs text-slate-600">{a.recordedByName}</td>
                          <td className="py-2.5 text-xs font-medium">
                            {a.status === 'pendiente_confirmacion' ? (
                              <span className="text-amber-700">Pendiente confirmación Jefe</span>
                            ) : a.status === 'confirmado' ? (
                              <span className="text-sky-700">Confirmado ({a.confirmedByName})</span>
                            ) : (
                              <span className="text-emerald-700">Descontado en nómina</span>
                            )}
                          </td>
                          <td className="py-2.5 pr-2 text-xs text-slate-500">{a.notes || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700" role="alert">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {successMsg}
        </div>
      )}

      {/* Segmented Tabs */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#CBEBFB] border border-[#8CD6F4] rounded-lg">
        <button
          onClick={() => setTab('gastos')}
          className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
            tab === 'gastos' ? 'bg-[#0095D9] text-white shadow-sm' : 'text-[#1D2362] hover:bg-[#E3F3FB]'
          }`}
        >
          Gastos Operativos
        </button>
        <button
          onClick={() => setTab('anticipos')}
          className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
            tab === 'anticipos' ? 'bg-[#0095D9] text-white shadow-sm' : 'text-[#1D2362] hover:bg-[#E3F3FB]'
          }`}
        >
          Anticipos de Empleados
        </button>
        {isJefe && (
          <>
            <button
              onClick={() => setTab('compras')}
              className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                tab === 'compras' ? 'bg-[#0095D9] text-white shadow-sm' : 'text-[#1D2362] hover:bg-[#E3F3FB]'
              }`}
            >
              Compras de Contado (Jefe)
            </button>
            <button
              onClick={() => setTab('salarios')}
              className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                tab === 'salarios' ? 'bg-[#0095D9] text-white shadow-sm' : 'text-[#1D2362] hover:bg-[#E3F3FB]'
              }`}
            >
              Salarios y Nómina Privada (Jefe)
            </button>
          </>
        )}
      </div>

      {/* GASTOS */}
      {tab === 'gastos' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleExpense} className="lg:col-span-4 bg-white border border-[#9CD8F4] rounded-xl p-5 space-y-4 h-fit shadow-sm">
            <div className="pb-2 border-b border-[#DDF1FA]">
              <div className="flex items-center gap-2">
                <Receipt className="w-4 h-4 text-[#0095D9]" />
                <h3 className="text-base font-semibold text-[#1D2362]">
                  {isJefe ? 'Registrar Gasto' : 'Registrar Gasto de Operación'}
                </h3>
              </div>
              <p className="text-xs text-[#1D2362]/70 mt-1">
                {isJefe
                  ? 'El Jefe paga recibos de energía, agua cruda, jabón y limpieza desde las ganancias de la empresa, además de otros gastos.'
                  : 'El administrador solo registra gastos de operación. Energía, agua cruda, jabón y limpieza los registra únicamente el Jefe.'}
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Categoría</label>
              {isJefe ? (
                <select
                  value={expCat}
                  onChange={(e) => {
                    const nextCat = e.target.value as 'energia_electrica' | 'agua_cruda' | 'limpieza' | 'operacion_otros';
                    setExpCat(nextCat);
                    setExpFromCash(nextCat === 'operacion_otros');
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="energia_electrica">Energía eléctrica (recibo)</option>
                  <option value="agua_cruda">Agua cruda municipio</option>
                  <option value="limpieza">Jabón y elementos de limpieza</option>
                  <option value="operacion_otros">Otros gastos de operación</option>
                </select>
              ) : (
                <div className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 text-slate-800 font-medium">
                  Gastos de operación
                </div>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Descripción</label>
              <input
                type="text"
                required
                value={expDesc}
                onChange={(e) => setExpDesc(e.target.value)}
                placeholder={isJefe ? 'Ej. Recibo energía / agua cruda / jabón' : 'Ej. Papelería, transporte o gasto operativo'}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Valor (COP)</label>
              <input
                type="number"
                min={1}
                required
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Observaciones</label>
              <input
                type="text"
                value={expNotes}
                onChange={(e) => setExpNotes(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={expFromCash}
                onChange={(e) => setExpFromCash(e.target.checked)}
                className="rounded border-slate-300"
              />
              Descontar también de la caja diaria ({businessDate})
            </label>
            <button type="submit" className="w-full py-2.5 px-4 bg-[#0095D9] hover:bg-[#007BB8] text-white text-sm font-semibold rounded-lg shadow-sm">
              {isJefe ? 'Guardar gasto' : 'Guardar gasto de operación'}
            </button>
          </form>

          <div className="lg:col-span-8 bg-white border border-[#9CD8F4] rounded-xl p-5 shadow-sm">
            <h3 className="text-base font-semibold text-[#1D2362] mb-3">
              {isJefe ? `Gastos del Mes (${monthPrefix})` : `Gastos de Operación de la Jornada (${businessDate})`}
            </h3>
            {expenses.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">No hay gastos registrados en este período.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-[#E3F3FB] border-b border-[#9CD8F4] text-xs text-[#1D2362]">
                      <th className="py-2 px-2 text-left font-semibold">Fecha</th>
                      <th className="py-2 text-left font-semibold">Categoría</th>
                      <th className="py-2 text-left font-semibold">Descripción</th>
                      <th className="py-2 text-right font-semibold">Valor</th>
                      <th className="py-2 text-left font-semibold pl-4 pr-2">Responsable</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {expenses.map((ex) => (
                      <tr key={ex.id} className="hover:bg-slate-50">
                        <td className="py-2 text-xs text-slate-500 tabular-nums">{ex.businessDate}</td>
                        <td className="py-2 text-xs text-slate-700">{EXPENSE_CAT_LABELS[ex.category] || ex.category}</td>
                        <td className="py-2 font-medium text-slate-900">{ex.description}</td>
                        <td className="py-2 text-right font-mono tabular-nums text-red-700 font-semibold">
                          {formatCOP(ex.amount)}
                        </td>
                        <td className="py-2 pl-4 text-xs text-slate-600">{ex.recordedByName}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ANTICIPOS */}
      {tab === 'anticipos' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {isJefe ? (
            <div className="lg:col-span-4 bg-[#E3F3FB] border border-[#9CD8F4] rounded-xl p-5 space-y-2 h-fit">
              <h3 className="text-sm font-semibold text-[#1D2362]">Anticipos de Empleados (Aprobación Jefe)</h3>
              <p className="text-xs text-[#1D2362]/80 leading-relaxed">
                El Administrador registra los anticipos entregados desde planta o caja diaria. El Jefe revisa el historial y confirma cada anticipo para descontarlo en nómina.
              </p>
            </div>
          ) : (
          <form onSubmit={handleAdvance} className="lg:col-span-4 bg-white border border-[#9CD8F4] rounded-xl p-5 space-y-4 h-fit shadow-sm">
            <div className="flex items-center gap-2 pb-2 border-b border-[#DDF1FA]">
              <Banknote className="w-4 h-4 text-[#0095D9]" />
              <h3 className="text-base font-semibold text-[#1D2362]">Registrar Anticipo</h3>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Empleado</label>
              <select
                required
                value={advEmpId}
                onChange={(e) => setAdvEmpId(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value={0}>Seleccione empleado...</option>
                {employees
                  .filter((e) => e.active)
                  .map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.fullName} ({e.position})
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Valor anticipo (COP)</label>
              <input
                type="number"
                min={1}
                required
                value={advAmount}
                onChange={(e) => setAdvAmount(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Motivo / Nota</label>
              <input
                type="text"
                value={advNotes}
                onChange={(e) => setAdvNotes(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={advFromCash}
                onChange={(e) => setAdvFromCash(e.target.checked)}
                className="rounded border-slate-300"
              />
              Entregado desde caja diaria ({businessDate})
            </label>
            <button
              type="submit"
              disabled={!advEmpId}
              className="w-full py-2.5 px-4 bg-[#0095D9] hover:bg-[#007BB8] disabled:opacity-50 text-white text-sm font-semibold rounded-lg shadow-sm"
            >
              Registrar anticipo
            </button>
          </form>
          )}

          <div className="lg:col-span-8 bg-white border border-[#9CD8F4] rounded-xl p-5 shadow-sm">
            <h3 className="text-base font-semibold text-[#1D2362] mb-3">Historial de Anticipos</h3>
            {advances.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">No hay anticipos registrados.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-[#E3F3FB] border-b border-[#9CD8F4] text-xs text-[#1D2362]">
                      <th className="py-2 px-2 text-left font-semibold">Fecha</th>
                      <th className="py-2 text-left font-semibold">Empleado</th>
                      <th className="py-2 text-right font-semibold">Valor</th>
                      <th className="py-2 text-left font-semibold pl-4">Estado</th>
                      <th className="py-2 pr-2 text-right font-semibold">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {advances.map((a) => (
                      <tr key={a.id} className="hover:bg-slate-50">
                        <td className="py-2.5 text-xs text-slate-500 tabular-nums">{a.businessDate}</td>
                        <td className="py-2.5 font-medium text-slate-900">
                          {a.employeeName}
                          <div className="text-xs text-slate-400 font-normal">Registró: {a.recordedByName}</div>
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatCOP(a.amount)}
                        </td>
                        <td className="py-2.5 pl-4 text-xs font-medium">
                          {a.status === 'pendiente_confirmacion' ? (
                            <span className="text-amber-700">Pendiente confirmación Jefe</span>
                          ) : a.status === 'confirmado' ? (
                            <span className="text-sky-700">Confirmado ({a.confirmedByName})</span>
                          ) : (
                            <span className="text-emerald-700">Descontado en nómina</span>
                          )}
                        </td>
                        <td className="py-2.5 text-right">
                          {isJefe && a.status === 'pendiente_confirmacion' && (
                            <button
                              onClick={() => handleConfirmAdvance(a.id)}
                              className="px-3 py-1 text-xs font-semibold text-white bg-[#0088C7] hover:bg-[#026AA1] rounded-md"
                            >
                              Confirmar
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* COMPRAS (JEFE ONLY) */}
      {tab === 'compras' && isJefe && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handlePurchase} className="lg:col-span-4 bg-white border border-[#9CD8F4] rounded-xl p-5 space-y-4 h-fit shadow-sm">
            <div className="flex items-center gap-2 pb-2 border-b border-[#DDF1FA]">
              <ShoppingBag className="w-4 h-4 text-[#0095D9]" />
              <h3 className="text-base font-semibold text-[#1D2362]">Compra de Contado (Jefe)</h3>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Material o químico</label>
              <select
                value={purItem}
                onChange={(e) => setPurItem(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {PURCHASE_CATALOG.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Cantidad</label>
                <input
                  type="number"
                  step="0.1"
                  min={0.1}
                  required
                  value={purQty}
                  onChange={(e) => setPurQty(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Unidad</label>
                <input
                  type="text"
                  required
                  value={purUnit}
                  onChange={(e) => setPurUnit(e.target.value)}
                  placeholder="paquete / rollo / bulto"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Categoría</label>
              <input
                type="text"
                required
                value={purCategory}
                onChange={(e) => setPurCategory(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Valor pagado de contado (COP)</label>
              <input
                type="number"
                min={0}
                required
                value={purCost}
                onChange={(e) => setPurCost(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Proveedor (opcional)</label>
              <input
                type="text"
                value={purSupplier}
                onChange={(e) => setPurSupplier(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <button type="submit" className="w-full py-2.5 px-4 bg-[#0095D9] hover:bg-[#007BB8] text-white text-sm font-semibold rounded-lg shadow-sm">
              Registrar compra
            </button>
          </form>

          <div className="lg:col-span-8 bg-white border border-[#9CD8F4] rounded-xl p-5 shadow-sm">
            <h3 className="text-base font-semibold text-[#1D2362] mb-3">Compras del Mes ({monthPrefix})</h3>
            {purchases.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">No hay compras registradas este mes.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-[#E3F3FB] border-b border-[#9CD8F4] text-xs text-[#1D2362]">
                      <th className="py-2 px-2 text-left font-semibold">Fecha</th>
                      <th className="py-2 text-left font-semibold">Material / Insumo</th>
                      <th className="py-2 text-right font-semibold">Cantidad</th>
                      <th className="py-2 text-right font-semibold">Total Contado</th>
                      <th className="py-2 text-left font-semibold pl-4 pr-2">Proveedor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {purchases.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="py-2 text-xs text-slate-500 tabular-nums">{p.businessDate}</td>
                        <td className="py-2 font-medium text-slate-900">{p.itemName}</td>
                        <td className="py-2 text-right tabular-nums text-slate-700">
                          {p.quantity} {p.unitLabel}
                        </td>
                        <td className="py-2 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatCOP(p.totalCost)}
                        </td>
                        <td className="py-2 pl-4 text-xs text-slate-600">{p.supplier || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SALARIOS (JEFE ONLY) */}
      {tab === 'salarios' && isJefe && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form onSubmit={handleCreateEmployee} className="lg:col-span-4 bg-white border border-[#9CD8F4] rounded-xl p-5 space-y-4 h-fit shadow-sm">
              <div className="flex items-center gap-2 pb-2 border-b border-[#DDF1FA]">
                <Users className="w-4 h-4 text-[#0095D9]" />
                <h3 className="text-base font-semibold text-[#1D2362]">Nuevo Empleado de Planta</h3>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nombre completo</label>
                <input
                  type="text"
                  required
                  value={newEmpName}
                  onChange={(e) => setNewEmpName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Documento</label>
                  <input
                    type="text"
                    value={newEmpDoc}
                    onChange={(e) => setNewEmpDoc(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Cargo</label>
                  <input
                    type="text"
                    value={newEmpPos}
                    onChange={(e) => setNewEmpPos(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Salario mensual (COP)</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={newEmpSalary}
                  onChange={(e) => setNewEmpSalary(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Cuenta operario vinculada (opcional)</label>
                <select
                  value={newEmpUserId}
                  onChange={(e) => setNewEmpUserId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Sin vincular</option>
                  {operarioUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName} (@{u.username})
                    </option>
                  ))}
                </select>
              </div>
              <button type="submit" className="w-full py-2.5 px-4 bg-[#0095D9] hover:bg-[#007BB8] text-white text-sm font-semibold rounded-lg shadow-sm">
                Guardar empleado
              </button>
            </form>

            <div className="lg:col-span-8 bg-white border border-[#9CD8F4] rounded-xl p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h3 className="text-base font-semibold text-[#1D2362]">Nómina Confidencial y Liquidación Mensual</h3>
                  <p className="text-xs text-[#1D2362]/70">El Jefe no recibe salario; sus ingresos provienen de las utilidades.</p>
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-600">
                  Período:
                  <input
                    type="month"
                    value={payPeriod}
                    onChange={(e) => setPayPeriod(e.target.value)}
                    className="px-2 py-1 border border-slate-300 rounded-md tabular-nums"
                  />
                </label>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-[#E3F3FB] border-b border-[#9CD8F4] text-xs text-[#1D2362]">
                      <th className="py-2 px-2 text-left font-semibold">Empleado</th>
                      <th className="py-2 text-right font-semibold">Salario Base</th>
                      <th className="py-2 text-right font-semibold">Ant. Confirmados</th>
                      <th className="py-2 text-right font-semibold">Saldo Neto a Pagar</th>
                      <th className="py-2 pr-2 text-right font-semibold">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {employees.map((e) => {
                      const confirmedAdv = advances
                        .filter((a) => a.employeeId === e.id && a.status === 'confirmado')
                        .reduce((s, a) => s + a.amount, 0);
                      const base = e.monthlySalary ?? 0;
                      const net = Math.max(0, base - confirmedAdv);
                      return (
                        <tr key={e.id} className="hover:bg-slate-50">
                          <td className="py-2.5 font-medium text-slate-900">
                            {e.fullName}
                            <div className="text-xs text-slate-500 font-normal">{e.position}</div>
                            {operarioUsers.length > 0 && (
                              <select
                                value={e.linkedUserId ?? ''}
                                onChange={(ev) => handleLinkEmployeeUser(e.id, ev.target.value)}
                                className="mt-1 px-2 py-0.5 text-[11px] border border-slate-200 rounded bg-slate-50 text-slate-700"
                              >
                                <option value="">Sin cuenta operario vinculada</option>
                                {operarioUsers.map((u) => (
                                  <option key={u.id} value={u.id}>
                                    Cuenta: @{u.username}
                                  </option>
                                ))}
                              </select>
                            )}
                          </td>
                          <td className="py-2.5 text-right tabular-nums text-slate-900">{formatCOP(base)}</td>
                          <td className="py-2.5 text-right tabular-nums text-amber-700">-{formatCOP(confirmedAdv)}</td>
                          <td className="py-2.5 text-right tabular-nums font-bold text-emerald-700">{formatCOP(net)}</td>
                          <td className="py-2.5 text-right">
                            <button
                              onClick={() => handlePaySalary(e.id)}
                              className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0088C7] hover:bg-[#026AA1] rounded-md whitespace-nowrap"
                            >
                              Registrar pago
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="bg-white border border-[#9CD8F4] rounded-xl p-5 shadow-sm">
            <h3 className="text-base font-semibold text-[#1D2362] mb-3">Historial de Pagos de Salario</h3>
            {payments.length === 0 ? (
              <p className="text-sm text-slate-500 py-4">Aún no se han registrado pagos de salario.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-[#E3F3FB] border-b border-[#9CD8F4] text-xs text-[#1D2362]">
                      <th className="py-2 px-2 text-left font-semibold">Período</th>
                      <th className="py-2 text-left font-semibold">Empleado</th>
                      <th className="py-2 text-right font-semibold">Base</th>
                      <th className="py-2 text-right font-semibold">Anticipos desc.</th>
                      <th className="py-2 text-right font-semibold">Neto pagado</th>
                      <th className="py-2 text-left font-semibold pl-4 pr-2">Pagado por / Fecha</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {payments.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2 font-mono text-xs tabular-nums">{p.periodMonth}</td>
                        <td className="py-2 font-medium text-slate-900">{p.employeeName}</td>
                        <td className="py-2 text-right tabular-nums">{formatCOP(p.baseSalary)}</td>
                        <td className="py-2 text-right tabular-nums text-amber-700">-{formatCOP(p.advancesDeducted)}</td>
                        <td className="py-2 text-right tabular-nums font-bold text-emerald-700">{formatCOP(p.netPaid)}</td>
                        <td className="py-2 pl-4 text-xs text-slate-500 tabular-nums">
                          {p.paidByName} · {p.paidAt}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
