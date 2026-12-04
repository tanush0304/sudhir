import { useCallback, useEffect, useState } from 'react'
import { listRmStock } from '../data/queries/views'
import { lowStockRows, RM_STOCK_CHANGED } from '../modules/stores/rmRules'
import { canSeeReorderAlerts } from '../utils/constants'

export const REORDER_REFRESH_MS = 5 * 60 * 1000

/**
 * Raw materials below their minimum (active only, biggest shortfall first)
 * for the header bell -- admin + stores only; other roles never query.
 * Refreshes on mount (login), every 5 minutes while the tab is visible,
 * whenever `navKey` changes (screen change) and after a GRN / issue is saved
 * (RM_STOCK_CHANGED event). Returns { rows, error, refresh }; rows is null
 * until the first load.
 */
export function useReorderAlerts(role, navKey) {
  const enabled = canSeeReorderAlerts(role)
  const [state, setState] = useState({ rows: null, error: null })

  const refresh = useCallback(async () => {
    if (!enabled) return
    try {
      setState({ rows: lowStockRows(await listRmStock()), error: null })
    } catch {
      setState((s) => ({ rows: s.rows, error: "Couldn't load re-order alerts." }))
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
    window.addEventListener(RM_STOCK_CHANGED, refresh)
    return () => {
      clearInterval(timer)
      window.removeEventListener(RM_STOCK_CHANGED, refresh)
    }
  }, [enabled, refresh])

  return { enabled, rows: state.rows, error: state.error, refresh }
}
