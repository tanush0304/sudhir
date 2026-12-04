-- =====================================================================
-- 013_views.sql  —  stock + report views (Reports & Dashboard phase)
-- Run after 012_complaints.sql. Safe to re-run (create or replace).
-- Needs PostgreSQL 15+ (security_invoker views; Supabase has it).
--
-- Every view is security_invoker = true: the caller's RLS on the tables
-- underneath applies (read = any active user, 002). 003's default
-- privileges already grant select on new views to "authenticated".
--
-- STOCK (all time, not by date) -- same rules as
-- frontend/src/modules/route/stageStock.js and the 008-011 guards:
--   v_stage_stock           per product + active route step: taken_in,
--                           good_out, inflow, available
--   v_product_first_production  first production date per product
--   v_fi_receipt_available  per receipt of a product's last JOBWORK step:
--                           received - inspected
--   v_fi_inhouse_available  per product with an in-house last step (or no
--                           route): last step good out - inspected in-house
--   v_fg_available          per product: FI OK - invoiced
--   v_fg_receipt_available  per receipt: FI OK - invoiced, first FI date
--   v_dc_pending            per outward DC: sent, received, vendor
--                           rejected, pending, age
--   v_lot_alerts            products whose first JOBWORK step has
--                           available >= lot size
--
-- REPORTS (one row per day; the app sums the rows of a date range and
-- groups by `month` for trends):
--   v_internal_quality      production + manual operation logs
--   v_fi_quality            final inspection
--   v_vendor_quality        inward receipts
--   v_customer_quality      invoiced + complained qty
--   v_rejection_reasons     reason-wise rejects (production, manual, FI)
--   v_downtime              production downtime
--   v_invoiced_by_month     invoiced qty per customer + product + month
--
-- Step rules (stageStock.js):
--   * Only ACTIVE route steps make up the route.
--   * A production log with no step_no counts as the first route step when
--     that step is MACHINE, else as "pre-route" production (feeds a first
--     JOBWORK / MANUAL step). Manual logs with no step_no are not counted.
--   * MACHINE takes in Σ produced, good out Σ (produced - rejected);
--     MANUAL Σ qty_done / Σ (qty_done - rejected); JOBWORK Σ DC qty /
--     Σ received_qty.
--   * available = good out of the previous step (or pre-route production
--     for a first non-MACHINE step) - taken in; null = no limit (first
--     step MACHINE). Not clamped at 0 (the app clamps where it shows it).
-- =====================================================================


-- ---------------------------------------------------------------------
-- Shared building blocks
-- ---------------------------------------------------------------------

-- Active route steps with their position, and each product's first step.
create or replace view v_route_steps with (security_invoker = true) as
select s.product_id,
       s.step_no,
       s.step_type,
       s.operation,
       row_number() over w                         as pos,
       count(*)     over (partition by s.product_id) as step_count,
       first_value(s.step_no)   over w             as first_step_no,
       first_value(s.step_type) over w             as first_step_type
  from "product route steps" s
 where s.is_active
window w as (partition by s.product_id order by s.step_no
             rows between unbounded preceding and unbounded following);

