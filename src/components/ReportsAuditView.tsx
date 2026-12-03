import React, { useEffect, useState } from 'react';
import { BarChart3, CheckCircle2, Shield, Smartphone, UserPlus } from 'lucide-react';
import { api } from '../lib/api';
import type { ActivityLog, AuthUser, PermissionKey, UserRole } from '../types';
import { ROLE_DEFAULT_PERMISSIONS, ROLE_LABELS, formatCOP } from '../types';

interface ReportsAuditViewProps {
  user: AuthUser;
  businessDate: string;
}

const PERMISSION_LABELS: Record<PermissionKey, string> = {
  view_private_finance: 'Ver finanzas y utilidades privadas',
  manage_prices: 'Modificar tarifas y precios',
  manage_users: 'Administrar usuarios y permisos',
  manage_purchases: 'Registrar compras de contado',
  manage_payroll: 'Gestionar nómina y salarios',
  confirm_advances: 'Confirmar anticipos',
  authorize_closing_correction: 'Autorizar correcciones de cierre',
  register_sales: 'Registrar ventas directas',
  register_inventory: 'Registrar entradas y confirmar cierres',
  participate_physical_count: 'Participar en conteo físico de cierre',
  register_deliveries: 'Controlar domiciliarios y liquidaciones',
  register_cash: 'Operar caja diaria y arqueo',
  register_expenses: 'Registrar gastos operativos',
  register_advances: 'Registrar anticipos de empleados',
  register_materials: 'Controlar tapas, bandas y químicos',
  request_supplies: 'Solicitar reposición de empaques e insumos',
};

