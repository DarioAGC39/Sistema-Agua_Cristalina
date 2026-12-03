import React, { useState } from 'react';
import {
  BarChart3,
  Boxes,
  Calendar,
  CheckSquare,
  LayoutDashboard,
  LogOut,
  Menu,
  PackageCheck,
  Receipt,
  ShoppingCart,
  Tag,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import type { AuthUser } from '../types';
import { ROLE_LABELS } from '../types';
import { BrandLogo } from './BrandLogo';

export type NavSection =
  | 'dashboard'
  | 'inventory'
  | 'sales'
  | 'deliveries'
  | 'closing'
  | 'prices'
  | 'materials'
  | 'cash'
  | 'finance'
  | 'reports';

interface LayoutProps {
  user: AuthUser;
  businessDate: string;
  onChangeBusinessDate: (date: string) => void;
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  onLogout: () => void;
  children: React.ReactNode;
}

interface NavItem {
  id: NavSection;
  label: string;
  operarioLabel?: string;
  phase: 'Operación Diaria' | 'Control y Finanzas';
  icon: React.ComponentType<{ className?: string }>;
  jefeOnly?: boolean;
  hideForOperario?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Panel Principal', operarioLabel: 'Panel de Planta', phase: 'Operación Diaria', icon: LayoutDashboard },
  { id: 'inventory', label: 'Inventario Comercial', operarioLabel: 'Conteo Físico y Stock', phase: 'Operación Diaria', icon: Boxes },
  { id: 'sales', label: 'Ventas Directas', phase: 'Operación Diaria', icon: ShoppingCart, hideForOperario: true },
  { id: 'deliveries', label: 'Domiciliarios', phase: 'Operación Diaria', icon: Truck, hideForOperario: true },
  { id: 'closing', label: 'Cierre Diario', phase: 'Operación Diaria', icon: CheckSquare, hideForOperario: true },
  { id: 'prices', label: 'Precios', phase: 'Control y Finanzas', icon: Tag, jefeOnly: true, hideForOperario: true },
  { id: 'materials', label: 'Tapas y Bandas', operarioLabel: 'Tapas, Químicos e Insumos', phase: 'Control y Finanzas', icon: PackageCheck },
  { id: 'cash', label: 'Caja Diaria', phase: 'Control y Finanzas', icon: Wallet, hideForOperario: true },
  { id: 'finance', label: 'Compras, Gastos y Nómina', operarioLabel: 'Mis Anticipos', phase: 'Control y Finanzas', icon: Receipt },
  { id: 'reports', label: 'Reportes y Auditoría', operarioLabel: 'Bitácora de Planta', phase: 'Control y Finanzas', icon: BarChart3 },
];

export const Layout: React.FC<LayoutProps> = ({
  user,
  businessDate,
  onChangeBusinessDate,
  activeSection,
  onSelectSection,
  onLogout,
  children,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);

  const visibleItems = NAV_ITEMS.filter((item) => {
    if (item.jefeOnly && user.role !== 'jefe') return false;
    if (item.hideForOperario && user.role === 'operario') return false;
    return true;
  }).map((item) => ({
    ...item,
    label: user.role === 'operario' && item.operarioLabel ? item.operarioLabel : item.label,
  }));
  const activeItem = visibleItems.find((i) => i.id === activeSection) || visibleItems[0];

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-gradient-to-b from-[#CFEBFB] via-[#E2F4FC] to-[#BDE4F8] border-r border-[#8CD6F4] text-[#1A366E]">
      <div className="px-3.5 py-4 border-b border-[#9CD8F4] bg-white/55">
        <div className="flex items-center gap-3">
          <BrandLogo variant="square" className="w-16 h-16" />
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-bold tracking-tight text-[#1A366E] leading-snug truncate">
              Agua Cristalina
            </div>
            <div className="text-[11.5px] font-semibold text-[#007BB8] leading-snug mt-0.5 truncate">
              ¡Su Agua de Confianza!
            </div>
          </div>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        {(['Operación Diaria', 'Control y Finanzas'] as const).map((group) => {
          const items = visibleItems.filter((i) => i.phase === group);
          if (items.length === 0) return null;
          return (
            <div key={group}>
              <div className="px-3 mb-2 text-xs font-semibold text-[#007BB8]">{group}</div>
              <div className="space-y-1">
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        onSelectSection(item.id);
                        setMobileOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors text-left whitespace-nowrap ${
                        active
                          ? 'bg-[#0095D9] text-white shadow-sm'
                          : 'text-[#1A366E] hover:bg-[#B8E2F7]/70 hover:text-[#0F2756]'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-[#0088C7]'}`} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}

        {user.role === 'operario' ? (
          <div className="mx-1 p-3 rounded-lg bg-white/65 border border-[#9CD8F4]">
            <div className="text-xs text-[#1A366E] leading-relaxed">
              Operario de planta: uso al cierre de jornada por higiene. Ventas, caja, domiciliarios y finanzas están restringidos.
            </div>
          </div>
        ) : (
          user.role !== 'jefe' && (
            <div className="mx-1 p-3 rounded-lg bg-white/65 border border-[#9CD8F4]">
              <div className="text-xs text-[#1A366E] leading-relaxed">
                Vista operativa de administrador. Tarifas, utilidades privadas y nómina están restringidas al Jefe.
              </div>
            </div>
          )
        )}
      </nav>

      <div className="p-4 border-t border-[#9CD8F4] bg-[#B7E1F7]/65">
        <div className="text-sm font-semibold text-[#1A366E] truncate">{user.fullName}</div>
        <div className="text-xs text-[#007BB8] font-medium truncate">
          {ROLE_LABELS[user.role]} · @{user.username}
        </div>
        <button
          onClick={onLogout}
          className="mt-3 w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-[#1A366E] bg-white/85 border border-[#8CD6F4] rounded-lg hover:bg-white transition-colors shadow-sm"
        >
          <LogOut className="w-3.5 h-3.5 text-[#0088C7]" />
          Cerrar sesión
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#E3F3FB] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen shadow-sm">{renderSidebarContent()}</aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-[#0F4C81]/35" onClick={() => setMobileOpen(false)} />
          <div className="relative w-72 max-w-[85vw] h-full z-10 shadow-xl">
            <button
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 p-2 text-[#1A366E] hover:text-[#0095D9] z-20"
              aria-label="Cerrar menú"
            >
              <X className="w-5 h-5" />
            </button>
            {renderSidebarContent()}
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-[#9CD8F4] px-4 sm:px-6 lg:px-8 py-3.5">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => setMobileOpen(true)}
                className="lg:hidden p-2 -ml-2 text-[#1D2362] hover:bg-[#E3F3FB] rounded-lg"
                aria-label="Abrir navegación"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="text-[#0095D9] font-semibold hidden sm:inline whitespace-nowrap">Agua Cristalina</span>
                <span className="text-[#9CD8F4] hidden sm:inline">/</span>
                <h1 className="font-semibold text-[#1D2362] truncate">{activeItem?.label}</h1>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <label className="flex items-center gap-2 text-xs text-[#1D2362] bg-[#E3F3FB] border border-[#9CD8F4] rounded-lg px-2.5 py-1.5">
                <Calendar className="w-3.5 h-3.5 text-[#0095D9] shrink-0" />
                <span className="hidden sm:inline whitespace-nowrap font-medium">Jornada:</span>
                <input
                  type="date"
                  value={businessDate}
                  onChange={(e) => e.target.value && onChangeBusinessDate(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-[#1D2362] tabular-nums focus:outline-none"
                />
              </label>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
};