-- Production logs with the route step they count towards (null = pre-route,
-- or the product has no route) and whether they are "pieces started"
-- (production at the product's first route step; all production when there
-- is no route; pre-route production when the first step isn't MACHINE).
create or replace view v_production_steps with (security_invoker = true) as
select l.id,
       l.entry_date,
       l.shift_id,
       l.machine_id,
       l.product_id,
       l.produced_qty,
       l.rejected_qty,
       l.rejection_reason_id,
       l.downtime_min,
       l.downtime_reason_id,
       case when l.step_no is not null then l.step_no
            when f.first_step_type = 'MACHINE' then f.first_step_no
       end as eff_step_no,
       case when f.product_id is null then true                          -- no route
            when f.first_step_type = 'MACHINE'
              then coalesce(l.step_no, f.first_step_no) = f.first_step_no -- first machine step
            else l.step_no is null                                       -- pre-route
       end as is_start
  from "production logs" l
  left join (select distinct product_id, first_step_no, first_step_type from v_route_steps) f
    on f.product_id = l.product_id;


-- ---------------------------------------------------------------------
-- STOCK
-- ---------------------------------------------------------------------
create or replace view v_stage_stock with (security_invoker = true) as
with prod as (
  select product_id, eff_step_no,
         sum(produced_qty)                as taken,
         sum(produced_qty - rejected_qty) as good
    from v_production_steps
   group by product_id, eff_step_no
),
pre_route as (
  select product_id, good from prod where eff_step_no is null
),
manual as (
  select product_id, step_no,
         sum(qty_done)                as taken,
         sum(qty_done - rejected_qty) as good
    from "manual operation logs"
   where step_no is not null
   group by product_id, step_no
),
jw_sent as (
  select product_id, step_no, sum(qty) as taken
    from "job order dispatch"
   group by product_id, step_no
),
jw_back as (
  select d.product_id, d.step_no, sum(r.received_qty) as good
    from "job order receipt" r
    join "job order dispatch" d on d.id = r.dispatch_id
   group by d.product_id, d.step_no
),
io as (
  select r.product_id, r.step_no, r.step_type, r.operation, r.pos, r.step_count,
         coalesce(case r.step_type when 'MACHINE' then p.taken when 'MANUAL' then m.taken else s.taken end, 0)::bigint as taken_in,
         coalesce(case r.step_type when 'MACHINE' then p.good  when 'MANUAL' then m.good  else b.good  end, 0)::bigint as good_out
    from v_route_steps r
    left join prod    p on p.product_id = r.product_id and p.eff_step_no = r.step_no
    left join manual  m on m.product_id = r.product_id and m.step_no = r.step_no
    left join jw_sent s on s.product_id = r.product_id and s.step_no = r.step_no
    left join jw_back b on b.product_id = r.product_id and b.step_no = r.step_no
)
select io.product_id,
       io.step_no,
       io.step_type,
       io.operation,
       io.pos,
       io.pos = io.step_count as is_last,
       io.taken_in,
       io.good_out,
       x.inflow,
       x.inflow - io.taken_in as available
  from io
  left join io prev on prev.product_id = io.product_id and prev.pos = io.pos - 1
  left join pre_route pr on pr.product_id = io.product_id
  cross join lateral (
    select case when io.pos = 1 and io.step_type = 'MACHINE' then null
                when io.pos = 1 then coalesce(pr.good, 0)::bigint
                else prev.good_out
           end as inflow
  ) x;

create or replace view v_product_first_production with (security_invoker = true) as
select product_id, min(entry_date) as first_entry_date
  from "production logs"
 group by product_id;

-- Receipts of each product's last route step when it is JOBWORK.
create or replace view v_fi_receipt_available with (security_invoker = true) as
with inspected as (
  select receipt_id, sum(inspected_qty) as qty
    from "final inspection logs"
   where receipt_id is not null
   group by receipt_id
)
select r.id as receipt_id,
       r.dispatch_id,
       d.product_id,
       d.step_no,
       r.receipt_date,
       r.received_qty::bigint                                   as received,
       coalesce(i.qty, 0)::bigint                               as inspected,
       greatest(r.received_qty - coalesce(i.qty, 0), 0)::bigint as available
  from "job order receipt" r
  join "job order dispatch" d on d.id = r.dispatch_id
  join v_route_steps s on s.product_id = d.product_id and s.step_no = d.step_no
                      and s.pos = s.step_count and s.step_type = 'JOBWORK'
  left join inspected i on i.receipt_id = r.id;

-- Products finished in-house: last step MACHINE / MANUAL, or no route.
create or replace view v_fi_inhouse_available with (security_invoker = true) as
with no_route as (
  select product_id, sum(produced_qty - rejected_qty) as good
    from "production logs"
   group by product_id
),
inspected as (
  select product_id, sum(inspected_qty) as qty
    from "final inspection logs"
   where receipt_id is null
   group by product_id
),
finished as (
  select p.id as product_id,
         case when st.product_id is null then coalesce(nr.good, 0) else st.good_out end::bigint as finished
    from "products master" p
    left join v_stage_stock st on st.product_id = p.id and st.is_last
    left join no_route nr on nr.product_id = p.id
   where not exists (select 1 from v_route_steps r where r.product_id = p.id)   -- no route
      or st.step_type in ('MACHINE','MANUAL')                                  -- in-house last step
)
select f.product_id,
       f.finished,
       coalesce(i.qty, 0)::bigint                               as inspected,
       greatest(f.finished - coalesce(i.qty, 0), 0)::bigint     as available
  from finished f
  left join inspected i on i.product_id = f.product_id;

create or replace view v_fg_available with (security_invoker = true) as
with fi as (
  select product_id, sum(ok_qty) as ok from "final inspection logs" group by product_id
),
inv as (
  select product_id, sum(qty) as qty from "invoice items" group by product_id
)
select p.id as product_id,
       coalesce(fi.ok, 0)::bigint                   as fi_ok,
       coalesce(inv.qty, 0)::bigint                 as invoiced,
       (coalesce(fi.ok, 0) - coalesce(inv.qty, 0))::bigint as available
  from "products master" p
  left join fi  on fi.product_id = p.id
  left join inv on inv.product_id = p.id
 where fi.product_id is not null or inv.product_id is not null;

create or replace view v_fg_receipt_available with (security_invoker = true) as
with fi as (
  select receipt_id, sum(ok_qty) as ok, min(inspection_date) as first_fi_date
    from "final inspection logs"
   where receipt_id is not null
   group by receipt_id
),
inv as (
  select receipt_id, sum(qty) as qty from "invoice item sources" group by receipt_id
)
select r.id as receipt_id,
       r.dispatch_id,
       d.product_id,
       r.receipt_date,
       fi.first_fi_date,
       fi.ok::bigint                                        as fi_ok,
       coalesce(inv.qty, 0)::bigint                         as invoiced,
       (fi.ok - coalesce(inv.qty, 0))::bigint               as available
  from fi
  join "job order receipt" r on r.id = fi.receipt_id
  join "job order dispatch" d on d.id = r.dispatch_id
  left join inv on inv.receipt_id = r.id;

create or replace view v_dc_pending with (security_invoker = true) as
with back as (
  select dispatch_id, sum(received_qty) as received, sum(vendor_reject_qty) as rejected
    from "job order receipt"
   group by dispatch_id
)
select d.id as dispatch_id,
       d.dc_no,
       d.dc_date,
       d.vendor_id,
       d.product_id,
       p.customer_id,
       d.step_no,
       d.qty::bigint                                                         as qty,
       coalesce(b.received, 0)::bigint                                       as received,
       coalesce(b.rejected, 0)::bigint                                       as vendor_rejected,
       greatest(d.qty - coalesce(b.received, 0) - coalesce(b.rejected, 0), 0)::bigint as pending,
       (current_date - d.dc_date)                                            as age_days
  from "job order dispatch" d
  join "products master" p on p.id = d.product_id
  left join back b on b.dispatch_id = d.id;

create or replace view v_lot_alerts with (security_invoker = true) as
with first_jw as (
  select product_id, min(step_no) as step_no
    from v_route_steps
   where step_type = 'JOBWORK'
   group by product_id
)
select p.id as product_id,
       p.customer_id,
       p.lot_size,
       st.step_no,
       st.operation,
       st.available
  from "products master" p
  join first_jw f on f.product_id = p.id
  join v_stage_stock st on st.product_id = p.id and st.step_no = f.step_no
 where p.is_active
   and p.lot_size > 0
   and st.available is not null
   and st.available >= p.lot_size;


-- ---------------------------------------------------------------------
-- REPORTS (day grain)
-- ---------------------------------------------------------------------

-- Internal quality. source MACHINE: taken_in = produced, started = produced
-- when the log is "pieces started" (v_production_steps.is_start).
-- source MANUAL: taken_in = qty_done, started = 0, machine_id null.
create or replace view v_internal_quality with (security_invoker = true) as
select x.day,
       date_trunc('month', x.day)::date as month,
       x.source, x.product_id, p.customer_id, x.machine_id, x.step_no,
       sum(x.taken_in)::bigint as taken_in,
       sum(x.started)::bigint  as started,
       sum(x.rejected)::bigint as rejected
  from (
    select entry_date as day, 'MACHINE'::text as source, product_id, machine_id,
           eff_step_no as step_no, produced_qty as taken_in,
           case when is_start then produced_qty else 0 end as started,
           rejected_qty as rejected
      from v_production_steps
    union all
    select entry_date, 'MANUAL', product_id, null::uuid, step_no,
           qty_done, 0, rejected_qty
      from "manual operation logs"
  ) x
  join "products master" p on p.id = x.product_id
 group by x.day, x.source, x.product_id, p.customer_id, x.machine_id, x.step_no;

create or replace view v_fi_quality with (security_invoker = true) as
select f.inspection_date as day,
       date_trunc('month', f.inspection_date)::date as month,
       f.product_id, p.customer_id,
       sum(f.inspected_qty)::bigint as inspected,
       sum(f.ok_qty)::bigint        as ok,
       sum(f.rejected_qty)::bigint  as rejected
  from "final inspection logs" f
  join "products master" p on p.id = f.product_id
 group by f.inspection_date, f.product_id, p.customer_id;

create or replace view v_vendor_quality with (security_invoker = true) as
select r.receipt_date as day,
       date_trunc('month', r.receipt_date)::date as month,
       d.vendor_id, d.product_id, p.customer_id,
       sum(r.received_qty)::bigint      as received,
       sum(r.vendor_reject_qty)::bigint as vendor_rejected
  from "job order receipt" r
  join "job order dispatch" d on d.id = r.dispatch_id
  join "products master" p on p.id = d.product_id
 group by r.receipt_date, d.vendor_id, d.product_id, p.customer_id;

-- Customer: invoiced by invoice date, complained by complaint date (the
-- complaint's invoice customer + product).
create or replace view v_customer_quality with (security_invoker = true) as
select x.day,
       date_trunc('month', x.day)::date as month,
       x.customer_id, x.product_id,
       sum(x.invoiced)::bigint   as invoiced,
       sum(x.complained)::bigint as complained
  from (
    select h.invoice_date as day, h.customer_id, it.product_id, it.qty as invoiced, 0 as complained
      from "invoice items" it
      join "invoice headers" h on h.id = it.invoice_id
    union all
    select c.complaint_date, h.customer_id, it.product_id, 0, c.rejected_qty
      from "customer complaints" c
      join "invoice items" it on it.id = c.invoice_item_id
      join "invoice headers" h on h.id = it.invoice_id
  ) x
 group by x.day, x.customer_id, x.product_id;

-- Reason-wise rejects. PRODUCTION / MANUAL: the log's one reason for all
-- its rejects; FI: the reason split. Complaints are free text -- not here.
create or replace view v_rejection_reasons with (security_invoker = true) as
select x.day,
       date_trunc('month', x.day)::date as month,
       x.source, x.reason_id,
       coalesce(rm.reason, 'Not given') as reason,
       x.product_id, p.customer_id, x.machine_id,
       sum(x.qty)::bigint as qty
  from (
    select entry_date as day, 'PRODUCTION'::text as source, rejection_reason_id as reason_id,
           product_id, machine_id, rejected_qty as qty
      from "production logs" where rejected_qty > 0
    union all
    select entry_date, 'MANUAL', rejection_reason_id, product_id, null::uuid, rejected_qty
      from "manual operation logs" where rejected_qty > 0
    union all
    select f.inspection_date, 'FI', fr.reason_id, f.product_id, null::uuid, fr.qty
      from "final inspection rejections" fr
      join "final inspection logs" f on f.id = fr.inspection_id
  ) x
  join "products master" p on p.id = x.product_id
  left join "reasons master" rm on rm.id = x.reason_id
 group by x.day, x.source, x.reason_id, rm.reason, x.product_id, p.customer_id, x.machine_id;

create or replace view v_downtime with (security_invoker = true) as
select l.entry_date as day,
       date_trunc('month', l.entry_date)::date as month,
       l.machine_id, l.downtime_reason_id as reason_id,
       coalesce(rm.reason, 'Not given') as reason,
       l.shift_id, l.product_id, p.customer_id,
       sum(l.downtime_min)::bigint as downtime_min
  from "production logs" l
  join "products master" p on p.id = l.product_id
  left join "reasons master" rm on rm.id = l.downtime_reason_id
 where l.downtime_min > 0
 group by l.entry_date, l.machine_id, l.downtime_reason_id, rm.reason, l.shift_id, l.product_id, p.customer_id;

create or replace view v_invoiced_by_month with (security_invoker = true) as
select h.customer_id, it.product_id,
       date_trunc('month', h.invoice_date)::date as month,
       sum(it.qty)::bigint as qty
  from "invoice items" it
  join "invoice headers" h on h.id = it.invoice_id
 group by h.customer_id, it.product_id, date_trunc('month', h.invoice_date);
