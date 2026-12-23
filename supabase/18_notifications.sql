-- =====================================================================
-- 18_notifications.sql — emails (Brevo) and phone notifications
--
-- Run AFTER 01–17. Supabase → SQL Editor → New query → paste all of this
-- file → Run. Safe to run again (it keeps your settings, phone
-- sign-ups and the list of people who unsubscribed).
--
-- Before running it, switch on two Supabase extensions (Database →
-- Extensions): pg_net (lets the database call the "notify" function) and
-- pg_cron (the clock for the 8:00 am email). This file tries to switch
-- them on itself; the check at the end says if it couldn't.
--
-- WHAT HAPPENS
--   New order        the database calls the "notify" Edge Function the
--                    moment an order is saved: an email to you, and a
--                    notification on every phone that turned them on.
--   Back in stock    when a product is saved and a size someone is
--                    waiting for is in stock again, the function emails
--                    everyone waiting for it (once) and marks them
--                    notified.
--   Every morning    at 8:00 am Sri Lanka time (02:30 UTC) the summary
--                    of yesterday is emailed to you.
--   Every hour       a check that catches anything missed (an email
--                    that failed, a scheduled product that just went on
--                    the shop).
--   Unsubscribe      every email to a customer has an unsubscribe link.
--                    Their address goes on a "don't email" list, their
--                    waiting back-in-stock requests are removed and the
--                    newsletter marks them unsubscribed. Asking for a
--                    back-in-stock email again takes them off the list.
--
-- The email account (Brevo) and its keys are Edge Function secrets in
-- Supabase, never in this file or the website (see README →
-- Emails and phone notifications). Nothing secret is in the database:
-- the function's address below is public, and everything it does when
-- called without a sign-in happens at most once (an email per order, per
-- request, per day), so calling it again sends nothing new.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 0. Needs 16 (back-in-stock requests) and 17 (team, activity log)
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.stock_alerts') is null or to_regprocedure('public.activity_add(text, text, text, text, text, jsonb)') is null then
    raise exception 'Run 16_product_tools.sql and 17_team_and_activity.sql first, then this file.';
  end if;
end;
$$;

-- pg_net and pg_cron: switched on here if they aren't yet (Supabase
-- allows both). If this isn't allowed, switch them on in Database →
-- Extensions and run this file again.
do $$
begin
  begin
    create extension if not exists pg_net with schema extensions;
  exception when others then
    raise notice 'pg_net is not switched on: Database → Extensions → pg_net, then run this file again.';
  end;
  begin
    create extension if not exists pg_cron with schema pg_catalog;
  exception when others then
    raise notice 'pg_cron is not switched on: Database → Extensions → pg_cron, then run this file again.';
  end;
end;
$$;


-- ---------------------------------------------------------------------
-- 1. notify_settings — one private row: where your emails go, and the
--    switches (Settings → Notifications). Owners only.
-- ---------------------------------------------------------------------
create table if not exists public.notify_settings (
  id                   boolean primary key default true check (id),
  owner_email          text not null default ''
                         check (owner_email = '' or (owner_email = lower(btrim(owner_email))
                                and char_length(owner_email) between 6 and 254
                                and owner_email ~ '^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$')),   -- empty = every owner's login email
  daily_summary        boolean not null default true,
  new_order_email      boolean not null default true,
  new_order_push       boolean not null default true,
  back_in_stock_email  boolean not null default true,
  updated_at           timestamptz not null default now()
);
insert into public.notify_settings (id) values (true) on conflict (id) do nothing;

alter table public.notify_settings enable row level security;
revoke all on table public.notify_settings from anon, authenticated;
grant select on table public.notify_settings to authenticated;
grant update (owner_email, daily_summary, new_order_email, new_order_push, back_in_stock_email) on table public.notify_settings to authenticated;

drop policy if exists "notify_settings: owners read" on public.notify_settings;
create policy "notify_settings: owners read"
  on public.notify_settings for select to authenticated
  using ((select public.is_admin()));
