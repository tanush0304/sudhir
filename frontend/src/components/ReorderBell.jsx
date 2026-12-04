import { useEffect, useRef, useState } from 'react'
import { Bell } from 'lucide-react'

const SHOWN = 10
const fmt = (v) => Number(v ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 3 })

/**
 * Header bell: count of active raw materials below their Minimum Stock
 * Quantity; click -> the list (top 10, biggest shortfall first) and a link
 * to the RM Re-order Report. rows = lowStockRows(...) or null while loading.
 */
export default function ReorderBell({ rows, error, onOpenReport }) {
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  const count = rows?.length ?? 0

  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    const onClick = (e) => box.current && !box.current.contains(e.target) && setOpen(false)
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onClick)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onClick)
    }
  }, [open])

  const label = error ? error : count ? `${count} raw material${count === 1 ? '' : 's'} below minimum` : 'No re-order alerts'
  return (
    <div ref={box} className="relative mr-3 sm:mr-5">
      <button
        type="button"
        aria-label={`Re-order alerts: ${label}`}
        aria-expanded={open}
        title={label}
        onClick={() => setOpen((o) => !o)}
        className={`relative rounded-full p-2 hover:bg-slate-100 ${error ? 'text-slate-300' : 'text-slate-600'}`}
      >
        <Bell size={20} />
        {count > 0 && (
          <span data-testid="reorder-count" className="absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full bg-red-600 px-1 text-center text-[11px] font-bold leading-[18px] text-white">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </button>
      {open && (
        <div role="dialog" aria-label="Re-order alerts" className="absolute right-0 z-50 mt-2 w-[22rem] max-w-[90vw] rounded-lg border border-slate-200 bg-white p-3 text-xs shadow-lg">
          <p className="mb-2 font-semibold text-slate-800">Raw materials below minimum</p>
          {error && <p className="mb-2 text-red-700">{error}</p>}
          {count === 0 ? (
            <p className="text-slate-500">{rows === null && !error ? 'Loading...' : 'Nothing below its Minimum Stock Quantity.'}</p>
          ) : (
            <table className="w-full">
              <thead>
                <tr className="text-left text-slate-500"><th className="py-0.5 pr-2">RM</th><th className="py-0.5 pr-2 text-right">Closing</th><th className="py-0.5 pr-2 text-right">Minimum</th><th className="py-0.5 text-right">Shortfall</th></tr>
              </thead>
              <tbody>
                {rows.slice(0, SHOWN).map((r) => (
                  <tr key={r.raw_material_id} className="border-t border-slate-100">
                    <td className="py-1 pr-2"><span className="font-medium">{r.rm_code}</span> <span className="text-slate-500">{r.name}</span></td>
                    <td className="py-1 pr-2 text-right tabular-nums">{fmt(r.balance)}</td>
                    <td className="py-1 pr-2 text-right tabular-nums">{fmt(r.min_stock)}</td>
                    <td className="py-1 text-right font-semibold tabular-nums text-red-700">{fmt(r.shortfall)} {r.uom}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {count > SHOWN && <p className="mt-1 text-slate-500">and {count - SHOWN} more</p>}
          <button type="button" onClick={() => { setOpen(false); onOpenReport() }} className="mt-3 w-full rounded bg-brandblue px-3 py-1.5 font-medium text-white hover:opacity-90">
            Open RM Re-order Report
          </button>
        </div>
      )}
    </div>
  )
}
