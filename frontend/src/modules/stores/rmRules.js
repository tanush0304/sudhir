// Raw material stock rules (sql/015_raw_materials.sql):
//   balance per RM = opening stock + Σ GRN qty − Σ issue qty   (in the RM's UoM)
//   below min      = min stock set and balance < min stock
// An issue above the balance is blocked here and by the DB trigger.

import { validateNumber } from '../../utils/numericFields'

export const RM_TYPES = ['Round', 'Hexagonal', 'Tube', 'Bar', 'Rods', 'Sheet', 'Plate', 'Casting', 'Forging', 'Consumable']
export const RM_CATEGORIES = ['Steel', 'Aluminium', 'Alloy', 'Consumables']
export const RM_SOURCES = ['Trading', 'Manufacturing']
export const UOMS = ['Kg', 'Nos', 'Mtr']
/** Client's RM colour-code chart; a typed new colour shows a grey swatch. */
export const COLOUR_CODES = ['Blue', 'Yellow', 'Red', 'Green', 'Maroon', 'Black', 'Orange', 'Pink']
const SWATCH = { blue: '#2563eb', yellow: '#facc15', red: '#dc2626', green: '#16a34a', maroon: '#7f1d1d', black: '#111827', orange: '#f97316', pink: '#ec4899' }
export const swatchColour = (name) => SWATCH[String(name ?? '').trim().toLowerCase()] ?? '#cbd5e1'

const DOC_NO_MAX = 30
const norm = (v) => String(v ?? '').trim().toLowerCase()
const num = (v) => Number(v ?? 0)
// Quantities are numeric(12,3): compare in thousandths so 0.1 + 0.2 is exact.
const milli = (v) => Math.round(num(v) * 1000)

