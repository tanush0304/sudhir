-- =====================================================================
-- 004_receipt_guard.sql  —  over-receipt guard on "job order receipt"
-- Run after 003_grants.sql. Safe to re-run (create or replace / drop if exists).
--
-- Rule: for one outward DC ("job order dispatch"), the sum over all its
-- receipts of (received_qty + vendor_reject_qty) may never exceed the DC's qty.
-- The app already checks this before saving; this trigger makes the database
-- enforce it too, so two people entering receipts for the same DC at the same
-- moment can't push it over.
--
-- How:
--   * BEFORE INSERT OR UPDATE, row by row.
--   * Locks the DC row (SELECT ... FOR UPDATE) first, so concurrent receipts
--     for the same DC are checked one after the other, never in parallel.
--   * Adds up the DC's OTHER receipts (excluding this row's id, so editing a
--     receipt doesn't count its old values) plus this row's new values.
--   * Raises check_violation (SQLSTATE 23514) with a readable message; the
--     app shows the message as-is.
--   * Also covers an update that moves a receipt to a different DC: the check
--     runs against NEW.dispatch_id.
--
-- security definer: the check must see every receipt of the DC whatever the
-- caller's RLS; search_path is pinned so it can't be hijacked.
-- Deletes need no guard (they can only lower the total).
-- =====================================================================

create or replace function check_job_order_receipt_qty()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  dc_qty     integer;
  dc_number  text;
  others     integer;
  this_row   integer := coalesce(new.received_qty, 0) + coalesce(new.vendor_reject_qty, 0);
begin
  -- lock the outward DC so receipts for it are checked one at a time
  select qty, dc_no
    into dc_qty, dc_number
    from "job order dispatch"
   where id = new.dispatch_id
     for update;

  if not found then
    return new;  -- the foreign key reports a missing DC
  end if;

  select coalesce(sum(received_qty + vendor_reject_qty), 0)
    into others
    from "job order receipt"
   where dispatch_id = new.dispatch_id
     and id <> new.id;   -- new.id is already set on insert (column default)

  if others + this_row > dc_qty then
    raise exception
      'Received + rejects (%) is more than pending at the vendor (%) on DC %.',
      this_row, greatest(dc_qty - others, 0), dc_number
      using errcode = 'check_violation';
  end if;

  return new;
end $fn$;

drop trigger if exists trg_job_order_receipt_qty_guard on "job order receipt";
create trigger trg_job_order_receipt_qty_guard
  before insert or update of dispatch_id, received_qty, vendor_reject_qty
  on "job order receipt"
  for each row execute function check_job_order_receipt_qty();


-- ---------------------------------------------------------------------
-- Optional check after running: should return no rows (no DC already over).
-- ---------------------------------------------------------------------
-- select d.dc_no, d.qty, sum(r.received_qty + r.vendor_reject_qty) as returned
--   from "job order dispatch" d
--   join "job order receipt" r on r.dispatch_id = d.id
--  group by d.id, d.dc_no, d.qty
-- having sum(r.received_qty + r.vendor_reject_qty) > d.qty;
