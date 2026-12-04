import { useEffect, useState } from 'react'
import PageHeader from './PageHeader'
import ActionToolbar from './ActionToolbar'
import FormSection, { Field, TextInput, SelectInput, AutoFillBox } from './FormSection'
import RecordsList from './RecordsList'
import SearchableSelect from './SearchableSelect'
import TimeInput12 from './TimeInput12'
import SelectWithAddNew, { mergeOptions } from './SelectWithAddNew'
import { exportToCsv, exportToPdf } from '../utils/exportUtils'
import { withTypedFields, typedKeysFromFields, validatePhone, validateNumber } from '../utils/numericFields'
import { trimTextFields, requiredMissing, codeTooLong, duplicateCodeError, checkFormat } from '../utils/masterValidation'
import Banner from './Banner'
import { FieldErrorProvider, useFieldError } from './FieldError'
import { useDeleteConfirm, labelOf } from './ConfirmDialog'
import { dbErrorMessage } from '../utils/dbErrors'

// A section's width reflects how much content it holds, not a fixed column
// split -- a short section (few fields) can sit narrower next to a taller
// one in the same row instead of stretching to fill an equal third. Some
// sections (an address block, say) are wide enough to want the full row to
// themselves. flex-wrap + items-start (not CSS grid) means each card still
// sizes to its own content height even when sharing a row.
// Section spans on a 6-column grid (CARD_GRID): cards sharing a row get the
// same height and their edges line up with full-width cards.
const WIDTH_CLASS = {
  narrow: 'lg:col-span-2',
  half: 'lg:col-span-3',
  wide: 'lg:col-span-4',
  full: 'lg:col-span-6',
}

/**
 * Generic New/Save/Edit/Delete/Clear master-data screen, config-driven so
 * every master table reuses the same shell instead of re-implementing it.
 *
 * api: { list, create, update(pk, payload), remove(pk) }
 * sections: [{ icon, title, columns, width, fields: [{ key, label, required, type, options, colSpan }] }]
 *   width: 'narrow' | 'half' (default) | 'wide' | 'full' -- pick based on
 *   the section's own field count/content, not to force an equal grid.
 * listColumns: RecordsList column config
 * searchFields: form fields the toolbar search box matches against (client-side)
 * codeField: the user-typed unique code checked for length/duplicates on New
 *   (defaults to pkField; pass null when there is none, e.g. a uuid pk).
 * canWrite: false hides New/Save/Edit/Delete -- read-only list + view.
 * allowCreate: false hides New (rows created elsewhere, e.g. "app users").
 * api.deactivate(pk, isActive): when given (and no api.remove), the Delete
 *   button becomes Deactivate / Reactivate on form.is_active -- no hard delete.
 * Field extras: type 'searchSelect' (SearchableSelect), type 'month' (month
 *   picker; stored as the first day, YYYY-MM-01), type 'display' with
 *   value(form) (an auto-filled box, e.g. the picked product's name; never
 *   saved), readOnly (shown, never
 *   edited or saved), options as a function (form) => options (e.g. products
 *   of the picked customer). Only section field keys (minus readOnly) are saved.
 * Field format: 'gstin' | 'pan' | 'pincode' | 'email' | 'ifsc' -- checked
 *   (and normalized, e.g. upper-cased) only when not blank.
 * Field lockOnEdit: editable on New only (e.g. the code).
 * Section render({ extra, setExtra, readOnly, form, mode }) instead of
 *   fields: a custom card body (e.g. a multi-select of a link table).
 * Extra state for such sections: emptyExtra, loadExtra(row) -> Promise<extra>
 *   (on row click), saveExtra(savedRow, extra) (after the row's own save,
 *   before the list reloads).
 * validateExtra(cleaned, { mode, records, extra }): extra check after the
 *   built-in ones -> { error, field } or null (extra = the sections' extra
 *   state, so link rows are checked before anything is saved).
 * saveWarnings(cleaned, { mode, records, extra }) -> string[]: shown in a
 *   "Save anyway" dialog after the checks pass; empty = save straight away.
 * beforeDeactivate(form) -> { error } (refused) | { confirm } (dialog text
 *   before Deactivate) | null. Not called for Reactivate.
 * initialForm / initialExtra: the state a freshly mounted screen starts in
 *   (e.g. a new employee pre-filled from a login); New / Clear still use
 *   emptyForm / emptyExtra.
 * filterRecords(rows) + listFilters (node): extra list filters, shown above the
 *   list; also applied to the Excel / PDF export.
 */
