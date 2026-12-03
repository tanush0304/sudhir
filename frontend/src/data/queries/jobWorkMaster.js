import { masterApi } from './masterTable'

// "job work master" (sql/005_job_work_master.sql): id, process, description, is_active
export const jobWorkMasterApi = masterApi('job work master', { order: 'process' })
