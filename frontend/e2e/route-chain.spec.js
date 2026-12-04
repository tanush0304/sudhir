// End-to-end: one part through its whole route.
//   route: 1 MACHINE (CNC-06) -> 2 MANUAL Deburring -> 3 JOBWORK Plating -> final inspection
//
// Runs against the Supabase project the dev server is configured for and
// WRITES REAL ROWS (a new product, its route, a production entry, a manual
// entry, an outward DC, a receipt, an inspection) -- use a test project.
// Each run uses its own part no, DC no and a past entry date, so runs don't
// collide. Also creates (once) an employee "E2E Operator", and the operations
// "E2E Turning" and "Deburring" via "+ Add new" on the route (reused if they exist).
//
// Needs: an admin login in E2E_EMAIL / E2E_PASSWORD (see playwright.config.js),
// machine CNC-06, job-work process "Plating",
// at least one REJECTION reason and one vendor.
import { test, expect } from '@playwright/test'

const EMAIL = process.env.E2E_EMAIL
const PASSWORD = process.env.E2E_PASSWORD

const stamp = Date.now()
const tag = String(stamp).slice(-7)
const PART = `E2E-${tag}`
const DC = `E2E-DC-${tag}`
const EMPLOYEE = 'E2E Operator'
const MACHINE_OP = 'E2E Turning'
// A past date per run (one per minute, cycling over ~22 years from 2001) so the grids start empty.
const ENTRY_DATE = new Date(Date.UTC(2001, 0, 1) + (Math.floor(stamp / 60000) % 8000) * 86400000).toISOString().slice(0, 10)

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Pick `text` in a searchable dropdown (role=combobox) inside `scope`. */
async function pick(page, scope, label, text) {
  const box = scope.getByRole('combobox', { name: label, exact: true }).first()
  await box.click()
  await box.fill(text)
  await page.getByRole('listbox').getByRole('option', { name: new RegExp(esc(text)) }).first().click()
}

/** Pick the first option of a searchable dropdown (when any value will do). */
async function pickFirst(page, scope, label) {
  const box = scope.getByRole('combobox', { name: label, exact: true }).first()
  await box.click()
  await page.getByRole('listbox').getByRole('option').first().click()
}

/** Sidebar module, then its landing tile. */
async function open(page, module, tile) {
  await page.getByRole('button', { name: `Open ${module}`, exact: true }).first().click()
  await page.getByRole('button', { name: `Open ${tile}`, exact: true }).click()
}

/** Set the entry date and wait until that date's rows have loaded (the
 * day summary names the date only once loading is done) -- typing into the
 * grid before that gets wiped when the rows are replaced. */
async function setEntryDate(page, date) {
  await page.getByLabel('Entry date').fill(date)
  await expect(page.getByRole('region', { name: 'Day summary' })).toContainText(date)
}

/** Click "Save anyway" if a warning dialog shows up. */
async function confirmIfAsked(page) {
  const dialog = page.getByRole('dialog')
  try {
    await dialog.waitFor({ state: 'visible', timeout: 4000 })
  } catch {
    return
  }
  await dialog.getByRole('button', { name: 'Save anyway' }).click()
}

const field = (page, name) => page.locator(`[data-field="${name}"] input`).first()
const toolbarSave = (page) => page.getByRole('toolbar', { name: 'Record actions' }).getByRole('button', { name: 'Save', exact: true })
const toolbarNew = (page) => page.getByRole('toolbar', { name: 'Record actions' }).getByRole('button', { name: 'New', exact: true })
const listSearch = (page) => page.getByPlaceholder(/^Search/).last()

/** Masters record by name: create it when the list doesn't have it yet. */
async function ensureMaster(page, tile, name, fill) {
  await open(page, 'Masters', tile)
  await listSearch(page).fill(name)
  if ((await page.getByRole('cell', { name, exact: true }).count()) > 0) return
  await toolbarNew(page).click()
  await fill()
  await toolbarSave(page).click()
  await expect(page.getByRole('cell', { name, exact: true }).first()).toBeVisible()
}

/** Route step Operation via "+ Add new" (admin). The app finds or creates
 * the operation by name (a same-name row is reused), then picks it. */
