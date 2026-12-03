import { masterApi } from './masterTable'

// "shifts master" (sql/007_shifts_manual_ops.sql): id, name, start_time, end_time, regular_hours, is_active
export const shiftsApi = masterApi('shifts master', { order: 'start_time' })
