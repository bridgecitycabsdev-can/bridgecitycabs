import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { canAccessSection, homePath, isStaffRole, type AppSection } from '@/app/permissions'
import { useSession } from '@/app/session'

export function DispatchGate({
  section,
  children,
}: {
  section?: AppSection
  children: ReactNode
}) {
  const accessToken = useSession((state) => state.accessToken)
  const role = useSession((state) => state.profile?.role.name)
  if (!accessToken) return <Navigate to="/login" replace />
  if (!isStaffRole(role)) return <Navigate to="/no-access" replace />
  if (section && !canAccessSection(role, section)) {
    return <Navigate to={homePath(role)} replace />
  }
  return children
}
