import { lazy } from 'react'
import ModuleLanding from '../components/ModuleLanding'
import PlaceholderPage from '../components/PlaceholderPage'
import ComingSoon from '../components/ComingSoon'
import { NAV_ITEMS, canSeeSubItem, canWrite } from '../utils/constants'
import { landingTiles } from './moduleLandings'

// Lazy: each module loads on first open (Masters / lists pull in the export libraries).
const MastersModule = lazy(() => import('./masters/MastersModule'))
const ProductionLogScreen = lazy(() => import('./productionLog/ProductionLogScreen'))
const ManualOperationsScreen = lazy(() => import('./manualOperations/ManualOperationsScreen'))
const JobWorkModule = lazy(() => import('./jobWork/JobWorkModule'))
const CustomerScheduleScreen = lazy(() => import('./customerOrders/CustomerScheduleScreen'))
const FinalInspectionScreen = lazy(() => import('./quality/FinalInspectionScreen'))
const CustomerComplaintScreen = lazy(() => import('./quality/CustomerComplaintScreen'))
const PoSummaryScreen = lazy(() => import('./customerOrders/PoSummaryScreen'))
const DashboardScreen = lazy(() => import('./dashboard/DashboardScreen'))
const RmReorderReport = lazy(() => import('./dashboard/RmReorderReport'))
const ApprovedPartiesReport = lazy(() => import('./dashboard/ApprovedPartiesReport'))
const FgDespatchScreen = lazy(() => import('./stores/FgDespatchScreen'))
const RmMovementScreen = lazy(() => import('./stores/RmMovementScreen'))

/** module key -> sub key -> ({ role }) => screen. Sub-screens not listed here are placeholders. */
export const SCREENS = {
  masters: Object.fromEntries(
    ['employee', 'shift', 'customer', 'supplier', 'vendor', 'job-work', 'machine', 'raw-material', 'product', 'cycle-time'].map((k) => [k, ({ role }) => <MastersModule activeTab={k} role={role} />])
  ),
  'customer-order': {
    schedule: ({ role }) => <CustomerScheduleScreen role={role} />,
    'po-summary': () => <PoSummaryScreen />,
  },
  production: {
    'production-data-entry': ({ role }) => <ProductionLogScreen role={role} />,
    'manual-operations': ({ role }) => <ManualOperationsScreen role={role} />,
  },
  quality: {
    inspection: ({ role }) => <FinalInspectionScreen role={role} />,
    complaint: ({ role }) => <CustomerComplaintScreen role={role} />,
  },
  stores: {
    'rm-receipt': ({ role }) => <RmMovementScreen kind="receipt" role={role} />,
    'rm-issue': ({ role }) => <RmMovementScreen kind="issue" role={role} />,
    'fg-despatch': ({ role }) => <FgDespatchScreen role={role} />,
  },
  dashboard: {
    dashboard: () => <DashboardScreen />,
    'rm-reorder': () => <RmReorderReport />,
    'approved-parties': () => <ApprovedPartiesReport />,
  },
  'job-order': {
    dispatch: ({ role }) => <JobWorkModule role={role} screen="dispatch" />,
    receipt: ({ role }) => <JobWorkModule role={role} screen="receipt" />,
  },
}

/**
 * What the content area shows: the module's landing tiles when no sub-screen
 * is picked, else that screen (or a title-only placeholder until it's built).
 */
export default function ModuleScreen({ moduleKey, subKey, role, onSelectSub }) {
  const module = NAV_ITEMS.find((n) => n.key === moduleKey)
  if (!module) return <ComingSoon title={moduleKey} />
  if (!subKey) {
    return <ModuleLanding title={module.label} tiles={landingTiles(moduleKey, role)} onSelect={(tile) => onSelectSub(moduleKey, tile.subKey)} />
  }
  const sub = module.subItems?.find((s) => s.key === subKey)
  if (!sub || !canSeeSubItem(sub, role)) return <ComingSoon title={module.label} subtitle="You do not have access to this screen." />
  const Screen = SCREENS[moduleKey]?.[subKey]
  return Screen ? <Screen role={role} /> : <PlaceholderPage title={sub.label} readOnly={!canWrite(moduleKey, role, subKey)} />
}
