import SearchableSelect from '../../components/SearchableSelect'

/** Customer + month filters above the schedule / PO summary lists. */
export default function ScheduleFilters({ filters, onChange, customerOptions }) {
  const set = (key) => (e) => onChange({ ...filters, [key]: e.target.value })
  return (
    <div role="group" aria-label="List filters" className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
      <label className="flex w-60 flex-col gap-0.5">
        <span className="text-slate-600">Customer</span>
        <SearchableSelect aria-label="Filter by customer" options={customerOptions} value={filters.customerId} onChange={set('customerId')} placeholder="All customers" />
      </label>
      <label className="flex flex-col gap-0.5">
        <span className="text-slate-600">Month</span>
        <input type="month" aria-label="Filter by month" className="rounded border border-slate-300 px-2 py-1 text-xs" value={filters.month} onChange={set('month')} />
      </label>
      {(filters.customerId || filters.month) && (
        <button type="button" onClick={() => onChange({ customerId: '', month: '' })} className="rounded border border-slate-300 px-2.5 py-1 text-slate-700 hover:bg-slate-50">
          Clear filters
        </button>
      )}
    </div>
  )
}
