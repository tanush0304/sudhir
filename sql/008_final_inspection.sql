-- =====================================================================
-- 008_final_inspection.sql  —  over-inspection guard + atomic save
-- Run after 007_shifts_manual_ops.sql. Safe to re-run (create or replace).
--
-- 1. Trigger on "final inspection logs" (BEFORE INSERT OR UPDATE):
--    * Job-work product (has rows in "product job work steps"):
--        - receipt_id is required, and must be an inward receipt of the
--          product's LAST job-work step;
--        - inspection_date can't be before the receipt date;
--        - Σ inspected_qty over that receipt's inspections <= received_qty.
--      The receipt row is locked FOR UPDATE so two inspections of the same
--      receipt are checked one after the other.
--    * In-house product (no job-work steps):
--        - receipt_id must be null;
--        - Σ inspected_qty of in-house inspections of the product <=
--          Σ (produced_qty - rejected_qty) in "production logs".
--      A transaction advisory lock per product serialises concurrent saves.
--    Raises check_violation (23514) with a readable message.
--
-- 2. create_final_inspection(p_log jsonb, p_rejections jsonb) -> uuid
--    Inserts the inspection and its reason-wise split in ONE transaction
--    and checks Σ split qty = rejected_qty. security invoker: RLS applies
--    as for direct inserts (admin, quality). inspected_by = auth.uid().
--
-- security definer on the trigger function: the check must see every
-- inspection / receipt whatever the caller's RLS; search_path is pinned.
-- =====================================================================

create or replace function check_final_inspection_qty()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_last_step   smallint;
  v_receipt     record;
  v_done        bigint;
  v_net         bigint;
begin
  select max(step_no) into v_last_step
    from "product job work steps" where product_id = new.product_id;

  if v_last_step is not null then
    -- job-work product
    if new.receipt_id is null then
      raise exception 'This product has job-work steps: pick an inward receipt of its last step.'
        using errcode = 'check_violation';
    end if;

    select r.id, r.receipt_date, r.received_qty, d.product_id, d.step_no, d.dc_no
      into v_receipt
      from "job order receipt" r
      join "job order dispatch" d on d.id = r.dispatch_id
     where r.id = new.receipt_id
       for update of r;

    if v_receipt.product_id is distinct from new.product_id or v_receipt.step_no <> v_last_step then
      raise exception 'The receipt must be for this product''s last job-work step (step %).', v_last_step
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
    -- in-house product
    if new.receipt_id is not null then
      raise exception 'In-house product: no receipt should be picked.'
        using errcode = 'check_violation';
    end if;

    perform pg_advisory_xact_lock(hashtext('final inspection ' || new.product_id::text));

    select coalesce(sum(produced_qty - rejected_qty), 0) into v_net
      from "production logs" where product_id = new.product_id;
    select coalesce(sum(inspected_qty), 0) into v_done
      from "final inspection logs"
     where product_id = new.product_id and receipt_id is null and id <> new.id;
    if v_done + new.inspected_qty > v_net then
      raise exception 'Inspected (%) is more than available from production (%).',
        new.inspected_qty, greatest(v_net - v_done, 0)
        using errcode = 'check_violation';
    end if;
  end if;

  return new;
end $fn$;

drop trigger if exists "trg_final_inspection_qty" on "final inspection logs";
create trigger "trg_final_inspection_qty"
  before insert or update on "final inspection logs"
  for each row execute function check_final_inspection_qty();


create or replace function create_final_inspection(p_log jsonb, p_rejections jsonb default '[]'::jsonb)
returns uuid
language plpgsql
security invoker
set search_path = public
as $fn$
declare
  v_id     uuid;
  v_split  bigint;
begin
  insert into "final inspection logs"
    (inspection_date, product_id, receipt_id, inspected_qty, ok_qty, rejected_qty, inspected_by, remarks)
  values (
    (p_log->>'inspection_date')::date,
    (p_log->>'product_id')::uuid,
    nullif(p_log->>'receipt_id', '')::uuid,
    (p_log->>'inspected_qty')::integer,
    (p_log->>'ok_qty')::integer,
    coalesce((p_log->>'rejected_qty')::integer, 0),
    auth.uid(),
    nullif(trim(p_log->>'remarks'), '')
  )
  returning id into v_id;

  insert into "final inspection rejections" (inspection_id, reason_id, qty)
  select v_id, (x->>'reason_id')::uuid, (x->>'qty')::integer
    from jsonb_array_elements(coalesce(p_rejections, '[]'::jsonb)) as x;

  select coalesce(sum(qty), 0) into v_split
    from "final inspection rejections" where inspection_id = v_id;
  if v_split <> coalesce((p_log->>'rejected_qty')::integer, 0) then
    raise exception 'Reason-wise split (%) must add up to rejected qty (%).', v_split, coalesce((p_log->>'rejected_qty')::integer, 0)
      using errcode = 'check_violation';
  end if;

  return v_id;
end $fn$;

grant execute on function create_final_inspection(jsonb, jsonb) to authenticated;
