import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import { DRIVER_HASH_FIELDS, driverKey, presenceKey } from '../src/redis/redis.keys.js'

/**
 * Stands in for the driver app on demo units (seeded by `pnpm seed:demo`):
 * refreshes each demo driver's location timestamp so dispatch can assign them.
 * Matching rejects locations older than DRIVER_LOCATION_MAX_AGE_SECONDS (30 by default).
 * Run with: pnpm demo:drivers   (Ctrl+C to stop)
 */

const INTERVAL_MS = 10_000

const prisma = new PrismaClient()

async function main() {
  const redisUrl = process.env.REDIS_URL
  if (!redisUrl) throw new Error('REDIS_URL is not set')
  const drivers = await prisma.driver.findMany({
    where: { user: { email: { startsWith: 'demo.unit' } } },
    select: { id: true, firstName: true },
  })
  await prisma.$disconnect()
  if (drivers.length === 0) throw new Error('No demo drivers found. Run `pnpm seed:demo` first.')

  const redis = new Redis(redisUrl, { maxRetriesPerRequest: 2 })
  const beat = async () => {
    const pipe = redis.multi()
    for (const driver of drivers) {
      pipe.hset(driverKey(driver.id), DRIVER_HASH_FIELDS.ts, String(Date.now()))
      pipe.hdel(driverKey(driver.id), DRIVER_HASH_FIELDS.staleSince)
      pipe.expire(presenceKey(driver.id), 7 * 24 * 60 * 60)
    }
    await pipe.exec()
  }

  await beat()
  console.log(`Keeping ${drivers.length} demo drivers online. Press Ctrl+C to stop.`)
  const timer = setInterval(() => void beat().catch((error) => console.error(error)), INTERVAL_MS)
  process.on('SIGINT', () => {
    clearInterval(timer)
    void redis.quit().then(() => process.exit(0))
  })
}

main().catch(async (error) => {
  console.error(error)
  await prisma.$disconnect()
  process.exit(1)
})
