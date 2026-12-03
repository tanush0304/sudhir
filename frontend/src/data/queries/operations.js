import { masterApi } from './masterTable'

// "operations master" (sql/007_shifts_manual_ops.sql): id, name, description, is_active
export const operationsApi = masterApi('operations master', { order: 'name' })
