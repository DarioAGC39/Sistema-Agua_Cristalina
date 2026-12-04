import React, { useEffect, useState } from 'react';
import { Beaker, CheckCircle2, ClipboardList, PackageCheck } from 'lucide-react';
import { api } from '../lib/api';
import type { AuthUser, ChemicalStatus, SupplyRequest } from '../types';

interface MaterialsViewProps {
  user: AuthUser;
  businessDate: string;
}

const SUPPLY_SUGGESTIONS = [
  'Paquetes de bolsas para hielo 3 kg',
  'Rollos para máquina de bolsitas pequeñas',
  'Paquetes de bolsas para empacar pacas',
  'Bolsas para agua de 6 litros',
  'Jabón en barra para lavar botellones',
  'Tapas para botellones',
  'Bandas de seguridad',
  'Polímero (tratamiento agua)',
  'Sulfato de aluminio (tratamiento agua)',
  'Dióxido de cloro (tratamiento agua)',
];

export const MaterialsView: React.FC<MaterialsViewProps> = ({ user, businessDate }) => {
  const isJefe = user.role === 'jefe';
  const isOperario = user.role === 'operario';
  const isAdminOrJefe = isJefe || user.role === 'admin_semana' || user.role === 'admin_domingo';
  const [dayClosed, setDayClosed] = useState(false);
  const [chemicals, setChemicals] = useState<ChemicalStatus[]>([]);
  const [supplyRequests, setSupplyRequests] = useState<SupplyRequest[]>([]);
  const [bandasPrev, setBandasPrev] = useState('0');
  const [bandasRecBoss, setBandasRecBoss] = useState('0');
  const [bandasDelivEmp, setBandasDelivEmp] = useState('0');
  const [bandasFinal, setBandasFinal] = useState('0');
  const [tapasPrev, setTapasPrev] = useState('0');
  const [tapasEntered, setTapasEntered] = useState('0');
  const [verifiedEmp, setVerifiedEmp] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Supply request form
  const [reqCategory, setReqCategory] = useState<'empaque' | 'sellado' | 'limpieza' | 'quimico'>('empaque');
  const [reqItem, setReqItem] = useState(SUPPLY_SUGGESTIONS[0]);
  const [reqQtyNote, setReqQtyNote] = useState('');
  const [reqUrgency, setReqUrgency] = useState<'normal' | 'urgente'>('normal');
  const [reqNotes, setReqNotes] = useState('');
  const [savingReq, setSavingReq] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, reqRes] = await Promise.all([api.getMaterials(businessDate), api.getSupplyRequests()]);
      setDayClosed(res.dayClosed);
      setChemicals(res.chemicals);
      setSupplyRequests(reqRes.requests);
      setBandasPrev(String(res.record.bandasPreviousEmployees));
      setBandasRecBoss(String(res.record.bandasReceivedFromBoss));
      setBandasDelivEmp(String(res.record.bandasDeliveredToEmployees));
      setBandasFinal(String(res.record.bandasFinalAvailable));
      setTapasPrev(String(res.record.tapasPrevious));
      setTapasEntered(String(res.record.tapasEntered));
      setVerifiedEmp(res.record.verifiedWithEmployees || (user.role === 'operario' ? user.fullName : ''));
      setNotes(res.record.notes || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar control de materiales.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [businessDate]);

  const bandasUsed = Number(bandasPrev || 0) + Number(bandasDelivEmp || 0) - Number(bandasFinal || 0);
  const tapasUsed = bandasUsed;
  const tapasFinal = Number(tapasPrev || 0) + Number(tapasEntered || 0) - tapasUsed;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await api.saveMaterials({
        businessDate,
        bandasPreviousEmployees: Number(bandasPrev || 0),
        bandasReceivedFromBoss: isAdminOrJefe ? Number(bandasRecBoss || 0) : 0,
        bandasDeliveredToEmployees: Number(bandasDelivEmp || 0),
        bandasFinalAvailable: Number(bandasFinal || 0),
        tapasPrevious: Number(tapasPrev || 0),
        tapasEntered: Number(tapasEntered || 0),
        verifiedWithEmployees: verifiedEmp,
        notes,
      });
      setSuccessMsg(
        isOperario
          ? `Control guardado: ${res.bandasUsed} bandas usadas (= ${res.tapasUsed} tapas utilizadas). Tapas finales: ${res.tapasFinal}.`
          : `Control de bandas guardado: ${res.bandasUsed} bandas utilizadas.`
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar control.');
    }
  };

  const handleChemChange = async (code: string, status: string) => {
    setError(null);
    setSuccessMsg(null);
    try {
      await api.updateChemicalStatus(code, { status, notes: '' });
      setSuccessMsg('Estado de químico actualizado con fecha y responsable.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar estado del químico.');
    }
  };

  const handleCreateSupplyRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setSavingReq(true);
    try {
      await api.createSupplyRequest({
        businessDate,
        category: reqCategory,
        itemName: reqItem,
        quantityNote: reqQtyNote,
        urgency: reqUrgency,
        notes: reqNotes,
      });
      setReqQtyNote('');
      setReqNotes('');
      setSuccessMsg(
        isAdminOrJefe
          ? 'Solicitud de reposición enviada al Jefe para compra.'
          : 'Solicitud registrada para el Administrador y escalamiento al Jefe.'
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al enviar solicitud de insumo.');
    } finally {
      setSavingReq(false);
    }
  };

  const handleUpdateSupplyRequest = async (id: number, status: 'solicitado_al_jefe' | 'comprado_atendido') => {
    setError(null);
    setSuccessMsg(null);
    try {
      await api.updateSupplyRequest(id, { status });
      setSuccessMsg(
        status === 'solicitado_al_jefe'
          ? 'Solicitud escalada al Jefe para compra.'
          : 'Solicitud marcada como comprada / atendida.'
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar la solicitud.');
    }
  };

  if (loading) {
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form onSubmit={handleSave} className="lg:col-span-8 bg-white border border-[#9CD8F4] rounded-xl p-5 sm:p-6 space-y-5 shadow-sm">
          <div className="flex items-center gap-2 pb-3 border-b border-[#DDF1FA]">
            <PackageCheck className="w-4 h-4 text-[#0095D9]" />
            <div>
              <h2 className="text-lg font-semibold text-[#1D2362]">
                {isOperario ? 'Control Diario de Bandas de Seguridad y Tapas' : 'Control Diario de Bandas de Seguridad'}
              </h2>
              <p className="text-xs text-[#1D2362]/70">
                Cada banda utilizada corresponde a una tapa utilizada (botellones sellados, no necesariamente vendidos).
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Bandas de Seguridad</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isAdminOrJefe
                    ? 'Únicamente el Administrador recibe paquetes de bandas del Jefe; el empleado recibe bandas solo del Administrador.'
                    : 'El empleado recibe bandas de seguridad únicamente del Administrador.'}
                </p>
              </div>
              {isJefe ? (
                <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs tabular-nums">
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Bandas anteriores (con empleados):</span>
                    <strong className="text-slate-900 text-sm">{bandasPrev}</strong>
                  </div>
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Recibidas del Jefe por Administrador:</span>
                    <strong className="text-slate-900 text-sm">{bandasRecBoss}</strong>
                  </div>
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Entregadas por Administrador a empleados:</span>
                    <strong className="text-slate-900 text-sm">{bandasDelivEmp}</strong>
                  </div>
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Bandas finales disponibles al cierre:</span>
                    <strong className="text-slate-900 text-sm">{bandasFinal}</strong>
                  </div>
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Bandas anteriores en planta (con empleados)</label>
                    <input
                      type="number"
                      min={0}
                      disabled={dayClosed}
                      value={bandasPrev}
                      onChange={(e) => setBandasPrev(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                    />
                  </div>
                  {isAdminOrJefe && (
                    <div>
                      <label className="block text-xs text-slate-600 mb-1">
                        Paquetes/unidades recibidas del Jefe por el Administrador
                      </label>
                      <input
                        type="number"
                        min={0}
                        disabled={dayClosed}
                        value={bandasRecBoss}
                        onChange={(e) => setBandasRecBoss(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">
                      {isAdminOrJefe
                        ? 'Bandas entregadas por el Administrador al empleado hoy'
                        : 'Bandas recibidas del Administrador hoy'}
                    </label>
                    <input
                      type="number"
                      min={0}
                      disabled={dayClosed}
                      value={bandasDelivEmp}
                      onChange={(e) => setBandasDelivEmp(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Bandas finales disponibles con empleados al cierre</label>
                    <input
                      type="number"
                      min={0}
                      disabled={dayClosed}
                      value={bandasFinal}
                      onChange={(e) => setBandasFinal(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                    />
                  </div>
                </>
              )}
              <div className="p-3 bg-[#E3F3FB] border border-[#9CD8F4] rounded-lg flex justify-between text-xs tabular-nums">
                <span className="text-[#1D2362]">Bandas utilizadas calculadas:</span>
                <strong className={bandasUsed < 0 ? 'text-red-700' : 'text-[#1D2362]'}>{bandasUsed}</strong>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Tapas de Botellón</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isOperario
                    ? 'Registro y conteo exclusivo de empleados de planta.'
                    : 'El administrador no registra ni cuenta tapas; este control lo realizan únicamente los empleados de planta.'}
                </p>
              </div>
              {isOperario ? (
                <>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Tapas anteriores</label>
                    <input
                      type="number"
                      min={0}
                      disabled={dayClosed}
                      value={tapasPrev}
                      onChange={(e) => setTapasPrev(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Tapas ingresadas en la jornada</label>
                    <input
                      type="number"
                      min={0}
                      disabled={dayClosed}
                      value={tapasEntered}
                      onChange={(e) => setTapasEntered(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                    />
                  </div>
                </>
              ) : (
                <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs tabular-nums">
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Tapas anteriores (registro empleados):</span>
                    <strong className="text-slate-900 text-sm">{tapasPrev}</strong>
                  </div>
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Tapas ingresadas en la jornada (empleados):</span>
                    <strong className="text-slate-900 text-sm">{tapasEntered}</strong>
                  </div>
                </div>
              )}
              <div className="p-3 bg-[#E3F3FB] border border-[#9CD8F4] rounded-lg flex justify-between text-xs tabular-nums">
                <span className="text-[#1D2362]">Tapas utilizadas (= bandas utilizadas):</span>
                <strong className="text-[#1D2362]">{tapasUsed}</strong>
              </div>
              <div className="p-3 bg-gradient-to-r from-[#0088C7] to-[#2BB0E8] text-white rounded-lg flex justify-between text-sm tabular-nums shadow-sm">
                <span className="text-[#E3F3FB] font-medium">Tapas finales disponibles:</span>
                <strong className={tapasFinal < 0 ? 'text-amber-200' : 'text-white'}>
                  {!isOperario && tapasFinal < 0 ? 'Pendiente conteo empleados' : tapasFinal}
                </strong>
              </div>
            </div>
          </div>

          {isJefe ? (
            <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-slate-500">Verificado por empleados: </span>
                <strong className="text-slate-800">{verifiedEmp || 'Sin registro'}</strong>
              </div>
              <div>
                <span className="text-slate-500">Observaciones: </span>
                <span className="text-slate-700">{notes || '—'}</span>
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Empleados que verificaron al cierre</label>
                  <input
                    type="text"
                    disabled={dayClosed}
                    value={verifiedEmp}
                    onChange={(e) => setVerifiedEmp(e.target.value)}
                    placeholder="Nombres de empleados"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Observaciones</label>
                  <input
                    type="text"
                    disabled={dayClosed}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Novedades de sellado"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={dayClosed || bandasUsed < 0 || (isOperario && tapasFinal < 0)}
                  className="px-5 py-2.5 bg-[#0095D9] hover:bg-[#007BB8] disabled:opacity-50 text-white text-sm font-semibold rounded-lg shadow-sm"
                >
                  {isOperario ? 'Guardar verificación de tapas y bandas' : 'Guardar control de bandas'}
                </button>
              </div>
            </>
          )}
        </form>

        {/* Chemical Statuses */}
        <div className="lg:col-span-4 bg-white border border-[#9CD8F4] rounded-xl p-5 space-y-4 h-fit shadow-sm">
          <div className="flex items-center gap-2 pb-2 border-b border-[#DDF1FA]">
            <Beaker className="w-4 h-4 text-[#0095D9]" />
            <div>
              <h3 className="text-base font-semibold text-[#1D2362]">Químicos de Tratamiento</h3>
              <p className="text-xs text-[#1D2362]/70">Estado cualitativo sin conteo por gramo</p>
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {chemicals.map((c) => (
              <div key={c.code} className="py-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-slate-900">{c.name}</span>
                  <span
                    className={`text-xs font-semibold ${
                      c.status === 'disponible'
                        ? 'text-emerald-700'
                        : c.status === 'por_agotarse'
                        ? 'text-amber-700'
                        : 'text-red-700'
                    }`}
                  >
                    {c.status === 'disponible'
                      ? 'Disponible'
                      : c.status === 'por_agotarse'
                      ? 'Por agotarse'
                      : 'Agotado'}
                  </span>
                </div>
                {!isJefe && (
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['disponible', 'por_agotarse', 'agotado'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => handleChemChange(c.code, st)}
                        className={`py-1.5 px-2 text-xs font-medium rounded-md border transition-colors ${
                          c.status === st
                            ? 'bg-[#CBEBFB] border-[#0095D9] text-[#1D2362] font-semibold'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-[#E3F3FB]'
                        }`}
                      >
                        {st === 'disponible' ? 'Disponible' : st === 'por_agotarse' ? 'Por agotarse' : 'Agotado'}
                      </button>
                    ))}
                  </div>
                )}
                <div className="text-xs text-slate-400 tabular-nums">
                  Actualizado por {c.updatedByName} {c.updatedAt ? `· ${c.updatedAt.slice(0, 16)}` : ''}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Supply / Packaging Replenishment Requests (Section 10.2 & 10.4) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {!isJefe && (
        <form onSubmit={handleCreateSupplyRequest} className="lg:col-span-4 bg-white border border-[#9CD8F4] rounded-xl p-5 space-y-4 h-fit shadow-sm">
          <div className="flex items-center gap-2 pb-2 border-b border-[#DDF1FA]">
            <ClipboardList className="w-4 h-4 text-[#0095D9]" />
            <div>
              <h3 className="text-base font-semibold text-[#1D2362]">Solicitar Reposición de Insumos</h3>
              <p className="text-xs text-[#1D2362]/70">Operarios solicitan al Administrador y Jefe para compra</p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Categoría</label>
            <select
              value={reqCategory}
              onChange={(e) => setReqCategory(e.target.value as 'empaque' | 'sellado' | 'limpieza' | 'quimico')}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="empaque">Material de empaque (bolsas / rollos)</option>
              <option value="sellado">Tapas y bandas de seguridad</option>
              <option value="limpieza">Jabón y limpieza de planta</option>
              <option value="quimico">Químicos de tratamiento</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Material o insumo</label>
            <select
              value={reqItem}
              onChange={(e) => setReqItem(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              {SUPPLY_SUGGESTIONS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Cantidad estimada</label>
              <input
                type="text"
                value={reqQtyNote}
                onChange={(e) => setReqQtyNote(e.target.value)}
                placeholder="Ej. 5 paquetes"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Prioridad</label>
              <select
                value={reqUrgency}
                onChange={(e) => setReqUrgency(e.target.value as 'normal' | 'urgente')}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="normal">Normal</option>
                <option value="urgente">Urgente</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Observaciones</label>
            <input
              type="text"
              value={reqNotes}
              onChange={(e) => setReqNotes(e.target.value)}
              placeholder="Ej. Stock bajo para turno de mañana"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <button
            type="submit"
            disabled={savingReq}
            className="w-full py-2.5 px-4 bg-[#0095D9] hover:bg-[#007BB8] disabled:opacity-50 text-white text-sm font-semibold rounded-lg shadow-sm"
          >
            {savingReq ? 'Enviando...' : 'Enviar solicitud de reposición'}
          </button>
        </form>
        )}

        <div className={`${isJefe ? 'lg:col-span-12' : 'lg:col-span-8'} bg-white border border-[#9CD8F4] rounded-xl p-5 shadow-sm`}>
          <h3 className="text-base font-semibold text-[#1D2362] mb-3">
            Solicitudes de Empaques y Químicos (Planta → Admin → Jefe)
          </h3>
          {supplyRequests.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">No hay solicitudes de reposición registradas.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-[#E3F3FB] border-b border-[#9CD8F4] text-xs text-[#1D2362]">
                    <th className="py-2 px-2 text-left font-semibold">Fecha</th>
                    <th className="py-2 text-left font-semibold">Insumo</th>
                    <th className="py-2 text-left font-semibold">Solicitó</th>
                    <th className="py-2 text-left font-semibold">Estado</th>
                    <th className="py-2 pr-2 text-right font-semibold">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {supplyRequests.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-2 text-xs text-slate-500 tabular-nums whitespace-nowrap">{r.businessDate}</td>
                      <td className="py-2.5">
                        <div className="font-medium text-slate-900">
                          {r.itemName}
                          {r.quantityNote ? <span className="text-slate-500 font-normal"> · {r.quantityNote}</span> : null}
                        </div>
                        <div className="text-xs text-slate-500">
                          {r.urgency === 'urgente' ? <strong className="text-red-700">Urgente</strong> : 'Prioridad normal'}
                          {r.notes ? ` · ${r.notes}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 text-xs text-slate-600">{r.requestedByName}</td>
                      <td className="py-2.5 text-xs font-medium">
                        {r.status === 'solicitado_operario' ? (
                          <span className="text-amber-700">Pendiente revisión Admin</span>
                        ) : r.status === 'solicitado_al_jefe' ? (
                          <span className="text-sky-700">
                            Solicitado al Jefe {r.forwardedByName ? `(${r.forwardedByName})` : ''}
                          </span>
                        ) : (
                          <span className="text-emerald-700">
                            Comprado / Atendido {r.resolvedByName ? `(${r.resolvedByName})` : ''}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-2 text-right whitespace-nowrap">
                        {isAdminOrJefe && r.status === 'solicitado_operario' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateSupplyRequest(r.id, 'solicitado_al_jefe')}
                            className="px-2.5 py-1 text-xs font-semibold text-[#1D2362] bg-[#CBEBFB] hover:bg-[#9CD8F4] rounded-md mr-1"
                          >
                            Solicitar al Jefe
                          </button>
                        )}
                        {isJefe && r.status !== 'comprado_atendido' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateSupplyRequest(r.id, 'comprado_atendido')}
                            className="px-2.5 py-1 text-xs font-semibold text-white bg-[#0088C7] hover:bg-[#026AA1] rounded-md"
                          >
                            Marcar comprado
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
    </div>
  );
};
