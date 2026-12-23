-- =====================================================================
-- 17_team_and_activity.sql — staff accounts and the activity log
--
-- Run AFTER 01–16. Supabase → SQL Editor → New query → paste all of this
-- file → Run. Safe to run again (it never deletes staff, invites or log
-- lines). If you ever run 04, 05, 15 or 16 again, run this file again
-- afterwards (it updates three of their functions, see part 3).
--
-- TWO KINDS OF DASHBOARD USER
--   Owner  someone in public.admins (as before): everything.
--   Staff  someone in public.staff: orders (read, change, add, notes,
--          timeline, see payment slips), customers (read accounts), and
--          stock (sizes in or out, counts) through set_product_stock().
--          Nothing else: not cost prices or profit, discounts, settings,
--          newsletter, visitors, the team or the activity log, and they
--          can't edit products, photos or categories.
--   The database checks every request (Row Level Security and the
--   functions below), so hiding menu items is only for tidiness.
--
-- THE TEAM (owners only, from Settings → Team)
--   add_staff(email)     someone with an account (email confirmed) joins
--                        straight away; anyone else gets an invite that
--                        turns into staff when an account with that email
--                        is created and its email confirmed.
--   remove_staff(email)  takes away staff access (or the invite) at once.
--   team_list()          owners, staff and invites.
--   Owners are still managed in the SQL Editor only (see README).
--
-- THE ACTIVITY LOG (owners only, Settings → Activity)
--   The database itself writes a line when a product is added, edited or
--   deleted, a price or stock changes, a cost price changes, an order's
--   progress, payment or details change (or an order is added by hand), a
--   setting changes, a promo code or category is added, changed or
--   deleted, and when staff or owners are added or removed. Each line has
--   the time, who did it (email and owner/staff) and what changed.
--   Nobody can change a line, and the dashboard and the API can't delete
--   them (only the SQL Editor can).
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. The team tables (owners read them; only the functions below write)
-- ---------------------------------------------------------------------
create table if not exists public.staff (
  user_id   uuid primary key references auth.users (id) on delete cascade,
  email     text not null default '' check (char_length(email) <= 320),   -- as it was when added; team_list() shows the current one
  added_by  uuid references auth.users (id) on delete set null,
  added_at  timestamptz not null default now()
);

create table if not exists public.staff_invites (
  email       text primary key check (email = lower(btrim(email)) and char_length(email) between 3 and 320),
  invited_by  uuid references auth.users (id) on delete set null,
  invited_at  timestamptz not null default now()
);

alter table public.staff enable row level security;
alter table public.staff_invites enable row level security;
revoke all on table public.staff from anon, authenticated;
revoke all on table public.staff_invites from anon, authenticated;
grant select on table public.staff to authenticated;            -- policy: owners only
grant select on table public.staff_invites to authenticated;    -- policy: owners only

drop policy if exists "staff: owners read" on public.staff;
create policy "staff: owners read"
  on public.staff for select
  to authenticated
  using ((select public.is_admin()));

drop policy if exists "staff_invites: owners read" on public.staff_invites;
create policy "staff_invites: owners read"
  on public.staff_invites for select
  to authenticated
  using ((select public.is_admin()));


-- ---------------------------------------------------------------------
-- 2. Who is this? is_staff(), is_team() (owner or staff) and my_role()
-- ---------------------------------------------------------------------
create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.staff where user_id = (select auth.uid()));
$$;

create or replace function public.is_team()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_admin() or public.is_staff();
$$;

-- the dashboard asks this once after signing in: 'owner', 'staff' or null
create or replace function public.my_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when public.is_admin() then 'owner' when public.is_staff() then 'staff' end;
$$;

revoke all on function public.is_staff() from public;
revoke all on function public.is_team() from public;
revoke all on function public.my_role() from public;
grant execute on function public.is_staff() to anon, authenticated;
grant execute on function public.is_team() to anon, authenticated;
grant execute on function public.my_role() to anon, authenticated;


-- ---------------------------------------------------------------------
-- 3. What staff may reach: orders, customers, all products (to see stock)
--    Owner-only tables keep their is_admin() rules: product_costs,
--    order_costs, promo_codes, newsletter_subscribers, stock_alerts,
--    site_settings and categories (changes), products (changes), photos,
--    admins, staff, staff_invites and activity_log.
-- ---------------------------------------------------------------------

-- products: the team sees every product (hidden and scheduled too); only owners change them
drop policy if exists "products: read live (admins read all)" on public.products;
drop policy if exists "products: read live (team reads all)" on public.products;
create policy "products: read live (team reads all)"
  on public.products for select
  using ((published and (publish_at is null or publish_at <= now())) or (select public.is_team()));

-- orders
drop policy if exists "orders: admins create" on public.orders;
drop policy if exists "orders: team create" on public.orders;
create policy "orders: team create"
  on public.orders for insert
  to authenticated
  with check ((select public.is_team()));

