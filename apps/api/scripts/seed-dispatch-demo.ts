import { PrismaClient, type BookingStatus, type FareZone, type PaymentMethod } from '@prisma/client'
import argon2 from 'argon2'
import { Redis } from 'ioredis'
import { calcFare } from '../src/fares/calc-fare.js'
import {
  DRIVER_HASH_FIELDS,
  driverKey,
  geoAvailableKey,
  onlineKey,
  presenceKey,
} from '../src/redis/redis.keys.js'

/**
 * Local and staging test data for the dispatch console. Safe to run again:
 * every row is keyed by a fixed email, plate, or BC-DEMO tracking id.
 * Run with: pnpm seed:demo (after `prisma db seed`).
 */

const prisma = new PrismaClient()
const DEMO_PASSWORD = 'password4402'

const STAFF = [
  { email: 'superadmin.demo@bridgecabs.ca', name: 'Super Admin Demo', role: 'super_admin' },
  { email: 'dispatcher.kline@bridgecabs.ca', name: 'Dispatcher Kline', role: 'dispatcher' },
  { email: 'branchadmin.demo@bridgecabs.ca', name: 'Branch Admin Demo', role: 'branch_admin' },
  { email: 'accounts.demo@bridgecabs.ca', name: 'Accounts Demo', role: 'accounts_admin' },
  { email: 'care.demo@bridgecabs.ca', name: 'Customer Care Demo', role: 'customer_care' },
  { email: 'hr.demo@bridgecabs.ca', name: 'HR Admin Demo', role: 'hr_admin' },
] as const

/** Placeholder out-of-town rates so Coaldale or Fort Macleod trips can be priced. */
const OUT_OF_TOWN_FARES = [
  { type: 'Sedan', baseFareCents: 795, perKmCents: 199 },
  { type: 'SUV', baseFareCents: 795, perKmCents: 199 },
  { type: 'Minivan', baseFareCents: 895, perKmCents: 210 },
  { type: 'Luxury', baseFareCents: 3500, perKmCents: 650 },
] as const

type Presence = 'AVAILABLE' | 'ASSIGNED' | 'ARRIVED' | 'ON_TRIP' | 'AWAY'

const DRIVERS: {
  email: string
  phone: string
  firstName: string
  lastName: string
  unit: string
  plate: string
  type: 'Sedan' | 'Minivan' | 'Luxury'
  lat: number
  lng: number
  status: Presence
  lady: boolean
}[] = [
  { email: 'demo.unit111@bridgecabs.ca', phone: '+14035550121', firstName: 'Priya', lastName: 'Shah', unit: '111', plate: 'DEMO-111', type: 'Sedan', lat: 49.6992, lng: -112.8324, status: 'AVAILABLE', lady: true },
  { email: 'demo.unit123@bridgecabs.ca', phone: '+14035550122', firstName: 'Noah', lastName: 'Bennett', unit: '123', plate: 'DEMO-123', type: 'Sedan', lat: 49.6884, lng: -112.8548, status: 'ASSIGNED', lady: false },
  { email: 'demo.unit214@bridgecabs.ca', phone: '+14035550123', firstName: 'Sam', lastName: 'Okoye', unit: '214', plate: 'DEMO-214', type: 'Sedan', lat: 49.6948, lng: -112.8462, status: 'ON_TRIP', lady: false },
  { email: 'demo.unit305@bridgecabs.ca', phone: '+14035550124', firstName: 'Grace', lastName: 'Martel', unit: '305', plate: 'DEMO-305', type: 'Minivan', lat: 49.7041, lng: -112.8097, status: 'AVAILABLE', lady: true },
  { email: 'demo.unit401@bridgecabs.ca', phone: '+14035550125', firstName: 'Omar', lastName: 'Farouk', unit: '401', plate: 'DEMO-401', type: 'Luxury', lat: 49.6603, lng: -112.8001, status: 'ARRIVED', lady: false },
  { email: 'demo.unit118@bridgecabs.ca', phone: '+14035550126', firstName: 'Jonas', lastName: 'Lindqvist', unit: '118', plate: 'DEMO-118', type: 'Sedan', lat: 49.6719, lng: -112.8689, status: 'AWAY', lady: false },
]

