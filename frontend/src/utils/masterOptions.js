/** Dropdown options "CODE – Name" from a master list; inactive rows stay
 * pickable only so an existing value still shows its label. */
export function toOptions(rows, codeKey, nameKey = 'name') {
  return rows.map((r) => ({
    value: r.id,
    label: [r[codeKey], r[nameKey]].filter(Boolean).join(' – ') + (r.is_active === false ? ' (inactive)' : ''),
  }))
}
