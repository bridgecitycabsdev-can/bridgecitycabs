import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { LatLngExpression } from 'leaflet'
import { divIcon } from 'leaflet'
import { Navigation } from 'lucide-react'
import { memo, useEffect, useMemo, useState } from 'react'
import { MapContainer, Marker, Polyline, TileLayer, useMap } from 'react-leaflet'
import { useStoreWithEqualityFn } from 'zustand/traditional'
import { useSession } from '@/app/session'
import { Button } from '@/components/ui/button'
import { apiErrorBody } from '@/features/bookings/api-error'
import {
  canAssign,
  formatDistance,
  metersBetween,
  pickupStop,
} from '@/features/bookings/booking-detail'
import { useBookingUi } from '@/features/bookings/selection'
import { useBookingDetail } from '@/features/bookings/use-booking-detail'
import { useDrafts } from '@/features/dispatch/drafts/store'
import { chipForStatus, driverMarkerView, useFleet, visibleDriverIds } from '@/features/fleet/store'
import { api } from '@/lib/api'
import { getAccessToken } from '@/app/session'
import { env } from '@/lib/env'
import 'leaflet/dist/leaflet.css'

const LETHBRIDGE: LatLngExpression = [49.6935, -112.8418]
const OSM_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'

function sameIds(left: string[], right: string[]) {
  if (left.length !== right.length) return false
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false
  }
  return true
}

export function FleetMap() {
  const ids = useStoreWithEqualityFn(
    useFleet,
    (state) => visibleDriverIds(state.drivers, state.chip),
    sameIds,
  )
  const selectedId = useBookingUi((state) => state.selectedId)
  const booking = useBookingDetail(selectedId)
  const draft = useDrafts((state) => state.drafts.find((row) => row.id === state.activeId) ?? null)
  const draftStops = draftStopsOf(draft?.form.pickup ?? null, draft?.form.vias ?? [], draft?.form.dropoff ?? null)
  const jobStops = booking.data
    ? [...booking.data.stops].sort((left, right) => left.sequence - right.sequence)
    : []
  const stops = draftStops.length > 0 ? draftStops : jobStops
  const pickup = stops[0] ?? null
  const dropoff = stops.length >= 2 ? stops[stops.length - 1] : null
  const vias = stops.slice(1, -1)
  const route = useDrivingRoute(stops)

  return (
    <div className="fleet-map relative h-full w-full">
      <MapContainer center={LETHBRIDGE} zoom={13} className="h-full w-full" scrollWheelZoom>
        <TileLayer attribution={OSM_ATTRIBUTION} url={OSM_TILES} />
        <FitSelection points={route.data?.coordinates ?? stops} />
        {ids.map((id) => (
          <DriverMarker key={id} id={id} />
        ))}
        {route.data ? (
          <>
            <Polyline
              positions={route.data.coordinates.map((point) => [point.lat, point.lng])}
              pathOptions={{ color: '#ffffff', weight: 8, opacity: 0.95 }}
            />
            <Polyline
              positions={route.data.coordinates.map((point) => [point.lat, point.lng])}
              pathOptions={{ color: '#C4161C', weight: 5, opacity: 1 }}
            />
          </>
        ) : route.isError ? (
          <Polyline
            positions={stops.map((stop) => [stop.lat, stop.lng])}
            pathOptions={{ color: '#C4161C', weight: 3, opacity: 0.8, dashArray: '8 8' }}
          />
        ) : null}
        {pickup ? <StopMarker point={pickup} label="P" color="#059669" title="Pickup" /> : null}
        {vias.map((stop, index) => (
          <StopMarker
            key={`${stop.lat},${stop.lng},${index}`}
            point={stop}
            label={String(index + 1)}
            color="#2563eb"
            title="Via stop"
          />
        ))}
        {dropoff ? <StopMarker point={dropoff} label="D" color="#C4161C" title="Drop-off" /> : null}
      </MapContainer>
      {ids.length === 0 ? (
        <p className="absolute top-3 left-12 z-[1000] rounded-lg bg-white/95 px-3 py-2 text-xs text-neutral-600 shadow">
          No drivers are online. A car appears here when its driver app sends a location.
        </p>
      ) : null}
      {stops.length >= 2 && route.isError ? (
        <p className="absolute top-3 right-3 z-[1000] max-w-xs rounded-lg bg-amber-50/95 px-3 py-2 text-xs text-amber-900 shadow">
          The road router has no route between these stops, so the dashed line is a straight-line
          guide. Check that both places are inside the service area and the OSRM router is running.
        </p>
      ) : null}
      <MapAssignPrompt bookingId={selectedId} />
      <MapTrackingHud />
    </div>
  )
}

