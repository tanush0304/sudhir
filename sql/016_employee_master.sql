-- =====================================================================
-- 016_employee_master.sql  —  Employee Master parity + App Access
-- Run after 015_raw_materials.sql. Safe to re-run. One transaction.
--
-- Only ADDS: no column is dropped or renamed. Existing names stay
-- (code, name, is_active); the screen shows the demo's labels.
--
--  1. "employees master": department, designation, employee_type
--     (Permanent / Contract / Apprentice), joining_date, updated_at.
--     code ("Employee ID") backfilled EMP-001... in name order where empty,
--     then NOT NULL, unique ignoring case, <= 30 characters.
--  2. "employees master".app_user_id -> "app users" (one login per
--     employee, one employee per login; on delete set null).
--  3. "app users".email: copy of auth.users.email (backfilled; the signup
--     trigger now stores it too). Read-only in the app.
--  4. Sync: a linked employee's name / code are copied to the login's
--     full_name / employee_code. Deactivating an employee deactivates its
--     login (reactivating does NOT reactivate the login).
--  5. Guards on "app users" (+ employee link):
--     - self-lockout: you can't change your own role, deactivate your own
--       login, set your own access_until in the past, or unlink your own
--       login (so you can't deactivate your own employee either);
--     - last admin: no change may leave zero active admins.
--     Both are skipped when there is no signed-in user (SQL Editor).
--  6. save_employee_access(): link / unlink a login and set its role,
--     active and access_until in one transaction (caller's rights: admin).
-- RLS is unchanged: both tables are already admin-write (002).
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Employee fields + Employee ID
-- ---------------------------------------------------------------------
alter table "employees master"
  add column if not exists department     text,
  add column if not exists designation    text,
  add column if not exists employee_type  text,
  add column if not exists joining_date   date,
  add column if not exists updated_at     timestamptz not null default now(),
  add column if not exists app_user_id    uuid references "app users"(id) on delete set null;

do $do$ begin
  if not exists (select 1 from pg_constraint where conname = 'employees_type_check') then
    alter table "employees master" add constraint employees_type_check
      check (employee_type is null or employee_type in ('Permanent','Contract','Apprentice'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'employees_app_user_key') then
    alter table "employees master" add constraint employees_app_user_key unique (app_user_id);
  end if;
end $do$;

-- Backfill EMP-001, EMP-002 ... in name order, after any number already used.
with base as (
  select coalesce(max(substring(code from '^EMP-([0-9]+)$')::int), 0) as n
    from "employees master"
),
todo as (
  select id, row_number() over (order by name, id) as rn
    from "employees master" where code is null or btrim(code) = ''
)
update "employees master" e
   set code = 'EMP-' || lpad((base.n + todo.rn)::text, 3, '0')
  from todo, base
 where e.id = todo.id;

alter table "employees master" alter column code set not null;
create unique index if not exists employees_code_ci_key on "employees master" (lower(btrim(code)));
do $do$ begin
  if not exists (select 1 from pg_constraint where conname = 'employees_code_check') then
    alter table "employees master" add constraint employees_code_check
      check (btrim(code) <> '' and char_length(btrim(code)) <= 30);
  end if;
end $do$;

drop trigger if exists "trg_employees_master_updated" on "employees master";
create trigger "trg_employees_master_updated"
  before update on "employees master"
  for each row execute function set_updated_at();


-- ---------------------------------------------------------------------
-- 3. "app users".email (+ signup trigger stores it)
-- ---------------------------------------------------------------------
alter table "app users" add column if not exists email text;

update "app users" u
   set email = a.email
  from auth.users a
 where a.id = u.id and u.email is distinct from a.email;

create or replace function handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
begin
  insert into "app users" (id, full_name, employee_code, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', new.email),
    new.raw_user_meta_data->>'employee_code',
    new.email
  );
  return new;
end $fn$;


-- ---------------------------------------------------------------------
-- 5. Guards on "app users": self-lockout + last active admin
-- ---------------------------------------------------------------------
-- Effective admin = role admin, active, access_until not in the past
-- (same test as is_active_user() / has_role() in 002).
create or replace function app_user_is_effective_admin(r "app users")
returns boolean language sql stable as $fn$
  select r.role = 'admin' and r.is_active and (r.access_until is null or r.access_until >= current_date)
$fn$;

create or replace function guard_app_user_self()
returns trigger language plpgsql as $fn$
begin
  if auth.uid() is not null and old.id = auth.uid() then
    if new.role is distinct from old.role then
      raise exception 'You can''t change your own role -- ask another admin.' using errcode = '23514';
    end if;
    if old.is_active and not new.is_active then
      raise exception 'You can''t deactivate your own login -- ask another admin.' using errcode = '23514';
    end if;
    if new.access_until is distinct from old.access_until and new.access_until < current_date then
      raise exception 'You can''t set your own Access Until in the past -- ask another admin.' using errcode = '23514';
    end if;
  end if;
  return new;
end $fn$;

drop trigger if exists "trg_app_users_self_guard" on "app users";
create trigger "trg_app_users_self_guard"
  before update on "app users"
  for each row execute function guard_app_user_self();

-- AFTER: the change is visible. One lock for all admin changes, so two
-- admins demoting each other at once can't both pass. security definer:
-- counts every admin, whatever the caller may read.
create or replace function guard_last_admin()
returns trigger language plpgsql security definer set search_path = public as $fn$
begin
  if app_user_is_effective_admin(old) and not app_user_is_effective_admin(new) then
    perform pg_advisory_xact_lock(hashtext('app users: active admins'));
    if not exists (select 1 from "app users" u where app_user_is_effective_admin(u)) then
      raise exception 'This would leave no active admin. Make another user admin first.' using errcode = '23514';
    end if;
  end if;
  return null;
end $fn$;

drop trigger if exists "trg_app_users_last_admin" on "app users";
create trigger "trg_app_users_last_admin"
  after update on "app users"
  for each row execute function guard_last_admin();


-- ---------------------------------------------------------------------
-- 4. Employee -> login sync (+ no self-unlink)
-- ---------------------------------------------------------------------
create or replace function sync_employee_login()
returns trigger language plpgsql as $fn$
begin
  -- Your own login stays linked to its employee.
  if tg_op = 'UPDATE' and auth.uid() is not null
     and old.app_user_id = auth.uid() and new.app_user_id is distinct from old.app_user_id then
    raise exception 'You can''t unlink your own login -- ask another admin.' using errcode = '23514';
  end if;

  if new.app_user_id is not null then
    if exists (select 1 from "app users"
                where id <> new.app_user_id and lower(btrim(employee_code)) = lower(btrim(new.code))) then
      raise exception 'Employee ID % is already the employee code of another login.', new.code using errcode = '23505';
    end if;
    -- name / code -> login (only when linked, renamed or re-coded)
    if tg_op = 'INSERT' or new.app_user_id is distinct from old.app_user_id
       or new.name is distinct from old.name or new.code is distinct from old.code then
      update "app users" set full_name = new.name, employee_code = new.code
       where id = new.app_user_id
         and (full_name is distinct from new.name or employee_code is distinct from new.code);
    end if;
    -- deactivating the employee deactivates the login (not the other way round)
    if tg_op = 'UPDATE' and old.is_active and not new.is_active then
      update "app users" set is_active = false where id = new.app_user_id and is_active;
    end if;
  end if;
  return new;
end $fn$;

drop trigger if exists "trg_employees_sync_login" on "employees master";
create trigger "trg_employees_sync_login"
  after insert or update on "employees master"
  for each row execute function sync_employee_login();


-- ---------------------------------------------------------------------
-- 6. save_employee_access(): link / unlink + role, active, access_until
-- ---------------------------------------------------------------------
-- security invoker: RLS (admin-only writes on both tables) still applies;
-- the guards above run as part of the same transaction.
create or replace function save_employee_access(
  p_employee_id   uuid,
  p_app_user_id   uuid,
  p_role          text,
  p_is_active     boolean,
  p_access_until  date
) returns void language plpgsql security invoker set search_path = public as $fn$
begin
  if p_app_user_id is not null and exists (
    select 1 from "employees master" where app_user_id = p_app_user_id and id <> p_employee_id
  ) then
    raise exception 'This login is already linked to another employee.' using errcode = '23505';
  end if;

  update "employees master" set app_user_id = p_app_user_id
   where id = p_employee_id and app_user_id is distinct from p_app_user_id;
  if not exists (select 1 from "employees master" where id = p_employee_id) then
    raise exception 'Employee not found (or you may not change it).';
  end if;

  if p_app_user_id is not null then
    update "app users"
       set role = p_role, is_active = p_is_active, access_until = p_access_until
     where id = p_app_user_id;
    if not found then
      raise exception 'You do not have permission to change this login.' using errcode = '42501';
    end if;
  end if;
end $fn$;

grant execute on function save_employee_access(uuid, uuid, text, boolean, date) to authenticated;

commit;
