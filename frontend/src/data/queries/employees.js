import { masterApi } from './masterTable'

// "employees master" (operators, names only, no login): id, name, code, is_active
export const employeesApi = masterApi('employees master', { order: 'name' })