const PLACES = {
  parkPlace: { address: 'Park Place Mall, 501 1 Ave S, Lethbridge', lat: 49.6999, lng: -112.8401 },
  arena: { address: 'VisitLethbridge.com Arena, 2510 Scenic Dr S, Lethbridge', lat: 49.6727, lng: -112.8066 },
  cityHall: { address: 'Lethbridge City Hall, 910 4 Ave S', lat: 49.6936, lng: -112.8416 },
  airport: { address: 'Lethbridge Airport (YQL), 417 Stubb Ross Rd', lat: 49.6303, lng: -112.7998 },
  university: { address: 'University of Lethbridge, 4401 University Dr W', lat: 49.6788, lng: -112.8585 },
  hospital: { address: 'Chinook Regional Hospital, 960 19 St S', lat: 49.6825, lng: -112.8168 },
  college: { address: 'Lethbridge College, 3000 College Dr S', lat: 49.6662, lng: -112.7932 },
  galt: { address: 'Galt Museum, 502 1 St S', lat: 49.6975, lng: -112.8475 },
  hotel: { address: 'Prairie Hotel, 500 Scenic Dr S', lat: 49.6929, lng: -112.8487 },
  westside: { address: 'Crossings Shopping Centre, 120 Kensington Rd W', lat: 49.7178, lng: -112.8926 },
  coaldale: { address: 'Coaldale Town Office, 1920 17 St, Coaldale', lat: 49.7228, lng: -112.6212 },
  fortMacleod: { address: 'Fort Macleod, AB', lat: 49.7246, lng: -113.4018 },
}

type Place = (typeof PLACES)[keyof typeof PLACES]

type DemoJob = {
  trackingId: string
  status: BookingStatus
  passengerName: string
  passengerPhone: string
  type: 'Sedan' | 'Minivan' | 'Luxury'
  zone: FareZone
  stops: Place[]
  driverUnit?: string
  assignMode?: 'AUTO' | 'MANUAL'
  minutesAgo: number
  searchMinutesAgo?: number
  scheduledInHours?: number
  paymentMethod?: PaymentMethod
  account?: boolean
  notes?: string
  vanOnly?: boolean
  ladyDriverOnly?: boolean
  cancelReason?: 'PASSENGER_REQUEST' | 'DUPLICATE'
}

const JOBS: DemoJob[] = [
  { trackingId: 'BC-DEMO-WAIT', status: 'SEARCHING_DRIVER', passengerName: 'Elena Voss', passengerPhone: '+14035550131', type: 'Sedan', zone: 'INSIDE_TOWN', stops: [PLACES.parkPlace, PLACES.arena], minutesAgo: 2, searchMinutesAgo: 2, notes: 'Waiting at the north entrance' },
  { trackingId: 'BC-DEMO-TIMEOUT', status: 'SEARCHING_DRIVER', passengerName: 'Liam Carter', passengerPhone: '+14035550134', type: 'Sedan', zone: 'INSIDE_TOWN', stops: [PLACES.galt, PLACES.hospital], minutesAgo: 22, searchMinutesAgo: 20 },
  { trackingId: 'BC-DEMO-NODRIVER', status: 'NO_DRIVER_FOUND', passengerName: 'Fatima Noor', passengerPhone: '+14035550135', type: 'Minivan', zone: 'INSIDE_TOWN', stops: [PLACES.westside, PLACES.college], minutesAgo: 35, assignMode: 'AUTO', vanOnly: true },
  { trackingId: 'BC-DEMO-OUTTOWN', status: 'SEARCHING_DRIVER', passengerName: 'Ravi Patel', passengerPhone: '+14035550136', type: 'Sedan', zone: 'OUT_OF_TOWN', stops: [PLACES.cityHall, PLACES.coaldale], minutesAgo: 3, searchMinutesAgo: 3 },
  { trackingId: 'BC-DEMO-PREBOOK', status: 'SCHEDULED', passengerName: 'Hannah Brooks', passengerPhone: '+14035550137', type: 'Luxury', zone: 'OUT_OF_TOWN', stops: [PLACES.hotel, PLACES.fortMacleod], minutesAgo: 60, scheduledInHours: 20, notes: 'Two suitcases' },
  { trackingId: 'BC-DEMO-ASSIGNED', status: 'DRIVER_ASSIGNED', passengerName: 'Marcus Hale', passengerPhone: '+14035550132', type: 'Sedan', zone: 'INSIDE_TOWN', stops: [PLACES.cityHall, PLACES.airport], driverUnit: '123', minutesAgo: 6 },
  { trackingId: 'BC-DEMO-ARRIVED', status: 'DRIVER_ARRIVED', passengerName: 'Sofia Rossi', passengerPhone: '+14035550138', type: 'Luxury', zone: 'INSIDE_TOWN', stops: [PLACES.college, PLACES.hotel], driverUnit: '401', minutesAgo: 12, account: true, paymentMethod: 'ACCOUNT' },
  { trackingId: 'BC-DEMO-TRIP', status: 'TRIP_STARTED', passengerName: 'Clara Nguyen', passengerPhone: '+14035550133', type: 'Sedan', zone: 'INSIDE_TOWN', stops: [PLACES.university, PLACES.galt, PLACES.parkPlace], driverUnit: '214', minutesAgo: 18 },
  { trackingId: 'BC-DEMO-PAYPEND', status: 'PAYMENT_PENDING', passengerName: 'Daniel Kim', passengerPhone: '+14035550139', type: 'Sedan', zone: 'INSIDE_TOWN', stops: [PLACES.hospital, PLACES.westside], driverUnit: '111', minutesAgo: 45 },
  { trackingId: 'BC-DEMO-CLOSED', status: 'CLOSED', passengerName: 'Aisha Bello', passengerPhone: '+14035550140', type: 'Minivan', zone: 'INSIDE_TOWN', stops: [PLACES.airport, PLACES.hotel], driverUnit: '305', minutesAgo: 120 },
  { trackingId: 'BC-DEMO-ACCOUNT', status: 'CLOSED', passengerName: 'Prairie Hotel guest', passengerPhone: '+14035550210', type: 'Sedan', zone: 'INSIDE_TOWN', stops: [PLACES.hotel, PLACES.airport], driverUnit: '111', minutesAgo: 180, account: true, paymentMethod: 'ACCOUNT' },
  { trackingId: 'BC-DEMO-CANCELLED', status: 'CANCELLED', passengerName: 'Tom Becker', passengerPhone: '+14035550141', type: 'Sedan', zone: 'INSIDE_TOWN', stops: [PLACES.galt, PLACES.university], minutesAgo: 90, cancelReason: 'PASSENGER_REQUEST' },
]

