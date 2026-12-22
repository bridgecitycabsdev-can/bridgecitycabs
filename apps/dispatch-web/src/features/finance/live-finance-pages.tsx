import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { useSession } from '@/app/session'
import { formatMoney } from '@/features/bookings/booking-detail'
import { Notice, PageFrame, Panel, rowsOf, staffJson, text, useBranchQuery, type Row } from '@/features/directory/live-pages'
import { dollarsToCents } from '@/features/dispatch/drafts/schema'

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

function centsFrom(value: string, label: string): number {
  const cents = dollarsToCents(value || '0')
  if (cents === null || Number.isNaN(cents)) throw new Error(`${label} must be a dollar amount like 250.00.`)
  return cents
}

function useRole() {
  return useSession((state) => state.profile?.role.name)
}

function branchParam(branch: string) {
  return new URLSearchParams(branch).get('branchId') ?? undefined
}

function withBranch(path: string, branch: string) {
  if (!branch) return path
  return `${path}${path.includes('?') ? '&' : '?'}${branch}`
}

const FINANCE_WRITERS = new Set(['super_admin', 'accounts_admin'])
const CORPORATE_WRITERS = new Set(['super_admin', 'branch_admin', 'accounts_admin'])

export function LiveCorporatePage() {
  const branch = useBranchQuery()
  const role = useRole()
  const canEdit = CORPORATE_WRITERS.has(role ?? '')
  const client = useQueryClient()
  const [creating, setCreating] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [form, setForm] = useState({ name: '', billingEmail: '', billingAddress: '', billingCycle: 'MONTHLY', creditLimit: '' })
  const [limitDraft, setLimitDraft] = useState('')
  const [contact, setContact] = useState({ name: '', phone: '', email: '' })

  const list = useQuery({
    queryKey: ['corporate-accounts', branch],
    queryFn: () => staffJson(withBranch('/corporate-accounts', branch)),
  })
  const balance = useQuery({
    queryKey: ['corporate-balance', openId],
    enabled: openId !== null,
    queryFn: () => staffJson(`/corporate-accounts/${openId}/balance`),
  })
  const contacts = useQuery({
    queryKey: ['corporate-contacts', openId],
    enabled: openId !== null,
    queryFn: () => staffJson(`/corporate-accounts/${openId}/contacts`),
  })
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['corporate-accounts'] })
    void client.invalidateQueries({ queryKey: ['corporate-balance'] })
    void client.invalidateQueries({ queryKey: ['corporate-contacts'] })
  }

  const create = useMutation({
    mutationFn: () =>
      staffJson('/corporate-accounts', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          billingEmail: form.billingEmail.trim() || undefined,
          billingAddress: form.billingAddress.trim() || undefined,
          billingCycle: form.billingCycle,
          creditLimitCents: centsFrom(form.creditLimit, 'Credit limit'),
          branchId: branchParam(branch),
        }),
      }),
    onSuccess: () => {
      setCreating(false)
      setForm({ name: '', billingEmail: '', billingAddress: '', billingCycle: 'MONTHLY', creditLimit: '' })
      refresh()
    },
  })
  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      staffJson(`/corporate-accounts/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    onSuccess: refresh,
  })
  const addContact = useMutation({
    mutationFn: () =>
      staffJson(`/corporate-accounts/${openId}/contacts`, {
        method: 'POST',
        body: JSON.stringify({ name: contact.name.trim(), phone: contact.phone.trim(), email: contact.email.trim() || undefined }),
      }),
    onSuccess: () => {
      setContact({ name: '', phone: '', email: '' })
      refresh()
    },
  })

  const removeContact = useMutation({
    mutationFn: (contactId: string) =>
      staffJson(`/corporate-accounts/${openId}/contacts/${contactId}`, { method: 'PATCH', body: JSON.stringify({ active: false }) }),
    onSuccess: refresh,
  })

  const accounts = rowsOf(list.data)
  const bal = (balance.data ?? {}) as Row

  return (
    <PageFrame title="Corporate accounts" hint="Accounts that can book on credit. The credit limit stops new account bookings once the unpaid balance reaches it; 0 means no limit.">
      {canEdit ? (
        <div className="mb-3">
          {creating ? (
            <Panel>
              <form
                className="grid gap-3 p-4 sm:grid-cols-2"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (form.name.trim()) create.mutate()
                }}
              >
                <Field label="Name"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputClass} /></Field>
                <Field label="Billing email"><input type="email" value={form.billingEmail} onChange={(e) => setForm({ ...form, billingEmail: e.target.value })} className={inputClass} /></Field>
                <Field label="Billing address"><input value={form.billingAddress} onChange={(e) => setForm({ ...form, billingAddress: e.target.value })} className={inputClass} /></Field>
                <Field label="Billing cycle">
                  <select value={form.billingCycle} onChange={(e) => setForm({ ...form, billingCycle: e.target.value })} className={inputClass}>
                    <option value="MONTHLY">Monthly</option>
                    <option value="WEEKLY">Weekly</option>
                  </select>
                </Field>
                <Field label="Credit limit ($)"><input inputMode="decimal" value={form.creditLimit} onChange={(e) => setForm({ ...form, creditLimit: e.target.value })} placeholder="0 = no limit" className={inputClass} /></Field>
                <div className="flex items-end gap-2">
                  <button type="submit" disabled={create.isPending || !form.name.trim()} className={primaryButton}>{create.isPending ? 'Saving…' : 'Create account'}</button>
                  <button type="button" className={plainButton} onClick={() => setCreating(false)}>Cancel</button>
                </div>
              </form>
              <ErrorLine error={create.error} />
            </Panel>
          ) : (
            <button type="button" className={primaryButton} onClick={() => setCreating(true)}>New corporate account</button>
          )}
        </div>
      ) : null}
      <Panel>
        {list.isPending ? <Notice message="Loading accounts…" /> : null}
        {list.isError ? <Notice message={(list.error as Error).message} /> : null}
        {!list.isPending && accounts.length === 0 ? <Notice message="No corporate accounts yet." /> : null}
        <ul className="divide-y divide-neutral-100">
          {accounts.map((account) => {
            const id = text(account.id)
            const open = openId === id
            return (
              <li key={id} className="px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button type="button" className="text-left" onClick={() => { setOpenId(open ? null : id); setLimitDraft(((account.creditLimitCents as number) / 100).toFixed(2)) }}>
                    <p className="font-semibold">{text(account.name)} {account.active ? null : <span className="text-xs text-neutral-400">(inactive)</span>}</p>
                    <p className="text-xs text-neutral-500">
                      {text(account.billingCycle)} billing · limit {account.creditLimitCents ? money(account.creditLimitCents) : 'none'} · {text(account.bookingCount, '0')} bookings · {text(account.contactCount, '0')} contacts
                    </p>
                  </button>
                  {canEdit ? (
                    <button type="button" disabled={update.isPending} className={plainButton} onClick={() => update.mutate({ id, body: { active: !account.active } })}>
                      {account.active ? 'Deactivate' : 'Activate'}
                    </button>
                  ) : null}
                </div>
                {open ? (
                  <div className="mt-3 grid gap-4 rounded-lg bg-neutral-50 p-3 lg:grid-cols-2">
                    <div className="space-y-2 text-sm">
                      <p><span className="text-neutral-500">Billing email</span> {text(account.billingEmail)}</p>
                      <p><span className="text-neutral-500">Address</span> {text(account.billingAddress)}</p>
                      <p>
                        <span className="text-neutral-500">Owes now</span> {balance.isPending ? '…' : money(bal.currentCents)}
                        {bal.remainingCents != null ? <> · <span className="text-neutral-500">credit left</span> {money(bal.remainingCents)}</> : null}
                      </p>
                      {canEdit ? (
                        <form
                          className="flex items-end gap-2"
                          onSubmit={(event) => {
                            event.preventDefault()
                            try {
                              update.mutate({ id, body: { creditLimitCents: centsFrom(limitDraft, 'Credit limit') } })
                            } catch (error) {
                              window.alert((error as Error).message)
                            }
                          }}
                        >
                          <Field label="Credit limit ($)"><input inputMode="decimal" value={limitDraft} onChange={(e) => setLimitDraft(e.target.value)} className={inputClass} /></Field>
                          <button type="submit" disabled={update.isPending} className={primaryButton}>Save limit</button>
                        </form>
                      ) : null}
                    </div>
                    <div className="space-y-2 text-sm">
                      <p className="text-xs font-semibold uppercase text-neutral-500">Contacts who may book</p>
                      {contacts.isPending ? <p className="text-xs text-neutral-500">Loading…</p> : null}
                      <ul className="space-y-1">
                        {rowsOf(contacts.data).filter((person) => person.active !== false).map((person) => (
                          <li key={text(person.id)} className="flex items-center justify-between gap-2">
                            <span>{text(person.name)} · {text(person.phone)} {person.email ? `· ${text(person.email)}` : ''}</span>
                            {canEdit ? (
                              <button type="button" disabled={removeContact.isPending} className={plainButton} onClick={() => removeContact.mutate(text(person.id))}>Remove</button>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                      {canEdit ? (
                        <form
                          className="grid gap-2 sm:grid-cols-4"
                          onSubmit={(event) => {
                            event.preventDefault()
                            if (contact.name.trim() && contact.phone.trim()) addContact.mutate()
                          }}
                        >
                          <input placeholder="Name" value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} className={inputClass} />
                          <input placeholder="Phone" value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} className={inputClass} />
                          <input placeholder="Email (optional)" value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} className={inputClass} />
                          <button type="submit" disabled={addContact.isPending} className={primaryButton}>Add contact</button>
                        </form>
                      ) : null}
                      <ErrorLine error={addContact.error ?? removeContact.error} />
                    </div>
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
        <ErrorLine error={update.error} />
      </Panel>
    </PageFrame>
  )
}

const INVOICE_STATUSES = ['DRAFT', 'SENT', 'PARTIALLY_PAID', 'OVERDUE', 'PAID', 'VOID'] as const
const PAYABLE = new Set(['SENT', 'PARTIALLY_PAID', 'OVERDUE'])

function localMidnight(date: string, addDays = 0) {
  const value = new Date(`${date}T00:00:00`)
  value.setDate(value.getDate() + addDays)
  return value.toISOString()
}

export function LiveInvoicesPage() {
  const branch = useBranchQuery()
  const role = useRole()
  const canEdit = FINANCE_WRITERS.has(role ?? '')
  const client = useQueryClient()
  const [status, setStatus] = useState('')
  const [gen, setGen] = useState({ accountId: '', from: '', to: '' })
  const [payFor, setPayFor] = useState<string | null>(null)
  const [payment, setPayment] = useState({ amount: '', method: 'E_TRANSFER', reference: '' })

  const list = useQuery({
    queryKey: ['invoices', branch, status],
    queryFn: () => staffJson(withBranch(`/finance/invoices?page=1&pageSize=100${status ? `&status=${status}` : ''}`, branch)),
  })
  const accounts = useQuery({
    queryKey: ['corporate-accounts', branch],
    enabled: canEdit,
    queryFn: () => staffJson(withBranch('/corporate-accounts', branch)),
  })
  const refresh = () => void client.invalidateQueries({ queryKey: ['invoices'] })

  const generate = useMutation({
    mutationFn: () => {
      if (!gen.accountId || !gen.from || !gen.to) throw new Error('Pick an account and both dates.')
      return staffJson('/finance/invoices/generate', {
        method: 'POST',
        body: JSON.stringify({ corporateAccountId: gen.accountId, periodStart: localMidnight(gen.from), periodEnd: localMidnight(gen.to, 1) }),
      })
    },
    onSuccess: refresh,
  })
  const act = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'send' | 'void' }) => staffJson(`/finance/invoices/${id}/${action}`, { method: 'POST', body: '{}' }),
    onSuccess: refresh,
  })
  const pdf = useMutation({
    mutationFn: ({ id, confirm }: { id: string; confirm: boolean }) =>
      staffJson(`/finance/invoices/${id}/generate-pdf`, {
        method: 'POST',
        body: JSON.stringify(confirm ? { confirm: true } : {}),
      }),
    onSuccess: (data) => {
      const url = text((data as Row | null)?.downloadUrl)
      if (url) window.open(url, '_blank', 'noopener,noreferrer')
    },
  })
  const pay = useMutation({
    mutationFn: () =>
      staffJson(`/finance/invoices/${payFor}/record-payment`, {
        method: 'POST',
        body: JSON.stringify({ amountCents: centsFrom(payment.amount, 'Amount'), method: payment.method, reference: payment.reference.trim() || undefined }),
      }),
    onSuccess: () => {
      setPayFor(null)
      setPayment({ amount: '', method: 'E_TRANSFER', reference: '' })
      refresh()
    },
  })

  const invoices = rowsOf(list.data)
  return (
    <PageFrame title="Invoices" hint="Generate an invoice for a corporate account's completed account trips in a date range. Send a draft to start the due date; record payments as they arrive.">
      {canEdit ? (
        <Panel>
          <form
            className="grid gap-3 p-4 sm:grid-cols-4"
            onSubmit={(event) => {
              event.preventDefault()
              generate.mutate()
            }}
          >
            <Field label="Corporate account">
              <select value={gen.accountId} onChange={(e) => setGen({ ...gen, accountId: e.target.value })} className={inputClass}>
                <option value="">Select…</option>
                {rowsOf(accounts.data).map((account) => (
                  <option key={text(account.id)} value={text(account.id)}>{text(account.name)}</option>
                ))}
              </select>
            </Field>
            <Field label="From"><input type="date" value={gen.from} onChange={(e) => setGen({ ...gen, from: e.target.value })} className={inputClass} /></Field>
            <Field label="To (inclusive)"><input type="date" value={gen.to} onChange={(e) => setGen({ ...gen, to: e.target.value })} className={inputClass} /></Field>
            <div className="flex items-end">
              <button type="submit" disabled={generate.isPending} className={primaryButton}>{generate.isPending ? 'Generating…' : 'Generate invoice'}</button>
            </div>
          </form>
          <ErrorLine error={generate.error} />
        </Panel>
      ) : null}
      <div className="my-3 flex flex-wrap gap-1.5">
        {['', ...INVOICE_STATUSES].map((value) => (
          <button key={value || 'all'} type="button" aria-pressed={status === value} onClick={() => setStatus(value)} className={`rounded-full border px-3 py-1 text-xs font-semibold ${status === value ? 'border-[#C4161C] bg-[#C4161C] text-white' : 'bg-white'}`}>
            {value ? value.replace('_', ' ') : 'All'}
          </button>
        ))}
      </div>
      <Panel>
        {list.isPending ? <Notice message="Loading invoices…" /> : null}
        {list.isError ? <Notice message={(list.error as Error).message} /> : null}
        {!list.isPending && invoices.length === 0 ? <Notice message="No invoices match." /> : null}
        <ul className="divide-y divide-neutral-100">
          {invoices.map((invoice) => {
            const id = text(invoice.id)
            const owner = (invoice.corporateAccount ?? invoice.group) as Row | null
            const state = text(invoice.status)
            return (
              <li key={id} className="px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold">{text(invoice.number)} · {text(owner?.name)}</p>
                    <p className="text-xs text-neutral-500">
                      {day(invoice.periodStart)} – {day(invoice.periodEnd)} · {text(invoice.lineCount, '0')} trips · {state.replace('_', ' ')}
                      {invoice.dueAt ? ` · due ${day(invoice.dueAt)}` : ''}
                    </p>
                  </div>
                  <div className="text-right text-sm">
                    <p className="font-semibold">{money(invoice.totalCents)}</p>
                    <p className="text-xs text-neutral-500">tax {money(invoice.taxCents)} · paid {money(invoice.paidCents)}</p>
                  </div>
                </div>
                {canEdit ? (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {state === 'DRAFT' ? (
                      <>
                        <button type="button" disabled={act.isPending} className={plainButton} onClick={() => act.mutate({ id, action: 'send' })}>Mark sent</button>
                        <button type="button" disabled={act.isPending} className={plainButton} onClick={() => window.confirm('Void this draft? Its trips can be invoiced again.') && act.mutate({ id, action: 'void' })}>Void</button>
                      </>
                    ) : null}
                    {PAYABLE.has(state) ? (
                      <button type="button" className={plainButton} onClick={() => setPayFor(payFor === id ? null : id)}>Record payment</button>
                    ) : null}
                    {state !== 'VOID' ? (
                      <button type="button" disabled={pdf.isPending} className={plainButton} onClick={() => pdf.mutate({ id, confirm: state !== 'DRAFT' })}>Download PDF</button>
                    ) : null}
                  </div>
                ) : null}
                {payFor === id ? (
                  <form
                    className="mt-2 grid gap-2 sm:grid-cols-4"
                    onSubmit={(event) => {
                      event.preventDefault()
                      pay.mutate()
                    }}
                  >
                    <Field label="Amount ($)"><input inputMode="decimal" value={payment.amount} onChange={(e) => setPayment({ ...payment, amount: e.target.value })} className={inputClass} /></Field>
                    <Field label="Method">
                      <select value={payment.method} onChange={(e) => setPayment({ ...payment, method: e.target.value })} className={inputClass}>
                        <option value="E_TRANSFER">e-Transfer</option>
                        <option value="CHEQUE">Cheque</option>
                        <option value="EFT">EFT</option>
                        <option value="CASH">Cash</option>
                      </select>
                    </Field>
                    <Field label="Reference"><input value={payment.reference} onChange={(e) => setPayment({ ...payment, reference: e.target.value })} className={inputClass} /></Field>
                    <div className="flex items-end"><button type="submit" disabled={pay.isPending} className={primaryButton}>Save payment</button></div>
                  </form>
                ) : null}
              </li>
            )
          })}
        </ul>
        <ErrorLine error={act.error ?? pay.error ?? pdf.error} />
      </Panel>
    </PageFrame>
  )
}

export function LivePayoutsPage() {
  const branch = useBranchQuery()
  const role = useRole()
  const canEdit = FINANCE_WRITERS.has(role ?? '')
  const client = useQueryClient()
  const [status, setStatus] = useState('PENDING')
  const [noteFor, setNoteFor] = useState<{ id: string; kind: 'sent' | 'failed' } | null>(null)
  const [note, setNote] = useState('')
  const [lastRun, setLastRun] = useState<string | null>(null)

  const list = useQuery({
    queryKey: ['payouts', branch, status],
    queryFn: () => staffJson(withBranch(`/finance/payouts?page=1&pageSize=100${status ? `&status=${status}` : ''}`, branch)),
  })
  const refresh = () => void client.invalidateQueries({ queryKey: ['payouts'] })
  const run = useMutation({
    mutationFn: () => staffJson(withBranch('/finance/payouts/run', branch), { method: 'POST', body: '{}' }),
    onSuccess: (body: Row) => {
      const created = Array.isArray(body?.created) ? body.created.length : 0
      const skipped = Array.isArray(body?.skipped) ? body.skipped.length : 0
      setLastRun(`${created} payout${created === 1 ? '' : 's'} created${skipped ? `, ${skipped} skipped (already pending)` : ''}.`)
      refresh()
    },
  })
  const mark = useMutation({
    mutationFn: () => {
      if (!noteFor) throw new Error('Pick a payout.')
      if (noteFor.kind === 'failed' && !note.trim()) throw new Error('Say why the payout failed.')
      const body = noteFor.kind === 'sent' ? { reference: note.trim() || undefined } : { note: note.trim() }
      return staffJson(`/finance/payouts/${noteFor.id}/mark-${noteFor.kind}`, { method: 'POST', body: JSON.stringify(body) })
    },
    onSuccess: () => {
      setNoteFor(null)
      setNote('')
      refresh()
    },
  })

  const payouts = rowsOf(list.data)
  return (
    <PageFrame title="Driver payouts" hint="Run payouts creates a pending payout for every driver with a positive balance. Mark it sent once the e-Transfer or deposit goes out, or failed with a note.">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {canEdit ? (
          <button type="button" disabled={run.isPending} className={primaryButton} onClick={() => run.mutate()}>{run.isPending ? 'Running…' : 'Run payouts'}</button>
        ) : null}
        {['PENDING', 'SENT', 'FAILED', ''].map((value) => (
          <button key={value || 'all'} type="button" aria-pressed={status === value} onClick={() => setStatus(value)} className={`rounded-full border px-3 py-1 text-xs font-semibold ${status === value ? 'border-[#C4161C] bg-[#C4161C] text-white' : 'bg-white'}`}>
            {value || 'All'}
          </button>
        ))}
        {lastRun ? <span className="text-sm text-neutral-600">{lastRun}</span> : null}
      </div>
      <ErrorLine error={run.error} />
      <Panel>
        {list.isPending ? <Notice message="Loading payouts…" /> : null}
        {list.isError ? <Notice message={(list.error as Error).message} /> : null}
        {!list.isPending && payouts.length === 0 ? <Notice message="No payouts in this view." /> : null}
        <ul className="divide-y divide-neutral-100">
          {payouts.map((payout) => {
            const id = text(payout.id)
            const driver = (payout.driver ?? {}) as Row
            return (
              <li key={id} className="px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold">{text(driver.firstName)} {text(driver.lastName, '')} · {money(payout.amountCents)}</p>
                    <p className="text-xs text-neutral-500">
                      {text(payout.method).replace('_', ' ')} · {text(payout.status)} · requested {day(payout.requestedAt)}
                      {payout.reference ? ` · ref ${text(payout.reference)}` : ''}
                      {payout.failureNote ? ` · ${text(payout.failureNote)}` : ''}
                    </p>
                  </div>
                  {canEdit && payout.status === 'PENDING' ? (
                    <div className="flex gap-1.5">
                      <button type="button" className={plainButton} onClick={() => { setNoteFor({ id, kind: 'sent' }); setNote('') }}>Mark sent</button>
                      <button type="button" className={plainButton} onClick={() => { setNoteFor({ id, kind: 'failed' }); setNote('') }}>Mark failed</button>
                    </div>
                  ) : null}
                </div>
                {noteFor?.id === id ? (
                  <form
                    className="mt-2 flex flex-wrap items-end gap-2"
                    onSubmit={(event) => {
                      event.preventDefault()
                      mark.mutate()
                    }}
                  >
                    <div className="min-w-[220px] flex-1">
                      <Field label={noteFor.kind === 'sent' ? 'Reference (optional)' : 'Why it failed'}>
                        <input value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
                      </Field>
                    </div>
                    <button type="submit" disabled={mark.isPending} className={primaryButton}>Save</button>
                    <button type="button" className={plainButton} onClick={() => setNoteFor(null)}>Cancel</button>
                  </form>
                ) : null}
              </li>
            )
          })}
        </ul>
        <ErrorLine error={mark.error} />
      </Panel>
    </PageFrame>
  )
}

export function LiveWeeklyClosingPage() {
  const branch = useBranchQuery()
  const role = useRole()
  const canEdit = FINANCE_WRITERS.has(role ?? '')
  const client = useQueryClient()
  const [openId, setOpenId] = useState<string | null>(null)

  const list = useQuery({
    queryKey: ['closing-periods', branch],
    queryFn: () => staffJson(withBranch('/finance/closing-periods', branch)),
  })
  const detail = useQuery({
    queryKey: ['closing-period', openId],
    enabled: openId !== null,
    queryFn: () => staffJson(`/finance/closing-periods/${openId}`),
  })
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['closing-periods'] })
    void client.invalidateQueries({ queryKey: ['closing-period'] })
  }
  const run = useMutation({
    mutationFn: () => staffJson(withBranch('/finance/closing-periods/run', branch), { method: 'POST', body: '{}' }),
    onSuccess: refresh,
  })
  const finalize = useMutation({
    mutationFn: (id: string) => staffJson(`/finance/closing-periods/${id}/finalize`, { method: 'POST', body: '{}' }),
    onSuccess: refresh,
  })

  const periods = rowsOf(list.data)
  const lines = rowsOf((detail.data as Row | undefined)?.lines)
  return (
    <PageFrame title="Weekly closing" hint="A closing snapshots every ledger balance for the branch week. Run it for last week, review the lines, then finalize; a finalized week can't change.">
      {canEdit ? (
        <div className="mb-3">
          <button type="button" disabled={run.isPending} className={primaryButton} onClick={() => run.mutate()}>{run.isPending ? 'Running…' : 'Run closing for last week'}</button>
        </div>
      ) : null}
      <ErrorLine error={run.error} />
      <Panel>
        {list.isPending ? <Notice message="Loading closings…" /> : null}
        {list.isError ? <Notice message={(list.error as Error).message} /> : null}
        {!list.isPending && periods.length === 0 ? <Notice message="No weeks closed yet." /> : null}
        <ul className="divide-y divide-neutral-100">
          {periods.map((period) => {
            const id = text(period.id)
            return (
              <li key={id} className="px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button type="button" className="text-left" onClick={() => setOpenId(openId === id ? null : id)}>
                    <p className="font-semibold">Week of {day(period.weekStart)}</p>
                    <p className="text-xs text-neutral-500">
                      {text(period.status)} · {text(period.lineCount, '0')} accounts{period.finalizedAt ? ` · finalized ${day(period.finalizedAt)}` : ''}
                    </p>
                  </button>
                  {canEdit && period.status === 'DRAFT' ? (
                    <button type="button" disabled={finalize.isPending} className={plainButton} onClick={() => window.confirm('Finalize this week? It cannot be changed afterwards.') && finalize.mutate(id)}>
                      Finalize
                    </button>
                  ) : null}
                </div>
                {openId === id ? (
                  <div className="mt-2 overflow-x-auto">
                    {detail.isPending ? <p className="text-xs text-neutral-500">Loading lines…</p> : null}
                    {!detail.isPending && lines.length === 0 ? <p className="text-xs text-neutral-500">No ledger activity in this week.</p> : null}
                    {lines.length > 0 ? (
                      <table className="w-full min-w-[560px] text-left text-xs">
                        <thead className="text-neutral-500">
                          <tr><th className="py-1">Account</th><th>Type</th><th className="text-right">Opening</th><th className="text-right">Movement</th><th className="text-right">Closing</th></tr>
                        </thead>
                        <tbody>
                          {lines.map((line) => (
                            <tr key={text(line.id)} className="border-t border-neutral-100">
                              <td className="py-1 font-mono">{text(line.accountKey)}</td>
                              <td>{text(line.accountType)}</td>
                              <td className="text-right">{money(line.openingCents)}</td>
                              <td className="text-right">{money(line.movementCents)}</td>
                              <td className="text-right font-semibold">{money(line.closingCents)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
        <ErrorLine error={finalize.error} />
      </Panel>
    </PageFrame>
  )
}
