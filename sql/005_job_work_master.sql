-- =====================================================================
-- 005_job_work_master.sql  —  "job work master": list of job-work processes
-- Run after 004_receipt_guard.sql. Run once.
--
-- The Product Master's job-work steps pick their process from this list.
-- "product job work steps".process stays plain text (no foreign key), so
-- existing steps keep working and a process can be renamed/deactivated here
-- without touching old steps.
--
-- Access (same rules as the other masters, see 002_rls.sql):
--   read   = any active logged-in user (is_active_user())
--   insert / update / delete = admin only
-- =====================================================================

create table "job work master" (
  id           uuid primary key default gen_random_uuid(),
  process      text not null unique,             -- Plating, Heat treatment ...
  description  text,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (btrim(process) <> '')
);

-- updated_at (set_updated_at() comes from 001_init.sql)
create trigger "trg_job_work_master_updated"
  before update on "job work master"
  for each row execute function set_updated_at();


-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table "job work master" enable row level security;

create policy read_job_work_master on "job work master"
  for select to authenticated using (is_active_user());

create policy insert_job_work_master on "job work master"
  for insert to authenticated with check (has_role(array['admin']));

create policy update_job_work_master on "job work master"
  for update to authenticated
  using (has_role(array['admin'])) with check (has_role(array['admin']));

create policy delete_job_work_master on "job work master"
  for delete to authenticated using (has_role(array['admin']));


-- ---------------------------------------------------------------------
-- Grants (003_grants.sql's default privileges already cover new tables;
-- stated here too so this file stands on its own)
-- ---------------------------------------------------------------------
grant select, insert, update, delete on "job work master" to authenticated;


-- ---------------------------------------------------------------------
-- Seed: every process already used in "product job work steps"
-- (trimmed, blanks skipped, one row per distinct value)
-- ---------------------------------------------------------------------
insert into "job work master" (process)
select distinct btrim(process)
  from "product job work steps"
 where btrim(coalesce(process, '')) <> ''
on conflict (process) do nothing;
