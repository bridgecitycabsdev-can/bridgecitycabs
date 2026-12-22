import { Menu } from 'lucide-react'
import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { create } from 'zustand'
import { AdminSidebar } from '@/components/AdminSidebar'

const SECTIONS = [
  'dispatch',
  'dashboard',
  'drivers',
  'passengers',
  'vehicles',
  'support',
  'corporate',
  'fare-rules',
  'promo-codes',
  'invoices',
  'payouts',
  'weekly-closing',
  'ledger',
  'leases',
  'branches',
  'reports',
  'audit',
  'users',
] as const

type Section = (typeof SECTIONS)[number]

const useScreenMenu = create<{ open: boolean; setOpen: (open: boolean) => void }>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}))

export function openScreenMenu() {
  useScreenMenu.getState().setOpen(true)
}

function sectionFromPath(pathname: string): Section {
  const match = SECTIONS.find((section) => pathname === `/${section}` || pathname.startsWith(`/${section}/`))
  return match ?? 'dispatch'
}

/** Always-available list of staff screens. The dispatch board does not show the sidebar on its own. */
export function ScreenLauncher() {
  const open = useScreenMenu((state) => state.open)
  const setOpen = useScreenMenu((state) => state.setOpen)
  const { pathname } = useLocation()

  useEffect(() => {
    setOpen(false)
  }, [pathname, setOpen])

  return (
    <>
      {pathname === '/dispatch' ? null : (
        <button
          type="button"
          aria-label="Open menu"
          onClick={() => setOpen(true)}
          className="fixed top-3 left-3 z-[70] inline-flex size-9 items-center justify-center rounded-lg bg-[#C4161C] text-white shadow-lg"
        >
          <Menu className="size-4" />
        </button>
      )}
      {open ? (
        <div className="fixed inset-0 z-[80] flex">
          <div
            onClick={(event) => {
              if ((event.target as HTMLElement).closest('a')) setOpen(false)
            }}
          >
            <AdminSidebar
              activeSection={sectionFromPath(pathname)}
              className="flex h-full w-72 max-w-[85vw] shadow-2xl"
            />
          </div>
          <button
            type="button"
            aria-label="Close screens"
            className="min-w-0 flex-1 bg-black/40"
            onClick={() => setOpen(false)}
          />
        </div>
      ) : null}
    </>
  )
}
