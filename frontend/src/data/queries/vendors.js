import { masterApi } from './masterTable'

// "vendors master": id, code, name, address, contact, statutory and
// commercial columns (sql/014); process (old free text, kept, no longer edited);
// vendor_type JOBWORK / SERVICE + approval columns (sql/018).
export const vendorsApi = masterApi('vendors master', { order: 'code' })
