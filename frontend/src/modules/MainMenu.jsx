import { BarChart3, ClipboardList, Database, Factory, House, ShieldCheck, Truck, Warehouse } from 'lucide-react'
import { AppBar } from '../components/PageHeader'
import ModuleCard from '../components/ModuleCard'
import { moduleTheme } from '../theme/moduleTheme'
import { NAV_ITEMS } from '../utils/constants'

const ICONS = {
  masters: Database,
  'customer-order': ClipboardList,
  production: Factory,
  'job-order': Truck,
  quality: ShieldCheck,
  stores: Warehouse,
  dashboard: BarChart3,
}

const DESCRIPTIONS = {
  masters: 'Manage master data for your business.',
  'customer-order': 'Customer POs, monthly schedules and PO summary.',
  production: 'Record daily production, rejections and downtime.',
  'job-order': 'Manage jobwork despatch and receipts.',
  quality: 'Final inspection and customer complaints.',
  stores: 'Raw material receipt and issue, finished goods despatch.',
  dashboard: 'Dashboard and the RM re-order report.',
}

export default function MainMenu({ onNavigate, onSignOut, headerRight }) {
  return (
    <main className="bg-page flex min-h-screen flex-col text-[#1D2B3B]">
      <AppBar compactLogo>
        <div className="flex shrink-0 items-center gap-3 pr-4 sm:gap-5 sm:pr-6">
          {headerRight}
          <nav aria-label="Main navigation" className="hidden sm:block">
            <button type="button" aria-current="page" className="inline-flex items-center gap-2 rounded-md border-b-2 border-[#1E4C8A] px-2 py-2 text-sm font-semibold text-[#1E4C8A]">
              <House size={17} aria-hidden="true" /> Home
            </button>
          </nav>
          <button onClick={onSignOut} className="rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-medium text-[#465D73] transition hover:border-[#176FA8] hover:text-[#176FA8] focus:outline-none focus:ring-2 focus:ring-[#176FA8]/25 sm:text-sm">
            Sign out
          </button>
        </div>
      </AppBar>

      <section aria-labelledby="main-menu-title" className="mx-auto w-full max-w-[1400px] px-5 pb-2 pt-8 sm:px-8 lg:pt-10">
        <h1 id="main-menu-title" className="text-[34px] font-extrabold leading-tight tracking-tight text-[#4C1D95] sm:text-[48px] sm:leading-[1.1]">
          Your operations, connected.
        </h1>
        <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-gray-600 sm:text-[17px]">
          Production, job work, inspection and dispatch in one place.
        </p>
      </section>

      <section aria-label="System modules" className="mx-auto grid w-full max-w-[1400px] auto-rows-[minmax(150px,auto)] grid-cols-1 gap-4 px-5 py-6 sm:grid-cols-2 sm:px-8 lg:grid-cols-4">
        {NAV_ITEMS.map((module) => (
          <ModuleCard
            key={module.key}
            title={module.label}
            description={DESCRIPTIONS[module.key]}
            icon={ICONS[module.key]}
            theme={moduleTheme(module.key)}
            onClick={() => onNavigate(module.key)}
            ariaLabel={`Open ${module.label}`}
          />
        ))}
      </section>
    </main>
  )
}
