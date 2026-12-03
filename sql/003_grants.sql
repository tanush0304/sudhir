-- 003_grants.sql — allow the API roles to reach the tables.
-- RLS (002) still decides which rows each user can see or change.

grant usage on schema public to authenticated;

grant select, insert, update, delete
  on all tables in schema public to authenticated;

grant usage, select
  on all sequences in schema public to authenticated;

grant execute
  on all functions in schema public to authenticated;

-- tables/views created later get the same grants automatically
alter default privileges in schema public
  grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public
  grant usage, select on sequences to authenticated;
alter default privileges in schema public
  grant execute on functions to authenticated;