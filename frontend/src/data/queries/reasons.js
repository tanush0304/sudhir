import { masterApi } from './masterTable'

// "reasons master": id, reason_type ('REJECTION' | 'DOWNTIME'), reason, is_active
export const REASON_TYPES = ['REJECTION', 'DOWNTIME']

export const reasonsApi = masterApi('reasons master', { order: 'reason' })
