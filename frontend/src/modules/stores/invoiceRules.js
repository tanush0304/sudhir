// Pure rules for Stores → Finished Goods Despatch (invoices).
// Tables: "invoice headers", "invoice items", "invoice item sources"
// (sql/001_init.sql); saved by create_invoice() with DB guards (sql/011).
//
// Available to invoice per product = FI OK qty - already invoiced.
// Job-work products (last route step JOBWORK) are also tracked per inward
// receipt: a line's qty is split across receipts (oldest FI-passed first),
// saved to "invoice item sources". In-house products carry a production
// range (prod_from / prod_to) from the oldest un-invoiced FI dates.

const n = (v) => Number(v) || 0
const blank = (v) => v === null || v === undefined || String(v).trim() === ''
const isPositiveWhole = (v) => !blank(v) && Number.isInteger(Number(v)) && Number(v) > 0
const add = (map, k, q) => map.set(k, (map.get(k) ?? 0) + q)

let keySeq = 0
const newKey = (p) => `${p}-${++keySeq}`
export const emptySource = () => ({ key: newKey('s'), receipt_id: '', qty: '' })
export const emptyLine = () => ({ key: newKey('l'), product_id: '', qty: '', prod_from: '', prod_to: '', sources: [] })

/** FI OK qty per product and per receipt, and the first FI date per receipt. */
export function fiOkTotals(inspections = []) {
  const byProduct = new Map()
  const byReceipt = new Map()
  const firstFiByReceipt = new Map()
  for (const i of inspections) {
    add(byProduct, i.product_id, n(i.ok_qty))
    if (i.receipt_id) {
      add(byReceipt, i.receipt_id, n(i.ok_qty))
      const d = firstFiByReceipt.get(i.receipt_id)
      if (!d || String(i.inspection_date) < d) firstFiByReceipt.set(i.receipt_id, String(i.inspection_date))
    }
  }
  return { byProduct, byReceipt, firstFiByReceipt }
}

/** Already invoiced qty per product and per receipt. */
export function invoicedTotals(items = [], sources = []) {
  const byProduct = new Map()
  const byReceipt = new Map()
  for (const it of items) add(byProduct, it.product_id, n(it.qty))
  for (const s of sources) add(byReceipt, s.receipt_id, n(s.qty))
  return { byProduct, byReceipt }
}

/** Available for a product = FI OK - invoiced - this form's other lines of the product. Never < 0. */
export function productAvailable(productId, fi, inv, otherLines = []) {
  if (!productId) return 0
  const onForm = otherLines.filter((l) => l.product_id === productId).reduce((s, l) => s + n(l.qty), 0)
  return Math.max(0, (fi.byProduct.get(productId) ?? 0) - (inv.byProduct.get(productId) ?? 0) - onForm)
}

/** Qty each receipt already gives to the given lines (receipt id -> qty). */
export function sourcesOnLines(lines = []) {
  const m = new Map()
  for (const l of lines) for (const s of l.sources ?? []) if (s.receipt_id) add(m, s.receipt_id, n(s.qty))
  return m
}

/**
 * Receipts of a job-work product that still have FI OK qty to invoice,
 * oldest first (first FI date, then receipt date): [{ receipt, dispatch,
 * available, firstFi }]. `onForm`: receipt id -> qty other lines of this
 * form already take from it.
 */
export function receiptCandidates({ productId, receipts = [], dispatchesById, fi, inv, onForm = new Map() }) {
  if (!productId) return []
  return receipts
    .map((receipt) => ({ receipt, dispatch: dispatchesById.get(receipt.dispatch_id) }))
    .filter(({ dispatch }) => dispatch && dispatch.product_id === productId)
    .map((s) => ({
      ...s,
      firstFi: fi.firstFiByReceipt.get(s.receipt.id) ?? '',
      available: Math.max(0, (fi.byReceipt.get(s.receipt.id) ?? 0) - (inv.byReceipt.get(s.receipt.id) ?? 0) - (onForm.get(s.receipt.id) ?? 0)),
    }))
    .filter((s) => s.available > 0)
    .sort((a, b) => a.firstFi.localeCompare(b.firstFi) || String(a.receipt.receipt_date).localeCompare(String(b.receipt.receipt_date)) || String(a.receipt.id).localeCompare(String(b.receipt.id)))
}

/** FIFO split of qty over candidates: [{ receipt_id, qty }] (may cover less than qty when short). */
export function fifoSplit(candidates, qty) {
  let left = n(qty)
  const out = []
  for (const c of candidates) {
    if (left <= 0) break
    const take = Math.min(left, c.available)
    if (take > 0) out.push({ receipt_id: c.receipt.id, qty: take })
    left -= take
  }
  return out
}

