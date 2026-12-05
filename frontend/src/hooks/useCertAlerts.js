import { useCallback, useEffect, useState } from 'react'
import { suppliersApi } from '../data/queries/suppliers'
import { vendorsApi } from '../data/queries/vendors'
import { certAlertRows } from '../modules/masters/approvalRules'
import { canSeeCertAlerts } from '../utils/constants'
import { todayISO } from '../utils/dates'
import { REORDER_REFRESH_MS } from './useReorderAlerts'

/** Fired after a supplier / vendor is saved, so the bell refreshes at once. */
export const CERT_CHANGED = 'party-cert-changed'

/**
 * Suppliers / vendors (active) whose certificate is expired or expires within
 * 30 days, for the header bell -- admin + stores + quality; other roles never
 * query. Same refresh as the re-order alerts (mount, every 5 minutes while
 * visible, every screen change) plus CERT_CHANGED. { enabled, rows, error }.
 */
export function useCertAlerts(role, navKey) {
  const enabled = canSeeCertAlerts(role)
  const [state, setState] = useState({ rows: null, error: null })

  const refresh = useCallback(async () => {
    if (!enabled) return
    try {
      const [suppliers, vendors] = await Promise.all([suppliersApi.list(), vendorsApi.list()])
      setState({ rows: certAlertRows(suppliers, vendors, todayISO()), error: null })
    } catch {
      setState((s) => ({ rows: s.rows, error: "Couldn't load certificate alerts." }))
    }
  }, [enabled])

  useEffect(() => {
    refresh()
  }, [refresh, navKey])

  useEffect(() => {
    if (!enabled) return undefined
    const tick = () => {
      if (document.visibilityState !== 'hidden') refresh()
    }
    const timer = setInterval(tick, REORDER_REFRESH_MS)
    window.addEventListener(CERT_CHANGED, refresh)
    return () => {
      clearInterval(timer)
      window.removeEventListener(CERT_CHANGED, refresh)
    }
  }, [enabled, refresh])

  return { enabled, rows: state.rows, error: state.error }
}
