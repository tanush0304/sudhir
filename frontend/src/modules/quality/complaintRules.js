// Pure rules for Quality → Customer Complaint.
// Table "customer complaints" (sql/001_init.sql), guarded by sql/012:
// complaint_date >= invoice date; Σ rejected_qty per invoice line <= line qty.
//
// Traceability of a complained invoice line:
//   job-work line -> "invoice item sources" -> inward receipts -> their
//   outward DCs (prod_from / prod_to) -> production logs of that product in
//   those ranges; in-house line -> its own prod_from / prod_to -> logs.
//
// Customer PPM = complaint rejected qty / invoiced qty × 1,000,000, over the
// list's customer + product + date filters (complaint_date for complaints,
// invoice_date for invoices). Status and search don't change it.

const n = (v) => Number(v) || 0
const blank = (v) => v === null || v === undefined || String(v).trim() === ''
const isPositiveWhole = (v) => !blank(v) && Number.isInteger(Number(v)) && Number(v) > 0

export const STATUSES = ['OPEN', 'CLOSED']
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024
// Same list as the bucket's allowed_mime_types in sql/012.
export const ATTACHMENT_TYPES = ['application/pdf', 'message/rfc822', 'application/vnd.ms-outlook', 'image/png', 'image/jpeg', 'text/plain']
export const ATTACHMENT_ACCEPT = '.pdf,.eml,.msg,.png,.jpg,.jpeg,.txt'
const EXT_TYPES = { pdf: 'application/pdf', eml: 'message/rfc822', msg: 'application/vnd.ms-outlook', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', txt: 'text/plain' }

/** Content type for upload: the browser's, else from the extension (.msg / .eml often come blank). */
export function attachmentType(file) {
  if (file?.type && ATTACHMENT_TYPES.includes(file.type)) return file.type
  const ext = String(file?.name ?? '').split('.').pop().toLowerCase()
  return EXT_TYPES[ext] ?? file?.type ?? ''
}

/** Storage path: <complaint id>/<timestamp>-<safe file name>. */
export function attachmentPath(complaintId, fileName, now = Date.now()) {
  const safe = String(fileName ?? 'file').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'file'
  return `${complaintId}/${now}-${safe}`
}

/** File name shown for a stored path (timestamp prefix dropped). */
export const attachmentName = (path) => (path ? String(path).split('/').pop().replace(/^\d+-/, '') : '')

export const blankComplaint = (today) => ({
  id: null,
  invoice_no: '',
  invoice_item_id: '',
  complaint_date: today,
  rejected_qty: '',
  reason: '',
  status: 'OPEN',
  remarks: '',
  attachment_url: '',
  file: null,
})

/** Invoice header by number (trimmed, case-insensitive), or null. */
export function findInvoice(headers = [], invoiceNo) {
  const q = String(invoiceNo ?? '').trim().toLowerCase()
  if (!q) return null
  return headers.find((h) => String(h.invoice_no).toLowerCase() === q) ?? null
}

/** Σ complaint rejected qty per invoice line (one complaint can be left out: the one being edited). */
export function complainedByLine(complaints = [], excludeId = null) {
  const m = new Map()
  for (const c of complaints) if (c.id !== excludeId) m.set(c.invoice_item_id, (m.get(c.invoice_item_id) ?? 0) + n(c.rejected_qty))
  return m
}

/** Lines of an invoice with qty already in complaints and qty left to complain. */
export function invoiceLines(items = [], invoiceId, complaints = [], excludeId = null) {
  const done = complainedByLine(complaints, excludeId)
  return items
    .filter((it) => it.invoice_id === invoiceId)
    .map((it) => {
      const complained = done.get(it.id) ?? 0
      return { ...it, complained, left: Math.max(0, n(it.qty) - complained) }
    })
}

/** Errors as [{ field, message }], first one shown. ctx: { invoice, lines, today }. */
export function checkComplaint(form, { invoice, lines = [], today }) {
  const errors = []
  const fail = (field, message) => errors.push({ field, message })
  if (blank(form.invoice_no)) fail('invoice_no', 'Enter the invoice no.')
  else if (!invoice) fail('invoice_no', `Invoice ${String(form.invoice_no).trim()} not found.`)
  const line = lines.find((l) => l.id === form.invoice_item_id)
  if (invoice && !line) fail('invoice_item_id', 'Pick the invoice line.')
  if (blank(form.complaint_date)) fail('complaint_date', 'Complaint date is required.')
  else {
    if (invoice && form.complaint_date < invoice.invoice_date) fail('complaint_date', `Complaint date can't be before the invoice date (${invoice.invoice_date}).`)
    if (today && form.complaint_date > today) fail('complaint_date', "Complaint date can't be in the future.")
  }
  if (!isPositiveWhole(form.rejected_qty)) fail('rejected_qty', 'Rejected qty must be a whole number above 0.')
  else if (line && Number(form.rejected_qty) > line.left) {
    fail('rejected_qty', `Rejected qty (${Number(form.rejected_qty)}) is more than is left on this line (${line.left} of ${n(line.qty)}; ${line.complained} already in complaints).`)
  }
  if (!STATUSES.includes(form.status)) fail('status', 'Status must be OPEN or CLOSED.')
  if (form.file) {
    if (!ATTACHMENT_TYPES.includes(attachmentType(form.file))) fail('attachment', 'Attachment must be a PDF, e-mail (.eml / .msg), image or text file.')
    else if (n(form.file.size) > MAX_ATTACHMENT_BYTES) fail('attachment', 'Attachment must be 10 MB or smaller.')
  }
  return errors
}

/** Row for insert / update (attachment_url is set after the upload). */
export function toComplaintPayload(form) {
  const t = (v) => (blank(v) ? null : String(v).trim())
  return {
    invoice_item_id: form.invoice_item_id,
    complaint_date: form.complaint_date,
    rejected_qty: Number(form.rejected_qty),
    reason: t(form.reason),
    status: form.status,
    remarks: t(form.remarks),
  }
}

/**
 * Traceability of one invoice line.
 * ctx: { isJobWork(productId), sources, receipts, dispatchesById, vendorsById }
 * -> { kind: 'JOBWORK' | 'INHOUSE', receipts: [{ id, qty, receipt_date, vendor_dc_no, dc_no, dc_date, vendor, step_no, prod_from, prod_to }], ranges: [{ from, to }] }
 * ranges = distinct production ranges with both dates (open ones can't be traced).
 */
export function traceLine(item, { isJobWork, sources = [], receipts = [], dispatchesById = new Map(), vendorsById = new Map() }) {
  if (!item) return null
  const lineSources = sources.filter((s) => s.invoice_item_id === item.id)
  const jobWork = lineSources.length > 0 || Boolean(isJobWork?.(item.product_id))
  const ranges = []
  const addRange = (from, to) => {
    if (!from || !to) return
    if (!ranges.some((r) => r.from === from && r.to === to)) ranges.push({ from, to })
  }
  if (!jobWork) {
    addRange(item.prod_from, item.prod_to)
    return { kind: 'INHOUSE', receipts: [], ranges, prod_from: item.prod_from ?? null, prod_to: item.prod_to ?? null }
  }
  const out = lineSources.map((s) => {
    const r = receipts.find((x) => x.id === s.receipt_id)
    const d = r && dispatchesById.get(r.dispatch_id)
    const v = d && vendorsById.get(d.vendor_id)
    if (d) addRange(d.prod_from, d.prod_to)
    return {
      id: s.id,
      qty: n(s.qty),
      receipt_date: r?.receipt_date ?? null,
      vendor_dc_no: r?.vendor_dc_no ?? null,
      dc_no: d?.dc_no ?? null,
      dc_date: d?.dc_date ?? null,
      step_no: d?.step_no ?? null,
      vendor: v?.name ?? '',
      prod_from: d?.prod_from ?? null,
      prod_to: d?.prod_to ?? null,
    }
  })
  out.sort((a, b) => String(a.receipt_date).localeCompare(String(b.receipt_date)))
  ranges.sort((a, b) => a.from.localeCompare(b.from))
  return { kind: 'JOBWORK', receipts: out, ranges }
}

/** One date span covering every range (one query), or null. */
export function spanOf(ranges = []) {
  if (!ranges.length) return null
  return { from: ranges.reduce((m, r) => (r.from < m ? r.from : m), ranges[0].from), to: ranges.reduce((m, r) => (r.to > m ? r.to : m), ranges[0].to) }
}

/** Production logs of the product inside any of the ranges, by date (stable otherwise). */
export function logsInRanges(logs = [], productId, ranges = []) {
  return logs
    .filter((l) => l.product_id === productId && ranges.some((r) => l.entry_date >= r.from && l.entry_date <= r.to))
    .sort((a, b) => String(a.entry_date).localeCompare(String(b.entry_date)))
}

/** List rows: complaint joined to its invoice line, header, customer and product. */
export function complaintRows(complaints = [], { itemsById, headersById, customerLabel, productLabel }) {
  return complaints.map((c) => {
    const it = itemsById.get(c.invoice_item_id)
    const h = it && headersById.get(it.invoice_id)
    return {
      ...c,
      invoice_id: h?.id ?? null,
      invoice_no: h?.invoice_no ?? '',
      invoice_date: h?.invoice_date ?? null,
      customer_id: h?.customer_id ?? null,
      customer_label: h ? customerLabel(h.customer_id) : '',
      product_id: it?.product_id ?? null,
      product_label: it ? productLabel(it.product_id) : '',
      attachment_name: attachmentName(c.attachment_url),
    }
  })
}

export function filterComplaints(rows, { search = '', customerId = '', productId = '', status = '', from = '', to = '' }) {
  const q = search.trim().toLowerCase()
  return rows.filter((r) => {
    if (customerId && r.customer_id !== customerId) return false
    if (productId && r.product_id !== productId) return false
    if (status && r.status !== status) return false
    if (from && r.complaint_date < from) return false
    if (to && r.complaint_date > to) return false
    if (q && !['invoice_no', 'customer_label', 'product_label', 'reason', 'remarks', 'status'].some((k) => String(r[k] ?? '').toLowerCase().includes(q))) return false
    return true
  })
}

/**
 * Customer PPM for the filters: { complained, invoiced, ppm } (ppm null when nothing invoiced).
 * rows = all complaint rows (complaintRows); items / headersById = invoices.
 */
export function customerPpm(rows, items = [], headersById = new Map(), { customerId = '', productId = '', from = '', to = '' } = {}) {
  const inRange = (d) => (!from || d >= from) && (!to || d <= to)
  let complained = 0
  for (const r of rows) {
    if (customerId && r.customer_id !== customerId) continue
    if (productId && r.product_id !== productId) continue
    if (!inRange(r.complaint_date)) continue
    complained += n(r.rejected_qty)
  }
  let invoiced = 0
  for (const it of items) {
    const h = headersById.get(it.invoice_id)
    if (!h) continue
    if (customerId && h.customer_id !== customerId) continue
    if (productId && it.product_id !== productId) continue
    if (!inRange(h.invoice_date)) continue
    invoiced += n(it.qty)
  }
  return { complained, invoiced, ppm: invoiced > 0 ? Math.round((complained / invoiced) * 1_000_000) : null }
}
