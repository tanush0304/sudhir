import { useCallback, useEffect, useState } from 'react'
import { Boxes, Ruler, Truck, Package, Plus, Trash2 } from 'lucide-react'
import MasterFormScreen from '../../components/MasterFormScreen'
import SearchableSelect from '../../components/SearchableSelect'
import { rawMaterialsApi, listRmSupplierLinks, setRmSupplierLinks } from '../../data/queries/rawMaterials'
import { suppliersApi } from '../../data/queries/suppliers'
import { productsApi } from '../../data/queries/products'
import { toOptions } from '../../utils/masterOptions'
import { RM_TYPES, RM_CATEGORIES, RM_SOURCES, UOMS, COLOUR_CODES, swatchColour, rawMaterialError, checkSupplierLinks } from '../stores/rmRules'

// Raw Material Master (sql/015): the demo's sections, labels and list
// columns, plus the client's colour code, Dia / A/F + inner dia (tubes) and
// min stock. No hard delete: Deactivate. Stock columns come from v_rm_stock.

const STATUS_COLUMN = { key: 'status', label: 'Status', type: 'status' }
const POSITIVE = { min: 0, minExclusive: true }
const NON_NEGATIVE = { min: 0 }
const fmt = (v) => (v === null || v === undefined || v === '' ? '' : Number(v).toLocaleString('en-IN', { maximumFractionDigits: 3 }))
const INPUT = 'w-full rounded border border-slate-300 px-2 py-1 text-xs disabled:bg-slate-50'

export const RM_EMPTY = {
  rm_code: '', name: '', grade: '', dia_mm: '', inner_dia_mm: '', category: '', rm_type: '', colour_code: '',
  length_m: '', width: '', thickness: '', uom: '', rm_source: '', opening_stock: '', min_stock: '',
  is_active: true,
}

export function ColourSwatch({ name }) {
  if (!name) return null
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden="true" className="inline-block h-3 w-3 rounded-sm border border-slate-300" style={{ backgroundColor: swatchColour(name) }} />
      {name}
    </span>
  )
}

export const RM_SECTIONS = [
  {
    icon: Boxes, title: '1. Material Details', subtitle: 'Core material identity', width: 'half',
    fields: [
      { key: 'rm_code', label: 'Raw Material Code', required: true, lockOnEdit: true },
      { key: 'name', label: 'Raw Material Name', required: true },
      { key: 'grade', label: 'Grade', type: 'addNew', options: [] },
      { key: 'category', label: 'Category', type: 'addNew', options: RM_CATEGORIES },
      { key: 'rm_type', label: 'Raw Material Type', type: 'addNew', options: RM_TYPES },
      { key: 'colour_code', label: 'Colour Code', type: 'addNew', options: COLOUR_CODES },
    ],
  },
  {
    icon: Ruler, title: '2. Dimensions', subtitle: 'Physical size and stock levels', width: 'half',
    fields: [
      { key: 'dia_mm', label: 'Dia / A/F (mm)', type: 'number', number: POSITIVE },
      { key: 'inner_dia_mm', label: 'Inner Dia (mm)', type: 'number', number: POSITIVE },
      { key: 'length_m', label: 'Length (mtrs)', type: 'number', number: POSITIVE },
      { key: 'width', label: 'Width', type: 'number', number: POSITIVE },
      { key: 'thickness', label: 'Thickness', type: 'number', number: POSITIVE },
      { key: 'uom', label: 'Unit of Measurement', required: true, type: 'addNew', options: UOMS },
      { key: 'rm_source', label: 'RM Source', type: 'select', options: RM_SOURCES },
      { key: 'opening_stock', label: 'Opening Stock', type: 'number', number: NON_NEGATIVE },
      { key: 'min_stock', label: 'Minimum Stock Quantity', type: 'number', number: NON_NEGATIVE },
    ],
  },
]

export const RM_LIST_COLUMNS = [
  { key: 'rm_code', label: 'RM Code' },
  { key: 'name', label: 'RM Name' },
  { key: 'grade', label: 'Grade' },
  { key: 'dia_mm', label: 'Dia / A/F (mm)' },
  { key: 'rm_type', label: 'Raw Material Type' },
  { key: 'colour_code', label: 'Colour Code', render: (r) => <ColourSwatch name={r.colour_code} /> },
  { key: 'uom', label: 'UoM' },
  { key: 'opening_stock', label: 'Opening Stock' },
  { key: 'received', label: 'Receipts' },
  { key: 'issued', label: 'Issued' },
  { key: 'balance', label: 'Closing Stock' },
  { key: 'min_stock', label: 'Minimum Stock Quantity' },
  { key: 'stock_status', label: 'Stock', type: 'status' },
  STATUS_COLUMN,
]

const emptyLink = () => ({ key: crypto.randomUUID(), supplier_id: '', price: '', lead_time_days: '' })

