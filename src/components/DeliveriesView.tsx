import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Plus, RotateCcw, Truck, UserPlus } from 'lucide-react';
import { api } from '../lib/api';
import type { AuthUser, DeliveryDispatch, Driver, DriverSettlementSummary } from '../types';
import { formatCOP } from '../types';

interface DeliveriesViewProps {
  user: AuthUser;
  businessDate: string;
}

export const DeliveriesView: React.FC<DeliveriesViewProps> = ({ user, businessDate }) => {
  const isJefe = user.role === 'jefe';
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [dispatches, setDispatches] = useState<DeliveryDispatch[]>([]);
  const [settlements, setSettlements] = useState<DriverSettlementSummary[]>([]);
  const [motoRateGlobal, setMotoRateGlobal] = useState(3000);
  const [dayClosed, setDayClosed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Tabs inside Deliveries: 'viajes' | 'liquidacion' | 'domiciliarios'
  const [tab, setTab] = useState<'viajes' | 'liquidacion' | 'domiciliarios'>('viajes');

  // Dispatch Form
  const [selectedDriverId, setSelectedDriverId] = useState<number>(0);
  const [botOut, setBotOut] = useState('0');
  const [hieloOut, setHieloOut] = useState('0');
  const [pacasOut, setPacasOut] = useState('0');
  const [bolsa6lOut, setBolsa6lOut] = useState('0');
  const [dispatchNotes, setDispatchNotes] = useState('');

  // Return modal/panel state
  const [returningDispatch, setReturningDispatch] = useState<DeliveryDispatch | null>(null);
  const [retFullBot, setRetFullBot] = useState('0');
  const [retNewBotSold, setRetNewBotSold] = useState('0');
  const [retEmptyBot, setRetEmptyBot] = useState('0');
  const [retHielo, setRetHielo] = useState('0');
  const [retPacas, setRetPacas] = useState('0');
  const [retBolsa6l, setRetBolsa6l] = useState('0');
  const [retNotes, setRetNotes] = useState('');

  // Settlement cash delivered inputs
  const [cashInputs, setCashInputs] = useState<Record<number, { cash: string; moto: string; notes: string }>>({});

  // New Driver Form
  const [newDriverName, setNewDriverName] = useState('');
  const [newDriverDoc, setNewDriverDoc] = useState('');
  const [newDriverPhone, setNewDriverPhone] = useState('');
  const [newDriverPlate, setNewDriverPlate] = useState('');
  const [newDriverMoto, setNewDriverMoto] = useState('');

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [drvRes, dayRes, prodRes] = await Promise.all([
        api.getDrivers(),
        api.getDeliveriesDay(businessDate),
        api.getProducts(businessDate),
      ]);
      setDrivers(drvRes.drivers);
      setDispatches(dayRes.dispatches);
      setSettlements(dayRes.settlements);
      setDayClosed(dayRes.dayClosed);
      setMotoRateGlobal(prodRes.motoRentalRate);

      if (!selectedDriverId && drvRes.drivers.some((d) => d.active)) {
        setSelectedDriverId(drvRes.drivers.find((d) => d.active)!.id);
      }
      const nextCash: Record<number, { cash: string; moto: string; notes: string }> = {};
      for (const s of dayRes.settlements) {
        nextCash[s.driverId] = {
          cash: s.settled ? String(s.cashDelivered) : String(s.totalDueToCompany),
          moto: String(s.motoRentalFee),
          notes: s.notes || '',
        };
      }
      setCashInputs(nextCash);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar domiciliarios.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [businessDate]);

  const handleDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    const bot = Number(botOut || 0);
    if (bot > 5) {
      setError('Capacidad máxima de motocicleta superada: máximo 5 botellones por viaje.');
      return;
    }
    try {
      const res = await api.createDispatch({
        businessDate,
        driverId: selectedDriverId,
        botellonesOut: bot,
        hieloOut: Number(hieloOut || 0),
        pacasOut: Number(pacasOut || 0),
        bolsas6lOut: Number(bolsa6lOut || 0),
        notes: dispatchNotes,
      });
      setBotOut('0');
      setHieloOut('0');
      setPacasOut('0');
      setBolsa6lOut('0');
      setDispatchNotes('');
      setSuccessMsg(`Salida Viaje #${res.tripNumber} registrada correctamente.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al registrar salida.');
    }
  };

  const openReturnForm = (d: DeliveryDispatch) => {
    setReturningDispatch(d);
    setRetFullBot('0');
    setRetNewBotSold('0');
    setRetEmptyBot(String(d.botellonesOut));
    setRetHielo('0');
    setRetPacas('0');
    setRetBolsa6l('0');
    setRetNotes('');
  };

  const handleReturnSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returningDispatch) return;
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await api.createReturn({
        dispatchId: returningDispatch.id,
        botellonesEmptyReturned: Number(retEmptyBot || 0),
        botellonesFullReturned: Number(retFullBot || 0),
        botellonesNewSold: Number(retNewBotSold || 0),
        hieloReturned: Number(retHielo || 0),
        pacasReturned: Number(retPacas || 0),
        bolsas6lReturned: Number(retBolsa6l || 0),
        notes: retNotes,
      });
      setReturningDispatch(null);
      setSuccessMsg(
        `Retorno registrado. Venta público: ${formatCOP(res.publicTotal)} · Empresa: ${formatCOP(res.companyTotal)} · Margen domiciliario: ${formatCOP(res.driverMargin)}`
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al registrar retorno.');
    }
  };

  const handleSettleDriver = async (driverId: number) => {
    const inp = cashInputs[driverId];
    if (!inp) return;
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await api.saveDriverSettlement({
        businessDate,
        driverId,
        cashDelivered: Number(inp.cash || 0),
        motoRentalFee: Number(inp.moto || 0),
        notes: inp.notes,
      });
      setSuccessMsg(
        `Liquidación guardada. Total a entregar: ${formatCOP(res.totalDueToCompany)} · Diferencia pendiente: ${formatCOP(res.pendingDifference)}`
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al liquidar domiciliario.');
    }
  };

  const handleCreateDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    try {
      await api.createDriver({
        fullName: newDriverName,
        documentNumber: newDriverDoc,
        phone: newDriverPhone,
        vehiclePlate: newDriverPlate,
        motoRentalRate: newDriverMoto.trim() ? Number(newDriverMoto) : null,
      });
      setNewDriverName('');
      setNewDriverDoc('');
      setNewDriverPhone('');
      setNewDriverPlate('');
      setNewDriverMoto('');
      setSuccessMsg('Domiciliario registrado correctamente.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al registrar domiciliario.');
    }
  };

  const toggleDriverActive = async (d: Driver) => {
    try {
      await api.updateDriver(d.id, { active: !d.active });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al actualizar domiciliario.');
    }
  };

  if (loading && drivers.length === 0) {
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

      {/* Segmented Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex items-center gap-1 p-1 bg-[#CBEBFB] border border-[#8CD6F4] rounded-lg">
          <button
            onClick={() => setTab('viajes')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === 'viajes' ? 'bg-[#0095D9] text-white shadow-sm' : 'text-[#1D2362] hover:bg-[#E3F3FB]'
            }`}
          >
            Salidas y Retornos ({dispatches.length})
          </button>
          <button
            onClick={() => setTab('liquidacion')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === 'liquidacion' ? 'bg-[#0095D9] text-white shadow-sm' : 'text-[#1D2362] hover:bg-[#E3F3FB]'
            }`}
          >
            Liquidación Diaria ({settlements.length})
          </button>
          <button
            onClick={() => setTab('domiciliarios')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === 'domiciliarios' ? 'bg-[#0095D9] text-white shadow-sm' : 'text-[#1D2362] hover:bg-[#E3F3FB]'
            }`}
          >
            Directorio de Domiciliarios ({drivers.length})
          </button>
        </div>

        <div className="text-xs text-[#1D2362]/75 font-medium tabular-nums">
          Límite: máx. 5 botellones por viaje · Alquiler moto vigente: {formatCOP(motoRateGlobal)}/día
        </div>
      </div>

      {/* TAB 1: SALIDAS Y RETORNOS */}
      {tab === 'viajes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {isJefe ? (
            <div className="lg:col-span-4 bg-[#E3F3FB] border border-[#9CD8F4] rounded-xl p-5 space-y-2 h-fit">
              <h3 className="text-sm font-semibold text-[#1D2362]">Salidas y Retornos (Solo Consulta)</h3>
              <p className="text-xs text-[#1D2362]/80 leading-relaxed">
                El Jefe visualiza las salidas, retornos y ventas de los domiciliarios; el despacho físico y la recepción de envases y dinero los registra el Administrador de turno.
              </p>
            </div>
          ) : (
          <form onSubmit={handleDispatch} className="lg:col-span-4 bg-white border border-[#9CD8F4] rounded-xl p-5 space-y-4 h-fit shadow-sm">
            <div className="flex items-center gap-2 pb-2 border-b border-[#DDF1FA]">
              <Truck className="w-4 h-4 text-[#0095D9]" />
              <h3 className="text-base font-semibold text-[#1D2362]">Registrar Salida (Viaje)</h3>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Domiciliario</label>
              <select
                required
                disabled={dayClosed}
                value={selectedDriverId}
                onChange={(e) => setSelectedDriverId(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value={0}>Seleccione domiciliario...</option>
                {drivers
                  .filter((d) => d.active)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.fullName} ({d.vehiclePlate || 'Sin placa'})
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Botellones llenos retirados (Máx. 5 por viaje)
              </label>
              <input
                type="number"
                min={0}
                max={5}
                disabled={dayClosed}
                value={botOut}
                onChange={(e) => setBotOut(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
              />
              {Number(botOut) > 5 && (
                <p className="mt-1 text-xs text-red-600 flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" /> Excede capacidad de 5 botellones por motocicleta.
                </p>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Hielo 3kg</label>
                <input
                  type="number"
                  min={0}
                  disabled={dayClosed}
                  value={hieloOut}
                  onChange={(e) => setHieloOut(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Pacas 24</label>
                <input
                  type="number"
                  min={0}
                  disabled={dayClosed}
                  value={pacasOut}
                  onChange={(e) => setPacasOut(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Bolsas 6L</label>
                <input
                  type="number"
                  min={0}
                  disabled={dayClosed}
                  value={bolsa6lOut}
                  onChange={(e) => setBolsa6lOut(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Observaciones / Ruta</label>
              <input
                type="text"
                disabled={dayClosed}
                value={dispatchNotes}
                onChange={(e) => setDispatchNotes(e.target.value)}
                placeholder="Ej. Ruta centro / pedido especial"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <button
              type="submit"
              disabled={dayClosed || !selectedDriverId || Number(botOut) > 5}
              className="w-full py-2.5 px-4 bg-[#0095D9] hover:bg-[#007BB8] disabled:opacity-50 text-white text-sm font-semibold rounded-lg flex items-center justify-center gap-2 shadow-sm"
            >
              <Plus className="w-4 h-4" />
              Registrar salida
            </button>
          </form>
          )}

          <div className="lg:col-span-8 space-y-4">
            {/* Return registration inline panel */}
            {!isJefe && returningDispatch && (
              <form onSubmit={handleReturnSubmit} className="bg-[#E3F3FB] border border-[#8CD6F4] rounded-xl p-5 space-y-4 shadow-sm">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-base font-semibold text-slate-900">
                      Registrar Retorno · {returningDispatch.driverName} (Viaje #{returningDispatch.tripNumber})
                    </h4>
                    <p className="text-xs text-slate-600 tabular-nums">
                      Retiró: {returningDispatch.botellonesOut} botellones · {returningDispatch.hieloOut} hielo · {returningDispatch.pacasOut} pacas · {returningDispatch.bolsas6lOut} bolsas 6L
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReturningDispatch(null)}
                    className="text-xs text-slate-600 hover:text-slate-900 underline"
                  >
                    Cancelar
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Botellones llenos NO vendidos</label>
                    <input
                      type="number"
                      min={0}
                      max={returningDispatch.botellonesOut}
                      value={retFullBot}
                      onChange={(e) => setRetFullBot(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Botellones NUEVOS vendidos</label>
                    <input
                      type="number"
                      min={0}
                      max={returningDispatch.botellonesOut}
                      value={retNewBotSold}
                      onChange={(e) => setRetNewBotSold(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Botellones vacíos devueltos</label>
                    <input
                      type="number"
                      min={0}
                      max={returningDispatch.botellonesOut}
                      value={retEmptyBot}
                      onChange={(e) => setRetEmptyBot(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Hielo 3kg NO vendido</label>
                    <input
                      type="number"
                      min={0}
                      max={returningDispatch.hieloOut}
                      value={retHielo}
                      onChange={(e) => setRetHielo(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Pacas NO vendidas</label>
                    <input
                      type="number"
                      min={0}
                      max={returningDispatch.pacasOut}
                      value={retPacas}
                      onChange={(e) => setRetPacas(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Bolsas 6L NO vendidas</label>
                    <input
                      type="number"
                      min={0}
                      max={returningDispatch.bolsas6lOut}
                      value={retBolsa6l}
                      onChange={(e) => setRetBolsa6l(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white tabular-nums"
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-3 items-end">
                  <div className="flex-1 w-full">
                    <label className="block text-xs font-medium text-slate-700 mb-1">Observaciones del retorno</label>
                    <input
                      type="text"
                      value={retNotes}
                      onChange={(e) => setRetNotes(e.target.value)}
                      placeholder="Estado de productos devueltos / novedades"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-[#0088C7] hover:bg-[#026AA1] text-white text-sm font-semibold rounded-lg whitespace-nowrap shadow-sm"
                  >
                    Confirmar retorno y calcular venta
                  </button>
                </div>
              </form>
            )}

            <div className="bg-white border border-[#9CD8F4] rounded-xl p-5 shadow-sm">
              <h3 className="text-base font-semibold text-[#1D2362] mb-3">Viajes Registrados ({businessDate})</h3>
              {dispatches.length === 0 ? (
                <p className="text-sm text-slate-500 py-8 text-center">No hay salidas registradas para esta jornada.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {dispatches.map((d) => (
                    <div key={d.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <div className="space-y-1">
                        <div className="text-sm font-semibold text-slate-900">
                          {d.driverName} · Viaje #{d.tripNumber}
                          <span className="ml-2 text-xs font-normal text-slate-500 tabular-nums">
                            {d.dispatchedAt.slice(11, 16)} · Registró: {d.recordedByName}
                          </span>
                        </div>
                        <div className="text-xs text-slate-600 tabular-nums">
                          Retiró: Bot={d.botellonesOut} · Hielo={d.hieloOut} · Pacas={d.pacasOut} · 6L={d.bolsas6lOut}
                        </div>
                        {d.returnRecord ? (
                          <div className="text-xs text-emerald-800 tabular-nums">
                            Retornó ({d.returnRecord.returnedAt.slice(11, 16)}): Vendidos [Bot. inter={d.returnRecord.botellonesExchangeSold}, Bot. nuevos={d.returnRecord.botellonesNewSold}, Hielo={d.returnRecord.hieloSold}, Pacas={d.returnRecord.pacasSold}, 6L={d.returnRecord.bolsas6lSold}] · Público: <strong>{formatCOP(d.returnRecord.publicTotal)}</strong> · Empresa: <strong>{formatCOP(d.returnRecord.companyTotal)}</strong> · Margen: <strong>{formatCOP(d.returnRecord.driverMargin)}</strong>
                          </div>
                        ) : (
                          <div className="text-xs text-amber-700 font-medium">En ruta (pendiente registrar retorno)</div>
                        )}
                      </div>

                      {!isJefe && !d.returnRecord && !dayClosed && (
                        <button
                          onClick={() => openReturnForm(d)}
                          className="px-3.5 py-2 text-xs font-semibold text-[#1D2362] bg-[#CBEBFB] border border-[#8CD6F4] rounded-lg hover:bg-[#B4E2F9] flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Registrar retorno
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: LIQUIDACIÓN DIARIA */}
      {tab === 'liquidacion' && (
        <div className="space-y-4">
          {settlements.map((s) => {
            const inp = cashInputs[s.driverId] || {
              cash: String(s.totalDueToCompany),
              moto: String(s.motoRentalFee),
              notes: '',
            };
            const motoVal = Number(inp.moto || 0);
            const totalWithMoto = s.totalCompanyProductsDue + motoVal;
            const diffPreview = totalWithMoto - Number(inp.cash || 0);

            return (
              <div key={s.driverId} className="bg-white border border-[#9CD8F4] rounded-xl p-5 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-[#DDF1FA]">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">
                      {s.driverName} · {s.vehiclePlate || 'Sin placa'}
                    </h3>
                    <p className="text-xs text-slate-500 tabular-nums">
                      Viajes: {s.tripsCount} · Retornos completados: {s.returnsCount} · Pendientes: {s.pendingReturnsCount}
                    </p>
                  </div>
                  <div className="text-xs font-medium">
                    {s.settled ? (
                      <span className="text-emerald-700">Liquidado por {s.settledByName}</span>
                    ) : s.tripsCount === 0 ? (
                      <span className="text-slate-400">Sin viajes hoy</span>
                    ) : (
                      <span className="text-amber-700">Pendiente de liquidación</span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 py-4 text-xs tabular-nums">
                  <div>
                    <div className="text-slate-500">Vendidos hoy</div>
                    <div className="mt-1 text-slate-900 font-medium">
                      Bot: {s.botellonesExchangeSold + s.botellonesNewSold} (N:{s.botellonesNewSold}) · H:{s.hieloSold} · P:{s.pacasSold} · 6L:{s.bolsas6lSold}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Venta al público</div>
                    <div className="mt-1 text-sm font-bold text-slate-900">{formatCOP(s.totalPublicSales)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Productos empresa (pref.)</div>
                    <div className="mt-1 text-sm font-bold text-slate-900">{formatCOP(s.totalCompanyProductsDue)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Ganancia domiciliario</div>
                    <div className="mt-1 text-sm font-bold text-emerald-700">{formatCOP(s.driverGrossMargin)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Alquiler moto (separado)</div>
                    <div className="mt-1 text-sm font-bold text-slate-900">{formatCOP(motoVal)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Total a entregar empresa</div>
                    <div className="mt-1 text-sm font-bold text-[#1D2362]">{formatCOP(totalWithMoto)}</div>
                  </div>
                </div>

                {s.tripsCount > 0 && isJefe && (
                  <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs tabular-nums">
                    <div className="text-slate-600">
                      Efectivo entregado por domiciliario:{' '}
                      <strong className="text-slate-900">{formatCOP(s.cashDelivered)}</strong>
                      {s.notes ? ` · ${s.notes}` : ''}
                    </div>
                    <div className="text-slate-600">
                      Saldo pendiente:{' '}
                      <strong className={s.pendingDifference === 0 ? 'text-emerald-700' : 'text-amber-700'}>
                        {formatCOP(s.pendingDifference)}
                      </strong>
                    </div>
                  </div>
                )}

                {s.tripsCount > 0 && !isJefe && (
                  <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-600 mb-1">Alquiler moto (COP)</label>
                      <input
                        type="number"
                        min={0}
                        disabled={dayClosed}
                        value={inp.moto}
                        onChange={(e) =>
                          setCashInputs({ ...cashInputs, [s.driverId]: { ...inp, moto: e.target.value } })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-xs font-medium text-slate-600 mb-1">Efectivo recibido del domiciliario</label>
                      <input
                        type="number"
                        min={0}
                        disabled={dayClosed}
                        value={inp.cash}
                        onChange={(e) =>
                          setCashInputs({ ...cashInputs, [s.driverId]: { ...inp, cash: e.target.value } })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Observación · Saldo pendiente:{' '}
                        <strong className={diffPreview === 0 ? 'text-emerald-700' : 'text-amber-700'}>
                          {formatCOP(diffPreview)}
                        </strong>
                      </label>
                      <input
                        type="text"
                        disabled={dayClosed}
                        value={inp.notes}
                        onChange={(e) =>
                          setCashInputs({ ...cashInputs, [s.driverId]: { ...inp, notes: e.target.value } })
                        }
                        placeholder="Ej. Entregó completo al cierre"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div className="sm:col-span-3 flex justify-end">
                      <button
                        type="button"
                        disabled={dayClosed || s.pendingReturnsCount > 0}
                        onClick={() => handleSettleDriver(s.driverId)}
                        className="w-full sm:w-auto px-4 py-2 text-xs font-semibold text-white bg-[#0095D9] hover:bg-[#007BB8] disabled:opacity-50 rounded-lg whitespace-nowrap shadow-sm"
                      >
                        {s.settled ? 'Actualizar liquidación' : 'Guardar liquidación'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 3: DIRECTORIO DE DOMICILIARIOS */}
      {tab === 'domiciliarios' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleCreateDriver} className="lg:col-span-4 bg-white border border-[#9CD8F4] rounded-xl p-5 space-y-4 h-fit shadow-sm">
            <div className="flex items-center gap-2 pb-2 border-b border-[#DDF1FA]">
              <UserPlus className="w-4 h-4 text-[#0095D9]" />
              <h3 className="text-base font-semibold text-[#1D2362]">Nuevo Domiciliario</h3>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nombre completo</label>
              <input
                type="text"
                required
                value={newDriverName}
                onChange={(e) => setNewDriverName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Cédula</label>
                <input
                  type="text"
                  value={newDriverDoc}
                  onChange={(e) => setNewDriverDoc(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Teléfono</label>
                <input
                  type="text"
                  value={newDriverPhone}
                  onChange={(e) => setNewDriverPhone(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Placa motocicleta</label>
                <input
                  type="text"
                  value={newDriverPlate}
                  onChange={(e) => setNewDriverPlate(e.target.value)}
                  placeholder="ABC-12D"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Alquiler moto (opcional)</label>
                <input
                  type="number"
                  min={0}
                  value={newDriverMoto}
                  onChange={(e) => setNewDriverMoto(e.target.value)}
                  placeholder={`${motoRateGlobal}`}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-2.5 px-4 bg-[#0095D9] hover:bg-[#007BB8] text-white text-sm font-semibold rounded-lg shadow-sm"
            >
              Registrar domiciliario
            </button>
          </form>

          <div className="lg:col-span-8 bg-white border border-[#9CD8F4] rounded-xl p-5 shadow-sm">
            <h3 className="text-base font-semibold text-[#1D2362] mb-3">Domiciliarios Registrados</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-[#E3F3FB] border-b border-[#9CD8F4] text-xs text-[#1D2362]">
                    <th className="py-2 px-2 text-left font-semibold">Nombre</th>
                    <th className="py-2 text-left font-semibold">Documento / Tel.</th>
                    <th className="py-2 text-left font-semibold">Placa</th>
                    <th className="py-2 text-right font-semibold">Tarifa Moto</th>
                    <th className="py-2 pr-2 text-right font-semibold">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {drivers.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-50">
                      <td className="py-2.5 font-medium text-slate-900">{d.fullName}</td>
                      <td className="py-2.5 text-xs text-slate-600 tabular-nums">
                        {d.documentNumber || '—'} · {d.phone || '—'}
                      </td>
                      <td className="py-2.5 font-mono text-xs text-slate-700">{d.vehiclePlate || '—'}</td>
                      <td className="py-2.5 text-right tabular-nums text-slate-700">
                        {formatCOP(d.motoRentalRate ?? motoRateGlobal)}
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          onClick={() => toggleDriverActive(d)}
                          className={`text-xs font-medium underline ${
                            d.active ? 'text-emerald-700' : 'text-slate-400'
                          }`}
                        >
                          {d.active ? 'Activo (Desactivar)' : 'Inactivo (Activar)'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
