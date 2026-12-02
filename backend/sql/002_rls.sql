-- =====================================================================
-- 002_rls.sql  —  signup trigger, role helpers, Row Level Security
-- Run after 001_init.sql.
-- Rule of thumb:
--   * any ACTIVE logged-in user can READ everything (dashboards need it)
--   * WRITE (insert/update) depends on role
--   * DELETE is admin only
--   * anon (not logged in) gets nothing
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Auto-create "app users" row on signup
-- ---------------------------------------------------------------------
create or replace function handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
begin
  insert into "app users" (id, full_name, employee_code)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', new.email),
    new.raw_user_meta_data->>'employee_code'
  );
  return new;
end $fn$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_user();
-- New users start as role 'viewer'. Admin changes role in the Users screen.


-- ---------------------------------------------------------------------
-- 2. Helper functions (security definer = avoids RLS recursion)
-- ---------------------------------------------------------------------

-- logged in + active + not past access_until (temp staff)
create or replace function is_active_user()
returns boolean
language sql stable security definer set search_path = public
as $fn$
  select exists (
    select 1 from "app users"
    where id = auth.uid()
      and is_active
      and (access_until is null or access_until >= current_date)
  );
$fn$;

-- active user whose role is in the given list
create or replace function has_role(roles text[])
returns boolean
language sql stable security definer set search_path = public
as $fn$
  select exists (
    select 1 from "app users"
    where id = auth.uid()
      and is_active
      and (access_until is null or access_until >= current_date)
      and role = any(roles)
  );
$fn$;


-- ---------------------------------------------------------------------
-- 3. Enable RLS + READ + DELETE policies on every table
-- ---------------------------------------------------------------------
do $do$
declare t text;
begin
  foreach t in array array[
    'customers master','vendors master','products master','machines master',
    'product job work steps','reasons master','employees master',
    'production logs','job order dispatch','job order receipt',
    'final inspection logs','final inspection rejections',
    'invoice headers','invoice items','invoice item sources',
    'customer complaints','customer schedules'
  ] loop
    execute format('alter table %I enable row level security', t);

    execute format(
      'create policy %I on %I for select to authenticated using (is_active_user())',
      'read_' || replace(t,' ','_'), t);

    execute format(
      'create policy %I on %I for delete to authenticated using (has_role(array[''admin'']))',
      'delete_' || replace(t,' ','_'), t);
  end loop;
end $do$;


-- ---------------------------------------------------------------------
-- 4. WRITE policies (insert + update) by role
-- ---------------------------------------------------------------------
create or replace function add_write_policies(tbl text, roles text[])
returns void language plpgsql as $fn$
declare r text := quote_literal(roles::text) || '::text[]';
begin
  execute format(
    'create policy %I on %I for insert to authenticated with check (has_role(%s))',
    'insert_' || replace(tbl,' ','_'), tbl, r);
  execute format(
    'create policy %I on %I for update to authenticated using (has_role(%s)) with check (has_role(%s))',
    'update_' || replace(tbl,' ','_'), tbl, r, r);
end $fn$;

-- Masters: admin only
select add_write_policies('customers master',        array['admin']);
select add_write_policies('vendors master',          array['admin']);
select add_write_policies('products master',         array['admin']);
select add_write_policies('machines master',         array['admin']);
select add_write_policies('product job work steps',  array['admin']);
select add_write_policies('reasons master',          array['admin']);
select add_write_policies('employees master',        array['admin']);
select add_write_policies('customer schedules',      array['admin','accounts']);

-- Daily production
select add_write_policies('production logs',         array['admin','data_entry','operator']);

-- Job work DCs
select add_write_policies('job order dispatch',      array['admin','stores']);
select add_write_policies('job order receipt',       array['admin','stores']);

-- Final inspection
select add_write_policies('final inspection logs',       array['admin','quality']);
select add_write_policies('final inspection rejections', array['admin','quality']);

-- Invoices
select add_write_policies('invoice headers',         array['admin','accounts','stores']);
select add_write_policies('invoice items',           array['admin','accounts','stores']);
select add_write_policies('invoice item sources',    array['admin','accounts','stores']);

-- Complaints
select add_write_policies('customer complaints',     array['admin','quality']);

drop function add_write_policies(text, text[]);   -- setup helper, not needed after


-- ---------------------------------------------------------------------
-- 5. "app users" — special rules
-- ---------------------------------------------------------------------
alter table "app users" enable row level security;

-- everyone sees their own row; admin sees all
create policy read_app_users on "app users"
  for select to authenticated
  using (id = auth.uid() or has_role(array['admin']));

-- only admin changes roles / active / access_until
create policy update_app_users on "app users"
  for update to authenticated
  using (has_role(array['admin']))
  with check (has_role(array['admin']));

-- no insert policy: rows come only from the signup trigger
-- no delete policy: deactivate users instead of deleting (keeps history)


-- ---------------------------------------------------------------------
-- 6. Make yourself admin (run once after you sign up in the app)
-- ---------------------------------------------------------------------
-- update "app users" set role = 'admin'
-- where id = (select id from auth.users where email = 'YOUR_EMAIL_HERE');
