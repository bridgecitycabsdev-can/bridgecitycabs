import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, Car, ChevronDown, Headphones, Menu } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { z } from 'zod'
import { getAccessToken, useSession } from '@/app/session'
import { env } from '@/lib/env'
import { UserMenu } from '@/features/auth/user-menu'
import { openScreenMenu } from '@/features/nav/screen-menu'
import { BookingLists } from '@/features/bookings/booking-lists'
import { BranchClock } from '@/features/bookings/BranchClock'
import { ClosedJobsModal } from '@/features/bookings/ClosedJobsModal'
import { JobDetailsModal } from '@/features/bookings/JobDetailsModal'
import { PaymentPendingJobsModal } from '@/features/bookings/PaymentPendingJobsModal'
import { useBookingUi } from '@/features/bookings/selection'
import { TimeoutJobsModal } from '@/features/bookings/TimeoutJobsModal'
import { NewJobPanel } from '@/features/dispatch/drafts/NewJobPanel'
import { dispatchConfigSchema } from '@/features/dispatch/drafts/schema'
import { BranchSelect } from '@/features/fleet/branch-select'
import { FleetChips } from '@/features/fleet/chips'
import { DriverTable } from '@/features/fleet/driver-table'
import { FleetMap } from '@/features/fleet/fleet-map'
import { FleetSocketProvider } from '@/features/fleet/socket-provider'
import { FLEET_CONN_LABEL, useFleet, type FleetConn } from '@/features/fleet/store'
import { useFleetDrivers } from '@/features/fleet/use-fleet-drivers'
import { api, jsonBody } from '@/lib/api'

const CONN_DOT: Record<FleetConn, string> = {
  live: 'var(--color-success)',
  reconnecting: '#B86E00',
  offline: 'var(--color-danger)',
}

export function ConsolePage() {
  return (
    <FleetSocketProvider>
      <ConsoleLayout />
    </FleetSocketProvider>
  )
}

