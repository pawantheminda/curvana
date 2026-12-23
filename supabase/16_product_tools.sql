-- =====================================================================
-- Curvana & Co: product tools — scheduled launches, cost prices and
-- profit, and "Notify me when back in stock".
--
-- Run AFTER 01, 05, 07, 09 and 13 (any time after 15 is fine). Supabase →
-- SQL Editor → New query → paste this whole file → Run. The check at the
-- bottom should show ONE row with every column true. It's safe to run
-- again: it never deletes products, cost prices, order costs or requests.
--
-- What it does:
--   1. Scheduled launch: a new column on each product, publish_at ("Publish
--      at", a date and time). While it's in the future the product is
--      hidden from visitors exactly like a product that isn't published:
--      the shop, search, the sitemap and its own address (404) can't see
--      it, and it can't be ordered. When the time comes it appears by
--      itself (nothing has to run). Empty = no schedule. Admins always see
--      every product.
--   2. Cost prices (product_costs): what each product costs the shop, in
--      a SEPARATE table that only admins can read or change. Visitors and
--      customers can't read it at all, and the products table (which
--      everyone reads) never contains it.
--   3. Order costs (order_costs): when an order is placed, the database
--      copies each piece's cost price at that moment, so profit stays
--      right even if a cost price changes later. Admins only; customers
--      can read their own orders, so the costs are never on the order
--      itself. When an admin changes the pieces of an order, the costs are
--      worked out again (pieces already there keep their cost).
--   4. Back-in-stock requests (stock_alerts): one row per product, colour,
--      size and email address. Only admins can read them, mark them as
--      emailed or delete them. Nothing here sends emails.
--   5. request_stock_alert(product, colour, size, email): the only way in
--      from the website ("Notify me" on a sold-out size). The same checks
--      and limits as the newsletter: a real-looking email address, at most
--      5 tries per internet connection in 10 minutes and 300 in total in
--      10 minutes (connections kept only as a scrambled code, for 1 day).
--      It answers with one word only:
--        ok        saved (or already saved: the same answer)
--        invalid   that isn't an email address, or not a size we sell
--        busy      too many requests: try again in a few minutes
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Scheduled launch
-- ---------------------------------------------------------------------
alter table public.products add column if not exists publish_at timestamptz;

-- on the shop = published, and the launch time (if any) has come
drop policy if exists "products: read published (admins read all)" on public.products;
drop policy if exists "products: read live (admins read all)" on public.products;
create policy "products: read live (admins read all)"
  on public.products for select
  to anon, authenticated
  using ((published and (publish_at is null or publish_at <= now())) or (select public.is_admin()));

-- old addresses of a scheduled product don't give it away either
drop policy if exists "product_old_slugs: read for products on the shop" on public.product_old_slugs;
create policy "product_old_slugs: read for products on the shop"
  on public.product_old_slugs for select
  to anon, authenticated
  using (
    exists (select 1 from public.products p
             where p.id = product_id and p.published and (p.publish_at is null or p.publish_at <= now()))
    or (select public.is_admin())
  );

-- orders: a piece that isn't launched yet can't be ordered (admins taking
-- an order by hand can still add it)
create or replace function public.orders_refuse_scheduled()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  problems jsonb;
begin
  if public.is_admin() or jsonb_typeof(new.items) is distinct from 'array' then
    return new;
  end if;
  select jsonb_agg(jsonb_build_object(
           'product_id', x.value ->> 'product_id',
           'colour_id',  coalesce(x.value ->> 'colour_id', ''),
           'size',       x.value ->> 'size',
           'name',       p.name,
           'problem',    'unavailable'))
    into problems
    from jsonb_array_elements(new.items) x
    join public.products p
      on p.id::text = x.value ->> 'product_id'
   where p.publish_at is not null and p.publish_at > now();
  if problems is not null then
    raise exception 'Some pieces in your bag have just sold out or are no longer available.'
      using errcode = 'CUITM', detail = problems::text;
  end if;
  return new;
end;
$$;
revoke all on function public.orders_refuse_scheduled() from public;

drop trigger if exists orders_refuse_scheduled on public.orders;
create trigger orders_refuse_scheduled
  before insert on public.orders
  for each row execute function public.orders_refuse_scheduled();


-- ---------------------------------------------------------------------
-- 2. Cost prices (admins only)
-- ---------------------------------------------------------------------
create table if not exists public.product_costs (
  product_id  uuid primary key references public.products (id) on delete cascade,
  cost        integer not null check (cost between 0 and 100000000),   -- rupees, like the prices
  updated_at  timestamptz not null default now()
);

