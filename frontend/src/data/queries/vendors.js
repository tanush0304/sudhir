import { masterApi } from './masterTable'

// "vendors master" (job-work vendors): id, name, process, gst_no, address, is_active
export const vendorsApi = masterApi('vendors master', { order: 'name' })
