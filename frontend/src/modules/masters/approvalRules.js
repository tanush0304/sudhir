// Supplier & vendor approval (IATF; client's list SE/L/PUR/01, sql/018).
// Pure rules shared by the masters, the header bell, the report and the
// DC / GRN save warnings.

export const BASIS_OF_APPROVAL = ['Customer approved', 'Assessed against SE questionnaire']
export const CERTIFICATIONS = ['IATF 16949:2016', 'ISO 9001:2015', 'ISO/IEC 17025:2017']
export const EVALUATION_STATUSES = ['Available', 'Pending', 'Not available']
export const VENDOR_TYPES = [
  { value: 'JOBWORK', label: 'Job work' },
  { value: 'SERVICE', label: 'Service (calibration, test lab, resharpening ...)' },
]
export const VENDOR_TYPE_LABEL = { JOBWORK: 'Job work', SERVICE: 'Service' }

/** Certificates expiring within this many days (inclusive) are flagged. */
export const CERT_ALERT_DAYS = 30

const dayNo = (iso) => {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 86400000
}

/** Days from today to the expiry date (negative = already expired). */
export const daysToExpiry = (expiry, today) => dayNo(expiry) - dayNo(today)

/** 'Expired' (before today) / 'Expiring' (today .. today + 30, inclusive) /
 * 'Valid' / 'No expiry' (no date). */
export function certStatus(expiry, today) {
  if (!expiry) return 'No expiry'
  const d = daysToExpiry(expiry, today)
  if (d < 0) return 'Expired'
  if (d <= CERT_ALERT_DAYS) return 'Expiring'
  return 'Valid'
}

export const isCertAlert = (expiry, today) => ['Expired', 'Expiring'].includes(certStatus(expiry, today))

/** JOBWORK vendors only (old rows with no type count as JOBWORK). */
export const isJobWorkVendor = (v) => (v?.vendor_type ?? 'JOBWORK') === 'JOBWORK'

/** Active suppliers + vendors whose certificate is expired or expiring
 * within 30 days: expired first, then soonest expiry, then name. */
export function certAlertRows(suppliers = [], vendors = [], today) {
  const tag = (kind) => (r) => ({ ...r, party: kind })
  return [...suppliers.map(tag('Supplier')), ...vendors.map(tag('Vendor'))]
    .filter((r) => r.is_active !== false && isCertAlert(r.cert_expiry_date, today))
    .map((r) => ({ ...r, cert_status: certStatus(r.cert_expiry_date, today), days_left: daysToExpiry(r.cert_expiry_date, today) }))
    .sort((a, b) => a.days_left - b.days_left || String(a.name).localeCompare(String(b.name)))
}

/** Save-anyway warning when the party's certificate has expired ([] if not). */
export function expiredCertWarning(party, today, kind = 'Vendor') {
  if (!party?.cert_expiry_date || certStatus(party.cert_expiry_date, today) !== 'Expired') return []
  return [`${kind} ${party.name}'s certificate (${party.certification || 'certification'}) expired on ${party.cert_expiry_date}.`]
}

/** Approval fields of a master form: evaluation status required on save. */
export function approvalError(cleaned) {
  if (!String(cleaned.evaluation_status ?? '').trim()) return { error: 'Evaluation Status is required.', field: 'evaluation_status' }
  if (cleaned.cert_expiry_date && !String(cleaned.certification ?? '').trim()) return { error: 'Enter the Certification for this expiry date.', field: 'certification' }
  return null
}

const joinText = (...parts) => parts.map((p) => String(p ?? '').trim()).filter(Boolean).join(' | ')

/**
 * "Approved Supplier & Vendor List" rows.
 * filters: party ('' | 'Supplier' | 'Vendor'), vendorType ('' | 'JOBWORK' |
 * 'SERVICE'; suppliers drop out when set), alertOnly (expired / expiring),
 * includeInactive, search (code, name, scope, certification).
 * jobWorkTypes: Map<vendorId, string[]> -- vendor scope falls back to these.
 * Sl no is renumbered after filtering. Suppliers first, then vendors, by name.
 */