async function addOperation(row, name) {
  await row.getByRole('button', { name: 'Add new operation', exact: true }).click()
  const input = row.getByLabel('New Operation', { exact: true })
  await input.fill(name)
  await input.press('Enter')
  await expect(input).toHaveCount(0)
  await expect(row.getByRole('combobox', { name: 'Operation', exact: true })).toHaveValue(new RegExp(esc(name)))
}

test.describe.configure({ mode: 'serial' })

test('route chain: machine -> manual -> job work -> final inspection', async ({ page }) => {
  test.skip(!EMAIL || !PASSWORD, 'Set E2E_EMAIL and E2E_PASSWORD (e.g. in frontend/.env.test).')

  await test.step('login', async () => {
    await page.goto('/')
    await page.locator('input[type="email"]').fill(EMAIL)
    await page.locator('input[type="password"]').fill(PASSWORD)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByRole('button', { name: 'Open Masters', exact: true }).first()).toBeVisible()
  })

  await test.step('masters this test needs', async () => {
    await ensureMaster(page, 'Employee Master', EMPLOYEE, async () => {
      await field(page, 'name').fill(EMPLOYEE)
      await field(page, 'code').fill('E2E-OP')
    })
    // Operations have no master screen any more: "E2E Turning" and
    // "Deburring" are created (or reused) via "+ Add new" in step 1 below.
  })

  await test.step('1. product with route: MACHINE (CNC-06) -> MANUAL Deburring -> JOBWORK Plating', async () => {
    await open(page, 'Masters', 'Product Master')
    await toolbarNew(page).click()
    await field(page, 'part_no').fill(PART)
    await field(page, 'name').fill(`E2E route part ${tag}`)
    await toolbarSave(page).click()
    const addStep = page.getByRole('button', { name: 'Add step' })
    await expect(addStep).toBeVisible()

    const steps = [
      { type: 'MACHINE', operation: MACHINE_OP, machine: 'CNC-06', addNew: true },
      { type: 'MANUAL', operation: 'Deburring', addNew: true },
      { type: 'JOBWORK', operation: 'Plating' },
    ]
    for (const s of steps) {
      await addStep.click()
      const row = page.locator('tr').filter({ has: page.getByLabel('Step type', { exact: true }) }).last()
      await row.getByLabel('Step type', { exact: true }).selectOption(s.type)
      if (s.addNew) await addOperation(row, s.operation)
      else await pick(page, row, 'Operation', s.operation)
      if (s.machine) await pick(page, row, 'Default Machine', s.machine)
      const save = row.getByRole('button', { name: 'Save step' })
      await save.click()
      await expect(save).toBeDisabled()
    }
    await expect(page.getByLabel('Step No', { exact: true })).toHaveCount(3)
  })

  await test.step('2. Production Data Entry: step 1, produced 1000, rejected 10', async () => {
    await open(page, 'Production', 'Production Data Entry')
    await setEntryDate(page, ENTRY_DATE)
    const row = page.locator('tbody tr').filter({ hasText: 'CNC-06' }).first()
    await pick(page, row, 'Product', PART)
    await expect(row.getByLabel('Step', { exact: true })).toHaveValue('1')
    await row.getByLabel('Produced', { exact: true }).fill('1000')
    await row.getByLabel('Rejected', { exact: true }).fill('10')
    await pickFirst(page, row, 'Rejection reason')
    await page.getByRole('button', { name: /Save all/ }).click()
    await confirmIfAsked(page) // "product differs from the machine's default"
    await expect(page.getByText(/1 row\(s\) saved/)).toBeVisible()
  })

  await test.step('3. Manual Operations: step 2, 800 done saves; 1200 warns', async () => {
    await open(page, 'Production', 'Manual Operations')
    await setEntryDate(page, ENTRY_DATE)
    const row = page.locator('tbody tr').first()
    await pick(page, row, 'Employee', EMPLOYEE)
    await pick(page, row, 'Part No', PART)
    await pick(page, row, 'Operation', 'Deburring')
    await expect(row.getByLabel('Step', { exact: true })).toHaveValue('2')
    await row.getByLabel('Qty done', { exact: true }).fill('800')
    await page.getByRole('button', { name: /Save all/ }).click()
    await expect(page.getByText(/1 row\(s\) saved/)).toBeVisible()

    await row.getByLabel('Qty done', { exact: true }).fill('1200')
    await page.getByRole('button', { name: /Save all/ }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('Qty done at step 2 (1200) is more than available at that step (990)')
    await dialog.getByRole('button', { name: 'Go back' }).click()
    await row.getByLabel('Qty done', { exact: true }).fill('800') // leave the saved 800 as it is
  })

  await test.step('4. Jobwork Despatch, step 3: available 800, send 800', async () => {
    await open(page, 'Jobwork', 'Despatch')
    await toolbarNew(page).click()
    await field(page, 'dc_no').fill(DC)
    await pick(page, page, 'Product', PART)
    await expect(page.locator('[data-field="step_no"] [role="combobox"]')).toHaveValue(/^3 – Plating/)
    await expect(page.locator('label', { hasText: 'Available to send' })).toContainText('800')
    if (!(await page.locator('[data-field="vendor_id"] [role="combobox"]').inputValue())) await pickFirst(page, page, 'Vendor')
    await field(page, 'qty').fill('800')
    await toolbarSave(page).click()
    await confirmIfAsked(page)
    await expect(page.getByText(`DC ${DC} saved.`)).toBeVisible()
  })

  await test.step('5. Receipt: over-receipt blocked; 790 received + 10 rejects saves', async () => {
    await open(page, 'Jobwork', 'Receipt')
    await toolbarNew(page).click()
    await pick(page, page, 'Outward DC', DC)
    await field(page, 'received_qty').fill('800')
    await field(page, 'vendor_reject_qty').fill('10')
    await toolbarSave(page).click()
    await expect(page.getByText('Received + rejects (810) is more than pending at the vendor (800).')).toBeVisible()

    await page.getByRole('alert').getByRole('button', { name: 'Dismiss' }).click()
    await field(page, 'received_qty').fill('790')
    // if this fails, the new qty never reached the form (the save below would re-check 800 + 10)
    await expect(field(page, 'received_qty')).toHaveValue('790')
    await toolbarSave(page).click()
    await expect(page.getByText(`Receipt against DC ${DC} saved.`)).toBeVisible()
  })

  await test.step('6. Final Inspection: available 790, inspect 790; a second one is blocked', async () => {
    await open(page, 'Quality', 'Final Inspection')
    await pick(page, page, 'Product', PART)
    const receipt = page.getByRole('combobox', { name: 'Inward receipt', exact: true })
    await receipt.click()
    const option = page.getByRole('listbox').getByRole('option', { name: new RegExp(esc(DC)) })
    await expect(option).toContainText('(available 790)')
    await option.click()
    await expect(page.locator('label', { hasText: 'Available to inspect' })).toContainText('790')
    await page.getByLabel('Inspected qty', { exact: true }).fill('790')
    await page.getByLabel('OK qty', { exact: true }).fill('790')
    await toolbarSave(page).click()
    await expect(page.getByText(/Inspection of 790 .* saved\./)).toBeVisible()

    // nothing left on that receipt: it no longer appears, and saving is refused
    await pick(page, page, 'Product', PART)
    await expect(receipt).toHaveAttribute('placeholder', 'No receipt with qty left to inspect')
    await page.getByLabel('Inspected qty', { exact: true }).fill('1')
    await page.getByLabel('OK qty', { exact: true }).fill('1')
    await toolbarSave(page).click()
    await expect(page.getByText('Pick the inward receipt being inspected.')).toBeVisible()
  })

  await test.step('7. Route: step 1 is in use -- move and delete are blocked', async () => {
    await open(page, 'Masters', 'Product Master')
    await listSearch(page).fill(PART)
    await page.getByRole('cell', { name: PART, exact: true }).click()
    await expect(page.getByText('in use').first()).toBeVisible()

    await page.getByRole('button', { name: 'Move step down' }).first().click()
    await expect(page.getByText(/Step 1 already has production \/ manual entries or DCs and can't move/)).toBeVisible()

    await page.getByRole('button', { name: 'Remove step' }).first().click()
    await expect(page.getByText(/Step 1 already has production \/ manual entries or DCs and can't be removed/)).toBeVisible()
  })
})
