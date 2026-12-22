import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it } from 'vitest'
import { useSession, type Profile } from '@/app/session'
import { LiveFareRulesPage } from '@/features/fares/live-fare-rules-page'
import { server } from '@/test/server'

const SEDAN = '77777777-7777-4777-8777-777777777777'

function profile(role: string): Profile {
  return {
    id: '33333333-3333-4333-8333-333333333333',
    email: 'admin@bridgecabs.test',
    role: { id: '44444444-4444-4444-8444-444444444444', name: role },
    branch: { id: '55555555-5555-4555-8555-555555555555', name: 'Lethbridge', city: 'Lethbridge' },
  }
}

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <LiveFareRulesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('live fare rules page', () => {
  let patched: unknown = null

  beforeEach(() => {
    patched = null
    useSession.getState().clear()
    useSession.getState().setProfile(profile('branch_admin'))
    server.use(
      http.get('http://localhost:3000/api/v1/vehicle-types', () => HttpResponse.json([{ id: SEDAN, name: 'Sedan' }])),
      http.get('http://localhost:3000/api/v1/fare-rules', () =>
        HttpResponse.json({
          data: [
            {
              id: '88888888-8888-4888-8888-888888888888',
              vehicleTypeId: SEDAN,
              zone: 'INSIDE_TOWN',
              title: 'Sedan in town',
              baseFareCents: 380,
              perKmCents: 175,
              perMinuteCents: 0,
              minFareCents: 800,
              active: true,
            },
          ],
          meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
        }),
      ),
      http.patch('http://localhost:3000/api/v1/fare-rules/:id', async ({ request }) => {
        patched = await request.json()
        return HttpResponse.json({})
      }),
    )
  })

  it('shows the saved rule and flags a zone with no rule', async () => {
    renderPage()
    expect(await screen.findByText('$3.80')).toBeTruthy()
    expect(screen.getByText('$8.00')).toBeTruthy()
    expect(screen.getByText(/trips in this zone can't be priced for Sedan/)).toBeTruthy()
  })

  it('saves edited amounts as integer cents', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    fireEvent.change(screen.getByLabelText('Per km ($)'), { target: { value: '1.9' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patched).toMatchObject({ baseFareCents: 380, perKmCents: 190, minFareCents: 800 }))
  })

  it('rejects an amount that is not dollars', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    fireEvent.change(screen.getByLabelText('Base fare ($)'), { target: { value: '3.805' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(/Base fare must be a dollar amount/)).toBeTruthy()
    expect(patched).toBeNull()
  })

  it('is read-only for roles that cannot change prices', async () => {
    useSession.getState().setProfile(profile('accounts_admin'))
    renderPage()
    await screen.findByText('$3.80')
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
  })
})
