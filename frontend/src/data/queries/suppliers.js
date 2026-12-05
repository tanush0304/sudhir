import { masterApi } from './masterTable'

// "suppliers master" (sql/014_masters_parity.sql): raw-material suppliers.
// id, code, name, address, contact_person, mobile_no, email, alt_contact_no,
// gst_no, pan_no, udyam_no, gst_category, tds_applicable, payment_terms,
// credit_period, bank_account_no, bank_name, ifsc_code, is_active; approval
// columns (sql/018): scope_of_approval, basis_of_approval, certification,
// cert_expiry_date, evaluation_status
export const suppliersApi = masterApi('suppliers master', { order: 'code' })
