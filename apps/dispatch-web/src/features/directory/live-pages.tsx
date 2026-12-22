import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { canAccessSection } from '@/app/permissions'
import { getAccessToken, useSession } from '@/app/session'
import { env } from '@/lib/env'

export type Row = Record<string, unknown>

export async function staffJson(path: string, init?: RequestInit) {
  const headers = new Headers(init?.headers)
  headers.set('X-Client', 'web')
  const token = getAccessToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (init?.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  const response = await fetch(`${env.apiOrigin}/api/v1${path}`, { ...init, headers, credentials: 'include' })
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    const message = body && typeof body === 'object' && 'message' in body ? String(body.message) : `Request failed (${response.status})`
    throw new Error(message)
  }
  return body
}

export function rowsOf(body: unknown): Row[] {
  if (Array.isArray(body)) return body as Row[]
  if (body && typeof body === 'object' && Array.isArray((body as { data?: unknown }).data)) {
    return (body as { data: Row[] }).data
  }
  return []
}

export function text(value: unknown, fallback = '—') {
  if (value == null || value === '') return fallback
  return String(value)
}

export function useBranchQuery() {
  const profile = useSession((state) => state.profile)
  const branchId = useSession((state) => state.branchId)
  const id = profile?.role.name === 'super_admin' ? (branchId ?? profile.branch?.id) : profile?.branch?.id
  return id ? `branchId=${encodeURIComponent(id)}` : ''
}

export function PageFrame({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  const role = useSession((state) => state.profile?.role.name)
  return (
    <main className="h-full overflow-auto bg-[#F3F4F6] p-4 pb-24 sm:p-6">
      {canAccessSection(role, 'dispatch') ? (
        <Link to="/dispatch" className="text-xs font-semibold text-[#C4161C]">
          Back to dispatch
        </Link>
      ) : null}
      <h1 className="mt-1 text-xl font-bold text-neutral-900">{title}</h1>
      <p className="mb-4 max-w-2xl text-sm text-neutral-500">{hint}</p>
      {children}
    </main>
  )
}

export function Panel({ children }: { children: ReactNode }) {
  return <section className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-xs">{children}</section>
}

export function Notice({ message }: { message: string }) {
  return <p className="px-4 py-8 text-sm text-neutral-500">{message}</p>
}

export function LiveDashboardPage() {
  const branch = useBranchQuery()
  const query = branch ? `?${branch}` : ''
  const metrics = useQuery({ queryKey: ['dash-metrics', branch], queryFn: () => staffJson(`/dashboard/metrics${query}`) })
  const daily = useQuery({ queryKey: ['dash-daily', branch], queryFn: () => staffJson(`/dashboard/daily-stats${query}`) })
  const source = useQuery({ queryKey: ['dash-source', branch], queryFn: () => staffJson(`/dashboard/booking-source${query}`) })
  const metric = (metrics.data ?? {}) as Row
  const today = (daily.data ?? {}) as Row
  const sources = (source.data ?? {}) as Row
  const cards: Array<[string, unknown]> = [
    ['Registered passengers', metric.registeredPassengers],
    ['Registered vehicles', metric.registeredVehicles],
    ['Completed rides', metric.completedRides],
    ['Staff users', metric.registeredUsers],
    ['Rides today', today.totalRides],
    ['Active now', today.activeRides],
    ['Cancelled today', today.cancelledRides],
    ['Unpaid today', today.unpaidRides],
  ]
  return (
    <PageFrame title="Dashboard" hint="Today’s counts come from the branch dashboard. Use Screens to open drivers, passengers, or finance.">
      {metrics.isError ? <Notice message={(metrics.error as Error).message} /> : null}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(([label, value]) => (
          <Panel key={String(label)}>
            <div className="p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">{label}</p>
              <p className="mt-1 text-2xl font-bold">{metrics.isPending || daily.isPending ? '…' : text(value, '0')}</p>
            </div>
          </Panel>
        ))}
      </div>
      <Panel>
        <div className="grid gap-3 p-4 sm:grid-cols-3">
          <p className="text-sm"><span className="text-neutral-500">Dispatch</span> {text(sources.dispatch, '0')}</p>
          <p className="text-sm"><span className="text-neutral-500">Passenger app</span> {text(sources.passengerApp, '0')}</p>
          <p className="text-sm"><span className="text-neutral-500">Driver app</span> {text(sources.driverApp, '0')}</p>
        </div>
      </Panel>
    </PageFrame>
  )
}

