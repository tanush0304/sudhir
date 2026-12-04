import { useState } from 'react'
import { Plus } from 'lucide-react'
import SearchableSelect from './SearchableSelect'

/**
 * SearchableSelect with an optional "+ Add new" (like the demo's
 * SelectWithAddNew). Pass `onAdd(name)` only for roles that may create the
 * master row; it should create (or find) the row and pick it. Without
 * `onAdd` this is a plain SearchableSelect: pick from existing only.
 */
export default function SelectAddNew({ onAdd, addLabel = 'Add new', disabled, ...selectProps }) {
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const label = selectProps['aria-label'] ?? 'option'

  async function submit() {
    const name = text.trim().replace(/\s+/g, ' ')
    if (!name) return setError('Enter a name.')
    setBusy(true)
    setError(null)
    try {
      await onAdd(name)
      setAdding(false)
      setText('')
    } catch (e) {
      setError(e?.message || 'Could not add.')
    } finally {
      setBusy(false)
    }
  }

  if (!onAdd || disabled) return <SearchableSelect disabled={disabled} {...selectProps} />
  if (adding) {
    return (
      <div>
        <div className="flex items-center gap-1">
          <input
            autoFocus
            aria-label={`New ${label}`}
            className="input-field min-w-0 flex-1 px-1.5 py-1 text-[12px]"
            value={text}
            disabled={busy}
            placeholder={`New ${label.toLowerCase()}...`}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); submit() }
              if (e.key === 'Escape') { setAdding(false); setError(null) }
            }}
          />
          <button type="button" disabled={busy} onClick={submit} className="rounded bg-blue-600 px-1.5 py-1 text-[11px] font-medium text-white hover:bg-blue-700">Add</button>
          <button type="button" disabled={busy} onClick={() => { setAdding(false); setError(null) }} className="rounded px-1 py-1 text-[11px] text-slate-600 hover:bg-slate-100">Cancel</button>
        </div>
        {error && <p role="alert" className="mt-0.5 text-[11px] text-red-700">{error}</p>}
      </div>
    )
  }
  return (
    <div className="flex items-center gap-1">
      <div className="min-w-0 flex-1"><SearchableSelect {...selectProps} /></div>
      <button type="button" aria-label={`${addLabel} ${label.toLowerCase()}`} title={`${addLabel} ${label.toLowerCase()}`} onClick={() => setAdding(true)} className="shrink-0 rounded p-1 text-blue-700 hover:bg-blue-50"><Plus size={13} /></button>
    </div>
  )
}
