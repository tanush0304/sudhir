import { masterApi } from './masterTable'

// "customers master": id, code, name, gst_no, address, is_active
export const customersApi = masterApi('customers master', { order: 'code' })
