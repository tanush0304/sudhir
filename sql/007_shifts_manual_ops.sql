-- =====================================================================
-- 007_shifts_manual_ops.sql  —  shifts, operations, manual operation logs
-- Run after 006_cycle_time_master.sql. Run once.
--
--   a) "shifts master" (seed: Day 08:00-20:00, Night 20:00-08:00, 8 regular hrs)
--   b) "production logs".shift_id; unique key becomes
--      (entry_date, shift_id, machine_id, product_id)
--   c) "operations master" (seed: Deburring, Marking, Visual inspection)
--   d) "manual operation logs" (+ index on entry_date)
--   e) RLS + grants
--
-- Everything runs in one transaction: if any step fails, nothing changes.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- a) Shifts
-- ---------------------------------------------------------------------
create table "shifts master" (
  id             uuid primary key default gen_random_uuid(),
  name           text not null unique,
  start_time     time not null,
  end_time       time not null,                 -- may be earlier than start (overnight)
  regular_hours  numeric(4,1) not null default 8 check (regular_hours between 0 and 24),
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create trigger "trg_shifts_master_updated"
  before update on "shifts master"
  for each row execute function set_updated_at();

insert into "shifts master" (name, start_time, end_time, regular_hours) values
  ('Day',   '08:00', '20:00', 8),
  ('Night', '20:00', '08:00', 8);


-- ---------------------------------------------------------------------
-- b) Production logs: shift + new unique key
--    Old rows keep shift_id null. NULLS NOT DISTINCT so old (null-shift)
--    rows stay unique per date + machine + product, as before.
-- ---------------------------------------------------------------------
alter table "production logs"
  add column shift_id uuid references "shifts master"(id);

do $do$
declare c text;
begin
  select con.conname into c
    from pg_constraint con
   where con.conrelid = '"production logs"'::regclass
     and con.contype = 'u'
     and (select array_agg(a.attname::text order by a.attname)
            from pg_attribute a
           where a.attrelid = con.conrelid and a.attnum = any(con.conkey))
         = array['entry_date','machine_id','product_id'];
  if c is null then
    raise exception 'Old unique (entry_date, machine_id, product_id) on "production logs" not found';
  end if;
  execute format('alter table "production logs" drop constraint %I', c);
end $do$;

alter table "production logs"
  add constraint "production logs_date_shift_machine_product_key"
  unique nulls not distinct (entry_date, shift_id, machine_id, product_id);

create index on "production logs" (entry_date, shift_id);


-- ---------------------------------------------------------------------
-- c) Operations (manual work list)
-- ---------------------------------------------------------------------
create table "operations master" (
  id           uuid primary key default gen_random_uuid(),
  name         text not null unique,
  description  text,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create trigger "trg_operations_master_updated"
  before update on "operations master"
  for each row execute function set_updated_at();

insert into "operations master" (name) values
  ('Deburring'), ('Marking'), ('Visual inspection');


-- ---------------------------------------------------------------------
-- d) Manual operation logs
-- ---------------------------------------------------------------------
create table "manual operation logs" (
  id                   uuid primary key default gen_random_uuid(),
  entry_date           date not null,
  shift_id             uuid not null references "shifts master"(id),
  employee_id          uuid not null references "employees master"(id),
  product_id           uuid not null references "products master"(id),
  operation_id         uuid not null references "operations master"(id),
  qty_done             integer not null default 0 check (qty_done >= 0),
  rejected_qty         integer not null default 0 check (rejected_qty >= 0),
  rejection_reason_id  uuid references "reasons master"(id),
  hours                numeric(4,1) check (hours between 0 and 24),
  remarks              text,
  entered_by           uuid references "app users"(id),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  check (rejected_qty = 0 or rejection_reason_id is not null)
);

create index on "manual operation logs" (entry_date);

create trigger "trg_manual_operation_logs_updated"
  before update on "manual operation logs"
  for each row execute function set_updated_at();


-- ---------------------------------------------------------------------
-- e) RLS + grants (is_active_user() / has_role() come from 002_rls.sql)
--    read = active user; insert/update = roles below; delete = admin
-- ---------------------------------------------------------------------
do $do$
declare
  t record;
  r text;
begin
  for t in
    select * from (values
      ('shifts master',         array['admin']),
      ('operations master',     array['admin']),
      ('manual operation logs', array['admin','data_entry','operator'])
    ) as v(tbl, roles)
  loop
    r := quote_literal(t.roles::text) || '::text[]';
    execute format('alter table %I enable row level security', t.tbl);
    execute format(
      'create policy %I on %I for select to authenticated using (is_active_user())',
      'read_' || replace(t.tbl,' ','_'), t.tbl);
    execute format(
      'create policy %I on %I for insert to authenticated with check (has_role(%s))',
      'insert_' || replace(t.tbl,' ','_'), t.tbl, r);
    execute format(
      'create policy %I on %I for update to authenticated using (has_role(%s)) with check (has_role(%s))',
      'update_' || replace(t.tbl,' ','_'), t.tbl, r, r);
    execute format(
      'create policy %I on %I for delete to authenticated using (has_role(array[''admin'']))',
      'delete_' || replace(t.tbl,' ','_'), t.tbl);
  end loop;
end $do$;

grant select, insert, update, delete on "shifts master", "operations master", "manual operation logs" to authenticated;

commit;
