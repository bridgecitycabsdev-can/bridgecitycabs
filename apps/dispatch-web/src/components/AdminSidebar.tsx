import {
  Building2,
  Car,
  CreditCard,
  FileBarChart,
  FileCheck2,
  FileSpreadsheet,
  Headphones,
  LayoutDashboard,
  LogOut,
  MapPin,
  Percent,
  Receipt,
  Route,
  Shield,
  Tag,
  UserCheck,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { canAccessSection, formatRoleLabel, type AppSection } from '@/app/permissions'
import { useSession } from '@/app/session'
import { logout } from '@/features/auth/session'

interface AdminSidebarProps {
  className?: string
  activeSection: AppSection
  subtitle?: string
}

interface NavItem {
  id: AppSection
  label: string
  to: string
  icon: LucideIcon
}

interface NavGroup {
  title: string
  items: NavItem[]
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: 'OPERATIONS',
    items: [
      { id: 'dispatch', label: 'Dispatch', to: '/dispatch', icon: Route },
      { id: 'dashboard', label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard },
    ],
  },
  {
    title: 'PEOPLE',
    items: [
      { id: 'drivers', label: 'Drivers', to: '/drivers', icon: UserCheck },
      { id: 'passengers', label: 'Passengers', to: '/passengers', icon: Users },
      { id: 'vehicles', label: 'Vehicles', to: '/vehicles', icon: Car },
    ],
  },
  {
    title: 'SUPPORT',
    items: [{ id: 'support', label: 'Support', to: '/support', icon: Headphones }],
  },
  {
    title: 'ACCOUNTS',
    items: [{ id: 'corporate', label: 'Corporate accounts', to: '/corporate', icon: Building2 }],
  },
  {
    title: 'PRICING',
    items: [
      { id: 'fare-rules', label: 'Fare Rules', to: '/fare-rules', icon: Tag },
      { id: 'promo-codes', label: 'Promo Codes', to: '/promo-codes', icon: Percent },
    ],
  },
  {
    title: 'FINANCE',
    items: [
      { id: 'invoices', label: 'Invoices', to: '/invoices', icon: Receipt },
      { id: 'payouts', label: 'Payouts', to: '/payouts', icon: CreditCard },
      { id: 'weekly-closing', label: 'Weekly Closing', to: '/weekly-closing', icon: FileCheck2 },
      { id: 'ledger', label: 'Ledger', to: '/ledger', icon: FileSpreadsheet },
    ],
  },
  {
    title: 'SYSTEM & REPORTING',
    items: [
      { id: 'reports', label: 'Reports', to: '/reports', icon: FileBarChart },
      { id: 'leases', label: 'Leases', to: '/leases', icon: Car },
      { id: 'branches', label: 'Branches', to: '/branches', icon: MapPin },
      { id: 'audit', label: 'Audit', to: '/audit', icon: Shield },
      { id: 'users', label: 'Users', to: '/users', icon: Users },
    ],
  },
]

export function AdminSidebar({
  activeSection,
  subtitle = 'Lethbridge Branch (YQL)',
  className = 'hidden lg:flex w-64',
}: AdminSidebarProps) {
  const navigate = useNavigate()
  const profile = useSession((state) => state.profile)

  const role = profile?.role.name
  const userName = profile?.email ? profile.email.split('@')[0] : 'Staff'
  const userInitials = userName.slice(0, 2).toUpperCase()
  const roleLabel = formatRoleLabel(role)

  const visibleGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => canAccessSection(role, item.id)),
  })).filter((group) => group.items.length > 0)

  return (
    <aside className={`${className} flex-col border-r border-neutral-200 bg-white shadow-xs z-30 select-none`}>
      {/* Brand Header */}
      <div className="flex h-14 items-center gap-2.5 border-b border-neutral-200 px-4">
        <div className="flex size-9 items-center justify-center rounded-xl bg-[#C4161C] text-white shadow-xs">
          <Car className="size-5" />
        </div>
        <div>
          <div className="flex items-center gap-1.5 leading-none">
            <span className="text-sm font-bold tracking-tight text-neutral-900">BridgeCabs</span>
          </div>
          <div className="text-[10px] text-neutral-400 font-medium mt-0.5">{subtitle}</div>
        </div>
      </div>

      {/* Navigation Sections */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5 text-xs font-semibold">
        {visibleGroups.map((group) => (
          <div key={group.title} className="space-y-1">
            <div className="px-3 text-[10px] font-bold tracking-wider text-neutral-600 uppercase">
              {group.title}
            </div>
            {group.items.map((item) => {
              const Icon = item.icon
              const active = activeSection === item.id
              return (
                <Link
                  key={item.id}
                  to={item.to}
                  className={`flex items-center gap-2.5 rounded-lg px-3 py-2 transition ${
                    active
                      ? 'bg-[#C4161C] text-white shadow-xs font-bold'
                      : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900'
                  }`}
                >
                  <Icon className={`size-4 ${active ? 'text-white' : 'text-neutral-400'}`} />
                  <span>{item.label}</span>
                </Link>
              )
            })}
          </div>
        ))}
      </div>

      {/* User Footer Profile */}
      <div className="border-t border-neutral-200 p-3 bg-neutral-50/70">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-full bg-[#C4161C] font-bold text-xs text-white">
              {userInitials}
            </div>
            <div>
              <div className="font-bold text-xs text-neutral-900">{userName}</div>
              <div className="text-[10px] font-semibold text-neutral-400">{roleLabel}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              void logout().finally(() => navigate('/login'))
            }}
            title="Sign out"
            className="flex size-7 items-center justify-center rounded-full text-neutral-400 hover:bg-neutral-200 hover:text-neutral-700 transition cursor-pointer"
          >
            <LogOut className="size-4" />
          </button>
        </div>
      </div>
    </aside>
  )
}
