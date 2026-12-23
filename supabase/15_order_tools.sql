-- =====================================================================
-- Curvana & Co: order tools — courier tracking, the order timeline and
-- payment slips.
--
-- Run AFTER 01, 04 and 07 (any time after 14 is fine). Supabase → SQL
-- Editor → New query → paste this whole file → Run. The check at the
-- bottom should show ONE row with every column true. It's safe to run
-- again: it never deletes orders, notes, timeline entries or slips.
--
-- What it does:
--   1. Courier tracking: three new columns on each order, courier_name,
--      tracking_number and tracking_url (a https:// link). Only admins can
--      change them (like the progress). The customer's order page shows
--      them once they're filled in.
--   2. The order timeline (order_events): every change of progress,
--      every payment change (e.g. "marked paid"), the courier details and
--      each private note, with the date and time and who did it. Admins
--      can read it and add notes; nobody can change or delete an entry,
--      not even admins. Customers and visitors can't see it at all.
--      Progress, payment and courier entries are written by the database
--      itself (a trigger), so they can't be skipped or made up.
--   3. Payment slips: a PRIVATE storage bucket, "payment-slips" (JPG, PNG
--      or PDF, at most 5 MB each). From their order page, a customer can
--      upload a slip to THEIR order only: the file must go in the folder
--      named after the order's private code (the code in their order link,
--      the same rule as the order page itself: only someone with the link
--      can do it, for 90 days). Only while the order is unpaid, not
--      cancelled and not cash on delivery, and at most 5 slips per order.
--      Nobody but admins can list, open, replace or delete slips; admins
--      open them with short-lived signed links.
--   4. get_order_receipt() (the customer's order page): as in 07, plus the
--      courier details and whether a slip has been received (never the
--      slip itself). As before: never the phone number, email or address.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Courier tracking
-- ---------------------------------------------------------------------
alter table public.orders add column if not exists courier_name text not null default '';
alter table public.orders add column if not exists tracking_number text not null default '';
alter table public.orders add column if not exists tracking_url text not null default '';

alter table public.orders drop constraint if exists orders_courier_check;
alter table public.orders add constraint orders_courier_check check (
  char_length(courier_name) <= 60
  and char_length(tracking_number) <= 80
  and (tracking_url = '' or (tracking_url ~* '^https://[^\s<>"]+$' and char_length(tracking_url) <= 500))
);

-- admins may change them (the policy "orders: admins update" in 01 already
-- allows only admins to update orders at all); visitors can't
grant update (courier_name, tracking_number, tracking_url) on table public.orders to authenticated;
revoke update (courier_name, tracking_number, tracking_url) on table public.orders from anon;


-- ---------------------------------------------------------------------
-- 2. The order timeline
-- ---------------------------------------------------------------------
create table if not exists public.order_events (
  id          bigint generated always as identity primary key,
  order_id    uuid not null references public.orders (id) on delete cascade,
  created_at  timestamptz not null default now(),
  kind        text not null check (kind in ('placed', 'status', 'payment', 'courier', 'note')),
  old_value   text check (char_length(old_value) <= 120),
  new_value   text check (char_length(new_value) <= 700),
  note        text check (char_length(note) <= 2000),
  by_user     uuid,                         -- who did it (empty: the customer, or the database itself)
  by_email    text not null default '' check (char_length(by_email) <= 320)
);
create index if not exists order_events_order_idx on public.order_events (order_id, created_at);

alter table public.order_events enable row level security;
revoke all on table public.order_events from anon, authenticated;
grant select on table public.order_events to authenticated;                    -- policy: admins only
grant insert (order_id, kind, note) on table public.order_events to authenticated;   -- policy: admins, notes only

drop policy if exists "order_events: admins read" on public.order_events;
create policy "order_events: admins read"
  on public.order_events for select
  to authenticated
  using ((select public.is_admin()));

drop policy if exists "order_events: admins add notes" on public.order_events;
create policy "order_events: admins add notes"
  on public.order_events for insert
  to authenticated
  with check (
    (select public.is_admin())
    and kind = 'note'
    and char_length(trim(coalesce(note, ''))) between 1 and 2000
  );
-- no update or delete policy (and no grant): entries can't be changed or removed

-- who is doing this: the signed-in person's email ('' for a guest or the database)
create or replace function public.current_actor_email()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select left(coalesce(
    nullif(auth.jwt() ->> 'email', ''),
    (select u.email from auth.users u where u.id = auth.uid()),
    ''
  ), 320);
$$;
revoke all on function public.current_actor_email() from public, anon, authenticated;

-- a note added by an admin: the time and the person come from the database, not the browser
create or replace function public.order_events_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.created_at := now();
  if new.kind = 'note' then
    new.note      := trim(new.note);
    new.old_value := null;
    new.new_value := null;
    new.by_user   := auth.uid();
    new.by_email  := public.current_actor_email();
  end if;
  return new;
end;
$$;
revoke all on function public.order_events_before_insert() from public, anon, authenticated;

drop trigger if exists order_events_before_insert on public.order_events;
create trigger order_events_before_insert
  before insert on public.order_events
  for each row execute function public.order_events_before_insert();

-- progress, payment and courier changes are written down by the database itself
create or replace function public.orders_record_events()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  who   uuid := auth.uid();
  email text := public.current_actor_email();
begin
  if tg_op = 'INSERT' then
    insert into public.order_events (order_id, kind, new_value, by_user, by_email)
    values (new.id, 'placed', new.source, who, email);
    return new;
  end if;

  if new.status is distinct from old.status then
    insert into public.order_events (order_id, kind, old_value, new_value, by_user, by_email)
    values (new.id, 'status', old.status, new.status, who, email);
  end if;
  if new.payment_status is distinct from old.payment_status then
    insert into public.order_events (order_id, kind, old_value, new_value, by_user, by_email)
    values (new.id, 'payment', old.payment_status, new.payment_status, who, email);
  end if;
  if (new.courier_name, new.tracking_number, new.tracking_url)
       is distinct from (old.courier_name, old.tracking_number, old.tracking_url) then
    insert into public.order_events (order_id, kind, new_value, by_user, by_email)
    values (new.id, 'courier',
            left(concat_ws(' · ', nullif(new.courier_name, ''), nullif(new.tracking_number, ''), nullif(new.tracking_url, '')), 700),
            who, email);
  end if;
  return new;
end;
$$;
revoke all on function public.orders_record_events() from public, anon, authenticated;

drop trigger if exists orders_record_events_insert on public.orders;
create trigger orders_record_events_insert
  after insert on public.orders
  for each row execute function public.orders_record_events();

drop trigger if exists orders_record_events_update on public.orders;
create trigger orders_record_events_update
  after update on public.orders
  for each row execute function public.orders_record_events();


-- ---------------------------------------------------------------------
-- 3. Payment slips: a PRIVATE bucket
--    File names: <the order's private code>/<a random code>.jpg|png|pdf
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payment-slips', 'payment-slips', false, 5242880, array['image/jpeg', 'image/png', 'application/pdf'])
on conflict (id) do update
  set public = false,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg', 'image/png', 'application/pdf'];

-- may this file be uploaded? Only into an order's own folder (the private
-- code from the order link), only while that order can still be paid this
-- way, with a proper file name, and at most 5 slips per order
create or replace function public.can_upload_payment_slip(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  tok uuid;
begin
  if p_name is null or p_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|pdf)$' then
    return false;
  end if;
  tok := split_part(p_name, '/', 1)::uuid;
  if not exists (
    select 1 from public.orders o
     where o.public_token = tok
       and o.created_at > now() - interval '90 days'
       and o.status <> 'cancelled'
       and o.payment_status = 'unpaid'
       and o.payment_method in ('bank', 'whatsapp')
  ) then
    return false;
  end if;
  return (select count(*) from storage.objects s
           where s.bucket_id = 'payment-slips' and s.name like tok::text || '/%') < 5;
