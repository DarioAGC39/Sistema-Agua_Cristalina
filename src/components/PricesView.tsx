import React, { useEffect, useState } from 'react';
import { CheckCircle2, History, Tag } from 'lucide-react';
import { api } from '../lib/api';
import type { PriceHistoryEntry, Product } from '../types';
import { formatCOP } from '../types';

interface PricesViewProps {
  businessDate: string;
}

export const PricesView: React.FC<PricesViewProps> = ({ businessDate }) => {
  const [products, setProducts] = useState<Product[]>([]);
  const [motoRentalRate, setMotoRentalRate] = useState(3000);
  const [history, setHistory] = useState<PriceHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [productCode, setProductCode] = useState('botellon_agua');
  const [priceType, setPriceType] = useState<'public' | 'preferential' | 'container' | 'moto_rental'>('public');
  const [newPrice, setNewPrice] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState(businessDate);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [prodRes, histRes] = await Promise.all([api.getProducts(businessDate), api.getPriceHistory()]);
      setProducts(prodRes.products);
      setMotoRentalRate(prodRes.motoRentalRate);
      setHistory(histRes.history);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar precios.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    setEffectiveFrom(businessDate);
  }, [businessDate]);

  const handleSelectTarget = (code: string, type: 'public' | 'preferential' | 'container' | 'moto_rental', currentVal: number | null) => {
    setProductCode(code);
    setPriceType(type);
    setNewPrice(currentVal !== null ? String(currentVal) : '');
    setSuccessMsg(null);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setSaving(true);
    try {
      await api.updatePrice({
        productCode,
        priceType,
        newPrice: newPrice.trim() === '' ? null : Number(newPrice),
        effectiveFrom,
        notes,
      });
      setNotes('');
      setSuccessMsg(`Precio actualizado con vigencia desde ${effectiveFrom}. Las ventas anteriores conservan su precio histórico.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar el precio.');
    } finally {
      setSaving(false);
    }
  };

  if (loading && products.length === 0) {
    return <div className="h-64 bg-white border border-sky-200 rounded-xl animate-pulse" />;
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

      {/* Current Price Matrix */}
      <div className="bg-white border border-[#9CD8F4] rounded-xl p-5 shadow-sm">
        <div className="pb-3 border-b border-[#DDF1FA]">
          <h2 className="text-lg font-semibold text-[#1D2362]">Tarifas Vigentes ({businessDate})</h2>
          <p className="text-xs text-[#1D2362]/70 mt-0.5">
            Módulo exclusivo del Jefe / Propietario. Los cambios conservan historial y nunca alteran ventas registradas anteriormente.
          </p>
        </div>

        <div className="overflow-x-auto mt-3">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-[#E3F3FB] border-b border-[#9CD8F4] text-xs text-[#1D2362]">
                <th className="py-2 px-2 text-left font-semibold">Producto / Concepto</th>
                <th className="py-2 text-right font-semibold">Precio Público</th>
                <th className="py-2 text-right font-semibold">Precio Pref. Domiciliario</th>
                <th className="py-2 pr-2 text-right font-semibold">Envase Nuevo (Separado)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {products.map((p) => (
                <tr key={p.code} className="hover:bg-slate-50">
                  <td className="py-3">
                    <div className="font-medium text-slate-900">{p.name}</div>
                    <div className="text-xs text-slate-500">{p.description}</div>
                  </td>
                  <td className="py-3 text-right tabular-nums">
                    <button
                      type="button"
                      onClick={() => handleSelectTarget(p.code, 'public', p.publicPrice)}
                      className={`font-semibold underline ${p.publicPrice === null ? 'text-amber-700' : 'text-[#007BB8]'}`}
                    >
                      {formatCOP(p.publicPrice)}
                    </button>
                  </td>
                  <td className="py-3 text-right tabular-nums">
                    <button
                      type="button"
                      onClick={() => handleSelectTarget(p.code, 'preferential', p.preferentialPrice)}
                      className="font-semibold text-[#007BB8] underline"
                    >
                      {formatCOP(p.preferentialPrice)}
                    </button>
                  </td>
                  <td className="py-3 text-right tabular-nums">
                    {p.code === 'botellon_agua' ? (
                      <button
                        type="button"
                        onClick={() => handleSelectTarget('botellon_agua', 'container', p.containerPrice)}
                        className="font-semibold text-[#007BB8] underline"
                      >
                        {formatCOP(p.containerPrice)}
                      </button>
                    ) : (
                      <span className="text-slate-400">No aplica</span>
                    )}
                  </td>
                </tr>
              ))}
              <tr className="hover:bg-slate-50">
                <td className="py-3">
                  <div className="font-medium text-slate-900">Alquiler Diario de Motocicleta</div>
                  <div className="text-xs text-slate-500">Cobro diario por defecto en liquidación de domiciliarios</div>
                </td>
                <td className="py-3 text-right tabular-nums" colSpan={3}>
                  <button
                    type="button"
                    onClick={() => handleSelectTarget('moto_rental', 'moto_rental', motoRentalRate)}
                    className="font-semibold text-[#007BB8] underline"
                  >
                    {formatCOP(motoRentalRate)} / día
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Price Change Form + History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form onSubmit={handleSubmit} className="lg:col-span-5 bg-white border border-[#9CD8F4] rounded-xl p-5 space-y-4 h-fit shadow-sm">
          <div className="flex items-center gap-2 pb-2 border-b border-[#DDF1FA]">
            <Tag className="w-4 h-4 text-[#0095D9]" />
            <h3 className="text-base font-semibold text-[#1D2362]">Programar o Modificar Precio</h3>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Producto o concepto</label>
            <select
              value={productCode}
              onChange={(e) => {
                const code = e.target.value;
                setProductCode(code);
                if (code === 'moto_rental') setPriceType('moto_rental');
                else if (priceType === 'moto_rental') setPriceType('public');
              }}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="botellon_agua">Botellón de Agua Potable</option>
              <option value="hielo_3kg">Bolsa de Hielo 3 kg</option>
              <option value="paca_24">Paca de Agua (24 bolsitas)</option>
              <option value="bolsa_6l">Bolsa de Agua 6 Litros</option>
              <option value="moto_rental">Alquiler Diario Motocicleta</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Tipo de tarifa</label>
            <select
              value={priceType}
              onChange={(e) => setPriceType(e.target.value as 'public' | 'preferential' | 'container' | 'moto_rental')}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              {productCode === 'moto_rental' ? (
                <option value="moto_rental">Tarifa diaria alquiler moto</option>
              ) : (
                <>
                  <option value="public">Precio Público</option>
                  <option value="preferential">Precio Preferencial Domiciliarios</option>
                  {productCode === 'botellon_agua' && <option value="container">Precio Botellón Nuevo (Envase)</option>}
                </>
              )}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nuevo valor (COP)</label>
              <input
                type="number"
                min={0}
                required={priceType !== 'public' || productCode !== 'paca_24'}
                value={newPrice}
                onChange={(e) => setNewPrice(e.target.value)}
                placeholder="Ej. 5000"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Vigente desde</label>
              <input
                type="date"
                required
                value={effectiveFrom}
                onChange={(e) => setEffectiveFrom(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Motivo del cambio</label>
            <input
              type="text"
              required
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. Ajuste anual de tarifa o definición inicial"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 px-4 bg-[#0088C7] hover:bg-[#026AA1] disabled:opacity-50 text-white text-sm font-semibold rounded-lg shadow-sm"
          >
            {saving ? 'Guardando...' : 'Guardar modificación de precio'}
          </button>
        </form>

        <div className="lg:col-span-7 bg-white border border-[#9CD8F4] rounded-xl p-5 shadow-sm">
          <div className="flex items-center gap-2 mb-3">
            <History className="w-4 h-4 text-[#0095D9]" />
            <h3 className="text-base font-semibold text-[#1D2362]">Historial de Modificaciones de Precios</h3>
          </div>
          {history.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              Aún no se han registrado cambios de precios sobre las tarifas iniciales.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-[#E3F3FB] border-b border-[#9CD8F4] text-xs text-[#1D2362]">
                    <th className="py-2 px-2 text-left font-semibold">Vigencia</th>
                    <th className="py-2 text-left font-semibold">Producto / Tarifa</th>
                    <th className="py-2 text-right font-semibold">Anterior</th>
                    <th className="py-2 text-right font-semibold">Nuevo</th>
                    <th className="py-2 text-left font-semibold pl-4 pr-2">Jefe / Motivo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {history.map((h) => (
                    <tr key={h.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-2 text-xs text-slate-600 tabular-nums whitespace-nowrap">{h.effectiveFrom}</td>
                      <td className="py-2.5 font-medium text-slate-900">
                        {h.productName}
                        <div className="text-xs text-slate-500 font-normal">{h.priceType}</div>
                      </td>
                      <td className="py-2.5 text-right tabular-nums text-slate-500">{formatCOP(h.oldPrice)}</td>
                      <td className="py-2.5 text-right tabular-nums font-semibold text-[#1D2362]">{formatCOP(h.newPrice)}</td>
                      <td className="py-2.5 pl-4 text-xs text-slate-600">
                        {h.changedByName} · {h.notes}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