drop policy if exists "notify_settings: owners change" on public.notify_settings;
create policy "notify_settings: owners change"
  on public.notify_settings for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create or replace function public.notify_settings_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.id := true;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists notify_settings_touch on public.notify_settings;
create trigger notify_settings_touch
  before update on public.notify_settings
  for each row execute function public.notify_settings_touch();

-- the activity log (17): "Changed notifications: …"
create or replace function public.notify_settings_log_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed text[] := public.activity_changed(to_jsonb(old), to_jsonb(new), array['updated_at']);
begin
  if array_length(changed, 1) > 0 then
    perform public.activity_add('settings', 'edited', null, 'Notifications',
      'Changed notifications: ' || public.activity_words(changed), jsonb_build_object('fields', to_jsonb(changed)));
  end if;
  return null;
end;
$$;
revoke all on function public.notify_settings_log_activity() from public, anon, authenticated;
drop trigger if exists notify_settings_log_activity on public.notify_settings;
create trigger notify_settings_log_activity
  after update on public.notify_settings
  for each row execute function public.notify_settings_log_activity();


-- ---------------------------------------------------------------------
-- 2. notify_sent — what has been sent, so nothing is sent twice
--    ("new-order" + the order's id, "daily" + the date). Only the
--    "notify" function uses it.
-- ---------------------------------------------------------------------
create table if not exists public.notify_sent (
  kind  text not null check (char_length(kind) <= 40),
  key   text not null check (char_length(key) <= 200),
  at    timestamptz not null default now(),
  primary key (kind, key)
);
alter table public.notify_sent enable row level security;
revoke all on table public.notify_sent from anon, authenticated;


-- ---------------------------------------------------------------------
-- 3. push_subscriptions — phones and computers that turned on
--    notifications (Settings → Notifications → Turn on). Owners only.
--    Each owner sees and removes only their own; the function sends to
--    every owner's (someone who stops being an owner gets nothing).
-- ---------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  endpoint    text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh      text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}={0,2}$'),
  auth        text not null check (auth ~ '^[A-Za-z0-9_-]{16,32}={0,2}$'),
  label       text not null default '' check (char_length(label) <= 120),     -- "iPhone", "Android phone", "Windows computer"
  created_at  timestamptz not null default now(),
  last_used_at timestamptz
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;
revoke all on table public.push_subscriptions from anon, authenticated;
grant select on table public.push_subscriptions to authenticated;

drop policy if exists "push_subscriptions: owners read their own" on public.push_subscriptions;
create policy "push_subscriptions: owners read their own"
  on public.push_subscriptions for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_admin()));

-- the "Turn on" button: saves this device for the signed-in owner
create or replace function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_label text default '')
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.is_admin() then
    return 'denied';
  end if;
  if coalesce(p_endpoint, '') !~ '^https://' or char_length(p_endpoint) > 1000
     or coalesce(p_p256dh, '') !~ '^[A-Za-z0-9_-]{80,100}={0,2}$'
     or coalesce(p_auth, '') !~ '^[A-Za-z0-9_-]{16,32}={0,2}$' then
    return 'invalid';
  end if;
  if (select count(*) from public.push_subscriptions where user_id = auth.uid()) >= 20
     and not exists (select 1 from public.push_subscriptions where endpoint = p_endpoint) then
    return 'full';
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, label)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(coalesce(p_label, ''), 120))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, label = excluded.label;
  return 'ok';
end;
$$;

