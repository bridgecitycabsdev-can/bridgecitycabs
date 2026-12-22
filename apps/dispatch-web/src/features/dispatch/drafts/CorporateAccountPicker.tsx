import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { z } from 'zod'
import { getAccessToken } from '@/app/session'
import { env } from '@/lib/env'
import type { CorporateChoice } from './schema'

const accountSchema = z.object({ id: z.string(), name: z.string(), active: z.boolean() })
const contactSchema = z.object({
  id: z.string(),
  name: z.string(),
  phone: z.string(),
  active: z.boolean(),
})
const balanceSchema = z.object({
  currentCents: z.number(),
  creditLimitCents: z.number(),
  remainingCents: z.number().nullable(),
  unlimited: z.boolean(),
})

const money = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' })

async function staffGet<T>(path: string, schema: z.ZodType<T>) {
  const headers = new Headers({ Accept: 'application/json', 'X-Client': 'web' })
  const token = getAccessToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const response = await fetch(`${env.apiOrigin}/api/v1${path}`, { credentials: 'include', headers })
  if (!response.ok) throw new Error('Request failed')
  return schema.parse(await response.json())
}

export function CorporateAccountPicker({
  value,
  error,
  onChange,
}: {
  value: CorporateChoice | null
  error?: string
  onChange: (value: CorporateChoice | null) => void
}) {
  const [text, setText] = useState('')
  const [term, setTerm] = useState('')

  useEffect(() => {
    const timer = window.setTimeout(() => setTerm(text.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [text])

  const results = useQuery({
    queryKey: ['corporate-search', term],
    enabled: !value && term.length >= 2,
    queryFn: () =>
      staffGet(`/corporate-accounts/search?q=${encodeURIComponent(term)}`, z.array(accountSchema)),
  })
  const contacts = useQuery({
    queryKey: ['corporate-contacts', value?.id],
    enabled: Boolean(value),
    queryFn: () => staffGet(`/corporate-accounts/${value!.id}/contacts`, z.array(contactSchema)),
  })
  const balance = useQuery({
    queryKey: ['corporate-balance', value?.id],
    enabled: Boolean(value),
    queryFn: () => staffGet(`/corporate-accounts/${value!.id}/balance`, balanceSchema),
  })

  if (value) {
    const used = balance.data
    return (
      <div className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-xs text-neutral-900">{value.name}</span>
          <button
            type="button"
            className="text-[11px] font-semibold text-[#C4161C]"
            onClick={() => onChange(null)}
          >
            Change
          </button>
        </div>
        {used ? (
          <p className="text-[11px] text-neutral-600">
            {used.unlimited
              ? `No credit limit · ${money.format(used.currentCents / 100)} owing`
              : `${money.format(used.currentCents / 100)} of ${money.format(used.creditLimitCents / 100)} used · ${money.format((used.remainingCents ?? 0) / 100)} left`}
          </p>
        ) : null}
        <label className="block text-[11px]">
          <span className="font-bold text-neutral-600 uppercase block mb-1">Contact</span>
          <select
            aria-label="Account contact"
            className="w-full rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-xs"
            value={value.contactId ?? ''}
            onChange={(event) => {
              const contact = contacts.data?.find((row) => row.id === event.target.value)
              onChange({
                ...value,
                contactId: contact?.id ?? null,
                contactName: contact?.name ?? null,
              })
            }}
          >
            <option value="">No contact</option>
            {(contacts.data ?? [])
              .filter((row) => row.active)
              .map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name} · {row.phone}
                </option>
              ))}
          </select>
        </label>
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-3 space-y-2">
      <label className="block text-[11px]">
        <span className="font-bold text-neutral-600 uppercase block mb-1">Corporate account</span>
        <input
          aria-label="Corporate account"
          className="w-full rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-xs"
          placeholder="Type at least 2 letters, e.g. Prairie"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      {results.isFetching ? <p className="text-[11px] text-neutral-500">Searching…</p> : null}
      {results.isError ? <p className="text-[11px] text-red-600">Could not search accounts.</p> : null}
      {results.data && results.data.length === 0 ? (
        <p className="text-[11px] text-neutral-500">No active account matches “{term}”.</p>
      ) : null}
      <ul className="space-y-1">
        {(results.data ?? []).map((row) => (
          <li key={row.id}>
            <button
              type="button"
              className="w-full rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-left text-xs hover:bg-neutral-100"
              onClick={() => onChange({ id: row.id, name: row.name, contactId: null, contactName: null })}
            >
              {row.name}
            </button>
          </li>
        ))}
      </ul>
      {error ? <p className="text-[11px] font-medium text-red-600">{error}</p> : null}
    </div>
  )
}
