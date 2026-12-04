-- =====================================================================
-- 012_complaints.sql  —  Quality → Customer Complaint
-- Run after 011_invoice_save.sql. Safe to re-run.
--
-- Table "customer complaints" is from 001_init.sql; RLS (002): read = any
-- active user, write = admin, quality, delete = admin.
--
-- 1. Trigger on "customer complaints" (BEFORE INSERT OR UPDATE):
--    - complaint_date >= the invoice date of its invoice line;
--    - Σ rejected_qty of all complaints on one invoice line <= that line's
--      qty (the invoice line row is locked, so two saves can't both pass).
-- 2. Index on invoice_item_id.
-- 3. Storage bucket "complaint-attachments" (private, 10 MB, PDF / e-mail /
--    image files) + policies on storage.objects:
--      read   = any active user (is_active_user())
--      upload / replace = admin, quality (has_role())
--      delete = admin
--    The app stores the object path in "customer complaints".attachment_url
--    and opens it with a short-lived signed URL.
--
-- Errors are check_violation (23514) with readable messages.
-- =====================================================================

-- 1. complaint guard ------------------------------------------------------
create or replace function check_customer_complaint()
returns trigger
language plpgsql security definer set search_path = public
as $fn$
declare
  v_line_qty     integer;
  v_invoice_date date;
  v_invoice_no   text;
  v_other        integer;
begin
  select it.qty, h.invoice_date, h.invoice_no
    into v_line_qty, v_invoice_date, v_invoice_no
    from "invoice items" it
    join "invoice headers" h on h.id = it.invoice_id
   where it.id = new.invoice_item_id
     for update of it;

  if not found then
    raise exception 'Invoice line not found.' using errcode = '23514';
  end if;

  if new.complaint_date < v_invoice_date then
    raise exception 'Complaint date (%) is before the invoice date of % (%).',
      new.complaint_date, v_invoice_no, v_invoice_date using errcode = '23514';
  end if;

  select coalesce(sum(rejected_qty), 0) into v_other
    from "customer complaints"
   where invoice_item_id = new.invoice_item_id
     and id <> new.id;

  if v_other + new.rejected_qty > v_line_qty then
    raise exception 'Complaint qty (%) is more than is left on this invoice line of % (line qty %, already in complaints %).',
      new.rejected_qty, v_invoice_no, v_line_qty, v_other using errcode = '23514';
  end if;

  return new;
end;
$fn$;

drop trigger if exists trg_check_customer_complaint on "customer complaints";
create trigger trg_check_customer_complaint
  before insert or update on "customer complaints"
  for each row execute function check_customer_complaint();

-- 2. index -----------------------------------------------------------------
create index if not exists customer_complaints_invoice_item_idx
  on "customer complaints" (invoice_item_id);

-- 3. storage bucket + policies -------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'complaint-attachments', 'complaint-attachments', false, 10485760,
  array['application/pdf', 'message/rfc822', 'application/vnd.ms-outlook',
        'image/png', 'image/jpeg', 'text/plain']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists complaint_attachments_read   on storage.objects;
drop policy if exists complaint_attachments_insert on storage.objects;
drop policy if exists complaint_attachments_update on storage.objects;
drop policy if exists complaint_attachments_delete on storage.objects;

create policy complaint_attachments_read on storage.objects
  for select to authenticated
  using (bucket_id = 'complaint-attachments' and public.is_active_user());

create policy complaint_attachments_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'complaint-attachments' and public.has_role(array['admin','quality']));

create policy complaint_attachments_update on storage.objects
  for update to authenticated
  using (bucket_id = 'complaint-attachments' and public.has_role(array['admin','quality']))
  with check (bucket_id = 'complaint-attachments' and public.has_role(array['admin','quality']));

create policy complaint_attachments_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'complaint-attachments' and public.has_role(array['admin']));