/**
 * In-house production range for `qty` pieces: walk the product's in-house
 * FI logs (no receipt) oldest first, skip the `alreadyInvoiced` OK pieces,
 * and return the first and last inspection dates the next `qty` pieces
 * come from: { prod_from, prod_to } ('' when there is nothing to cover).
 */
export function inHouseRange(inspections, productId, alreadyInvoiced, qty) {
  const logs = inspections
    .filter((i) => i.product_id === productId && !i.receipt_id && n(i.ok_qty) > 0)
    .sort((a, b) => String(a.inspection_date).localeCompare(String(b.inspection_date)) || String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')))
  let skip = n(alreadyInvoiced)
  let need = n(qty)
  let from = ''
  let to = ''
  for (const l of logs) {
    if (need <= 0) break
    let ok = n(l.ok_qty)
    const skipped = Math.min(skip, ok)
    skip -= skipped
    ok -= skipped
    if (ok <= 0) continue
    if (!from) from = String(l.inspection_date)
    to = String(l.inspection_date)
    need -= Math.min(need, ok)
  }
  return { prod_from: from, prod_to: to }
}

/** Products the customer can be invoiced for. */
export const customerProducts = (products, customerId) => (customerId ? products.filter((p) => p.customer_id === customerId && p.is_active !== false) : [])

/**
 * Pre-filled traceability for line `index` (product + qty set), given the
 * lines before it on the form: sources (job-work) or prod range (in-house).
 * ctx: { isJobWork(productId), receipts, dispatchesById, fi, inv, inspections }
 */
export function suggestTrace(lines, index, ctx) {
  const line = lines[index]
  if (!line.product_id || !isPositiveWhole(line.qty)) return { sources: [], prod_from: '', prod_to: '' }
  const earlier = lines.slice(0, index)
  if (ctx.isJobWork(line.product_id)) {
    const cands = receiptCandidates({ productId: line.product_id, receipts: ctx.receipts, dispatchesById: ctx.dispatchesById, fi: ctx.fi, inv: ctx.inv, onForm: sourcesOnLines(earlier) })
    return { sources: fifoSplit(cands, line.qty).map((s) => ({ ...emptySource(), receipt_id: s.receipt_id, qty: String(s.qty) })), prod_from: '', prod_to: '' }
  }
  const before = (ctx.inv.byProduct.get(line.product_id) ?? 0) + earlier.filter((l) => l.product_id === line.product_id).reduce((s, l) => s + n(l.qty), 0)
  return { sources: [], ...inHouseRange(ctx.inspections, line.product_id, before, line.qty) }
}

/** Lines with anything typed in. */
export const filledLines = (lines) => lines.filter((l) => !blank(l.product_id) || !blank(l.qty))

/**
 * Errors for the whole invoice: [{ field, message }] (field = data-field
 * name for the highlight). ctx: { existingNos: Set (lower-case), products
 * (customer's), isJobWork, receipts, dispatchesById, fi, inv, today }.
 */
export function checkInvoice(form, ctx) {
  const errors = []
  const err = (field, message) => errors.push({ field, message })
  const no = String(form.invoice_no ?? '').trim()
  if (!no) err('invoice_no', 'Invoice No is required.')
  else if (ctx.existingNos?.has(no.toLowerCase())) err('invoice_no', `Invoice No ${no} already exists.`)
  if (blank(form.invoice_date)) err('invoice_date', 'Invoice date is required.')
  else if (ctx.today && form.invoice_date > ctx.today) err('invoice_date', 'Invoice date can’t be in the future.')
  if (blank(form.customer_id)) err('customer_id', 'Customer is required.')

  const lines = filledLines(form.lines)
  if (lines.length === 0) err('lines', 'Add at least one line.')
  const ownIds = new Set((ctx.products ?? []).map((p) => p.id))
  lines.forEach((line, i) => {
    const at = `Line ${i + 1}`
    if (blank(line.product_id)) return err('lines', `${at}: pick a product.`)
    if (!ownIds.has(line.product_id)) return err('lines', `${at}: not a product of this customer.`)
    if (!isPositiveWhole(line.qty)) return err('lines', `${at}: qty must be a whole number more than 0.`)
    const others = lines.filter((l) => l !== line)
    const available = productAvailable(line.product_id, ctx.fi, ctx.inv, others)
    if (n(line.qty) > available) return err('lines', `${at}: qty (${n(line.qty)}) is more than available (${available}: FI OK - already invoiced).`)
    if (ctx.isJobWork(line.product_id)) {
      const srcs = (line.sources ?? []).filter((s) => !blank(s.receipt_id) || !blank(s.qty))
      if (srcs.length === 0) return err('lines', `${at}: pick the inward receipts it comes from.`)
      if (srcs.some((s) => blank(s.receipt_id))) return err('lines', `${at}: pick a receipt on every source row.`)
      if (srcs.some((s) => !isPositiveWhole(s.qty))) return err('lines', `${at}: receipt qty must be whole numbers more than 0.`)
      const ids = srcs.map((s) => s.receipt_id)
      if (new Set(ids).size !== ids.length) return err('lines', `${at}: the same receipt is picked twice.`)
      const total = srcs.reduce((s, x) => s + n(x.qty), 0)
      if (total !== n(line.qty)) return err('lines', `${at}: receipt qty (${total}) must add up to the line qty (${n(line.qty)}).`)
      const otherLines = lines.filter((l) => l !== line)
      const cands = receiptCandidates({ productId: line.product_id, receipts: ctx.receipts, dispatchesById: ctx.dispatchesById, fi: ctx.fi, inv: ctx.inv, onForm: sourcesOnLines(otherLines) })
      for (const s of srcs) {
        const c = cands.find((x) => x.receipt.id === s.receipt_id)
        const left = c?.available ?? 0
        if (n(s.qty) > left) return err('lines', `${at}: qty from DC ${c?.dispatch.dc_no ?? ctx.dispatchesById.get(ctx.receipts.find((r) => r.id === s.receipt_id)?.dispatch_id)?.dc_no ?? '?'} (${n(s.qty)}) is more than its FI OK qty left (${left}).`)
      }
    } else if (!blank(line.prod_from) && !blank(line.prod_to) && line.prod_from > line.prod_to) {
      return err('lines', `${at}: production from is after production to.`)
    }
    return undefined
  })
  return errors
}

/** RPC arguments for create_invoice(p_header, p_lines). */
export function toInvoicePayload(form, isJobWork) {
  return {
    p_header: {
      invoice_no: String(form.invoice_no).trim(),
      invoice_date: form.invoice_date,
      customer_id: form.customer_id,
      remarks: String(form.remarks ?? '').trim() || null,
    },
    p_lines: filledLines(form.lines).map((l) => {
      const jw = isJobWork(l.product_id)
      return {
        product_id: l.product_id,
        qty: Number(l.qty),
        prod_from: jw ? null : l.prod_from || null,
        prod_to: jw ? null : l.prod_to || null,
        sources: jw ? l.sources.filter((s) => !blank(s.receipt_id)).map((s) => ({ receipt_id: s.receipt_id, qty: Number(s.qty) })) : [],
      }
    }),
  }
}

/** List rows: one per invoice with line count and total qty. */
export function invoiceRows(headers, items, customerLabel = (id) => id) {
  const byInvoice = new Map()
  for (const it of items) {
    const t = byInvoice.get(it.invoice_id) ?? { lines: 0, qty: 0 }
    t.lines += 1
    t.qty += n(it.qty)
    byInvoice.set(it.invoice_id, t)
  }
  return headers.map((h) => ({ ...h, customer_label: customerLabel(h.customer_id), lines: byInvoice.get(h.id)?.lines ?? 0, total_qty: byInvoice.get(h.id)?.qty ?? 0 }))
}

/** Invoice items as PO Summary "dispatched" lines: [{ customer_id, product_id, date, qty }]. */
export function dispatchLines(headers, items) {
  const byId = new Map(headers.map((h) => [h.id, h]))
  return items
    .map((it) => {
      const h = byId.get(it.invoice_id)
      return h ? { customer_id: h.customer_id, product_id: it.product_id, date: h.invoice_date, qty: n(it.qty) } : null
    })
    .filter(Boolean)
}

/** List filter: customer, invoice date range, search. */
export function filterInvoices(rows, { search = '', customerId = '', from = '', to = '' }) {
  const q = search.trim().toLowerCase()
  return rows.filter((r) => {
    if (customerId && r.customer_id !== customerId) return false
    if (from && r.invoice_date < from) return false
    if (to && r.invoice_date > to) return false
    if (q && !['invoice_no', 'customer_label', 'remarks'].some((k) => String(r[k] ?? '').toLowerCase().includes(q))) return false
    return true
  })
}
