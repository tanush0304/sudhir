import {
  BarChart3,
  Box,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Cog,
  Download,
  Factory,
  FileSpreadsheet,
  Hammer,
  Layers,
  PackageMinus,
  PackagePlus,
  Handshake,
  ListChecks,
  PackageSearch,
  BadgeCheck,
  MessageSquareWarning,
  PackageOpen,
  ShieldCheck,
  Truck,
  Timer,
  Users,
  UsersRound,
} from 'lucide-react'
import { visibleSubItems } from '../utils/constants'
import { moduleTheme, rotatedTheme } from '../theme/moduleTheme'

// Icon per landing tile; labels and descriptions come from NAV_ITEMS.
const TILE_ICONS = {
  masters: { employee: Users, shift: Clock, customer: UsersRound, supplier: PackageOpen, vendor: Handshake, 'job-work': Cog, machine: Factory, 'raw-material': Layers, product: Box, 'cycle-time': Timer },
  'customer-order': { schedule: FileSpreadsheet, 'po-summary': ClipboardList },
  production: { 'production-data-entry': ListChecks, 'manual-operations': Hammer },
  'job-order': { dispatch: Truck, receipt: Download },
  quality: { inspection: ShieldCheck, complaint: MessageSquareWarning },
  stores: { 'rm-receipt': PackagePlus, 'rm-issue': PackageMinus, 'fg-despatch': ClipboardCheck },
  dashboard: { dashboard: BarChart3, 'rm-reorder': PackageSearch, 'approved-parties': BadgeCheck },
}

/** Landing tiles for a module: every sub-screen `role` may open, in menu
 * order, as { key, subKey, label, description, icon, theme }. Masters rotates
 * through the module accents card by card (as in the demo); other modules use
 * their own colour. */
export function landingTiles(moduleKey, role) {
  return visibleSubItems(moduleKey, role).map((s, i) => ({
    ...s,
    subKey: s.key,
    icon: TILE_ICONS[moduleKey]?.[s.key],
    theme: moduleKey === 'masters' ? rotatedTheme(i) : moduleTheme(moduleKey),
  }))
}