alter table public.product_costs enable row level security;
revoke all on table public.product_costs from anon, authenticated;
grant select, insert, update, delete on table public.product_costs to authenticated;   -- policies: admins only

drop policy if exists "product_costs: admins read" on public.product_costs;
create policy "product_costs: admins read"
  on public.product_costs for select to authenticated
  using ((select public.is_admin()));
drop policy if exists "product_costs: admins add" on public.product_costs;
create policy "product_costs: admins add"
  on public.product_costs for insert to authenticated
  with check ((select public.is_admin()));
drop policy if exists "product_costs: admins change" on public.product_costs;
create policy "product_costs: admins change"
  on public.product_costs for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists "product_costs: admins delete" on public.product_costs;
create policy "product_costs: admins delete"
  on public.product_costs for delete to authenticated
  using ((select public.is_admin()));

create or replace function public.product_costs_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists product_costs_touch on public.product_costs;
create trigger product_costs_touch
  before insert or update on public.product_costs
  for each row execute function public.product_costs_touch();


-- ---------------------------------------------------------------------
-- 3. Order costs: each piece's cost price when the order was placed
-- ---------------------------------------------------------------------
create table if not exists public.order_costs (
  order_id    uuid primary key references public.orders (id) on delete cascade,
  items       jsonb not null default '[]'::jsonb,   -- [{product_id, colour_id, size, qty, cost}] (cost null = none set then)
  total_cost  integer,                              -- null when a piece had no cost price
  updated_at  timestamptz not null default now()
);

alter table public.order_costs enable row level security;
revoke all on table public.order_costs from anon, authenticated;
grant select on table public.order_costs to authenticated;          -- policy: admins only; written by the database only

drop policy if exists "order_costs: admins read" on public.order_costs;
create policy "order_costs: admins read"
  on public.order_costs for select to authenticated
  using ((select public.is_admin()));

create or replace function public.orders_record_costs()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_lines jsonb := '[]'::jsonb;
  lines     jsonb;
begin
  if tg_op = 'UPDATE' then
    if new.items is not distinct from old.items then
      return new;
    end if;
    select coalesce(c.items, '[]'::jsonb) into old_lines from public.order_costs c where c.order_id = new.id;
    old_lines := coalesce(old_lines, '[]'::jsonb);
  end if;
  if jsonb_typeof(new.items) is distinct from 'array' then
    return new;
  end if;

  -- a piece already in the order keeps the cost it had; a new one gets today's
  select coalesce(jsonb_agg(jsonb_build_object(
           'product_id', x.value ->> 'product_id',
           'colour_id',  coalesce(x.value ->> 'colour_id', ''),
           'size',       x.value ->> 'size',
           'qty',        case when coalesce(x.value ->> 'qty', '') ~ '^[0-9]{1,4}$' then (x.value ->> 'qty')::integer else 0 end,
           'cost',       coalesce(
                           (select (o.value ->> 'cost')::integer
                              from jsonb_array_elements(old_lines) o
                             where o.value ->> 'product_id' = x.value ->> 'product_id'
                               and o.value ->> 'colour_id' = coalesce(x.value ->> 'colour_id', '')
                               and o.value ->> 'size' = x.value ->> 'size'
                               and jsonb_typeof(o.value -> 'cost') = 'number'
                             limit 1),
                           (select pc.cost from public.product_costs pc
                             where pc.product_id::text = x.value ->> 'product_id'))
         ) order by x.n), '[]'::jsonb)
    into lines
    from jsonb_array_elements(new.items) with ordinality as x(value, n);

  insert into public.order_costs (order_id, items, total_cost, updated_at)
  values (
    new.id, lines,
    case when exists (select 1 from jsonb_array_elements(lines) l where jsonb_typeof(l.value -> 'cost') <> 'number')
         then null
         else (select coalesce(sum((l.value ->> 'cost')::integer * (l.value ->> 'qty')::integer), 0)
                 from jsonb_array_elements(lines) l)::integer
    end,
    now()
  )
  on conflict (order_id) do update
    set items = excluded.items, total_cost = excluded.total_cost, updated_at = excluded.updated_at;
  return new;
end;
$$;
revoke all on function public.orders_record_costs() from public;

drop trigger if exists orders_record_costs on public.orders;
create trigger orders_record_costs
  after insert or update of items on public.orders
  for each row execute function public.orders_record_costs();


