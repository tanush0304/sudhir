import { masterApi } from './masterTable'

// "vendors master" (job-work vendors): id, code, name, address, contact, statutory and
// commercial columns (sql/014); process (old free text, kept, no longer edited).
export const vendorsApi = masterApi('vendors master', { order: 'code' })