function ConsoleLayout() {
  const profile = useSession((state) => state.profile)
  const conn = useFleet((state) => state.conn)
  const fleet = useFleetDrivers()
  const toast = useBookingUi((state) => state.toast)
  const setToast = useBookingUi((state) => state.setToast)
  const branchId = useBranchId()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const fleetRef = useRef<HTMLDivElement>(null)
  const [showConfig, setShowConfig] = useState(false)
  const [notesOpen, setNotesOpen] = useState(false)

  const config = useQuery({
    queryKey: ['dispatch-config', branchId],
    enabled: Boolean(branchId),
    queryFn: async () => {
      const result = await api.GET('/api/v1/config/dispatch', {
        params: { query: { branchId: branchId! } },
      })
      if (!result.response.ok) throw new Error('Could not load dispatch rules')
      return dispatchConfigSchema.parse(await jsonBody(result))
    },
  })
  const timezone = config.data?.timezone ?? 'America/Edmonton'
  const supportCount = useQuery({
    queryKey: ['support-pending', branchId],
    enabled: Boolean(branchId),
    refetchInterval: 30_000,
    queryFn: () => staffGet(branchId ? `/support/tickets/pending-count?branchId=${branchId}` : '/support/tickets/pending-count', countSchema),
  })
  const notes = useQuery({
    queryKey: ['staff-notifications'],
    enabled: notesOpen,
    queryFn: () => staffGet('/notifications?page=1&pageSize=8', notesSchema),
  })

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 3200)
    return () => window.clearTimeout(timer)
  }, [setToast, toast])

  const branchTitle = profile?.branch?.name ?? 'Lethbridge Branch (YQL)'

  return (
    <div className="relative flex h-full flex-col bg-[#F3F4F6] text-neutral-900 font-sans antialiased overflow-hidden">
      {/* Top Application Header Bar */}
      <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-neutral-200/90 bg-white px-3 py-2 sm:px-4 shadow-xs z-20">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            aria-label="Open menu"
            onClick={() => openScreenMenu()}
            className="inline-flex size-9 items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-800 shadow-xs"
          >
            <Menu className="size-4" />
          </button>
          <div className="flex size-9 items-center justify-center rounded-xl bg-[#C4161C] text-white shadow-xs">
            <Car className="size-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 leading-none">
              <span className="text-sm font-bold tracking-tight text-neutral-900">BridgeCabs Dispatch</span>
              <span className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-neutral-600">
                OPS v4.8
              </span>
            </div>
            <div className="mt-0.5 hidden truncate text-[10px] font-medium text-neutral-500 sm:block">
              Lethbridge Regional Urban Network
            </div>
          </div>
        </div>

        <div className="flex max-w-full flex-wrap items-center justify-end gap-2">
          <div className="flex max-w-full items-center gap-1.5 rounded-full border border-neutral-200 bg-neutral-50 px-3 py-1 text-xs font-semibold text-neutral-800">
            <span className="size-2 rounded-full bg-[#C4161C]" />
            {profile?.role.name === 'super_admin' ? (
              <BranchSelect />
            ) : (
              <span className="truncate">{branchTitle}</span>
            )}
            <ChevronDown className="size-3 text-neutral-400" />
          </div>
          <button
            type="button"
            onClick={() => navigate('/support')}
            className="inline-flex items-center gap-1.5 rounded-full border border-red-200/80 bg-red-50/60 px-2.5 py-1 text-xs font-semibold text-[#C4161C]"
          >
            <Headphones className="size-3" />
            <span>Support</span>
            {(supportCount.data?.count ?? 0) > 0 ? (
              <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[#C4161C] px-1 text-[10px] font-bold text-white">
                {supportCount.data!.count > 99 ? '99+' : supportCount.data!.count}
              </span>
            ) : null}
          </button>
          <div className="hidden items-center rounded-full border border-neutral-200 bg-neutral-50 px-3 py-1 xl:flex">
            <BranchClock timezone={timezone} />
          </div>
          <div
            className="hidden items-center gap-1.5 rounded-full border border-emerald-200/80 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 sm:inline-flex"
            data-health={conn}
          >
            <span className="size-2 rounded-full" style={{ background: CONN_DOT[conn] }} />
            <span>{FLEET_CONN_LABEL[conn]}</span>
          </div>
          <button
            type="button"
            onClick={() => setShowConfig((open) => !open)}
            className={`rounded-full px-3 py-1 text-xs font-semibold ${
              showConfig ? 'bg-neutral-900 text-white' : 'border border-neutral-200 text-neutral-600'
            }`}
          >
            Rules
          </button>
          <button
            type="button"
            aria-label="Notifications"
            aria-expanded={notesOpen}
            onClick={() => setNotesOpen((open) => !open)}
            className="relative flex size-8 items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-600 shadow-xs hover:text-neutral-900"
          >
            <Bell className="size-4" />
          </button>
          <UserMenu />
        </div>
      </header>

      {notesOpen ? (
        <div className="absolute right-3 top-16 z-40 w-[min(22rem,calc(100vw-1.5rem))] rounded-xl border border-neutral-200 bg-white p-3 shadow-xl">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-semibold">Notifications</p>
            <button
              type="button"
              className="text-xs font-semibold text-[#C4161C]"
              onClick={() => {
                void staffPost('/notifications/read-all').then(() => {
                  void queryClient.invalidateQueries({ queryKey: ['staff-notifications'] })
                })
              }}
            >
              Mark all read
            </button>
          </div>
          {notes.isPending ? <p className="text-xs text-neutral-500">Loading…</p> : null}
          {notes.isError ? <p className="text-xs text-red-600">Could not load notifications.</p> : null}
          <ul className="max-h-80 space-y-2 overflow-auto">
            {(notes.data?.data ?? []).map((note) => (
              <li key={note.id} className="rounded-lg border border-neutral-100 px-2 py-1.5">
                <p className="text-xs font-semibold">{note.title}</p>
                <p className="text-xs text-neutral-500">{note.body}</p>
              </li>
            ))}
            {notes.data && notes.data.data.length === 0 ? (
              <li className="text-xs text-neutral-500">No notifications.</li>
            ) : null}
          </ul>
        </div>
      ) : null}

      {showConfig ? (
        <section className="min-h-0 flex-1 overflow-auto bg-white p-4 sm:p-6">
          <h2 className="text-base font-bold">Dispatch rules</h2>
          <p className="mt-1 text-sm text-neutral-500">Loaded for this branch. Changes are made in the API, not on this board.</p>
          {config.isPending ? <p className="mt-4 text-sm text-neutral-500">Loading rules…</p> : null}
          {config.isError ? <p className="mt-4 text-sm text-red-600">Could not load dispatch rules.</p> : null}
          {config.data ? (
            <dl className="mt-4 grid gap-3 sm:grid-cols-2">
              <ConfigCell label="Timezone" value={config.data.timezone} />
              <ConfigCell label="Offer timeout" value={`${config.data.offerTimeoutSeconds}s`} />
              <ConfigCell label="Schedule lead" value={`${config.data.scheduleMinLeadMinutes} min`} />
              <ConfigCell label="Schedule window" value={`${config.data.scheduleMaxDays} days`} />
              <ConfigCell label="Fixed fare cap" value={`$${(config.data.fixedFareMaxCents / 100).toFixed(2)}`} />
              <ConfigCell label="Auto dispatch" value={config.data.autoDispatchDefault ? 'On' : 'Off'} />
              <ConfigCell label="Payment pending" value={String(config.data.paymentPendingAlertCount)} />
            </dl>
          ) : null}
        </section>
      ) : (
      <div className="grid min-h-0 flex-1 auto-rows-max grid-cols-1 overflow-auto lg:auto-rows-auto lg:grid-cols-[minmax(18rem,23rem)_minmax(0,1fr)_minmax(16rem,26rem)] lg:overflow-hidden divide-y lg:divide-y-0 lg:divide-x divide-neutral-200">
        {/* Left Column: New Dispatch Job Panel */}
        <aside className="flex min-h-0 flex-col bg-white overflow-hidden">
          <NewJobPanel />
        </aside>

        {/* Center Column: Live Map & Driver Telemetry */}
        <section className="flex min-h-0 flex-col bg-white overflow-hidden">
          {/* Top: Fleet Map */}
          <div className="relative min-h-[28rem] flex-1 bg-slate-50">
            <FleetMap />
            {/* Status chips overlay on top of map */}
            <div className="pointer-events-none absolute inset-x-0 top-0 z-10 p-3">
              <div className="pointer-events-auto flex items-center justify-start">
                <FleetChips />
              </div>
            </div>
          </div>

          {/* Bottom: Live Driver Telemetry Table */}
          <div ref={fleetRef} className="flex h-56 shrink-0 flex-col border-t border-neutral-200 bg-white lg:h-52">
            {fleet.isError ? (
              <p className="text-destructive px-3 py-2 text-xs">Could not load the fleet.</p>
            ) : null}
            <div className="min-h-0 flex-1">
              <DriverTable />
            </div>
          </div>
        </section>

        {/* Right Column: Active Jobs Board */}
        <aside className="flex min-h-0 flex-col bg-white overflow-hidden">
          <BookingLists />
        </aside>
      </div>
      )}

      {/* Operational Modals */}
      <JobDetailsModal />
      <TimeoutJobsModal />
      <PaymentPendingJobsModal />
      <ClosedJobsModal />

      {/* Floating Global Toast */}
      {toast ? (
        <div
          role="status"
          className="bg-neutral-900 text-white fixed bottom-4 left-1/2 z-[60] max-w-sm -translate-x-1/2 rounded-lg px-4 py-2.5 text-xs font-semibold shadow-xl flex items-center gap-2 animate-fade-in"
        >
          <span className="size-2 rounded-full bg-emerald-400" />
          <span>{toast}</span>
        </div>
      ) : null}
    </div>
  )
}

const countSchema = z.object({ count: z.number() })
const notesSchema = z.object({
  data: z.array(z.object({ id: z.string(), title: z.string(), body: z.string() })),
})

function staffHeaders() {
  const token = getAccessToken()
  const headers = new Headers({ Accept: 'application/json', 'X-Client': 'web' })
  if (token) headers.set('Authorization', `Bearer ${token}`)
  return headers
}

async function staffGet<T>(path: string, schema: z.ZodType<T>) {
  const response = await fetch(`${env.apiOrigin}/api/v1${path}`, {
    credentials: 'include',
    headers: staffHeaders(),
  })
  if (!response.ok) throw new Error('Request failed')
  return schema.parse(await response.json())
}

async function staffPost(path: string) {
  await fetch(`${env.apiOrigin}/api/v1${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: staffHeaders(),
  })
}

function ConfigCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-neutral-200 px-3 py-2">
      <dt className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">{label}</dt>
      <dd className="mt-1 text-sm font-semibold">{value}</dd>
    </div>
  )
}

function useBranchId() {
  const role = useSession((state) => state.profile?.role.name)
  const selected = useSession((state) => state.branchId)
  const own = useSession((state) => state.profile?.branch?.id)
  return role === 'super_admin' ? selected : (own ?? null)
}
