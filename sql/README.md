# sql/

Database schema for the app (Supabase / PostgreSQL). These files are run by
hand in the Supabase SQL Editor — the app never runs SQL itself.

Table names are lowercase with spaces, so always double-quote them in SQL
(`"products master"`) and use them exactly in code
(`supabase.from("products master")`).

## Run order (fresh project)

| File | What it does |
|---|---|
| `001_init.sql` | Tables, indexes, `updated_at` triggers, dummy masters (delete before go-live) |
| `002_rls.sql` | Signup trigger that creates the `"app users"` row, role helpers, Row Level Security policies |
| `003_grants.sql` | Grants for the `authenticated` role (RLS still decides what each user can see or change) |
| `004_receipt_guard.sql` | Trigger on `"job order receipt"`: received + rejects for a DC can never exceed the DC's qty |
| `005_job_work_master.sql` | `"job work master"` (job-work process list) with RLS, seeded from existing job-work steps |
| `006_cycle_time_master.sql` | `"cycle time master"` (cycle time per product + machine) with RLS; moves `"products master".cycle_time_sec` into it, then drops that column |
| `007_shifts_manual_ops.sql` | `"shifts master"`, `"operations master"`, `"manual operation logs"` with RLS; adds `shift_id` to `"production logs"` (unique per date + shift + machine + product) |

Run each file once, in this order.

## Making yourself admin

1. Sign up in the app. The signup trigger creates your `"app users"` row
   with role `viewer`.
2. In the SQL Editor, run (with your own email):

   ```sql
   update "app users" set role = 'admin'
   where id = (select id from auth.users where email = 'YOUR_EMAIL_HERE');
   ```

3. Sign out and back in. As admin you can manage other users' role, active
   flag and access-until date from **Masters → User Management**.

Roles: `admin`, `data_entry`, `stores`, `quality`, `accounts`, `operator`, `viewer`.

## New changes

New changes go in `008_*.sql` onwards (one numbered file per change, e.g.
`008_views.sql`), run manually in the Supabase SQL Editor. Don't edit a file
that has already been run — add a new one instead.
