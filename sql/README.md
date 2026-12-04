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
| `008_final_inspection.sql` | Trigger on `"final inspection logs"`: inspected never more than available (receipt of the last job-work step, or in-house net production); `create_final_inspection()` saves an inspection + its reason split in one transaction |
| `009_product_route.sql` | `"product route steps"` (MACHINE / MANUAL / JOBWORK) replaces `"product job work steps"` (migrated, then dropped); `step_no` on production + manual operation logs; final inspection guard follows the last route step |
| `010_route_reorder.sql` | `reorder_route_steps()` renumbers a product's route in one transaction; trigger blocks renumber / type change / delete of a step already used by logs or DCs |
| `011_invoice_save.sql` | `create_invoice()` saves invoice header + lines + receipt sources in one transaction; triggers keep invoiced qty ≤ FI OK qty (per product and per receipt) |
| `012_complaints.sql` | Trigger on `"customer complaints"`: complaint date ≥ invoice date, total complaint qty per invoice line ≤ line qty; private Storage bucket `complaint-attachments` + its policies |
| `013_views.sql` | Read-only views (`security_invoker`): stage stock, FI / FG available, DC pending, lot alerts, and day-grain quality / downtime / invoiced figures for the Dashboard |
| `014_masters_parity.sql` | Customer / Supplier / Vendor / Machine master fields to match the demo: new columns, Supplier Master, customer delivery addresses, vendor job work types, machine operations, format checks |
| `015_raw_materials.sql` | `"raw materials master"`, `"raw material suppliers"` (price, lead time), `"rm receipts"` (GRN), `"rm issues"`; `"products master".raw_material_id` (backfilled where the old text matches one RM); stock guard (balance never below 0, RM row locked) + UoM lock; view `v_rm_stock`; RLS |
| `016_employee_master.sql` | Employee Master fields to match the demo (department, designation, type, joining date; Employee ID required, EMP-001… backfill); link employee → `"app users"` login; `"app users".email`; name / code sync and deactivate cascade to the login; self-lockout + last-admin guards; `save_employee_access()` |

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

New changes go in `015_*.sql` onwards (one numbered file per change), run manually in the Supabase SQL Editor. Don't edit a file
that has already been run — add a new one instead.
