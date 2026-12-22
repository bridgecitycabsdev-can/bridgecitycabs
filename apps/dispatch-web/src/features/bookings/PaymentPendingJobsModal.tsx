import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Check,
  ExternalLink,
  ShieldAlert,
  X,
} from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/app/session'
import { formatMoney } from '@/features/bookings/booking-detail'
import { jobsPageSchema, oldestJob, timeAgo, type JobRow } from '@/features/bookings/jobs-table'
import { adjustBookingFare, confirmCashPayment } from '@/features/bookings/money-actions'
import { useOpsPanels } from '@/features/bookings/ops-panels'
import { useBookingUi } from '@/features/bookings/selection'
import { useDrafts } from '@/features/dispatch/drafts/store'
import { api, jsonBody } from '@/lib/api'

export function PaymentPendingJobsModal() {
  const open = useOpsPanels((state) => state.paymentPendingOpen)
  const close = useOpsPanels((state) => state.closePaymentPending)
  const branchId = useBranchId()
  const role = useSession((state) => state.profile?.role.name) ?? ''
  const canConfirm = ['branch_admin', 'accounts_admin', 'super_admin'].includes(role)
  const canAdjust = ['branch_admin', 'accounts_admin'].includes(role)
  const openJob = useBookingUi((state) => state.openJob)
  const setToast = useBookingUi((state) => state.setToast)
  const selectBooking = useDrafts((state) => state.selectBooking)
  const queryClient = useQueryClient()
  const [busyId, setBusyId] = useState<string | null>(null)

  const page = useQuery({
    queryKey: ['bookings', 'payment_pending', branchId],
    enabled: open && Boolean(branchId),
    queryFn: async () => {
      const result = await api.GET('/api/v1/bookings', {
        params: {
          query: {
            tab: 'payment_pending',
            page: 1,
            pageSize: 20,
            ...(branchId ? { branchId } : {}),
          } as never,
        },
      })
      if (!result.response.ok) throw new Error('Could not load payment-pending jobs')
      return jobsPageSchema.parse(await jsonBody(result))
    },
  })

  async function handleConfirmCash(id: string) {
    setBusyId(id)
    try {
      const ok = await confirmCashPayment(id)
      if (!ok) {
        setToast('Could not confirm cash')
        return
      }
      setToast('Cash confirmed')
      void queryClient.invalidateQueries({ queryKey: ['bookings'] })
      void queryClient.invalidateQueries({ queryKey: ['dispatch-config'] })
    } finally {
      setBusyId(null)
    }
  }

  async function handleAdjustFare(id: string) {
    const dollars = window.prompt('New subtotal (CAD)')
    if (dollars == null) return
    const subtotalCents = Math.round(Number(dollars) * 100)
    if (!Number.isFinite(subtotalCents) || subtotalCents < 0) {
      setToast('Enter a valid subtotal')
      return
    }
    const reason = window.prompt('Reason for fare adjustment')
    if (reason == null || !reason.trim()) {
      setToast('Reason is required')
      return
    }
    setBusyId(id)
    try {
      const ok = await adjustBookingFare(id, {
        subtotalCents,
        reason: reason.trim(),
      })
      if (!ok) {
        setToast('Could not adjust fare')
        return
      }
      setToast('Fare adjusted')
      void queryClient.invalidateQueries({ queryKey: ['bookings'] })
      void queryClient.invalidateQueries({ queryKey: ['dispatch-config'] })
    } finally {
      setBusyId(null)
    }
  }

  if (!open) return null

  const pendingJobs = page.data?.data ?? []
  const count = page.data?.meta.total ?? pendingJobs.length

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 backdrop-blur-xs p-2 sm:p-4 md:p-6 overflow-y-auto"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Payment pending jobs"
        className="my-auto flex max-h-[min(94vh,58rem)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl border border-neutral-200"
      >
        {/* Modal Top Header */}
        <header className="border-b border-neutral-200 bg-neutral-50/80 px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold tracking-tight text-neutral-900">
                Payment pending
              </h1>
              <span className="flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800">
                <span className="size-1.5 rounded-full bg-amber-600" />
                <span>{count}</span>
              </span>
            </div>

            <button
              type="button"
              onClick={close}
              className="flex size-7 items-center justify-center rounded-lg text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>
        </header>

        {/* Modal Body */}
        <div className="min-h-0 flex-1 overflow-auto p-4 bg-[#F8F9FA] space-y-4">
          {/* Audit Mandate Notice */}
          <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-3 text-xs text-amber-900 flex items-start gap-2.5 shadow-2xs">
            <ShieldAlert className="size-4 text-amber-700 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              <strong>Manual Audit Mandate:</strong> The system never confirms money automatically.
              Staff must verify cash received in cab or reconcile driver wallet ledger before marking
              complete.
            </p>
          </div>

          {/* Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl border border-neutral-200/90 bg-white p-3.5 shadow-xs">
              <div className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                WAITING
              </div>
              <div className="text-2xl font-bold font-mono text-neutral-900 mt-1">{count}</div>
            </div>

            <div className="rounded-xl border border-neutral-200/90 bg-white p-3.5 shadow-xs">
              <div className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                TOTAL TO COLLECT
              </div>
              <div className="text-2xl font-bold font-mono text-[#C4161C] mt-1">
                {formatMoney(pendingJobs.reduce((sum, job) => sum + fareCents(job), 0))}
              </div>
            </div>

            <div className="rounded-xl border border-neutral-200/90 bg-white p-3.5 shadow-xs">
              <div className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                OLDEST TRIP
              </div>
              <div className="text-xl font-bold text-neutral-900 mt-1">
                {oldestJob(pendingJobs)?.trackingId ?? '—'}
              </div>
            </div>
          </div>

          {/* Pending Jobs List */}
          <div className="space-y-2.5">
            {/* If API returns real jobs */}
            {pendingJobs.map((job) => (
              <div
                key={job.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neutral-200/90 bg-white p-3.5 shadow-xs transition hover:border-[#C4161C]"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-[#C4161C]">{job.trackingId}</span>
                    <span className="text-neutral-400 text-xs">•</span>
                    <span className="text-xs font-bold text-neutral-900">{job.passengerName}</span>
                    <span className="text-neutral-400 text-xs">•</span>
                    <span className="text-xs text-neutral-500">Booked {timeAgo(job.createdAt)}</span>
                  </div>
                  <div className="mt-1 font-mono text-xs font-bold text-neutral-800">
                    {fareLabel(job)} · {job.paymentMethod ?? 'CASH'}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {canAdjust ? (
                  <button
                    type="button"
                    disabled={busyId != null}
                    onClick={() => void handleAdjustFare(job.id)}
                    className="flex items-center gap-1 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 px-3 py-1.5 text-xs font-semibold text-neutral-700 shadow-xs cursor-pointer disabled:opacity-50"
                  >
                    Adjust fare
                  </button>
                  ) : null}
                  {canConfirm && (job.paymentMethod ?? 'CASH') === 'CASH' ? (
                  <button
                    type="button"
                    disabled={busyId != null}
                    onClick={() => void handleConfirmCash(job.id)}
                    className="flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white shadow-xs cursor-pointer disabled:opacity-50"
                  >
                    <Check className="size-3.5" />
                    <span>Confirm cash</span>
                  </button>
                  ) : null}
                  <button
                    type="button"
                    aria-label={`Open ${job.trackingId}`}
                    onClick={() => {
                      selectBooking(job.id)
                      openJob(job.id)
                      close()
                    }}
                    className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 cursor-pointer"
                  >
                    <ExternalLink className="size-4" />
                  </button>
                </div>
              </div>
            ))}
            {page.isPending ? (
              <p className="text-neutral-500 text-sm py-6 text-center">Loading trips…</p>
            ) : null}
            {page.isError ? (
              <p className="text-[#C4161C] text-sm py-6 text-center">Could not load payment-pending trips.</p>
            ) : null}
            {pendingJobs.length === 0 && page.isSuccess ? (
              <p className="text-neutral-500 text-sm py-6 text-center">No trips are waiting for payment.</p>
            ) : null}
          </div>
        </div>

        {/* Modal Bottom Footer */}
        <footer className="border-t border-neutral-200 bg-neutral-50 px-4 py-2.5 text-center sm:text-left text-[11px] text-neutral-500">
          {canConfirm
            ? 'Confirm cash only after the driver hands it in.'
            : 'A branch or accounts admin confirms cash and adjusts fares. Open a trip to see its details.'}
        </footer>
      </div>
    </div>
  )
}

function fareCents(job: JobRow) {
  if (job.finalFareCents != null) return job.finalFareCents
  return (job.quotedFareCents ?? 0) + (job.quotedTaxCents ?? 0)
}

function fareLabel(job: JobRow) {
  const cents = fareCents(job)
  return cents > 0 ? formatMoney(cents) : 'Fare pending'
}

function useBranchId() {
  const role = useSession((state) => state.profile?.role.name)
  const selected = useSession((state) => state.branchId)
  const own = useSession((state) => state.profile?.branch?.id)
  return role === 'super_admin' ? selected : (own ?? null)
}