function FitSelection({ points }: { points: { lat: number; lng: number }[] }) {
  const map = useMap()
  const key = points.map((point) => `${point.lat},${point.lng}`).join('|')
  useEffect(() => {
    if (points.length < 2) return
    map.fitBounds(
      points.map((point) => [point.lat, point.lng]),
      { padding: [48, 48], maxZoom: 14 },
    )
  }, [key, map])
  return null
}

function draftStopsOf(
  pickup: { lat: number; lng: number; address: string } | null,
  vias: { lat: number; lng: number; address: string; placeId: string }[],
  dropoff: { lat: number; lng: number; address: string } | null,
) {
  const stops: { lat: number; lng: number; address: string }[] = []
  if (pickup) stops.push(pickup)
  for (const via of vias) {
    if (via.placeId) stops.push(via)
  }
  if (dropoff) stops.push(dropoff)
  return stops
}

function useDrivingRoute(stops: { lat: number; lng: number }[]) {
  const key = stops.map((stop) => `${stop.lat},${stop.lng}`).join('|')
  return useQuery({
    queryKey: ['driving-route', key],
    enabled: stops.length >= 2,
    retry: 1,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const headers = new Headers({ 'Content-Type': 'application/json', 'X-Client': 'web' })
      const token = getAccessToken()
      if (token) headers.set('Authorization', `Bearer ${token}`)
      const response = await fetch(`${env.apiOrigin}/api/v1/fares/route`, {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ stops: stops.map((stop) => ({ lat: stop.lat, lng: stop.lng })) }),
      })
      if (!response.ok) throw new Error('Could not load the driving route')
      return (await response.json()) as {
        coordinates: { lat: number; lng: number }[]
        distanceM: number
        durationS: number
      }
    },
  })
}

function StopMarker({
  point,
  label,
  color,
  title,
}: {
  point: { lat: number; lng: number; address: string }
  label: string
  color: string
  title: string
}) {
  const icon = useMemo(
    () =>
      divIcon({
        className: '',
        iconSize: [28, 28],
        iconAnchor: [14, 14],
        html: `<span title="${escapeHtml(point.address)}" style="display:flex;width:28px;height:28px;align-items:center;justify-content:center;border-radius:8px;border:2px solid white;background:${color};color:white;font-size:12px;font-weight:700;box-shadow:0 1px 3px rgba(0,0,0,.25)">${label}</span>`,
      }),
    [color, label, point.address],
  )
  return <Marker position={[point.lat, point.lng]} icon={icon} title={title} />
}

const DriverMarker = memo(function DriverMarker({ id }: { id: string }) {
  const driver = useFleet((state) => state.drivers[id])
  const selectedId = useBookingUi((state) => state.selectedId)
  const setPrompt = useBookingUi((state) => state.setMapPrompt)
  const setToast = useBookingUi((state) => state.setToast)
  const role = useSession((state) => state.profile?.role.name)
  const booking = useBookingDetail(selectedId)

  const icon = useMemo(() => {
    if (!driver) return null
    const marker = driverMarkerView(driver)
    return divIcon({
      className: '',
      iconSize: [36, 28],
      iconAnchor: [18, 14],
      html: `<span title="${escapeHtml(markerTitle(driver))}" style="display:inline-flex;min-width:28px;cursor:pointer;align-items:center;justify-content:center;border-radius:999px;border:2px solid white;padding:0 6px;background:${marker.color};color:white;font-size:11px;line-height:24px;font-weight:600;box-shadow:0 1px 3px rgba(0,0,0,.3);opacity:${marker.faded ? 0.45 : 1}">${escapeHtml(marker.unit)}</span>`,
    })
  }, [driver])

  if (!driver || driver.lat == null || driver.lng == null || !icon) return null
  const free = chipForStatus(driver.status) === 'FREE'
  const assignable =
    Boolean(selectedId) &&
    booking.data != null &&
    canAssign(role, booking.data.status) &&
    free

  return (
    <Marker
      position={[driver.lat, driver.lng]}
      icon={icon}
      title={markerTitle(driver)}
      eventHandlers={{
        click: () => {
          if (!selectedId || !booking.data) {
            setToast(`${driver.unit} ${driver.name} · ${driver.status}`)
            return
          }
          if (!assignable || driver.lat == null || driver.lng == null) {
            setToast(`${driver.unit} ${driver.name} · ${driver.status}`)
            return
          }
          const pickup = pickupStop(booking.data.stops)
          if (!pickup) {
            setToast('This job has no pickup location')
            return
          }
          setPrompt({
            bookingId: selectedId,
            driverId: driver.id,
            unit: driver.unit,
            name: driver.name,
            distanceM: metersBetween(
              { lat: driver.lat, lng: driver.lng },
              { lat: pickup.lat, lng: pickup.lng },
            ),
          })
        },
      }}
    />
  )
})