drop policy if exists "orders: read own (admins read all)" on public.orders;
drop policy if exists "orders: read own (team reads all)" on public.orders;
create policy "orders: read own (team reads all)"
  on public.orders for select
  to authenticated
  using (user_id = (select auth.uid()) or (select public.is_team()));

drop policy if exists "orders: admins update" on public.orders;
drop policy if exists "orders: team update" on public.orders;
create policy "orders: team update"
  on public.orders for update
  to authenticated
  using ((select public.is_team()))
  with check ((select public.is_team()));

-- private order notes
drop policy if exists "order_admin_notes: admins read" on public.order_admin_notes;
drop policy if exists "order_admin_notes: admins add" on public.order_admin_notes;
drop policy if exists "order_admin_notes: admins update" on public.order_admin_notes;
drop policy if exists "order_admin_notes: admins delete" on public.order_admin_notes;
drop policy if exists "order_admin_notes: team read" on public.order_admin_notes;
drop policy if exists "order_admin_notes: team add" on public.order_admin_notes;
drop policy if exists "order_admin_notes: team update" on public.order_admin_notes;
drop policy if exists "order_admin_notes: team delete" on public.order_admin_notes;
create policy "order_admin_notes: team read"   on public.order_admin_notes for select to authenticated using ((select public.is_team()));
create policy "order_admin_notes: team add"    on public.order_admin_notes for insert to authenticated with check ((select public.is_team()));
create policy "order_admin_notes: team update" on public.order_admin_notes for update to authenticated using ((select public.is_team())) with check ((select public.is_team()));
create policy "order_admin_notes: team delete" on public.order_admin_notes for delete to authenticated using ((select public.is_team()));

-- the order timeline (15): the team reads it and adds notes
drop policy if exists "order_events: admins read" on public.order_events;
drop policy if exists "order_events: team read" on public.order_events;
create policy "order_events: team read"
  on public.order_events for select
  to authenticated
  using ((select public.is_team()));

drop policy if exists "order_events: admins add notes" on public.order_events;
drop policy if exists "order_events: team adds notes" on public.order_events;
create policy "order_events: team adds notes"
  on public.order_events for insert
  to authenticated
  with check (
    (select public.is_team())
    and kind = 'note'
    and char_length(trim(coalesce(note, ''))) between 1 and 2000
  );

-- card payments (04, for later): with the orders
drop policy if exists "order_payments: admins read" on public.order_payments;
drop policy if exists "order_payments: team read" on public.order_payments;
create policy "order_payments: team read"
  on public.order_payments for select
  to authenticated
  using ((select public.is_team()));

-- customer accounts (names and phone numbers, for the Customers page)
drop policy if exists "profiles: read own (admins read all)" on public.profiles;
drop policy if exists "profiles: read own (team reads all)" on public.profiles;
create policy "profiles: read own (team reads all)"
  on public.profiles for select
  to authenticated
  using (id = (select auth.uid()) or (select public.is_team()));

-- payment slips: the team can open them; only owners delete one
drop policy if exists "payment-slips: admins read" on storage.objects;
drop policy if exists "payment-slips: team read" on storage.objects;
create policy "payment-slips: team read"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'payment-slips' and (select public.is_team()));

-- Three functions from earlier files check is_admin() for order work:
-- adding an order by hand (04/05), adding a piece not launched yet (16)
-- and the list of payment slips (15). They now check is_team(). Their
-- own text is reused, so nothing else in them changes.
do $$
declare
  f   text;
  def text;
begin
  foreach f in array array['public.orders_before_insert()', 'public.orders_refuse_scheduled()', 'public.admin_payment_slips(uuid)'] loop
    def := pg_get_functiondef(f::regprocedure);
    if position('public.is_admin()' in def) > 0 then
      execute replace(def, 'public.is_admin()', 'public.is_team()');
    end if;
  end loop;
end;
$$;


