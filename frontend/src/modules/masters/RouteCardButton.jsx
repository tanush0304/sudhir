import { useState } from 'react'
import { Printer, FileSpreadsheet } from 'lucide-react'
import Banner from '../../components/Banner'
import { getRouteCardData } from '../../data/queries/products'
import { dbErrorMessage } from '../../utils/dbErrors'
import { csvField } from '../../utils/exportUtils'
import { buildRouteCard, routeCardHtml, routeCardCsvLines } from './routeCardRules'

const BTN = 'inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-40'

/** Route card for a saved product: print (PDF via the browser) in the plain
 * or blank shop-floor layout, or CSV export. Read-only: every role. Reads the
 * saved route, so unsaved step edits are not on the card. */
export default function RouteCardButton({ productId }) {
  const [variant, setVariant] = useState('plain')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function load() {
    const d = await getRouteCardData(productId)
    return buildRouteCard(d.product, d.steps, d.machines, d.cycleTimes)
  }

  async function run(kind) {
    setBusy(true)
    setError(null)
    // Open the window inside the click so pop-up blockers allow it.
    const win = kind === 'print' ? window.open('', '_blank') : null
    try {
      const card = await load()
      if (kind === 'print') {
        if (!win) throw new Error('The print window was blocked. Allow pop-ups for this site.')
        win.document.write(routeCardHtml(card, { blank: variant === 'blank' }))
        win.document.close()
      } else {
        const blob = new Blob([routeCardCsvLines(card, csvField)], { type: 'text/csv' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `route-card-${card.header.part_no || 'product'}.csv`
        a.click()
        URL.revokeObjectURL(url)
      }
    } catch (e) {
      win?.close()
      setError(e?.message && !e.code ? e.message : dbErrorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="basis-full space-y-1" data-testid="route-card-actions">
      <Banner tone="error" message={error} onClose={() => setError(null)} />
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium text-slate-700">Route card:</span>
        <select aria-label="Route card print variant" className="rounded border px-2 py-1 text-xs" value={variant} onChange={(e) => setVariant(e.target.value)}>
          <option value="plain">Route card</option>
          <option value="blank">Blank for shop floor</option>
        </select>
        <button type="button" className={BTN} disabled={busy} onClick={() => run('print')}><Printer size={14} /> Print / PDF</button>
        <button type="button" className={BTN} disabled={busy} onClick={() => run('csv')}><FileSpreadsheet size={14} /> Excel (CSV)</button>
      </div>
    </div>
  )
}
