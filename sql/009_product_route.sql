-- =====================================================================
-- 009_product_route.sql  —  product route (machine / manual / job work)
-- Run after 008_final_inspection.sql. Run once.
--
-- A product now follows an ordered route of steps. Each step is one of:
--   MACHINE  in-house machine operation  (operation from "operations master",
--            optional default machine)
--   MANUAL   in-house manual operation   (operation from "operations master")
--   JOBWORK  outside processing          (operation = process from
--            "job work master", optional default vendor)
-- No route = simple in-house product (as before).
--
-- Steps:
--   1. create "product route steps" (+ trigger, RLS, grants)
--   2. copy "product job work steps" rows in as JOBWORK steps (same step_no,
--      so existing outward DCs keep pointing at the right step), then drop
--      the old table
--   3. step_no on "production logs" and "manual operation logs" (null for
--      rows saved before this); production logs unique key becomes
--      (entry_date, shift_id, machine_id, product_id, step_no)
--   4. "job order dispatch".step_no now means the route step_no (comment)
--   5. final inspection guard (from 008) follows the LAST active route step:
--        JOBWORK      -> receipt of that step required (as before)
--        MACHINE      -> available = good output of that step
--                        (produced - rejected, production logs at that step)
--        MANUAL       -> available = good output of that step
--                        (qty_done - rejected, manual operation logs)
--        no route     -> available = all production (as before)
--      minus what was already inspected in-house.
--      Rows saved before this (step_no null) count as output of the FIRST
--      route step when that step is MACHINE.
--
-- Everything runs in one transaction: if any step fails, nothing changes.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Route table
-- ---------------------------------------------------------------------
create table "product route steps" (
  id                  uuid primary key default gen_random_uuid(),
  product_id          uuid not null references "products master"(id),
  step_no             smallint not null check (step_no > 0),
  step_type           text not null check (step_type in ('MACHINE','MANUAL','JOBWORK')),
  operation           text not null,      -- operations master name / job work master process
  default_machine_id  uuid references "machines master"(id),
  default_vendor_id   uuid references "vendors master"(id),
  is_active           boolean not null default true,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (product_id, step_no),
  check (default_machine_id is null or step_type = 'MACHINE'),
  check (default_vendor_id  is null or step_type = 'JOBWORK')
);

create trigger "trg_product_route_steps_updated"
  before update on "product route steps"
  for each row execute function set_updated_at();

alter table "product route steps" enable row level security;

create policy read_product_route_steps on "product route steps"
  for select to authenticated using (is_active_user());
create policy insert_product_route_steps on "product route steps"
  for insert to authenticated with check (has_role(array['admin']));
create policy update_product_route_steps on "product route steps"
  for update to authenticated
  using (has_role(array['admin'])) with check (has_role(array['admin']));
create policy delete_product_route_steps on "product route steps"
  for delete to authenticated using (has_role(array['admin']));

grant select, insert, update, delete on "product route steps" to authenticated;


-- ---------------------------------------------------------------------
-- 2. Migrate job-work steps, drop the old table
-- ---------------------------------------------------------------------
insert into "product route steps" (product_id, step_no, step_type, operation, default_vendor_id)
select product_id, step_no, 'JOBWORK', process, default_vendor_id
  from "product job work steps";

drop table "product job work steps";


-- ---------------------------------------------------------------------
-- 3. Step on the daily logs
-- ---------------------------------------------------------------------
alter table "production logs"       add column step_no smallint check (step_no > 0);
alter table "manual operation logs" add column step_no smallint check (step_no > 0);

alter table "production logs" drop constraint "production logs_date_shift_machine_product_key";
alter table "production logs"
  add constraint "production logs_date_shift_machine_product_step_key"
  unique nulls not distinct (entry_date, shift_id, machine_id, product_id, step_no);

create index on "production logs" (product_id, step_no);
create index on "manual operation logs" (product_id, step_no);


-- ---------------------------------------------------------------------
-- 4. Outward DCs
-- ---------------------------------------------------------------------
comment on column "job order dispatch".step_no is
  'Route step_no ("product route steps") of a JOBWORK step of the product';


-- ---------------------------------------------------------------------
-- 5. Final inspection guard follows the last route step
--    (replaces the function from 008; the trigger stays as it is)
-- ---------------------------------------------------------------------
create or replace function check_final_inspection_qty()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_last     record;
  v_first    smallint;
  v_receipt  record;
  v_done     bigint;
  v_net      bigint;
begin
  select step_no, step_type into v_last
    from "product route steps"
   where product_id = new.product_id and is_active
   order by step_no desc limit 1;
  select min(step_no) into v_first
    from "product route steps" where product_id = new.product_id and is_active;

  if v_last.step_type = 'JOBWORK' then
    if new.receipt_id is null then
      raise exception 'This product''s last step is job work: pick an inward receipt of step %.', v_last.step_no
        using errcode = 'check_violation';
    end if;

    select r.id, r.receipt_date, r.received_qty, d.product_id, d.step_no, d.dc_no
      into v_receipt
      from "job order receipt" r
      join "job order dispatch" d on d.id = r.dispatch_id
     where r.id = new.receipt_id
       for update of r;

    if v_receipt.product_id is distinct from new.product_id or v_receipt.step_no <> v_last.step_no then
      raise exception 'The receipt must be for this product''s last route step (step %).', v_last.step_no
        using errcode = 'check_violation';
    end if;
    if new.inspection_date < v_receipt.receipt_date then
      raise exception 'Inspection date can''t be before the receipt date (%).', v_receipt.receipt_date
        using errcode = 'check_violation';
    end if;

    select coalesce(sum(inspected_qty), 0) into v_done
      from "final inspection logs"
     where receipt_id = new.receipt_id and id <> new.id;
    if v_done + new.inspected_qty > v_receipt.received_qty then
      raise exception 'Inspected (%) is more than available on DC % (%).',
        new.inspected_qty, v_receipt.dc_no, greatest(v_receipt.received_qty - v_done, 0)
        using errcode = 'check_violation';
    end if;
  else
    if new.receipt_id is not null then
      raise exception 'This product''s last step is in-house: no receipt should be picked.'
        using errcode = 'check_violation';
    end if;

    perform pg_advisory_xact_lock(hashtext('final inspection ' || new.product_id::text));

    if v_last.step_no is null then
      -- no route: all production
      select coalesce(sum(produced_qty - rejected_qty), 0) into v_net
        from "production logs" where product_id = new.product_id;
    elsif v_last.step_type = 'MACHINE' then
      select coalesce(sum(produced_qty - rejected_qty), 0) into v_net
        from "production logs"
       where product_id = new.product_id
         and (step_no = v_last.step_no or (step_no is null and v_last.step_no = v_first));
    else -- MANUAL
      select coalesce(sum(qty_done - rejected_qty), 0) into v_net
        from "manual operation logs"
       where product_id = new.product_id and step_no = v_last.step_no;
    end if;

    select coalesce(sum(inspected_qty), 0) into v_done
      from "final inspection logs"
     where product_id = new.product_id and receipt_id is null and id <> new.id;
    if v_done + new.inspected_qty > v_net then
      raise exception 'Inspected (%) is more than available from the last step (%).',
        new.inspected_qty, greatest(v_net - v_done, 0)
        using errcode = 'check_violation';
    end if;
  end if;

  return new;
end $fn$;

commit;
