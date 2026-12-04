// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import SelectAddNew from './SelectAddNew'

afterEach(cleanup)
const opts = [{ value: 'Turning', label: 'Turning' }]

describe('SelectAddNew', () => {
  it('without onAdd it is pick-existing only (no add button)', () => {
    render(<SelectAddNew aria-label="Operation" options={opts} value="" onChange={() => {}} />)
    expect(screen.queryByRole('button', { name: 'Add new operation' })).toBeNull()
  })

  it('hides add-new when disabled', () => {
    render(<SelectAddNew aria-label="Operation" options={opts} value="" onChange={() => {}} onAdd={vi.fn()} disabled />)
    expect(screen.queryByRole('button', { name: 'Add new operation' })).toBeNull()
  })

  it('typing a new name calls onAdd with the cleaned name', async () => {
    const onAdd = vi.fn().mockResolvedValue()
    render(<SelectAddNew aria-label="Operation" options={opts} value="" onChange={() => {}} onAdd={onAdd} />)
    fireEvent.click(screen.getByRole('button', { name: 'Add new operation' }))
    fireEvent.change(screen.getByLabelText('New Operation'), { target: { value: '  Deburr   by hand ' } })
    fireEvent.keyDown(screen.getByLabelText('New Operation'), { key: 'Enter' })
    await waitFor(() => expect(onAdd).toHaveBeenCalledWith('Deburr by hand'))
    await waitFor(() => expect(screen.queryByLabelText('New Operation')).toBeNull())
  })

  it('shows the error and stays open when adding fails', async () => {
    const onAdd = vi.fn().mockRejectedValue(new Error('permission denied'))
    render(<SelectAddNew aria-label="Operation" options={opts} value="" onChange={() => {}} onAdd={onAdd} />)
    fireEvent.click(screen.getByRole('button', { name: 'Add new operation' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(screen.getByRole('alert').textContent).toMatch(/Enter a name/)
    fireEvent.change(screen.getByLabelText('New Operation'), { target: { value: 'X' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/permission denied/))
    expect(screen.getByLabelText('New Operation')).toBeTruthy()
  })
})
