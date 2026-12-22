import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { getAccessToken, useSession } from '@/app/session'
import { formatMoney } from '@/features/bookings/booking-detail'
import { Notice, PageFrame, Panel, rowsOf, staffJson, text, useBranchQuery, type Row } from '@/features/directory/live-pages'
import { dollarsToCents } from '@/features/dispatch/drafts/schema'
import { env } from '@/lib/env'

const inputClass = 'mt-0.5 w-full rounded-md border border-neutral-300 px-2 py-1.5 text-sm'
const primaryButton = 'rounded-md bg-[#C4161C] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40'
const plainButton = 'rounded-md border px-2 py-1 text-xs font-semibold disabled:opacity-40'

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-xs">
      <span className="font-semibold text-neutral-600">{label}</span>
      {children}
    </label>
  )
}

function ErrorLine({ error }: { error: unknown }) {
  if (!error) return null
  return <p className="px-4 py-2 text-sm text-[#C4161C]">{(error as Error).message}</p>
}

function money(value: unknown) {
  return formatMoney(typeof value === 'number' ? value : null)
}

function day(value: unknown) {
  if (typeof value !== 'string' || !value) return '—'
  return new Date(value).toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' })
}

function cents(value: string, label: string): number {
  const result = dollarsToCents(value || '0')
  if (result === null || Number.isNaN(result)) throw new Error(`${label} must be a dollar amount like 5.00.`)
  return result
}

function wholeNumber(value: string, label: string): number | undefined {
  if (!value.trim()) return undefined
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < 1) throw new Error(`${label} must be a whole number of 1 or more.`)
  return parsed
}

function withBranch(path: string, branch: string) {
  if (!branch) return path
  return `${path}${path.includes('?') ? '&' : '?'}${branch}`
}

const EMPTY_PROMO = { code: '', type: 'PERCENT', value: '', maxDiscount: '', minSubtotal: '', usageTotal: '', usagePerPassenger: '1' }

export function LivePromoCodesPage() {
  const branch = useBranchQuery()
  const client = useQueryClient()
  const [form, setForm] = useState(EMPTY_PROMO)
  const [creating, setCreating] = useState(false)

  const list = useQuery({
    queryKey: ['promo-codes', branch],
    queryFn: () => staffJson('/promo-codes?page=1&pageSize=100'),
  })
  const refresh = () => void client.invalidateQueries({ queryKey: ['promo-codes'] })
  const create = useMutation({
    mutationFn: () => {
      const code = form.code.trim().toUpperCase()
      if (!/^[A-Z0-9_-]{3,40}$/.test(code)) throw new Error('Code must be 3–40 letters, numbers, dashes or underscores.')
      const body: Record<string, unknown> = {
        code,
        type: form.type,
        branchId: new URLSearchParams(branch).get('branchId') ?? undefined,
        minSubtotalCents: cents(form.minSubtotal, 'Minimum trip'),
        usageLimitTotal: wholeNumber(form.usageTotal, 'Total uses'),
        usageLimitPerPassenger: wholeNumber(form.usagePerPassenger, 'Uses per passenger'),
        active: true,
      }
      if (form.type === 'PERCENT') {
        const percent = Number(form.value)
        if (!(percent > 0 && percent <= 100)) throw new Error('Percent off must be between 1 and 100.')
        body.valueBps = Math.round(percent * 100)
        if (form.maxDiscount.trim()) body.maxDiscountCents = cents(form.maxDiscount, 'Maximum discount')
      } else {
        body.valueCents = cents(form.value, 'Amount off')
        if (!body.valueCents) throw new Error('Amount off must be more than $0.')
      }
      return staffJson('/promo-codes', { method: 'POST', body: JSON.stringify(body) })
    },
    onSuccess: () => {
      setForm(EMPTY_PROMO)
      setCreating(false)
      refresh()
    },
  })
  const toggle = useMutation({
    mutationFn: (promo: Row) => staffJson(`/promo-codes/${text(promo.id)}`, { method: 'PATCH', body: JSON.stringify({ active: !promo.active }) }),
    onSuccess: refresh,
  })

  const promos = rowsOf(list.data)
  return (
    <PageFrame title="Promo codes" hint="Codes passengers enter in the app. Percent codes can be capped; fixed codes take a dollar amount off. Turn a code off to stop new redemptions.">
      <div className="mb-3">
        {creating ? (
          <Panel>
            <form
              className="grid gap-3 p-4 sm:grid-cols-4"
              onSubmit={(event) => {
                event.preventDefault()
                create.mutate()
              }}
            >
              <Field label="Code"><input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className={`${inputClass} uppercase`} /></Field>
              <Field label="Type">
                <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className={inputClass}>
                  <option value="PERCENT">Percent off</option>
                  <option value="FIXED">Amount off</option>
                </select>
              </Field>
              <Field label={form.type === 'PERCENT' ? 'Percent off (%)' : 'Amount off ($)'}>
                <input inputMode="decimal" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} className={inputClass} />
              </Field>
              {form.type === 'PERCENT' ? (
                <Field label="Maximum discount ($, optional)"><input inputMode="decimal" value={form.maxDiscount} onChange={(e) => setForm({ ...form, maxDiscount: e.target.value })} className={inputClass} /></Field>
              ) : <div />}
              <Field label="Minimum trip ($)"><input inputMode="decimal" value={form.minSubtotal} onChange={(e) => setForm({ ...form, minSubtotal: e.target.value })} placeholder="0" className={inputClass} /></Field>
              <Field label="Total uses (blank = unlimited)"><input inputMode="numeric" value={form.usageTotal} onChange={(e) => setForm({ ...form, usageTotal: e.target.value })} className={inputClass} /></Field>
              <Field label="Uses per passenger"><input inputMode="numeric" value={form.usagePerPassenger} onChange={(e) => setForm({ ...form, usagePerPassenger: e.target.value })} className={inputClass} /></Field>
              <div className="flex items-end gap-2">
                <button type="submit" disabled={create.isPending} className={primaryButton}>{create.isPending ? 'Saving…' : 'Create code'}</button>
                <button type="button" className={plainButton} onClick={() => setCreating(false)}>Cancel</button>
              </div>
            </form>
            <ErrorLine error={create.error} />
          </Panel>
        ) : (
          <button type="button" className={primaryButton} onClick={() => setCreating(true)}>New promo code</button>
        )}
      </div>
      <Panel>
        {list.isPending ? <Notice message="Loading promo codes…" /> : null}
        {list.isError ? <Notice message={(list.error as Error).message} /> : null}
        {!list.isPending && promos.length === 0 ? <Notice message="No promo codes yet." /> : null}
        <ul className="divide-y divide-neutral-100">
          {promos.map((promo) => {
            const off = promo.type === 'PERCENT'
              ? `${Number(promo.valueBps) / 100}% off${promo.maxDiscountCents ? ` (max ${money(promo.maxDiscountCents)})` : ''}`
              : `${money(promo.valueCents)} off`
            return (
              <li key={text(promo.id)} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <div>
                  <p className="font-mono font-semibold">{text(promo.code)} {promo.active ? null : <span className="font-sans text-xs text-neutral-400">(off)</span>}</p>
                  <p className="text-xs text-neutral-500">
                    {off} · min trip {money(promo.minSubtotalCents)} · used {text(promo.redeemedCount, '0')}
                    {promo.usageLimitTotal ? ` of ${text(promo.usageLimitTotal)}` : ''} · {text(promo.usageLimitPerPassenger, 'unlimited')} per passenger
                  </p>
                </div>
                <button type="button" disabled={toggle.isPending} className={plainButton} onClick={() => toggle.mutate(promo)}>
                  {promo.active ? 'Turn off' : 'Turn on'}
                </button>
              </li>
            )
          })}
        </ul>
        <ErrorLine error={toggle.error} />
      </Panel>
    </PageFrame>
  )
}

