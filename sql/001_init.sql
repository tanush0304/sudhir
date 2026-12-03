-- =====================================================================
-- 001_init.sql  —  Production & Dispatch Data System (initial schema)
-- Run once in Supabase SQL Editor on a fresh project.
-- Table names are lowercase with spaces -> always "double-quote" them.
-- RLS policies -> 002_rls.sql   |   Grants -> 003_grants.sql   |   Stock / PPM views -> 007 (planned)
-- =====================================================================

-- ---------- helper: auto-update updated_at ----------
create or replace function set_updated_at()
returns trigger language plpgsql as $fn$
begin
  new.updated_at = now();
  return new;
end $fn$;


-- =====================================================================
-- USERS
-- =====================================================================
create table "app users" (
  id             uuid primary key references auth.users(id) on delete cascade,
  full_name      text not null,
  employee_code  text unique,
  role           text not null default 'viewer'
                 check (role in ('admin','data_entry','stores','quality','accounts','operator','viewer')),
  is_active      boolean not null default true,
  access_until   date,                          -- for temp / contract staff
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);


-- =====================================================================
-- MASTERS
-- =====================================================================
create table "customers master" (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  name        text not null,
  gst_no      text,
  address     text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table "vendors master" (                -- job-work vendors
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  process     text,                            -- plating, heat treatment ...
  gst_no      text,
  address     text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table "products master" (
  id              uuid primary key default gen_random_uuid(),
  part_no         text not null unique,
  name            text not null,
  customer_id     uuid references "customers master"(id),
  raw_material    text,
  cycle_time_sec  numeric(8,2) check (cycle_time_sec > 0),   -- optional, for efficiency (moved to "cycle time master" and dropped in 006)
  lot_size        integer check (lot_size > 0),               -- job-work send alert
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table "machines master" (
  id                  uuid primary key default gen_random_uuid(),
  code                text not null unique,        -- CNC-03, VMC-01 ...
  name                text,
  machine_type        text,                        -- CNC / VMC / sliding head / milling
  default_product_id  uuid references "products master"(id),   -- pre-filled, always editable
  is_active           boolean not null default true,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create table "product job work steps" (         -- no rows = fully in-house product
  id                 uuid primary key default gen_random_uuid(),
  product_id         uuid not null references "products master"(id) on delete cascade,
  step_no            smallint not null check (step_no > 0),
  process            text not null,
  default_vendor_id  uuid references "vendors master"(id),
  unique (product_id, step_no)
);

create table "reasons master" (                 -- dropdown lists
  id           uuid primary key default gen_random_uuid(),
  reason_type  text not null check (reason_type in ('REJECTION','DOWNTIME')),
  reason       text not null,
  is_active    boolean not null default true,
  unique (reason_type, reason)
);

create table "employees master" (               -- operators: names only, no login
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  code        text unique,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);


-- =====================================================================
-- DAILY PRODUCTION
-- =====================================================================
create table "production logs" (
  id                   uuid primary key default gen_random_uuid(),
  entry_date           date not null,
  machine_id           uuid not null references "machines master"(id),
  product_id           uuid not null references "products master"(id),
  operator_id          uuid references "employees master"(id),
  shift_hours          numeric(4,1) not null default 8 check (shift_hours between 0 and 24),  -- 8+2 => 10
  lunch_min            integer not null default 0 check (lunch_min >= 0),
  produced_qty         integer not null default 0 check (produced_qty >= 0),
  rejected_qty         integer not null default 0 check (rejected_qty >= 0),
  rejection_reason_id  uuid references "reasons master"(id),
  downtime_min         integer not null default 0 check (downtime_min >= 0),
  downtime_reason_id   uuid references "reasons master"(id),
  remarks              text,
  entered_by           uuid references "app users"(id),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (entry_date, machine_id, product_id)   -- changeover = 2nd row with other product
);


-- =====================================================================
-- JOB WORK (DCs)
-- =====================================================================
create table "job order dispatch" (             -- outward DC
  id          uuid primary key default gen_random_uuid(),
  dc_no       text not null unique,
  dc_date     date not null,
  vendor_id   uuid not null references "vendors master"(id),
  product_id  uuid not null references "products master"(id),
  step_no     smallint not null default 1,
  qty         integer not null check (qty > 0),
  prod_from   date,                             -- traceability: production range
  prod_to     date,
  remarks     text,
  created_by  uuid references "app users"(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (prod_to is null or prod_from is null or prod_to >= prod_from)
);

create table "job order receipt" (              -- inward DC; many rows = partial returns
  id                 uuid primary key default gen_random_uuid(),
  dispatch_id        uuid not null references "job order dispatch"(id),
  vendor_dc_no       text,
  receipt_date       date not null,
  received_qty       integer not null check (received_qty >= 0),
  vendor_reject_qty  integer not null default 0 check (vendor_reject_qty >= 0),
  remarks            text,
  created_by         uuid references "app users"(id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);


-- =====================================================================
-- FINAL INSPECTION
-- =====================================================================
create table "final inspection logs" (
  id               uuid primary key default gen_random_uuid(),
  inspection_date  date not null,
  product_id       uuid not null references "products master"(id),
  receipt_id       uuid references "job order receipt"(id),   -- null for in-house products
  inspected_qty    integer not null check (inspected_qty >= 0),
  ok_qty           integer not null check (ok_qty >= 0),
  rejected_qty     integer not null default 0 check (rejected_qty >= 0),
  inspected_by     uuid references "app users"(id),
  remarks          text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (ok_qty + rejected_qty = inspected_qty)
);

create table "final inspection rejections" (    -- reason-wise split
  id             uuid primary key default gen_random_uuid(),
  inspection_id  uuid not null references "final inspection logs"(id) on delete cascade,
  reason_id      uuid not null references "reasons master"(id),
  qty            integer not null check (qty > 0)
);


-- =====================================================================
-- DISPATCH & COMPLAINTS
-- =====================================================================
create table "invoice headers" (
  id            uuid primary key default gen_random_uuid(),
  invoice_no    text not null unique,
  invoice_date  date not null,
  customer_id   uuid not null references "customers master"(id),
  remarks       text,
  created_by    uuid references "app users"(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table "invoice items" (
  id          uuid primary key default gen_random_uuid(),
  invoice_id  uuid not null references "invoice headers"(id) on delete cascade,
  product_id  uuid not null references "products master"(id),
  qty         integer not null check (qty > 0),
  prod_from   date,                             -- in-house products: production range
  prod_to     date
);

create table "invoice item sources" (           -- job-work products: which inward DC(s)
  id               uuid primary key default gen_random_uuid(),
  invoice_item_id  uuid not null references "invoice items"(id) on delete cascade,
  receipt_id       uuid not null references "job order receipt"(id),
  qty              integer not null check (qty > 0)
);

create table "customer complaints" (
  id               uuid primary key default gen_random_uuid(),
  invoice_item_id  uuid not null references "invoice items"(id),
  complaint_date   date not null,
  rejected_qty     integer not null check (rejected_qty > 0),
  reason           text,
  attachment_url   text,                        -- complaint email / PDF in Storage
  status           text not null default 'OPEN' check (status in ('OPEN','CLOSED')),
  remarks          text,
  created_by       uuid references "app users"(id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table "customer schedules" (             -- optional, per customer
  id             uuid primary key default gen_random_uuid(),
  customer_id    uuid not null references "customers master"(id),
  product_id     uuid not null references "products master"(id),
  po_no          text,
  month          date not null,                 -- first day of month
  scheduled_qty  integer not null check (scheduled_qty >= 0),
  unique (customer_id, product_id, month)
);


-- =====================================================================
-- INDEXES
-- =====================================================================
create index on "production logs" (entry_date);
create index on "production logs" (product_id, entry_date);
create index on "job order dispatch" (product_id, dc_date);
create index on "job order dispatch" (vendor_id);
create index on "job order receipt" (dispatch_id);
create index on "final inspection logs" (product_id, inspection_date);
create index on "invoice headers" (customer_id, invoice_date);
create index on "invoice items" (product_id);
create index on "invoice item sources" (receipt_id);
create index on "customer complaints" (invoice_item_id);


-- =====================================================================
-- updated_at TRIGGERS
-- =====================================================================
do $do$
declare t text;
begin
  foreach t in array array[
    'app users','customers master','vendors master','products master','machines master',
    'production logs','job order dispatch','job order receipt','final inspection logs',
    'invoice headers','customer complaints'
  ] loop
    execute format(
      'create trigger %I before update on %I for each row execute function set_updated_at()',
      'trg_' || replace(t, ' ', '_') || '_updated', t);
  end loop;
end $do$;


-- =====================================================================
-- DUMMY MASTERS (delete before go-live)
-- =====================================================================
insert into "customers master" (code, name) values
  ('CUST-A', 'Customer A'),
  ('CUST-B', 'Customer B');

insert into "vendors master" (name, process) values
  ('Demo Plating Works', 'Plating');

insert into "products master" (part_no, name, customer_id, cycle_time_sec, lot_size)
select v.part_no, v.name, c.id, v.ct, v.lot
from (values
  ('PART-001', 'Stud',          'CUST-A', 45,  2200),
  ('PART-002', 'Bending bar',   'CUST-A', 133, 2000),
  ('PART-003', 'Hollow bolt',   'CUST-B', 60,  null),
  ('PART-004', 'Guide bushing', 'CUST-B', 50,  null),
  ('PART-005', 'Tie rod',       'CUST-A', 90,  null)
) as v(part_no, name, cust, ct, lot)
join "customers master" c on c.code = v.cust;

insert into "machines master" (code, machine_type, default_product_id)
select v.code, v.mtype, p.id
from (values
  ('CNC-03', 'CNC',          'PART-002'),
  ('CNC-06', 'CNC',          'PART-001'),
  ('SH-01',  'Sliding head', 'PART-005')
) as v(code, mtype, part_no)
join "products master" p on p.part_no = v.part_no;

insert into "product job work steps" (product_id, step_no, process, default_vendor_id)
select p.id, 1, 'Plating', v.id
from "products master" p, "vendors master" v
where p.part_no in ('PART-001','PART-002') and v.name = 'Demo Plating Works';

insert into "reasons master" (reason_type, reason) values
  ('REJECTION','Offset'), ('REJECTION','Slot depth undersize'),
  ('REJECTION','Slot depth oversize'), ('REJECTION','Marking missing'),
  ('REJECTION','Marking cross'), ('REJECTION','Damage'),
  ('DOWNTIME','Breakdown'), ('DOWNTIME','No material'),
  ('DOWNTIME','Tool change'), ('DOWNTIME','Power cut'),
  ('DOWNTIME','Setting'), ('DOWNTIME','No plan');
