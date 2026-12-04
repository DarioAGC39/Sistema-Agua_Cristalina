import React, { useEffect, useState } from 'react';
import { AuthGate } from './components/AuthGate';
import { CashRegisterView } from './components/CashRegisterView';
import { DailyClosingView } from './components/DailyClosingView';
import { DashboardView } from './components/DashboardView';
import { DeliveriesView } from './components/DeliveriesView';
import { DirectSalesView } from './components/DirectSalesView';
import { FinancePayrollView } from './components/FinancePayrollView';
import { InventoryView } from './components/InventoryView';
import { Layout, type NavSection } from './components/Layout';
import { MaterialsView } from './components/MaterialsView';
import { PricesView } from './components/PricesView';
import { ReportsAuditView } from './components/ReportsAuditView';
import { api, setAuthToken } from './lib/api';
import type { AuthUser } from './types';

export default function App() {
  const [statusLoading, setStatusLoading] = useState(true);
  const [initialized, setInitialized] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [colombiaDate, setColombiaDate] = useState('');
  const [businessDate, setBusinessDate] = useState('');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');

  useEffect(() => {
    api
      .getAuthStatus()
      .then((res) => {
        setInitialized(res.initialized);
        setConnectionError(null);
        setColombiaDate(res.colombiaDate);
        setBusinessDate(res.colombiaDate);
      })
      .catch((err) => {
        const fallbackDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
        setColombiaDate(fallbackDate);
        setBusinessDate(fallbackDate);
        setConnectionError(
          err instanceof Error
            ? `No se pudo conectar con la API del servidor: ${err.message}`
            : 'No se pudo conectar con la API del servidor.'
        );
      })
      .finally(() => setStatusLoading(false));
  }, []);

  const handleLogout = () => {
    setAuthToken(null);
    setUser(null);
    setActiveSection('dashboard');
  };

  if (statusLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-600">
        Cargando sistema Agua Cristalina...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate
        initialized={initialized}
        colombiaDate={colombiaDate}
        connectionError={connectionError}
        onAuthenticated={(u) => {
          setInitialized(true);
          setConnectionError(null);
          setUser(u);
          setActiveSection('dashboard');
        }}
      />
    );
  }

  const operarioRestrictedSections: NavSection[] = ['sales', 'deliveries', 'closing', 'prices', 'cash'];
  const safeSection: NavSection =
    (activeSection === 'prices' && user.role !== 'jefe') ||
    (user.role === 'operario' && operarioRestrictedSections.includes(activeSection))
      ? 'dashboard'
      : activeSection;

  return (
    <Layout
      user={user}
      businessDate={businessDate}
      onChangeBusinessDate={setBusinessDate}
      activeSection={safeSection}
      onSelectSection={setActiveSection}
      onLogout={handleLogout}
    >
      {safeSection === 'dashboard' && (
        <DashboardView user={user} businessDate={businessDate} onNavigate={setActiveSection} />
      )}
      {safeSection === 'inventory' && <InventoryView user={user} businessDate={businessDate} />}
      {safeSection === 'sales' && <DirectSalesView businessDate={businessDate} />}
      {safeSection === 'deliveries' && <DeliveriesView businessDate={businessDate} />}
      {safeSection === 'closing' && <DailyClosingView user={user} businessDate={businessDate} />}
      {safeSection === 'prices' && user.role === 'jefe' && <PricesView businessDate={businessDate} />}
      {safeSection === 'materials' && <MaterialsView user={user} businessDate={businessDate} />}
      {safeSection === 'cash' && <CashRegisterView businessDate={businessDate} />}
      {safeSection === 'finance' && <FinancePayrollView user={user} businessDate={businessDate} />}
      {safeSection === 'reports' && <ReportsAuditView user={user} businessDate={businessDate} />}
    </Layout>
  );
}