/** "3. Suppliers for this Material": supplier, price, lead time rows (saved with the main Save). */
function SuppliersEditor({ rows, setRows, readOnly, supplierOptions }) {
  const edit = (key, patch) => setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  return (
    <div data-field="suppliers" className="basis-full overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-slate-600">
            <th className="py-1 pr-2">Supplier</th>
            <th className="w-32 py-1 pr-2">Price</th>
            <th className="w-32 py-1 pr-2">Lead Time (days)</th>
            {!readOnly && <th className="w-10 py-1" />}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.key} className="border-t border-slate-100">
              <td className="py-1 pr-2">
                <SearchableSelect aria-label={`Supplier ${i + 1}`} options={supplierOptions} value={r.supplier_id} onChange={(e) => edit(r.key, { supplier_id: e.target.value })} disabled={readOnly} placeholder="Select supplier..." />
              </td>
              <td className="py-1 pr-2"><input aria-label={`Supplier ${i + 1} price`} type="number" min="0" className={INPUT} value={r.price ?? ''} onChange={(e) => edit(r.key, { price: e.target.value })} disabled={readOnly} /></td>
              <td className="py-1 pr-2"><input aria-label={`Supplier ${i + 1} lead time`} type="number" min="0" className={INPUT} value={r.lead_time_days ?? ''} onChange={(e) => edit(r.key, { lead_time_days: e.target.value })} disabled={readOnly} /></td>
              {!readOnly && (
                <td className="py-1">
                  <button type="button" aria-label={`Remove supplier ${i + 1}`} onClick={() => setRows(rows.filter((x) => x.key !== r.key))} className="rounded p-1.5 text-red-700 hover:bg-red-50"><Trash2 size={14} /></button>
                </td>
              )}
            </tr>
          ))}
          {rows.length === 0 && (
            <tr><td colSpan={4} className="py-2 text-slate-400">No suppliers linked yet.</td></tr>
          )}
        </tbody>
      </table>
      {!readOnly && (
        <button type="button" onClick={() => setRows([...rows, emptyLink()])} className="mt-2 inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50">
          <Plus size={12} /> Add supplier
        </button>
      )}
    </div>
  )
}

/** "4. Parts using this material": products whose raw material is this RM (read-only). */
function PartsUsing({ rmId, products, number }) {
  if (!rmId) return null
  const parts = products.filter((p) => p.raw_material_id === rmId)
  return (
    <section className="overflow-hidden rounded-md border border-gray-200 bg-white">
      <div className="flex items-center gap-2 border-b border-gray-200 bg-brandsky px-4 py-2">
        <Package size={14} className="text-brandnavy" />
        <h2 className="text-sm font-semibold text-brandnavy">{number}. Parts using this material</h2>
      </div>
      <table className="w-full text-xs">
        <thead><tr className="text-left text-slate-600"><th className="px-4 py-1.5">Part No</th><th className="px-4 py-1.5">Part Name</th><th className="px-4 py-1.5">Customer</th></tr></thead>
        <tbody>
          {parts.map((p) => (
            <tr key={p.id} className="border-t border-slate-100"><td className="px-4 py-1.5">{p.part_no}</td><td className="px-4 py-1.5">{p.name}</td><td className="px-4 py-1.5">{p.customer_label}</td></tr>
          ))}
          {parts.length === 0 && <tr><td colSpan={3} className="px-4 py-2 text-slate-400">No product uses this material (Product Master → Raw Material).</td></tr>}
        </tbody>
      </table>
    </section>
  )
}

const api = {
  ...rawMaterialsApi,
  list: async () =>
    (await rawMaterialsApi.list()).map((r) => ({
      ...r,
      opening_stock: r.opening_stock === null ? '' : r.opening_stock,
      received: fmt(r.received),
      issued: fmt(r.issued),
      balance: fmt(r.balance),
      stock_status: r.below_min ? 'Below minimum' : '',
    })),
}

export default function RawMaterialMaster({ common }) {
  const [suppliers, setSuppliers] = useState([])
  const [products, setProducts] = useState([])
  useEffect(() => {
    let live = true
    Promise.all([suppliersApi.list(), productsApi.list()])
      .then(([s, p]) => {
        if (!live) return
        setSuppliers(s)
        setProducts(p)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])

  const loadExtra = useCallback(async (row) => (await listRmSupplierLinks(row.id)).map((l) => ({ ...l, key: l.id, price: l.price ?? '', lead_time_days: l.lead_time_days ?? '' })), [])
  const saveExtra = useCallback(async (saved, rows) => {
    const { rows: payload } = checkSupplierLinks(rows ?? [])
    await setRmSupplierLinks(saved.id, payload ?? [])
  }, [])
  const validateExtra = useCallback((cleaned, ctx) => {
    const err = rawMaterialError(cleaned, ctx)
    if (err) return err
    const links = checkSupplierLinks(ctx.extra ?? [])
    return links.error ? { error: links.error, field: 'suppliers' } : null
  }, [])

  const activeSupplierOptions = (selected) => toOptions(suppliers.filter((s) => s.is_active !== false || selected.includes(s.id)), 'code')

  const sections = [
    ...RM_SECTIONS,
    {
      icon: Truck, title: '3. Suppliers for this Material', subtitle: 'Price and lead time per supplier', width: 'full',
      render: ({ extra, setExtra, readOnly }) => (
        <SuppliersEditor rows={extra ?? []} setRows={setExtra} readOnly={readOnly} supplierOptions={activeSupplierOptions((extra ?? []).map((r) => r.supplier_id))} />
      ),
    },
  ]

  return (
    <MasterFormScreen
      {...common}
      title="Raw Material Master"
      subtitle="Manage Raw Material Inventory  |  Track Type, Dimensions & Suppliers"
      recordType="raw material"
      codeField="rm_code"
      nameField="name"
      emptyForm={RM_EMPTY}
      sections={sections}
      emptyExtra={[]}
      loadExtra={loadExtra}
      saveExtra={saveExtra}
      validateExtra={validateExtra}
      listColumns={RM_LIST_COLUMNS}
      searchFields={['rm_code', 'name', 'grade', 'rm_type', 'colour_code', 'stock_status', 'status']}
      api={api}
      renderAfterSections={({ form, mode, nextNumber }) => (mode === 'new' ? null : <PartsUsing rmId={form.id} products={products} number={nextNumber} />)}
    />
  )
}
