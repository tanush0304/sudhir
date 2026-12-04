-- =====================================================================
-- 010_route_reorder.sql  —  safe route editing
-- Run after 009_product_route.sql. Safe to re-run (create or replace).
--
-- A route step is "in use" once any production log, manual operation log
-- or outward DC ("job order dispatch") of the product carries its step_no.
-- Those rows keep their step_no, so a used step must never be renumbered,
-- change type, move to another product, or be deleted -- that would make
-- old entries point at a different step. Retire a used step with
-- is_active = false instead. New steps can always be added at the end.
--
-- 1. route_step_in_use(product, step_no) -> boolean
-- 2. Trigger on "product route steps" (BEFORE INSERT / UPDATE / DELETE):
--    blocks step_no / step_type / product_id changes and deletes of a used
--    step, and a NEW step numbered at or before the last used step (it would
--    change where that step's pieces come from).
-- 3. reorder_route_steps(p_product_id, p_order uuid[]):
--    p_order = ALL the product's step ids in the new order. The product's
--    existing step numbers (sorted) are handed out in that order, so steps
--    that don't move keep their number. Fails if a used step would get a
--    different number. Runs in one transaction (temporary numbers in
--    between). security invoker: RLS applies -- admin only.
-- =====================================================================

create or replace function route_step_in_use(p_product_id uuid, p_step_no smallint)
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select exists (select 1 from "production logs"       where product_id = p_product_id and step_no = p_step_no)
      or exists (select 1 from "manual operation logs" where product_id = p_product_id and step_no = p_step_no)
      or exists (select 1 from "job order dispatch"    where product_id = p_product_id and step_no = p_step_no);
$fn$;

grant execute on function route_step_in_use(uuid, smallint) to authenticated;


create or replace function guard_route_step_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_last_used smallint;
begin
  -- a new step, or an unused step given a new number (not via
  -- reorder_route_steps, which never crosses a used step), must come after
  -- every used step
  if tg_op = 'INSERT'
     or (tg_op = 'UPDATE' and new.step_no is distinct from old.step_no
         and not route_step_in_use(old.product_id, old.step_no)
         and current_setting('app.route_reorder', true) is distinct from 'on') then
    select max(step_no) into v_last_used from (
      select step_no from "production logs"       where product_id = new.product_id
      union all
      select step_no from "manual operation logs" where product_id = new.product_id
      union all
      select step_no from "job order dispatch"    where product_id = new.product_id
    ) u;
    if v_last_used is not null and new.step_no <= v_last_used then
      raise exception 'New steps must come after step % (the last step with entries).', v_last_used
        using errcode = 'check_violation';
    end if;
    if tg_op = 'INSERT' then
      return new;
    end if;
  end if;

  if tg_op = 'DELETE' then
    if route_step_in_use(old.product_id, old.step_no) then
      raise exception 'Step % is used by production / manual entries or DCs and can''t be removed -- set it inactive instead.', old.step_no
        using errcode = 'check_violation';
    end if;
    return old;
  end if;

  if (new.step_no is distinct from old.step_no
      or new.step_type is distinct from old.step_type
      or new.product_id is distinct from old.product_id)
     and route_step_in_use(old.product_id, old.step_no) then
    raise exception 'Step % is used by production / manual entries or DCs: its number and type can''t change -- set it inactive and add a new step instead.', old.step_no
      using errcode = 'check_violation';
  end if;
  return new;
end $fn$;

drop trigger if exists "trg_guard_route_step_change" on "product route steps";
create trigger "trg_guard_route_step_change"
  before insert or update or delete on "product route steps"
  for each row execute function guard_route_step_change();


create or replace function reorder_route_steps(p_product_id uuid, p_order uuid[])
returns void
language plpgsql
security invoker
set search_path = public
as $fn$
declare
  v_ids      uuid[];
  v_numbers  smallint[];
  v_temp     integer;
  r          record;
begin
  select array_agg(id order by step_no), array_agg(step_no order by step_no)
    into v_ids, v_numbers
    from "product route steps" where product_id = p_product_id;

  if v_ids is null then
    raise exception 'This product has no route steps.' using errcode = 'check_violation';
  end if;
  if coalesce(array_length(p_order, 1), 0) <> array_length(v_ids, 1)
     or exists (select unnest(v_ids) except select unnest(p_order))
     or exists (select unnest(p_order) except select unnest(v_ids)) then
    raise exception 'The new order must list every step of the product exactly once.' using errcode = 'check_violation';
  end if;

  -- new number of each step = the i-th smallest existing number
  create temp table if not exists _route_reorder (id uuid primary key, old_no smallint, new_no smallint) on commit drop;
  delete from _route_reorder;
  insert into _route_reorder (id, old_no, new_no)
  select o.id, s.step_no, v_numbers[o.pos]
    from unnest(p_order) with ordinality as o(id, pos)
    join "product route steps" s on s.id = o.id;

  for r in select * from _route_reorder where old_no <> new_no loop
    if route_step_in_use(p_product_id, r.old_no) then
      raise exception 'Step % is used by production / manual entries or DCs and can''t move -- only steps without entries can be reordered.', r.old_no
        using errcode = 'check_violation';
    end if;
  end loop;

  -- reorder hands out existing numbers and never moves a used step, so the
  -- trigger's "after the last used step" rule is skipped for its updates
  perform set_config('app.route_reorder', 'on', true);

  -- two passes so the unique (product_id, step_no) never clashes
  select coalesce(max(step_no), 0) into v_temp from "product route steps" where product_id = p_product_id;
  if v_temp + array_length(v_ids, 1) > 32767 then
    raise exception 'Step numbers are too large to reorder.' using errcode = 'check_violation';
  end if;
  update "product route steps" s
     set step_no = v_temp + x.rn
    from (select id, row_number() over (order by new_no) as rn from _route_reorder where old_no <> new_no) x
   where s.id = x.id;
  update "product route steps" s
     set step_no = x.new_no
    from _route_reorder x
   where s.id = x.id and x.old_no <> x.new_no;

  perform set_config('app.route_reorder', 'off', true);
end $fn$;

grant execute on function reorder_route_steps(uuid, uuid[]) to authenticated;