export const ReportsAuditView: React.FC<ReportsAuditViewProps> = ({ user, businessDate }) => {
  const isJefe = user.role === 'jefe';
  const [tab, setTab] = useState<'reportes' | 'auditoria' | 'usuarios' | 'android'>(isJefe ? 'reportes' : 'auditoria');

  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly' | 'annual'>('monthly');
  const [report, setReport] = useState<Awaited<ReturnType<typeof api.getReports>> | null>(null);
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [androidInfo, setAndroidInfo] = useState<Awaited<ReturnType<typeof api.getAndroidReadiness>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // New user form (Jefe)
  const [newUsername, setNewUsername] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('admin_semana');
  const [newPermissions, setNewPermissions] = useState<PermissionKey[]>(ROLE_DEFAULT_PERMISSIONS.admin_semana);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [auditRes, andRes] = await Promise.all([api.getAuditLogs(), api.getAndroidReadiness()]);
      setLogs(auditRes.logs);
      setAndroidInfo(andRes);
      if (isJefe) {
        const [repRes, usrRes] = await Promise.all([api.getReports(period, businessDate), api.getUsers()]);
        setReport(repRes);
        setUsers(usrRes.users);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar reportes.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [businessDate, period, isJefe]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    try {
      await api.createUser({
        username: newUsername,
        fullName: newFullName,
        password: newPassword,
        role: newRole,
        permissions: newPermissions,
      });
      setNewUsername('');
      setNewFullName('');
      setNewPassword('');
      setSuccessMsg('Usuario creado correctamente.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al crear usuario.');
    }
  };

  const toggleUserActive = async (u: AuthUser) => {
    setError(null);
    try {
      await api.updateUser(u.id, { active: !u.active });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al actualizar usuario.');
    }
  };

  if (loading && logs.length === 0) {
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

      <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#CBEBFB] border border-[#8CD6F4] rounded-lg">
        {isJefe && (
          <button
            onClick={() => setTab('reportes')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === 'reportes' ? 'bg-[#0095D9] text-white shadow-sm' : 'text-[#1D2362] hover:bg-[#E3F3FB]'
            }`}
          >
            Reportes Financieros (Jefe)
          </button>
        )}
        <button
          onClick={() => setTab('auditoria')}
          className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
            tab === 'auditoria' ? 'bg-[#0095D9] text-white shadow-sm' : 'text-[#1D2362] hover:bg-[#E3F3FB]'
          }`}
        >
          Registro de Actividad
        </button>
        {isJefe && (
          <button
            onClick={() => setTab('usuarios')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === 'usuarios' ? 'bg-[#0095D9] text-white shadow-sm' : 'text-[#1D2362] hover:bg-[#E3F3FB]'
            }`}
          >
            Usuarios y Permisos
          </button>
        )}
        <button
          onClick={() => setTab('android')}
          className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
            tab === 'android' ? 'bg-[#0095D9] text-white shadow-sm' : 'text-[#1D2362] hover:bg-[#E3F3FB]'
          }`}
        >
          Preparación Android (Fase 3)
        </button>
      </div>

      {/* REPORTES JEFE */}
      {tab === 'reportes' && isJefe && report && (
        <div className="space-y-6">
          <div className="bg-white border border-[#9CD8F4] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4 shadow-sm">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-[#0095D9]" />
              <div>
                <h2 className="text-lg font-semibold text-[#1D2362]">Reportes Financieros Privados</h2>
                <p className="text-xs text-[#1D2362]/70">Base de fecha: {report.targetDate}</p>
              </div>
            </div>
            <div className="inline-flex gap-1 p-1 bg-[#E3F3FB] border border-[#9CD8F4] rounded-lg">
              {([
                ['daily', 'Diario'],
                ['weekly', 'Semanal (7d)'],
                ['monthly', 'Mensual'],
                ['annual', 'Anual'],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setPeriod(key)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md ${
                    period === key ? 'bg-[#0095D9] text-white shadow-sm' : 'text-[#1D2362] hover:bg-[#CBEBFB]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-gradient-to-br from-[#0088C7] to-[#2BB0E8] text-white rounded-xl p-5 shadow-sm">
              <div className="text-xs text-[#E3F3FB] font-medium">Ingresos Totales Empresa</div>
              <div className="mt-1 text-2xl font-bold text-white tabular-nums">{formatCOP(report.totalRevenue)}</div>
              <div className="text-xs text-[#E3F3FB] mt-1 tabular-nums">
                Directas: {formatCOP(report.directSales.total)} · Dom: {formatCOP(report.driverSales.companyTotal)} · Moto: {formatCOP(report.motoTotal)}
              </div>
            </div>
            <div className="bg-white border border-[#9CD8F4] rounded-xl p-5 shadow-sm">
              <div className="text-xs text-[#1D2362]/70 font-medium">Compras + Gastos + Nómina</div>
              <div className="mt-1 text-2xl font-bold text-red-700 tabular-nums">{formatCOP(report.totalOutflows)}</div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">
                Compras: {formatCOP(report.purchasesTotal)} · Gastos: {formatCOP(report.expensesTotal)} · Nómina: {formatCOP(report.payrollTotal)}
              </div>
            </div>
            <div className="bg-[#CBEBFB] border border-[#8CD6F4] rounded-xl p-5 shadow-sm">
              <div className="text-xs text-[#1D2362] font-semibold">Utilidad Neta Estimada</div>
              <div
                className={`mt-1 text-2xl font-bold tabular-nums ${
                  report.estimatedNetProfit >= 0 ? 'text-[#1D2362]' : 'text-red-700'
                }`}
              >
                {formatCOP(report.estimatedNetProfit)}
              </div>
            </div>
            <div className="bg-white border border-[#9CD8F4] rounded-xl p-5 shadow-sm">
              <div className="text-xs text-[#1D2362]/70 font-medium">Margen Bruto Domiciliarios</div>
              <div className="mt-1 text-2xl font-bold text-[#007BB8] tabular-nums">
                {formatCOP(report.driverSales.marginTotal)}
              </div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">
                Venta al público dom.: {formatCOP(report.driverSales.publicTotal)}
              </div>
            </div>
          </div>

          <div className="bg-white border border-[#9CD8F4] rounded-xl p-5 shadow-sm">
            <h3 className="text-base font-semibold text-[#1D2362] mb-3">Unidades Vendidas (Directo Admin vs Domiciliarios)</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-[#E3F3FB] border-b border-[#9CD8F4] text-xs text-[#1D2362]">
                    <th className="py-2 px-2 text-left font-semibold">Canal</th>
                    <th className="py-2 text-right font-semibold">Botellones Intercambio</th>
                    <th className="py-2 text-right font-semibold">Botellones Nuevos</th>
                    <th className="py-2 text-right font-semibold">Hielo 3kg</th>
                    <th className="py-2 text-right font-semibold">Pacas 24</th>
                    <th className="py-2 pr-2 text-right font-semibold">Bolsas 6L</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  <tr>
                    <td className="py-2.5 font-medium text-slate-900">Ventas Directas Administrador</td>
                    <td className="py-2.5 text-right">{report.directSales.botExchange || 0}</td>
                    <td className="py-2.5 text-right">{report.directSales.botNew || 0}</td>
                    <td className="py-2.5 text-right">{report.directSales.hielo || 0}</td>
                    <td className="py-2.5 text-right">{report.directSales.pacas || 0}</td>
                    <td className="py-2.5 text-right">{report.directSales.bolsa6l || 0}</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 font-medium text-slate-900">Ventas por Domiciliarios</td>
                    <td className="py-2.5 text-right">{report.driverSales.botExchange || 0}</td>
                    <td className="py-2.5 text-right">{report.driverSales.botNew || 0}</td>
                    <td className="py-2.5 text-right">{report.driverSales.hielo || 0}</td>
                    <td className="py-2.5 text-right">{report.driverSales.pacas || 0}</td>
                    <td className="py-2.5 text-right">{report.driverSales.bolsa6l || 0}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* AUDITORIA */}
      {tab === 'auditoria' && (
        <div className="bg-white border border-[#9CD8F4] rounded-xl p-5 shadow-sm">
          <h3 className="text-base font-semibold text-[#1D2362] mb-3">Bitácora de Actividad e Historial de Cambios</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-[#E3F3FB] border-b border-[#9CD8F4] text-xs text-[#1D2362]">
                  <th className="py-2 px-2 text-left font-semibold">Fecha y Hora</th>
                  <th className="py-2 text-left font-semibold">Usuario</th>
                  <th className="py-2 text-left font-semibold">Acción</th>
                  <th className="py-2 text-left font-semibold">Detalle</th>
                  <th className="py-2 pr-2 text-right font-semibold">Valor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50">
                    <td className="py-2 text-xs text-slate-500 tabular-nums whitespace-nowrap">{l.createdAt}</td>
                    <td className="py-2 text-xs font-medium text-slate-900">
                      {l.userName} · <span className="text-slate-500 font-normal">{l.userRole}</span>
                    </td>
                    <td className="py-2 text-xs text-slate-600">{l.actionType}</td>
                    <td className="py-2 text-xs text-slate-700">{l.summary}</td>
                    <td className="py-2 text-right font-mono text-xs tabular-nums text-slate-900">
                      {l.amountCop !== null ? formatCOP(l.amountCop) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* USUARIOS Y PERMISOS (JEFE) */}
      {tab === 'usuarios' && isJefe && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleCreateUser} className="lg:col-span-5 bg-white border border-[#9CD8F4] rounded-xl p-5 space-y-4 h-fit shadow-sm">
            <div className="flex items-center gap-2 pb-2 border-b border-[#DDF1FA]">
              <UserPlus className="w-4 h-4 text-[#0095D9]" />
              <h3 className="text-base font-semibold text-[#1D2362]">Crear Usuario y Permisos</h3>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Usuario</label>
                <input
                  type="text"
                  required
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  placeholder="admin_lunes"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Contraseña (mín. 6)</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nombre completo</label>
              <input
                type="text"
                required
                value={newFullName}
                onChange={(e) => setNewFullName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Rol</label>
              <select
                value={newRole}
                onChange={(e) => {
                  const r = e.target.value as UserRole;
                  setNewRole(r);
                  setNewPermissions(ROLE_DEFAULT_PERMISSIONS[r]);
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="admin_semana">Administrador Entre Semana</option>
                <option value="admin_domingo">Administrador del Domingo</option>
                <option value="operario">Operario / Empleado Interno de Planta</option>
                <option value="domiciliario">Domiciliario (Preparado App Android)</option>
                <option value="jefe">Jefe / Propietario</option>
              </select>
            </div>

            <div className="pt-2 border-t border-slate-100">
              <div className="text-xs font-medium text-slate-700 mb-2">Permisos habilitados</div>
              <div className="grid grid-cols-1 gap-1.5 max-h-48 overflow-y-auto">
                {(Object.keys(PERMISSION_LABELS) as PermissionKey[]).map((perm) => (
                  <label key={perm} className="flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={newPermissions.includes(perm)}
                      onChange={(e) => {
                        if (e.target.checked) setNewPermissions([...newPermissions, perm]);
                        else setNewPermissions(newPermissions.filter((p) => p !== perm));
                      }}
                      className="rounded border-slate-300"
                    />
                    <span>{PERMISSION_LABELS[perm]}</span>
                  </label>
                ))}
              </div>
            </div>

            <button type="submit" className="w-full py-2.5 px-4 bg-[#0095D9] hover:bg-[#007BB8] text-white text-sm font-semibold rounded-lg shadow-sm">
              Crear cuenta de usuario
            </button>
          </form>

          <div className="lg:col-span-7 bg-white border border-[#9CD8F4] rounded-xl p-5 shadow-sm">
            <div className="flex items-center gap-2 mb-3">
              <Shield className="w-4 h-4 text-[#0095D9]" />
              <h3 className="text-base font-semibold text-[#1D2362]">Cuentas del Sistema</h3>
            </div>
            <div className="divide-y divide-slate-100">
              {users.map((u) => (
                <div key={u.id} className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      {u.fullName} <span className="font-mono text-xs font-normal text-slate-500">(@{u.username})</span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {ROLE_LABELS[u.role]} · {u.permissions.length} permisos asignados
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className={`text-xs font-medium ${u.active ? 'text-emerald-700' : 'text-slate-400'}`}>
                      {u.active ? 'Activo' : 'Inactivo'}
                    </span>
                    {u.id !== user.id && (
                      <button
                        onClick={() => toggleUserActive(u)}
                        className="text-xs font-semibold text-[#007BB8] hover:underline"
                      >
                        {u.active ? 'Desactivar' : 'Activar'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* PREPARACION ANDROID */}
      {tab === 'android' && androidInfo && (
        <div className="bg-white border border-[#9CD8F4] rounded-xl p-5 sm:p-6 space-y-5 shadow-sm">
          <div className="flex items-center gap-2 pb-3 border-b border-[#DDF1FA]">
            <Smartphone className="w-5 h-5 text-[#0095D9]" />
            <div>
              <h3 className="text-base font-semibold text-[#1D2362]">Arquitectura Preparada para Aplicaciones Android (Fase 3)</h3>
              <p className="text-xs text-[#1D2362]/70">
                API REST {androidInfo.apiVersion} · Moneda {androidInfo.currency} · Zona {androidInfo.timezone} · Autenticación {androidInfo.authScheme}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {androidInfo.plannedModules.map((mod) => (
              <div key={mod.targetApp} className="border border-[#9CD8F4] rounded-xl p-4 bg-[#E3F3FB]/60 space-y-2">
                <div className="text-sm font-semibold text-[#1D2362]">{mod.targetApp}</div>
                <div className="text-xs font-semibold text-[#007BB8]">{mod.status}</div>
                <div className="pt-2 border-t border-[#9CD8F4] space-y-1">
                  {mod.endpoints.map((ep) => (
                    <div key={ep} className="font-mono text-xs text-slate-600 truncate">
                      {ep}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
