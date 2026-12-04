import { useEffect, useMemo, useState } from 'react'
import PageHeader from '../../components/PageHeader'
import ActionToolbar from '../../components/ActionToolbar'
import RecordsList from '../../components/RecordsList'
import Banner from '../../components/Banner'
import { listRmStock } from '../../data/queries/views'
import { dbErrorMessage } from '../../utils/dbErrors'
import { exportToCsv, exportToPdf } from '../../utils/exportUtils'
import { reorderRows } from '../stores/rmRules'

// Reports & Dashboard → RM Re-order Report (read-only for every role).
// From v_rm_stock (sql/015): closing = opening + received − issued; below
// minimum = closing < Minimum Stock Quantity (strictly less).

const fmt = (v) => (v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString('en-IN', { maximumFractionDigits: 3 }))

export const REORDER_COLUMNS = [
  { key: 'rm_code', label: 'RM Code' },
  { key: 'name', label: 'Name' },
  { key: 'uom', label: 'UoM' },
  { key: 'opening_text', label: 'Opening' },
  { key: 'received_text', label: 'Received' },
  { key: 'issued_text', label: 'Issued' },
  { key: 'closing_text', label: 'Closing Stock' },
  { key: 'min_text', label: 'Minimum Stock Quantity' },
  { key: 'shortfall_text', label: 'Shortfall' },
  { key: 'status', label: 'Status', type: 'status' },
]

export default function RmReorderReport() {
  const [stock, setStock] = useState(null)
  const [error, setError] = useState(null)
  const [belowOnly, setBelowOnly] = useState(true)
  const [includeInactive, setIncludeInactive] = useState(false)
  const [search, setSearch] = useState('')

  useEffect(() => {
    let live = true
    listRmStock()
      .then((rows) => live && setStock(rows))
      .catch((e) => live && setError(dbErrorMessage(e, 'Could not load raw material stock.')))
    return () => {
      live = false
    }
  }, [])

  const rows = useMemo(
    () =>
      reorderRows(stock ?? [], { belowOnly, includeInactive, search }).map((r) => ({
        ...r,
        opening_text: fmt(r.opening),
        received_text: fmt(r.received),
        issued_text: fmt(r.issued),
        closing_text: fmt(r.balance),
        min_text: fmt(r.min_stock),
        shortfall_text: fmt(r.shortfall),
      })),
    [stock, belowOnly, includeInactive, search]
  )

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PageHeader title="RM Re-order Report" subtitle="Raw materials below their Minimum Stock Quantity  |  Closing = opening + received − issued" />
      <ActionToolbar
        showCrudButtons={false}
        onExportExcel={() => exportToCsv(REORDER_COLUMNS, rows, 'rm_reorder_report.csv')}
        onExportPdf={() => exportToPdf(REORDER_COLUMNS, rows, 'RM Re-order Report', 'rm_reorder_report')}
      />
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-page p-2">
        <Banner tone="error" message={error} />
        <div role="group" aria-label="Report filters" className="flex flex-wrap items-center gap-4 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={belowOnly} onChange={(e) => setBelowOnly(e.target.checked)} /> Below minimum only
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={includeInactive} onChange={(e) => setIncludeInactive(e.target.checked)} /> Include inactive
          </label>
          <span className="text-slate-500">Shortfall = Minimum Stock Quantity − Closing Stock. Below minimum means strictly less than the minimum.</span>
        </div>
        <RecordsList
          title="RM Re-order Report"
          columns={REORDER_COLUMNS}
          rows={rows}
          loading={!stock && !error}
          rowKey="raw_material_id"
          defaultExpanded
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search RM code or name..."
        />
      </div>
    </div>
  )
}
