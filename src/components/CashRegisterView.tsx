import React, { useEffect, useState } from 'react';
import { CheckCircle2, PlusCircle, Wallet } from 'lucide-react';
import { api } from '../lib/api';
import type { AuthUser, CashSessionSummary } from '../types';
import { formatCOP } from '../types';

interface CashRegisterViewProps {
  user: AuthUser;
  businessDate: string;
}

export const CashRegisterView: React.FC<CashRegisterViewProps> = ({ user, businessDate }) => {
  const isJefe = user.role === 'jefe';
  const [cash, setCash] = useState<(CashSessionSummary & { dayClosed: boolean }) | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [movementType, setMovementType] = useState<'ingreso' | 'gasto' | 'retiro' | 'anticipo'>('gasto');
  const [concept, setConcept] = useState('');
  const [amount, setAmount] = useState('');
  const [movNotes, setMovNotes] = useState('');

  const [countedCash, setCountedCash] = useState('');
  const [closeNotes, setCloseNotes] = useState('');

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getCash(businessDate);
      setCash(res);
      setCountedCash(res.countedCash !== null ? String(res.countedCash) : String(res.expectedCash));
      setCloseNotes(res.notes || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar caja diaria.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [businessDate]);

  const handleAddMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    try {
      await api.createCashMovement({
        businessDate,
        movementType,
        concept,
        amount: Number(amount),
        notes: movNotes,
      });
      setConcept('');
      setAmount('');
      setMovNotes('');
      setSuccessMsg('Movimiento de caja registrado.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al registrar movimiento.');
    }
  };

  const handleCloseCash = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await api.closeCash({
        businessDate,
        countedCash: Number(countedCash),
        notes: closeNotes,
      });
      setSuccessMsg(
        `Arqueo guardado. Sobrante para entregar a la empresa: ${formatCOP(res.surplusToCompany)} (Base siguiente día: $50.000).`
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar arqueo.');
    }
  };

  if (loading && !cash) {
    return <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }
  if (!cash) return null;

  const countedNum = Number(countedCash || 0);
  const previewDiff = countedNum - cash.expectedCash;
  const previewSurplus = countedNum - cash.nextDayBase;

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

      {/* Cash KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-[#9CD8F4] rounded-xl p-4 shadow-sm">
          <div className="text-xs text-[#007BB8] font-semibold">Base Inicial</div>
          <div className="mt-1 text-xl font-bold text-[#1D2362] tabular-nums">{formatCOP(cash.openingBase)}</div>
        </div>
        <div className="bg-[#CBEBFB] border border-[#8CD6F4] rounded-xl p-4 shadow-sm">
          <div className="text-xs text-[#1D2362] font-semibold">Ingresos Ventas + Dom.</div>
          <div className="mt-1 text-xl font-bold text-[#1D2362] tabular-nums">
            {formatCOP(cash.directSalesCash + cash.driverCashDelivered + cash.manualIncome)}
          </div>
          <div className="text-xs text-[#1D2362]/75 tabular-nums">
            Dir: {formatCOP(cash.directSalesCash)} · Dom: {formatCOP(cash.driverCashDelivered)}
          </div>
        </div>
        <div className="bg-white border border-[#9CD8F4] rounded-xl p-4 shadow-sm">
          <div className="text-xs text-[#1D2362]/70 font-medium">Egresos Caja (Gastos/Ret/Ant)</div>
          <div className="mt-1 text-xl font-bold text-red-700 tabular-nums">
            -{formatCOP(cash.expensesTotal + cash.withdrawalsTotal + cash.advancesTotal)}
          </div>
        </div>
        <div className="bg-gradient-to-br from-[#0088C7] to-[#2BB0E8] text-white rounded-xl p-4 shadow-sm">
          <div className="text-xs text-[#E3F3FB] font-medium">Efectivo Esperado</div>
          <div className="mt-1 text-xl font-bold text-white tabular-nums">{formatCOP(cash.expectedCash)}</div>
        </div>
        <div className="bg-[#E3F3FB] border border-[#9CD8F4] rounded-xl p-4 shadow-sm">
          <div className="text-xs text-[#1D2362] font-semibold">Base Día Siguiente</div>
          <div className="mt-1 text-xl font-bold text-[#1D2362] tabular-nums">{formatCOP(cash.nextDayBase)}</div>
          <div className="text-xs text-[#007BB8]">Separada obligatoriamente</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* New cash movement or read-only note for Jefe */}
        {isJefe ? (
          <div className="lg:col-span-4 bg-[#E3F3FB] border border-[#9CD8F4] rounded-xl p-5 space-y-2 h-fit">
            <h3 className="text-sm font-semibold text-[#1D2362]">Caja Diaria (Solo Consulta)</h3>
            <p className="text-xs text-[#1D2362]/80 leading-relaxed">
              El Jefe visualiza los ingresos, retiros, anticipos y arqueos diarios; el manejo físico de la caja y su cierre corresponden al Administrador de turno.
            </p>
          </div>
        ) : (
        <form onSubmit={handleAddMovement} className="lg:col-span-4 bg-white border border-[#9CD8F4] rounded-xl p-5 space-y-4 h-fit shadow-sm">
          <div className="flex items-center gap-2 pb-2 border-b border-[#DDF1FA]">
            <PlusCircle className="w-4 h-4 text-[#0095D9]" />
            <h3 className="text-base font-semibold text-[#1D2362]">Movimiento de Caja</h3>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Tipo de movimiento</label>
            <select
              disabled={cash.dayClosed}
              value={movementType}
              onChange={(e) => setMovementType(e.target.value as 'ingreso' | 'gasto' | 'retiro' | 'anticipo')}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="gasto">Gasto menor de caja</option>
              <option value="retiro">Retiro de efectivo</option>
              <option value="anticipo">Entrega de anticipo desde caja</option>
              <option value="ingreso">Ingreso manual a caja</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Concepto</label>
            <input
              type="text"
              required
              disabled={cash.dayClosed}
              value={concept}
              onChange={(e) => setConcept(e.target.value)}
              placeholder="Ej. Compra bolsa basura / retiro parcial"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Valor (COP)</label>
            <input
              type="number"
              min={1}
              required
              disabled={cash.dayClosed}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Observaciones</label>
            <input
              type="text"
              disabled={cash.dayClosed}
              value={movNotes}
              onChange={(e) => setMovNotes(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <button
            type="submit"
            disabled={cash.dayClosed}
            className="w-full py-2.5 px-4 bg-[#0095D9] hover:bg-[#007BB8] disabled:opacity-50 text-white text-sm font-semibold rounded-lg shadow-sm"
          >
            Registrar movimiento
          </button>
        </form>
        )}

        {/* Close Cash Register & Movements Table */}
        <div className="lg:col-span-8 space-y-6">
          {isJefe ? (
            <div className="bg-white border border-[#9CD8F4] rounded-xl p-5 space-y-4 shadow-sm">
              <div className="flex items-center justify-between pb-2 border-b border-[#DDF1FA]">
                <div className="flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-[#0095D9]" />
                  <h3 className="text-base font-semibold text-[#1D2362]">Arqueo y Cierre de Caja ({businessDate})</h3>
                </div>
                <span className="text-xs text-[#1D2362]/70">
                  {cash.status === 'cerrada' ? `Cerrada por ${cash.closedByName}` : 'Caja abierta'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs tabular-nums">
                <div className="p-3 bg-slate-50 border border-sky-200 rounded-lg">
                  <div className="text-slate-500">Efectivo contado</div>
                  <div className="mt-0.5 text-sm font-bold text-slate-900">
                    {cash.countedCash !== null ? formatCOP(cash.countedCash) : 'Pendiente arqueo'}
                  </div>
                </div>
                <div className="p-3 bg-slate-50 border border-sky-200 rounded-lg">
                  <div className="text-slate-500">Diferencia vs. esperado</div>
                  <div
                    className={`mt-0.5 text-sm font-bold ${
                      (cash.difference ?? 0) === 0 ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {cash.difference !== null ? formatCOP(cash.difference) : '—'}
                  </div>
                </div>
                <div className="p-3 bg-[#E3F3FB] border border-[#9CD8F4] rounded-lg">
                  <div className="text-[#1D2362]">Sobrante para la empresa</div>
                  <div className="mt-0.5 text-sm font-bold text-[#1D2362]">
                    {cash.surplusToCompany !== null ? formatCOP(cash.surplusToCompany) : 'Pendiente'}
                  </div>
                </div>
              </div>

              {cash.notes && (
                <div className="text-xs text-slate-600">
                  Observaciones del arqueo: <strong className="text-slate-800">{cash.notes}</strong>
                </div>
              )}
            </div>
          ) : (
          <form onSubmit={handleCloseCash} className="bg-white border border-[#9CD8F4] rounded-xl p-5 space-y-4 shadow-sm">
            <div className="flex items-center justify-between pb-2 border-b border-[#DDF1FA]">
              <div className="flex items-center gap-2">
                <Wallet className="w-4 h-4 text-[#0095D9]" />
                <h3 className="text-base font-semibold text-[#1D2362]">Arqueo y Cierre de Caja ({businessDate})</h3>
              </div>
              <span className="text-xs text-[#1D2362]/70">
                {cash.status === 'cerrada' ? `Cerrada por ${cash.closedByName}` : 'Caja abierta'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Efectivo contado al cierre (COP)</label>
                <input
                  type="number"
                  min={0}
                  required
                  disabled={cash.dayClosed}
                  value={countedCash}
                  onChange={(e) => setCountedCash(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums font-semibold"
                />
              </div>
              <div className="p-3 bg-slate-50 border border-sky-200 rounded-lg text-xs tabular-nums">
                <div className="text-slate-500">Diferencia vs. esperado</div>
                <div className={`mt-0.5 text-sm font-bold ${previewDiff === 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {formatCOP(previewDiff)}
                </div>
              </div>
              <div className="p-3 bg-[#E3F3FB] border border-[#9CD8F4] rounded-lg text-xs tabular-nums">
                <div className="text-[#1D2362]">Sobrante para la empresa (Contado - $50.000)</div>
                <div className="mt-0.5 text-sm font-bold text-[#1D2362]">{formatCOP(previewSurplus)}</div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 items-end">
              <div className="flex-1 w-full">
                <label className="block text-xs font-medium text-slate-700 mb-1">Notas del arqueo</label>
                <input
                  type="text"
                  disabled={cash.dayClosed}
                  value={closeNotes}
                  onChange={(e) => setCloseNotes(e.target.value)}
                  placeholder="Observaciones de billetes o diferencias"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={cash.dayClosed}
                className="px-5 py-2.5 bg-[#0088C7] hover:bg-[#026AA1] disabled:opacity-50 text-white text-sm font-semibold rounded-lg whitespace-nowrap shadow-sm"
              >
                {cash.status === 'cerrada' ? 'Actualizar arqueo' : 'Confirmar arqueo de caja'}
              </button>
            </div>
          </form>
          )}

          <div className="bg-white border border-[#9CD8F4] rounded-xl p-5 shadow-sm">
            <h3 className="text-base font-semibold text-[#1D2362] mb-3">Movimientos de Caja ({businessDate})</h3>
            {cash.movements.length === 0 ? (
              <p className="text-sm text-slate-500 py-4 text-center">No hay movimientos manuales registrados en caja hoy.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-[#E3F3FB] border-b border-[#9CD8F4] text-xs text-[#1D2362]">
                      <th className="py-2 px-2 text-left font-semibold">Hora</th>
                      <th className="py-2 text-left font-semibold">Tipo</th>
                      <th className="py-2 text-left font-semibold">Concepto</th>
                      <th className="py-2 text-right font-semibold">Valor</th>
                      <th className="py-2 text-left font-semibold pl-4 pr-2">Responsable</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {cash.movements.map((m) => (
                      <tr key={m.id} className="hover:bg-slate-50">
                        <td className="py-2 text-xs text-slate-500 tabular-nums">{m.createdAt.slice(11, 16)}</td>
                        <td className="py-2 capitalize text-slate-700">{m.movementType}</td>
                        <td className="py-2 font-medium text-slate-900">{m.concept}</td>
                        <td
                          className={`py-2 text-right font-mono tabular-nums font-semibold ${
                            m.movementType === 'ingreso' ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {m.movementType === 'ingreso' ? `+${formatCOP(m.amount)}` : `-${formatCOP(m.amount)}`}
                        </td>
                        <td className="py-2 pl-4 text-xs text-slate-600">{m.recordedByName}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
