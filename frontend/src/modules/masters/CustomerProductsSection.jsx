import { Box } from 'lucide-react'
import FormSection from '../../components/FormSection'

/** Customer Master card "Products for this customer": read-only list of
 * Product Master rows linked to this customer (the link is set in Product
 * Master, not here). */
export default function CustomerProductsSection({ customerId, mode, products = [], number }) {
  const saved = mode !== 'new' && Boolean(customerId)
  const rows = saved ? products.filter((p) => p.customer_id === customerId) : []
  return (
    <FormSection icon={Box} title={`${number ? `${number}. ` : ''}Products for this customer`} subtitle="Linked in Product Master" columns={1}>
      <div className="basis-full text-xs" aria-label="Customer products">
        {!saved ? (
          <p className="text-slate-500">Save the customer first.</p>
        ) : rows.length === 0 ? (
          <p className="text-slate-500">No products linked to this customer.</p>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="text-left text-slate-600">
                <th className="py-1 pr-2">Part No</th>
                <th className="py-1 pr-2">Part Name</th>
                <th className="py-1 pr-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} className="border-t border-slate-100">
                  <td className="py-1 pr-2 font-medium">{p.part_no}</td>
                  <td className="py-1 pr-2">{p.name}</td>
                  <td className="py-1 pr-2">{p.is_active === false ? 'Inactive' : 'Active'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </FormSection>
  )
}
