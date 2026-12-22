import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, FileText, Navigation, Plus, User, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSession } from '@/app/session'
import { AssignPanel } from '@/features/bookings/AssignPanel'
import {
  CANCEL_REASONS,
  canAssign,
  canCancel,
  canSwitchMode,
  canUnassign,
  dropoffStop,
  formatBranchTime,
  formatDistance,
  formatDuration,
  formatMoney,
  pickupStop,
  secondsLeft,
} from '@/features/bookings/booking-detail'
import {
  adjustBookingFare,
  confirmCashPayment,
  paymentStatusLabel,
  refundBooking,
} from '@/features/bookings/money-actions'
import { SearchPanel } from '@/features/bookings/SearchPanel'
import { useBookingUi } from '@/features/bookings/selection'
import { useBookingDetail } from '@/features/bookings/use-booking-detail'
import { dispatchConfigSchema } from '@/features/dispatch/drafts/schema'
import { useDrafts } from '@/features/dispatch/drafts/store'
import { api, jsonBody } from '@/lib/api'

const CASH_ROLES: readonly string[] = ['branch_admin', 'accounts_admin', 'super_admin']
const ADJUST_ROLES: readonly string[] = ['branch_admin', 'accounts_admin']
const REFUND_ROLES: readonly string[] = ['accounts_admin', 'super_admin']

