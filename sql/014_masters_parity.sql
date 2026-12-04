-- =====================================================================
-- 014_masters_parity.sql  —  Customer / Supplier / Vendor / Machine masters
-- Run after 013_views.sql. Safe to re-run. One transaction.
--
-- Only ADDS: no column is dropped or renamed. Existing names stay
-- (code, name, gst_no, address, machine_type, is_active); the screens show
-- the demo's labels.
--
--  1. "customers master": contact, registered + delivery address,
--     statutory and commercial columns; currency check.
--  2. "vendors master": code (backfilled VEN-001... in name order, then
--     not null + unique), contact, statutory, commercial, bank columns.
--  3. "machines master": manufacturer, model, chuck_dia, x_axis, y_axis,
--     fifth_axis, dia, remarks (all free text). machine_type is shown as
--     "Category".
--  4. "suppliers master" (new): raw-material suppliers.
--  5. "customer delivery addresses" (new): many per customer, one default,
--     deactivate instead of delete; backfilled from the delivery_* columns.
--  6. "vendor job work types" (new): vendor <-> "job work master".
--     Each vendor's old free-text `process` becomes a link (matched to Job
--     Work Master by name, case-insensitive; a process with no match is
--     added to Job Work Master first). The `process` column is KEPT.
--  7. "machine operations" (new): machine <-> "operations master".
--  8. Format checks when the value is not blank -- GSTIN, PAN, 6-digit
--     pincode, email, IFSC -- added NOT VALID on existing tables (old rows
--     aren't checked; inserts and updates are).
--  9. RLS for the new tables: read = active user; write = admin (like the
--     other masters); link tables are replaced as a whole on save.
-- =====================================================================

begin;

-- Pattern constants (also in frontend/src/utils/masterValidation.js):
--   GSTIN   ^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$
--   PAN     ^[A-Z]{5}[0-9]{4}[A-Z]$
--   PINCODE ^[0-9]{6}$
--   IFSC    ^[A-Z]{4}0[A-Z0-9]{6}$
--   EMAIL   ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$

-- Adds a NOT VALID check constraint unless one with that name exists.
create or replace function pg_temp.add_check(p_table text, p_name text, p_expr text)
returns void language plpgsql as $fn$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = p_name and conrelid = format('%I', p_table)::regclass
  ) then
    execute format('alter table %I add constraint %I check (%s) not valid', p_table, p_name, p_expr);
  end if;
end $fn$;


-- ---------------------------------------------------------------------
-- 1. Customers
-- ---------------------------------------------------------------------
alter table "customers master"
  add column if not exists contact_person      text,
  add column if not exists mobile_no           text,
  add column if not exists email               text,
  add column if not exists alt_contact_no      text,
  add column if not exists registered_city     text,
  add column if not exists registered_state    text,
  add column if not exists registered_pincode  text,
  add column if not exists registered_country  text,
  add column if not exists delivery_address    text,
  add column if not exists delivery_city       text,
  add column if not exists delivery_state      text,
  add column if not exists delivery_pincode    text,
  add column if not exists delivery_country    text,
  add column if not exists pan_no              text,
  add column if not exists udyam_no            text,
  add column if not exists gst_registered      boolean,
  add column if not exists payment_terms       text,
  add column if not exists credit_period       text,
  add column if not exists currency            text;

