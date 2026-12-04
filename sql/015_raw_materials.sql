-- =====================================================================
-- 015_raw_materials.sql  —  Raw Material Master, RM Receipt (GRN), RM Issue
-- Run after 014_masters_parity.sql. Safe to re-run. One transaction.
--
-- Only ADDS: no column is dropped or renamed.
--
--  1. "raw materials master": code, name, grade, Dia / A/F, inner dia (tubes),
--     category, type (Round / Hexagonal / Tube / Bar ...), colour code,
--     length / width / thickness, UoM, RM source, opening stock, min stock.
--  2. "raw material suppliers" (new): raw material <-> "suppliers master",
--     with price and lead time (as the demo's "Suppliers for this Material").
--  3. "products master".raw_material_id -> raw materials master. Backfilled
--     from the old free-text raw_material where it matches exactly one RM by
--     code or name (case-insensitive). Unmatched text stays unlinked and is
--     listed in a NOTICE. The raw_material text column is KEPT. Re-running
--     015 after RMs are entered links what matches then.
--  4. "rm receipts" (GRN) and "rm issues".
--  5. Stock guard: opening + received - issued per RM can never go below 0.
--     Checked after an issue is added / changed, a receipt is changed /
--     deleted, or opening stock is changed; the RM row is locked first so
--     two saves at once can't both pass. UoM can't change once used.
--  6. v_rm_stock (security_invoker): per RM opening, received, issued,
--     balance, below_min.
--  7. RLS: read = active user. Masters (RM + supplier link): write = admin.
--     Receipts / issues: insert + update = admin, stores; delete = admin.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Raw materials master
-- ---------------------------------------------------------------------
create table if not exists "raw materials master" (
  id             uuid primary key default gen_random_uuid(),
  rm_code        text not null,
  name           text not null,
  grade          text,
  dia_mm         numeric(10,3),        -- "Dia / A/F (mm)": across-flats for hex bars
  inner_dia_mm   numeric(10,3),        -- tubes
  category       text,
  rm_type        text,                 -- Round, Hexagonal, Tube, Bar, Sheet ...
  colour_code    text,                 -- end-paint colour: Blue, Yellow, Red ...
  length_m       numeric(10,3),
  width          numeric(10,3),
  thickness      numeric(10,3),
  uom            text not null,
  rm_source      text,
  opening_stock  numeric(12,3),        -- blank = 0
  min_stock      numeric(12,3),        -- blank = no low-stock flag
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint rm_code_not_blank     check (btrim(rm_code) <> ''),
  constraint rm_code_length        check (char_length(btrim(rm_code)) <= 30),
  constraint rm_name_not_blank     check (btrim(name) <> ''),
  constraint rm_uom_not_blank      check (btrim(uom) <> ''),
  constraint rm_dia_positive       check (dia_mm is null or dia_mm > 0),
  constraint rm_inner_dia_check    check (inner_dia_mm is null or (inner_dia_mm > 0 and dia_mm is not null and inner_dia_mm < dia_mm)),
  constraint rm_length_positive    check (length_m is null or length_m > 0),
  constraint rm_width_positive     check (width is null or width > 0),
  constraint rm_thickness_positive check (thickness is null or thickness > 0),
  constraint rm_opening_non_neg    check (opening_stock is null or opening_stock >= 0),
  constraint rm_min_non_neg        check (min_stock is null or min_stock >= 0),
  constraint rm_source_check       check (rm_source is null or rm_source in ('Trading','Manufacturing'))
);

create unique index if not exists raw_materials_code_key
  on "raw materials master" (lower(btrim(rm_code)));

drop trigger if exists "trg_raw_materials_master_updated" on "raw materials master";
create trigger "trg_raw_materials_master_updated"
  before update on "raw materials master"
  for each row execute function set_updated_at();


-- ---------------------------------------------------------------------
-- 2. Raw material suppliers (price, lead time)
-- ---------------------------------------------------------------------
create table if not exists "raw material suppliers" (
  id               uuid primary key default gen_random_uuid(),
  raw_material_id  uuid not null references "raw materials master"(id) on delete cascade,
  supplier_id      uuid not null references "suppliers master"(id),
  price            numeric(12,2) check (price is null or price >= 0),
  lead_time_days   integer check (lead_time_days is null or lead_time_days >= 0),
  created_at       timestamptz not null default now(),
  unique (raw_material_id, supplier_id)
);


-- ---------------------------------------------------------------------
-- 3. Product Master: raw material -> RM master
-- ---------------------------------------------------------------------
alter table "products master"
  add column if not exists raw_material_id uuid references "raw materials master"(id);
create index if not exists products_raw_material_idx on "products master" (raw_material_id);

-- Link only when the text matches exactly one RM (by code or name).
with hits as (
  select p.id as product_id, (array_agg(distinct m.id))[1] as rm_id, count(distinct m.id) as n
    from "products master" p
    join "raw materials master" m
      on lower(btrim(m.rm_code)) = lower(btrim(p.raw_material))
      or lower(btrim(m.name))    = lower(btrim(p.raw_material))
   where p.raw_material_id is null
     and nullif(btrim(p.raw_material), '') is not null
   group by p.id
)
update "products master" p
   set raw_material_id = hits.rm_id
  from hits
 where p.id = hits.product_id and hits.n = 1;

do $do$
declare r record;
begin
  for r in
    select btrim(raw_material) as txt, count(*) as products
      from "products master"
     where raw_material_id is null and nullif(btrim(raw_material), '') is not null
     group by btrim(raw_material)
     order by 1
  loop
    raise notice 'Raw material "%" (% product(s)) is not linked: no single RM with that code or name.', r.txt, r.products;
  end loop;
end $do$;


-- ---------------------------------------------------------------------
-- 4. Receipts (GRN) and issues
-- ---------------------------------------------------------------------
create table if not exists "rm receipts" (
  id               uuid primary key default gen_random_uuid(),
  grn_no           text not null,
  grn_date         date not null,
  supplier_id      uuid not null references "suppliers master"(id),
  supplier_doc_no  text,               -- supplier invoice / DC no
  raw_material_id  uuid not null references "raw materials master"(id),
  qty              numeric(12,3) not null check (qty > 0),
  heat_no          text,               -- heat / batch no
  received_by      uuid references "employees master"(id),
  remarks          text,
  created_by       uuid default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint rm_receipts_grn_no_not_blank check (btrim(grn_no) <> '')
);
create unique index if not exists rm_receipts_grn_no_key on "rm receipts" (lower(btrim(grn_no)));
create index if not exists rm_receipts_rm_idx on "rm receipts" (raw_material_id);

create table if not exists "rm issues" (
  id               uuid primary key default gen_random_uuid(),
  issue_no         text not null,
  issue_date       date not null,
  raw_material_id  uuid not null references "raw materials master"(id),
  qty              numeric(12,3) not null check (qty > 0),
  product_id       uuid references "products master"(id),   -- issued to (optional)
  machine_id       uuid references "machines master"(id),   -- issued to (optional)
  issued_by        uuid references "employees master"(id),
  remarks          text,
  created_by       uuid default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint rm_issues_issue_no_not_blank check (btrim(issue_no) <> '')
);
create unique index if not exists rm_issues_issue_no_key on "rm issues" (lower(btrim(issue_no)));
create index if not exists rm_issues_rm_idx on "rm issues" (raw_material_id);

drop trigger if exists "trg_rm_receipts_updated" on "rm receipts";
create trigger "trg_rm_receipts_updated" before update on "rm receipts"
  for each row execute function set_updated_at();
drop trigger if exists "trg_rm_issues_updated" on "rm issues";
create trigger "trg_rm_issues_updated" before update on "rm issues"
  for each row execute function set_updated_at();


-- ---------------------------------------------------------------------
-- 5. Stock guard
-- ---------------------------------------------------------------------
-- Balance of one RM now (opening + received - issued).
create or replace function rm_balance(p_rm uuid)
returns numeric language sql stable as $fn$
  select coalesce((select opening_stock from "raw materials master" where id = p_rm), 0)
       + coalesce((select sum(qty) from "rm receipts" where raw_material_id = p_rm), 0)
       - coalesce((select sum(qty) from "rm issues"   where raw_material_id = p_rm), 0)
$fn$;

-- Locks the RM row (so concurrent saves for it run one after another), then
-- refuses the change if the balance is now below zero. AFTER trigger: the
-- row's own change is already counted.
-- security definer: a stores user can't UPDATE the RM master under RLS, and
-- `select ... for update` only sees rows the UPDATE policy allows -- so the
-- lock (and the sums) must not run as the caller. It only reads and locks.
create or replace function check_rm_stock()
returns trigger language plpgsql security definer set search_path = public as $fn$
declare
  v_rm    uuid;
  v_code  text;
  v_bal   numeric;
  v_ids   uuid[];
begin
  if tg_table_name = 'raw materials master' then
    v_ids := array[new.id];
  elsif tg_op = 'INSERT' then
    v_ids := array[new.raw_material_id];
  elsif tg_op = 'DELETE' then
    v_ids := array[old.raw_material_id];
  else
    v_ids := array[old.raw_material_id, new.raw_material_id];
  end if;

  for v_rm in select distinct x from unnest(v_ids) x where x is not null order by x loop
    select rm_code into v_code from "raw materials master" where id = v_rm for update;
    v_bal := rm_balance(v_rm);
    if v_bal < 0 then
      -- Nested ifs: NEW only has raw_material_id / qty on the issue table.
      if tg_table_name = 'rm issues' and tg_op <> 'DELETE' then
        if new.raw_material_id = v_rm then
          raise exception 'Quantity issued (%) is more than the current stock of % (%).',
            new.qty, v_code,
            v_bal + new.qty - case when tg_op = 'UPDATE' and old.raw_material_id = v_rm then old.qty else 0 end
            using errcode = '23514';
        end if;
      end if;
      raise exception 'This change would take the stock of % below zero (balance %).', v_code, v_bal
        using errcode = '23514';
    end if;
  end loop;
  return null;
end $fn$;

drop trigger if exists "trg_rm_issues_stock" on "rm issues";
create trigger "trg_rm_issues_stock"
  after insert or update of qty, raw_material_id on "rm issues"
  for each row execute function check_rm_stock();

drop trigger if exists "trg_rm_receipts_stock" on "rm receipts";
create trigger "trg_rm_receipts_stock"
  after update of qty, raw_material_id or delete on "rm receipts"
  for each row execute function check_rm_stock();

drop trigger if exists "trg_rm_opening_stock" on "raw materials master";
create trigger "trg_rm_opening_stock"
  after update of opening_stock on "raw materials master"
  for each row when (new.opening_stock is distinct from old.opening_stock)
  execute function check_rm_stock();

-- UoM can't change once the RM has a receipt or issue (stock is one number).
create or replace function guard_rm_uom()
returns trigger language plpgsql as $fn$
begin
  if new.uom is distinct from old.uom
     and (exists (select 1 from "rm receipts" where raw_material_id = old.id)
       or exists (select 1 from "rm issues"   where raw_material_id = old.id)) then
    raise exception 'The UoM of % can''t change: it already has receipts or issues.', old.rm_code
      using errcode = '23514';
  end if;
  return new;
end $fn$;

drop trigger if exists "trg_rm_uom_lock" on "raw materials master";
create trigger "trg_rm_uom_lock"
  before update of uom on "raw materials master"
  for each row execute function guard_rm_uom();


-- ---------------------------------------------------------------------
-- 6. Stock view
-- ---------------------------------------------------------------------
create or replace view v_rm_stock with (security_invoker = true) as
select m.id                              as raw_material_id,
       m.rm_code,
       m.name,
       m.uom,
       m.min_stock,
       m.is_active,
       coalesce(m.opening_stock, 0)      as opening,
       coalesce(r.qty, 0)                as received,
       coalesce(i.qty, 0)                as issued,
       coalesce(m.opening_stock, 0) + coalesce(r.qty, 0) - coalesce(i.qty, 0) as balance,
       (m.min_stock is not null
        and coalesce(m.opening_stock, 0) + coalesce(r.qty, 0) - coalesce(i.qty, 0) < m.min_stock) as below_min
  from "raw materials master" m
  left join (select raw_material_id, sum(qty) as qty from "rm receipts" group by raw_material_id) r on r.raw_material_id = m.id
  left join (select raw_material_id, sum(qty) as qty from "rm issues"   group by raw_material_id) i on i.raw_material_id = m.id;

grant select on v_rm_stock to authenticated;


-- ---------------------------------------------------------------------
-- 7. RLS + grants
-- ---------------------------------------------------------------------
do $do$
declare
  t      text;
  writer text;
  p      text;
begin
  foreach t in array array['raw materials master', 'raw material suppliers', 'rm receipts', 'rm issues'] loop
    writer := case when t in ('rm receipts', 'rm issues') then 'array[''admin'',''stores'']' else 'array[''admin'']' end;
    p := replace(t, ' ', '_');
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists %I on %I', 'read_'   || p, t);
    execute format('drop policy if exists %I on %I', 'insert_' || p, t);
    execute format('drop policy if exists %I on %I', 'update_' || p, t);
    execute format('drop policy if exists %I on %I', 'delete_' || p, t);
    execute format('create policy %I on %I for select to authenticated using (is_active_user())', 'read_' || p, t);
    execute format('create policy %I on %I for insert to authenticated with check (has_role(%s))', 'insert_' || p, t, writer);
    execute format('create policy %I on %I for update to authenticated using (has_role(%s)) with check (has_role(%s))', 'update_' || p, t, writer, writer);
    execute format('create policy %I on %I for delete to authenticated using (has_role(array[''admin'']))', 'delete_' || p, t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
  end loop;
end $do$;

commit;
