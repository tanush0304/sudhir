import SearchableSelect from '../../components/SearchableSelect'

export const EMPTY_FILTERS = { search: '', productId: '', vendorId: '', from: '', to: '' }

const INPUT = 'rounded border border-slate-300 px-2 py-1 text-xs'

/** Product / vendor / date-range filters above a DC list (search lives in the list itself). */
export default function ListFilters({ filters, onChange, productOptions, vendorOptions, dateLabel = 'Date' }) {
  const set = (key) => (e) => onChange({ ...filters, [key]: e.target.value })
  const active = filters.productId || filters.vendorId || filters.from || filters.to
  return (
    <div role="group" aria-label="List filters" className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
      <label className="flex w-56 flex-col gap-0.5">
        <span className="text-slate-600">Product</span>
        <SearchableSelect aria-label="Filter by product" options={productOptions} value={filters.productId} onChange={set('productId')} placeholder="All products" />
      </label>
      <label className="flex w-48 flex-col gap-0.5">
        <span className="text-slate-600">Vendor</span>
        <SearchableSelect aria-label="Filter by vendor" options={vendorOptions} value={filters.vendorId} onChange={set('vendorId')} placeholder="All vendors" />
      </label>
      <label className="flex flex-col gap-0.5">
        <span className="text-slate-600">{dateLabel} from</span>
        <input type="date" aria-label={`${dateLabel} from`} className={INPUT} value={filters.from} onChange={set('from')} />
      </label>
      <label className="flex flex-col gap-0.5">
        <span className="text-slate-600">{dateLabel} to</span>
        <input type="date" aria-label={`${dateLabel} to`} className={INPUT} value={filters.to} onChange={set('to')} />
      </label>
      {active && (
        <button type="button" onClick={() => onChange({ ...EMPTY_FILTERS, search: filters.search })} className="rounded border border-slate-300 px-2.5 py-1 text-slate-700 hover:bg-slate-50">
          Clear filters
        </button>
      )}
    </div>
  )
}