select pg_temp.add_check('customers master', 'customers_currency_check', $$currency is null or currency in ('INR','USD','EURO')$$);
select pg_temp.add_check('customers master', 'customers_gst_no_format', $$gst_no is null or gst_no ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$'$$);
select pg_temp.add_check('customers master', 'customers_pan_no_format', $$pan_no is null or pan_no ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'$$);
select pg_temp.add_check('customers master', 'customers_email_format', $$email is null or email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'$$);
select pg_temp.add_check('customers master', 'customers_registered_pincode_format', $$registered_pincode is null or registered_pincode ~ '^[0-9]{6}$'$$);
select pg_temp.add_check('customers master', 'customers_delivery_pincode_format', $$delivery_pincode is null or delivery_pincode ~ '^[0-9]{6}$'$$);


-- ---------------------------------------------------------------------
-- 2. Vendors (job-work)
-- ---------------------------------------------------------------------
alter table "vendors master"
  add column if not exists code             text,
  add column if not exists contact_person   text,
  add column if not exists mobile_no        text,
  add column if not exists email            text,
  add column if not exists pan_no           text,
  add column if not exists udyam_no         text,
  add column if not exists gst_category     text,
  add column if not exists tds_applicable   boolean,
  add column if not exists payment_terms    text,
  add column if not exists credit_period    text,
  add column if not exists bank_account_no  text,
  add column if not exists bank_name        text,
  add column if not exists ifsc_code        text;

-- Backfill VEN-001, VEN-002 ... in name order, after any number already used.
with base as (
  select coalesce(max(substring(code from '^VEN-([0-9]+)$')::int), 0) as n
    from "vendors master"
),
todo as (
  select id, row_number() over (order by name, id) as rn
    from "vendors master" where code is null or btrim(code) = ''
)
update "vendors master" v
   set code = 'VEN-' || lpad((base.n + todo.rn)::text, 3, '0')
  from todo, base
 where v.id = todo.id;

alter table "vendors master" alter column code set not null;
do $do$ begin
  if not exists (select 1 from pg_constraint where conname = 'vendors_code_key') then
    alter table "vendors master" add constraint vendors_code_key unique (code);
  end if;
end $do$;

select pg_temp.add_check('vendors master', 'vendors_gst_category_check', $$gst_category is null or gst_category in ('Registered','Unregistered','Composition')$$);
select pg_temp.add_check('vendors master', 'vendors_gst_no_format', $$gst_no is null or gst_no ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$'$$);
select pg_temp.add_check('vendors master', 'vendors_pan_no_format', $$pan_no is null or pan_no ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'$$);
select pg_temp.add_check('vendors master', 'vendors_email_format', $$email is null or email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'$$);
select pg_temp.add_check('vendors master', 'vendors_ifsc_format', $$ifsc_code is null or ifsc_code ~ '^[A-Z]{4}0[A-Z0-9]{6}$'$$);


-- ---------------------------------------------------------------------
-- 3. Machines
-- ---------------------------------------------------------------------
alter table "machines master"
  add column if not exists manufacturer  text,
  add column if not exists model         text,
  add column if not exists chuck_dia     text,
  add column if not exists x_axis        text,
  add column if not exists y_axis        text,
  add column if not exists fifth_axis    text,
  add column if not exists dia           text,
  add column if not exists remarks       text;


-- ---------------------------------------------------------------------
-- 4. Suppliers (raw material)
-- ---------------------------------------------------------------------
create table if not exists "suppliers master" (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique,
  name             text not null,
  address          text,
  contact_person   text,
  mobile_no        text,
  email            text,
  alt_contact_no   text,
  gst_no           text,
  pan_no           text,
  udyam_no         text,
  gst_category     text,
  tds_applicable   boolean,
  payment_terms    text,
  credit_period    text,
  bank_account_no  text,
  bank_name        text,
  ifsc_code        text,
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint suppliers_code_not_blank check (btrim(code) <> ''),
  constraint suppliers_name_not_blank check (btrim(name) <> ''),
  constraint suppliers_gst_category_check check (gst_category is null or gst_category in ('Registered','Unregistered','Composition')),
  constraint suppliers_gst_no_format check (gst_no is null or gst_no ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$'),
  constraint suppliers_pan_no_format check (pan_no is null or pan_no ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  constraint suppliers_email_format check (email is null or email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  constraint suppliers_ifsc_format check (ifsc_code is null or ifsc_code ~ '^[A-Z]{4}0[A-Z0-9]{6}$')
);

drop trigger if exists "trg_suppliers_master_updated" on "suppliers master";
create trigger "trg_suppliers_master_updated"
  before update on "suppliers master"
  for each row execute function set_updated_at();


-- ---------------------------------------------------------------------
-- 5. Customer delivery addresses
-- ---------------------------------------------------------------------
create table if not exists "customer delivery addresses" (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references "customers master"(id),
  label        text not null,
  address      text,
  city         text,
  state        text,
  pincode      text,
  country      text,
  gstin        text,
  is_default   boolean not null default false,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint delivery_addresses_label_not_blank check (btrim(label) <> ''),
  constraint delivery_addresses_label_length check (char_length(label) <= 60),
  constraint delivery_addresses_pincode_format check (pincode is null or pincode ~ '^[0-9]{6}$'),
  constraint delivery_addresses_gstin_format check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$'),
  constraint delivery_addresses_default_active check (not is_default or is_active)
);

-- Label unique per customer (case-insensitive); one default per customer.
create unique index if not exists delivery_addresses_customer_label_key
  on "customer delivery addresses" (customer_id, lower(btrim(label)));
create unique index if not exists delivery_addresses_one_default
  on "customer delivery addresses" (customer_id) where is_default;

drop trigger if exists "trg_customer_delivery_addresses_updated" on "customer delivery addresses";
create trigger "trg_customer_delivery_addresses_updated"
  before update on "customer delivery addresses"
  for each row execute function set_updated_at();

-- Backfill: a customer's delivery_* address -> one 'Default' row (once).
-- A pincode that isn't 6 digits is left out (fix it in the master).
insert into "customer delivery addresses" (customer_id, label, address, city, state, pincode, country, is_default, is_active)
select c.id, 'Default', btrim(c.delivery_address),
       nullif(btrim(c.delivery_city), ''), nullif(btrim(c.delivery_state), ''),
       case when regexp_replace(coalesce(c.delivery_pincode, ''), '\s', '', 'g') ~ '^[0-9]{6}$'
            then regexp_replace(c.delivery_pincode, '\s', '', 'g') end,
       nullif(btrim(c.delivery_country), ''), true, true
  from "customers master" c
 where nullif(btrim(c.delivery_address), '') is not null
   and not exists (select 1 from "customer delivery addresses" a where a.customer_id = c.id);


-- ---------------------------------------------------------------------
-- 6. Vendor job work types (+ old `process` -> links)
-- ---------------------------------------------------------------------
create table if not exists "vendor job work types" (
  id           uuid primary key default gen_random_uuid(),
  vendor_id    uuid not null references "vendors master"(id) on delete cascade,
  job_work_id  uuid not null references "job work master"(id),
  created_at   timestamptz not null default now(),
  unique (vendor_id, job_work_id)
);

-- A vendor process with no Job Work Master row is added there first.
insert into "job work master" (process)
select distinct on (lower(btrim(v.process))) btrim(v.process)
  from "vendors master" v
 where nullif(btrim(v.process), '') is not null
   and not exists (select 1 from "job work master" j where lower(btrim(j.process)) = lower(btrim(v.process)))
 order by lower(btrim(v.process)), btrim(v.process);

insert into "vendor job work types" (vendor_id, job_work_id)
select v.id, j.id
  from "vendors master" v
  join "job work master" j on lower(btrim(j.process)) = lower(btrim(v.process))
 where nullif(btrim(v.process), '') is not null
on conflict (vendor_id, job_work_id) do nothing;


-- ---------------------------------------------------------------------
-- 7. Machine operations
-- ---------------------------------------------------------------------
create table if not exists "machine operations" (
  id            uuid primary key default gen_random_uuid(),
  machine_id    uuid not null references "machines master"(id) on delete cascade,
  operation_id  uuid not null references "operations master"(id),
  created_at    timestamptz not null default now(),
  unique (machine_id, operation_id)
);


-- ---------------------------------------------------------------------
-- 9. RLS + grants for the new tables
-- ---------------------------------------------------------------------
do $do$
declare t text;
begin
  foreach t in array array['suppliers master', 'customer delivery addresses', 'vendor job work types', 'machine operations'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists %I on %I', 'read_'   || replace(t, ' ', '_'), t);
    execute format('drop policy if exists %I on %I', 'insert_' || replace(t, ' ', '_'), t);
    execute format('drop policy if exists %I on %I', 'update_' || replace(t, ' ', '_'), t);
    execute format('drop policy if exists %I on %I', 'delete_' || replace(t, ' ', '_'), t);
    execute format('create policy %I on %I for select to authenticated using (is_active_user())', 'read_' || replace(t, ' ', '_'), t);
    execute format('create policy %I on %I for insert to authenticated with check (has_role(array[''admin'']))', 'insert_' || replace(t, ' ', '_'), t);
    execute format('create policy %I on %I for update to authenticated using (has_role(array[''admin''])) with check (has_role(array[''admin'']))', 'update_' || replace(t, ' ', '_'), t);
    execute format('create policy %I on %I for delete to authenticated using (has_role(array[''admin'']))', 'delete_' || replace(t, ' ', '_'), t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
  end loop;
end $do$;

commit;
