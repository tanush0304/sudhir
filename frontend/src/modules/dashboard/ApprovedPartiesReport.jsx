import { useEffect, useMemo, useState } from 'react'
import PageHeader from '../../components/PageHeader'
import ActionToolbar from '../../components/ActionToolbar'
import RecordsList from '../../components/RecordsList'
import Banner from '../../components/Banner'
import { suppliersApi } from '../../data/queries/suppliers'
import { vendorsApi } from '../../data/queries/vendors'
import { listAllVendorJobWorkNames } from '../../data/queries/masterLinks'
import { dbErrorMessage } from '../../utils/dbErrors'
import { exportToCsv } from '../../utils/exportUtils'
import { todayISO } from '../../utils/dates'
import { DOC_NUMBERS } from '../../utils/constants'
import { APPROVED_LIST_COLUMNS, approvedListRows, approvedListHtml } from '../masters/approvalRules'

// Reports & Dashboard → Approved Supplier & Vendor List (read-only, every
// role). Client's layout SE/L/PUR/01 (doc no / rev / date in DOC_NUMBERS).

const SELECT = 'rounded border px-2 py-1 text-xs'
const FLAG_CLASS = { Expired: 'rounded-full bg-red-100 px-2 py-0.5 font-semibold text-red-700', Expiring: 'rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-700' }

const SCREEN_COLUMNS = APPROVED_LIST_COLUMNS.map((c) =>
  c.key === 'cert_flag' ? { ...c, render: (r) => (r.cert_flag ? <span className={FLAG_CLASS[r.cert_flag]}>{r.cert_flag}</span> : '') } : c,
)

export default function ApprovedPartiesReport() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [filters, setFilters] = useState({ party: '', vendorType: '', alertOnly: false, includeInactive: false })
  const [search, setSearch] = useState('')
  const today = todayISO()

  useEffect(() => {
    let live = true
    Promise.all([suppliersApi.list(), vendorsApi.list(), listAllVendorJobWorkNames()])
      .then(([suppliers, vendors, jobWorkTypes]) => live && setData({ suppliers, vendors, jobWorkTypes }))
      .catch((e) => live && setError(dbErrorMessage(e, 'Could not load suppliers and vendors.')))
    return () => {
      live = false
    }
  }, [])

  const rows = useMemo(
    () => (data ? approvedListRows(data.suppliers, data.vendors, { ...filters, search }, today, data.jobWorkTypes) : []),
    [data, filters, search, today],
  )
  const set = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))

  function printList() {
    const win = window.open('', '_blank')
    if (!win) {
      setError('The print window was blocked. Allow pop-ups for this site.')
      return
    }
    const doc = DOC_NUMBERS.approvedParties
    win.document.write(approvedListHtml(rows, { ...doc, date: doc.date || today }))
    win.document.close()
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PageHeader title="Approved Supplier & Vendor List" subtitle={`${DOC_NUMBERS.approvedParties.docNo}  |  Scope, basis of approval, certification and expiry`} />
      <ActionToolbar showCrudButtons={false} onExportExcel={() => exportToCsv(APPROVED_LIST_COLUMNS, rows, 'approved_supplier_vendor_list.csv')} onExportPdf={printList} />
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-page p-2">
        <Banner tone="error" message={error} onClose={() => setError(null)} />
        <div role="group" aria-label="Report filters" className="flex flex-wrap items-center gap-4 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">
          <select aria-label="Supplier or vendor" className={SELECT} value={filters.party} onChange={set('party')}>
            <option value="">Suppliers and vendors</option>
            <option value="Supplier">Suppliers only</option>
            <option value="Vendor">Vendors only</option>
          </select>
          <select aria-label="Vendor type" className={SELECT} value={filters.vendorType} onChange={set('vendorType')}>
            <option value="">Any vendor type</option>
            <option value="JOBWORK">Job work vendors</option>
            <option value="SERVICE">Service vendors</option>
          </select>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={filters.alertOnly} onChange={set('alertOnly')} /> Expired / expiring (30 days) only
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={filters.includeInactive} onChange={set('includeInactive')} /> Include inactive
          </label>
        </div>
        <RecordsList
          title="Approved Supplier & Vendor List"
          columns={SCREEN_COLUMNS}
          rows={rows}
          loading={!data && !error}
          rowKey="key"
          defaultExpanded
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search name, code, scope, certification..."
        />
      </div>
    </div>
  )
}
