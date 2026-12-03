import { useEffect, useState } from 'react'
import { FileSpreadsheet } from 'lucide-react'
import MasterFormScreen from '../../components/MasterFormScreen'
import { customerSchedulesApi } from '../../data/queries/customerSchedules'
import { customersApi } from '../../data/queries/customers'
import { productsApi } from '../../data/queries/products'
import { canWrite as canWriteModule } from '../../utils/constants'
import { toOptions } from '../../utils/masterOptions'
import { duplicateSchedule, productsForCustomer, filterSchedules } from './poSummaryRules'
import ScheduleFilters from './ScheduleFilters'

const LIST_COLUMNS = [
  { key: 'month_label', label: 'Month' },
  { key: 'customer_label', label: 'Customer' },
  { key: 'product_label', label: 'Product' },
  { key: 'po_no', label: 'PO No' },
  { key: 'scheduled_qty', label: 'Scheduled Qty' },
]

/** Customer Orders > Customer PO / Schedule ("customer schedules"). */
export default function CustomerScheduleScreen({ role }) {
  const canWrite = canWriteModule('customer-order', role)
  const [customers, setCustomers] = useState([])
  const [products, setProducts] = useState([])
  const [filters, setFilters] = useState({ customerId: '', month: '' })

  useEffect(() => {
    let cancelled = false
    Promise.all([customersApi.list(), productsApi.list()])
      .then(([c, p]) => {
        if (cancelled) return
        setCustomers(c)
        setProducts(p)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  const customerOptions = toOptions(customers, 'code')

  return (
    <MasterFormScreen
      title="Customer PO / Schedule"
      subtitle={canWrite ? 'Monthly scheduled qty per customer and part' : 'Read-only access'}
      pkField="id"
      codeField={null}
      canWrite={canWrite}
      recordType="schedule"
      nameField="po_no"
      exportFilename="customer_schedules.csv"
      emptyForm={{ customer_id: '', product_id: '', po_no: '', month: '', scheduled_qty: '' }}
      sections={[
        {
          icon: FileSpreadsheet,
          title: '1. Schedule',
          subtitle: 'One row per customer + part + month',
          width: 'full',
          columns: 3,
          fields: [
            { key: 'customer_id', label: 'Customer', required: true, type: 'searchSelect', options: customerOptions },
            {
              key: 'product_id',
              label: "Product (this customer's parts)",
              required: true,
              type: 'searchSelect',
              options: (form) => toOptions(productsForCustomer(products, form.customer_id, form.product_id), 'part_no'),
            },
            { key: 'po_no', label: 'PO No' },
            { key: 'month', label: 'Month', required: true, type: 'month' },
            { key: 'scheduled_qty', label: 'Scheduled Qty', required: true, type: 'number', number: { integer: true, min: 0 } },
          ],
        },
      ]}
      validateExtra={(cleaned, { records }) => {
        if (!productsForCustomer(products, cleaned.customer_id, cleaned.product_id).some((p) => p.id === cleaned.product_id)) {
          return { error: 'Pick one of this customer’s products.', field: 'product_id' }
        }
        if (duplicateSchedule(cleaned, records)) {
          return { error: 'This customer already has a schedule for this product and month -- edit that one instead.', field: 'month' }
        }
        return null
      }}
      filterRecords={(rows) => filterSchedules(rows, filters)}
      listFilters={<ScheduleFilters filters={filters} onChange={setFilters} customerOptions={customerOptions} />}
      listColumns={LIST_COLUMNS}
      searchFields={['customer_label', 'product_label', 'po_no', 'month_label']}
      api={customerSchedulesApi}
    />
  )
}