-- ---------------------------------------------------------------------
-- 4. Back-in-stock requests (admins only)
-- ---------------------------------------------------------------------
create table if not exists public.stock_alerts (
  id           uuid primary key default gen_random_uuid(),
  product_id   uuid not null references public.products (id) on delete cascade,
  colour_id    text not null default ''
                 check (char_length(colour_id) <= 40 and colour_id ~ '^([a-z0-9]+(-[a-z0-9]+)*)?$'),
  size         text not null check (size in ('L', 'XL', '2XL', '3XL', '4XL')),
  email        text not null
                 check (email = lower(btrim(email))
                        and char_length(email) between 6 and 254
                        and email ~ '^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$'),
  created_at   timestamptz not null default now(),
  notified_at  timestamptz,                                   -- for later: when the email was sent
  constraint stock_alerts_once unique (product_id, colour_id, size, email)
);
create index if not exists stock_alerts_waiting_idx on public.stock_alerts (product_id, colour_id, size) where notified_at is null;
create index if not exists stock_alerts_created_idx on public.stock_alerts (created_at desc);

alter table public.stock_alerts enable row level security;
revoke all on table public.stock_alerts from anon, authenticated;
grant select, delete on table public.stock_alerts to authenticated;
grant update (notified_at) on table public.stock_alerts to authenticated;

drop policy if exists "stock_alerts: admins read" on public.stock_alerts;
create policy "stock_alerts: admins read"
  on public.stock_alerts for select to authenticated
  using ((select public.is_admin()));
drop policy if exists "stock_alerts: admins mark emailed" on public.stock_alerts;
create policy "stock_alerts: admins mark emailed"
  on public.stock_alerts for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists "stock_alerts: admins delete" on public.stock_alerts;
create policy "stock_alerts: admins delete"
  on public.stock_alerts for delete to authenticated
  using ((select public.is_admin()));

-- tries, for the limits (a scrambled code per internet connection; 1 day; nobody can read it)
create table if not exists public.stock_alert_attempts (
  id          bigint generated always as identity primary key,
  ip_hash     text,
  created_at  timestamptz not null default now()
);
create index if not exists stock_alert_attempts_ip_idx on public.stock_alert_attempts (ip_hash, created_at desc);
create index if not exists stock_alert_attempts_time_idx on public.stock_alert_attempts (created_at desc);
alter table public.stock_alert_attempts enable row level security;
revoke all on table public.stock_alert_attempts from anon, authenticated;