type BranchDraft = Record<'name' | 'city' | 'gst' | 'commission' | 'offerTimeout' | 'searchWindow' | 'townRadius', string> & { autoDispatch: boolean }

function branchDraft(branch: Row): BranchDraft {
  return {
    name: text(branch.name, ''),
    city: text(branch.city, ''),
    gst: String(Number(branch.gstRateBps ?? 0) / 100),
    commission: String(Number(branch.commissionBps ?? 0) / 100),
    offerTimeout: text(branch.offerTimeoutSeconds, ''),
    searchWindow: text(branch.searchWindowSeconds, ''),
    townRadius: text(branch.townRadiusKm, ''),
    autoDispatch: Boolean(branch.autoDispatchDefault),
  }
}

function percentBps(value: string, label: string) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < 0) throw new Error(`${label} must be a percentage like 5.`)
  return Math.round(parsed * 100)
}

function intIn(value: string, label: string, min: number, max: number) {
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) throw new Error(`${label} must be a whole number from ${min} to ${max}.`)
  return parsed
}

export function LiveBranchesPage() {
  const role = useSession((state) => state.profile?.role.name)
  const ownBranchId = useSession((state) => state.profile?.branch?.id)
  const isSuper = role === 'super_admin'
  const client = useQueryClient()
  const [editing, setEditing] = useState<{ id: string; draft: BranchDraft } | null>(null)
  const [newBranch, setNewBranch] = useState({ name: '', city: '' })

  const list = useQuery({ queryKey: ['branches-admin'], queryFn: () => staffJson('/branches') })
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['branches-admin'] })
    void client.invalidateQueries({ queryKey: ['branches'] })
  }
  const save = useMutation({
    mutationFn: () => {
      if (!editing) throw new Error('Nothing to save.')
      const { draft } = editing
      const body: Record<string, unknown> = {
        name: draft.name.trim(),
        city: draft.city.trim(),
        autoDispatchDefault: draft.autoDispatch,
        offerTimeoutSeconds: intIn(draft.offerTimeout, 'Offer timeout', 5, 120),
        searchWindowSeconds: intIn(draft.searchWindow, 'Search window', 30, 1800),
        townRadiusKm: intIn(draft.townRadius, 'Town radius', 1, 200),
      }
      if (isSuper) {
        body.gstRateBps = percentBps(draft.gst, 'Tax rate')
        body.commissionBps = percentBps(draft.commission, 'Commission')
      }
      return staffJson(`/branches/${editing.id}`, { method: 'PATCH', body: JSON.stringify(body) })
    },
    onSuccess: () => {
      setEditing(null)
      refresh()
    },
  })
  const create = useMutation({
    mutationFn: () => staffJson('/branches', { method: 'POST', body: JSON.stringify({ name: newBranch.name.trim(), city: newBranch.city.trim() }) }),
    onSuccess: () => {
      setNewBranch({ name: '', city: '' })
      refresh()
    },
  })
  const deactivate = useMutation({
    mutationFn: (id: string) => staffJson(`/branches/${id}/deactivate`, { method: 'PATCH', body: '{}' }),
    onSuccess: refresh,
  })

  const branches = rowsOf(list.data).filter((branch) => isSuper || branch.id === ownBranchId)
  const set = (patch: Partial<BranchDraft>) => editing && setEditing({ ...editing, draft: { ...editing.draft, ...patch } })

  return (
    <PageFrame title="Branches" hint="Dispatch settings for each branch. Offer timeout is how long a driver has to accept; the search window is how long auto dispatch keeps looking; the town radius decides inside versus out of town pricing.">
      {isSuper ? (
        <Panel>
          <form
            className="grid gap-3 p-4 sm:grid-cols-3"
            onSubmit={(event) => {
              event.preventDefault()
              if (newBranch.name.trim() && newBranch.city.trim()) create.mutate()
            }}
          >
            <Field label="New branch name"><input value={newBranch.name} onChange={(e) => setNewBranch({ ...newBranch, name: e.target.value })} className={inputClass} /></Field>
            <Field label="City"><input value={newBranch.city} onChange={(e) => setNewBranch({ ...newBranch, city: e.target.value })} className={inputClass} /></Field>
            <div className="flex items-end"><button type="submit" disabled={create.isPending} className={primaryButton}>Add branch</button></div>
          </form>
          <ErrorLine error={create.error} />
        </Panel>
      ) : null}
      <div className="mt-3">
        <Panel>
          {list.isPending ? <Notice message="Loading branches…" /> : null}
          {list.isError ? <Notice message={(list.error as Error).message} /> : null}
          <ul className="divide-y divide-neutral-100">
            {branches.map((branch) => {
              const id = text(branch.id)
              const draft = editing?.id === id ? editing.draft : null
              return (
                <li key={id} className="px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold">{text(branch.name)} · {text(branch.city)} {branch.active ? null : <span className="text-xs text-neutral-400">(inactive)</span>}</p>
                      <p className="text-xs text-neutral-500">
                        Tax {Number(branch.gstRateBps) / 100}% · commission {Number(branch.commissionBps) / 100}% · offer {text(branch.offerTimeoutSeconds)}s · search {text(branch.searchWindowSeconds)}s · town radius {text(branch.townRadiusKm)} km · auto dispatch {branch.autoDispatchDefault ? 'on' : 'off'} by default
                      </p>
                    </div>
                    <div className="flex gap-1.5">
                      <button type="button" className={plainButton} onClick={() => setEditing(draft ? null : { id, draft: branchDraft(branch) })}>{draft ? 'Close' : 'Edit settings'}</button>
                      {isSuper && branch.active ? (
                        <button type="button" disabled={deactivate.isPending} className={plainButton} onClick={() => window.confirm(`Deactivate ${text(branch.name)}?`) && deactivate.mutate(id)}>Deactivate</button>
                      ) : null}
                    </div>
                  </div>
                  {draft ? (
                    <form
                      className="mt-3 grid gap-3 rounded-lg bg-neutral-50 p-3 sm:grid-cols-4"
                      onSubmit={(event) => {
                        event.preventDefault()
                        save.mutate()
                      }}
                    >
                      <Field label="Name"><input value={draft.name} onChange={(e) => set({ name: e.target.value })} className={inputClass} /></Field>
                      <Field label="City"><input value={draft.city} onChange={(e) => set({ city: e.target.value })} className={inputClass} /></Field>
                      <Field label="Tax rate (%)"><input inputMode="decimal" disabled={!isSuper} value={draft.gst} onChange={(e) => set({ gst: e.target.value })} className={inputClass} /></Field>
                      <Field label="Commission (%)"><input inputMode="decimal" disabled={!isSuper} value={draft.commission} onChange={(e) => set({ commission: e.target.value })} className={inputClass} /></Field>
                      <Field label="Offer timeout (seconds)"><input inputMode="numeric" value={draft.offerTimeout} onChange={(e) => set({ offerTimeout: e.target.value })} className={inputClass} /></Field>
                      <Field label="Search window (seconds)"><input inputMode="numeric" value={draft.searchWindow} onChange={(e) => set({ searchWindow: e.target.value })} className={inputClass} /></Field>
                      <Field label="Town radius (km)"><input inputMode="numeric" value={draft.townRadius} onChange={(e) => set({ townRadius: e.target.value })} className={inputClass} /></Field>
                      <label className="flex items-center gap-2 self-end text-xs font-semibold text-neutral-600">
                        <input type="checkbox" checked={draft.autoDispatch} onChange={(e) => set({ autoDispatch: e.target.checked })} />
                        Auto dispatch new jobs by default
                      </label>
                      {!isSuper ? <p className="text-xs text-neutral-500 sm:col-span-4">Only a super admin can change tax or commission.</p> : null}
                      <div className="flex gap-2 sm:col-span-4">
                        <button type="submit" disabled={save.isPending} className={primaryButton}>{save.isPending ? 'Saving…' : 'Save settings'}</button>
                        <button type="button" className={plainButton} onClick={() => setEditing(null)}>Cancel</button>
                      </div>
                    </form>
                  ) : null}
                </li>
              )
            })}
          </ul>
          <ErrorLine error={save.error ?? deactivate.error} />
        </Panel>
      </div>
    </PageFrame>
  )
}

