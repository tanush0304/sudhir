-- =====================================================================
-- 011_invoice_save.sql  —  Finished Goods Despatch (invoices)
-- Run after 010_route_reorder.sql. Safe to re-run (create or replace).
--
-- Tables are from 001_init.sql: "invoice headers", "invoice items",
-- "invoice item sources". RLS (002): write = admin, accounts, stores.
--
-- Available to invoice per product = Σ ok_qty in "final inspection logs"
--                                   - Σ qty in "invoice items".
-- Job-work products (last active route step is JOBWORK) also track it per
-- inward receipt: Σ "invoice item sources".qty on a receipt <= Σ ok_qty of
-- the inspections of that receipt.
--
-- 1. Trigger on "invoice items" (BEFORE INSERT OR UPDATE): invoiced qty per
--    product never exceeds FI OK qty; prod_from <= prod_to. A transaction
--    advisory lock per product serialises concurrent invoices.
-- 2. Trigger on "invoice item sources" (BEFORE INSERT OR UPDATE): the
--    receipt belongs to the item's product, and invoiced qty per receipt
--    never exceeds the FI OK qty of that receipt (receipt row locked).
-- 3. Trigger on "final inspection logs" (BEFORE UPDATE OR DELETE): an
--    inspection can't be changed / removed so that FI OK drops below what
--    is already invoiced (per product, and per receipt).
-- 4. create_invoice(p_header jsonb, p_lines jsonb) -> uuid
--    Header + lines + sources in ONE transaction. security invoker: RLS
--    applies as for direct inserts. created_by = auth.uid().
--      p_header: { invoice_no, invoice_date, customer_id, remarks }
--      p_lines:  [{ product_id, qty, prod_from, prod_to,
--                   sources: [{ receipt_id, qty }] }]
--    Checks: invoice no unique; at least one line; product belongs to the
--    customer; job-work product -> sources required and Σ = line qty;
--    in-house product -> no sources.
--
-- Trigger functions are security definer (they must see every row whatever
-- the caller's RLS); search_path is pinned. Errors are check_violation
-- (23514) / unique_violation (23505) with readable messages.
-- =====================================================================

-- 1. invoiced qty per product <= FI OK qty --------------------------------
create or replace function check_invoice_item_qty()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_ok    bigint;
  v_done  bigint;
  v_part  text;
begin
  if new.prod_from is not null and new.prod_to is not null and new.prod_from > new.prod_to then
    raise exception 'Production from (%) is after production to (%).', new.prod_from, new.prod_to
      using errcode = 'check_violation';
  end if;

  perform pg_advisory_xact_lock(hashtext('invoice ' || new.product_id::text));
  select coalesce(sum(ok_qty), 0) into v_ok
    from "final inspection logs" where product_id = new.product_id;
  select coalesce(sum(qty), 0) into v_done
    from "invoice items" where product_id = new.product_id and id <> new.id;
  if v_done + new.qty > v_ok then
    select part_no into v_part from "products master" where id = new.product_id;
    raise exception 'Invoice qty (%) for % is more than available (%): FI OK % - already invoiced %.',
      new.qty, coalesce(v_part, '?'), greatest(v_ok - v_done, 0), v_ok, v_done
      using errcode = 'check_violation';
  end if;
  return new;
end $fn$;

drop trigger if exists "trg_invoice_item_qty" on "invoice items";
create trigger "trg_invoice_item_qty"
  before insert or update on "invoice items"
  for each row execute function check_invoice_item_qty();


-- 2. invoiced qty per receipt <= FI OK qty of that receipt ------------------
create or replace function check_invoice_source_qty()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_item_product  uuid;
  v_receipt       record;
  v_ok            bigint;
  v_done          bigint;
begin
  select product_id into v_item_product from "invoice items" where id = new.invoice_item_id;
  select r.id, d.product_id, d.dc_no
    into v_receipt
    from "job order receipt" r
    join "job order dispatch" d on d.id = r.dispatch_id
   where r.id = new.receipt_id
     for update of r;
  if v_receipt.id is null then
    raise exception 'Inward receipt not found.' using errcode = 'check_violation';
  end if;
  if v_receipt.product_id is distinct from v_item_product then
    raise exception 'Receipt of DC % is for a different product.', v_receipt.dc_no
      using errcode = 'check_violation';
  end if;
  select coalesce(sum(ok_qty), 0) into v_ok
    from "final inspection logs" where receipt_id = new.receipt_id;
  select coalesce(sum(qty), 0) into v_done
    from "invoice item sources" where receipt_id = new.receipt_id and id <> new.id;
  if v_done + new.qty > v_ok then
    raise exception 'Qty from DC % (%) is more than its FI OK qty left (%).',
      v_receipt.dc_no, new.qty, greatest(v_ok - v_done, 0)
      using errcode = 'check_violation';
  end if;
  return new;
end $fn$;

drop trigger if exists "trg_invoice_source_qty" on "invoice item sources";
create trigger "trg_invoice_source_qty"
  before insert or update on "invoice item sources"
  for each row execute function check_invoice_source_qty();


-- 3. FI OK can't drop below what is invoiced --------------------------------
create or replace function guard_invoiced_inspection()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_ok    bigint;
  v_done  bigint;
begin
  -- per product (old product; an update may also move the row to another product)
  perform pg_advisory_xact_lock(hashtext('invoice ' || old.product_id::text));
  select coalesce(sum(ok_qty), 0) into v_ok
    from "final inspection logs" where product_id = old.product_id and id <> old.id;
  if tg_op = 'UPDATE' and new.product_id = old.product_id then
    v_ok := v_ok + new.ok_qty;
  end if;
  select coalesce(sum(qty), 0) into v_done
    from "invoice items" where product_id = old.product_id;
  if v_done > v_ok then
    raise exception 'Already invoiced (%) is more than FI OK would be (%): this inspection can''t be changed or removed.', v_done, v_ok
      using errcode = 'check_violation';
  end if;

  -- per receipt
  if old.receipt_id is not null then
    select coalesce(sum(ok_qty), 0) into v_ok
      from "final inspection logs" where receipt_id = old.receipt_id and id <> old.id;
    if tg_op = 'UPDATE' and new.receipt_id is not distinct from old.receipt_id then
      v_ok := v_ok + new.ok_qty;
    end if;
    select coalesce(sum(qty), 0) into v_done
      from "invoice item sources" where receipt_id = old.receipt_id;
    if v_done > v_ok then
      raise exception 'Already invoiced from this receipt (%) is more than its FI OK would be (%).', v_done, v_ok
        using errcode = 'check_violation';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end $fn$;

drop trigger if exists "trg_guard_invoiced_inspection" on "final inspection logs";
create trigger "trg_guard_invoiced_inspection"
  before update or delete on "final inspection logs"
  for each row execute function guard_invoiced_inspection();


-- 4. create_invoice ----------------------------------------------------------
create or replace function create_invoice(p_header jsonb, p_lines jsonb)
returns uuid
language plpgsql
security invoker
set search_path = public
as $fn$
declare
  v_id        uuid;
  v_item_id   uuid;
  v_no        text := nullif(trim(p_header->>'invoice_no'), '');
  v_customer  uuid := nullif(p_header->>'customer_id', '')::uuid;
  v_line      jsonb;
  v_pos       bigint;
  v_product   uuid;
  v_qty       integer;
  v_owner     uuid;
  v_part      text;
  v_last_type text;
  v_sources   jsonb;
  v_src_total bigint;
begin
  if v_no is null then
    raise exception 'Invoice No is required.' using errcode = 'check_violation';
  end if;
  if v_customer is null then
    raise exception 'Customer is required.' using errcode = 'check_violation';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Add at least one line.' using errcode = 'check_violation';
  end if;
  if exists (select 1 from "invoice headers" where lower(invoice_no) = lower(v_no)) then
    raise exception 'Invoice No % already exists.', v_no using errcode = 'unique_violation';
  end if;

  insert into "invoice headers" (invoice_no, invoice_date, customer_id, remarks, created_by)
  values (v_no, (p_header->>'invoice_date')::date, v_customer, nullif(trim(p_header->>'remarks'), ''), auth.uid())
  returning id into v_id;

  for v_line, v_pos in select x, o from jsonb_array_elements(p_lines) with ordinality as t(x, o) loop
    v_product := nullif(v_line->>'product_id', '')::uuid;
    v_qty := (v_line->>'qty')::integer;
    v_sources := coalesce(v_line->'sources', '[]'::jsonb);

    select customer_id, part_no into v_owner, v_part from "products master" where id = v_product;
    if v_product is null or v_part is null then
      raise exception 'Line %: pick a product.', v_pos using errcode = 'check_violation';
    end if;
    if v_owner is distinct from v_customer then
      raise exception 'Line %: % is not a product of this customer.', v_pos, v_part using errcode = 'check_violation';
    end if;
    if v_qty is null or v_qty <= 0 then
      raise exception 'Line %: qty must be more than 0.', v_pos using errcode = 'check_violation';
    end if;

    select step_type into v_last_type
      from "product route steps"
     where product_id = v_product and is_active
     order by step_no desc limit 1;

    insert into "invoice items" (invoice_id, product_id, qty, prod_from, prod_to)
    values (
      v_id, v_product, v_qty,
      case when v_last_type = 'JOBWORK' then null else nullif(v_line->>'prod_from', '')::date end,
      case when v_last_type = 'JOBWORK' then null else nullif(v_line->>'prod_to', '')::date end
    )
    returning id into v_item_id;

    if v_last_type = 'JOBWORK' then
      if jsonb_array_length(v_sources) = 0 then
        raise exception 'Line % (%): job-work product -- pick the inward receipts it comes from.', v_pos, v_part
          using errcode = 'check_violation';
      end if;
      insert into "invoice item sources" (invoice_item_id, receipt_id, qty)
      select v_item_id, (s->>'receipt_id')::uuid, (s->>'qty')::integer
        from jsonb_array_elements(v_sources) as s;
      select coalesce(sum(qty), 0) into v_src_total
        from "invoice item sources" where invoice_item_id = v_item_id;
      if v_src_total <> v_qty then
        raise exception 'Line % (%): receipt qty (%) must add up to the line qty (%).', v_pos, v_part, v_src_total, v_qty
          using errcode = 'check_violation';
      end if;
    elsif jsonb_array_length(v_sources) > 0 then
      raise exception 'Line % (%): in-house product -- no receipts should be picked.', v_pos, v_part
        using errcode = 'check_violation';
    end if;
  end loop;

  return v_id;
end $fn$;

grant execute on function create_invoice(jsonb, jsonb) to authenticated;