const ASSIGNED_STATUSES: readonly BookingStatus[] = [
  'DRIVER_ASSIGNED',
  'DRIVER_ARRIVING',
  'DRIVER_ARRIVED',
  'TRIP_STARTED',
  'PAYMENT_PENDING',
  'CLOSED',
]

async function main() {
  const redisUrl = process.env.REDIS_URL
  if (!redisUrl) throw new Error('REDIS_URL is not set')
  const branch = await prisma.branch.findFirst({ where: { name: 'Lethbridge', active: true } })
  if (!branch) throw new Error('Lethbridge branch is missing. Run `pnpm exec prisma db seed` first.')

  const roles = new Map((await prisma.role.findMany()).map((role) => [role.name, role.id]))
  const types = new Map((await prisma.vehicleType.findMany()).map((type) => [type.name, type.id]))
  for (const name of ['Sedan', 'Minivan', 'Luxury']) {
    if (!types.has(name)) throw new Error(`Vehicle type ${name} is missing. Run the base seed first.`)
  }
  const passwordHash = await argon2.hash(DEMO_PASSWORD)

  const staffIds = new Map<string, string>()
  for (const person of STAFF) {
    const roleId = roles.get(person.role)
    if (!roleId) throw new Error(`Role ${person.role} is missing`)
    const user = await prisma.user.upsert({
      where: { email: person.email },
      update: { roleId, branchId: branch.id, isActive: true },
      create: {
        email: person.email,
        displayName: person.name,
        passwordHash,
        roleId,
        branchId: branch.id,
        isActive: true,
      },
    })
    staffIds.set(person.role, user.id)
  }
  const dispatcherId = staffIds.get('dispatcher')!

  for (const fare of OUT_OF_TOWN_FARES) {
    const vehicleTypeId = types.get(fare.type)
    if (!vehicleTypeId) continue
    await prisma.fareRule.upsert({
      where: { branchId_vehicleTypeId_zone: { branchId: branch.id, vehicleTypeId, zone: 'OUT_OF_TOWN' } },
      update: {},
      create: {
        branchId: branch.id,
        vehicleTypeId,
        zone: 'OUT_OF_TOWN',
        title: `${fare.type} out of town (demo rate)`,
        baseFareCents: fare.baseFareCents,
        perKmCents: fare.perKmCents,
      },
    })
  }
  const fareRules = await prisma.fareRule.findMany({ where: { branchId: branch.id, active: true } })

  const models = await demoModels(types)
  const requiredDocs = await prisma.documentType.findMany({ where: { required: true } })
  const driverRoleId = roles.get('driver')
  if (!driverRoleId) throw new Error('driver role is missing')
  const byUnit = new Map<string, { driverId: string; vehicleId: string; name: string }>()

  for (const demo of DRIVERS) {
    const user = await prisma.user.upsert({
      where: { email: demo.email },
      update: { isActive: true, roleId: driverRoleId, branchId: branch.id, displayName: `${demo.firstName} ${demo.lastName}` },
      create: {
        email: demo.email,
        phone: demo.phone,
        displayName: `${demo.firstName} ${demo.lastName}`,
        passwordHash,
        roleId: driverRoleId,
        branchId: branch.id,
        isActive: true,
      },
    })
    const profile = {
      firstName: demo.firstName,
      lastName: demo.lastName,
      phone: demo.phone,
      status: 'APPROVED' as const,
      branchId: branch.id,
      approvedAt: new Date(),
      ladyDriverEligible: demo.lady,
    }
    const driver = await prisma.driver.upsert({
      where: { userId: user.id },
      update: profile,
      create: { userId: user.id, ...profile },
    })
    const model = models.get(demo.type)!
    const vehicle = await prisma.vehicle.upsert({
      where: { branchId_plateNumber: { branchId: branch.id, plateNumber: demo.plate } },
      update: { active: true, unitNumber: demo.unit, vehicleTypeId: model.vehicleTypeId, modelId: model.id },
      create: {
        branchId: branch.id,
        modelId: model.id,
        vehicleTypeId: model.vehicleTypeId,
        plateNumber: demo.plate,
        unitNumber: demo.unit,
        year: 2022,
        color: 'White',
        seats: demo.type === 'Minivan' ? 7 : 4,
        active: true,
      },
    })
    const open = await prisma.driverVehicleAssignment.findFirst({ where: { driverId: driver.id, endedAt: null } })
    if (!open) {
      await prisma.driverVehicleAssignment.create({ data: { driverId: driver.id, vehicleId: vehicle.id } })
    }
    for (const doc of requiredDocs) {
      const owner = doc.owner === 'DRIVER' ? { driverId: driver.id, vehicleId: null } : { driverId: null, vehicleId: vehicle.id }
      const existing = await prisma.document.findFirst({
        where: { documentTypeId: doc.id, ...owner, status: 'APPROVED' },
      })
      if (existing) continue
      await prisma.document.create({
        data: {
          documentTypeId: doc.id,
          ...owner,
          storageKey: `seed-demo/${driver.id}/${doc.code}`,
          status: 'APPROVED',
          expiresAt: new Date('2030-01-01T00:00:00.000Z'),
          reviewedAt: new Date(),
        },
      })
    }
    byUnit.set(demo.unit, { driverId: driver.id, vehicleId: vehicle.id, name: `${demo.firstName} ${demo.lastName}` })
  }

  const account = await prairieHotel(branch.id, dispatcherId)
  const now = Date.now()
  const bookingByUnit = new Map<string, string>()

  for (const job of JOBS) {
    const vehicleTypeId = types.get(job.type)!
    const rule = fareRules.find((row) => row.vehicleTypeId === vehicleTypeId && row.zone === job.zone)
    if (!rule) throw new Error(`No ${job.zone} fare rule for ${job.type}`)
    const { meters, seconds } = estimateTrip(job.stops)
    const fare = calcFare(rule, meters, seconds, branch.gstRateBps)
    const createdAt = new Date(now - job.minutesAgo * 60_000)
    const unit = job.driverUnit ? byUnit.get(job.driverUnit) : undefined
    const assigned = ASSIGNED_STATUSES.includes(job.status) && unit
    const completed = job.status === 'PAYMENT_PENDING' || job.status === 'CLOSED'
    const paid = job.status === 'CLOSED'
    const commissionCents = completed ? Math.round(fare.subtotalCents * (branch.commissionBps / 10000)) : null

    const data = {
      branchId: branch.id,
      source: 'DISPATCH' as const,
      status: job.status,
      assignMode: job.assignMode ?? ('MANUAL' as const),
      passengerName: job.passengerName,
      passengerPhone: job.passengerPhone,
      createdById: dispatcherId,
      vehicleTypeId,
      vanOnly: job.vanOnly ?? false,
      ladyDriverOnly: job.ladyDriverOnly ?? false,
      zone: job.zone,
      scheduledAt: job.scheduledInHours ? new Date(now + job.scheduledInHours * 3_600_000) : null,
      searchStartedAt: job.searchMinutesAgo ? new Date(now - job.searchMinutesAgo * 60_000) : null,
      distanceMeters: meters,
      durationSeconds: seconds,
      quotedFareCents: fare.subtotalCents,
      quotedTaxCents: fare.taxCents,
      gstRateBps: branch.gstRateBps,
      paymentMethod: job.paymentMethod ?? ('CASH' as const),
      paymentStatus: paid ? ('PAID' as const) : ('UNPAID' as const),
      corporateAccountId: job.account ? account.id : null,
      corporateContactId: job.account ? account.contactId : null,
      notes: job.notes ?? null,
      driverId: assigned ? unit.driverId : null,
      vehicleId: assigned ? unit.vehicleId : null,
      assignedAt: assigned ? new Date(createdAt.getTime() + 60_000) : null,
      arrivedAt: ['DRIVER_ARRIVED', 'TRIP_STARTED', 'PAYMENT_PENDING', 'CLOSED'].includes(job.status)
        ? new Date(createdAt.getTime() + 5 * 60_000)
        : null,
      startedAt: ['TRIP_STARTED', 'PAYMENT_PENDING', 'CLOSED'].includes(job.status)
        ? new Date(createdAt.getTime() + 7 * 60_000)
        : null,
      completedAt: completed ? new Date(createdAt.getTime() + 7 * 60_000 + seconds * 1000) : null,
      closedAt: paid ? new Date(createdAt.getTime() + 8 * 60_000 + seconds * 1000) : null,
      finalSubtotalCents: completed ? fare.subtotalCents : null,
      finalTaxCents: completed ? fare.taxCents : null,
      finalFareCents: completed ? fare.totalCents : null,
      commissionBps: completed ? branch.commissionBps : null,
      commissionCents,
      driverEarningCents: completed && commissionCents != null ? fare.subtotalCents - commissionCents : null,
      cancelledBy: job.cancelReason ? ('STAFF' as const) : null,
      cancelReason: job.cancelReason ?? null,
      cancelledAt: job.cancelReason ? new Date(createdAt.getTime() + 4 * 60_000) : null,
    }

    let existing = await prisma.booking.findUnique({ where: { trackingId: job.trackingId } })
    // A settled demo trip owns payments and ledger rows; keep it under a new id and start fresh.
    if (existing && (await prisma.payment.count({ where: { bookingId: existing.id } })) > 0) {
      await prisma.booking.update({
        where: { id: existing.id },
        data: { trackingId: `${job.trackingId}-${Date.now().toString(36).toUpperCase()}` },
      })
      existing = null
    }
    const booking = existing
      ? await prisma.booking.update({ where: { id: existing.id }, data: { ...data, version: { increment: 1 } } })
      : await prisma.booking.create({ data: { ...data, trackingId: job.trackingId, createdAt } })

    await prisma.bookingStop.deleteMany({ where: { bookingId: booking.id } })
    await prisma.bookingStop.createMany({
      data: job.stops.map((stop, index) => ({
        bookingId: booking.id,
        sequence: index + 1,
        type: index === 0 ? 'PICKUP' : index === job.stops.length - 1 ? 'DROPOFF' : 'STOP',
        ...stop,
      })),
    })

    await prisma.bookingAssignment.updateMany({
      where: { bookingId: booking.id, endedAt: null },
      data: { endedAt: new Date(), endReason: 'REASSIGNED' },
    })
    if (assigned) {
      await prisma.bookingAssignment.create({
        data: {
          bookingId: booking.id,
          driverId: unit.driverId,
          vehicleId: unit.vehicleId,
          method: 'MANUAL',
          assignedById: dispatcherId,
          assignedAt: data.assignedAt ?? createdAt,
          ...(completed ? { endedAt: data.completedAt, endReason: 'COMPLETED' as const } : {}),
        },
      })
      if (!completed && job.driverUnit) bookingByUnit.set(job.driverUnit, booking.id)
    }

    const historyCount = await prisma.bookingStatusHistory.count({ where: { bookingId: booking.id } })
    if (historyCount === 0) {
      await prisma.bookingStatusHistory.createMany({
        data: historyFor(job.status).map((step, index) => ({
          bookingId: booking.id,
          fromStatus: step.from,
          toStatus: step.to,
          actorType: 'STAFF' as const,
          actorUserId: dispatcherId,
          reason: index === 0 ? 'Demo booking' : null,
          createdAt: new Date(createdAt.getTime() + index * 60_000),
        })),
      })
    }
  }

  // Fleet sync only moves presence for drivers with an open shift (the app opens one on "go online").
  const versions = new Map<string, number>()
  for (const demo of DRIVERS) {
    const unit = byUnit.get(demo.unit)
    if (!unit) continue
    const open = await prisma.driverShift.findFirst({ where: { driverId: unit.driverId, endedAt: null } })
    if (!open) {
      await prisma.driverShift.create({
        data: { driverId: unit.driverId, vehicleId: unit.vehicleId, branchId: branch.id },
      })
    }
    const row = await prisma.driver.update({
      where: { id: unit.driverId },
      data: { presenceVersion: { increment: 1 } },
      select: { presenceVersion: true },
    })
    versions.set(unit.driverId, row.presenceVersion)
  }

  const redis = new Redis(redisUrl, { maxRetriesPerRequest: 2 })
  const week = 7 * 24 * 60 * 60
  const pipe = redis.multi()
  for (const demo of DRIVERS) {
    const unit = byUnit.get(demo.unit)
    if (!unit) continue
    const bookingId = bookingByUnit.get(demo.unit)
    pipe.hset(driverKey(unit.driverId), {
      [DRIVER_HASH_FIELDS.status]: demo.status,
      [DRIVER_HASH_FIELDS.version]: String(versions.get(unit.driverId) ?? 1),
      [DRIVER_HASH_FIELDS.lat]: String(demo.lat),
      [DRIVER_HASH_FIELDS.lng]: String(demo.lng),
      [DRIVER_HASH_FIELDS.ts]: String(now),
      [DRIVER_HASH_FIELDS.branchId]: branch.id,
      [DRIVER_HASH_FIELDS.name]: unit.name,
      [DRIVER_HASH_FIELDS.unit]: demo.unit,
      [DRIVER_HASH_FIELDS.vehicleType]: demo.type,
      [DRIVER_HASH_FIELDS.vehicleId]: unit.vehicleId,
      [DRIVER_HASH_FIELDS.ladyDriverEligible]: demo.lady ? '1' : '0',
      [DRIVER_HASH_FIELDS.availableSince]: String(now),
    })
    if (bookingId) pipe.hset(driverKey(unit.driverId), DRIVER_HASH_FIELDS.bookingId, bookingId)
    else pipe.hdel(driverKey(unit.driverId), DRIVER_HASH_FIELDS.bookingId)
    pipe.hdel(driverKey(unit.driverId), DRIVER_HASH_FIELDS.staleSince)
    pipe.sadd(onlineKey(branch.id), unit.driverId)
    pipe.set(presenceKey(unit.driverId), '1', 'EX', week)
    if (demo.status === 'AVAILABLE') {
      pipe.geoadd(geoAvailableKey(branch.id), demo.lng, demo.lat, unit.driverId)
    } else {
      pipe.zrem(geoAvailableKey(branch.id), unit.driverId)
    }
  }
  await pipe.exec()
  await redis.quit()

  console.log(`Demo staff (password ${DEMO_PASSWORD}): ${STAFF.map((row) => row.email).join(', ')}`)
  console.log(`Demo fleet online: units ${DRIVERS.map((row) => row.unit).join(', ')}`)
  console.log(`Demo jobs: ${JOBS.map((row) => row.trackingId).join(', ')}`)
}