export function approvedListRows(suppliers = [], vendors = [], { party = '', vendorType = '', alertOnly = false, includeInactive = false, search = '' } = {}, today, jobWorkTypes = new Map()) {
  const q = search.trim().toLowerCase()
  const byName = (a, b) => String(a.name).localeCompare(String(b.name))
  const rows = [
    ...[...suppliers].sort(byName).map((s) => ({ ...s, party: 'Supplier', type_label: '' })),
    ...[...vendors].sort(byName).map((v) => ({
      ...v,
      party: 'Vendor',
      type_label: VENDOR_TYPE_LABEL[v.vendor_type ?? 'JOBWORK'] ?? '',
      scope_of_approval: v.scope_of_approval || (jobWorkTypes.get(v.id) ?? []).join(', '),
    })),
  ]
  return rows
    .filter((r) => includeInactive || r.is_active !== false)
    .filter((r) => !party || r.party === party)
    .filter((r) => !vendorType || (r.party === 'Vendor' && (r.vendor_type ?? 'JOBWORK') === vendorType))
    .filter((r) => !alertOnly || isCertAlert(r.cert_expiry_date, today))
    .filter((r) => !q || [r.code, r.name, r.scope_of_approval, r.certification].some((v) => String(v ?? '').toLowerCase().includes(q)))
    .map((r, i) => {
      const cert_status = certStatus(r.cert_expiry_date, today)
      return {
        ...r,
        key: `${r.party}-${r.id}`,
        sl_no: i + 1,
        name_text: joinText(r.name, r.code),
        party_text: r.type_label ? `${r.party} (${r.type_label})` : r.party,
        address_phone: joinText(r.address, r.mobile_no),
        cert_text: r.certification ? (r.cert_expiry_date ? `${r.certification} (valid till ${r.cert_expiry_date})` : r.certification) : '',
        cert_status,
        cert_flag: cert_status === 'Expired' || cert_status === 'Expiring' ? cert_status : '',
      }
    })
}

export const APPROVED_LIST_COLUMNS = [
  { key: 'sl_no', label: 'Sl No' },
  { key: 'name_text', label: 'Name of Supplier / Vendor' },
  { key: 'party_text', label: 'Supplier / Vendor' },
  { key: 'address_phone', label: 'Address / Phone' },
  { key: 'scope_of_approval', label: 'Scope of Approval' },
  { key: 'basis_of_approval', label: 'Basis of Approval' },
  { key: 'cert_text', label: 'Certification & Expiry' },
  { key: 'cert_flag', label: 'Cert Alert' },
  { key: 'evaluation_status', label: 'Evaluation Status' },
]

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch])

/** Print-ready HTML in the client's layout, with the document number block. */
export function approvedListHtml(rows, doc) {
  const cols = APPROVED_LIST_COLUMNS
  const body = rows.length
    ? rows.map((r) => `<tr${r.cert_flag ? ` class="${r.cert_flag === 'Expired' ? 'exp' : 'soon'}"` : ''}>${cols.map((c) => `<td>${esc(r[c.key])}</td>`).join('')}</tr>`).join('')
    : `<tr><td colspan="${cols.length}">No suppliers or vendors match the filters.</td></tr>`
  return `<!DOCTYPE html><html><head><title>${esc(doc.title)}</title>
<style>
body{font-family:Arial,sans-serif;padding:20px;color:#0f172a}
.top{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:10px}
h1{font-size:16px;margin:0}
.doc{border:1px solid #64748b;font-size:11px;border-collapse:collapse}.doc td{border:1px solid #64748b;padding:3px 8px}
table.list{width:100%;border-collapse:collapse;font-size:11px}
.list th,.list td{border:1px solid #64748b;padding:4px 6px;text-align:left;vertical-align:top}
.list th{background:#eef2f7}
tr.exp td{background:#fee2e2}tr.soon td{background:#fef3c7}
</style></head><body>
<div class="top"><h1>${esc(doc.title)}</h1>
<table class="doc"><tr><td>Doc No</td><td>${esc(doc.docNo)}</td></tr><tr><td>Rev No</td><td>${esc(doc.revNo)}</td></tr><tr><td>Date</td><td>${esc(doc.date)}</td></tr></table></div>
<table class="list"><thead><tr>${cols.map((c) => `<th>${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table>
<script>window.onload=()=>window.print()</script>
</body></html>`
}
