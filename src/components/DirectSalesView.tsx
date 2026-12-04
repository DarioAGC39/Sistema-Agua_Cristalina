import React, { useEffect, useState } from 'react';
import { AlertCircle, Calculator, CheckCircle2 } from 'lucide-react';
import { api } from '../lib/api';
import type { AuthUser, DirectSale, Product, ProductCode } from '../types';
import { formatCOP } from '../types';

interface DirectSalesViewProps {
  user: AuthUser;
  businessDate: string;
}

export const DirectSalesView: React.FC<DirectSalesViewProps> = ({ user, businessDate }) => {
  const isJefe = user.role === 'jefe';
  const [products, setProducts] = useState<Product[]>([]);
  const [sales, setSales] = useState<DirectSale[]>([]);
  const [dayClosed, setDayClosed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [botExchange, setBotExchange] = useState('0');
  const [botNew, setBotNew] = useState('0');
  const [hielo, setHielo] = useState('0');
  const [paca, setPaca] = useState('0');
  const [bolsa6l, setBolsa6l] = useState('0');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [prodRes, salesRes, closeRes] = await Promise.all([
        api.getProducts(businessDate),
        api.getDirectSales(businessDate),
        api.getClosingSummary(businessDate),
      ]);
      setProducts(prodRes.products);
      setSales(salesRes.sales);
      setDayClosed(closeRes.summary.status === 'cerrado');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar ventas directas.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [businessDate]);

  const prodMap = Object.fromEntries(products.map((p) => [p.code, p])) as Partial<Record<ProductCode, Product>>;
  const botWaterPrice = prodMap.botellon_agua?.publicPrice ?? 5000;
  const botContainerPrice = prodMap.botellon_agua?.containerPrice ?? 0;
  const hieloPrice = prodMap.hielo_3kg?.publicPrice ?? 5000;
  const pacaPrice = prodMap.paca_24?.publicPrice ?? null;
  const bolsa6lPrice = prodMap.bolsa_6l?.publicPrice ?? 2000;

  const qBotEx = Math.max(0, Number(botExchange || 0));
  const qBotNew = Math.max(0, Number(botNew || 0));
  const qHielo = Math.max(0, Number(hielo || 0));
  const qPaca = Math.max(0, Number(paca || 0));
  const qBolsa6l = Math.max(0, Number(bolsa6l || 0));

  const subBotEx = qBotEx * botWaterPrice;
  const subBotNewWater = qBotNew * botWaterPrice;
  const subBotNewEnvase = qBotNew * botContainerPrice;
  const subHielo = qHielo * hieloPrice;
  const subPaca = pacaPrice !== null ? qPaca * pacaPrice : 0;
  const subBolsa6l = qBolsa6l * bolsa6lPrice;
  const previewTotal = subBotEx + subBotNewWater + subBotNewEnvase + subHielo + subPaca + subBolsa6l;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const res = await api.createDirectSale({
        businessDate,
        botellonExchangeQty: qBotEx,
        botellonNewQty: qBotNew,
        hieloQty: qHielo,
        pacaQty: qPaca,
        bolsa6lQty: qBolsa6l,
        notes,
      });
      setBotExchange('0');
      setBotNew('0');
      setHielo('0');
      setPaca('0');
      setBolsa6l('0');
      setNotes('');
      setSuccessMsg(`Venta directa registrada por ${formatCOP(res.totalAmount)}. Inventario comercial actualizado.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar la venta.');
    } finally {
      setSubmitting(false);
    }
  };

  const totalDay = sales.reduce((s, row) => s + row.totalAmount, 0);

  if (loading && products.length === 0) {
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
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {successMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {isJefe ? (
          <div className="lg:col-span-5 bg-[#E3F3FB] border border-[#9CD8F4] rounded-xl p-5 sm:p-6 space-y-4 h-fit">
            <div className="border-b border-[#9CD8F4] pb-3">
              <h2 className="text-lg font-semibold text-[#1D2362]">Ventas Directas (Solo Consulta)</h2>
              <p className="text-xs text-[#1D2362]/80 mt-1 leading-relaxed">
                El Jefe no registra ventas directas porque no opera en mostrador ni dentro de la planta. Aquí puede visualizar todas las ventas registradas por el Administrador y las tarifas vigentes.
              </p>
            </div>
            <div className="space-y-2 text-xs text-[#1D2362] bg-white border border-[#9CD8F4] rounded-lg p-4 tabular-nums">
              <div className="flex justify-between">
                <span className="text-slate-600">Botellón intercambio:</span>
                <strong>{formatCOP(botWaterPrice)}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Botellón nuevo (agua + envase):</span>
                <strong>{formatCOP(botWaterPrice + botContainerPrice)}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Bolsa de hielo 3 kg:</span>
                <strong>{formatCOP(hieloPrice)}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Paca de agua (24 uds):</span>
                <strong>{pacaPrice === null ? 'Pendiente' : formatCOP(pacaPrice)}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Bolsa de agua 6 litros:</span>
                <strong>{formatCOP(bolsa6lPrice)}</strong>
              </div>
            </div>
          </div>
        ) : (
        <form onSubmit={handleSubmit} className="lg:col-span-7 bg-white border border-sky-200 rounded-xl p-5 sm:p-6 space-y-5">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-lg font-semibold text-slate-900">Registro de Ventas Directas del Administrador</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Ingrese los totales vendidos en planta según las anotaciones de la jornada ({businessDate}). El precio del agua y del envase nuevo se detallan por separado.
            </p>
          </div>

          <div className="divide-y divide-slate-100">
            {/* Botellón intercambio */}
            <div className="py-3 grid grid-cols-12 gap-3 items-center">
              <div className="col-span-6">
                <div className="text-sm font-medium text-slate-900">Botellón con agua (intercambio)</div>
                <div className="text-xs text-slate-500 tabular-nums">Precio agua vigente: {formatCOP(botWaterPrice)}</div>
              </div>
              <div className="col-span-3">
                <input
                  type="number"
                  min={0}
                  disabled={dayClosed}
                  value={botExchange}
                  onChange={(e) => setBotExchange(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums text-right"
                />
              </div>
              <div className="col-span-3 text-right font-mono text-sm font-medium text-slate-900 tabular-nums">
                {formatCOP(subBotEx)}
              </div>
            </div>

            {/* Botellón nuevo */}
            <div className="py-3 space-y-2">
              <div className="grid grid-cols-12 gap-3 items-center">
                <div className="col-span-6">
                  <div className="text-sm font-medium text-slate-900">Botellón nuevo con agua</div>
                  <div className="text-xs text-slate-500 tabular-nums">
                    Agua: {formatCOP(botWaterPrice)} + Envase nuevo: {formatCOP(botContainerPrice)}
                  </div>
                </div>
                <div className="col-span-3">
                  <input
                    type="number"
                    min={0}
                    disabled={dayClosed}
                    value={botNew}
                    onChange={(e) => setBotNew(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums text-right"
                  />
                </div>
                <div className="col-span-3 text-right font-mono text-sm font-medium text-slate-900 tabular-nums">
                  {formatCOP(subBotNewWater + subBotNewEnvase)}
                </div>
              </div>
              {qBotNew > 0 && (
                <div className="text-xs text-sky-800 bg-sky-50 border border-sky-200 rounded-lg px-3 py-1.5 flex justify-between tabular-nums">
                  <span>Desglose separado ({qBotNew} bot. nuevos):</span>
                  <span>
                    Agua {formatCOP(subBotNewWater)} + Envase {formatCOP(subBotNewEnvase)}
                  </span>
                </div>
              )}
            </div>

            {/* Hielo 3kg */}
            <div className="py-3 grid grid-cols-12 gap-3 items-center">
              <div className="col-span-6">
                <div className="text-sm font-medium text-slate-900">Bolsa de hielo 3 kg</div>
                <div className="text-xs text-slate-500 tabular-nums">
                  Precio público: {formatCOP(hieloPrice)} · Disponible: {prodMap.hielo_3kg?.currentStock ?? 0}
                </div>
              </div>
              <div className="col-span-3">
                <input
                  type="number"
                  min={0}
                  max={prodMap.hielo_3kg?.currentStock ?? 0}
                  disabled={dayClosed}
                  value={hielo}
                  onChange={(e) => setHielo(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums text-right"
                />
              </div>
              <div className="col-span-3 text-right font-mono text-sm font-medium text-slate-900 tabular-nums">
                {formatCOP(subHielo)}
              </div>
            </div>

            {/* Paca 24 */}
            <div className="py-3 grid grid-cols-12 gap-3 items-center">
              <div className="col-span-6">
                <div className="text-sm font-medium text-slate-900">Paca de agua (24 bolsitas)</div>
                <div className="text-xs text-slate-500 tabular-nums">
                  Precio público: {formatCOP(pacaPrice)} · Disponible: {prodMap.paca_24?.currentStock ?? 0}
                </div>
                {pacaPrice === null && (
                  <div className="mt-1 text-xs text-amber-700 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    Pendiente definir precio público por el Jefe en PRECIOS
                  </div>
                )}
              </div>
              <div className="col-span-3">
                <input
                  type="number"
                  min={0}
                  max={prodMap.paca_24?.currentStock ?? 0}
                  disabled={dayClosed || pacaPrice === null}
                  value={paca}
                  onChange={(e) => setPaca(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums text-right disabled:bg-slate-100"
                />
              </div>
              <div className="col-span-3 text-right font-mono text-sm font-medium text-slate-900 tabular-nums">
                {pacaPrice === null ? 'Pendiente' : formatCOP(subPaca)}
              </div>
            </div>

            {/* Bolsa 6L */}
            <div className="py-3 grid grid-cols-12 gap-3 items-center">
              <div className="col-span-6">
                <div className="text-sm font-medium text-slate-900">Bolsa de agua 6 litros</div>
                <div className="text-xs text-slate-500 tabular-nums">
                  Precio público: {formatCOP(bolsa6lPrice)} · Disponible: {prodMap.bolsa_6l?.currentStock ?? 0}
                </div>
              </div>
              <div className="col-span-3">
                <input
                  type="number"
                  min={0}
                  max={prodMap.bolsa_6l?.currentStock ?? 0}
                  disabled={dayClosed}
                  value={bolsa6l}
                  onChange={(e) => setBolsa6l(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums text-right"
                />
              </div>
              <div className="col-span-3 text-right font-mono text-sm font-medium text-slate-900 tabular-nums">
                {formatCOP(subBolsa6l)}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Notas de la hoja de ventas (opcional)</label>
            <input
              type="text"
              disabled={dayClosed}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. Cierre de anotaciones mostrador turno tarde"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="pt-3 border-t border-sky-200 flex items-center justify-between gap-4">
            <div>
              <div className="text-xs text-slate-500">Total venta a registrar</div>
              <div className="text-2xl font-bold text-sky-700 tabular-nums">{formatCOP(previewTotal)}</div>
            </div>
            <button
              type="submit"
              disabled={submitting || dayClosed || previewTotal <= 0}
              className="px-5 py-2.5 bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-sm font-medium rounded-lg flex items-center gap-2 transition-colors"
            >
              <Calculator className="w-4 h-4" />
              {submitting ? 'Registrando...' : 'Registrar venta directa'}
            </button>
          </div>
        </form>
        )}

        {/* Sales history for the day */}
        <div className={`${isJefe ? 'lg:col-span-7' : 'lg:col-span-5'} bg-white border border-sky-200 rounded-xl overflow-hidden flex flex-col`}>
          <div className="flex items-center justify-between px-5 py-4 bg-gradient-to-r from-[#0088C7] to-[#2BB0E8] text-white">
            <div>
              <h3 className="text-base font-semibold text-white">Ventas Directas del Día</h3>
              <p className="text-xs text-sky-100">Precios históricos conservados por registro</p>
            </div>
            <div className="text-right">
              <div className="text-xs text-sky-100">Total día</div>
              <div className="text-lg font-bold text-white tabular-nums">{formatCOP(totalDay)}</div>
            </div>
          </div>
          <div className="p-5 flex-1 flex flex-col">

          {sales.length === 0 ? (
            <div className="flex-1 flex items-center justify-center py-12 text-sm text-slate-500 text-center">
              Aún no hay ventas directas registradas para {businessDate}.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 mt-2 overflow-y-auto max-h-[520px]">
              {sales.map((s) => (
                <div key={s.id} className="py-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-500 tabular-nums">
                      #{s.id} · {s.createdAt.slice(11, 16)} · {s.recordedByName}
                    </span>
                    <span className="text-sm font-bold text-slate-900 tabular-nums">{formatCOP(s.totalAmount)}</span>
                  </div>
                  <div className="text-xs text-slate-600 tabular-nums space-y-0.5">
                    {s.botellonExchangeQty > 0 && (
                      <div>
                        Botellón intercambio: {s.botellonExchangeQty} × {formatCOP(s.botellonExchangeUnitPrice)}
                      </div>
                    )}
                    {s.botellonNewQty > 0 && (
                      <div>
                        Botellón nuevo: {s.botellonNewQty} × (Agua {formatCOP(s.botellonNewWaterPrice)} + Envase{' '}
                        {formatCOP(s.botellonNewContainerPrice)})
                      </div>
                    )}
                    {s.hieloQty > 0 && (
                      <div>
                        Hielo 3kg: {s.hieloQty} × {formatCOP(s.hieloUnitPrice)}
                      </div>
                    )}
                    {s.pacaQty > 0 && (
                      <div>
                        Pacas: {s.pacaQty} × {formatCOP(s.pacaUnitPrice)}
                      </div>
                    )}
                    {s.bolsa6lQty > 0 && (
                      <div>
                        Bolsa 6L: {s.bolsa6lQty} × {formatCOP(s.bolsa6lUnitPrice)}
                      </div>
                    )}
                    {s.notes && <div className="text-slate-400">Nota: {s.notes}</div>}
                  </div>
                </div>
              ))}
            </div>
          )}
          </div>
        </div>
      </div>
    </div>
  );
};