async function demoModels(types: Map<string, string>) {
  const wanted = [
    { make: 'Toyota', model: 'Camry', type: 'Sedan', bodyType: 'sedan' },
    { make: 'Toyota', model: 'Sienna', type: 'Minivan', bodyType: 'minivan' },
    { make: 'Lexus', model: 'ES 350', type: 'Luxury', bodyType: 'sedan' },
  ] as const
  const models = new Map<string, { id: string; vehicleTypeId: string }>()
  for (const row of wanted) {
    const vehicleTypeId = types.get(row.type)!
    const make = await prisma.vehicleMake.upsert({
      where: { name: row.make },
      update: {},
      create: { name: row.make },
    })
    const model = await prisma.vehicleModel.upsert({
      where: { makeId_name: { makeId: make.id, name: row.model } },
      update: {},
      create: { makeId: make.id, name: row.model, vehicleTypeId, bodyType: row.bodyType },
    })
    models.set(row.type, { id: model.id, vehicleTypeId: model.vehicleTypeId })
  }
  return models
}

async function prairieHotel(branchId: string, createdById: string) {
  const account =
    (await prisma.corporateAccount.findFirst({ where: { branchId, name: 'Prairie Hotel' } })) ??
    (await prisma.corporateAccount.create({
      data: {
        branchId,
        name: 'Prairie Hotel',
        billingEmail: 'ap@prairiehotel.local',
        billingAddress: '500 Scenic Dr S, Lethbridge, AB',
        billingCycle: 'MONTHLY',
        creditLimitCents: 250_000,
        active: true,
        notes: 'Demo account for dispatch account bookings',
        createdById,
      },
    }))
  if (!account.active || account.creditLimitCents < 250_000) {
    await prisma.corporateAccount.update({
      where: { id: account.id },
      data: { active: true, creditLimitCents: 250_000 },
    })
  }
  const contact =
    (await prisma.corporateAccountContact.findFirst({ where: { accountId: account.id, phone: '+14035550210' } })) ??
    (await prisma.corporateAccountContact.create({
      data: {
        accountId: account.id,
        name: 'Front Desk',
        phone: '+14035550210',
        email: 'frontdesk@prairiehotel.local',
        active: true,
      },
    }))
  return { id: account.id, contactId: contact.id }
}