-- ---------------------------------------------------------------------
-- 4. Stock: the team changes sizes and counts, nothing else
--    p_changes: [{"colour_id": "black", "size": "XL", "in_stock": true,
--                 "count": 3}, …]   count: a number 0–9999, or null for
--                 "not counted". A count of 0 means sold out, as in the
--                 product editor. Other sizes and colours are left alone,
--                 so an order confirmed meanwhile isn't undone.
--    Returns the product's colours after the change.
-- ---------------------------------------------------------------------
create or replace function public.set_product_stock(p_product uuid, p_changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  p      public.products%rowtype;
  ch     jsonb;
  cols   jsonb;
  i      integer;
  c      jsonb;
  sz     text;
  on_    boolean;
  cnt    integer;
  sizes  text[];
begin
  if not public.is_team() then
    raise exception 'Only the shop''s team can change stock.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) = 0 or jsonb_array_length(p_changes) > 60 then
    raise exception 'Nothing to change.' using errcode = '22023';
  end if;
  select * into p from public.products where id = p_product for update;
  if not found then
    raise exception 'This product has been deleted.' using errcode = 'P0002';
  end if;
  cols := p.colours;
  for ch in select value from jsonb_array_elements(p_changes) loop
    sz := ch ->> 'size';
    if sz is null or not (sz = any (array['L', 'XL', '2XL', '3XL', '4XL'])) then
      raise exception 'Unknown size: %', coalesce(sz, '(none)') using errcode = '22023';
    end if;
    if jsonb_typeof(ch -> 'in_stock') is distinct from 'boolean' then
      raise exception 'Say whether size % is in stock.', sz using errcode = '22023';
    end if;
    on_ := (ch ->> 'in_stock')::boolean;
    cnt := null;
    if jsonb_typeof(ch -> 'count') = 'number' then
      if (ch ->> 'count') !~ '^\d{1,4}$' then
        raise exception 'A count must be a whole number from 0 to 9999.' using errcode = '22023';
      end if;
      cnt := (ch ->> 'count')::integer;
      if cnt = 0 then on_ := false; end if;
    elsif ch ? 'count' and jsonb_typeof(ch -> 'count') <> 'null' then
      raise exception 'A count must be a whole number from 0 to 9999.' using errcode = '22023';
    end if;
    -- the colour (by id; '' or missing = the first colour)
    i := null;
    for n in 0 .. jsonb_array_length(cols) - 1 loop
      if coalesce(ch ->> 'colour_id', '') = '' and n = 0 or cols -> n ->> 'id' = ch ->> 'colour_id' then i := n; exit; end if;
    end loop;
    if i is null then
      raise exception 'This colour isn''t on the product any more. Reload the page.' using errcode = 'P0002';
    end if;
    c := cols -> i;
    sizes := array(select jsonb_array_elements_text(coalesce(c -> 'sizes', '[]'::jsonb)));
    sizes := array_remove(sizes, sz);
    if on_ then sizes := sizes || sz; end if;
    c := jsonb_set(c, '{sizes}', to_jsonb(coalesce((
      select array_agg(x order by array_position(array['L', 'XL', '2XL', '3XL', '4XL'], x)) from (select distinct x from unnest(sizes) x) d
    ), '{}'::text[])));
    if cnt is null then
      c := jsonb_set(c, '{stock}', coalesce(c -> 'stock', '{}'::jsonb) - sz);
    else
      c := jsonb_set(c, '{stock}', coalesce(c -> 'stock', '{}'::jsonb) || jsonb_build_object(sz, cnt));
    end if;
    cols := jsonb_set(cols, array[i::text], c);
  end loop;
  update public.products set colours = cols where id = p.id;
  return cols;
end;
$$;
revoke all on function public.set_product_stock(uuid, jsonb) from public, anon;
grant execute on function public.set_product_stock(uuid, jsonb) to authenticated;


-- ---------------------------------------------------------------------
-- 5. The activity log
-- ---------------------------------------------------------------------
create table if not exists public.activity_log (
  id            bigint generated always as identity primary key,
  at            timestamptz not null default now(),
  actor         uuid,                                       -- who (null: the database itself or the SQL Editor)
  actor_email   text not null default '',
  actor_role    text not null default 'system'
                  check (actor_role in ('owner', 'staff', 'customer', 'system')),
  area          text not null
                  check (area in ('product', 'price', 'stock', 'cost', 'order', 'settings', 'discount', 'category', 'team')),
  action        text not null check (char_length(action) <= 40),
  target_id     text,
  target_label  text not null default '' check (char_length(target_label) <= 200),
  summary       text not null check (char_length(summary) <= 2000),
  details       jsonb not null default '{}'::jsonb
);
create index if not exists activity_log_at_idx    on public.activity_log (at desc);
create index if not exists activity_log_area_idx  on public.activity_log (area, at desc);
create index if not exists activity_log_actor_idx on public.activity_log (actor_email, at desc);

alter table public.activity_log enable row level security;
revoke all on table public.activity_log from anon, authenticated;
grant select on table public.activity_log to authenticated;      -- policy: owners only. No write grants at all.

drop policy if exists "activity_log: owners read" on public.activity_log;
create policy "activity_log: owners read"
  on public.activity_log for select
  to authenticated
  using ((select public.is_admin()));

-- lines can never be changed; only the SQL Editor can delete them
create or replace function public.activity_log_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'Activity log lines can''t be changed.' using errcode = '42501';
  end if;
  if session_user = 'authenticator' then
    raise exception 'Activity log lines can''t be deleted from the website.' using errcode = '42501';
  end if;
  return old;
end;
$$;
revoke all on function public.activity_log_guard() from public, anon, authenticated;
drop trigger if exists activity_log_guard on public.activity_log;
create trigger activity_log_guard
  before update or delete on public.activity_log
  for each row execute function public.activity_log_guard();

-- add a line (only the triggers below call this)
create or replace function public.activity_add(p_area text, p_action text, p_target text, p_label text, p_summary text, p_details jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  who uuid := auth.uid();
begin
  insert into public.activity_log (actor, actor_email, actor_role, area, action, target_id, target_label, summary, details)
  values (
    who,
    case when who is null then '' else public.current_actor_email() end,
    case when who is null then 'system' when public.is_admin() then 'owner' when public.is_staff() then 'staff' else 'customer' end,
    p_area, left(p_action, 40), p_target, left(coalesce(p_label, ''), 200), left(p_summary, 2000), coalesce(p_details, '{}'::jsonb)
  );
end;
$$;
revoke all on function public.activity_add(text, text, text, text, text, jsonb) from public, anon, authenticated;

-- "LKR 6,890", or "price on request"
create or replace function public.activity_lkr(n integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when n is null then 'price on request' else 'LKR ' || to_char(n, 'FM999,999,999') end;
$$;

-- a column name for people: "delivery_options" → "delivery options"
create or replace function public.activity_words(keys text[])
returns text
language sql
immutable
set search_path = ''
as $$
  select string_agg(case k
           when 'published'   then 'on the shop'
           when 'publish_at'  then 'launch time'
           when 'is_new'      then 'New label'
           when 'colours'     then 'colours or photos'
           when 'measurements' then 'size chart'
           when 'whatsapp'    then 'WhatsApp number'
           when 'whatsapp_templates' then 'WhatsApp messages'
           when 'customer_accounts'  then 'customer accounts'
           else replace(k, '_', ' ') end, ', ' order by k)
    from unnest(keys) k;
$$;

-- the keys whose values differ between two rows (leaving some out)
create or replace function public.activity_changed(a jsonb, b jsonb, skip text[])
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(k order by k), '{}')
    from (select jsonb_object_keys(a) k union select jsonb_object_keys(b)) keys
   where not (k = any (skip)) and (a -> k) is distinct from (b -> k);
$$;

revoke all on function public.activity_lkr(integer) from public, anon, authenticated;
revoke all on function public.activity_words(text[]) from public, anon, authenticated;
revoke all on function public.activity_changed(jsonb, jsonb, text[]) from public, anon, authenticated;

-- one size's state, for "Black XL: 2 left → sold out"
create or replace function public.activity_size_state(on_ boolean, cnt text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when not on_ then 'sold out' when cnt is not null then cnt || ' left' else 'in stock' end;
$$;
revoke all on function public.activity_size_state(boolean, text) from public, anon, authenticated;

-- products: added, deleted, edited, price, stock, shop order
create or replace function public.products_log_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  label    text;
  changed  text[];
  bits     text[] := '{}';
  stock    text[];
  auto     boolean := pg_trigger_depth() > 1;      -- made by another change (an order's progress)
begin
  if tg_op = 'INSERT' then
    perform public.activity_add('product', 'created', new.id::text, new.name,
      'Added product “' || new.name || '”' || case when new.published then '' else ' (hidden)' end);
    return null;
  end if;
  if tg_op = 'DELETE' then
    perform public.activity_add('product', 'deleted', old.id::text, old.name, 'Deleted product “' || old.name || '”');
    return null;
  end if;

  label := new.name;

  -- price and sale
  if new.price is distinct from old.price then
    bits := bits || (public.activity_lkr(old.price) || ' → ' || public.activity_lkr(new.price));
  end if;
  if new.sale_price is distinct from old.sale_price then
    bits := bits || (case when new.sale_price is null then 'sale price removed (was ' || public.activity_lkr(old.sale_price) || ')'
                          when old.sale_price is null then 'sale price ' || public.activity_lkr(new.sale_price)
                          else 'sale price ' || public.activity_lkr(old.sale_price) || ' → ' || public.activity_lkr(new.sale_price) end);
  end if;
  if new.sale_starts is distinct from old.sale_starts or new.sale_ends is distinct from old.sale_ends then
    bits := bits || ('sale dates ' || coalesce(to_char(new.sale_starts, 'DD Mon YYYY'), 'now') || ' – ' || coalesce(to_char(new.sale_ends, 'DD Mon YYYY'), 'no end'));
  end if;
  if array_length(bits, 1) > 0 then
    perform public.activity_add('price', 'price', new.id::text, label, 'Price of “' || label || '”: ' || array_to_string(bits, '; '),
      jsonb_build_object('price', jsonb_build_array(old.price, new.price), 'sale_price', jsonb_build_array(old.sale_price, new.sale_price)));
  end if;

  -- stock: each size whose state changed, in colours on both sides
  select coalesce(array_agg(
           case when jsonb_array_length(new.colours) > 1 then (n.c ->> 'name') || ' ' else '' end
           || s || ': ' || public.activity_size_state((o.c -> 'sizes') ? s, o.c -> 'stock' ->> s)
           || ' → ' || public.activity_size_state((n.c -> 'sizes') ? s, n.c -> 'stock' ->> s)
           order by n.ord, array_position(array['L', 'XL', '2XL', '3XL', '4XL'], s)), '{}')
    into stock
    from jsonb_array_elements(new.colours) with ordinality n(c, ord)
    join jsonb_array_elements(old.colours) o(c) on (o.c ->> 'id') = (n.c ->> 'id')
    cross join unnest(array['L', 'XL', '2XL', '3XL', '4XL']) s
   where public.activity_size_state((o.c -> 'sizes') ? s, o.c -> 'stock' ->> s)
         is distinct from public.activity_size_state((n.c -> 'sizes') ? s, n.c -> 'stock' ->> s);
  if array_length(stock, 1) > 0 then
    perform public.activity_add('stock', 'stock', new.id::text, label,
      'Stock of “' || label || '”: ' || array_to_string(stock, '; ') || case when auto then ' (automatic, from an order)' else '' end,
      jsonb_build_object('changes', to_jsonb(stock), 'automatic', auto));
  end if;

  -- everything else (the colours' names and photos, but not their sizes and stock)
  changed := public.activity_changed(
    to_jsonb(old) || jsonb_build_object('colours', (select jsonb_agg(x - 'sizes' - 'stock') from jsonb_array_elements(old.colours) x)),
    to_jsonb(new) || jsonb_build_object('colours', (select jsonb_agg(x - 'sizes' - 'stock') from jsonb_array_elements(new.colours) x)),
    array['updated_at', 'colour', 'photos', 'sizes', 'stock', 'price', 'sale_price', 'sale_starts', 'sale_ends', 'position', 'published']);
  if new.published is distinct from old.published then
    perform public.activity_add('product', 'edited', new.id::text, label,
      case when new.published then 'Put “' || label || '” on the shop' else 'Took “' || label || '” off the shop' end);
  end if;
  if array_length(changed, 1) > 0 then
    perform public.activity_add('product', 'edited', new.id::text, label,
      'Edited “' || label || '”: ' || public.activity_words(changed) ||
      case when 'name' = any (changed) then ' (was “' || old.name || '”)' else '' end,
      jsonb_build_object('fields', to_jsonb(changed)));
  end if;
  if new.position is distinct from old.position then
    perform public.activity_add('product', 'reordered', new.id::text, label,
      'Moved “' || label || '” in the shop order (' || coalesce(old.position::text, 'none') || ' → ' || coalesce(new.position::text, 'none') || ')');
  end if;
  return null;
end;
$$;
revoke all on function public.products_log_activity() from public, anon, authenticated;
drop trigger if exists products_log_activity on public.products;
create trigger products_log_activity
  after insert or update or delete on public.products
  for each row execute function public.products_log_activity();

-- cost prices (16)
create or replace function public.product_costs_log_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  pid   uuid := coalesce(new.product_id, old.product_id);
  label text := coalesce((select name from public.products where id = pid), '(deleted product)');
begin
  if tg_op = 'UPDATE' and new.cost is not distinct from old.cost then return null; end if;
  perform public.activity_add('cost', 'cost', pid::text, label,
    'Cost price of “' || label || '”: ' ||
    case tg_op when 'INSERT' then public.activity_lkr(new.cost)
               when 'DELETE' then 'removed (was ' || public.activity_lkr(old.cost) || ')'
               else public.activity_lkr(old.cost) || ' → ' || public.activity_lkr(new.cost) end);
  return null;
end;
$$;
revoke all on function public.product_costs_log_activity() from public, anon, authenticated;
drop trigger if exists product_costs_log_activity on public.product_costs;
create trigger product_costs_log_activity
  after insert or update or delete on public.product_costs
  for each row execute function public.product_costs_log_activity();

-- orders: added by hand, progress, payment, details (not orders customers place)
create or replace function public.orders_log_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  bits    text[] := '{}';
  changed text[];
  act     text := 'edited';
begin
  if tg_op = 'INSERT' then
    if public.is_team() then
      perform public.activity_add('order', 'created', new.id::text, new.order_number,
        'Added order ' || new.order_number || ' by hand for ' || coalesce(nullif(new.customer_name, ''), 'a customer') ||
        case when new.total is not null then ' (' || public.activity_lkr(new.total) || ')' else '' end);
    end if;
    return null;
  end if;
  if new.status is distinct from old.status then
    act := 'status';
    bits := bits || ('progress ' || initcap(old.status) || ' → ' || initcap(new.status));
  end if;
  if new.payment_status is distinct from old.payment_status then
    if act = 'edited' then act := 'payment'; end if;
    bits := bits || ('payment ' || initcap(old.payment_status) || ' → ' || initcap(new.payment_status));
  end if;
  changed := public.activity_changed(to_jsonb(old), to_jsonb(new),
    array['updated_at', 'seen_at', 'paid_at', 'stock_deducted', 'status', 'payment_status']);
  if array_length(changed, 1) > 0 then
    bits := bits || ('changed ' || public.activity_words(changed));
  end if;
  if array_length(bits, 1) > 0 then
    perform public.activity_add('order', act, new.id::text, new.order_number,
      'Order ' || new.order_number || ': ' || array_to_string(bits, '; '),
      jsonb_build_object('status', jsonb_build_array(old.status, new.status), 'payment', jsonb_build_array(old.payment_status, new.payment_status),
                         'fields', to_jsonb(changed)));
  end if;
  return null;
end;
$$;
revoke all on function public.orders_log_activity() from public, anon, authenticated;
drop trigger if exists orders_log_activity on public.orders;
create trigger orders_log_activity
  after insert or update on public.orders
  for each row execute function public.orders_log_activity();

-- site settings
create or replace function public.site_settings_log_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed text[] := public.activity_changed(to_jsonb(old), to_jsonb(new), array['updated_at']);
begin
  if array_length(changed, 1) > 0 then
    perform public.activity_add('settings', 'edited', null, 'Site settings',
      'Changed settings: ' || public.activity_words(changed), jsonb_build_object('fields', to_jsonb(changed)));
  end if;
  return null;
end;
$$;
revoke all on function public.site_settings_log_activity() from public, anon, authenticated;
drop trigger if exists site_settings_log_activity on public.site_settings;
create trigger site_settings_log_activity
  after update on public.site_settings
  for each row execute function public.site_settings_log_activity();

-- promo codes (07)
create or replace function public.promo_codes_log_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r       public.promo_codes%rowtype;
  what    text;
  changed text[];
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  what := case r.kind when 'percent' then r.value || '% off' when 'amount' then public.activity_lkr(r.value) || ' off' else 'free delivery' end;
  if tg_op = 'INSERT' then
    perform public.activity_add('discount', 'created', r.id::text, r.code, 'Added promo code ' || r.code || ' (' || what || ')' || case when r.active then '' else ', switched off' end);
  elsif tg_op = 'DELETE' then
    perform public.activity_add('discount', 'deleted', r.id::text, r.code, 'Deleted promo code ' || r.code);
  else
    changed := public.activity_changed(to_jsonb(old), to_jsonb(new), array['updated_at', 'created_at']);
    if array_length(changed, 1) > 0 then
      perform public.activity_add('discount', 'edited', r.id::text, r.code,
        case when changed = array['active'] then (case when new.active then 'Switched on promo code ' else 'Switched off promo code ' end) || r.code
             else 'Edited promo code ' || r.code || ' (' || what || '): ' || public.activity_words(changed) end,
        jsonb_build_object('fields', to_jsonb(changed)));
    end if;
  end if;
  return null;
end;
$$;
revoke all on function public.promo_codes_log_activity() from public, anon, authenticated;
drop trigger if exists promo_codes_log_activity on public.promo_codes;
create trigger promo_codes_log_activity
  after insert or update or delete on public.promo_codes
  for each row execute function public.promo_codes_log_activity();

-- categories (06)
create or replace function public.categories_log_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed text[];
begin
  if tg_op = 'INSERT' then
    perform public.activity_add('category', 'created', new.id::text, new.name, 'Added category “' || new.name || '”');
  elsif tg_op = 'DELETE' then
    perform public.activity_add('category', 'deleted', old.id::text, old.name, 'Deleted category “' || old.name || '”');
  else
    changed := public.activity_changed(to_jsonb(old), to_jsonb(new), array['updated_at']);
    if array_length(changed, 1) > 0 then
      perform public.activity_add('category', case when changed = array['position'] then 'reordered' else 'edited' end, new.id::text, new.name,
        case when changed = array['position'] then 'Moved category “' || new.name || '” (' || old.position || ' → ' || new.position || ')'
             else 'Edited category “' || new.name || '”: ' || public.activity_words(changed) ||
                  case when 'name' = any (changed) then ' (was “' || old.name || '”)' else '' end end);
    end if;
  end if;
  return null;
end;
$$;
revoke all on function public.categories_log_activity() from public, anon, authenticated;
drop trigger if exists categories_log_activity on public.categories;
create trigger categories_log_activity
  after insert or update or delete on public.categories
  for each row execute function public.categories_log_activity();

-- the team: staff, invites, owners
create or replace function public.team_log_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  em text;
begin
  if tg_table_name = 'staff_invites' then
    if tg_op = 'INSERT' then
      perform public.activity_add('team', 'invited', null, new.email, 'Invited ' || new.email || ' to join as staff');
    elsif auth.uid() is not null then        -- (an invite that turns into staff isn't "cancelled")
      perform public.activity_add('team', 'uninvited', null, old.email, 'Cancelled the invite for ' || old.email);
    end if;
    return null;
  end if;
  em := coalesce((select email from auth.users where id = coalesce(new.user_id, old.user_id)), '');
  if tg_table_name = 'staff' then
    if tg_op = 'INSERT' then
      perform public.activity_add('team', 'added', new.user_id::text, em,
        case when auth.uid() is null then em || ' joined as staff (accepted the invite)' else 'Added ' || em || ' as staff' end);
    else
      perform public.activity_add('team', 'removed', old.user_id::text, coalesce(nullif(em, ''), old.email), 'Removed ' || coalesce(nullif(em, ''), old.email) || ' from the staff');
    end if;
  else
    perform public.activity_add('team', case when tg_op = 'INSERT' then 'owner-added' else 'owner-removed' end, coalesce(new.user_id, old.user_id)::text, em,
      case when tg_op = 'INSERT' then 'Made ' || em || ' an owner' else 'Removed ' || em || ' as an owner' end);
  end if;
  return null;
end;
$$;
revoke all on function public.team_log_activity() from public, anon, authenticated;
drop trigger if exists staff_log_activity on public.staff;
create trigger staff_log_activity
  after insert or delete on public.staff
  for each row execute function public.team_log_activity();
drop trigger if exists staff_invites_log_activity on public.staff_invites;
create trigger staff_invites_log_activity
  after insert or delete on public.staff_invites
  for each row execute function public.team_log_activity();
drop trigger if exists admins_log_activity on public.admins;
create trigger admins_log_activity
  after insert or delete on public.admins
  for each row execute function public.team_log_activity();


-- ---------------------------------------------------------------------
-- 6. Managing the team (owners only)
-- ---------------------------------------------------------------------
-- 'added', 'already', 'invited', 'already_invited', 'owner', 'invalid' or 'full'
create or replace function public.add_staff(p_email text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  e   text := lower(btrim(coalesce(p_email, '')));
  uid uuid;
  ok  boolean;
begin
  if not public.is_admin() then
    raise exception 'Only an owner can change the team.' using errcode = '42501';
  end if;
  if char_length(e) > 320 or e !~ '^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$' then
    return 'invalid';
  end if;
  select u.id, u.email_confirmed_at is not null into uid, ok
    from auth.users u where lower(u.email) = e order by u.created_at limit 1;
  if uid is not null and exists (select 1 from public.admins where user_id = uid) then
    return 'owner';
  end if;
  if uid is not null and exists (select 1 from public.staff where user_id = uid) then
    return 'already';
  end if;
  if (select count(*) from public.staff) + (select count(*) from public.staff_invites) >= 30 then
    return 'full';
  end if;
  if uid is not null and ok then
    insert into public.staff (user_id, email, added_by) values (uid, e, auth.uid()) on conflict do nothing;
    delete from public.staff_invites where email = e;
    return 'added';
  end if;
  -- no account yet (or its email isn't confirmed yet): an invite
  if exists (select 1 from public.staff_invites where email = e) then
    return 'already_invited';
  end if;
  insert into public.staff_invites (email, invited_by) values (e, auth.uid());
  return 'invited';
end;
$$;

-- 'removed', 'not_found' or 'owner'
create or replace function public.remove_staff(p_email text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  e  text := lower(btrim(coalesce(p_email, '')));
  n  integer := 0;
  m  integer;
begin
  if not public.is_admin() then
    raise exception 'Only an owner can change the team.' using errcode = '42501';
  end if;
  if exists (select 1 from public.admins a join auth.users u on u.id = a.user_id where lower(u.email) = e) then
    return 'owner';
  end if;
  delete from public.staff s
   where lower(s.email) = e
      or s.user_id in (select u.id from auth.users u where lower(u.email) = e);
  get diagnostics m = row_count; n := n + m;
  delete from public.staff_invites where email = e;
  get diagnostics m = row_count; n := n + m;
  return case when n > 0 then 'removed' else 'not_found' end;
end;
$$;

-- owners, staff and invites, for Settings → Team
create or replace function public.team_list()
returns table (email text, role text, status text, since timestamptz, last_sign_in timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only an owner can see the team.' using errcode = '42501';
  end if;
  return query
    select u.email::text, 'owner'::text, 'active'::text, a.created_at, u.last_sign_in_at
      from public.admins a join auth.users u on u.id = a.user_id
    union all
    select coalesce(u.email, s.email)::text, 'staff', 'active', s.added_at, u.last_sign_in_at
      from public.staff s left join auth.users u on u.id = s.user_id
    union all
    select i.email, 'staff', 'invited', i.invited_at, null::timestamptz
      from public.staff_invites i
    order by 2, 3, 1;
end;
$$;

revoke all on function public.add_staff(text) from public, anon;
revoke all on function public.remove_staff(text) from public, anon;
revoke all on function public.team_list() from public, anon;
grant execute on function public.add_staff(text) to authenticated;       -- each checks for an owner itself
grant execute on function public.remove_staff(text) to authenticated;
grant execute on function public.team_list() to authenticated;

-- an invite becomes staff once an account with that email exists and the
-- email is confirmed (so nobody can claim an invite with an email they
-- don't own)
create or replace function public.staff_invite_accept()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  inv public.staff_invites%rowtype;
begin
  if new.email is null or new.email_confirmed_at is null then return new; end if;
  select * into inv from public.staff_invites where email = lower(new.email);
  if not found then return new; end if;
  if not exists (select 1 from public.admins where user_id = new.id) then
    insert into public.staff (user_id, email, added_by) values (new.id, inv.email, inv.invited_by) on conflict do nothing;
  end if;
  delete from public.staff_invites where email = inv.email;
  return new;
end;
$$;
revoke all on function public.staff_invite_accept() from public, anon, authenticated;
drop trigger if exists on_auth_user_staff_invite on auth.users;
create trigger on_auth_user_staff_invite
  after insert or update of email, email_confirmed_at on auth.users
  for each row execute function public.staff_invite_accept();

-- tell the website's API about the new tables and functions straight away
notify pgrst, 'reload schema';


-- =====================================================================
-- CHECK: one row, every column true.
-- =====================================================================
select
  (to_regclass('public.staff') is not null and to_regclass('public.staff_invites') is not null
    and to_regclass('public.activity_log') is not null)                                       as team_tables_ready,
  (select bool_and(relrowsecurity) from pg_class
    where oid in ('public.staff'::regclass, 'public.staff_invites'::regclass, 'public.activity_log'::regclass)) as row_security_on,
  (select count(*) = 7 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('is_staff', 'is_team', 'my_role', 'add_staff', 'remove_staff', 'team_list', 'set_product_stock')) as team_functions_ready,
  not (has_table_privilege('authenticated', 'public.staff', 'INSERT') or has_table_privilege('authenticated', 'public.staff', 'UPDATE')
    or has_table_privilege('authenticated', 'public.staff', 'DELETE') or has_table_privilege('authenticated', 'public.staff_invites', 'INSERT')
    or has_table_privilege('authenticated', 'public.staff_invites', 'DELETE') or has_table_privilege('anon', 'public.staff', 'SELECT')) as only_functions_change_team,
  not has_function_privilege('anon', 'public.add_staff(text)', 'EXECUTE')                     as visitors_cant_change_team,
  (select count(*) = 3 from pg_policies where schemaname = 'public' and tablename = 'orders'
    and coalesce(qual, '') || coalesce(with_check, '') like '%is_team(%')                     as staff_reach_orders,
  exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'profiles' and qual like '%is_team(%') as staff_reach_customers,
  not exists (select 1 from pg_policies where schemaname = 'public'
    and tablename in ('product_costs', 'order_costs', 'promo_codes', 'newsletter_subscribers', 'stock_alerts', 'site_settings',
                      'categories', 'admins', 'staff', 'staff_invites', 'activity_log')
    and coalesce(qual, '') || coalesce(with_check, '') like '%is_team(%'
  ) and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'products' and cmd <> 'SELECT'
    and coalesce(qual, '') || coalesce(with_check, '') like '%is_team(%'
  ) and not exists (select 1 from pg_policies where schemaname = 'storage'
    and (policyname like 'product-photos%' or (policyname like 'payment-slips%' and cmd = 'DELETE'))
    and coalesce(qual, '') || coalesce(with_check, '') like '%is_team(%'
  )                                                                                           as owner_only_data_stays_owner_only,
  (select bool_and(position('is_team()' in pg_get_functiondef(f)) > 0 and position('is_admin()' in pg_get_functiondef(f)) = 0)
     from unnest(array['public.orders_before_insert()'::regprocedure, 'public.orders_refuse_scheduled()'::regprocedure,
                       'public.admin_payment_slips(uuid)'::regprocedure]) f)                  as order_functions_allow_staff,
  not (has_table_privilege('authenticated', 'public.activity_log', 'INSERT') or has_table_privilege('authenticated', 'public.activity_log', 'UPDATE')
    or has_table_privilege('authenticated', 'public.activity_log', 'DELETE') or has_table_privilege('anon', 'public.activity_log', 'SELECT')) as nobody_writes_activity_log,
  exists (select 1 from pg_trigger where tgname = 'activity_log_guard' and tgrelid = 'public.activity_log'::regclass) as activity_lines_cant_change,
  (select count(*) = 9 from pg_trigger
    where not tgisinternal and tgname in ('products_log_activity', 'product_costs_log_activity', 'orders_log_activity', 'site_settings_log_activity',
      'promo_codes_log_activity', 'categories_log_activity', 'staff_log_activity', 'staff_invites_log_activity', 'admins_log_activity')) as activity_recorded,
  exists (select 1 from pg_trigger where tgname = 'on_auth_user_staff_invite')                as invites_join_when_confirmed;
