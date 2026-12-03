// "Available at step N" along a product's route ("product route steps",
// sql/009_product_route.sql). Pure: callers pass the rows (and leave out
// the rows being edited, so they don't count against themselves).
//
// Each step consumes pieces and puts out good pieces:
//   MACHINE  consumes Σ produced_qty,   good out = Σ (produced - rejected)      production logs at that step
//   MANUAL   consumes Σ qty_done,       good out = Σ (qty_done - rejected)      manual operation logs at that step
//   JOBWORK  consumes Σ DC qty sent,    good out = Σ received_qty (goodReturned) receipts of DCs at that step
//
// available(step) = good out of the previous route step - consumed at step.
// First step: MACHINE starts from raw material -> no limit (null). A first
// JOBWORK / MANUAL step takes "pre-route" production instead (production
// logs with no step, saved before routes existed).
//
// Logs with no step_no (saved before 009): production logs count as the
// FIRST step when it is MACHINE, else as pre-route production; manual
// operation logs with no step are not counted.
//
// Final inspection (last step in-house) takes the good out of the LAST step;
// a product with no route takes all its production.

const n = (v) => {
  const x = Number(v)
  return Number.isFinite(x) ? x : 0
}
/** Good pieces a receipt brings back: received_qty only (vendor rejects are
 * counted separately -- the one place to change if that ever differs). */
export const goodReturned = (receipt) => n(receipt.received_qty)

const hasStep = (v) => v !== null && v !== undefined && v !== ''

export const STEP_TYPES = ['MACHINE', 'MANUAL', 'JOBWORK']
export const STEP_TYPE_LABELS = { MACHINE: 'Machine', MANUAL: 'Manual', JOBWORK: 'Job work' }

/** Active route steps per product, in step order: Map<productId, step[]>. */
export function routesByProduct(steps) {
  const routes = new Map()
  for (const s of steps) {
    if (s.is_active === false) continue
    if (!routes.has(s.product_id)) routes.set(s.product_id, [])
    routes.get(s.product_id).push(s)
  }
  for (const list of routes.values()) list.sort((a, b) => n(a.step_no) - n(b.step_no))
  return routes
}

/** Route steps of one type (for a step dropdown). */
export const stepsOfType = (route = [], type) => route.filter((s) => s.step_type === type)

/** "2 – Turning (Machine)" */
export const stepLabel = (s) => (s ? `${s.step_no} – ${s.operation}${s.step_type ? ` (${STEP_TYPE_LABELS[s.step_type] ?? s.step_type})` : ''}` : '')

/** Step a production log counts towards: its step_no, else the first route
 * step when that is MACHINE, else null (pre-route). */
function prodLogStep(route, log) {
  if (hasStep(log.step_no)) return n(log.step_no)
  return route[0]?.step_type === 'MACHINE' ? n(route[0].step_no) : null
}

/**
 * Stock context for availability. All arrays may be pre-filtered by the caller.
 * { routes: Map<productId, step[]>, prodLogs, manualLogs, dispatches, receipts }
 */
export function stockContext({ routes, prodLogs = [], manualLogs = [], dispatches = [], receipts = [] }) {
  return { routes, prodLogs, manualLogs, dispatches, receipts }
}

function dispatchIdsAt(ctx, productId, stepNo) {
  return new Set(ctx.dispatches.filter((d) => d.product_id === productId && n(d.step_no) === n(stepNo)).map((d) => d.id))
}

/** Good pieces out of a route step. */
export function stepOutput(ctx, productId, step) {
  const route = ctx.routes.get(productId) ?? []
  const no = n(step.step_no)
  if (step.step_type === 'MACHINE') {
    return ctx.prodLogs.filter((l) => l.product_id === productId && prodLogStep(route, l) === no).reduce((s, l) => s + n(l.produced_qty) - n(l.rejected_qty), 0)
  }
  if (step.step_type === 'MANUAL') {
    return ctx.manualLogs.filter((l) => l.product_id === productId && hasStep(l.step_no) && n(l.step_no) === no).reduce((s, l) => s + n(l.qty_done) - n(l.rejected_qty), 0)
  }
  const ids = dispatchIdsAt(ctx, productId, no)
  return ctx.receipts.filter((r) => ids.has(r.dispatch_id)).reduce((s, r) => s + goodReturned(r), 0)
}

