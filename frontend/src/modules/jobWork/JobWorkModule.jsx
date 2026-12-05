import { useCallback, useEffect, useMemo, useState } from 'react'
import PageHeader from '../../components/PageHeader'
import Banner from '../../components/Banner'
import { productsApi } from '../../data/queries/products'
import { vendorsApi } from '../../data/queries/vendors'
import { listDispatches, listReceipts, listAllRouteSteps } from '../../data/queries/jobWork'
import { listStageStock, listDcPending, listLotAlerts, listFirstProduction } from '../../data/queries/views'
import { routesByProduct, stepsOfType } from '../route/stageStock'
import { stageStockMap, dcTotalsFromView, lotAlertsFromView, firstProductionMap } from '../../utils/stockFromViews'
import { dbErrorMessage } from '../../utils/dbErrors'
import { canWrite as canWriteModule } from '../../utils/constants'
import { toOptions } from '../../utils/masterOptions'
import { pendingQty } from './jobWorkRules'
import { isJobWorkVendor } from '../masters/approvalRules'
import OutwardDcTab from './OutwardDcTab'
import InwardDcTab from './InwardDcTab'


/** DC status from what has come back: Sent -> Partially Received -> Received. */
export function dcStatus(dispatch, totals) {
  const t = totals.get(dispatch.id)
  if (!t || t.received + t.rejected === 0) return 'Sent'
  return pendingQty(dispatch, totals) > 0 ? 'Partially Received' : 'Received'
}

const TITLES = { dispatch: 'Despatch', receipt: 'Receipt' }

/** Jobwork > Despatch (outward DCs) or Receipt (inward DCs), by `screen`. */
export default function JobWorkModule({ role, screen = 'dispatch' }) {
  const canWrite = canWriteModule('job-order', role)
  const [raw, setRaw] = useState(null)
  const [loadError, setLoadError] = useState(null)

  const reload = useCallback(async () => {
    setLoadError(null)
    try {
      // Stock comes from the sql/013 views (all rows, paged); DCs + receipts
      // are still listed for the lists and pickers.
      const [products, vendors, routeSteps, dispatches, receipts, stageStock, dcPending, lotAlertRows, firstProduction] = await Promise.all([
        productsApi.list(),
        vendorsApi.list(),
        listAllRouteSteps(),
        listDispatches(),
        listReceipts(),
        listStageStock(),
        listDcPending(),
        listLotAlerts(),
        listFirstProduction(),
      ])
      setRaw({ products, vendors, routeSteps, dispatches, receipts, stageStock, dcPending, lotAlertRows, firstProduction })
    } catch (e) {
      setLoadError(dbErrorMessage(e, 'Could not load job work data.'))
    }
  }, [])

  useEffect(() => {
    reload()
  }, [reload])

  // Everything both tabs derive from the raw rows, computed once per load.
  const data = useMemo(() => {
    if (!raw) return null
    const productsById = new Map(raw.products.map((p) => [p.id, p]))
    const vendorsById = new Map(raw.vendors.map((v) => [v.id, v]))
    // Route (sql/009); DC step dropdowns list the JOBWORK steps only.
    const routes = routesByProduct(raw.routeSteps)
    const stepsByProduct = new Map()
    for (const [productId, route] of routes) {
      const jw = stepsOfType(route, 'JOBWORK')
      if (jw.length) stepsByProduct.set(productId, jw)
    }
    const allSteps = new Map(raw.routeSteps.map((s) => [`${s.product_id}|${s.step_no}`, s]))
    const totals = dcTotalsFromView(raw.dcPending)
    const leadByDc = new Map(raw.dcPending.map((r) => [r.dispatch_id, r.lead_time_days ?? null]))
    const productLabel = (id) => {
      const p = productsById.get(id)
      return p ? `${p.part_no} – ${p.name}` : ''
    }
    const vendorLabel = (id) => vendorsById.get(id)?.name ?? ''
    const stepLabel = (productId, stepNo) => {
      const s = allSteps.get(`${productId}|${stepNo}`)
      return s ? `${s.step_no} – ${s.operation}` : String(stepNo ?? '')
    }
    // Outward DC rows with their running totals, for lists / pickers / export.
    const dispatchRows = raw.dispatches.map((d) => {
      const t = totals.get(d.id) ?? { received: 0, rejected: 0 }
      return {
        ...d,
        product_label: productLabel(d.product_id),
        vendor_label: vendorLabel(d.vendor_id),
        step_label: stepLabel(d.product_id, d.step_no),
        received: t.received,
        rejected: t.rejected,
        pending: pendingQty(d, totals),
        status: dcStatus(d, totals),
        lead_time_days: leadByDc.get(d.id) ?? null,
      }
    })
    const dispatchById = new Map(dispatchRows.map((d) => [d.id, d]))
    const receiptRows = raw.receipts.map((r) => {
      const d = dispatchById.get(r.dispatch_id)
      return {
        ...r,
        dc_no: d?.dc_no ?? '',
        dc_date: d?.dc_date ?? '',
        product_id: d?.product_id ?? '',
        vendor_id: d?.vendor_id ?? '',
        product_label: d?.product_label ?? '',
        vendor_label: d?.vendor_label ?? '',
        step_label: d?.step_label ?? '',
      }
    })
    return {
      ...raw,
      productsById,
      vendorsById,
      stepsByProduct,
      routes,
      stock: stageStockMap(raw.stageStock),
      lotAlerts: lotAlertsFromView(raw.lotAlertRows, productsById),
      totals,
      firstProdDates: firstProductionMap(raw.firstProduction),
      dispatchRows,
      dispatchById,
      receiptRows,
      productOptions: toOptions(raw.products, 'part_no'),
      jobWorkProductOptions: toOptions(raw.products.filter((p) => stepsByProduct.has(p.id)), 'part_no'),
      // Filters: job-work vendors + any vendor already on a DC. DC picker
      // (dcVendorOptions): job-work vendors only (sql/018), plus the DC's own.
      vendorOptions: toOptions(raw.vendors.filter((v) => isJobWorkVendor(v) || raw.dispatches.some((d) => d.vendor_id === v.id)), null),
      dcVendorOptions: (currentId) => toOptions(raw.vendors.filter((v) => isJobWorkVendor(v) || v.id === currentId), null),
      productLabel,
      vendorLabel,
    }
  }, [raw])

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PageHeader title={TITLES[screen] ?? 'Jobwork'} subtitle={canWrite ? (screen === 'receipt' ? 'Inward DCs from job-work vendors' : 'Outward DCs to job-work vendors') : 'Read-only access'} />
      {loadError && (
        <div className="p-3">
          <Banner tone="error" message={loadError} />
        </div>
      )}
      {!data ? (
        !loadError && <p className="p-4 text-sm text-slate-500">Loading...</p>
      ) : screen === 'dispatch' ? (
        <OutwardDcTab data={data} canWrite={canWrite} onSaved={reload} />
      ) : (
        <InwardDcTab data={data} canWrite={canWrite} onSaved={reload} />
      )}
    </div>
  )
}
