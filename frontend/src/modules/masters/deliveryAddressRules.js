// Customer delivery addresses ("customer delivery addresses", sql/014):
// many per customer, one default, deactivate instead of delete. Same rules
// as the DB checks: label required (<= 60, unique per customer ignoring
// case), pincode 6 digits, GSTIN pattern, a default must be active.

import { checkFormat } from '../../utils/masterValidation'

export const EMPTY_DELIVERY_ADDRESS = {
  label: '',
  address: '',
  city: '',
  state: '',
  pincode: '',
  country: '',
  gstin: '',
  is_default: false,
  is_active: true,
}

const TEXT_FIELDS = ['label', 'address', 'city', 'state', 'pincode', 'country', 'gstin']
const text = (v) => String(v ?? '').trim()

/** First problem as { field, error }, or null. `others` = the customer's
 * other addresses (for the duplicate-label check). */
export function deliveryAddressProblem(form, others = []) {
  const label = text(form.label)
  if (!label) return { field: 'label', error: 'Label is required.' }
  if (label.length > 60) return { field: 'label', error: "Label can't be longer than 60 characters." }
  if (others.some((a) => a.id !== form.id && text(a.label).toLowerCase() === label.toLowerCase())) {
    return { field: 'label', error: `${label} already exists for this customer.` }
  }
  const pin = checkFormat('pincode', form.pincode, 'Pincode')
  if (pin.error) return { field: 'pincode', error: pin.error }
  const gst = checkFormat('gstin', form.gstin, 'GSTIN')
  if (gst.error) return { field: 'gstin', error: gst.error }
  if (form.is_default && form.is_active === false) return { field: 'is_default', error: 'An inactive address cannot be the default.' }
  return null
}

/** Trimmed payload: blanks -> null, pincode digits only, GSTIN upper case. */
export function deliveryAddressPayload(form, customerId) {
  const out = { customer_id: customerId }
  for (const k of TEXT_FIELDS) out[k] = text(form[k]) || null
  if (out.pincode) out.pincode = checkFormat('pincode', out.pincode).value
  if (out.gstin) out.gstin = checkFormat('gstin', out.gstin).value
  out.is_active = form.is_active !== false
  out.is_default = Boolean(form.is_default) && out.is_active
  return out
}

/** Default first, then active, then by label. */
export function sortAddresses(rows = []) {
  return [...rows].sort((a, b) => Number(b.is_default) - Number(a.is_default) || Number(b.is_active) - Number(a.is_active) || text(a.label).localeCompare(text(b.label)))
}