/** Pieces a route step has taken in. */
export function stepInput(ctx, productId, step) {
  const route = ctx.routes.get(productId) ?? []
  const no = n(step.step_no)
  if (step.step_type === 'MACHINE') {
    return ctx.prodLogs.filter((l) => l.product_id === productId && prodLogStep(route, l) === no).reduce((s, l) => s + n(l.produced_qty), 0)
  }
  if (step.step_type === 'MANUAL') {
    return ctx.manualLogs.filter((l) => l.product_id === productId && hasStep(l.step_no) && n(l.step_no) === no).reduce((s, l) => s + n(l.qty_done), 0)
  }
  return ctx.dispatches.filter((d) => d.product_id === productId && n(d.step_no) === no).reduce((s, d) => s + n(d.qty), 0)
}

/** Good production with no route step (feeds a first JOBWORK / MANUAL step). */
export function preRouteOutput(ctx, productId) {
  const route = ctx.routes.get(productId) ?? []
  return ctx.prodLogs.filter((l) => l.product_id === productId && prodLogStep(route, l) === null).reduce((s, l) => s + n(l.produced_qty) - n(l.rejected_qty), 0)
}

/**
 * Pieces available to process at route step `stepNo` of a product:
 * good out of the previous step (or pre-route production) - already taken in.
 * null = no limit (first step is MACHINE, or the step isn't on the route).
 */
export function availableAtStep(ctx, productId, stepNo) {
  const route = ctx.routes.get(productId) ?? []
  const i = route.findIndex((s) => n(s.step_no) === n(stepNo))
  if (i < 0) return null
  const step = route[i]
  let inflow
  if (i === 0) {
    if (step.step_type === 'MACHINE') return null
    inflow = preRouteOutput(ctx, productId)
  } else {
    inflow = stepOutput(ctx, productId, route[i - 1])
  }
  return inflow - stepInput(ctx, productId, step)
}

/** The product's last route step, or null (no route). */
export const lastRouteStep = (ctx, productId) => {
  const route = ctx.routes.get(productId) ?? []
  return route[route.length - 1] ?? null
}

/** Good pieces ready for final inspection from in-house work: the last
 * step's good out, or all production when there is no route. (A last
 * JOBWORK step is inspected per receipt instead -- see finalInspectionRules.) */
export function finishedOutput(ctx, productId) {
  const last = lastRouteStep(ctx, productId)
  if (!last) return ctx.prodLogs.filter((l) => l.product_id === productId).reduce((s, l) => s + n(l.produced_qty) - n(l.rejected_qty), 0)
  return stepOutput(ctx, productId, last)
}

/** Over-use warnings for rows being entered at once (e.g. a day's grid).
 * entries: [{ key, product_id, step_no, qty, log? }] -- qty = pieces taken in
 * at that step; `log` = the row as a log of `kind` ('prodLogs' | 'manualLogs'),
 * so rows of an earlier step on the same screen feed the later ones.
 * ctx must NOT contain the saved versions of these rows.
 * Returns Map<key, message> for every entry of a product + step whose total is
 * more than available. */
export function overAvailableWarnings(ctx, entries, label = 'Qty', kind = null) {
  const groups = new Map()
  for (const e of entries) {
    if (!e.product_id || !hasStep(e.step_no)) continue
    const k = `${e.product_id}|${n(e.step_no)}`
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(e)
  }
  const out = new Map()
  for (const list of groups.values()) {
    const { product_id, step_no } = list[0]
    const others = kind ? entries.filter((e) => e.log && !list.includes(e)).map((e) => e.log) : []
    const c = others.length ? { ...ctx, [kind]: [...ctx[kind], ...others] } : ctx
    const available = availableAtStep(c, product_id, step_no)
    if (available === null) continue
    const total = list.reduce((s, e) => s + n(e.qty), 0)
    if (total > available) {
      const msg = `${label} at step ${n(step_no)} (${total}${list.length > 1 ? ' in total' : ''}) is more than available at that step (${Math.max(available, 0)}).`
      for (const e of list) out.set(e.key, msg)
    }
  }
  return out
}
