import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardCheck, PlusCircle, ShieldAlert } from 'lucide-react';
import { api } from '../lib/api';
import type { AuthUser, ProductCode } from '../types';

interface InventoryViewProps {
  user: AuthUser;
  businessDate: string;
}

export const InventoryView: React.FC<InventoryViewProps> = ({ user, businessDate }) => {
  const isJefe = user.role === 'jefe';
  const isOperario = user.role === 'operario';
  const canAdminInventory = !isJefe && user.permissions.includes('register_inventory');
  const [data, setData] = useState<Awaited<ReturnType<typeof api.getInventoryOverview>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Entry form
  const [entryProduct, setEntryProduct] = useState<ProductCode>('hielo_3kg');
  const [entryQty, setEntryQty] = useState('');
  const [deliveredByNote, setDeliveredByNote] = useState('');
  const [entryNotes, setEntryNotes] = useState('');
  const [savingEntry, setSavingEntry] = useState(false);

  // Physical count state per product
  const [countInputs, setCountInputs] = useState<
    Record<string, { physicalStock: string; employeesParticipating: string; observations: string }>
  >({});
  const [savingCountCode, setSavingCountCode] = useState<string | null>(null);

  // Boss authorized adjustment modal/inline state
  const [adjustCode, setAdjustCode] = useState<ProductCode | null>(null);
  const [adjustStock, setAdjustStock] = useState('');
  const [adjustReason, setAdjustReason] = useState('');

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getInventoryOverview(businessDate);
      setData(res);
      const nextInputs: Record<string, { physicalStock: string; employeesParticipating: string; observations: string }> = {};
      for (const p of res.products) {
        const existing = res.physicalCounts.find((c) => c.productCode === p.code);
        nextInputs[p.code] = {
          physicalStock: existing ? String(existing.physicalStock) : String(p.currentStock),
          employeesParticipating: existing?.employeesParticipating || (isOperario ? user.fullName : ''),
          observations: existing?.observations || '',
        };
      }
      setCountInputs(nextInputs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar inventario.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [businessDate]);

  const handleEntrySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setSavingEntry(true);
    try {
      await api.createInventoryEntry({
        businessDate,
        productCode: entryProduct,
        quantity: Number(entryQty),
        deliveredByNote,
        notes: entryNotes,
      });
      setEntryQty('');
      setDeliveredByNote('');
      setEntryNotes('');
      setSuccessMsg('Entrada de productos registrada y sumada al inventario comercial.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar la entrada.');
    } finally {
      setSavingEntry(false);
    }
  };

  const handleSaveCount = async (code: ProductCode, status: 'en_revision' | 'confirmado') => {
    const input = countInputs[code];
    if (!input) return;
    setError(null);
    setSuccessMsg(null);
    setSavingCountCode(code);
    try {
      const res = await api.savePhysicalCount({
        businessDate,
        productCode: code,
        physicalStock: Number(input.physicalStock),
        status,
        employeesParticipating: input.employeesParticipating,
        observations: input.observations,
      });
      setSuccessMsg(
        status === 'confirmado'
          ? `Conteo físico confirmado (diferencia: ${res.difference}).`
          : `Conteo guardado en revisión (diferencia: ${res.difference}).`
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar conteo físico.');
    } finally {
      setSavingCountCode(null);
    }
  };

  const handleAuthorizedAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustCode) return;
    setError(null);
    setSuccessMsg(null);
    try {
      await api.authorizedInventoryAdjustment({
        businessDate,
        productCode: adjustCode,
        newStock: Number(adjustStock),
        reason: adjustReason,
      });
      setAdjustCode(null);
      setAdjustStock('');
      setAdjustReason('');
      setSuccessMsg('Ajuste autorizado por el Jefe registrado en el historial.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo aplicar el ajuste.');
    }
  };

  if (loading && !data) {
    return <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700" role="alert">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          {successMsg}
        </div>
      )}

      {data?.dayClosed && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-800 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          La jornada {businessDate} está cerrada. No se permiten nuevas entradas ni modificaciones sin corrección autorizada.
        </div>
      )}

      {/* Continuous Inventory Summary Cards */}
      <div className="bg-white border border-sky-200 rounded-xl p-5">
        <div className="mb-4">
          <h2 className="text-lg font-semibold text-slate-900">Inventario Comercial Continuo</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Solo se contabilizan los productos entregados por planta al área comercial (hielo 3 kg, pacas de 24 uds y bolsas de 6 L). Los botellones y el stock interno de planta no llevan conteo diario obligatorio.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {data?.products.map((p) => {
            const flow = data.openingBalances[p.code] || {
              opening: p.currentStock,
              entries: 0,
              directSold: 0,
              driversSold: 0,
              closing: p.currentStock,
            };
            return (
              <div key={p.code} className="border border-sky-200 rounded-xl overflow-hidden bg-white">
                <div className="px-4 py-3 bg-gradient-to-r from-[#0088C7] to-[#2BB0E8] text-white flex items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-white">{p.name}</div>
                    <div className="text-xs text-sky-100">Disponible actual</div>
                  </div>
                  <div className="text-2xl font-bold text-white tabular-nums">{p.currentStock}</div>
                </div>
                <div className="p-4 grid grid-cols-2 gap-y-1 text-xs text-slate-700 tabular-nums bg-sky-50/70">
                  <span>Saldo anterior:</span>
                  <span className="text-right font-medium text-slate-900">{flow.opening}</span>
                  <span>Entradas hoy:</span>
                  <span className="text-right font-medium text-emerald-700">+{flow.entries}</span>
                  {!isOperario && (
                    <>
                      <span>Ventas directas:</span>
                      <span className="text-right font-medium text-slate-900">-{flow.directSold}</span>
                      <span>Vendido domiciliarios:</span>
                      <span className="text-right font-medium text-slate-900">-{flow.driversSold}</span>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* New Entry Form + Today's Entries */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {canAdminInventory ? (
          <form onSubmit={handleEntrySubmit} className="bg-white border border-sky-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
              <PlusCircle className="w-4 h-4 text-sky-600" />
              <h3 className="text-base font-semibold text-slate-900">Registrar Entrada de Planta</h3>
            </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Producto comercial</label>
            <select
              value={entryProduct}
              onChange={(e) => setEntryProduct(e.target.value as ProductCode)}
              disabled={data?.dayClosed}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
            >
              <option value="hielo_3kg">Bolsa de Hielo 3 kg</option>
              <option value="paca_24">Paca de Agua (24 bolsitas)</option>
              <option value="bolsa_6l">Bolsa de Agua 6 Litros</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Cantidad entregada al área comercial</label>
            <input
              type="number"
              min={1}
              required
              disabled={data?.dayClosed}
              value={entryQty}
              onChange={(e) => setEntryQty(e.target.value)}
              placeholder="Ej. 40"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Entregado por (empleados de planta)</label>
            <input
              type="text"
              disabled={data?.dayClosed}
              value={deliveredByNote}
              onChange={(e) => setDeliveredByNote(e.target.value)}
              placeholder="Ej. Mateo Silva y Sofía Morales"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Observaciones (opcional)</label>
            <input
              type="text"
              disabled={data?.dayClosed}
              value={entryNotes}
              onChange={(e) => setEntryNotes(e.target.value)}
              placeholder="Turno mañana / lote"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <button
            type="submit"
            disabled={savingEntry || data?.dayClosed}
            className="w-full py-2.5 px-4 bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors"
          >
            {savingEntry ? 'Guardando...' : 'Sumar al inventario disponible'}
          </button>
          </form>
        ) : isJefe ? (
          <div className="bg-[#E3F3FB] border border-[#9CD8F4] rounded-xl p-5 space-y-2 h-fit">
            <h3 className="text-sm font-semibold text-[#1D2362]">Entradas al Área Comercial (Solo Consulta)</h3>
            <p className="text-xs text-[#1D2362]/80 leading-relaxed">
              El Jefe no registra entradas al área comercial porque no opera dentro de planta. Aquí puede visualizar todo lo que ingresa y lo que queda disponible para la venta.
            </p>
          </div>
        ) : (
          <div className="bg-[#E3F3FB] border border-[#9CD8F4] rounded-xl p-5 space-y-2 h-fit">
            <h3 className="text-sm font-semibold text-[#1D2362]">Entregas de Planta al Área Comercial</h3>
            <p className="text-xs text-[#1D2362]/80 leading-relaxed">
              De acuerdo con el flujo operativo, los operarios preparan y empacan los productos terminados, y el Administrador cuenta y registra el ingreso oficial al inventario comercial.
            </p>
          </div>
        )}

        <div className="lg:col-span-2 bg-white border border-sky-200 rounded-xl p-5">
          <h3 className="text-base font-semibold text-slate-900 mb-3">Entradas Recibidas en la Jornada ({businessDate})</h3>
          {!data?.entries.length ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              No se han registrado entradas de productos en esta fecha.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-sky-50 border-b border-sky-200 text-xs text-sky-900">
                    <th className="py-2 text-left font-medium">Hora</th>
                    <th className="py-2 text-left font-medium">Producto</th>
                    <th className="py-2 text-right font-medium">Cant.</th>
                    <th className="py-2 text-right font-medium">Saldo ant.</th>
                    <th className="py-2 text-right font-medium">Nuevo saldo</th>
                    <th className="py-2 text-left font-medium pl-4">Recibió / Entregó</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.entries.map((e) => (
                    <tr key={e.id} className="hover:bg-slate-50">
                      <td className="py-2.5 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                        {e.createdAt.slice(11, 16)}
                      </td>
                      <td className="py-2.5 font-medium text-slate-900">{e.productName}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                        +{e.quantity}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-slate-500">{e.balanceBefore}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-slate-900 font-medium">
                        {e.balanceAfter}
                      </td>
                      <td className="py-2.5 pl-4 text-xs text-slate-600">
                        {e.recordedByName}
                        {e.deliveredByNote ? ` · Entregó: ${e.deliveredByNote}` : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Physical Closing Count & Verification */}
      <div className="bg-white border border-sky-200 rounded-xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-4 border-b border-slate-100">
          <div>
            <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-sky-600" />
              Conteo Físico de Cierre (Administrador + Empleados)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {isJefe
                ? 'Vista de consulta para el Jefe: los conteos físicos de inventario los realizan el Administrador y los empleados al cierre.'
                : 'Compare las existencias del sistema contra el conteo físico en planta. Si existe diferencia, revisen las cuentas juntos y documenten las observaciones. El sistema nunca corrige diferencias automáticamente.'}
            </p>
          </div>
        </div>

        <div className="divide-y divide-slate-200 mt-2">
          {data?.products.map((p) => {
            const existing = data.physicalCounts.find((c) => c.productCode === p.code);
            const inp = countInputs[p.code] || {
              physicalStock: String(p.currentStock),
              employeesParticipating: '',
              observations: '',
            };
            const liveDiff = Number(inp.physicalStock || 0) - p.currentStock;
            const isConfirmed = existing?.status === 'confirmado';

            if (isJefe) {
              const recordedDiff = existing ? existing.difference : 0;
              return (
                <div key={p.code} className="py-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
                  <div className="lg:col-span-3">
                    <div className="text-sm font-semibold text-slate-900">{p.name}</div>
                    <div className="mt-1 text-xs text-slate-600 tabular-nums">
                      Sistema: <strong>{p.currentStock}</strong> · Diferencia:{' '}
                      <strong className={!existing ? 'text-slate-400' : recordedDiff === 0 ? 'text-emerald-700' : 'text-red-700'}>
                        {!existing ? '—' : recordedDiff > 0 ? `+${recordedDiff}` : recordedDiff}
                      </strong>
                    </div>
                    <div className="mt-1 text-xs">
                      {isConfirmed ? (
                        <span className="text-emerald-700 font-medium inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Confirmado por {existing?.confirmedByName}
                        </span>
                      ) : existing ? (
                        <span className="text-amber-700 font-medium">En revisión</span>
                      ) : (
                        <span className="text-slate-400">Pendiente de conteo</span>
                      )}
                    </div>
                  </div>

                  <div className="lg:col-span-2 text-xs">
                    <div className="text-slate-500">Conteo físico</div>
                    <div className="mt-0.5 text-sm font-semibold text-slate-900 tabular-nums">
                      {existing ? existing.physicalStock : 'Pendiente'}
                    </div>
                  </div>

                  <div className="lg:col-span-3 text-xs">
                    <div className="text-slate-500">Empleados participantes</div>
                    <div className="mt-0.5 text-slate-800">{existing?.employeesParticipating || '—'}</div>
                  </div>

                  <div className="lg:col-span-2 text-xs">
                    <div className="text-slate-500">Observaciones</div>
                    <div className="mt-0.5 text-slate-700">{existing?.observations || '—'}</div>
                  </div>

                  <div className="lg:col-span-2 flex justify-end">
                    {existing && existing.difference !== 0 && !data.dayClosed && (
                      <button
                        type="button"
                        onClick={() => {
                          setAdjustCode(p.code);
                          setAdjustStock(String(existing.physicalStock));
                        }}
                        className="px-2.5 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-300 rounded-lg hover:bg-amber-100 flex items-center gap-1"
                      >
                        <ShieldAlert className="w-3.5 h-3.5" />
                        Ajuste Jefe
                      </button>
                    )}
                  </div>
                </div>
              );
            }

            return (
              <div key={p.code} className="py-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
                <div className="lg:col-span-3">
                  <div className="text-sm font-semibold text-slate-900">{p.name}</div>
                  <div className="mt-1 text-xs text-slate-600 tabular-nums">
                    Sistema: <strong>{p.currentStock}</strong> · Diferencia:{' '}
                    <strong className={liveDiff === 0 ? 'text-emerald-700' : 'text-red-700'}>
                      {liveDiff > 0 ? `+${liveDiff}` : liveDiff}
                    </strong>
                  </div>
                  <div className="mt-1 text-xs">
                    {isConfirmed ? (
                      <span className="text-emerald-700 font-medium inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Confirmado por {existing?.confirmedByName}
                      </span>
                    ) : existing ? (
                      <span className="text-amber-700 font-medium">En revisión</span>
                    ) : (
                      <span className="text-slate-400">Pendiente de conteo</span>
                    )}
                  </div>
                </div>

                <div className="lg:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 mb-1">Conteo físico</label>
                  <input
                    type="number"
                    min={0}
                    disabled={data.dayClosed}
                    value={inp.physicalStock}
                    onChange={(e) =>
                      setCountInputs({
                        ...countInputs,
                        [p.code]: { ...inp, physicalStock: e.target.value },
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>

                <div className="lg:col-span-3">
                  <label className="block text-xs font-medium text-slate-600 mb-1">Empleados participantes</label>
                  <input
                    type="text"
                    disabled={data.dayClosed}
                    value={inp.employeesParticipating}
                    onChange={(e) =>
                      setCountInputs({
                        ...countInputs,
                        [p.code]: { ...inp, employeesParticipating: e.target.value },
                      })
                    }
                    placeholder="Nombres de quienes contaron"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="lg:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Observaciones {liveDiff !== 0 ? '(obligatorio)' : ''}
                  </label>
                  <input
                    type="text"
                    disabled={data.dayClosed}
                    value={inp.observations}
                    onChange={(e) =>
                      setCountInputs({
                        ...countInputs,
                        [p.code]: { ...inp, observations: e.target.value },
                      })
                    }
                    placeholder="Anotaciones del conteo"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="lg:col-span-2 flex flex-wrap gap-2 justify-end">
                  <button
                    type="button"
                    disabled={data.dayClosed || savingCountCode === p.code || (isOperario && isConfirmed)}
                    onClick={() => handleSaveCount(p.code, 'en_revision')}
                    className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50"
                  >
                    {isOperario ? 'Enviar conteo conjunto' : 'Revisar'}
                  </button>
                  {canAdminInventory && (
                    <button
                      type="button"
                      disabled={data.dayClosed || savingCountCode === p.code}
                      onClick={() => handleSaveCount(p.code, 'confirmado')}
                      className="px-3 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg disabled:opacity-50"
                    >
                      Confirmar
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {adjustCode && user.role === 'jefe' && (
          <form onSubmit={handleAuthorizedAdjust} className="mt-4 p-4 bg-amber-50 border border-amber-200 rounded-xl space-y-3">
            <div className="text-sm font-semibold text-amber-900">
              Ajuste Autorizado por Jefe ({adjustCode})
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-amber-900 mb-1">Nuevo saldo confirmado</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={adjustStock}
                  onChange={(e) => setAdjustStock(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-amber-300 rounded-lg bg-white tabular-nums"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-amber-900 mb-1">Justificación obligatoria</label>
                <input
                  type="text"
                  required
                  minLength={5}
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  placeholder="Motivo del ajuste después del reconteo conjunto"
                  className="w-full px-3 py-2 text-sm border border-amber-300 rounded-lg bg-white"
                />
              </div>
            </div>
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setAdjustCode(null)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-xs font-medium text-white bg-amber-700 hover:bg-amber-800 rounded-lg"
              >
                Aplicar ajuste documentado
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Full Day Kardex */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <h3 className="text-base font-semibold text-slate-900 mb-3">Kardex de Movimientos del Día ({businessDate})</h3>
        {!data?.movements.length ? (
          <p className="text-sm text-slate-500 py-4">Sin movimientos registrados en esta fecha.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2 text-left font-medium">Hora</th>
                  <th className="py-2 text-left font-medium">Producto</th>
                  <th className="py-2 text-left font-medium">Tipo</th>
                  <th className="py-2 text-right font-medium">Delta</th>
                  <th className="py-2 text-right font-medium">Antes</th>
                  <th className="py-2 text-right font-medium">Después</th>
                  <th className="py-2 text-left font-medium pl-4">Usuario / Nota</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.movements.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50">
                    <td className="py-2 text-xs text-slate-500 tabular-nums">{m.createdAt.slice(11, 16)}</td>
                    <td className="py-2 font-medium text-slate-900">{m.productName}</td>
                    <td className="py-2 text-slate-600">{m.movementType.replaceAll('_', ' ')}</td>
                    <td className={`py-2 text-right font-mono tabular-nums font-medium ${m.quantityDelta > 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                      {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums text-slate-500">{m.balanceBefore}</td>
                    <td className="py-2 text-right font-mono tabular-nums text-slate-900 font-medium">{m.balanceAfter}</td>
                    <td className="py-2 pl-4 text-xs text-slate-600">
                      {m.userName} {m.notes ? `· ${m.notes}` : ''}
                    </td>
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
