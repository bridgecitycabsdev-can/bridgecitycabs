export type AppSection =
  | 'dispatch'
  | 'dashboard'
  | 'drivers'
  | 'passengers'
  | 'vehicles'
  | 'support'
  | 'corporate'
  | 'fare-rules'
  | 'promo-codes'
  | 'invoices'
  | 'payouts'
  | 'weekly-closing'
  | 'ledger'
  | 'leases'
  | 'branches'
  | 'reports'
  | 'audit'
  | 'users'

const ALL_SECTIONS: readonly AppSection[] = [
  'dispatch',
  'dashboard',
  'drivers',
  'passengers',
  'vehicles',
  'support',
  'corporate',
  'fare-rules',
  'promo-codes',
  'invoices',
  'payouts',
  'weekly-closing',
  'ledger',
  'leases',
  'branches',
  'reports',
  'audit',
  'users',
]

const ROLE_SECTIONS: Record<string, ReadonlySet<AppSection>> = {
  super_admin: new Set(ALL_SECTIONS),
  branch_admin: new Set(ALL_SECTIONS.filter((section) => section !== 'audit' && section !== 'users')),
  accounts_admin: new Set<AppSection>([
    'dispatch',
    'dashboard',
    'corporate',
    'invoices',
    'payouts',
    'weekly-closing',
    'ledger',
    'leases',
    'reports',
  ]),
  dispatcher: new Set<AppSection>(['dispatch', 'support']),
  customer_care: new Set<AppSection>(['dispatch', 'support', 'passengers']),
  hr_admin: new Set<AppSection>(['dashboard', 'drivers', 'vehicles']),
}

export function canAccessSection(role: string | undefined, section: AppSection): boolean {
  if (!role) return false
  return ROLE_SECTIONS[role]?.has(section) ?? false
}

export function isStaffRole(role: string | undefined): boolean {
  return role !== undefined && role in ROLE_SECTIONS
}

export function homePath(role: string | undefined): string {
  const sections = role ? ROLE_SECTIONS[role] : undefined
  if (!sections) return '/no-access'
  if (sections.has('dispatch')) return '/dispatch'
  const first = ALL_SECTIONS.find((section) => sections.has(section))
  return first ? `/${first}` : '/no-access'
}

export function formatRoleLabel(role: string | undefined): string {
  switch (role) {
    case 'super_admin':
      return 'Super Admin'
    case 'branch_admin':
      return 'Branch Admin'
    case 'accounts_admin':
      return 'Accounts Admin'
    case 'dispatcher':
      return 'Dispatcher'
    case 'customer_care':
      return 'Customer Care'
    case 'hr_admin':
      return 'HR Admin'
    default:
      return role ?? 'Staff'
  }
}