const AUDIT_ENTITIES = ['', 'driver', 'document', 'lease_agreement', 'promo_code', 'invoice', 'generated_report', 'user']

export function LiveAuditPage() {
  const [entity, setEntity] = useState('')
  const [page, setPage] = useState(1)
  const [openId, setOpenId] = useState<string | null>(null)
  const list = useQuery({
    queryKey: ['audit-logs', entity, page],
    queryFn: () => staffJson(`/audit-logs?page=${page}&pageSize=50${entity ? `&entity=${entity}` : ''}`),
  })
  const rows = rowsOf(list.data)
  const meta = ((list.data as Row | undefined)?.meta ?? {}) as Row
  const totalPages = Number(meta.totalPages ?? 1)
  return (
    <PageFrame title="Audit log" hint="Every audited staff action, newest first. Open a row to see what changed.">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <select value={entity} onChange={(e) => { setEntity(e.target.value); setPage(1) }} className="rounded-md border border-neutral-300 px-2 py-1.5 text-sm">
          {AUDIT_ENTITIES.map((value) => <option key={value || 'all'} value={value}>{value ? value.replace('_', ' ') : 'All records'}</option>)}
        </select>
        <span className="text-sm text-neutral-500">{text(meta.total, '0')} entries</span>
      </div>
      <Panel>
        {list.isPending ? <Notice message="Loading audit log…" /> : null}
        {list.isError ? <Notice message={(list.error as Error).message} /> : null}
        {!list.isPending && rows.length === 0 ? <Notice message="No audit entries." /> : null}
        <ul className="divide-y divide-neutral-100">
          {rows.map((row) => {
            const id = text(row.id)
            return (
              <li key={id} className="px-4 py-2">
                <button type="button" className="w-full text-left" onClick={() => setOpenId(openId === id ? null : id)}>
                  <p className="text-sm"><span className="font-semibold">{text(row.entity)}</span> {text(row.action).replace('_', ' ')} <span className="text-neutral-500">· {text(row.actorType)} · {new Date(text(row.createdAt, '')).toLocaleString()}</span></p>
                  <p className="font-mono text-[11px] text-neutral-400">{text(row.entityId)}</p>
                </button>
                {openId === id ? (
                  <div className="mt-2 grid gap-2 text-[11px] lg:grid-cols-2">
                    <pre className="max-h-64 overflow-auto rounded bg-neutral-50 p-2">{JSON.stringify(row.before ?? null, null, 2)}</pre>
                    <pre className="max-h-64 overflow-auto rounded bg-neutral-50 p-2">{JSON.stringify(row.after ?? null, null, 2)}</pre>
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
        {totalPages > 1 ? (
          <div className="flex items-center justify-between px-4 py-2 text-sm">
            <button type="button" disabled={page <= 1} className={plainButton} onClick={() => setPage(page - 1)}>Newer</button>
            <span>Page {page} of {totalPages}</span>
            <button type="button" disabled={page >= totalPages} className={plainButton} onClick={() => setPage(page + 1)}>Older</button>
          </div>
        ) : null}
      </Panel>
    </PageFrame>
  )
}

const ROLE_NAMES: Record<string, string> = {
  super_admin: 'Super Admin',
  branch_admin: 'Branch Admin',
  accounts_admin: 'Accounts Admin',
  dispatcher: 'Dispatcher',
  customer_care: 'Customer Care',
  hr_admin: 'HR Admin',
}

const EMPTY_USER = { email: '', displayName: '', password: '', roleId: '', branchId: '' }

export function LiveUsersPage() {
  const me = useSession((state) => state.profile?.id)
  const client = useQueryClient()
  const [form, setForm] = useState(EMPTY_USER)
  const [creating, setCreating] = useState(false)
  const users = useQuery({ queryKey: ['staff-users'], queryFn: () => staffJson('/users') })
  const roles = useQuery({ queryKey: ['staff-roles'], queryFn: () => staffJson('/users/roles') })
  const branches = useQuery({ queryKey: ['branches-admin'], queryFn: () => staffJson('/branches') })
  const refresh = () => void client.invalidateQueries({ queryKey: ['staff-users'] })

  const roleRows = rowsOf(roles.data)
  const superRoleId = text(roleRows.find((role) => role.name === 'super_admin')?.id, '')
  const create = useMutation({
    mutationFn: () => {
      if (!form.email.trim() || !form.displayName.trim() || !form.roleId) throw new Error('Fill in email, name and role.')
      if (form.password.length < 10) throw new Error('Temporary password must be at least 10 characters.')
      if (form.roleId !== superRoleId && !form.branchId) throw new Error('Pick the branch this person works in.')
      return staffJson('/users', {
        method: 'POST',
        body: JSON.stringify({ ...form, email: form.email.trim(), displayName: form.displayName.trim(), branchId: form.branchId || undefined }),
      })
    },
    onSuccess: () => {
      setForm(EMPTY_USER)
      setCreating(false)
      refresh()
    },
  })
  const changeRole = useMutation({
    mutationFn: ({ id, roleId }: { id: string; roleId: string }) => staffJson(`/users/${id}/role`, { method: 'PATCH', body: JSON.stringify({ roleId }) }),
    onSuccess: refresh,
  })
  const setActive = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) => staffJson(`/users/${id}/active`, { method: 'PATCH', body: JSON.stringify({ active }) }),
    onSuccess: refresh,
  })

  const people = rowsOf(users.data)
  return (
    <PageFrame title="Staff users" hint="Who can sign in to dispatch and what they can see. The role decides the screens; deactivating signs the person out and blocks new sign-ins.">
      <div className="mb-3">
        {creating ? (
          <Panel>
            <form
              className="grid gap-3 p-4 sm:grid-cols-3"
              onSubmit={(event) => {
                event.preventDefault()
                create.mutate()
              }}
            >
              <Field label="Email"><input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputClass} /></Field>
              <Field label="Name"><input value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} className={inputClass} /></Field>
              <Field label="Temporary password (10+ characters)"><input type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={inputClass} /></Field>
              <Field label="Role">
                <select value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })} className={inputClass}>
                  <option value="">Select…</option>
                  {roleRows.map((role) => <option key={text(role.id)} value={text(role.id)}>{ROLE_NAMES[text(role.name)] ?? text(role.name)}</option>)}
                </select>
              </Field>
              <Field label="Branch">
                <select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })} className={inputClass}>
                  <option value="">{form.roleId === superRoleId ? 'All branches' : 'Select…'}</option>
                  {rowsOf(branches.data).map((branch) => <option key={text(branch.id)} value={text(branch.id)}>{text(branch.name)}</option>)}
                </select>
              </Field>
              <div className="flex items-end gap-2">
                <button type="submit" disabled={create.isPending} className={primaryButton}>{create.isPending ? 'Saving…' : 'Create user'}</button>
                <button type="button" className={plainButton} onClick={() => setCreating(false)}>Cancel</button>
              </div>
            </form>
            <ErrorLine error={create.error} />
          </Panel>
        ) : (
          <button type="button" className={primaryButton} onClick={() => setCreating(true)}>New staff user</button>
        )}
      </div>
      <Panel>
        {users.isPending ? <Notice message="Loading users…" /> : null}
        {users.isError ? <Notice message={(users.error as Error).message} /> : null}
        <ul className="divide-y divide-neutral-100">
          {people.map((person) => {
            const id = text(person.id)
            const role = (person.role ?? {}) as Row
            const branch = (person.branch ?? null) as Row | null
            const self = id === me
            return (
              <li key={id} className={`flex flex-wrap items-center justify-between gap-2 px-4 py-3 ${person.isActive ? '' : 'opacity-60'}`}>
                <div>
                  <p className="font-semibold">{text(person.displayName, text(person.email))} {self ? <span className="text-xs text-neutral-400">(you)</span> : null}</p>
                  <p className="text-xs text-neutral-500">{text(person.email)} · {branch ? text(branch.name) : 'All branches'} · {person.isActive ? 'Active' : 'Deactivated'}</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label={`Role for ${text(person.email)}`}
                    disabled={self || changeRole.isPending}
                    value={text(role.id, '')}
                    onChange={(e) => changeRole.mutate({ id, roleId: e.target.value })}
                    className="rounded-md border border-neutral-300 px-2 py-1 text-xs"
                  >
                    {roleRows.map((option) => <option key={text(option.id)} value={text(option.id)}>{ROLE_NAMES[text(option.name)] ?? text(option.name)}</option>)}
                  </select>
                  {!self ? (
                    <button type="button" disabled={setActive.isPending} className={plainButton} onClick={() => setActive.mutate({ id, active: !person.isActive })}>
                      {person.isActive ? 'Deactivate' : 'Reactivate'}
                    </button>
                  ) : null}
                </div>
              </li>
            )
          })}
        </ul>
        <ErrorLine error={changeRole.error ?? setActive.error} />
      </Panel>
    </PageFrame>
  )
}

