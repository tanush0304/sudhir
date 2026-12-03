// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import MasterFormScreen from './MasterFormScreen'

afterEach(() => cleanup())

const ROW = { id: 'u1', code: 'CUST-A', name: 'Customer A', gst_no: null, is_active: true, created_at: 'x' }

function renderScreen(props = {}) {
  const api = {
    list: vi.fn().mockResolvedValue([ROW]),
    create: vi.fn().mockResolvedValue({ ...ROW, id: 'u2' }),
    update: vi.fn().mockResolvedValue(ROW),
    deactivate: vi.fn().mockResolvedValue(),
  }
  render(
    <MasterFormScreen
      title="Customers"
      pkField="id"
      codeField="code"
      emptyForm={{ code: '', name: '', gst_no: '', is_active: true }}
      sections={[{ title: 'Details', fields: [{ key: 'code', label: 'Code', required: true }, { key: 'name', label: 'Name', required: true }, { key: 'gst_no', label: 'GST No' }] }]}
      listColumns={[{ key: 'code', label: 'Code' }]}
      searchFields={['code']}
      api={api}
      {...props}
    />
  )
  return api
}

const input = (label) => screen.getAllByText(label).map((el) => el.closest('label')?.querySelector('input')).find(Boolean)

describe('MasterFormScreen on uuid masters', () => {
  it('saves only form fields, blanks as null, never the id', async () => {
    const api = renderScreen()
    await screen.findAllByText('CUST-A')
    fireEvent.change(input('Code'), { target: { value: 'CUST-B' } })
    fireEvent.change(input('Name'), { target: { value: 'B' } })
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }))
    await waitFor(() => expect(api.create).toHaveBeenCalledWith({ code: 'CUST-B', name: 'B', gst_no: null }))
  })

  it('checks duplicates on the code field, not the uuid', async () => {
    const api = renderScreen()
    await screen.findAllByText('CUST-A')
    fireEvent.change(input('Code'), { target: { value: 'cust-a' } })
    fireEvent.change(input('Name'), { target: { value: 'Dup' } })
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }))
    expect(await screen.findByText('CUST-A already exists.')).toBeTruthy()
    expect(api.create).not.toHaveBeenCalled()
  })

  it('offers Deactivate instead of Delete', async () => {
    const api = renderScreen()
    fireEvent.click((await screen.findAllByText('CUST-A')).at(-1))
    fireEvent.click(screen.getByRole('button', { name: /Deactivate/ }))
    await waitFor(() => expect(api.deactivate).toHaveBeenCalledWith('u1', false))
    expect(screen.queryByRole('button', { name: /^Delete$/ })).toBeNull()
  })

  it('hides New / Save / Edit / Deactivate without write access', async () => {
    renderScreen({ canWrite: false })
    await screen.findAllByText('CUST-A')
    for (const name of [/^New$/, /^Save$/, /^Edit$/, /Deactivate/]) expect(screen.queryByRole('button', { name })).toBeNull()
  })

  it('shows a readable unique-violation message from the DB', async () => {
    const api = renderScreen()
    api.create.mockRejectedValue({ code: '23505', message: 'duplicate key value violates unique constraint "c"', details: 'Key (code)=(CUST-Z) already exists.' })
    await screen.findAllByText('CUST-A')
    fireEvent.change(input('Code'), { target: { value: 'CUST-Z' } })
    fireEvent.change(input('Name'), { target: { value: 'Z' } })
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }))
    expect(await screen.findByText('Code CUST-Z already exists.')).toBeTruthy()
  })
})