/** Next number after the highest PREFIX-n in `existing` (GRN-0001, ISS-0001). */
export function nextDocNo(prefix, existing) {
  const re = new RegExp(`^${prefix}-(\\d+)$`, 'i')
  let max = 0
  for (const no of existing) {
    const m = String(no ?? '').trim().match(re)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `${prefix}-${String(max + 1).padStart(4, '0')}`
}

/** Error text for a quantity: > 0, at most 3 decimals; null when fine. */
export function qtyError(value, label = 'Quantity') {
  const err = validateNumber(value, { label, required: true, min: 0, minExclusive: true, max: 999999999.999 })
  if (err) return err
  if (!/^\s*\d*(\.\d{1,3})?\s*$/.test(String(value))) return `${label} can have at most 3 decimals.`
  return null
}

/** v_rm_stock rows -> Map(raw_material_id -> row with numbers). */
export function stockMap(stockRows) {
  return new Map(
    stockRows.map((s) => [s.raw_material_id, { ...s, opening: num(s.opening), received: num(s.received), issued: num(s.issued), balance: num(s.balance), min_stock: s.min_stock === null || s.min_stock === undefined ? null : num(s.min_stock) }])
  )
}

/** Active RMs below their min stock, biggest shortfall first. */
export function lowStockRows(stockRows) {
  return [...stockMap(stockRows).values()]
    .filter((s) => s.is_active !== false && s.below_min)
    .map((s) => ({ ...s, shortfall: (milli(s.min_stock) - milli(s.balance)) / 1000 }))
    .sort((a, b) => b.shortfall - a.shortfall || String(a.rm_code).localeCompare(String(b.rm_code)))
}

/** RM Re-order Report rows (v_rm_stock): status Below minimum (closing <
 * minimum, strictly -- as v_rm_stock.below_min), OK, or No minimum;
 * shortfall = minimum − closing when below, else null. Active RMs unless
 * includeInactive; below-minimum only unless belowOnly is false. Biggest
 * shortfall first, then RM code. */
export function reorderRows(stockRows, { belowOnly = true, includeInactive = false, search = '' } = {}) {
  const q = norm(search)
  return [...stockMap(stockRows).values()]
    .filter((s) => includeInactive || s.is_active !== false)
    .map((s) => {
      const status = s.min_stock === null ? 'No minimum' : s.below_min ? 'Below minimum' : 'OK'
      return { ...s, status, shortfall: status === 'Below minimum' ? (milli(s.min_stock) - milli(s.balance)) / 1000 : null }
    })
    .filter((s) => !belowOnly || s.status === 'Below minimum')
    .filter((s) => !q || norm(s.rm_code).includes(q) || norm(s.name).includes(q))
    .sort((a, b) => (b.shortfall ?? -Infinity) - (a.shortfall ?? -Infinity) || String(a.rm_code).localeCompare(String(b.rm_code)))
}

/** Event the Stores screens fire after a GRN / issue is saved (the header bell refreshes). */
export const RM_STOCK_CHANGED = 'rm-stock-changed'

/** Shared checks of a GRN / issue form -> [{ field, message }] (first = shown). */
function checkCommon(form, { noKey, noLabel, dateKey, existingNos, materialsById, today }) {
  const errors = []
  const no = String(form[noKey] ?? '').trim()
  if (!no) errors.push({ field: noKey, message: `${noLabel} is required.` })
  else if (no.length > DOC_NO_MAX) errors.push({ field: noKey, message: `${noLabel} can't be longer than ${DOC_NO_MAX} characters.` })
  else if (existingNos.has(norm(no))) errors.push({ field: noKey, message: `${noLabel} ${no} already exists.` })
  if (!form[dateKey]) errors.push({ field: dateKey, message: 'Date is required.' })
  else if (form[dateKey] > today) errors.push({ field: dateKey, message: "Date can't be in the future." })
  const rm = materialsById.get(form.raw_material_id)
  if (!form.raw_material_id) errors.push({ field: 'raw_material_id', message: 'Raw material is required.' })
  else if (!rm || rm.is_active === false) errors.push({ field: 'raw_material_id', message: 'This raw material is inactive -- pick an active one.' })
  const qErr = qtyError(form.qty)
  if (qErr) errors.push({ field: 'qty', message: qErr })
  return errors
}

/** GRN checks. ctx: { existingNos: Set(lower-case grn_no), materialsById, suppliersById, today }. */
export function checkReceipt(form, ctx) {
  const errors = checkCommon(form, { ...ctx, noKey: 'grn_no', noLabel: 'GRN No', dateKey: 'grn_date' })
  const sup = ctx.suppliersById.get(form.supplier_id)
  if (!form.supplier_id) errors.push({ field: 'supplier_id', message: 'Supplier is required.' })
  else if (!sup || sup.is_active === false) errors.push({ field: 'supplier_id', message: 'This supplier is inactive -- pick an active one.' })
  // First error shown = first field on the form (supplier sits above the RM).
  const order = ['grn_no', 'grn_date', 'supplier_id', 'raw_material_id', 'qty']
  return errors.sort((a, b) => order.indexOf(a.field) - order.indexOf(b.field))
}

/** Issue checks. ctx: { existingNos, materialsById, stock: stockMap(...), today }. */
export function checkIssue(form, ctx) {
  const errors = checkCommon(form, { ...ctx, noKey: 'issue_no', noLabel: 'Issue No', dateKey: 'issue_date' })
  if (!errors.some((e) => e.field === 'qty' || e.field === 'raw_material_id')) {
    const balance = ctx.stock.get(form.raw_material_id)?.balance ?? 0
    if (milli(form.qty) > milli(balance)) {
      const rm = ctx.materialsById.get(form.raw_material_id)
      errors.push({ field: 'qty', message: `Quantity issued (${num(form.qty)}) is more than the current stock of ${rm?.rm_code ?? 'this material'} (${balance}${rm?.uom ? ` ${rm.uom}` : ''}).` })
    }
  }
  return errors
}

const textOrNull = (v) => (String(v ?? '').trim() ? String(v).trim() : null)

export function toReceiptPayload(form) {
  return {
    grn_no: form.grn_no.trim(),
    grn_date: form.grn_date,
    supplier_id: form.supplier_id,
    supplier_doc_no: textOrNull(form.supplier_doc_no),
    raw_material_id: form.raw_material_id,
    qty: Number(form.qty),
    heat_no: textOrNull(form.heat_no),
    received_by: form.received_by || null,
    remarks: textOrNull(form.remarks),
  }
}

export function toIssuePayload(form) {
  return {
    issue_no: form.issue_no.trim(),
    issue_date: form.issue_date,
    raw_material_id: form.raw_material_id,
    qty: Number(form.qty),
    product_id: form.product_id || null,
    machine_id: form.machine_id || null,
    issued_by: form.issued_by || null,
    remarks: textOrNull(form.remarks),
  }
}

/** List filter: RM, supplier (GRN), date range, and search over `searchKeys`. */
export function filterMovements(rows, { rawMaterialId, supplierId, from, to, search }, { dateKey, searchKeys }) {
  const q = norm(search)
  return rows.filter(
    (r) =>
      (!rawMaterialId || r.raw_material_id === rawMaterialId) &&
      (!supplierId || r.supplier_id === supplierId) &&
      (!from || r[dateKey] >= from) &&
      (!to || r[dateKey] <= to) &&
      (!q || searchKeys.some((k) => norm(r[k]).includes(q)))
  )
}

/** Master-screen checks beyond the generic ones: inner dia < dia, 3 decimals
 * on stock figures, UoM fixed once the RM has receipts / issues. */
export function rawMaterialError(cleaned, { mode, records }) {
  const dia = cleaned.dia_mm === '' || cleaned.dia_mm == null ? null : Number(cleaned.dia_mm)
  const inner = cleaned.inner_dia_mm === '' || cleaned.inner_dia_mm == null ? null : Number(cleaned.inner_dia_mm)
  if (inner !== null && dia === null) return { error: 'Enter Dia / A/F before Inner Dia.', field: 'dia_mm' }
  if (inner !== null && inner >= dia) return { error: 'Inner Dia must be less than Dia / A/F.', field: 'inner_dia_mm' }
  for (const [key, label] of [['opening_stock', 'Opening Stock'], ['min_stock', 'Minimum Stock Quantity']]) {
    if (String(cleaned[key] ?? '').trim() && !/^\s*\d*(\.\d{1,3})?\s*$/.test(String(cleaned[key]))) return { error: `${label} can have at most 3 decimals.`, field: key }
  }
  if (mode === 'edit') {
    const saved = records.find((r) => r.id === cleaned.id)
    if (saved?.has_movements && norm(saved.uom) !== norm(cleaned.uom)) {
      return { error: `UoM can't change: ${saved.rm_code} already has receipts or issues.`, field: 'uom' }
    }
  }
  return null
}

/** Supplier link rows on the RM master -> { error } or { rows } (payload). */
export function checkSupplierLinks(rows) {
  const out = []
  const seen = new Set()
  for (const [i, r] of rows.entries()) {
    const n = i + 1
    if (!r.supplier_id) return { error: `Supplier row ${n}: pick a supplier (or remove the row).` }
    if (seen.has(r.supplier_id)) return { error: `Supplier row ${n}: this supplier is already listed.` }
    seen.add(r.supplier_id)
    const pErr = validateNumber(r.price, { label: `Supplier row ${n}: Price`, min: 0 })
    if (pErr) return { error: pErr }
    const lErr = validateNumber(r.lead_time_days, { label: `Supplier row ${n}: Lead Time`, integer: true, min: 0 })
    if (lErr) return { error: lErr }
    out.push({
      supplier_id: r.supplier_id,
      price: String(r.price ?? '').trim() === '' ? null : Number(r.price),
      lead_time_days: String(r.lead_time_days ?? '').trim() === '' ? null : Number(r.lead_time_days),
    })
  }
  return { rows: out }
}