end;
$$;
revoke all on function public.can_upload_payment_slip(text) from public;
grant execute on function public.can_upload_payment_slip(text) to anon, authenticated;

-- customers (signed in or not) may ADD a slip to their own order, nothing else
drop policy if exists "payment-slips: customers upload to their own order" on storage.objects;
create policy "payment-slips: customers upload to their own order"
  on storage.objects for insert
  to anon, authenticated
  with check (bucket_id = 'payment-slips' and public.can_upload_payment_slip(name));

-- only admins may list or open slips (the dashboard makes signed links from this)
drop policy if exists "payment-slips: admins read" on storage.objects;
create policy "payment-slips: admins read"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'payment-slips' and (select public.is_admin()));

-- only admins may delete a slip (e.g. one sent by mistake); nobody may replace one
drop policy if exists "payment-slips: admins delete" on storage.objects;
create policy "payment-slips: admins delete"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'payment-slips' and (select public.is_admin()));

-- the dashboard's list of slips (all orders, or one): admins only
create or replace function public.admin_payment_slips(p_order uuid default null)
returns table (order_id uuid, name text, uploaded_at timestamptz, mime text, size bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select o.id, s.name, s.created_at, coalesce(s.metadata ->> 'mimetype', ''), coalesce((s.metadata ->> 'size')::bigint, 0)
      from storage.objects s
      join public.orders o on s.name like o.public_token::text || '/%'
     where s.bucket_id = 'payment-slips'
       and (p_order is null or o.id = p_order)
     order by s.created_at desc;
end;
$$;
revoke all on function public.admin_payment_slips(uuid) from public, anon;
grant execute on function public.admin_payment_slips(uuid) to authenticated;


-- ---------------------------------------------------------------------
-- 4. get_order_receipt() — the order page: as in 07, plus the courier
--    details and whether a slip was received (never the slip itself)
-- ---------------------------------------------------------------------
create or replace function public.get_order_receipt(p_token uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'order_number',     o.order_number,
    'token',            o.public_token,
    'created_at',       o.created_at,
    'items',            o.items,
    'subtotal',         o.subtotal,
    'delivery_label',   o.delivery_label,
    'delivery_fee',     o.delivery_fee,
    'total',            o.total,
    'payment_method',   o.payment_method,
    'payment_status',   o.payment_status,
    'status',           o.status,
    'customer_message', o.customer_message,
    'promo_code',       o.promo_code,
    'promo_kind',       o.promo_kind,
    'discount',         o.discount,
    'customer_name',    o.customer_name,
    'city',             o.city,
    'district',         o.district,
    'courier_name',     o.courier_name,
    'tracking_number',  o.tracking_number,
    'tracking_url',     o.tracking_url,
    'slips',            (select count(*) from storage.objects s
                          where s.bucket_id = 'payment-slips' and s.name like o.public_token::text || '/%'),
    'slip_at',          (select max(s.created_at) from storage.objects s
                          where s.bucket_id = 'payment-slips' and s.name like o.public_token::text || '/%'),
    'can_upload_slip',  (o.status <> 'cancelled' and o.payment_status = 'unpaid' and o.payment_method in ('bank', 'whatsapp'))
  )
  from public.orders o
  where o.public_token = p_token
    and o.created_at > now() - interval '90 days';
$$;

revoke all on function public.get_order_receipt(uuid) from public;
grant execute on function public.get_order_receipt(uuid) to anon, authenticated;

-- tell the website's API about the new columns, table and functions straight away
notify pgrst, 'reload schema';


-- =====================================================================
-- CHECK: one row, every column true.
-- =====================================================================
select
  (select count(*) = 3 from information_schema.columns
    where table_schema = 'public' and table_name = 'orders'
      and column_name in ('courier_name', 'tracking_number', 'tracking_url'))                       as courier_columns_added,
  has_column_privilege('authenticated', 'public.orders', 'tracking_url', 'update')                  as admins_can_set_courier,
  not has_column_privilege('anon', 'public.orders', 'tracking_url', 'update')                       as visitors_cant_set_courier,
  to_regclass('public.order_events') is not null                                                     as timeline_table_ready,
  (select relrowsecurity from pg_class where oid = 'public.order_events'::regclass)                 as timeline_row_security_on,
  not has_table_privilege('anon', 'public.order_events', 'select')
    and not has_table_privilege('anon', 'public.order_events', 'insert')                            as visitors_cant_see_timeline,
  exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'order_events'
           and cmd = 'SELECT' and qual like '%is_admin%')
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'order_events'
           and cmd = 'SELECT' and qual not like '%is_admin%')                                       as only_admins_read_timeline,
  exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'order_events'
           and cmd = 'INSERT' and with_check like '%is_admin%' and with_check like '%note%')        as only_admins_add_notes,
  not has_table_privilege('authenticated', 'public.order_events', 'update')
    and not has_table_privilege('authenticated', 'public.order_events', 'delete')                   as nobody_edits_timeline,
  (select count(*) = 2 from pg_trigger
    where tgrelid = 'public.orders'::regclass
      and tgname in ('orders_record_events_insert', 'orders_record_events_update'))                 as changes_recorded,
  (select not public from storage.buckets where id = 'payment-slips')                               as slips_bucket_private,
  (select file_size_limit = 5242880
          and allowed_mime_types @> array['image/jpeg', 'image/png', 'application/pdf']
          and allowed_mime_types <@ array['image/jpeg', 'image/png', 'application/pdf']
     from storage.buckets where id = 'payment-slips')                                               as slips_jpg_png_pdf_5mb,
  exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
           and policyname = 'payment-slips: customers upload to their own order'
           and cmd = 'INSERT' and with_check like '%can_upload_payment_slip%')                      as customers_upload_to_own_order_only,
  not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
               and cmd in ('SELECT', 'UPDATE', 'DELETE', 'ALL')
               and (qual like '%payment-slips%' or qual not like '%bucket_id%')
               and qual not like '%is_admin%')                                                      as customers_cant_list_or_read_slips,
  exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
           and policyname = 'payment-slips: admins read' and cmd = 'SELECT')                       as admins_can_view_slips,
  not public.can_upload_payment_slip('00000000-0000-0000-0000-000000000000/00000000-0000-0000-0000-000000000000.jpg')
    and not public.can_upload_payment_slip('../secret.jpg')
    and not public.can_upload_payment_slip(null)                                                    as slip_check_turns_strangers_away,
  not has_function_privilege('anon', 'public.admin_payment_slips(uuid)', 'execute')                 as visitors_cant_list_slips,
  pg_get_functiondef('public.get_order_receipt(uuid)'::regprocedure) like '%tracking_number%'
    and pg_get_functiondef('public.get_order_receipt(uuid)'::regprocedure) not like '%customer_phone%' as order_page_shows_tracking_not_phone;
