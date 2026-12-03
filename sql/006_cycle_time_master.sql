-- =====================================================================
-- 006_cycle_time_master.sql  —  cycle time per product + machine
-- Run after 005_job_work_master.sql. Run once.
--
-- Moves cycle time out of "products master" into "cycle time master", one
-- row per product + machine (the same part can run at different speeds on
-- different machines). Production Data Entry uses the row for its machine +
-- product for the capacity warning; no row = no capacity warning.
--
-- Steps:
--   1. create "cycle time master" (+ updated_at trigger, RLS, grants)
--   2. copy each product's cycle_time_sec to every machine whose default
--      product is that product
--   3. list (NOTICE) any product whose cycle time had no machine to go to --
--      that value is lost in step 4, so note it and re-enter it in the app
--   4. drop "products master".cycle_time_sec
--
-- Everything runs in one transaction: if any step fails, nothing changes.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Table
-- ---------------------------------------------------------------------
create table "cycle time master" (
  id              uuid primary key default gen_random_uuid(),
  product_id      uuid not null references "products master"(id),
  machine_id      uuid not null references "machines master"(id),
  cycle_time_sec  numeric(8,2) not null check (cycle_time_sec > 0),
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (product_id, machine_id)
);

-- updated_at (set_updated_at() comes from 001_init.sql)
create trigger "trg_cycle_time_master_updated"
  before update on "cycle time master"
  for each row execute function set_updated_at();

-- Row Level Security: same rules as the other masters (002_rls.sql)
alter table "cycle time master" enable row level security;

create policy read_cycle_time_master on "cycle time master"
  for select to authenticated using (is_active_user());

create policy insert_cycle_time_master on "cycle time master"
  for insert to authenticated with check (has_role(array['admin']));

create policy update_cycle_time_master on "cycle time master"
  for update to authenticated
  using (has_role(array['admin'])) with check (has_role(array['admin']));

create policy delete_cycle_time_master on "cycle time master"
  for delete to authenticated using (has_role(array['admin']));

-- 003_grants.sql's default privileges already cover new tables; stated here
-- too so this file stands on its own.
grant select, insert, update, delete on "cycle time master" to authenticated;


-- ---------------------------------------------------------------------
-- 2. Migrate: product cycle time -> every machine that defaults to it
-- ---------------------------------------------------------------------
insert into "cycle time master" (product_id, machine_id, cycle_time_sec)
select p.id, m.id, p.cycle_time_sec
  from "products master" p
  join "machines master" m on m.default_product_id = p.id
 where p.cycle_time_sec is not null
on conflict (product_id, machine_id) do nothing;


-- ---------------------------------------------------------------------
-- 3. Report cycle times that had no machine (they are dropped in step 4)
--    Shown as NOTICE lines in the SQL Editor's output.
-- ---------------------------------------------------------------------
do $do$
declare r record;
begin
  for r in
    select p.part_no, p.cycle_time_sec
      from "products master" p
     where p.cycle_time_sec is not null
       and not exists (select 1 from "machines master" m where m.default_product_id = p.id)
     order by p.part_no
  loop
    raise notice 'Not migrated (no machine has this as default product): % = % sec -- re-enter it in Masters > Cycle Time Master',
      r.part_no, r.cycle_time_sec;
  end loop;
end $do$;


-- ---------------------------------------------------------------------
-- 4. Drop the old column
-- ---------------------------------------------------------------------
alter table "products master" drop column cycle_time_sec;

commit;
