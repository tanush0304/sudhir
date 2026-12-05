-- =====================================================================
-- 017_route_card.sql  —  route card: cycle time in minutes, job work lead time
-- Run after 016_employee_master.sql. Run once.
--
-- 1. "cycle time master": cycle_time_sec -> cycle_time_min (numeric(10,4),
--    exact copy = sec / 60; e.g. 50 sec -> 0.8333 min). cycle_time_sec is
--    DROPPED. Deploy the app together with this file (the old app reads
--    cycle_time_sec).
-- 2. "job work master".default_lead_time_days (whole days, >= 0, optional):
--    default lead time for a process; copied onto a route step when the
--    process is picked (not live: changing it later leaves steps alone).
-- 3. "product route steps".lead_time_days (JOBWORK steps only): the step's
--    own lead time. Existing JOBWORK steps are filled from the master
--    default (none set yet, so normally nothing changes).
-- 4. v_dc_pending gains lead_time_days and overdue (columns appended at the
--    end so create or replace works):
--      overdue = pending > 0 and age_days > lead_time_days
--    No lead time on the step -> never overdue.
--
-- Everything runs in one transaction: if any step fails, nothing changes.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Cycle time in minutes
-- ---------------------------------------------------------------------
alter table "cycle time master" add column cycle_time_min numeric(10,4);

update "cycle time master" set cycle_time_min = round(cycle_time_sec / 60.0, 4);

alter table "cycle time master"
  alter column cycle_time_min set not null,
  add constraint cycle_time_min_positive check (cycle_time_min > 0);

alter table "cycle time master" drop column cycle_time_sec;


-- ---------------------------------------------------------------------
-- 2. Default lead time per job-work process
-- ---------------------------------------------------------------------
alter table "job work master"
  add column default_lead_time_days smallint check (default_lead_time_days >= 0);


-- ---------------------------------------------------------------------
-- 3. Lead time per JOBWORK route step
-- ---------------------------------------------------------------------
alter table "product route steps"
  add column lead_time_days smallint check (lead_time_days >= 0),
  add constraint lead_time_only_jobwork check (lead_time_days is null or step_type = 'JOBWORK');

update "product route steps" s
   set lead_time_days = j.default_lead_time_days
  from "job work master" j
 where s.step_type = 'JOBWORK'
   and s.lead_time_days is null
   and lower(btrim(j.process)) = lower(btrim(s.operation))
   and j.default_lead_time_days is not null;


-- ---------------------------------------------------------------------
-- 4. v_dc_pending + lead time + overdue (same columns as 013, two appended)
-- ---------------------------------------------------------------------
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
       (current_date - d.dc_date)                                            as age_days,
       rs.lead_time_days::int                                                as lead_time_days,
       coalesce(
         d.qty - coalesce(b.received, 0) - coalesce(b.rejected, 0) > 0
         and rs.lead_time_days is not null
         and (current_date - d.dc_date) > rs.lead_time_days,
         false)                                                              as overdue
  from "job order dispatch" d
  join "products master" p on p.id = d.product_id
  left join back b on b.dispatch_id = d.id
  left join "product route steps" rs on rs.product_id = d.product_id and rs.step_no = d.step_no;

grant select on v_dc_pending to authenticated;

commit;

-- Check after running:
--   select product_id, machine_id, cycle_time_min from "cycle time master";
--   select dc_no, age_days, lead_time_days, overdue from v_dc_pending where pending > 0;
