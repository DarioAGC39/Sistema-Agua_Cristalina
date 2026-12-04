import React, { useState } from 'react';
import { Eye, EyeOff, Lock, Phone, ShieldCheck, User } from 'lucide-react';
import { api, setAuthToken } from '../lib/api';
import type { AuthUser } from '../types';
import { BrandLogo } from './BrandLogo';

interface AuthGateProps {
  initialized: boolean;
  ephemeralDb?: boolean;
  colombiaDate: string;
  connectionError?: string | null;
  onAuthenticated: (user: AuthUser) => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  initialized,
  ephemeralDb,
  colombiaDate,
  connectionError,
  onAuthenticated,
}) => {
  const [username, setUsername] = useState(initialized ? '' : 'jefe');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.login(username, password);
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No fue posible iniciar sesión.');
    } finally {
      setLoading(false);
    }
  };

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError('Las contraseñas del Jefe no coinciden.');
      return;
    }
    setLoading(true);
    try {
      const res = await api.setupInitialBoss({
        username,
        fullName,
        password,
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al inicializar el sistema.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen relative overflow-hidden bg-gradient-to-br from-[#CBEBFB] via-[#E8F6FD] to-[#9CD8F4] flex items-center justify-center py-10 px-4 sm:px-6 lg:px-8">
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-0 w-full h-56 text-[#0095D9]/15"
        viewBox="0 0 1440 320"
        preserveAspectRatio="none"
      >
        <path
          fill="currentColor"
          d="M0,160L60,176C120,192,240,224,360,213.3C480,203,600,149,720,144C840,139,960,181,1080,197.3C1200,213,1320,203,1380,197.3L1440,192L1440,320L0,320Z"
        />
      </svg>

      <div className="relative z-10 w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 rounded-2xl overflow-hidden shadow-xl border border-[#8CD6F4] bg-white">
        {/* Left Brand Panel with soft ocean-celeste gradient */}
        <div className="lg:col-span-5 bg-gradient-to-b from-[#0088C7] via-[#0095D9] to-[#34B4E8] text-white p-7 flex flex-col justify-between">
          <div className="space-y-6">
            <div className="flex items-center gap-4">
              <BrandLogo variant="square" className="w-24 h-24 rounded-2xl border-2 border-white/85 shadow-md" />
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-white leading-tight">Agua Cristalina</h1>
                <p className="mt-1 text-sm font-medium text-[#E3F3FB]">¡Su Agua de Confianza!</p>
              </div>
            </div>

            <p className="text-xs text-white/90 leading-relaxed">
              Sistema administrativo de inventario comercial, ventas directas, domiciliarios, caja diaria y cierres de jornada.
            </p>

            <div className="pt-3 border-t border-white/25 space-y-1.5 text-xs text-white/95">
              <div className="flex items-center gap-1.5 font-semibold text-white">
                <Phone className="w-3.5 h-3.5 text-[#E3F3FB]" />
                Pedidos: 311 367 4559
              </div>
              <div>Calle 7 No. 6-03 Barrio Los Galias · Orito, Putumayo</div>
            </div>
          </div>

          <div className="mt-6 pt-3 border-t border-white/25 text-xs text-[#E3F3FB] tabular-nums">
            Colombia (America/Bogota) · {colombiaDate}
          </div>
        </div>

        {/* Right Form Panel */}
        <div className="lg:col-span-7 bg-white p-6 sm:p-8 lg:p-10 flex flex-col justify-center">
          {!initialized ? (
            <form onSubmit={handleSetup} className="space-y-4">
              <div className="pb-3 border-b border-[#D1ECF9]">
                <h2 className="text-xl font-bold text-[#1D2362]">Configuración Inicial del Sistema</h2>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  Registre la cuenta principal del <strong>Jefe / Propietario</strong> para habilitar el control de precios, inventario, usuarios y cierres.
                </p>
              </div>

              {(error || connectionError) && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700" role="alert">
                  {error || connectionError}
                </div>
              )}

              {ephemeralDb && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800 leading-relaxed">
                  <strong>Base de datos temporal en Vercel:</strong> configure <span className="font-mono">TURSO_DATABASE_URL</span> y <span className="font-mono">TURSO_AUTH_TOKEN</span> en las variables de entorno de Vercel para que los usuarios y registros no se reinicien al recargar.
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nombre completo del Jefe / Propietario</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Ej. Darío Guerrero"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0095D9] focus:border-[#0095D9]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Usuario de acceso</label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="jefe"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0095D9] focus:border-[#0095D9]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Contraseña (mín. 6)</label>
                  <div className="relative">
                    <input
                      type={showPass ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full px-3 py-2 pr-9 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0095D9] focus:border-[#0095D9]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass(!showPass)}
                      className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                      aria-label="Mostrar contraseña"
                    >
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Confirmar contraseña</label>
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0095D9] focus:border-[#0095D9]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-[#0095D9] hover:bg-[#007BB8] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 shadow-sm"
              >
                <ShieldCheck className="w-4 h-4" />
                {loading ? 'Inicializando sistema...' : 'Crear cuenta de Jefe e ingresar'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="pb-3 border-b border-[#D1ECF9]">
                <h2 className="text-xl font-bold text-[#1D2362]">Inicio de Sesión</h2>
                <p className="mt-1 text-xs text-slate-600">
                  Ingrese con su usuario y contraseña individual. Todos los movimientos quedan registrados a su nombre.
                </p>
              </div>

              {(error || connectionError) && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700" role="alert">
                  {error || connectionError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Usuario</label>
                <div className="relative">
                  <User className="w-4 h-4 text-[#0095D9] absolute left-3 top-2.5" />
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Ej. jefe o admin_semana"
                    autoComplete="username"
                    className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0095D9] focus:border-[#0095D9]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Contraseña</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#0095D9] absolute left-3 top-2.5" />
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    className="w-full pl-9 pr-9 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0095D9] focus:border-[#0095D9]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass(!showPass)}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                    aria-label="Mostrar contraseña"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-[#0095D9] hover:bg-[#007BB8] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors shadow-sm"
              >
                {loading ? 'Verificando...' : 'Ingresar al sistema'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