-- the "Turn off" button: removes this device (only your own)
create or replace function public.push_unsubscribe(p_endpoint text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then return 'denied'; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
  return 'ok';
end;
$$;
revoke all on function public.push_subscribe(text, text, text, text) from public, anon;
revoke all on function public.push_unsubscribe(text) from public, anon;
grant execute on function public.push_subscribe(text, text, text, text) to authenticated;   -- checks for an owner itself
grant execute on function public.push_unsubscribe(text) to authenticated;


-- ---------------------------------------------------------------------
-- 4. email_suppressions — people who unsubscribed: no more emails.
--    Nobody can read it from the website; only the function uses it.
-- ---------------------------------------------------------------------
create table if not exists public.email_suppressions (
  email       text primary key
                check (email = lower(btrim(email)) and char_length(email) between 3 and 254),
  created_at  timestamptz not null default now()
);
alter table public.email_suppressions enable row level security;
revoke all on table public.email_suppressions from anon, authenticated;

-- the unsubscribe link (through the function, which checks the link's code)
create or replace function public.email_unsubscribe(p_email text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if char_length(v_email) not between 3 and 254 or position('@' in v_email) = 0 then
    return 'invalid';
  end if;
  insert into public.email_suppressions (email) values (v_email) on conflict (email) do nothing;
  delete from public.stock_alerts where email = v_email and notified_at is null;
  update public.newsletter_subscribers set unsubscribed = true where email = v_email and not unsubscribed;
  return 'ok';
end;
$$;
revoke all on function public.email_unsubscribe(text) from public, anon, authenticated;
grant execute on function public.email_unsubscribe(text) to service_role;

-- asking for a back-in-stock email again (the "Notify me" form) means
-- they want emails again: off the "don't email" list. Only the form
-- counts: it runs as the database's owner (request_stock_alert), while
-- the dashboard's "mark as not emailed" runs as a signed-in user and the
-- function's own retries run as the service key. (This trigger runs as
-- whoever made the change, on purpose: that's how it can tell.)
create or replace function public.stock_alerts_resubscribe()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated', 'service_role') then
    return null;
  end if;
  if tg_op = 'INSERT' or (new.notified_at is null and old.notified_at is not null) then
    delete from public.email_suppressions where email = new.email;
  end if;
  return null;
end;
$$;
revoke all on function public.stock_alerts_resubscribe() from public, anon, authenticated;
drop trigger if exists stock_alerts_resubscribe on public.stock_alerts;
create trigger stock_alerts_resubscribe
  after insert or update of notified_at on public.stock_alerts
  for each row execute function public.stock_alerts_resubscribe();


-- ---------------------------------------------------------------------
-- 5. Helpers the function uses (it signs in with the service key; the
--    website can't call these)
-- ---------------------------------------------------------------------
-- a colour + size is in stock: switched on, and its count (if counted) above 0
create or replace function public.notify_size_available(p_colours jsonb, p_colour text, p_size text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce((
    select (c -> 'sizes') ? p_size
       and (jsonb_typeof(c -> 'stock' -> p_size) is distinct from 'number' or (c -> 'stock' ->> p_size)::integer > 0)
      from (select public.product_colour(p_colours, p_colour) as c) x
     where jsonb_typeof(c -> 'sizes') = 'array'
  ), false);
$$;

-- back-in-stock requests that can be emailed now (product on the shop,
-- size in stock, person not unsubscribed), with what the email needs
create or replace function public.notify_ready_alerts(p_product uuid default null)
returns table (id uuid, product_id uuid, colour_id text, size text, email text,
               product_name text, product_slug text, colour_name text, colours integer, photo text, price integer)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.product_id, a.colour_id, a.size, a.email,
         p.name, p.slug,
         coalesce(public.product_colour(p.colours, a.colour_id) ->> 'name', ''),
         jsonb_array_length(p.colours),
         coalesce(public.product_colour(p.colours, a.colour_id) -> 'photos' -> 0 ->> 'src', p.photos -> 0 ->> 'src'),
         p.price
    from public.stock_alerts a
    join public.products p on p.id = a.product_id
   where a.notified_at is null
     and (p_product is null or a.product_id = p_product)
     and p.published and (p.publish_at is null or p.publish_at <= now())
     and public.notify_size_available(p.colours, a.colour_id, a.size)
     and not exists (select 1 from public.email_suppressions s where s.email = a.email)
   order by a.created_at
   limit 500;
$$;

-- who gets your notices: the email from Settings (or every owner's login
-- email), and every owner's phones
create or replace function public.notify_owner_contacts()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'settings', (select to_jsonb(s) from public.notify_settings s where s.id),
    'owner_emails', coalesce((select jsonb_agg(distinct lower(u.email)) from public.admins a join auth.users u on u.id = a.user_id where u.email is not null), '[]'::jsonb),
    'push', coalesce((select jsonb_agg(jsonb_build_object('id', ps.id, 'endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth', ps.auth))
                        from public.push_subscriptions ps where exists (select 1 from public.admins a where a.user_id = ps.user_id)), '[]'::jsonb)
  );
$$;

revoke all on function public.notify_size_available(jsonb, text, text) from public, anon, authenticated;
revoke all on function public.notify_ready_alerts(uuid) from public, anon, authenticated;
revoke all on function public.notify_owner_contacts() from public, anon, authenticated;
grant execute on function public.notify_size_available(jsonb, text, text) to service_role;
grant execute on function public.notify_ready_alerts(uuid) to service_role;
grant execute on function public.notify_owner_contacts() to service_role;
grant select, insert, update, delete on table public.notify_sent, public.push_subscriptions, public.email_suppressions, public.notify_settings to service_role;


-- ---------------------------------------------------------------------
-- 6. The database calls the "notify" function (pg_net, in the
--    background: a slow or failing email never holds up an order)
-- ---------------------------------------------------------------------
-- the function's address (public). Another Supabase project? Change it here.
create or replace function public.notify_function_url()
returns text
language sql
immutable
set search_path = ''
as $$ select 'https://tiiwkceozoyyauiozzky.supabase.co/functions/v1/notify'::text $$;

create or replace function public.notify_post(p_body jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if to_regprocedure('net.http_post(text, jsonb, jsonb, jsonb, integer)') is null then
    return;                                                   -- pg_net is off: the hourly check can't run either
  end if;
  execute 'select net.http_post(url := $1, body := $2, params := ''{}''::jsonb, headers := $3, timeout_milliseconds := 10000)'
    using public.notify_function_url(), p_body, '{"Content-Type": "application/json"}'::jsonb;
exception when others then
  raise warning 'notify_post: % (the hourly check will try again)', sqlerrm;   -- never stops the order or the save
end;
$$;
revoke all on function public.notify_post(jsonb) from public, anon, authenticated;

-- a new order (from the shop or added by hand)
create or replace function public.orders_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.notify_post(jsonb_build_object('action', 'new-order', 'order_id', new.id));
  return null;
end;
$$;
revoke all on function public.orders_notify() from public, anon, authenticated;
drop trigger if exists orders_notify on public.orders;
create trigger orders_notify
  after insert on public.orders
  for each row execute function public.orders_notify();

-- a product saved (stock, sizes, put on the shop): someone waiting for a
-- size that is in stock now?
create or replace function public.products_notify_restock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.published and (new.publish_at is null or new.publish_at <= now())
     and exists (select 1 from public.stock_alerts a
                  where a.product_id = new.id and a.notified_at is null
                    and public.notify_size_available(new.colours, a.colour_id, a.size)) then
    perform public.notify_post(jsonb_build_object('action', 'back-in-stock', 'product_id', new.id));
  end if;
  return null;
end;
$$;
revoke all on function public.products_notify_restock() from public, anon, authenticated;
drop trigger if exists products_notify_restock on public.products;
create trigger products_notify_restock
  after update of colours, published, publish_at on public.products
  for each row execute function public.products_notify_restock();


-- ---------------------------------------------------------------------
-- 7. The clock (pg_cron): 8:00 am Sri Lanka time = 02:30 UTC, and the
--    hourly check at 7 minutes past. Running this file again updates
--    the two jobs (same names), never adds more.
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('cron.schedule(text, text, text)') is null then
    raise notice 'pg_cron is off: no 8:00 am email until it is on (Database → Extensions), then run this file again.';
    return;
  end if;
  perform cron.schedule('curvana-daily-summary', '30 2 * * *', $job$select public.notify_post('{"action": "daily-summary"}'::jsonb)$job$);
  perform cron.schedule('curvana-notify-check', '7 * * * *', $job$select public.notify_post('{"action": "sweep"}'::jsonb)$job$);
end;
$$;

-- for the check below: both clock jobs are there
create or replace function public.notify_schedule_ready()
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  n integer;
begin
  if to_regclass('cron.job') is null then return false; end if;
  execute 'select count(*) from cron.job where jobname in (''curvana-daily-summary'', ''curvana-notify-check'')' into n;
  return n = 2;
end;
$$;

-- tell the website's API about the new tables and functions straight away
notify pgrst, 'reload schema';


-- =====================================================================
-- CHECK: one row, every column true.
-- (pg_net_on and schedule_on are false until those extensions are on.)
-- =====================================================================
select
  (to_regclass('public.notify_settings') is not null and to_regclass('public.notify_sent') is not null
    and to_regclass('public.push_subscriptions') is not null and to_regclass('public.email_suppressions') is not null) as notify_tables_ready,
  (select bool_and(relrowsecurity) from pg_class
    where oid in ('public.notify_settings'::regclass, 'public.notify_sent'::regclass,
                  'public.push_subscriptions'::regclass, 'public.email_suppressions'::regclass))            as row_security_on,
  (select count(*) = 1 from public.notify_settings)                                                         as settings_row_ready,
  (select count(*) = 2 from pg_policies where schemaname = 'public' and tablename = 'notify_settings'
     and coalesce(qual, '') || coalesce(with_check, '') like '%is_admin(%')
    and not has_table_privilege('anon', 'public.notify_settings', 'SELECT')                                 as settings_owner_only,
  not (has_table_privilege('anon', 'public.push_subscriptions', 'SELECT')
    or has_table_privilege('authenticated', 'public.push_subscriptions', 'INSERT')
    or has_table_privilege('authenticated', 'public.push_subscriptions', 'UPDATE')
    or has_table_privilege('authenticated', 'public.push_subscriptions', 'DELETE'))
    and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'push_subscriptions' and qual like '%is_admin(%') as phones_owner_only,
  not (has_table_privilege('anon', 'public.email_suppressions', 'SELECT') or has_table_privilege('authenticated', 'public.email_suppressions', 'SELECT')
    or has_table_privilege('anon', 'public.notify_sent', 'SELECT') or has_table_privilege('authenticated', 'public.notify_sent', 'SELECT')) as private_lists_private,
  not (has_function_privilege('anon', 'public.email_unsubscribe(text)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.email_unsubscribe(text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.notify_ready_alerts(uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.notify_owner_contacts()', 'EXECUTE')
    or has_function_privilege('anon', 'public.notify_post(jsonb)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.notify_post(jsonb)', 'EXECUTE'))                    as website_cant_send,
  exists (select 1 from pg_trigger where tgname = 'orders_notify' and tgrelid = 'public.orders'::regclass)    as new_orders_notify,
  exists (select 1 from pg_trigger where tgname = 'products_notify_restock' and tgrelid = 'public.products'::regclass) as restocks_notify,
  exists (select 1 from pg_trigger where tgname = 'stock_alerts_resubscribe' and tgrelid = 'public.stock_alerts'::regclass) as asking_again_resubscribes,
  public.notify_size_available('[{"id": "a", "sizes": ["XL"], "stock": {"XL": 2, "L": 0}}]'::jsonb, 'a', 'XL')
    and not public.notify_size_available('[{"id": "a", "sizes": ["XL"], "stock": {"XL": 0}}]'::jsonb, 'a', 'XL')
    and not public.notify_size_available('[{"id": "a", "sizes": ["L"]}]'::jsonb, 'a', 'XL')                as stock_rule_right,
  to_regprocedure('net.http_post(text, jsonb, jsonb, jsonb, integer)') is not null                          as pg_net_on,
  public.notify_schedule_ready()                                                                             as schedule_on;