-- ---------------------------------------------------------------------
-- 5. request_stock_alert(): the "Notify me" form's button
-- ---------------------------------------------------------------------
create or replace function public.request_stock_alert(p_product uuid, p_colour text, p_size text, p_email text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  max_per_ip_10_minutes  constant integer := 5;
  max_all_10_minutes     constant integer := 300;
  v_email    text := lower(btrim(coalesce(p_email, '')));
  v_colour   text := coalesce(p_colour, '');
  headers    json;
  v_ip       text;
  v_ip_hash  text;
  p          public.products;
  col        jsonb;
begin
  -- not an email address: answered straight away, nothing is written
  if char_length(v_email) not between 6 and 254 or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$' then
    return 'invalid';
  end if;
  if not (coalesce(p_size, '') = any (array['L', 'XL', '2XL', '3XL', '4XL']))
     or char_length(v_colour) > 40 or v_colour !~ '^([a-z0-9]+(-[a-z0-9]+)*)?$' then
    return 'invalid';
  end if;

  -- the limits (the same as the newsletter's)
  begin
    headers := nullif(current_setting('request.headers', true), '')::json;
  exception when others then
    headers := null;
  end;
  v_ip := trim(coalesce(
    headers ->> 'cf-connecting-ip',
    nullif(trim(split_part(coalesce(headers ->> 'x-forwarded-for', ''), ',', 1)), ''),
    headers ->> 'x-real-ip',
    ''
  ));
  if v_ip <> '' then
    v_ip_hash := md5((select secret from public.newsletter_secret where id) || ':stock-alert:' || v_ip);
    if (select count(*) from public.stock_alert_attempts
         where ip_hash = v_ip_hash and created_at > now() - interval '10 minutes') >= max_per_ip_10_minutes then
      return 'busy';
    end if;
  end if;
  if (select count(*) from public.stock_alert_attempts
       where created_at > now() - interval '10 minutes') >= max_all_10_minutes then
    return 'busy';
  end if;
  insert into public.stock_alert_attempts (ip_hash) values (v_ip_hash);
  delete from public.stock_alert_attempts where created_at < now() - interval '1 day';

  -- only a product on the shop, and a colour it has
  select * into p from public.products
   where id = p_product and published and (publish_at is null or publish_at <= now());
  if not found then
    return 'invalid';
  end if;
  col := public.product_colour(p.colours, v_colour);
  if col is null then
    return 'invalid';
  end if;

  -- saved, or already saved: the same answer either way
  insert into public.stock_alerts (product_id, colour_id, size, email)
  values (p.id, coalesce(col ->> 'id', v_colour), p_size, v_email)
  on conflict (product_id, colour_id, size, email) do update set notified_at = null
    where public.stock_alerts.notified_at is not null;          -- asked again after an email: waiting again
  return 'ok';
end;
$$;
revoke all on function public.request_stock_alert(uuid, text, text, text) from public;
grant execute on function public.request_stock_alert(uuid, text, text, text) to anon, authenticated;

-- tell the website's API about the new column, tables and function straight away
notify pgrst, 'reload schema';


-- =====================================================================
-- CHECK: one row, every column true.
-- (rejects_bad_emails calls the form with a bad address: nothing is written.)
-- =====================================================================
select
  exists (select 1 from information_schema.columns
           where table_schema = 'public' and table_name = 'products' and column_name = 'publish_at') as publish_at_ready,
  exists (select 1 from pg_policies
           where schemaname = 'public' and tablename = 'products' and cmd = 'SELECT'
             and qual like '%publish_at%')
    and not exists (select 1 from pg_policies
           where schemaname = 'public' and tablename = 'products'
             and policyname = 'products: read published (admins read all)')                 as shop_hides_scheduled,
  exists (select 1 from pg_policies
           where schemaname = 'public' and tablename = 'product_old_slugs' and qual like '%publish_at%') as old_links_hide_scheduled,
  exists (select 1 from pg_trigger
           where tgrelid = 'public.orders'::regclass and tgname = 'orders_refuse_scheduled')  as orders_refuse_scheduled,
  not exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'products' and column_name ilike '%cost%') as products_have_no_cost,
  (select bool_and(relrowsecurity) from pg_class
    where oid in ('public.product_costs'::regclass, 'public.order_costs'::regclass,
                  'public.stock_alerts'::regclass, 'public.stock_alert_attempts'::regclass)) as row_security_on,
  not has_table_privilege('anon', 'public.product_costs', 'select')
    and not has_table_privilege('anon', 'public.product_costs', 'insert')
    and not has_table_privilege('anon', 'public.product_costs', 'update')
    and not has_table_privilege('anon', 'public.order_costs', 'select')
    and not has_table_privilege('anon', 'public.stock_alerts', 'select')
    and not has_table_privilege('anon', 'public.stock_alerts', 'insert')
    and not has_table_privilege('anon', 'public.stock_alert_attempts', 'select')           as visitors_cant_read_costs_or_requests,
  (select count(*) = 4 from pg_policies
    where schemaname = 'public' and tablename = 'product_costs'
      and coalesce(qual, '') || coalesce(with_check, '') like '%is_admin%')
    and (select count(*) = 1 from pg_policies
          where schemaname = 'public' and tablename = 'order_costs' and qual like '%is_admin%')
    and (select count(*) = 3 from pg_policies
          where schemaname = 'public' and tablename = 'stock_alerts'
            and coalesce(qual, '') || coalesce(with_check, '') like '%is_admin%')            as only_admins_read_them,
  not has_table_privilege('authenticated', 'public.order_costs', 'insert')
    and not has_table_privilege('authenticated', 'public.order_costs', 'update')
    and not has_table_privilege('authenticated', 'public.stock_alerts', 'insert')
    and not has_column_privilege('authenticated', 'public.stock_alerts', 'email', 'update') as costs_and_requests_cant_be_made_up,
  exists (select 1 from pg_trigger
           where tgrelid = 'public.orders'::regclass and tgname = 'orders_record_costs')      as orders_keep_their_costs,
  exists (select 1 from pg_constraint
           where conrelid = 'public.stock_alerts'::regclass and conname = 'stock_alerts_once') as each_request_once,
  has_function_privilege('anon', 'public.request_stock_alert(uuid, text, text, text)', 'execute') as visitors_can_ask,
  (select bool_and(prosecdef) from pg_proc
    where oid in ('public.request_stock_alert(uuid, text, text, text)'::regprocedure,
                  'public.orders_record_costs()'::regprocedure,
                  'public.orders_refuse_scheduled()'::regprocedure))                        as runs_safely,
  public.request_stock_alert(gen_random_uuid(), '', 'XL', 'not an email') = 'invalid'       as rejects_bad_emails;