const BRANCH_ACCOUNTS = [
  ['COMPANY_REVENUE', 'Company revenue'],
  ['GST_PAYABLE', 'Tax payable'],
  ['PAYMENT_CLEARING', 'Card payment clearing'],
  ['BANK_CLEARING', 'Bank clearing'],
  ['LEASE_RECEIVABLE', 'Lease receivable'],
] as const

export function LiveLedgerPage() {
  const branch = useBranchQuery()
  const branchId = new URLSearchParams(branch).get('branchId') ?? ''
  const role = useSession((state) => state.profile?.role.name)
  const canReverse = role === 'super_admin' || role === 'accounts_admin'
  const client = useQueryClient()
  const [kind, setKind] = useState('COMPANY_REVENUE')
  const [ownerId, setOwnerId] = useState('')
  const [page, setPage] = useState(1)

  const drivers = useQuery({ queryKey: ['ledger-drivers', branch], enabled: kind === 'DRIVER_BALANCE', queryFn: () => staffJson(withBranch('/drivers?page=1&pageSize=100', branch)) })
  const accounts = useQuery({ queryKey: ['corporate-accounts', branch], enabled: kind === 'ACCOUNTS_RECEIVABLE', queryFn: () => staffJson(withBranch('/corporate-accounts', branch)) })
  const needsOwner = kind === 'DRIVER_BALANCE' || kind === 'ACCOUNTS_RECEIVABLE'
  const key = needsOwner ? (ownerId ? `${kind}:${ownerId}` : '') : branchId ? `${kind}:${branchId}` : ''

  const entries = useQuery({
    queryKey: ['ledger-entries', key, page],
    enabled: key !== '',
    retry: false,
    queryFn: () => staffJson(`/finance/accounts/${encodeURIComponent(key)}/entries?page=${page}&pageSize=50`),
  })
  const reverse = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      staffJson(`/finance/transactions/${id}/reverse`, { method: 'POST', body: JSON.stringify({ reason }) }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['ledger-entries'] }),
  })

  const rows = rowsOf(entries.data)
  const meta = ((entries.data as Row | undefined)?.meta ?? {}) as Row
  const totalPages = Number(meta.totalPages ?? 1)
  const notFound = entries.isError && /not found/i.test((entries.error as Error).message)

  return (
    <PageFrame title="Ledger" hint="Double-entry ledger lines for one account, newest first. Positive amounts are debits, negative are credits. Reversing posts an equal and opposite transaction; nothing is deleted.">
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <Field label="Account">
          <select value={kind} onChange={(e) => { setKind(e.target.value); setOwnerId(''); setPage(1) }} className={inputClass}>
            {BRANCH_ACCOUNTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            <option value="DRIVER_BALANCE">Driver balance</option>
            <option value="ACCOUNTS_RECEIVABLE">Corporate receivable</option>
          </select>
        </Field>
        {kind === 'DRIVER_BALANCE' ? (
          <Field label="Driver">
            <select value={ownerId} onChange={(e) => { setOwnerId(e.target.value); setPage(1) }} className={inputClass}>
              <option value="">Select…</option>
              {rowsOf(drivers.data).map((driver) => <option key={text(driver.id)} value={text(driver.id)}>{text(driver.firstName)} {text(driver.lastName, '')}</option>)}
            </select>
          </Field>
        ) : null}
        {kind === 'ACCOUNTS_RECEIVABLE' ? (
          <Field label="Corporate account">
            <select value={ownerId} onChange={(e) => { setOwnerId(e.target.value); setPage(1) }} className={inputClass}>
              <option value="">Select…</option>
              {rowsOf(accounts.data).map((account) => <option key={text(account.id)} value={text(account.id)}>{text(account.name)}</option>)}
            </select>
          </Field>
        ) : null}
      </div>
      <Panel>
        {!key ? <Notice message={needsOwner ? 'Pick who to show.' : 'Pick a branch first.'} /> : null}
        {key && entries.isPending ? <Notice message="Loading ledger…" /> : null}
        {notFound ? <Notice message="No ledger activity on this account yet." /> : null}
        {entries.isError && !notFound ? <Notice message={(entries.error as Error).message} /> : null}
        {entries.isSuccess && rows.length === 0 ? <Notice message="No ledger activity on this account yet." /> : null}
        <ul className="divide-y divide-neutral-100">
          {rows.map((row) => {
            const tx = (row.transaction ?? {}) as Row
            const amount = Number(row.amountCents ?? 0)
            return (
              <li key={text(row.id)} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                <div>
                  <p className="text-sm">{text(tx.description, text(tx.kind))} {row.bookingTrackingId ? <span className="font-mono text-xs text-neutral-500">{text(row.bookingTrackingId)}</span> : null}</p>
                  <p className="text-xs text-neutral-500">{text(tx.kind)} · {new Date(text(row.createdAt, '')).toLocaleString()}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`font-semibold ${amount < 0 ? 'text-emerald-700' : ''}`}>{money(amount)}</span>
                  {canReverse && tx.kind !== 'REVERSAL' ? (
                    <button
                      type="button"
                      disabled={reverse.isPending}
                      className={plainButton}
                      onClick={() => {
                        const reason = window.prompt('Why are you reversing this transaction?')
                        if (reason?.trim()) reverse.mutate({ id: text(tx.id), reason: reason.trim() })
                      }}
                    >
                      Reverse
                    </button>
                  ) : null}
                </div>
              </li>
            )
          })}
        </ul>
        {totalPages > 1 ? (
          <div className="flex items-center justify-between px-4 py-2 text-sm">
            <button type="button" disabled={page <= 1} className={plainButton} onClick={() => setPage(page - 1)}>Newer</button>
            <span>Page {page} of {totalPages}</span>
            <button type="button" disabled={page >= totalPages} className={plainButton} onClick={() => setPage(page + 1)}>Older</button>
          </div>
        ) : null}
        <ErrorLine error={reverse.error} />
      </Panel>
    </PageFrame>
  )
}

