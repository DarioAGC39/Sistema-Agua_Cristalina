import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Clock, Lock, RefreshCw } from 'lucide-react';
import { api } from '../lib/api';
import type { AuthUser } from '../types';
import { formatCOP } from '../types';
import type { NavSection } from './Layout';

interface DashboardViewProps {
  user: AuthUser;
  businessDate: string;
  onNavigate: (section: NavSection) => void;
}

const MOVEMENT_LABELS: Record<string, string> = {
  entrada_empleados: 'Entrada de empleados',
  venta_directa: 'Venta directa',
  salida_domiciliario: 'Salida domiciliario',
  retorno_domiciliario: 'Retorno domiciliario',
  ajuste_autorizado: 'Ajuste autorizado',
};

export const DashboardView: React.FC<DashboardViewProps> = ({ user, businessDate, onNavigate }) => {
  const [data, setData] = useState<Awaited<ReturnType<typeof api.getDashboard>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDashboard(businessDate);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar el panel.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [businessDate]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-28 bg-white border border-sky-200 rounded-xl animate-pulse p-5" />
          ))}
        </div>
        <div className="h-64 bg-white border border-sky-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bg-white border border-red-200 rounded-xl p-6 text-sm text-red-700">
        {error || 'No se pudo cargar la información.'}
      </div>
    );
  }

  const isJefe = user.role === 'jefe';
  const isOperario = user.role === 'operario';
  const commercialProducts = data.products.filter((p) => p.hasCommercialInventory);

  if (isOperario) {
    const op = data.operarioSummary;
    const confirmedCounts = op?.physicalCounts.filter((c) => c.status === 'confirmado').length ?? 0;
    const revisionCounts = op?.physicalCounts.filter((c) => c.status === 'en_revision').length ?? 0;
    const alertChems = op?.chemicals.filter((c) => c.status !== 'disponible') ?? [];

    return (
      <div className="space-y-6">
        {/* Operario Plant Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-gradient-to-r from-[#0088C7] via-[#0095D9] to-[#34B4E8] text-white rounded-xl p-5 sm:p-6 shadow-sm">
          <div>
            <h2 className="text-xl font-bold text-white">Panel Operativo de Planta</h2>
            <p className="text-sm text-[#E3F3FB] mt-1 tabular-nums flex items-center gap-2">
              <span>Jornada {data.businessDate}</span>
              <span aria-hidden="true">·</span>
              {data.dayClosed ? (
                <span className="text-emerald-100 font-medium inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Cierre diario confirmado
                </span>
              ) : (
                <span className="text-[#E3F3FB] font-medium inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" /> Uso recomendado al cierre por protocolo de higiene
                </span>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={load}
              className="px-3 py-2 text-xs font-medium text-white bg-white/15 border border-white/30 rounded-lg hover:bg-white/25 flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Actualizar
            </button>
            <button
              onClick={() => onNavigate('inventory')}
              className="px-4 py-2 text-xs font-semibold text-[#007BB8] bg-white hover:bg-[#E3F3FB] rounded-lg flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              Ir a Conteo Físico
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Hygiene & Responsibilities Reminder */}
        <div className="bg-[#CBEBFB]/70 border border-[#8CD6F4] rounded-xl p-4 text-xs text-[#1D2362] leading-relaxed">
          <strong>Protocolo de Planta (Norma de Higiene):</strong> Durante la jornada de llenado y empaque no se manipulan dispositivos. Al finalizar el día, participe con el administrador en el conteo físico de cierre, registre el control de tapas/bandas, actualice el estado de químicos y solicite reposición de bolsas o insumos si hace falta.
        </div>

        {/* 4 Operational Plant KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {commercialProducts.map((p, idx) => {
            const entryToday = data.entriesToday.find((e) => e.productCode === p.code)?.qty ?? 0;
            return (
              <div
                key={p.code}
                className={
                  idx === 1
                    ? 'bg-[#CBEBFB] border border-[#8CD6F4] rounded-xl p-5'
                    : 'bg-white border border-[#9CD8F4] rounded-xl p-5'
                }
              >
                <div className="text-xs font-medium text-[#007BB8]">{p.name}</div>
                <div className="mt-2 text-2xl font-bold text-[#1D2362] tabular-nums">
                  {p.currentStock} <span className="text-sm font-medium text-slate-500">{p.unitLabel}s</span>
                </div>
                <div className="mt-1 text-xs text-slate-600 tabular-nums">
                  Ingresos a comercial hoy: <strong className="text-emerald-700">+{entryToday}</strong>
                </div>
              </div>
            );
          })}

          <div className="bg-gradient-to-br from-[#0088C7] to-[#2BB0E8] text-white rounded-xl p-5 shadow-sm">
            <div className="text-xs font-medium text-[#E3F3FB]">Conteo Físico y Tapas/Bandas</div>
            <div className="mt-2 text-2xl font-bold text-white tabular-nums">
              {confirmedCounts}/3 <span className="text-sm font-normal text-[#E3F3FB]">confirmados</span>
            </div>
            <div className="mt-1 text-xs text-[#E3F3FB] tabular-nums">
              En revisión: {revisionCounts} · Solicitudes insumos activas: {op?.pendingSupplyRequestsCount ?? 0}
            </div>
          </div>
        </div>

        {/* Operational Modules Quick Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-sky-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 bg-sky-50 border-b border-sky-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-sky-950">Estado del Conteo Físico Conjunto</h3>
                <p className="text-xs text-sky-700">Verificación al cierre junto al administrador</p>
              </div>
              <button
                onClick={() => onNavigate('inventory')}
                className="text-xs font-semibold text-sky-700 hover:text-sky-900 whitespace-nowrap"
              >
                Abrir conteo
              </button>
            </div>
            <div className="p-5 divide-y divide-slate-100">
              {commercialProducts.map((p) => {
                const count = op?.physicalCounts.find((c) => c.productCode === p.code);
                return (
                  <div key={p.code} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium text-slate-900">{p.name}</div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        Sistema: {p.currentStock} · Físico registrado: {count ? count.physicalStock : 'Pendiente'}
                      </div>
                    </div>
                    <div className="text-xs font-semibold shrink-0">
                      {count?.status === 'confirmado' ? (
                        <span className="text-emerald-700">Confirmado</span>
                      ) : count?.status === 'en_revision' ? (
                        <span className="text-amber-700">En revisión</span>
                      ) : (
                        <span className="text-slate-400">Pendiente</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-white border border-sky-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 bg-sky-50 border-b border-sky-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-sky-950">Tapas, Bandas, Químicos e Insumos</h3>
                <p className="text-xs text-sky-700">Control de sellado, tratamiento y reposición de empaques</p>
              </div>
              <button
                onClick={() => onNavigate('materials')}
                className="text-xs font-semibold text-sky-700 hover:text-sky-900 whitespace-nowrap"
              >
                Gestionar planta
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="p-3 rounded-lg bg-[#E3F3FB] border border-[#9CD8F4]">
                  <div className="text-xs text-[#007BB8]">Bandas usadas</div>
                  <div className="text-lg font-bold text-[#1D2362] tabular-nums">
                    {op?.materials ? op.materials.bandasUsed : '—'}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#E3F3FB] border border-[#9CD8F4]">
                  <div className="text-xs text-[#007BB8]">Tapas finales</div>
                  <div className="text-lg font-bold text-[#1D2362] tabular-nums">
                    {op?.materials ? op.materials.tapasFinal : '—'}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#E3F3FB] border border-[#9CD8F4]">
                  <div className="text-xs text-[#007BB8]">Alertas químicos</div>
                  <div className={`text-lg font-bold tabular-nums ${alertChems.length > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                    {alertChems.length}
                  </div>
                </div>
              </div>

              <div className="divide-y divide-slate-100 text-xs">
                {(op?.chemicals ?? []).map((c) => (
                  <div key={c.code} className="py-2 flex items-center justify-between">
                    <span className="font-medium text-slate-800">{c.name}</span>
                    <span
                      className={`font-semibold ${
                        c.status === 'disponible'
                          ? 'text-emerald-700'
                          : c.status === 'por_agotarse'
                          ? 'text-amber-700'
                          : 'text-red-700'
                      }`}
                    >
                      {c.status === 'disponible' ? 'Disponible' : c.status === 'por_agotarse' ? 'Por agotarse' : 'Agotado'}
                    </span>
                  </div>
                ))}
              </div>

              {op?.linkedEmployee && (
                <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                  <span className="text-slate-600">
                    Ficha vinculada: <strong>{op.linkedEmployee.fullName}</strong>
                  </span>
                  <button
                    onClick={() => onNavigate('finance')}
                    className="font-semibold text-[#007BB8] hover:underline"
                  >
                    Consultar mis anticipos
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const totalTodayOperationalSales = data.todayDirectSales.total + data.todayDrivers.companyProductsTotal;

  return (
    <div className="space-y-6">
      {/* Soft Sky-Cyan Operational Header Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-gradient-to-r from-[#0088C7] via-[#0095D9] to-[#34B4E8] text-white rounded-xl p-5 sm:p-6 shadow-sm">
        <div>
          <h2 className="text-xl font-bold text-white">
            {isJefe ? 'Resumen Ejecutivo y Operativo' : 'Panel Operativo de Jornada'}
          </h2>
          <p className="text-sm text-[#E3F3FB] mt-1 tabular-nums flex items-center gap-2">
            <span>Jornada {data.businessDate}</span>
            <span aria-hidden="true">·</span>
            {data.dayClosed ? (
              <span className="text-emerald-100 font-medium inline-flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> Cierre diario confirmado
              </span>
            ) : (
              <span className="text-[#E3F3FB] font-medium inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" /> Jornada abierta en operación
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={load}
            className="px-3 py-2 text-xs font-medium text-white bg-white/15 border border-white/30 rounded-lg hover:bg-white/25 flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Actualizar
          </button>
          <button
            onClick={() => onNavigate('closing')}
            className="px-4 py-2 text-xs font-semibold text-[#007BB8] bg-white hover:bg-[#E3F3FB] rounded-lg flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            Ir a Cierre Diario
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Balanced Navy / Cyan / Celeste / White KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#9CD8F4] rounded-xl p-5">
          <div className="text-xs font-medium text-[#0095D9]">Ventas Directas Admin (Hoy)</div>
          <div className="mt-2 text-2xl font-bold text-[#1D2362] tabular-nums">
            {formatCOP(data.todayDirectSales.total)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Botellones: {data.todayDirectSales.botellones} · Hielo: {data.todayDirectSales.hielo} · 6L: {data.todayDirectSales.bolsas6l}
          </div>
        </div>

        <div className="bg-[#CBEBFB] border border-[#8CD6F4] rounded-xl p-5">
          <div className="text-xs font-medium text-[#1D2362]">Domiciliarios Empresa (Hoy)</div>
          <div className="mt-2 text-2xl font-bold text-[#1D2362] tabular-nums">
            {formatCOP(data.todayDrivers.companyProductsTotal)}
          </div>
          <div className="mt-1 text-xs text-[#223B7A] tabular-nums">
            Viajes: {data.todayDrivers.activeTripsCount} · Por retornar: {data.todayDrivers.pendingReturnsCount} · Moto: {formatCOP(data.todayDrivers.motoRentalTotal)}
          </div>
        </div>

        <div className="bg-gradient-to-br from-[#0088C7] to-[#2BB0E8] text-white rounded-xl p-5 shadow-sm">
          <div className="text-xs font-medium text-[#E3F3FB]">Ingreso Operativo Día</div>
          <div className="mt-2 text-2xl font-bold text-white tabular-nums">
            {formatCOP(totalTodayOperationalSales)}
          </div>
          <div className="mt-1 text-xs text-[#E3F3FB] tabular-nums">
            Margen domiciliarios: {formatCOP(data.todayDrivers.driverMarginTotal)}
          </div>
        </div>

        <div className="bg-white border border-[#9CD8F4] rounded-xl p-5">
          <div className="text-xs font-medium text-[#0095D9]">Caja Diaria Esperada</div>
          <div className="mt-2 text-2xl font-bold text-[#1D2362] tabular-nums">
            {formatCOP(data.cashSummary.expectedCash)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Base: {formatCOP(data.cashSummary.openingBase)} · Estado: {data.cashSummary.status === 'cerrada' ? 'Cerrada' : 'Abierta'}
          </div>
        </div>
      </div>

      {/* JEFE PRIVATE FINANCIAL SECTION — Soft Cerulean Azure surface */}
      {isJefe && data.bossPrivateFinance && (
        <div className="bg-gradient-to-br from-[#126CA8] via-[#0088C7] to-[#0095D9] text-white rounded-xl p-5 sm:p-6 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-4 border-b border-white/20">
            <div>
              <h3 className="text-base font-semibold text-white flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#CBEBFB]" />
                Finanzas Privadas del Propietario ({data.bossPrivateFinance.monthPrefix})
              </h3>
              <p className="text-xs text-sky-200/80 mt-0.5">
                Información confidencial exclusiva del Jefe. No visible para administradores.
              </p>
            </div>
            <button
              onClick={() => onNavigate('reports')}
              className="text-xs font-medium text-sky-200 hover:text-white underline whitespace-nowrap"
            >
              Ver reportes financieros completos
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 pt-4">
            <div>
              <div className="text-xs text-sky-200">Ingresos del Mes</div>
              <div className="mt-1 text-lg font-bold text-white tabular-nums">
                {formatCOP(data.bossPrivateFinance.monthRevenue)}
              </div>
              <div className="text-xs text-sky-300/75 tabular-nums">Directas + Dom. + Motos</div>
            </div>
            <div>
              <div className="text-xs text-sky-200">Compras de Contado</div>
              <div className="mt-1 text-lg font-bold text-white tabular-nums">
                {formatCOP(data.bossPrivateFinance.monthPurchases)}
              </div>
              <div className="text-xs text-sky-300/75">Insumos y materiales</div>
            </div>
            <div>
              <div className="text-xs text-sky-200">Gastos Operativos</div>
              <div className="mt-1 text-lg font-bold text-white tabular-nums">
                {formatCOP(data.bossPrivateFinance.monthExpenses)}
              </div>
              <div className="text-xs text-sky-300/75">Servicios y otros</div>
            </div>
            <div>
              <div className="text-xs text-sky-200">Nómina Pagada</div>
              <div className="mt-1 text-lg font-bold text-white tabular-nums">
                {formatCOP(data.bossPrivateFinance.monthPayroll)}
              </div>
              <div className="text-xs text-sky-300/75 tabular-nums">
                Anticipos por confirmar: {data.bossPrivateFinance.pendingAdvancesCount}
              </div>
            </div>
            <div className="bg-white/10 rounded-lg p-3 -m-1">
              <div className="text-xs text-sky-200">Utilidad Neta Estimada Mes</div>
              <div
                className={`mt-1 text-lg font-bold tabular-nums ${
                  data.bossPrivateFinance.monthEstimatedProfit >= 0 ? 'text-emerald-300' : 'text-red-300'
                }`}
              >
                {formatCOP(data.bossPrivateFinance.monthEstimatedProfit)}
              </div>
              <div className="text-xs text-sky-200/80">Ingresos menos egresos</div>
            </div>
          </div>
        </div>
      )}

      {/* Commercial Stock & Drivers Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-sky-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 bg-sky-50 border-b border-sky-100 flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-sky-950">Inventario Comercial Disponible</h3>
              <p className="text-xs text-sky-700">
                Continuo entre jornadas · Botellones sin conteo diario obligatorio
              </p>
            </div>
            <button
              onClick={() => onNavigate('inventory')}
              className="text-xs font-semibold text-sky-700 hover:text-sky-900 whitespace-nowrap"
            >
              {isJefe ? 'Ver inventario' : 'Gestionar'}
            </button>
          </div>

          <div className="p-5 divide-y divide-slate-100">
            {commercialProducts.map((p) => {
              const entryToday = data.entriesToday.find((e) => e.productCode === p.code)?.qty ?? 0;
              return (
                <div key={p.code} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900">{p.name}</div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      Público: {formatCOP(p.publicPrice)} · Pref. domiciliario: {formatCOP(p.preferentialPrice)} · Entradas hoy: +{entryToday}
                    </div>
                  </div>
                  <div className="text-right shrink-0 bg-sky-50 border border-sky-100 rounded-lg px-3 py-1.5">
                    <div className="text-xl font-bold text-sky-900 tabular-nums">{p.currentStock}</div>
                    <div className="text-xs text-sky-700">{p.unitLabel}s</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-white border border-sky-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 bg-sky-50 border-b border-sky-100 flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-sky-950">Domiciliarios en Jornada</h3>
              <p className="text-xs text-sky-700">Ventas, retornos y saldo por entregar hoy</p>
            </div>
            <button
              onClick={() => onNavigate('deliveries')}
              className="text-xs font-semibold text-sky-700 hover:text-sky-900 whitespace-nowrap"
            >
              Control de viajes
            </button>
          </div>

          <div className="p-5">
            {data.todayDrivers.breakdown.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">No hay domiciliarios registrados aún.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-sky-50/70 border-b border-sky-200 text-xs text-sky-900">
                      <th className="py-2 px-2 text-left font-medium">Domiciliario</th>
                      <th className="py-2 px-2 text-right font-medium">Viajes</th>
                      <th className="py-2 px-2 text-right font-medium">Empresa</th>
                      <th className="py-2 px-2 text-right font-medium">Margen</th>
                      <th className="py-2 px-2 text-right font-medium">Pendiente</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.todayDrivers.breakdown.map((d) => (
                      <tr key={d.driverId} className="hover:bg-sky-50/40">
                        <td className="py-2.5 px-2 text-slate-900 font-medium">
                          {d.driverName}
                          <div className="text-xs text-slate-400 font-normal">
                            {d.vehiclePlate || 'Sin placa'} {d.pendingReturnsCount > 0 ? `· ${d.pendingReturnsCount} sin retorno` : ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums text-slate-700">{d.tripsCount}</td>
                        <td className="py-2.5 px-2 text-right tabular-nums font-medium text-slate-900">
                          {formatCOP(d.totalDueToCompany)}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums text-emerald-700">
                          {formatCOP(d.driverGrossMargin)}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums font-medium text-amber-700">
                          {formatCOP(d.pendingDifference)}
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

      {/* Recent Inventory Movements */}
      <div className="bg-white border border-sky-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 bg-sky-50 border-b border-sky-100">
          <h3 className="text-base font-semibold text-sky-950">Últimos Movimientos de Inventario Comercial</h3>
        </div>
        <div className="p-5">
          {data.recentMovements.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">Aún no se registran movimientos de inventario comercial.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-sky-50/70 border-b border-sky-200 text-xs text-sky-900">
                    <th className="py-2 px-2 text-left font-medium">Fecha y Hora</th>
                    <th className="py-2 px-2 text-left font-medium">Producto</th>
                    <th className="py-2 px-2 text-left font-medium">Movimiento</th>
                    <th className="py-2 px-2 text-right font-medium">Variación</th>
                    <th className="py-2 px-2 text-right font-medium">Saldo</th>
                    <th className="py-2 px-2 text-left font-medium pl-4">Responsable</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.recentMovements.map((m) => (
                    <tr key={m.id} className="hover:bg-sky-50/40">
                      <td className="py-2 px-2 text-xs text-slate-500 tabular-nums whitespace-nowrap">{m.createdAt}</td>
                      <td className="py-2 px-2 font-medium text-slate-900">{m.productName}</td>
                      <td className="py-2 px-2 text-slate-600">{MOVEMENT_LABELS[m.movementType] || m.movementType}</td>
                      <td
                        className={`py-2 px-2 text-right font-mono tabular-nums font-medium ${
                          m.quantityDelta > 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-900">{m.balanceAfter}</td>
                      <td className="py-2 px-2 pl-4 text-slate-600">{m.userName}</td>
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