export function JobDetailsModal() {
  const open = useBookingUi((state) => state.modalOpen)
  const tab = useBookingUi((state) => state.modalTab)
  const selectedId = useBookingUi((state) => state.selectedId)
  const closeModal = useBookingUi((state) => state.closeModal)
  const setTab = useBookingUi((state) => state.setTab)
  const branchId = useBranchId()

  const config = useQuery({
    queryKey: ['dispatch-config', branchId],
    enabled: open && Boolean(branchId),
    queryFn: async () => {
      const result = await api.GET('/api/v1/config/dispatch', {
        params: { query: { branchId: branchId! } },
      })
      if (!result.response.ok) throw new Error('Could not load dispatch rules')
      return dispatchConfigSchema.parse(await jsonBody(result))
    },
  })
  const timezone = config.data?.timezone ?? 'America/Edmonton'

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 backdrop-blur-xs p-2 sm:p-4 md:p-6 overflow-y-auto"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeModal()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Job details"
        className="my-auto flex max-h-[min(94vh,64rem)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl border border-neutral-200"
      >
        {/* Modal Top Header */}
        <header className="border-b border-neutral-200 bg-neutral-50/80 px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-neutral-900">
                  Job Management & Dispatch Control
                </h1>
              </div>
              <p className="text-[11px] text-neutral-500 mt-0.5 font-medium">
                Times shown in {timezone}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={closeModal}
                className="flex size-7 items-center justify-center rounded-lg text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>
          </div>

          {/* Navigation Mode Tabs */}
          <div className="mt-3 flex items-center gap-1" role="tablist" aria-label="Job modal">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'job'}
              onClick={() => setTab('job')}
              className={`rounded-full px-3.5 py-1 text-xs font-bold transition cursor-pointer ${
                tab === 'job'
                  ? 'bg-[#C4161C] text-white shadow-xs'
                  : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
              }`}
            >
              Job Details
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'assign'}
              onClick={() => setTab('assign')}
              className={`rounded-full px-3.5 py-1 text-xs font-bold transition cursor-pointer ${
                tab === 'assign'
                  ? 'bg-[#C4161C] text-white shadow-xs'
                  : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
              }`}
            >
              Candidate Drivers
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'search'}
              onClick={() => setTab('search')}
              className={`rounded-full px-3.5 py-1 text-xs font-bold transition cursor-pointer ${
                tab === 'search'
                  ? 'bg-[#C4161C] text-white shadow-xs'
                  : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
              }`}
            >
              Search & Lookup
            </button>
          </div>
        </header>

        {/* Modal Body */}
        <div className="min-h-0 flex-1 overflow-auto p-4 bg-[#F8F9FA]">
          {tab === 'search' ? <SearchPanel timezone={timezone} /> : null}
          {tab === 'assign' && selectedId ? <AssignPanel bookingId={selectedId} /> : null}
          {tab === 'job' && selectedId ? (
            <JobPanel bookingId={selectedId} timezone={timezone} />
          ) : null}
          {tab === 'job' && !selectedId ? (
            <p className="text-neutral-400 text-sm p-4">No job selected.</p>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function JobPanel({ bookingId, timezone }: { bookingId: string; timezone: string }) {
  const role = useSession((state) => state.profile?.role.name)
  const detail = useBookingDetail(bookingId)
  const offerCreated = useBookingUi((state) => state.offerCreated)
  const liveOffer = useBookingUi((state) => state.liveOffers[bookingId])
  const setTab = useBookingUi((state) => state.setTab)
  const setToast = useBookingUi((state) => state.setToast)
  const closeModal = useBookingUi((state) => state.closeModal)
  const selectBooking = useDrafts((state) => state.selectBooking)
  const showEdit = useDrafts((state) => state.showEdit)
  const queryClient = useQueryClient()
  const [now, setNow] = useState(() => Date.now())
  const [busy, setBusy] = useState<string | null>(null)
  const [cancelReason, setCancelReason] = useState<string>(CANCEL_REASONS[0].id)
  const [copied, setCopied] = useState(false)
  const [refundOpen, setRefundOpen] = useState(false)
  const [refundReason, setRefundReason] = useState('')
  const [refundAmount, setRefundAmount] = useState('')
  const [refundKey, setRefundKey] = useState('')

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const booking = detail.data
    if (!booking?.openOffer) return
    const expiresAt =
      typeof booking.openOffer.expiresAt === 'string'
        ? booking.openOffer.expiresAt
        : new Date(booking.openOffer.expiresAt).toISOString()
    offerCreated({
      bookingId: booking.id,
      offerId: booking.openOffer.id,
      driverId: booking.openOffer.driverId,
      driverName: booking.driverName ?? 'Driver',
      expiresAt,
    })
  }, [detail.data, offerCreated])

  if (detail.isPending) {
    return <p className="text-neutral-400 text-sm p-4">Loading job…</p>
  }
  if (!detail.data) {
    return <p className="text-destructive text-sm p-4">Could not load this job.</p>
  }

  const booking = detail.data
  const pickup = pickupStop(booking.stops)
  const dropoff = dropoffStop(booking.stops)
  const vias = booking.stops
    .filter((stop) => stop.type === 'STOP')
    .sort((left, right) => left.sequence - right.sequence)
  const offer = liveOffer ?? null
  const left = offer ? secondsLeft(offer.expiresAt, now) : 0
  const subtotalCents = booking.finalSubtotalCents ?? booking.quotedFareCents
  const taxCents = booking.finalTaxCents ?? booking.quotedTaxCents
  const totalCents = booking.finalFareCents ?? subtotalCents + taxCents
  const pendingPayment = booking.status === 'PAYMENT_PENDING'
  const canConfirmCash =
    pendingPayment &&
    booking.paymentMethod === 'CASH' &&
    CASH_ROLES.includes(role ?? '')
  const canAdjust = pendingPayment && ADJUST_ROLES.includes(role ?? '')
  const canRefund =
    booking.paymentMethod === 'CARD' &&
    (booking.paymentStatus === 'PAID' || booking.paymentStatus === 'PARTIALLY_REFUNDED') &&
    REFUND_ROLES.includes(role ?? '')
  const paymentHint = pendingPayment
    ? 'Waiting for payment. A branch or accounts admin confirms cash and adjusts the fare.'
    : booking.paymentStatus === 'PAID'
      ? 'Payment is complete.'
      : 'Payment is collected after the trip is completed.'

  async function copyTracking() {
    try {
      await navigator.clipboard.writeText(booking.trackingId)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1200)
    } catch {
      setToast('Could not copy tracking ID')
    }
  }

  async function runAction(key: string, work: () => Promise<boolean>) {
    if (busy) return
    setBusy(key)
    try {
      const ok = await work()
      if (!ok) return
      void queryClient.invalidateQueries({ queryKey: ['bookings'] })
      void queryClient.invalidateQueries({ queryKey: ['booking', bookingId] })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-4">
      {/* 1. Status Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neutral-200/90 bg-white p-3.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="font-mono text-base font-bold text-neutral-900">{booking.trackingId}</span>
          <button
            type="button"
            onClick={() => void copyTracking()}
            className="flex items-center gap-1 rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-[10px] text-neutral-600 hover:bg-neutral-200 cursor-pointer"
          >
            <Copy className="size-3" />
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 font-mono text-xs font-bold text-emerald-800">
            <span className="size-1.5 rounded-full bg-emerald-500" />
            <span>{booking.status}</span>
          </span>
          <div className="hidden md:flex items-center gap-2 text-xs text-neutral-500 font-medium">
            <span>Source: {booking.source}</span>
            <span>•</span>
            <span>Mode: {booking.assignMode}</span>
            <span>•</span>
            <span>Vehicle: {booking.vehicleType?.name ?? '—'}</span>
            <span>•</span>
            <span>{booking.zone === 'OUT_OF_TOWN' ? 'Out of town' : 'Inside town'}</span>
          </div>
        </div>
        {booking.scheduledAt ? (
          <div className="font-mono text-[11px] text-neutral-500">
            Pre-booked for {formatBranchTime(booking.scheduledAt, timezone)}
          </div>
        ) : null}
      </div>

      {/* 2. Action Buttons Bar */}
      <div className="flex flex-wrap items-center gap-2">
        {canAssign(role, booking.status) ? (
          <button
            type="button"
            aria-label="Assign"
            onClick={() => setTab('assign')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#C4161C] hover:bg-[#9E1017] px-3 py-1.5 text-xs font-bold text-white shadow-xs cursor-pointer"
          >
            <Plus className="size-3.5" />
            <span>{booking.driver ? 'Reassign driver' : 'Assign driver'}</span>
          </button>
        ) : null}

        {canUnassign(role, booking.status) ? (
          <button
            type="button"
            disabled={busy != null}
            onClick={() =>
              void runAction('unassign', async () => {
                const result = await api.POST('/api/v1/bookings/{id}/unassign', {
                  params: { path: { id: bookingId } },
                  body: {},
                })
                if (!result.response.ok) {
                  setToast('Could not unassign')
                  return false
                }
                setToast('Driver unassigned')
                return true
              })
            }
            className="rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 px-3 py-1.5 text-xs font-semibold text-neutral-700 shadow-xs cursor-pointer"
          >
            {busy === 'unassign' ? 'Unassigning…' : 'Unassign'}
          </button>
        ) : null}

        {canSwitchMode(role, booking.status) ? (
          <button
            type="button"
            disabled={busy != null}
            onClick={() =>
              void runAction('mode', async () => {
                const mode = booking.assignMode === 'AUTO' ? 'MANUAL' : 'AUTO'
                const result = await api.POST('/api/v1/bookings/{id}/dispatch-mode', {
                  params: { path: { id: bookingId } },
                  body: { mode },
                })
                if (!result.response.ok) {
                  setToast('Could not switch mode')
                  return false
                }
                setToast(mode === 'AUTO' ? 'Switched to Auto' : 'Switched to Manual')
                return true
              })
            }
            className="rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 px-3 py-1.5 text-xs font-semibold text-neutral-700 shadow-xs cursor-pointer"
          >
            {busy === 'mode'
              ? 'Switching…'
              : booking.assignMode === 'AUTO'
                ? 'Switch to Manual'
                : 'Switch to Auto'}
          </button>
        ) : null}

        {booking.editableFields.length ? (
          <button
            type="button"
            onClick={() => {
              selectBooking(bookingId)
              showEdit()
              closeModal()
            }}
            className="rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 px-3 py-1.5 text-xs font-semibold text-neutral-700 shadow-xs cursor-pointer"
          >
            Edit Details
          </button>
        ) : null}

        {canCancel(booking.status) ? (
          <div className="ml-auto flex items-center gap-1.5">
            <select
              className="rounded-lg border border-neutral-200 bg-white px-2 py-1 text-xs text-neutral-700 outline-none"
              value={cancelReason}
              onChange={(event) => setCancelReason(event.target.value)}
            >
              {CANCEL_REASONS.map((reason) => (
                <option key={reason.id} value={reason.id}>
                  {reason.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busy != null}
              onClick={() =>
                void runAction('cancel', async () => {
                  const result = await api.POST('/api/v1/bookings/{id}/cancel', {
                    params: { path: { id: bookingId } },
                    body: { reason: cancelReason as (typeof CANCEL_REASONS)[number]['id'] },
                  })
                  if (!result.response.ok) {
                    setToast('Could not cancel')
                    return false
                  }
                  setToast('Job cancelled')
                  return true
                })
              }
              className="rounded-lg border border-red-200 bg-white hover:bg-red-50 px-3 py-1.5 text-xs font-bold text-[#C4161C] shadow-xs cursor-pointer"
            >
              {busy === 'cancel' ? 'Cancelling…' : '⊗ Cancel job'}
            </button>
          </div>
        ) : null}
      </div>

      {/* 3. Main 2-Column Content */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Left Column: Route & Dossiers */}
        <div className="space-y-3.5">
          {/* Route Waypoints Card */}
          <div className="rounded-xl border border-neutral-200/90 bg-white p-3.5 shadow-xs space-y-2.5">
            <div className="flex items-center justify-between text-xs pb-1 border-b border-neutral-100">
              <span className="flex items-center gap-1.5 font-bold text-neutral-800">
                <Navigation className="size-3.5 text-[#C4161C]" />
                <span>Route</span>
              </span>
              <span className="font-mono text-[11px] text-neutral-500">
                {formatDistance(booking.distanceMeters)} • {formatDuration(booking.durationSeconds)}
              </span>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex items-start gap-2">
                <span className="mt-0.5 size-2 rounded-full bg-emerald-500 shrink-0" />
                <div>
                  <div className="text-[10px] uppercase font-bold text-neutral-400">PICKUP</div>
                  <div className="font-semibold text-neutral-900">{pickup?.address ?? '—'}</div>
                </div>
              </div>

              {vias.map((stop) => (
                <div key={stop.sequence} className="flex items-start gap-2">
                  <span className="mt-0.5 size-2 rounded-full bg-blue-500 shrink-0" />
                  <div>
                    <div className="text-[10px] uppercase font-bold text-neutral-400">VIA</div>
                    <div className="text-neutral-700">{stop.address}</div>
                  </div>
                </div>
              ))}

              <div className="flex items-start gap-2">
                <span className="mt-0.5 size-2 rounded-xs bg-[#C4161C] shrink-0" />
                <div>
                  <div className="text-[10px] uppercase font-bold text-neutral-400">DROPOFF</div>
                  <div className="font-semibold text-neutral-900">{dropoff?.address ?? '—'}</div>
                </div>
              </div>
            </div>
          </div>

          {/* Driver Dossier */}
          <div className="rounded-xl border border-neutral-200/90 bg-white p-3.5 shadow-xs">
            {booking.driverName ? (
              <div className="flex items-center gap-2.5">
                <div className="flex size-9 items-center justify-center rounded-full bg-red-100 text-[#C4161C] font-bold text-xs">
                  {initials(booking.driverName)}
                </div>
                <div>
                  <div className="font-bold text-xs text-neutral-900">{booking.driverName}</div>
                  <div className="text-[10px] text-neutral-500">
                    {booking.driverUnit ? `Unit ${booking.driverUnit}` : 'No unit'}
                    {booking.vehicle?.plateNumber ? ` • Plate ${booking.vehicle.plateNumber}` : ''}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-neutral-500">No driver assigned yet.</p>
            )}
          </div>

          {/* Passenger Dossier */}
          <div className="rounded-xl border border-neutral-200/90 bg-white p-3.5 shadow-xs space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex size-9 items-center justify-center rounded-full bg-neutral-100 text-neutral-700 font-bold text-xs">
                  <User className="size-4" />
                </div>
                <div>
                  <div className="font-bold text-xs text-neutral-900">{booking.passengerName}</div>
                  <div className="font-mono text-[11px] text-neutral-500">{booking.passengerPhone}</div>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1 border-t border-neutral-100">
              <a
                href={`tel:${booking.passengerPhone}`}
                className="flex-1 rounded-lg border border-neutral-200 bg-neutral-50 hover:bg-neutral-100 py-1.5 text-center text-xs font-semibold text-neutral-700"
              >
                Call {booking.passengerName.split(' ')[0]}
              </a>
            </div>
          </div>
        </div>

        {/* Right Column: Fare & Settlement + Timeline */}
        <div className="space-y-3.5">
          {/* Fare & Meter Settlement */}
          <div className="rounded-xl border border-neutral-200/90 bg-white p-3.5 shadow-xs space-y-3">
            <div className="text-[11px] font-bold tracking-wider text-neutral-600 uppercase border-b border-neutral-100 pb-1">
              Fare & Meter Settlement
            </div>

            <div className="space-y-1.5 text-xs text-neutral-600">
              <div className="flex justify-between">
                <span>{booking.finalSubtotalCents != null ? 'Final subtotal:' : 'Quoted subtotal:'}</span>
                <span className="font-mono font-medium">{formatMoney(subtotalCents)} CAD</span>
              </div>
              <div className="flex justify-between">
                <span>Tax:</span>
                <span className="font-mono font-medium">{formatMoney(taxCents)} CAD</span>
              </div>
              {booking.fixedFareCents != null ? (
                <div className="flex justify-between">
                  <span>Fixed fare (dispatcher):</span>
                  <span className="font-mono font-medium">{formatMoney(booking.fixedFareCents)} CAD</span>
                </div>
              ) : null}
            </div>

            {/* Total Collectible Box */}
            <div className="rounded-xl bg-[#C4161C] p-3 text-white flex items-center justify-between shadow-xs">
              <div className="text-xs font-semibold uppercase tracking-wide opacity-90">
                Total Collectible
              </div>
              <div className="text-xl font-bold font-mono">{formatMoney(totalCents)} CAD</div>
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="text-neutral-500">
                Payment: <strong className="text-neutral-800">{booking.paymentMethod}</strong> ·{' '}
                <strong className="text-neutral-800">{paymentStatusLabel(booking.paymentStatus)}</strong>
              </span>
            </div>

            {canConfirmCash || canAdjust || canRefund ? (
            <div className="flex items-center gap-2 pt-1">
              {canConfirmCash ? (
              <button
                type="button"
                disabled={busy != null}
                onClick={() =>
                  void runAction('cash', async () => {
                    const ok = await confirmCashPayment(bookingId)
                    if (!ok) {
                      setToast('Could not confirm cash')
                      return false
                    }
                    setToast('Cash confirmed')
                    return true
                  })
                }
                className="flex-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 py-2 text-center text-xs font-bold text-white shadow-xs cursor-pointer"
              >
                {busy === 'cash' ? 'Confirming…' : `Confirm cash (${formatMoney(totalCents)})`}
              </button>
              ) : null}
              {canAdjust ? (
              <button
                type="button"
                disabled={busy != null}
                onClick={() =>
                  void runAction('adjust', async () => {
                    const current =
                      booking.finalSubtotalCents != null
                        ? (booking.finalSubtotalCents / 100).toFixed(2)
                        : ''
                    const dollars = window.prompt('New subtotal (CAD)', current)
                    if (dollars == null) return false
                    const subtotalCents = Math.round(Number(dollars) * 100)
                    if (!Number.isFinite(subtotalCents) || subtotalCents < 0) {
                      setToast('Enter a valid subtotal')
                      return false
                    }
                    const reason = window.prompt('Reason for fare adjustment')
                    if (reason == null || !reason.trim()) {
                      setToast('Reason is required')
                      return false
                    }
                    const ok = await adjustBookingFare(bookingId, {
                      subtotalCents,
                      reason: reason.trim(),
                    })
                    if (!ok) {
                      setToast('Could not adjust fare')
                      return false
                    }
                    setToast('Fare adjusted')
                    return true
                  })
                }
                className="rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 px-3 py-2 text-center text-xs font-semibold text-neutral-700 shadow-xs cursor-pointer"
              >
                {busy === 'adjust' ? 'Adjusting…' : 'Adjust fare'}
              </button>
              ) : null}
              {canRefund ? (
              <button
                type="button"
                onClick={() => {
                  setRefundAmount((totalCents / 100).toFixed(2))
                  setRefundReason('')
                  setRefundKey(crypto.randomUUID())
                  setRefundOpen(true)
                }}
                className="rounded-lg bg-red-100 hover:bg-red-200 border border-red-200/80 px-3 py-2 text-center text-xs font-bold text-[#C4161C] shadow-xs cursor-pointer"
              >
                Refund
              </button>
              ) : null}
            </div>
            ) : (
              <p className="text-[11px] text-neutral-500">{paymentHint}</p>
            )}
          </div>

          {/* Refund Payment Dialog Modal */}
          {refundOpen ? (
            <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/50 p-4 backdrop-blur-2xs">
              <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl border border-neutral-200 space-y-4 animate-in fade-in zoom-in-95 duration-150">
                <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
                  <div>
                    <h3 className="font-bold text-sm text-neutral-900">Refund card payment</h3>
                    <p className="text-[11px] text-neutral-500">
                      {booking.trackingId} • {booking.passengerName}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Close refund"
                    onClick={() => setRefundOpen(false)}
                    className="rounded-full p-1 text-neutral-400 hover:text-neutral-700 transition"
                  >
                    <X className="size-4" />
                  </button>
                </div>

                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-neutral-700 block">Amount (CAD)</span>
                  <input
                    inputMode="decimal"
                    value={refundAmount}
                    onChange={(event) => setRefundAmount(event.target.value)}
                    className="w-full rounded-lg border border-neutral-300 p-2 font-mono text-sm text-neutral-800 outline-none focus:border-[#C4161C] focus:ring-1 focus:ring-[#C4161C]"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-neutral-700 block">Reason</span>
                  <textarea
                    rows={3}
                    value={refundReason}
                    onChange={(e) => setRefundReason(e.target.value)}
                    placeholder="e.g. Passenger was charged twice"
                    className="w-full rounded-lg border border-neutral-300 p-2 text-xs text-neutral-800 outline-none focus:border-[#C4161C] focus:ring-1 focus:ring-[#C4161C]"
                  />
                </label>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-100">
                  <button
                    type="button"
                    onClick={() => setRefundOpen(false)}
                    className="rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busy != null}
                    onClick={() =>
                      void runAction('refund', async () => {
                        const amountCents = Math.round(Number(refundAmount) * 100)
                        if (!Number.isFinite(amountCents) || amountCents <= 0 || amountCents > totalCents) {
                          setToast('Enter an amount up to the trip total')
                          return false
                        }
                        if (!refundReason.trim()) {
                          setToast('Reason is required')
                          return false
                        }
                        const ok = await refundBooking(
                          bookingId,
                          { amountCents, reason: refundReason.trim() },
                          refundKey,
                        )
                        if (!ok) {
                          setToast('Could not refund this payment')
                          return false
                        }
                        setRefundOpen(false)
                        setToast('Refund sent')
                        return true
                      })
                    }
                    className="rounded-lg bg-[#C4161C] hover:bg-[#9E1017] px-4 py-1.5 text-xs font-bold text-white shadow-xs cursor-pointer disabled:opacity-60"
                  >
                    {busy === 'refund' ? 'Refunding…' : 'Refund'}
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {booking.notes ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900 shadow-2xs">
              <div className="text-[10px] font-bold uppercase tracking-wider text-amber-800 mb-1 flex items-center gap-1">
                <FileText className="size-3 text-amber-600" />
                <span>Dispatcher notes</span>
              </div>
              <p className="text-neutral-700">{booking.notes}</p>
            </div>
          ) : null}

          {/* Timeline & Audit */}
          <div className="rounded-xl border border-neutral-200/90 bg-white p-3.5 shadow-xs space-y-2">
            <div className="text-[11px] font-bold tracking-wider text-neutral-600 uppercase border-b border-neutral-100 pb-1">
              Trip history
            </div>

            <ol className="space-y-1.5 text-xs text-neutral-600">
              {booking.history.map((row) => (
                <li key={row.id} className="flex items-center justify-between gap-2">
                  <span className="font-medium text-neutral-800">
                    {row.fromStatus ? `${row.fromStatus} → ` : ''}
                    {row.toStatus}
                    {row.reason ? ` · ${row.reason}` : ''}
                  </span>
                  <span className="font-mono text-[10px] text-neutral-400 shrink-0">
                    {formatBranchTime(row.createdAt, timezone)}
                  </span>
                </li>
              ))}
              {offer ? (
                <li className="flex justify-between font-bold text-[#C4161C]">
                  <span>Offered to {offer.driverName || 'a driver'}</span>
                  <span>{left}s left</span>
                </li>
              ) : null}
              {booking.history.length === 0 && !offer ? (
                <li className="text-neutral-400">No status changes recorded yet.</li>
              ) : null}
            </ol>
          </div>
        </div>
      </div>

      {/* Modal Bottom Footer Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200 pt-3 text-[11px] font-mono text-neutral-500">
        <div>
          Created by <span>{booking.createdBy}</span> / Assigned by {booking.assignedBy || '—'}
        </div>
        <div>Created {formatBranchTime(booking.createdAt, timezone)}</div>
      </div>
    </div>
  )
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}

function useBranchId() {
  const role = useSession((state) => state.profile?.role.name)
  const selected = useSession((state) => state.branchId)
  const own = useSession((state) => state.profile?.branch?.id)
  return role === 'super_admin' ? selected : (own ?? null)
}
