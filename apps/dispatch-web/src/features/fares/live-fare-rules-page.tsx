import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useSession } from '@/app/session'
import { formatMoney } from '@/features/bookings/booking-detail'
import { Notice, PageFrame, Panel, rowsOf, staffJson, text, useBranchQuery, type Row } from '@/features/directory/live-pages'
import { dollarsToCents } from '@/features/dispatch/drafts/schema'

const ZONES = ['INSIDE_TOWN', 'OUT_OF_TOWN'] as const
type Zone = (typeof ZONES)[number]

const ZONE_LABEL: Record<Zone, string> = {
  INSIDE_TOWN: 'Inside town',
  OUT_OF_TOWN: 'Out of town',
}

const AMOUNT_FIELDS = [
  ['baseFareCents', 'Base fare'],
  ['perKmCents', 'Per km'],
  ['perMinuteCents', 'Per minute'],
  ['minFareCents', 'Minimum fare'],
] as const

type AmountField = (typeof AMOUNT_FIELDS)[number][0]
type Draft = Record<AmountField, string> & { title: string }

interface Editing {
  ruleId: string | null
  vehicleTypeId: string
  vehicleTypeName: string
  zone: Zone
  draft: Draft
}

function centsText(value: unknown) {
  return typeof value === 'number' ? (value / 100).toFixed(2) : ''
}

function draftFrom(rule: Row | undefined, title: string): Draft {
  return {
    title: rule ? text(rule.title, title) : title,
    baseFareCents: centsText(rule?.baseFareCents),
    perKmCents: centsText(rule?.perKmCents),
    perMinuteCents: centsText(rule?.perMinuteCents ?? 0),
    minFareCents: centsText(rule?.minFareCents ?? 0),
  }
}

function payloadFrom(draft: Draft): { body?: Record<string, unknown>; error?: string } {
  if (!draft.title.trim()) return { error: 'Give the rule a title.' }
  const body: Record<string, unknown> = { title: draft.title.trim() }
  for (const [field, label] of AMOUNT_FIELDS) {
    const cents = dollarsToCents(draft[field] || '0')
    if (cents === null || Number.isNaN(cents)) return { error: `${label} must be a dollar amount like 3.80.` }
    body[field] = cents
  }
  return { body }
}