function MapTrackingHud() {
  const selectedId = useBookingUi((state) => state.selectedId)
  const booking = useBookingDetail(selectedId)
  const data = booking.data
  const draft = useDrafts((state) => state.drafts.find((row) => row.id === state.activeId) ?? null)
  const draftReady = Boolean(draft?.form.pickup && draft.form.dropoff)
  return (
    <div className="absolute bottom-3 left-4 right-4 z-[1000] flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200/90 bg-white/95 px-4 py-2 text-xs shadow-lg backdrop-blur-md">
      {draftReady ? (
        <p className="font-medium text-neutral-800">
          New job route · {draft?.form.pickup?.address} → {draft?.form.dropoff?.address}
        </p>
      ) : data ? (
        <>
          <div className="flex items-center gap-2">
            <span className="size-2 rounded-full bg-[#C4161C]" />
            <span className="font-semibold text-neutral-800">Selected job</span>
            <span className="font-bold text-[#C4161C]">{data.trackingId}</span>
          </div>
          <div className="font-medium text-neutral-700">
            {data.driverUnit ? `Unit ${data.driverUnit}` : 'Unassigned'}
            {data.driverName ? ` · ${data.driverName}` : ''}
          </div>
          <div className="flex items-center gap-1 text-neutral-600">
            <Navigation className="size-3.5 text-[#C4161C]" />
            <span>{data.status.replaceAll('_', ' ')}</span>
          </div>
        </>
      ) : (
        <p className="text-neutral-600">Set a pickup and drop-off to draw the driving route.</p>
      )}
    </div>
  )
}

function MapAssignPrompt({ bookingId }: { bookingId: string | null }) {
  const prompt = useBookingUi((state) => state.mapPrompt)
  const setPrompt = useBookingUi((state) => state.setMapPrompt)
  const setToast = useBookingUi((state) => state.setToast)
  const queryClient = useQueryClient()
  const [pending, setPending] = useState(false)

  if (!prompt || prompt.bookingId !== bookingId) return null

  async function assign() {
    if (pending || !prompt) return
    setPending(true)
    try {
      const result = await api.POST('/api/v1/bookings/{id}/assign', {
        params: { path: { id: prompt.bookingId } },
        body: { driverId: prompt.driverId },
      })
      if (result.response.status === 409) {
        const body = apiErrorBody(result)
        const code = body.success ? body.data.code : undefined
        setToast(
          code === 'DRIVER_NOT_AVAILABLE' || !code
            ? 'Driver is no longer available'
            : 'Could not assign that driver',
        )
        setPrompt(null)
        return
      }
      if (!result.response.ok) {
        setToast('Could not assign that driver')
        return
      }
      void queryClient.invalidateQueries({ queryKey: ['bookings'] })
      void queryClient.invalidateQueries({ queryKey: ['booking', prompt.bookingId] })
      setPrompt(null)
      setToast(`Assigned to Unit ${prompt.unit}`)
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="absolute bottom-16 left-1/2 z-[1000] w-[min(22rem,calc(100%-1.5rem))] -translate-x-1/2 rounded-lg border bg-white p-3 shadow-lg">
      <p className="text-sm font-medium">
        Assign to Unit {prompt.unit} ({formatDistance(prompt.distanceM)} away)
      </p>
      <p className="text-neutral-500 text-xs">{prompt.name}</p>
      <div className="mt-2 flex justify-end gap-2">
        <Button type="button" size="xs" variant="outline" disabled={pending} onClick={() => setPrompt(null)}>
          Cancel
        </Button>
        <Button type="button" size="xs" disabled={pending} onClick={() => void assign()}>
          {pending ? 'Assigning…' : 'Confirm'}
        </Button>
      </div>
    </div>
  )
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function markerTitle(driver: { name: string; unit: string; stale: boolean }) {
  return driver.stale ? `${driver.unit} ${driver.name} · stale` : `${driver.unit} ${driver.name}`
}
