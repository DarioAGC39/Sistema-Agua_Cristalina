import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Lock, ShieldCheck, Unlock } from 'lucide-react';
import { api } from '../lib/api';
import type { AuthUser, DailyClosingSummary } from '../types';
import { formatCOP } from '../types';

interface DailyClosingViewProps {
  user: AuthUser;
  businessDate: string;
}

const PRODUCT_NAMES: Record<string, string> = {
  hielo_3kg: 'Bolsa de Hielo 3 kg',
  paca_24: 'Paca de Agua (24 uds)',
  bolsa_6l: 'Bolsa de Agua 6 Litros',
};

export const DailyClosingView: React.FC<DailyClosingViewProps> = ({ user, businessDate }) => {
  const [summary, setSummary] = useState<DailyClosingSummary | null>(null);
  const [history, setHistory] = useState<
    Array<{ businessDate: string; status: string; closedByName: string; closedAt: string; notes: string }>
  >([]);
  const [notes, setNotes] = useState('');
  const [confirmModal, setConfirmModal] = useState(false);
  const [correctionReason, setCorrectionReason] = useState('');
  const [reopenDay, setReopenDay] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getClosingSummary(businessDate);
      setSummary(res.summary);
      setHistory(res.history);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar cierre diario.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [businessDate]);

  const handleConfirmClosing = async () => {
    setError(null);
    setSuccessMsg(null);
    try {
      await api.confirmClosing({ businessDate, notes });
      setConfirmModal(false);
      setSuccessMsg(`Cierre diario de la jornada ${businessDate} confirmado y bloqueado correctamente.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo confirmar el cierre.');
      setConfirmModal(false);
    }
  };

  const handleCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    try {
      await api.correctClosing(businessDate, { reason: correctionReason, reopenDay });
      setCorrectionReason('');
      setSuccessMsg('Corrección autorizada registrada en auditoría.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al aplicar corrección.');
    }
  };

  if (loading && !summary) {
    return <div className="h-64 bg-white border border-sky-200 rounded-xl animate-pulse" />;
  }

  if (!summary) return null;

  const isClosed = summary.status === 'cerrado';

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

      {/* Status Header */}
      <div className="bg-gradient-to-r from-[#0088C7] via-[#0095D9] to-[#34B4E8] text-white rounded-xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 shadow-sm">
        <div>
          <h2 className="text-lg font-semibold text-white">Cierre Diario General · {businessDate}</h2>
          <p className="text-xs text-sky-100 mt-0.5">
            {isClosed
              ? `Cerrado por ${summary.closedByName} el ${summary.closedAt}. Los saldos finales quedan guardados como inventario inicial de la siguiente jornada.`
              : 'Revise todos los módulos de la jornada antes de confirmar el cierre definitivo.'}
          </p>
        </div>

        <div className="shrink-0">
          {isClosed ? (
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white/15 border border-white/25 text-xs font-semibold text-white">
              <Lock className="w-4 h-4" />
              Jornada Cerrada e Inmutable
            </div>
          ) : user.role === 'jefe' ? (
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white/15 border border-white/25 text-xs font-semibold text-white">
              Jornada Abierta (Cierra el Administrador)
            </div>
          ) : (
            <button
              onClick={() => setConfirmModal(true)}
              className="px-4 py-2.5 bg-white hover:bg-sky-50 text-sky-900 text-sm font-semibold rounded-lg flex items-center gap-2"
            >
              <ShieldCheck className="w-4 h-4" />
              Confirmar cierre diario
            </button>
          )}
        </div>
      </div>

      {/* Confirmation Dialog */}
      {confirmModal && (
        <div className="bg-sky-50 border border-sky-200 rounded-xl p-5 space-y-4">
          <h3 className="text-base font-semibold text-slate-900">Confirmar Cierre Definitivo de Jornada ({businessDate})</h3>
          <p className="text-xs text-slate-700 leading-relaxed">
            Al confirmar, el cierre quedará bloqueado y no podrá modificarse silenciosamente. Los saldos finales de inventario comercial pasarán automáticamente como inventario inicial de la siguiente jornada.
          </p>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Observaciones generales del cierre (opcional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Novedades de la jornada"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmModal(false)}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirmClosing}
              className="px-4 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg"
            >
              Sí, confirmar cierre definitivo
            </button>
          </div>
        </div>
      )}

      {/* Checklist Summary Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-sky-200 rounded-xl p-5">
          <h3 className="text-base font-semibold text-slate-900 mb-3">1. Inventario Comercial y Conteos</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-sky-200 text-xs text-slate-500">
                  <th className="py-2 text-left font-medium">Producto</th>
                  <th className="py-2 text-right font-medium">Ant.</th>
                  <th className="py-2 text-right font-medium">Ent.</th>
                  <th className="py-2 text-right font-medium">Directa</th>
                  <th className="py-2 text-right font-medium">Domic.</th>
                  <th className="py-2 text-right font-medium">Final</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {Object.entries(summary.closingBalances).map(([code, b]) => (
                  <tr key={code}>
                    <td className="py-2.5 font-medium text-slate-900">{PRODUCT_NAMES[code] || code}</td>
                    <td className="py-2.5 text-right tabular-nums text-slate-500">{b.opening}</td>
                    <td className="py-2.5 text-right tabular-nums text-emerald-700">+{b.entries}</td>
                    <td className="py-2.5 text-right tabular-nums text-slate-700">-{b.directSold}</td>
                    <td className="py-2.5 text-right tabular-nums text-slate-700">-{b.driversSold}</td>
                    <td className="py-2.5 text-right tabular-nums font-bold text-slate-900">{b.closing}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
            <span className="text-slate-600">Estado de conteo físico con empleados:</span>
            {summary.physicalCountsConfirmed ? (
              <span className="font-semibold text-emerald-700">
                Confirmado {summary.hasInventoryDiscrepancy ? '(con diferencias documentadas)' : '(sin diferencias)'}
              </span>
            ) : (
              <span className="font-semibold text-amber-700 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" /> Pendiente por confirmar en Inventario
              </span>
            )}
          </div>
        </div>

        <div className="bg-white border border-sky-200 rounded-xl p-5 space-y-3">
          <h3 className="text-base font-semibold text-slate-900">2. Resumen de Ventas, Caja y Materiales</h3>
          <div className="divide-y divide-slate-100 text-sm tabular-nums">
            <div className="py-2 flex justify-between">
              <span className="text-slate-600">Ventas directas del administrador</span>
              <span className="font-semibold text-slate-900">{formatCOP(summary.directSalesTotal)}</span>
            </div>
            <div className="py-2 flex justify-between">
              <span className="text-slate-600">Domiciliarios (productos empresa / público)</span>
              <span className="font-semibold text-slate-900">
                {formatCOP(summary.driversCompanyTotal)} / {formatCOP(summary.driversPublicTotal)}
              </span>
            </div>
            <div className="py-2 flex justify-between">
              <span className="text-slate-600">Alquiler de motos y margen domiciliarios</span>
              <span className="font-medium text-slate-900">
                Moto {formatCOP(summary.driversMotoTotal)} · Margen {formatCOP(summary.driversMarginTotal)}
              </span>
            </div>
            <div className="py-2 flex justify-between">
              <span className="text-slate-600">Efectivo entregado por domiciliarios</span>
              <span className="font-semibold text-slate-900">{formatCOP(summary.driversCashDelivered)}</span>
            </div>
            <div className="py-2 flex justify-between">
              <span className="text-slate-600">Gastos y anticipos registrados hoy</span>
              <span className="font-medium text-slate-900">
                Gastos {formatCOP(summary.expensesTotal)} · Anticipos {formatCOP(summary.advancesTotal)}
              </span>
            </div>
            <div className="py-2 flex justify-between">
              <span className="text-slate-600">Caja contada / Base mañana / Sobrante</span>
              <span className="font-semibold text-sky-700">
                {summary.cashCounted !== null ? formatCOP(summary.cashCounted) : 'Sin arqueo'} · Base{' '}
                {formatCOP(summary.cashNextBase)} · Sobrante{' '}
                {summary.cashSurplus !== null ? formatCOP(summary.cashSurplus) : 'Pendiente'}
              </span>
            </div>
            <div className="py-2 flex justify-between">
              <span className="text-slate-600">Bandas utilizadas / Tapas finales</span>
              <span className="font-medium text-slate-900">
                {summary.bandasUsed !== null ? `${summary.bandasUsed} bandas · ${summary.tapasFinal} tapas` : 'Sin registrar'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Jefe Authorized Correction Workflow */}
      {isClosed && user.role === 'jefe' && (
        <form onSubmit={handleCorrection} className="bg-amber-50 border border-amber-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-900">
            <Unlock className="w-4 h-4" />
            Proceso de Corrección Autorizada (Exclusivo del Jefe)
          </div>
          <p className="text-xs text-amber-800">
            Un cierre confirmado no se modifica silenciosamente. Toda corrección requiere justificación documentada y queda registrada en la bitácora.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 items-end">
            <div className="flex-1 w-full">
              <label className="block text-xs font-medium text-amber-900 mb-1">Justificación de la corrección</label>
              <input
                type="text"
                required
                minLength={8}
                value={correctionReason}
                onChange={(e) => setCorrectionReason(e.target.value)}
                placeholder="Explique el motivo de la corrección autorizada"
                className="w-full px-3 py-2 text-sm border border-amber-300 rounded-lg bg-white"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-amber-900 whitespace-nowrap pb-2">
              <input
                type="checkbox"
                checked={reopenDay}
                onChange={(e) => setReopenDay(e.target.checked)}
                className="rounded border-amber-400"
              />
              Reabrir jornada para edición
            </label>
            <button
              type="submit"
              className="px-4 py-2 bg-amber-700 hover:bg-amber-800 text-white text-xs font-medium rounded-lg whitespace-nowrap"
            >
              Autorizar corrección
            </button>
          </div>
        </form>
      )}

      {summary.corrections.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-2">Historial de Correcciones de esta Jornada</h3>
          <div className="divide-y divide-slate-100 text-xs">
            {summary.corrections.map((c) => (
              <div key={c.id} className="py-2 flex justify-between gap-4">
                <span className="text-slate-700">{c.reason}</span>
                <span className="text-slate-500 tabular-nums whitespace-nowrap">
                  {c.correctedByName} · {c.createdAt}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* History of Daily Closings */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <h3 className="text-base font-semibold text-slate-900 mb-3">Historial de Cierres Diarios</h3>
        {history.length === 0 ? (
          <p className="text-sm text-slate-500 py-4">No hay cierres diarios registrados todavía.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-sky-50 border-b border-sky-200 text-xs text-sky-900">
                  <th className="py-2 text-left font-medium">Jornada</th>
                  <th className="py-2 text-left font-medium">Estado</th>
                  <th className="py-2 text-left font-medium">Cerrado por</th>
                  <th className="py-2 text-left font-medium">Fecha y hora cierre</th>
                  <th className="py-2 text-left font-medium">Observaciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.map((h) => (
                  <tr key={h.businessDate} className="hover:bg-slate-50">
                    <td className="py-2.5 font-mono tabular-nums font-medium text-slate-900">{h.businessDate}</td>
                    <td className="py-2.5 text-xs font-medium text-emerald-700">{h.status}</td>
                    <td className="py-2.5 text-slate-700">{h.closedByName}</td>
                    <td className="py-2.5 text-xs text-slate-500 tabular-nums">{h.closedAt}</td>
                    <td className="py-2.5 text-xs text-slate-600">{h.notes || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
