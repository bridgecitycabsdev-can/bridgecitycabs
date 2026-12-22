import type { ReactNode } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { DispatchGate } from '@/app/dispatch-gate'
import { homePath, isStaffRole, type AppSection } from '@/app/permissions'
import { useSession } from '@/app/session'
import {
  LiveAuditPage,
  LiveBranchesPage,
  LiveLeasesPage,
  LiveLedgerPage,
  LivePromoCodesPage,
  LiveReportsPage,
  LiveUsersPage,
} from '@/features/admin/live-admin-pages'
import { LoginPage } from '@/features/auth/login-page'
import { NoAccessPage } from '@/features/auth/no-access-page'
import { LiveDashboardPage, LiveDriversPage, LivePassengersPage, LiveSupportPage, LiveVehiclesPage } from '@/features/directory/live-pages'
import { LiveFareRulesPage } from '@/features/fares/live-fare-rules-page'
import { LiveCorporatePage, LiveInvoicesPage, LivePayoutsPage, LiveWeeklyClosingPage } from '@/features/finance/live-finance-pages'
import { ConsolePage } from '@/features/fleet/console-page'
import { ScreenLauncher } from '@/features/nav/screen-menu'

function HomeRedirect() {
  const accessToken = useSession((state) => state.accessToken)
  const role = useSession((state) => state.profile?.role.name)
  if (!accessToken) return <Navigate to="/login" replace />
  return <Navigate to={homePath(role)} replace />
}

function NoAccessRoute() {
  const accessToken = useSession((state) => state.accessToken)
  const role = useSession((state) => state.profile?.role.name)
  if (!accessToken) return <Navigate to="/login" replace />
  if (isStaffRole(role)) return <Navigate to={homePath(role)} replace />
  return <NoAccessPage />
}

function StaffScreen({ section, children }: { section: AppSection; children: ReactNode }) {
  return (
    <DispatchGate section={section}>
      <div className="h-screen overflow-hidden">
        {children}
        <ScreenLauncher />
      </div>
    </DispatchGate>
  )
}

const SCREENS: Array<[AppSection, ReactNode]> = [
  ['dispatch', <ConsolePage />],
  ['dashboard', <LiveDashboardPage />],
  ['drivers', <LiveDriversPage />],
  ['passengers', <LivePassengersPage />],
  ['vehicles', <LiveVehiclesPage />],
  ['support', <LiveSupportPage />],
  ['corporate', <LiveCorporatePage />],
  ['fare-rules', <LiveFareRulesPage />],
  ['promo-codes', <LivePromoCodesPage />],
  ['invoices', <LiveInvoicesPage />],
  ['payouts', <LivePayoutsPage />],
  ['weekly-closing', <LiveWeeklyClosingPage />],
  ['ledger', <LiveLedgerPage />],
  ['leases', <LiveLeasesPage />],
  ['branches', <LiveBranchesPage />],
  ['reports', <LiveReportsPage />],
  ['audit', <LiveAuditPage />],
  ['users', <LiveUsersPage />],
]

export function AppRouter() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      {SCREENS.map(([section, screen]) => (
        <Route key={section} path={`/${section}`} element={<StaffScreen section={section}>{screen}</StaffScreen>} />
      ))}
      <Route path="/no-access" element={<NoAccessRoute />} />
      <Route path="/" element={<HomeRedirect />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