export function LiveFareRulesPage() {
  const branch = useBranchQuery()
  const role = useSession((state) => state.profile?.role.name)
  const canEdit = role === 'super_admin' || role === 'branch_admin'
  const client = useQueryClient()
  const [editing, setEditing] = useState<Editing | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  const types = useQuery({ queryKey: ['vehicle-types'], queryFn: () => staffJson('/vehicle-types') })
  const rules = useQuery({
    queryKey: ['fare-rules', branch],
    queryFn: () => staffJson(`/fare-rules?page=1&pageSize=100${branch ? `&${branch}` : ''}`),
  })

  const refresh = () => void client.invalidateQueries({ queryKey: ['fare-rules'] })

  const save = useMutation({
    mutationFn: async (target: Editing) => {
      const { body, error } = payloadFrom(target.draft)
      if (!body) throw new Error(error)
      if (target.ruleId) {
        return staffJson(`/fare-rules/${target.ruleId}`, { method: 'PATCH', body: JSON.stringify(body) })
      }
      const branchId = new URLSearchParams(branch).get('branchId') ?? undefined
      return staffJson('/fare-rules', {
        method: 'POST',
        body: JSON.stringify({ ...body, vehicleTypeId: target.vehicleTypeId, zone: target.zone, branchId, active: true }),
      })
    },
    onSuccess: () => {
      setEditing(null)
      setFormError(null)
      refresh()
    },
    onError: (error) => setFormError((error as Error).message),
  })

  const toggle = useMutation({
    mutationFn: (rule: Row) =>
      staffJson(`/fare-rules/${text(rule.id)}`, { method: 'PATCH', body: JSON.stringify({ active: !rule.active }) }),
    onSuccess: refresh,
  })

  const remove = useMutation({
    mutationFn: (rule: Row) => staffJson(`/fare-rules/${text(rule.id)}`, { method: 'DELETE' }),
    onSuccess: refresh,
  })

  const ruleRows = rowsOf(rules.data)
  const typeRows = rowsOf(types.data)
  const ruleFor = (vehicleTypeId: string, zone: Zone) =>
    ruleRows.find((rule) => rule.vehicleTypeId === vehicleTypeId && rule.zone === zone)
  const actionError = (toggle.error ?? remove.error) as Error | null

  return (
    <PageFrame
      title="Fare rules"
      hint="One rule per vehicle type and zone. The dispatch quote uses the active rule for the trip's zone; a trip with no active rule cannot be priced."
    >
      <Panel>
        {rules.isPending || types.isPending ? <Notice message="Loading fare rules…" /> : null}
        {rules.isError ? <Notice message={(rules.error as Error).message} /> : null}
        {types.isError ? <Notice message={(types.error as Error).message} /> : null}
        {!types.isPending && typeRows.length === 0 ? <Notice message="Add a vehicle type before setting fares." /> : null}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-neutral-50 text-[11px] uppercase tracking-wide text-neutral-500">
              <tr>
                <th className="px-4 py-2">Vehicle</th>
                <th className="px-4 py-2">Zone</th>
                <th className="px-4 py-2">Base</th>
                <th className="px-4 py-2">Per km</th>
                <th className="px-4 py-2">Per min</th>
                <th className="px-4 py-2">Minimum</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {typeRows.flatMap((type) =>
                ZONES.map((zone) => {
                  const typeId = text(type.id)
                  const typeName = text(type.name)
                  const rule = ruleFor(typeId, zone)
                  const isEditing = editing?.vehicleTypeId === typeId && editing.zone === zone
                  return (
                    <tr key={`${typeId}-${zone}`} className={rule && !rule.active ? 'text-neutral-400' : undefined}>
                      <td className="px-4 py-2 font-semibold">{typeName}</td>
                      <td className="px-4 py-2">{ZONE_LABEL[zone]}</td>
                      {isEditing ? (
                        <td colSpan={5} className="px-4 py-2">
                          <form
                            className="flex flex-wrap items-end gap-2"
                            onSubmit={(event) => {
                              event.preventDefault()
                              save.mutate(editing)
                            }}
                          >
                            <label className="text-xs">
                              <span className="block font-semibold text-neutral-600">Title</span>
                              <input
                                value={editing.draft.title}
                                onChange={(event) => setEditing({ ...editing, draft: { ...editing.draft, title: event.target.value } })}
                                className="mt-0.5 w-40 rounded-md border border-neutral-300 px-2 py-1"
                              />
                            </label>
                            {AMOUNT_FIELDS.map(([field, label]) => (
                              <label key={field} className="text-xs">
                                <span className="block font-semibold text-neutral-600">{label} ($)</span>
                                <input
                                  inputMode="decimal"
                                  value={editing.draft[field]}
                                  onChange={(event) =>
                                    setEditing({ ...editing, draft: { ...editing.draft, [field]: event.target.value } })
                                  }
                                  className="mt-0.5 w-24 rounded-md border border-neutral-300 px-2 py-1"
                                />
                              </label>
                            ))}
                            <button type="submit" disabled={save.isPending} className="rounded-md bg-[#C4161C] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">
                              {save.isPending ? 'Saving…' : 'Save'}
                            </button>
                            <button type="button" className="rounded-md border px-3 py-1.5 text-xs font-semibold" onClick={() => { setEditing(null); setFormError(null) }}>
                              Cancel
                            </button>
                            {formError ? <p className="w-full text-xs text-[#C4161C]">{formError}</p> : null}
                          </form>
                        </td>
                      ) : rule ? (
                        <>
                          <td className="px-4 py-2">{formatMoney(rule.baseFareCents as number)}</td>
                          <td className="px-4 py-2">{formatMoney(rule.perKmCents as number)}</td>
                          <td className="px-4 py-2">{formatMoney(rule.perMinuteCents as number)}</td>
                          <td className="px-4 py-2">{formatMoney(rule.minFareCents as number)}</td>
                          <td className="px-4 py-2">{rule.active ? 'Active' : 'Off'}</td>
                        </>
                      ) : (
                        <td colSpan={5} className="px-4 py-2 text-xs text-neutral-500">No rule — trips in this zone can't be priced for {typeName}.</td>
                      )}
                      <td className="px-4 py-2 text-right">
                        {canEdit && !isEditing ? (
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              className="rounded-md border px-2 py-1 text-xs font-semibold"
                              onClick={() => {
                                setFormError(null)
                                setEditing({
                                  ruleId: rule ? text(rule.id) : null,
                                  vehicleTypeId: typeId,
                                  vehicleTypeName: typeName,
                                  zone,
                                  draft: draftFrom(rule, `${typeName} ${ZONE_LABEL[zone].toLowerCase()}`),
                                })
                              }}
                            >
                              {rule ? 'Edit' : 'Add rule'}
                            </button>
                            {rule ? (
                              <>
                                <button type="button" disabled={toggle.isPending} className="rounded-md border px-2 py-1 text-xs font-semibold disabled:opacity-40" onClick={() => toggle.mutate(rule)}>
                                  {rule.active ? 'Turn off' : 'Turn on'}
                                </button>
                                <button
                                  type="button"
                                  disabled={remove.isPending}
                                  className="rounded-md border border-red-200 px-2 py-1 text-xs font-semibold text-[#C4161C] disabled:opacity-40"
                                  onClick={() => {
                                    if (window.confirm(`Delete the ${typeName} ${ZONE_LABEL[zone].toLowerCase()} rule?`)) remove.mutate(rule)
                                  }}
                                >
                                  Delete
                                </button>
                              </>
                            ) : null}
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  )
                }),
              )}
            </tbody>
          </table>
        </div>
        {actionError ? <p className="px-4 py-2 text-sm text-[#C4161C]">{actionError.message}</p> : null}
      </Panel>
    </PageFrame>
  )
}
