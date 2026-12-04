// Multi-select link sections (Vendor → Job Work Types, Machine → Operations):
// the dropdown works on names; saving turns them into master row ids. A
// name typed with "Add new" that isn't in the master yet is created there
// first (same as the demo; these screens are admin-only).

const key = (v) => String(v ?? '').trim().toLowerCase()

/** Names (trimmed, de-duplicated ignoring case, blanks dropped). */
export function cleanNames(names = []) {
  const seen = new Set()
  const out = []
  for (const n of names) {
    const t = String(n ?? '').trim()
    if (!t || seen.has(key(t))) continue
    seen.add(key(t))
    out.push(t)
  }
  return out
}

/** { ids: ids of names already in `rows`, missing: names not there yet }. */
export function splitNames(names, rows = [], nameKey = 'name') {
  const byName = new Map(rows.map((r) => [key(r[nameKey]), r.id]))
  const ids = []
  const missing = []
  for (const n of cleanNames(names)) {
    const id = byName.get(key(n))
    if (id) ids.push(id)
    else missing.push(n)
  }
  return { ids, missing }
}

/** Names of the linked ids (for showing a saved record). */
export function namesOf(ids = [], rows = [], nameKey = 'name') {
  const byId = new Map(rows.map((r) => [r.id, r[nameKey]]))
  return ids.map((id) => byId.get(id)).filter(Boolean)
}

/** Ids for `names`, creating the missing master rows with create(name) -> row. */
export async function resolveNames(names, rows, nameKey, create) {
  const { ids, missing } = splitNames(names, rows, nameKey)
  for (const n of missing) {
    const row = await create(n)
    ids.push(row.id)
  }
  return ids
}