export default function MasterFormScreen({
  title,
  subtitle,
  pkField,
  emptyForm,
  sections,
  listColumns,
  searchFields,
  api,
  exportFilename,
  recordType = 'record',
  nameField,
  codeField,
  validateExtra,
  saveWarnings,
  beforeDeactivate,
  filterRecords,
  listFilters,
  canWrite = true,
  allowCreate = true,
  emptyExtra = null,
  initialForm,
  initialExtra,
  loadExtra,
  saveExtra,
  renderAfterSections, // optional ({ form, mode, nextNumber }) => extra card(s) under the sections (own save); nextNumber = sections.length + 1
}) {
  const [records, setRecords] = useState([])
  const del = useDeleteConfirm()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [listSearch, setListSearch] = useState('')
  const [form, setForm] = useState(emptyForm)
  const [mode, setMode] = useState('new') // 'new' | 'edit' | 'view'
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(null)
  const [extra, setExtra] = useState(emptyExtra)
  const fieldError = useFieldError(saveError, setSaveError)

  useEffect(() => {
    setForm(initialForm ?? emptyForm)
    setExtra(initialExtra ?? emptyExtra)
    setMode('new')
    refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title])

  async function refresh() {
    setLoading(true)
    setError(null)
    try {
      setRecords(await api.list())
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  function handleField(key) {
    return (e) => setForm((f) => ({ ...f, [key]: e.target.value }))
  }

  function handleNew() {
    setForm(emptyForm)
    setExtra(emptyExtra)
    setMode('new')
    setSaveError(null)
  }

  function handleClear() {
    setForm(emptyForm)
    setExtra(emptyExtra)
    setMode('new')
    setSaveError(null)
  }

  function handleRowClick(row) {
    setForm({ ...emptyForm, ...row })
    setMode('view')
    setSaveError(null)
    if (loadExtra) {
      setExtra(emptyExtra)
      loadExtra(row)
        .then((x) => setExtra(x))
        .catch((e) => setSaveError(dbErrorMessage(e)))
    }
  }

  function handleEdit() {
    if (!form[pkField]) return
    setMode('edit')
  }

  // Checks run on the trimmed form before any DB call. Returns
  // { error } or { cleaned } (trimmed, mobiles reduced to 10 digits).
  function validate(fields) {
    const cleaned = trimTextFields(form)
    const missing = requiredMissing(fields, cleaned)
    if (missing) return { error: `${missing.label} is required.`, field: missing.key }
    const codeKey = codeField === undefined ? pkField : codeField
    const codeLabel = fields.find((f) => f.key === codeKey)?.label ?? 'Code'
    if (codeKey && mode === 'new') {
      const err = codeTooLong(cleaned[codeKey], codeLabel) ?? duplicateCodeError(cleaned[codeKey], records.map((r) => r[codeKey]))
      if (err) return { error: err, field: codeKey }
    }
    for (const f of fields) {
      if (f.mobile) {
        const { value, error } = validatePhone(cleaned[f.key], { label: f.label, required: f.required })
        if (error) return { error, field: f.key }
        cleaned[f.key] = value
      }
      if (f.format) {
        const { value, error } = checkFormat(f.format, cleaned[f.key], f.label)
        if (error) return { error, field: f.key }
        cleaned[f.key] = value
      }
      if (f.number) {
        const error = validateNumber(cleaned[f.key], { label: f.label, required: f.required, ...f.number })
        if (error) return { error, field: f.key }
      }
    }
    const more = validateExtra?.(cleaned, { mode, records, extra })
    if (more?.error) return more
    return { cleaned }
  }

  async function handleSave() {
    const fields = sections.flatMap((s) => s.fields ?? [])
    const { error, field, cleaned } = validate(fields)
    if (error) {
      fieldError.fail(field, error)
      return
    }
    const warnings = saveWarnings?.(cleaned, { mode, records, extra }) ?? []
    if (warnings.length) {
      del.ask(recordType, '', () => saveCleaned(fields, cleaned), {
        title: 'Please check',
        body: <span className="block space-y-1">{warnings.map((w) => <span key={w} className="block">{w}</span>)}</span>,
        confirmText: 'Save anyway',
      })
      return
    }
    await saveCleaned(fields, cleaned)
  }

  async function saveCleaned(fields, cleaned) {
    setForm(cleaned)
    setSaving(true)
    setSaveError(null)
    try {
      // Blank optional number / date / true-false fields go to the DB as
      // null -- "" is rejected for numeric, date and boolean columns.
      // Only the form's own (editable) fields go to the DB -- never the pk,
      // timestamps or joined display columns from the list query.
      const editable = fields.filter((f) => !f.readOnly && f.type !== 'display')
      const picked = Object.fromEntries(editable.map((f) => [f.key, cleaned[f.key]]))
      const typed = withTypedFields(picked, typedKeysFromFields(editable))
      // Blank optional values -> null: "" is not a valid uuid/date, and two ""
      // would collide on a unique column (e.g. an optional employee code).
      const payload = Object.fromEntries(Object.entries(typed).map(([k, v]) => [k, v === '' ? null : v]))
      let saved
      if (mode === 'edit') {
        saved = await api.update(form[pkField], payload)
      } else {
        saved = await api.create(payload)
      }
      if (saveExtra) await saveExtra(saved && typeof saved === 'object' ? saved : { ...payload, [pkField]: form[pkField] }, extra)
      await refresh()
      if (saved && typeof saved === 'object') setForm({ ...emptyForm, ...saved })
      setMode('view')
    } catch (e) {
      setSaveError(dbErrorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  function handleDelete() {
    if (!form[pkField]) return
    del.ask(recordType, labelOf(form[pkField], nameField ? form[nameField] : ''), async () => {
      setSaving(true)
      setSaveError(null)
      try {
        await api.remove(form[pkField])
        await refresh()
        handleClear()
      } catch (e) {
        setSaveError(dbErrorMessage(e))
      } finally {
        setSaving(false)
      }
    })
  }

  // Soft delete: flips is_active. Reversible, so no confirm dialog.
  function handleToggleActive() {
    if (!form[pkField]) return
    const next = form.is_active === false
    const check = next ? null : beforeDeactivate?.(form)
    if (check?.error) {
      setSaveError(check.error)
      return
    }
    if (check?.confirm) {
      del.ask(recordType, labelOf(form[pkField], nameField ? form[nameField] : ''), () => setActive(next), { title: `Deactivate ${recordType}?`, body: check.confirm, confirmText: 'Deactivate' })
      return
    }
    return setActive(next)
  }

  async function setActive(next) {
    setSaving(true)
    setSaveError(null)
    try {
      await api.deactivate(form[pkField], next)
      await refresh()
      setForm((f) => ({ ...f, is_active: next }))
      setMode('view')
    } catch (e) {
      setSaveError(dbErrorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  const softDelete = Boolean(api.deactivate) && !api.remove

  function handleExportExcel() {
    exportToCsv(listColumns, filteredRecords, exportFilename ?? 'export.csv')
  }

  function handleExportPdf() {
    exportToPdf(listColumns, filteredRecords, title, exportFilename ?? 'export')
  }

  const filteredRecords = (filterRecords ? filterRecords(records) : records).filter((r) => {
    if (!listSearch) return true
    const q = listSearch.toLowerCase()
    return searchFields.some((key) => String(r[key] ?? '').toLowerCase().includes(q))
  })

  const readOnly = mode === 'view'
  const pkLocked = mode !== 'new'

  return (
    <FieldErrorProvider value={fieldError}>
    <div className="flex-1 flex flex-col min-w-0 min-h-0">
      {del.dialog}
      <PageHeader title={title} subtitle={subtitle} />
      <ActionToolbar
        showCrudButtons={canWrite}
        showNew={allowCreate}
        showDelete={softDelete || Boolean(api.remove)}
        deleteLabel={softDelete ? (form.is_active === false ? 'Reactivate' : 'Deactivate') : 'Delete'}
        onNew={handleNew}
        onSave={handleSave}
        onEdit={handleEdit}
        onDelete={softDelete ? handleToggleActive : handleDelete}
        onClear={handleClear}
        canSave={!readOnly && !saving && (allowCreate || mode === 'edit')}
        canEdit={mode === 'view'}
        canDelete={mode !== 'new' && !saving}
        onExportExcel={handleExportExcel}
        onExportPdf={handleExportPdf}
      />

      <div className="flex-1 overflow-y-auto min-h-0 p-2 space-y-1.5 bg-page">
        <Banner tone="error" message={saveError} onClose={() => setSaveError(null)} />

        <div className="grid grid-cols-1 items-stretch gap-3 lg:grid-cols-6 [&>div>section]:h-full">
          {sections.map((section) => (
            <div key={section.title} className={WIDTH_CLASS[section.width ?? 'half']}>
            <FormSection
              icon={section.icon}
              title={section.title}
              subtitle={section.subtitle}
              columns={section.columns ?? 2}
            >
              {section.render?.({ extra, setExtra, readOnly: readOnly || !canWrite, form, mode })}
              {(section.fields ?? []).map((f) => ({ ...f, options: typeof f.options === 'function' ? f.options(form) : f.options })).map((f) => (
                <Field key={f.key} name={f.key} label={f.label} required={f.required} width={f.width ?? (f.colSpan ? 'long' : 'medium')} className={f.fullWidth ? 'basis-full' : ''}>
                  {f.type === 'display' ? (
                    <AutoFillBox value={f.value?.(form)} unit={f.unit} />
                  ) : f.type === 'searchSelect' ? (
                    <SearchableSelect
                      value={form[f.key] ?? ''}
                      onChange={handleField(f.key)}
                      disabled={readOnly || f.readOnly || !canWrite || (f.lockOnEdit && pkLocked)}
                      options={f.options}
                    />
                  ) : f.type === 'select' ? (
                    <SelectInput
                      value={form[f.key] ?? ''}
                      onChange={handleField(f.key)}
                      disabled={readOnly || f.readOnly || !canWrite || (f.lockOnEdit && pkLocked)}
                      options={f.options}
                    />
                  ) : f.type === 'addNew' ? (
                    // Built-ins (f.options) + every value already saved in this column.
                    <SelectWithAddNew
                      value={form[f.key] ?? ''}
                      onChange={handleField(f.key)}
                      disabled={readOnly || f.readOnly || !canWrite || (f.lockOnEdit && pkLocked)}
                      options={mergeOptions(f.options ?? [], records.map((r) => r[f.key]))}
                    />
                  ) : f.type === 'month' ? (
                    <TextInput
                      type="month"
                      value={String(form[f.key] ?? '').slice(0, 7)}
                      onChange={(e) => setForm((prev) => ({ ...prev, [f.key]: e.target.value ? `${e.target.value}-01` : '' }))}
                      disabled={readOnly || f.readOnly || !canWrite || (f.lockOnEdit && pkLocked)}
                    />
                  ) : f.type === 'time12' ? (
                    <TimeInput12
                      value={form[f.key] ?? ''}
                      onChange={handleField(f.key)}
                      disabled={readOnly || f.readOnly || !canWrite || (f.lockOnEdit && pkLocked)}
                    />
                  ) : (
                    <TextInput
                      type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : f.type === 'time' ? 'time' : f.type === 'email' ? 'email' : 'text'}
                      value={form[f.key] ?? ''}
                      onChange={handleField(f.key)}
                      disabled={readOnly || f.readOnly || !canWrite || (f.lockOnEdit && pkLocked)}
                    />
                  )}
                </Field>
              ))}
            </FormSection>
            </div>
          ))}
        </div>

        {renderAfterSections?.({ form, mode, canWrite, nextNumber: sections.length + 1 })}

        {listFilters}
        <RecordsList
          title={`${title} List`}
          columns={listColumns}
          rows={filteredRecords}
          loading={loading}
          error={error}
          rowKey={pkField}
          selectedKey={form[pkField]}
          onRowClick={handleRowClick}
          searchValue={listSearch}
          onSearchChange={setListSearch}
        />
      </div>
    </div>
    </FieldErrorProvider>
  )
}