function historyFor(status: BookingStatus): { from: BookingStatus | null; to: BookingStatus }[] {
  const paths: Partial<Record<BookingStatus, BookingStatus[]>> = {
    SCHEDULED: ['SCHEDULED'],
    SEARCHING_DRIVER: ['CREATED', 'SEARCHING_DRIVER'],
    NO_DRIVER_FOUND: ['CREATED', 'SEARCHING_DRIVER', 'NO_DRIVER_FOUND'],
    DRIVER_ASSIGNED: ['CREATED', 'SEARCHING_DRIVER', 'DRIVER_ASSIGNED'],
    DRIVER_ARRIVED: ['CREATED', 'SEARCHING_DRIVER', 'DRIVER_ASSIGNED', 'DRIVER_ARRIVED'],
    TRIP_STARTED: ['CREATED', 'SEARCHING_DRIVER', 'DRIVER_ASSIGNED', 'DRIVER_ARRIVED', 'TRIP_STARTED'],
    PAYMENT_PENDING: ['CREATED', 'SEARCHING_DRIVER', 'DRIVER_ASSIGNED', 'DRIVER_ARRIVED', 'TRIP_STARTED', 'TRIP_COMPLETED', 'PAYMENT_PENDING'],
    CLOSED: ['CREATED', 'SEARCHING_DRIVER', 'DRIVER_ASSIGNED', 'DRIVER_ARRIVED', 'TRIP_STARTED', 'TRIP_COMPLETED', 'PAYMENT_COMPLETED', 'CLOSED'],
    CANCELLED: ['CREATED', 'SEARCHING_DRIVER', 'CANCELLED'],
  }
  const path = paths[status] ?? [status]
  return path.map((to, index) => ({ from: index === 0 ? null : path[index - 1]!, to }))
}

/** Straight line x1.3 at 40 km/h, the same fallback the API uses without a router. */
function estimateTrip(stops: Place[]) {
  let meters = 0
  for (let index = 1; index < stops.length; index += 1) {
    meters += haversine(stops[index - 1]!, stops[index]!)
  }
  const road = Math.round(meters * 1.3)
  return { meters: road, seconds: Math.round(road / (40_000 / 3600)) }
}

function haversine(from: { lat: number; lng: number }, to: { lat: number; lng: number }) {
  const radius = 6_371_000
  const dLat = ((to.lat - from.lat) * Math.PI) / 180
  const dLng = ((to.lng - from.lng) * Math.PI) / 180
  const chord =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((from.lat * Math.PI) / 180) * Math.cos((to.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2
  return 2 * radius * Math.asin(Math.min(1, Math.sqrt(chord)))
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
