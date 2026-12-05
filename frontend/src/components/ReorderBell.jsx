import { useEffect, useRef, useState } from 'react'
import { Bell } from 'lucide-react'

const SHOWN = 10
const fmt = (v) => Number(v ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 3 })

/**
 * Header bell with up to two sections:
 *  - RM below minimum (admin + stores; rmEnabled): rows = lowStockRows(...)
 *    or null while loading; top 10, link to the RM Re-order Report.
 *  - Certificates expired / expiring in 30 days (admin + stores + quality;
 *    cert = { rows, error } or null when the role can't see them; sql/018):
 *    expired first, link to the Approved Supplier & Vendor List.
 * Badge = both counts together. Each section shows its own load error.
 */
export default function ReorderBell({ rows, error, onOpenReport, rmEnabled = true, cert = null, onOpenCertReport }) {
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  const rmCount = rmEnabled ? (rows?.length ?? 0) : 0
  const certCount = cert?.rows?.length ?? 0
  const count = rmCount + certCount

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

  const rmLabel = rmEnabled ? (error ? error : rmCount ? `${rmCount} raw material${rmCount === 1 ? '' : 's'} below minimum` : 'No re-order alerts') : ''
  const certLabel = cert ? (cert.error ? cert.error : certCount ? `${certCount} certificate${certCount === 1 ? '' : 's'} expired or expiring` : 'No certificate alerts') : ''
  const label = [rmLabel, certLabel].filter(Boolean).join('; ')
  const allFailed = (!rmEnabled || error) && (!cert || cert.error)
  return (
    <div ref={box} className="relative mr-3 sm:mr-5">
      <button
        type="button"
        aria-label={`Re-order alerts: ${label}`}
        aria-expanded={open}
        title={label}
        onClick={() => setOpen((o) => !o)}
        className={`relative rounded-full p-2 hover:bg-slate-100 ${allFailed ? 'text-slate-300' : 'text-slate-600'}`}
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
          {rmEnabled && (
          <section aria-label="Raw materials below minimum">
          <p className="mb-2 font-semibold text-slate-800">Raw materials below minimum</p>
          {error && <p className="mb-2 text-red-700">{error}</p>}
          {rmCount === 0 ? (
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
          {rmCount > SHOWN && <p className="mt-1 text-slate-500">and {rmCount - SHOWN} more</p>}
          <button type="button" onClick={() => { setOpen(false); onOpenReport() }} className="mt-3 w-full rounded bg-brandblue px-3 py-1.5 font-medium text-white hover:opacity-90">
            Open RM Re-order Report
          </button>
          </section>
          )}
          {cert && (
            <section aria-label="Certificates expired or expiring" className={rmEnabled ? 'mt-3 border-t border-slate-200 pt-3' : ''}>
              <p className="mb-2 font-semibold text-slate-800">Certificates expired / expiring (30 days)</p>
              {cert.error && <p className="mb-2 text-red-700">{cert.error}</p>}
              {certCount === 0 ? (
                <p className="text-slate-500">{cert.rows === null && !cert.error ? 'Loading...' : 'No certificate expired or expiring.'}</p>
              ) : (
                <table className="w-full">
                  <thead>
                    <tr className="text-left text-slate-500"><th className="py-0.5 pr-2">Supplier / Vendor</th><th className="py-0.5 pr-2">Certification</th><th className="py-0.5 text-right">Expiry</th></tr>
                  </thead>
                  <tbody>
                    {cert.rows.slice(0, SHOWN).map((r) => (
                      <tr key={`${r.party}-${r.id}`} className="border-t border-slate-100">
                        <td className="py-1 pr-2"><span className="font-medium">{r.name}</span> <span className="text-slate-500">{r.party}</span></td>
                        <td className="py-1 pr-2">{r.certification}</td>
                        <td className={`py-1 text-right font-semibold tabular-nums ${r.cert_status === 'Expired' ? 'text-red-700' : 'text-amber-700'}`}>
                          {r.cert_expiry_date}
                          <span className="block text-[10px] font-normal">{r.days_left < 0 ? `expired ${-r.days_left} d ago` : r.days_left === 0 ? 'expires today' : `in ${r.days_left} d`}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {certCount > SHOWN && <p className="mt-1 text-slate-500">and {certCount - SHOWN} more</p>}
              {onOpenCertReport && (
                <button type="button" onClick={() => { setOpen(false); onOpenCertReport() }} className="mt-3 w-full rounded bg-brandblue px-3 py-1.5 font-medium text-white hover:opacity-90">
                  Open Approved Supplier &amp; Vendor List
                </button>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  )
}