export function LiveDriversPage() {
  const branch = useBranchQuery()
  const client = useQueryClient()
  const [reason, setReason] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const list = useQuery({
    queryKey: ['staff-drivers', branch],
    queryFn: () => staffJson(`/drivers?page=1&pageSize=50${branch ? `&${branch}` : ''}`),
  })
  const act = useMutation({
    mutationFn: async ({ id, path }: { id: string; path: 'approve' | 'suspend' }) => {
      const body = path === 'suspend' ? JSON.stringify({ reason: reason || 'Suspended from dispatch' }) : undefined
      return staffJson(`/drivers/${id}/${path}`, { method: 'POST', body })
    },
    onSuccess: () => {
      setSelected(null)
      void client.invalidateQueries({ queryKey: ['staff-drivers'] })
    },
  })
  const drivers = rowsOf(list.data)
  return (
    <PageFrame title="Drivers" hint="Approve a pending driver, suspend one with a reason, or reinstate a suspended driver. Approval needs the driver's required documents on file.">
      <label className="mb-3 block text-sm">
        <span className="font-semibold">Suspend reason</span>
        <input value={reason} onChange={(event) => setReason(event.target.value)} className="mt-1 w-full max-w-md rounded-lg border border-neutral-300 px-3 py-2" />
      </label>
      <Panel>
        {list.isPending ? <Notice message="Loading drivers…" /> : null}
        {list.isError ? <Notice message={(list.error as Error).message} /> : null}
        {!list.isPending && drivers.length === 0 ? <Notice message="No drivers in this branch." /> : null}
        <ul className="divide-y divide-neutral-100">
          {drivers.map((driver) => {
            const id = text(driver.id)
            return (
              <li key={id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div>
                  <p className="font-semibold">{text(driver.firstName)} {text(driver.lastName, '')}</p>
                  <p className="text-xs text-neutral-500">{text(driver.phone)} · {text(driver.status)}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {driver.status === 'PENDING_APPROVAL' ? (
                    <button type="button" disabled={act.isPending} className="rounded-lg bg-emerald-700 px-2 py-1 text-xs font-semibold text-white disabled:opacity-40" onClick={() => act.mutate({ id, path: 'approve' })}>
                      Approve
                    </button>
                  ) : null}
                  {driver.status === 'SUSPENDED' ? (
                    <button type="button" disabled={act.isPending} className="rounded-lg border px-2 py-1 text-xs font-semibold disabled:opacity-40" onClick={() => act.mutate({ id, path: 'approve' })}>
                      Reinstate
                    </button>
                  ) : null}
                  {driver.status === 'APPROVED' ? (
                    selected === id ? (
                      <>
                        <button type="button" disabled={act.isPending} className="rounded-lg bg-[#C4161C] px-2 py-1 text-xs font-semibold text-white disabled:opacity-40" onClick={() => act.mutate({ id, path: 'suspend' })}>
                          Confirm suspend
                        </button>
                        <button type="button" className="rounded-lg border px-2 py-1 text-xs font-semibold" onClick={() => setSelected(null)}>
                          Keep active
                        </button>
                      </>
                    ) : (
                      <button type="button" className="rounded-lg border px-2 py-1 text-xs font-semibold" onClick={() => setSelected(id)}>
                        Suspend
                      </button>
                    )
                  ) : null}
                </div>
              </li>
            )
          })}
        </ul>
        {act.isError ? <p className="px-4 py-2 text-sm text-[#C4161C]">{(act.error as Error).message}</p> : null}
      </Panel>
    </PageFrame>
  )
}

export function LivePassengersPage() {
  const branch = useBranchQuery()
  const client = useQueryClient()
  const [reason, setReason] = useState('')
  const [search, setSearch] = useState('')
  const term = search.trim()
  const list = useQuery({
    queryKey: ['staff-passengers', branch, term],
    queryFn: () => staffJson(`/passengers?page=1&pageSize=50${term ? `&search=${encodeURIComponent(term)}` : ''}`),
  })
  const block = useMutation({
    mutationFn: ({ id, blocked }: { id: string; blocked: boolean }) =>
      staffJson(`/passengers/${id}/${blocked ? 'unblock' : 'block'}`, {
        method: 'POST',
        body: JSON.stringify({ reason: reason.trim() || (blocked ? 'Unblocked from dispatch' : 'Blocked from dispatch') }),
      }),
    onSuccess: () => {
      setReason('')
      void client.invalidateQueries({ queryKey: ['staff-passengers'] })
    },
  })
  const passengers = rowsOf(list.data)
  return (
    <PageFrame title="Passengers" hint="Search by name or phone. Block keeps the account and stops new bookings; unblock lets them book again.">
      <div className="mb-3 flex flex-col gap-3 sm:flex-row">
        <label className="block flex-1 text-sm">
          <span className="font-semibold">Search</span>
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name or phone" className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2" />
        </label>
        <label className="block flex-1 text-sm">
          <span className="font-semibold">Reason (optional)</span>
          <input value={reason} onChange={(event) => setReason(event.target.value)} className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2" />
        </label>
      </div>
      <Panel>
        {list.isPending ? <Notice message="Loading passengers…" /> : null}
        {list.isError ? <Notice message={(list.error as Error).message} /> : null}
        {!list.isPending && passengers.length === 0 ? <Notice message={term ? 'No passengers match that search.' : 'No passengers yet.'} /> : null}
        <ul className="divide-y divide-neutral-100">
          {passengers.map((person) => (
            <li key={text(person.id)} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div>
                <p className="font-semibold">{text(person.firstName)} {text(person.lastName, '')}</p>
                <p className="text-xs text-neutral-500">{text(person.phone)} · {person.blocked ? 'Blocked' : 'Active'}</p>
              </div>
              <button
                type="button"
                disabled={block.isPending}
                className={`rounded-lg px-2 py-1 text-xs font-semibold disabled:opacity-40 ${person.blocked ? 'border' : 'bg-[#C4161C] text-white'}`}
                onClick={() => block.mutate({ id: text(person.id), blocked: Boolean(person.blocked) })}
              >
                {person.blocked ? 'Unblock' : 'Block'}
              </button>
            </li>
          ))}
        </ul>
        {block.isError ? <p className="px-4 py-2 text-sm text-[#C4161C]">{(block.error as Error).message}</p> : null}
      </Panel>
    </PageFrame>
  )
}

export function LiveVehiclesPage() {
  const branch = useBranchQuery()
  const list = useQuery({
    queryKey: ['staff-vehicles', branch],
    queryFn: () => staffJson(`/vehicles?page=1&pageSize=50${branch ? `&${branch}` : ''}`),
  })
  const vehicles = rowsOf(list.data)
  return (
    <PageFrame title="Vehicles" hint="Each row is a vehicle in the branch. Unit and plate come from the fleet record.">
      <Panel>
        {list.isPending ? <Notice message="Loading vehicles…" /> : null}
        {list.isError ? <Notice message={(list.error as Error).message} /> : null}
        {!list.isPending && vehicles.length === 0 ? <Notice message="No vehicles in this branch." /> : null}
        <ul className="divide-y divide-neutral-100">
          {vehicles.map((vehicle) => (
            <li key={text(vehicle.id)} className="px-4 py-3">
              <p className="font-semibold">Unit {text(vehicle.unitNumber)} · {text(vehicle.plateNumber)}</p>
              <p className="text-xs text-neutral-500">{text(vehicle.year)} {text(vehicle.color, '')} · {vehicle.active === false ? 'Inactive' : 'Active'}</p>
            </li>
          ))}
        </ul>
      </Panel>
    </PageFrame>
  )
}

const TICKET_NEXT: Record<string, string[]> = {
  OPEN: ['IN_PROGRESS', 'RESOLVED', 'CLOSED'],
  IN_PROGRESS: ['RESOLVED', 'CLOSED', 'OPEN'],
  RESOLVED: ['CLOSED', 'OPEN'],
  CLOSED: ['OPEN'],
}

const TICKET_ACTION: Record<string, string> = {
  OPEN: 'Reopen',
  IN_PROGRESS: 'Start work',
  RESOLVED: 'Mark resolved',
  CLOSED: 'Close',
}

export function LiveSupportPage() {
  const branch = useBranchQuery()
  const client = useQueryClient()
  const [reply, setReply] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const list = useQuery({
    queryKey: ['staff-tickets', branch],
    queryFn: () => staffJson(`/support/tickets?page=1&pageSize=50${branch ? `&${branch}` : ''}`),
  })
  const detail = useQuery({
    queryKey: ['staff-ticket', openId],
    enabled: openId !== null,
    queryFn: () => staffJson(`/support/tickets/${openId}`),
  })
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['staff-tickets'] })
    void client.invalidateQueries({ queryKey: ['staff-ticket', openId] })
  }
  const send = useMutation({
    mutationFn: () => staffJson(`/support/tickets/${openId}/messages`, { method: 'POST', body: JSON.stringify({ body: reply.trim() }) }),
    onSuccess: () => {
      setReply('')
      refresh()
    },
  })
  const setStatus = useMutation({
    mutationFn: (status: string) => staffJson(`/support/tickets/${openId}/status`, { method: 'POST', body: JSON.stringify({ status }) }),
    onSuccess: refresh,
  })
  const tickets = rowsOf(list.data)
  const messages = rowsOf((detail.data as Row | undefined)?.messages)
  return (
    <PageFrame title="Support" hint="Open tickets for this branch. Pick one and send a reply.">
      <Panel>
        {list.isPending ? <Notice message="Loading tickets…" /> : null}
        {list.isError ? <Notice message={(list.error as Error).message} /> : null}
        {!list.isPending && tickets.length === 0 ? <Notice message="No support tickets." /> : null}
        <ul className="divide-y divide-neutral-100">
          {tickets.map((ticket) => {
            const id = text(ticket.id)
            return (
              <li key={id} className="px-4 py-3">
                <button type="button" className="text-left" onClick={() => setOpenId(openId === id ? null : id)}>
                  <p className="font-semibold">{text(ticket.number)} · {text(ticket.subject)}</p>
                  <p className="text-xs text-neutral-500">{text(ticket.status)} · {text(ticket.priority)}</p>
                </button>
                {openId === id ? (
                  <div className="mt-2 space-y-2">
                    {detail.isPending ? <p className="text-xs text-neutral-500">Loading conversation…</p> : null}
                    {detail.isError ? <p className="text-xs text-[#C4161C]">{(detail.error as Error).message}</p> : null}
                    {!detail.isPending && messages.length === 0 ? <p className="text-xs text-neutral-500">No messages yet.</p> : null}
                    <ul className="space-y-1.5">
                      {messages.map((message) => (
                        <li key={text(message.id)} className={`rounded-lg px-3 py-2 text-sm ${message.senderType === 'STAFF' ? 'bg-red-50' : 'bg-neutral-100'}`}>
                          <p className="text-[11px] font-semibold text-neutral-500">
                            {text(message.senderType)} · {new Date(text(message.createdAt, '')).toLocaleString()}
                          </p>
                          <p className="whitespace-pre-wrap">{text(message.body)}</p>
                        </li>
                      ))}
                    </ul>
                    <div className="flex flex-wrap gap-2">
                      {(TICKET_NEXT[text(ticket.status)] ?? []).map((status) => (
                        <button
                          key={status}
                          type="button"
                          disabled={setStatus.isPending}
                          className="rounded-lg border px-2 py-1 text-xs font-semibold disabled:opacity-40"
                          onClick={() => setStatus.mutate(status)}
                        >
                          {TICKET_ACTION[status]}
                        </button>
                      ))}
                    </div>
                    <form
                      className="flex flex-col gap-2 sm:flex-row"
                      onSubmit={(event) => {
                        event.preventDefault()
                        if (reply.trim()) send.mutate()
                      }}
                    >
                      <input value={reply} onChange={(event) => setReply(event.target.value)} placeholder="Reply" className="min-w-0 flex-1 rounded-lg border border-neutral-300 px-3 py-2 text-sm" />
                      <button type="submit" disabled={send.isPending || !reply.trim()} className="rounded-lg bg-[#C4161C] px-3 py-2 text-sm font-semibold text-white disabled:opacity-40">
                        {send.isPending ? 'Sending…' : 'Send reply'}
                      </button>
                    </form>
                    {setStatus.isError ? <p className="text-xs text-[#C4161C]">{(setStatus.error as Error).message}</p> : null}
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
        {send.isError ? <p className="px-4 py-2 text-sm text-[#C4161C]">{(send.error as Error).message}</p> : null}
      </Panel>
    </PageFrame>
  )
}