const REPORT_STATUSES = ['', 'CLOSED', 'PAYMENT_PENDING', 'CANCELLED', 'NO_DRIVER_FOUND'] as const

function isoDay(offsetDays: number) {
  const value = new Date()
  value.setDate(value.getDate() + offsetDays)
  return value.toLocaleDateString('en-CA')
}

export function LiveReportsPage() {
  const branch = useBranchQuery()
  const [from, setFrom] = useState(isoDay(-7))
  const [to, setTo] = useState(isoDay(0))
  const [status, setStatus] = useState('')
  const [downloadError, setDownloadError] = useState<string | null>(null)

  const query = () => {
    const params = new URLSearchParams(branch)
    params.set('from', new Date(`${from}T00:00:00`).toISOString())
    const end = new Date(`${to}T00:00:00`)
    end.setDate(end.getDate() + 1)
    params.set('to', end.toISOString())
    if (status) params.set('status', status)
    return params
  }
  const report = useMutation({
    mutationFn: () => {
      if (!from || !to || from > to) throw new Error('Pick a start date on or before the end date.')
      return staffJson(`/reports/booking-report?${query().toString()}`)
    },
  })
  const download = async () => {
    setDownloadError(null)
    try {
      const params = query()
      params.set('format', 'csv')
      const token = getAccessToken()
      const response = await fetch(`${env.apiOrigin}/api/v1/reports/booking-report?${params.toString()}`, {
        headers: { 'X-Client': 'web', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        credentials: 'include',
      })
      if (!response.ok) throw new Error(`Download failed (${response.status})`)
      if (response.status === 202) throw new Error('This range is large; the report is being prepared in the background.')
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = `booking-report-${from}-to-${to}.csv`
      link.click()
      URL.revokeObjectURL(url)
    } catch (error) {
      setDownloadError((error as Error).message)
    }
  }

  const result = (report.data ?? null) as Row | null
  const rows = rowsOf(result?.rows)
  const columns = rows[0] ? Object.keys(rows[0]).filter((column) => column !== 'id').slice(0, 10) : []
  return (
    <PageFrame title="Reports" hint="Booking report for a date range. Preview it here, or download the CSV for the full set of columns.">
      <Panel>
        <form
          className="grid gap-3 p-4 sm:grid-cols-5"
          onSubmit={(event) => {
            event.preventDefault()
            report.mutate()
          }}
        >
          <Field label="From"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={inputClass} /></Field>
          <Field label="To (inclusive)"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={inputClass} /></Field>
          <Field label="Status">
            <select value={status} onChange={(e) => setStatus(e.target.value)} className={inputClass}>
              {REPORT_STATUSES.map((value) => <option key={value || 'all'} value={value}>{value ? value.replace(/_/g, ' ') : 'All statuses'}</option>)}
            </select>
          </Field>
          <div className="flex items-end gap-2 sm:col-span-2">
            <button type="submit" disabled={report.isPending} className={primaryButton}>{report.isPending ? 'Running…' : 'Run report'}</button>
            <button type="button" className={plainButton} onClick={() => void download()}>Download CSV</button>
          </div>
        </form>
        <ErrorLine error={report.error} />
        {downloadError ? <p className="px-4 py-2 text-sm text-[#C4161C]">{downloadError}</p> : null}
      </Panel>
      {result ? (
        <div className="mt-3">
          <Panel>
            {result.async ? <Notice message={`This range has ${text(result.rowCount)} rows, so it is being prepared in the background.`} /> : null}
            {!result.async && rows.length === 0 ? <Notice message="No bookings in this range." /> : null}
            {rows.length > 0 ? (
              <div className="overflow-x-auto">
                <p className="px-4 pt-3 text-sm text-neutral-600">{text(result.rowCount)} bookings{rows.length > 100 ? ' · showing the first 100' : ''}</p>
                <table className="w-full text-left text-xs">
                  <thead className="bg-neutral-50 text-neutral-500">
                    <tr>{columns.map((column) => <th key={column} className="px-3 py-2 font-semibold">{column}</th>)}</tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 100).map((row, index) => (
                      <tr key={index} className="border-t border-neutral-100">
                        {columns.map((column) => <td key={column} className="whitespace-nowrap px-3 py-1.5">{text(row[column])}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </Panel>
        </div>
      ) : null}
    </PageFrame>
  )
}

export function LiveLeasesPage() {
  const branch = useBranchQuery()
  const client = useQueryClient()
  const [form, setForm] = useState({ driverId: '', vehicleId: '', weekly: '', start: '' })
  const list = useQuery({
    queryKey: ['leases', branch],
    queryFn: () => staffJson(withBranch('/lease-agreements?page=1&pageSize=100', branch)),
  })
  const drivers = useQuery({ queryKey: ['lease-drivers', branch], queryFn: () => staffJson(withBranch('/drivers?page=1&pageSize=100&status=APPROVED', branch)) })
  const vehicles = useQuery({ queryKey: ['lease-vehicles', branch], queryFn: () => staffJson(withBranch('/vehicles?page=1&pageSize=100', branch)) })
  const refresh = () => void client.invalidateQueries({ queryKey: ['leases'] })
  const create = useMutation({
    mutationFn: () => {
      if (!form.driverId || !form.vehicleId || !form.start) throw new Error('Pick a driver, a vehicle and a start date.')
      const weeklyAmountCents = cents(form.weekly, 'Weekly amount')
      if (!weeklyAmountCents) throw new Error('Weekly amount must be more than $0.')
      return staffJson('/lease-agreements', {
        method: 'POST',
        body: JSON.stringify({ driverId: form.driverId, vehicleId: form.vehicleId, weeklyAmountCents, startDate: new Date(`${form.start}T00:00:00`).toISOString() }),
      })
    },
    onSuccess: () => {
      setForm({ driverId: '', vehicleId: '', weekly: '', start: '' })
      refresh()
    },
  })
  const end = useMutation({
    mutationFn: (id: string) => staffJson(`/lease-agreements/${id}`, { method: 'PATCH', body: JSON.stringify({ active: false, endDate: new Date().toISOString() }) }),
    onSuccess: refresh,
  })
  const leases = rowsOf(list.data)
  return (
    <PageFrame title="Leases" hint="A lease charges the driver a weekly amount for a fleet vehicle. Deductions run automatically each week; ending a lease stops future deductions.">
      <Panel>
        <form
          className="grid gap-3 p-4 sm:grid-cols-5"
          onSubmit={(event) => {
            event.preventDefault()
            create.mutate()
          }}
        >
          <Field label="Driver">
            <select value={form.driverId} onChange={(e) => setForm({ ...form, driverId: e.target.value })} className={inputClass}>
              <option value="">Select…</option>
              {rowsOf(drivers.data).map((driver) => <option key={text(driver.id)} value={text(driver.id)}>{text(driver.firstName)} {text(driver.lastName, '')}</option>)}
            </select>
          </Field>
          <Field label="Vehicle">
            <select value={form.vehicleId} onChange={(e) => setForm({ ...form, vehicleId: e.target.value })} className={inputClass}>
              <option value="">Select…</option>
              {rowsOf(vehicles.data).map((vehicle) => <option key={text(vehicle.id)} value={text(vehicle.id)}>Unit {text(vehicle.unitNumber)} · {text(vehicle.plateNumber)}</option>)}
            </select>
          </Field>
          <Field label="Weekly amount ($)"><input inputMode="decimal" value={form.weekly} onChange={(e) => setForm({ ...form, weekly: e.target.value })} className={inputClass} /></Field>
          <Field label="Start date"><input type="date" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} className={inputClass} /></Field>
          <div className="flex items-end"><button type="submit" disabled={create.isPending} className={primaryButton}>{create.isPending ? 'Saving…' : 'Create lease'}</button></div>
        </form>
        <ErrorLine error={create.error} />
      </Panel>
      <div className="mt-3">
        <Panel>
          {list.isPending ? <Notice message="Loading leases…" /> : null}
          {list.isError ? <Notice message={(list.error as Error).message} /> : null}
          {!list.isPending && leases.length === 0 ? <Notice message="No leases yet." /> : null}
          <ul className="divide-y divide-neutral-100">
            {leases.map((lease) => {
              const driver = (lease.driver ?? {}) as Row
              const vehicle = (lease.vehicle ?? {}) as Row
              return (
                <li key={text(lease.id)} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                  <div>
                    <p className="font-semibold">{text(driver.firstName)} {text(driver.lastName, '')} · Unit {text(vehicle.unitNumber)} ({text(vehicle.plateNumber)})</p>
                    <p className="text-xs text-neutral-500">
                      {money(lease.weeklyAmountCents)} a week · from {day(lease.startDate)}{lease.endDate ? ` to ${day(lease.endDate)}` : ''} · {lease.active ? 'Active' : 'Ended'}
                    </p>
                  </div>
                  {lease.active ? (
                    <button type="button" disabled={end.isPending} className={plainButton} onClick={() => window.confirm('End this lease today?') && end.mutate(text(lease.id))}>End lease</button>
                  ) : null}
                </li>
              )
            })}
          </ul>
          <ErrorLine error={end.error} />
        </Panel>
      </div>
    </PageFrame>
  )
}
