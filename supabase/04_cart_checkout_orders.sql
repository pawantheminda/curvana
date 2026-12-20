-- =====================================================================
-- Curvana & Co — bag, checkout and orders (STEP 6 of 7)
--
-- Run AFTER 01_schema.sql, 02_seed.sql and 03_customer_accounts.sql:
-- Supabase → SQL Editor → New query → paste this whole file → Run.
-- Safe to run again: it only adds what's missing and replaces functions
-- and policies with the same names. It never deletes your data.
--
-- What it adds:
--   1. Checkout settings (Admin → Site settings → Checkout):
--        site_settings.delivery_options  the delivery choices and their fees
--        site_settings.payment_methods   which ways to pay are offered
--        site_settings.bank_details      shown to customers who pay by bank transfer
--   2. Stock counts per size (optional): products.stock, e.g. {"L": 3, "XL": 1}.
--      A size without a number isn't counted (it works like before: the
--      size switch alone says whether it's in stock). Counts go DOWN when
--      an admin CONFIRMS an order, and back UP if it's cancelled. When a
--      count reaches 0, that size switches to sold out by itself.
--   3. More order details: email, city, district, postal code, notes,
--      delivery method and fee, subtotal, payment method and payment
--      status, a private link for the customer's confirmation page, and
--      "seen" (so new orders stand out in the dashboard).
--   4. place_order(): the ONLY way the website creates an order. It runs on
--      the database (security definer), re-checks every product, size,
--      price, stock count, delivery option and payment method itself, works
--      out the delivery fee and total, and never trusts a price sent by a
--      browser. Guests can order through it; nobody can insert into the
--      orders table directly any more (except admins).
--      Spam protection: a hidden "trap" field, limits per phone number and
--      per internet address, and a limit for the whole shop.
--   5. get_order_receipt(): the confirmation page. Only someone with the
--      order's private link (a long random code) can see it, for 90 days,
--      and it shows no phone number or address.
--   6. cart_items: the bag of signed-in customers, so it follows them to
--      every device (customer accounts only). Each customer sees only their own.
--   7. order_payments: empty for now. Ready for a card payment gateway
--      (e.g. PayHere) later, without changing the orders table.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 0. Helpers
-- ---------------------------------------------------------------------

-- The 25 districts of Sri Lanka (the checkout's District list)
create or replace function public.lk_districts()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'Ampara', 'Anuradhapura', 'Badulla', 'Batticaloa', 'Colombo',
    'Galle', 'Gampaha', 'Hambantota', 'Jaffna', 'Kalutara',
    'Kandy', 'Kegalle', 'Kilinochchi', 'Kurunegala', 'Mannar',
    'Matale', 'Matara', 'Monaragala', 'Mullaitivu', 'Nuwara Eliya',
    'Polonnaruwa', 'Puttalam', 'Ratnapura', 'Trincomalee', 'Vavuniya'
  ]::text[];
$$;

-- A Sri Lankan mobile number as typed ("077 123 4567", "+94 77 123 4567",
-- "0771234567", "771234567") → "077 123 4567". NULL if it isn't one.
create or replace function public.lk_mobile(phone text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  d text := regexp_replace(coalesce(phone, ''), '\D', '', 'g');
begin
  if d ~ '^0094' then d := substr(d, 5); end if;
  if d ~ '^94' and char_length(d) = 11 then d := substr(d, 3); end if;
  if d ~ '^7[0-9]{8}$' then d := '0' || d; end if;
  if d !~ '^07[0-9]{8}$' then return null; end if;
  return substr(d, 1, 3) || ' ' || substr(d, 4, 3) || ' ' || substr(d, 7, 4);
end;
$$;

-- Checks the shape of site_settings.delivery_options:
--   [{"id": "colombo", "label": "Colombo & suburbs", "fee": 350,
--     "free_over": 15000, "note": "1–2 working days", "districts": ["Colombo"]}, …]
--   fee:       whole rupees, or null = "we'll confirm the delivery charge"
--   free_over: optional; orders of at least this much get free delivery
--   districts: optional; empty = every district
create or replace function public.valid_delivery_options(o jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  e   jsonb;
  ids text[] := '{}';
begin
  if jsonb_typeof(o) is distinct from 'array' or jsonb_array_length(o) > 10 then return false; end if;
  for e in select value from jsonb_array_elements(o) loop
    if jsonb_typeof(e) <> 'object' then return false; end if;
    if coalesce(e ->> 'id', '') !~ '^[a-z0-9-]{1,40}$' or (e ->> 'id') = any (ids) then return false; end if;
    ids := ids || (e ->> 'id');
    if char_length(trim(coalesce(e ->> 'label', ''))) not between 1 and 80 then return false; end if;
    if jsonb_typeof(e -> 'fee') is not null and jsonb_typeof(e -> 'fee') <> 'null'
       and coalesce(e ->> 'fee', '') !~ '^[0-9]{1,6}$' then return false; end if;
    if jsonb_typeof(e -> 'free_over') is not null and jsonb_typeof(e -> 'free_over') <> 'null'
       and coalesce(e ->> 'free_over', '') !~ '^[0-9]{1,7}$' then return false; end if;
    if char_length(coalesce(e ->> 'note', '')) > 200 then return false; end if;
    if e ? 'districts' then
      if jsonb_typeof(e -> 'districts') <> 'array' then return false; end if;
      if exists (
        select 1 from jsonb_array_elements(e -> 'districts') d
         where jsonb_typeof(d) <> 'string' or not ((d #>> '{}') = any (public.lk_districts()))
      ) then return false; end if;
    end if;
  end loop;
  return true;
end;
$$;

-- Checks the shape of products.stock: {"L": 3, "XL": 0} — sizes we sell, whole numbers 0–9999
create or replace function public.valid_stock(s jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(s) = 'object'
     and not exists (
       select 1 from jsonb_each(s) kv
        where not (kv.key = any (array['L', 'XL', '2XL', '3XL', '4XL']))
           or jsonb_typeof(kv.value) <> 'number'
           or (kv.value #>> '{}') !~ '^[0-9]{1,4}$'
     );
$$;


-- ---------------------------------------------------------------------
-- 1. Checkout settings (Admin → Site settings → Checkout)
--    Everyone can read them, like the other settings; only admins can
--    change them (the site_settings rules in 01_schema.sql, 3b).
-- ---------------------------------------------------------------------
alter table public.site_settings
  add column if not exists delivery_options jsonb not null
    default '[{"id": "islandwide", "label": "Islandwide delivery", "fee": null, "free_over": null, "note": "", "districts": []}]'::jsonb
    check (public.valid_delivery_options(delivery_options));

alter table public.site_settings
  add column if not exists payment_methods text[] not null
    default array['whatsapp', 'cod', 'bank']
    check (payment_methods <@ array['whatsapp', 'cod', 'bank'] and cardinality(payment_methods) between 1 and 3);

alter table public.site_settings
  add column if not exists bank_details text not null default ''
    check (char_length(bank_details) <= 1000);


-- ---------------------------------------------------------------------
-- 2. Stock counts per size (optional)
-- ---------------------------------------------------------------------
alter table public.products
  add column if not exists stock jsonb not null default '{}'::jsonb
    check (public.valid_stock(stock));


-- ---------------------------------------------------------------------
-- 3. More order details
--    customer_address (from 01_schema.sql) is the street address; city,
--    district and postal code are separate so they can be searched.
--    items:   [{"product_id","slug","name","colour","size","price","qty","photo"}]
--             copied from the products table when the order is placed,
--             so later price changes don't change old orders.
--    subtotal: the pieces; NULL if any piece is "price on request".
--    delivery_fee: NULL = "to be confirmed".
--    total:   subtotal + delivery_fee; NULL if either is unknown.
--    public_token: the private code in the customer's confirmation link.
--    stock_deducted: true while this order's pieces are taken off the
--             stock counts (set by the database, never by hand).
-- ---------------------------------------------------------------------
alter table public.orders add column if not exists customer_email text
  check (customer_email is null or char_length(customer_email) <= 254);
alter table public.orders add column if not exists city text not null default ''
  check (char_length(city) <= 80);
alter table public.orders add column if not exists district text not null default ''
  check (district = '' or district = any (public.lk_districts()));
alter table public.orders add column if not exists postal_code text not null default ''
  check (postal_code ~ '^([0-9]{5})?$');
alter table public.orders add column if not exists customer_note text not null default ''
  check (char_length(customer_note) <= 500);
alter table public.orders add column if not exists delivery_method text not null default ''
  check (char_length(delivery_method) <= 40);
alter table public.orders add column if not exists delivery_label text not null default ''
  check (char_length(delivery_label) <= 80);
alter table public.orders add column if not exists delivery_fee integer
  check (delivery_fee >= 0);
alter table public.orders add column if not exists subtotal integer
  check (subtotal >= 0);
alter table public.orders add column if not exists payment_method text not null default 'whatsapp'
  check (payment_method in ('whatsapp', 'cod', 'bank', 'card'));      -- 'card' is for a gateway later
alter table public.orders add column if not exists payment_status text not null default 'unpaid'
  check (payment_status in ('unpaid', 'paid', 'refunded'));
alter table public.orders add column if not exists paid_at timestamptz;
alter table public.orders add column if not exists currency text not null default 'LKR'
  check (currency ~ '^[A-Z]{3}$');
alter table public.orders add column if not exists public_token uuid not null default gen_random_uuid();
alter table public.orders add column if not exists seen_at timestamptz;          -- first opened by an admin
alter table public.orders add column if not exists stock_deducted boolean not null default false;
alter table public.orders add column if not exists source text not null default 'website'
  check (source in ('website', 'admin'));
-- a random code the checkout page makes for each order attempt: if the
-- connection drops after the order was saved and the customer taps the
-- button again, they get the same order back instead of a second one
alter table public.orders add column if not exists client_ref uuid;

create unique index if not exists orders_public_token_idx on public.orders (public_token);
create index if not exists orders_phone_idx on public.orders (customer_phone, created_at desc);
create index if not exists orders_created_idx on public.orders (created_at desc);
create unique index if not exists orders_client_ref_idx on public.orders (client_ref) where client_ref is not null;


-- ---------------------------------------------------------------------
-- 4. Card payments later (e.g. PayHere): one row per payment attempt.
--    Nothing uses this yet. When a gateway is added, its "payment
--    finished" message will go to a Supabase Edge Function (with the
--    secret key, on Supabase's servers, never in the website), which
--    adds a row here and sets orders.payment_status to 'paid'.
--    Card numbers are never stored: the gateway keeps them.
--    Admins can read it; nobody can write to it from the website.
-- ---------------------------------------------------------------------
create table if not exists public.order_payments (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null references public.orders (id) on delete cascade,
  provider      text not null check (provider in ('manual', 'payhere')),
  provider_ref  text check (char_length(provider_ref) <= 120),   -- the gateway's payment number
  amount        integer not null check (amount >= 0),
  currency      text not null default 'LKR' check (currency ~ '^[A-Z]{3}$'),
  status        text not null check (status in ('pending', 'paid', 'failed', 'refunded', 'cancelled')),
  raw           jsonb not null default '{}'::jsonb,                -- what the gateway sent, for checking later
  created_at    timestamptz not null default now(),
  unique (provider, provider_ref)
);
create index if not exists order_payments_order_idx on public.order_payments (order_id);

alter table public.order_payments enable row level security;
revoke all on table public.order_payments from anon, authenticated;
grant select on table public.order_payments to authenticated;

drop policy if exists "order_payments: admins read" on public.order_payments;
create policy "order_payments: admins read"
  on public.order_payments for select
  to authenticated
  using ((select public.is_admin()));


-- ---------------------------------------------------------------------
-- 5. Spam protection: how many orders came from each internet address.
--    Only a scrambled code of the address is kept (not the address
--    itself), and only for 2 days. Nobody can read this from the
--    website; place_order() uses it.
-- ---------------------------------------------------------------------
create table if not exists public.order_attempts (
  id          bigint generated always as identity primary key,
  ip_hash     text not null,
  created_at  timestamptz not null default now()
);
create index if not exists order_attempts_ip_idx on public.order_attempts (ip_hash, created_at desc);

alter table public.order_attempts enable row level security;
revoke all on table public.order_attempts from anon, authenticated;

-- The secret mixed into those codes: made at random by the database the
-- first time, kept only here, and never readable from the website. Without
-- it, nobody can work out an address from its code by trying them all.
create table if not exists public.order_attempt_secret (
  id      boolean primary key default true check (id),
  secret  text not null default (gen_random_uuid()::text || gen_random_uuid()::text)
);
insert into public.order_attempt_secret (id) values (true) on conflict (id) do nothing;
alter table public.order_attempt_secret enable row level security;
revoke all on table public.order_attempt_secret from anon, authenticated;


-- ---------------------------------------------------------------------
-- 6. cart_items — the bag of a signed-in customer (customer accounts).
--    Signed out, the bag is kept in the browser and nothing is sent here.
-- ---------------------------------------------------------------------
create table if not exists public.cart_items (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  product_id  uuid not null references public.products (id) on delete cascade,
  size        text not null check (size in ('L', 'XL', '2XL', '3XL', '4XL')),
  qty         integer not null check (qty between 1 and 10),
  added_at    timestamptz not null default now(),
  primary key (user_id, product_id, size)
);
create index if not exists cart_items_product_idx on public.cart_items (product_id);

-- at most 30 lines in a bag
create or replace function public.cart_items_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.cart_items where user_id = new.user_id) >= 30 then
    raise exception 'Your bag is full (30 pieces).' using errcode = 'CUVAL';
  end if;
  return new;
end;
$$;
revoke all on function public.cart_items_limit() from public, anon, authenticated;

drop trigger if exists cart_items_limit on public.cart_items;
create trigger cart_items_limit
  before insert on public.cart_items
  for each row execute function public.cart_items_limit();

alter table public.cart_items enable row level security;
revoke all on table public.cart_items from anon, authenticated;
grant select, insert, update, delete on table public.cart_items to authenticated;

drop policy if exists "cart_items: read own" on public.cart_items;
create policy "cart_items: read own"
  on public.cart_items for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "cart_items: add own" on public.cart_items;
create policy "cart_items: add own"
  on public.cart_items for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "cart_items: change own" on public.cart_items;
create policy "cart_items: change own"
  on public.cart_items for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "cart_items: remove own" on public.cart_items;
create policy "cart_items: remove own"
  on public.cart_items for delete to authenticated
  using (user_id = (select auth.uid()));


-- ---------------------------------------------------------------------
-- 7. New orders: only through place_order() (and admins)
--    The website's customers can no longer insert into orders directly.
--    This trigger still checks admin inserts (e.g. an order taken on the
--    phone, added with code) the same way as before.
-- ---------------------------------------------------------------------
drop policy if exists "orders: customers create own, as requested" on public.orders;

create or replace function public.orders_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  item       jsonb;
  p          public.products%rowtype;
  item_size  text;
  item_qty   integer;
  clean      jsonb := '[]'::jsonb;
  sum_total  integer := 0;
  unknown    boolean := false;
  n          bigint;
begin
  -- place_order() has already checked and priced everything
  if coalesce(current_setting('curvana.placing_order', true), '') <> 'on' then
    -- an insert through the website's API: admins only (the policies say so too)
    if session_user = 'authenticator' and not public.is_admin() then
      raise exception 'Orders are placed through the checkout.' using errcode = '42501';
    end if;

    if jsonb_typeof(new.items) is distinct from 'array' or jsonb_array_length(new.items) = 0 then
      raise exception 'An order needs at least one item.';
    end if;
    if jsonb_array_length(new.items) > 20 then
      raise exception 'An order can have at most 20 items.';
    end if;

    for item in select value from jsonb_array_elements(new.items) loop
      select * into p from public.products where id = (item ->> 'product_id')::uuid;
      if not found then
        raise exception 'Product % does not exist.', item ->> 'product_id';
      end if;
      item_size := item ->> 'size';
      if item_size is null or not (item_size = any (array['L', 'XL', '2XL', '3XL', '4XL'])) then
        raise exception 'Size % is not one of our sizes.', coalesce(item_size, '(none)');
      end if;
      item_qty := coalesce((item ->> 'qty')::integer, 1);
      if item_qty < 1 or item_qty > 10 then
        raise exception 'Quantity must be between 1 and 10.';
      end if;
      clean := clean || jsonb_build_array(jsonb_build_object(
        'product_id', p.id, 'slug', p.slug, 'name', p.name, 'colour', p.colour,
        'size', item_size, 'price', p.price, 'qty', item_qty,
        'photo', p.photos -> 0 ->> 'src'
      ));
      if p.price is null then unknown := true; else sum_total := sum_total + p.price * item_qty; end if;
    end loop;

    new.items    := clean;
    new.subtotal := case when unknown then null else sum_total end;
    new.total    := case when unknown or new.delivery_fee is null then null else sum_total + new.delivery_fee end;
    new.source   := 'admin';
  end if;

  -- every new order starts the same way; the stock counts change when it's confirmed
  new.status         := 'requested';
  new.stock_deducted := false;
  new.seen_at        := null;
  new.paid_at        := case when new.payment_status = 'paid' then now() end;
  new.public_token   := gen_random_uuid();

  -- the number is taken last, after every check, so rejected orders don't skip numbers
  n := nextval('public.order_number_seq');
  new.order_number := 'CUR-' || lpad(n::text, greatest(4, char_length(n::text)), '0');
  new.created_at := now();
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.orders_before_insert() from public, anon, authenticated;

drop trigger if exists orders_before_insert on public.orders;
create trigger orders_before_insert
  before insert on public.orders
  for each row execute function public.orders_before_insert();


-- ---------------------------------------------------------------------
-- 8. Stock counts follow the order status
--    confirmed / shipped / delivered  → the pieces come off the counts
--    requested / cancelled            → they go back
--    Only sizes with a number are counted. If a count would go below 0,
--    the change is refused with a message saying which piece and size.
-- ---------------------------------------------------------------------
create or replace function public.apply_order_stock(p_items jsonb, p_direction integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  item       jsonb;
  p          public.products%rowtype;
  sz         text;
  q          integer;
  cnt        integer;
  newcnt     integer;
  new_sizes  text[];
begin
  for item in select value from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    select * into p from public.products where id = (item ->> 'product_id')::uuid for update;
    if not found then continue; end if;                       -- product deleted since: nothing to count
    sz := item ->> 'size';
    q  := coalesce((item ->> 'qty')::integer, 1);
    if jsonb_typeof(p.stock -> sz) is distinct from 'number' then continue; end if;   -- this size isn't counted
    cnt    := (p.stock ->> sz)::integer;
    newcnt := cnt + p_direction * q;
    if newcnt < 0 then
      raise exception 'Not enough stock: % (%), size % has % left and this order needs %. Change the stock count in Products first, or clear the count to stop counting that size.',
        p.name, p.colour, sz, cnt, q
        using errcode = 'CUSTK';
    end if;
    new_sizes := p.sizes;
    if newcnt = 0 then
      new_sizes := array_remove(new_sizes, sz);                  -- sold out
    elsif cnt = 0 and not (sz = any (new_sizes)) then
      new_sizes := new_sizes || sz;                              -- back in stock
    end if;
    update public.products
       set stock = jsonb_set(stock, array[sz], to_jsonb(newcnt)),
           sizes = coalesce((
             select array_agg(x order by array_position(array['L', 'XL', '2XL', '3XL', '4XL'], x))
               from unnest(new_sizes) as x
           ), '{}')
     where id = p.id;
  end loop;
end;
$$;
revoke all on function public.apply_order_stock(jsonb, integer) from public, anon, authenticated;

create or replace function public.orders_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  hold boolean := new.status in ('confirmed', 'shipped', 'delivered');
begin
  -- set by the database only
  new.order_number   := old.order_number;
  new.public_token   := old.public_token;
  new.created_at     := old.created_at;
  new.stock_deducted := old.stock_deducted;

  if new.payment_status is distinct from old.payment_status then
    new.paid_at := case
      when new.payment_status = 'paid'     then now()
      when new.payment_status = 'refunded' then old.paid_at
      else null
    end;
  end if;

  if old.stock_deducted and (not hold or new.items is distinct from old.items) then
    perform public.apply_order_stock(old.items, 1);
    new.stock_deducted := false;
  end if;
  if hold and not new.stock_deducted then
    perform public.apply_order_stock(new.items, -1);
    new.stock_deducted := true;
  end if;
  return new;
end;
$$;
revoke all on function public.orders_before_update() from public, anon, authenticated;

drop trigger if exists orders_before_update on public.orders;
create trigger orders_before_update
  before update on public.orders
  for each row execute function public.orders_before_update();


-- ---------------------------------------------------------------------
-- 9. place_order() — the checkout's "Place order" button
--
--    p_items:    [{"product_id": "<uuid>", "size": "XL", "qty": 1}, …]
--                (anything else the browser sends, like a price, is ignored)
--    p_customer: {"name", "phone", "email", "address", "city", "district",
--                 "postal_code", "note"}
--    p_delivery_method: an id from site_settings.delivery_options
--    p_payment_method:  'whatsapp', 'cod' or 'bank' (if switched on)
--    p_trap:     the hidden form field. People never fill it in; bots do.
--    p_ref:      a random code from the checkout page (see orders.client_ref)
--
--    Returns the saved order (number, private link code, items, totals).
--    Problems come back as an error with a code the website understands:
--      CUVAL  a box is missing or wrong (hint = which box)
--      CUITM  a piece is no longer available (details = which ones)
--      CUSET  that delivery option or way of paying isn't offered
--      CURAT  too many orders in a short time
--      CUSPM  looks like a bot
-- ---------------------------------------------------------------------
drop function if exists public.place_order(jsonb, jsonb, text, text, text);
create or replace function public.place_order(
  p_items           jsonb,
  p_customer        jsonb,
  p_delivery_method text,
  p_payment_method  text,
  p_trap            text default '',
  p_ref             uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- spam limits (change them here if they get in the way)
  max_per_phone_hour  constant integer := 3;
  max_per_phone_day   constant integer := 8;
  max_per_ip_hour     constant integer := 15;   -- generous: many phones in Sri Lanka share one address
  max_shop_10_minutes constant integer := 40;   -- the whole shop

  s           public.site_settings%rowtype;
  me          uuid := auth.uid();
  c           jsonb := coalesce(p_customer, '{}'::jsonb);
  v_name      text;
  v_phone     text;
  v_email     text;
  v_address   text;
  v_city      text;
  v_district  text;
  v_postal    text;
  v_note      text;
  headers     json;
  v_ip        text;
  v_ip_hash   text;
  e           jsonb;
  line        record;
  p           public.products%rowtype;
  clean       jsonb := '[]'::jsonb;
  problems    jsonb := '[]'::jsonb;
  subtotal    integer := 0;
  unknown     boolean := false;
  opt         jsonb;
  fee         integer;
  o           public.orders%rowtype;
begin
  -- 1. the hidden trap field
  if coalesce(p_trap, '') <> '' then
    raise exception 'Your order couldn''t be sent. Please message us on WhatsApp instead.' using errcode = 'CUSPM';
  end if;

  -- 2. the customer's details
  v_name     := regexp_replace(trim(coalesce(c ->> 'name', '')), '\s+', ' ', 'g');
  v_phone    := public.lk_mobile(c ->> 'phone');
  v_email    := nullif(lower(trim(coalesce(c ->> 'email', ''))), '');
  v_address  := trim(coalesce(c ->> 'address', ''));
  v_city     := regexp_replace(trim(coalesce(c ->> 'city', '')), '\s+', ' ', 'g');
  v_district := trim(coalesce(c ->> 'district', ''));
  v_postal   := regexp_replace(coalesce(c ->> 'postal_code', ''), '\s', '', 'g');
  v_note     := trim(coalesce(c ->> 'note', ''));

  if char_length(v_name) not between 2 and 120 then
    raise exception 'Please type your full name.' using errcode = 'CUVAL', hint = 'name';
  end if;
  if v_phone is null then
    raise exception 'Please type a Sri Lankan mobile number, e.g. 077 123 4567.' using errcode = 'CUVAL', hint = 'phone';
  end if;
  if v_email is not null and (char_length(v_email) > 254 or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$') then
    raise exception 'That email address doesn''t look right.' using errcode = 'CUVAL', hint = 'email';
  end if;
  if char_length(v_address) not between 5 and 500 then
    raise exception 'Please type your delivery address (house number and street).' using errcode = 'CUVAL', hint = 'address';
  end if;
  if char_length(v_city) not between 2 and 80 then
    raise exception 'Please type your city or town.' using errcode = 'CUVAL', hint = 'city';
  end if;
  if not (v_district = any (public.lk_districts())) then
    raise exception 'Please choose your district.' using errcode = 'CUVAL', hint = 'district';
  end if;
  if v_postal !~ '^([0-9]{5})?$' then
    raise exception 'A postal code has 5 numbers, e.g. 10350. You can leave it empty.' using errcode = 'CUVAL', hint = 'postal_code';
  end if;
  if char_length(v_note) > 500 then
    raise exception 'Please keep the order notes under 500 characters.' using errcode = 'CUVAL', hint = 'note';
  end if;

  -- the same checkout attempt again (e.g. the connection dropped): the same order
  if p_ref is not null then
    select * into o from public.orders where client_ref = p_ref and customer_phone = v_phone;
    if found then
      return jsonb_build_object(
        'order_number', o.order_number, 'token', o.public_token, 'created_at', o.created_at,
        'items', o.items, 'subtotal', o.subtotal, 'delivery_label', o.delivery_label,
        'delivery_fee', o.delivery_fee, 'total', o.total, 'payment_method', o.payment_method,
        'customer_name', o.customer_name, 'city', o.city, 'district', o.district, 'repeat', true);
    end if;
  end if;

  -- 3. too many orders?
  if (select count(*) from public.orders where customer_phone = v_phone and created_at > now() - interval '1 hour') >= max_per_phone_hour
     or (select count(*) from public.orders where customer_phone = v_phone and created_at > now() - interval '1 day') >= max_per_phone_day then
    raise exception 'We''ve already received several orders from this number today. Please message us on WhatsApp and we''ll help.' using errcode = 'CURAT';
  end if;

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
    v_ip_hash := md5((select secret from public.order_attempt_secret where id) || ':' || v_ip);
    if (select count(*) from public.order_attempts where ip_hash = v_ip_hash and created_at > now() - interval '1 hour') >= max_per_ip_hour then
      raise exception 'Too many orders from this internet connection. Please wait a while, or message us on WhatsApp.' using errcode = 'CURAT';
    end if;
  end if;
  if (select count(*) from public.orders where created_at > now() - interval '10 minutes') >= max_shop_10_minutes then
    raise exception 'We''re receiving a lot of orders right now. Please try again in a few minutes, or message us on WhatsApp.' using errcode = 'CURAT';
  end if;

  -- 4. the pieces: checked and priced from the products table
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Your bag is empty.' using errcode = 'CUVAL', hint = 'items';
  end if;
  if jsonb_array_length(p_items) > 20 then
    raise exception 'An order can have at most 20 pieces. Please split it into two orders.' using errcode = 'CUVAL', hint = 'items';
  end if;
  for e in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(e) <> 'object'
       or coalesce(e ->> 'product_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or not (coalesce(e ->> 'size', '') = any (array['L', 'XL', '2XL', '3XL', '4XL']))
       or coalesce(e ->> 'qty', '') !~ '^[0-9]{1,2}$'
       or (e ->> 'qty')::integer not between 1 and 10 then
      raise exception 'Something in your bag isn''t right. Please reload the page and try again.' using errcode = 'CUVAL', hint = 'items';
    end if;
  end loop;

  -- the same piece and size twice counts as one line
  for line in
    select (x.value ->> 'product_id')::uuid as product_id,
           x.value ->> 'size' as size,
           sum((x.value ->> 'qty')::integer)::integer as qty
      from jsonb_array_elements(p_items) with ordinality as x(value, n)
     group by 1, 2
     order by min(x.n)
  loop
    select * into p from public.products where id = line.product_id and published;
    if not found then
      problems := problems || jsonb_build_array(jsonb_build_object(
        'product_id', line.product_id, 'size', line.size, 'problem', 'unavailable'));
      continue;
    end if;
    if not (line.size = any (p.sizes)) then
      problems := problems || jsonb_build_array(jsonb_build_object(
        'product_id', p.id, 'size', line.size, 'name', p.name, 'problem', 'sold_out'));
      continue;
    end if;
    if line.qty > 10 then
      raise exception 'You can order at most 10 of one piece in one size.' using errcode = 'CUVAL', hint = 'items';
    end if;
    if jsonb_typeof(p.stock -> line.size) = 'number' and (p.stock ->> line.size)::integer < line.qty then
      problems := problems || jsonb_build_array(jsonb_build_object(
        'product_id', p.id, 'size', line.size, 'name', p.name, 'problem', 'low_stock',
        'available', (p.stock ->> line.size)::integer));
      continue;
    end if;

    clean := clean || jsonb_build_array(jsonb_build_object(
      'product_id', p.id,
      'slug',       p.slug,
      'name',       p.name,
      'colour',     p.colour,
      'size',       line.size,
      'price',      p.price,                 -- the price now (NULL = price on request)
      'qty',        line.qty,
      'photo',      p.photos -> 0 ->> 'src'
    ));
    if p.price is null then unknown := true; else subtotal := subtotal + p.price * line.qty; end if;
  end loop;

  if jsonb_array_length(problems) > 0 then
    raise exception 'Some pieces in your bag have just sold out or are no longer available.'
      using errcode = 'CUITM', detail = problems::text;
  end if;

  -- 5. delivery and payment, from the shop's settings
  select * into s from public.site_settings limit 1;
  if not found then
    raise exception 'Ordering on the website isn''t open yet. Please message us on WhatsApp.' using errcode = 'CUSET';
  end if;

  select x.value into opt
    from jsonb_array_elements(s.delivery_options) as x(value)
   where x.value ->> 'id' = p_delivery_method;
  if opt is null then
    raise exception 'That delivery option isn''t available any more. Please choose again.' using errcode = 'CUSET', hint = 'delivery';
  end if;
  if jsonb_array_length(coalesce(opt -> 'districts', '[]'::jsonb)) > 0 and not ((opt -> 'districts') ? v_district) then
    raise exception '"%" isn''t available in % district. Please choose another delivery option.', opt ->> 'label', v_district
      using errcode = 'CUSET', hint = 'delivery';
  end if;
  fee := case when jsonb_typeof(opt -> 'fee') = 'number' then (opt ->> 'fee')::integer end;
  if fee is not null and not unknown and jsonb_typeof(opt -> 'free_over') = 'number'
     and subtotal >= (opt ->> 'free_over')::integer then
    fee := 0;
  end if;

  if not (coalesce(p_payment_method, '') = any (s.payment_methods)) then
    raise exception 'That way of paying isn''t available. Please choose another.' using errcode = 'CUSET', hint = 'payment';
  end if;

  -- 6. save it
  perform set_config('curvana.placing_order', 'on', true);
  insert into public.orders (
    user_id, items, subtotal, delivery_fee, total,
    customer_name, customer_phone, customer_email, customer_address, city, district, postal_code, customer_note,
    delivery_method, delivery_label, payment_method, payment_status, source, client_ref
  ) values (
    me, clean, case when unknown then null else subtotal end, fee,
    case when unknown or fee is null then null else subtotal + fee end,
    v_name, v_phone, v_email, v_address, v_city, v_district, v_postal, v_note,
    opt ->> 'id', opt ->> 'label', p_payment_method, 'unpaid', 'website', p_ref
  )
  returning * into o;
  perform set_config('curvana.placing_order', 'off', true);

  if v_ip_hash is not null then
    insert into public.order_attempts (ip_hash) values (v_ip_hash);
  end if;
  delete from public.order_attempts where created_at < now() - interval '2 days';

  -- a signed-in customer's bag is now empty
  if me is not null then
    delete from public.cart_items where user_id = me;
  end if;

  return jsonb_build_object(
    'order_number',   o.order_number,
    'token',          o.public_token,
    'created_at',     o.created_at,
    'items',          o.items,
    'subtotal',       o.subtotal,
    'delivery_label', o.delivery_label,
    'delivery_fee',   o.delivery_fee,
    'total',          o.total,
    'payment_method', o.payment_method,
    'customer_name',  o.customer_name,
    'city',           o.city,
    'district',       o.district
  );
end;
$$;

revoke all on function public.place_order(jsonb, jsonb, text, text, text, uuid) from public;
grant execute on function public.place_order(jsonb, jsonb, text, text, text, uuid) to anon, authenticated;


-- ---------------------------------------------------------------------
-- 10. get_order_receipt() — the order confirmation page
--     Needs the private code from the confirmation link. Shows the order
--     number, pieces, totals and progress, the name and city; never the
--     phone number, email or street address. Works for 90 days.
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
    'customer_name',    o.customer_name,
    'city',             o.city,
    'district',         o.district
  )
  from public.orders o
  where o.public_token = p_token
    and o.created_at > now() - interval '90 days';
$$;

revoke all on function public.get_order_receipt(uuid) from public;
grant execute on function public.get_order_receipt(uuid) to anon, authenticated;


-- ---------------------------------------------------------------------
-- 11. Who may change orders
--     Admins: status, payment status, "seen", the message to the
--     customer, and the details (as before). Customers: nothing.
--     Admins may still add an order with code (policy "orders: admins
--     create" in 01_schema.sql); customers can't (the policy that let them
--     was removed in section 7). Nobody deletes orders: cancel them.
-- ---------------------------------------------------------------------
revoke insert, update on table public.orders from authenticated;
grant insert (user_id, items, customer_name, customer_phone, customer_email, customer_address, city, district,
              postal_code, customer_note, delivery_method, delivery_label, delivery_fee, payment_method,
              payment_status, customer_message)
  on table public.orders to authenticated;                                  -- policy: admins only
grant update (items, total, subtotal, delivery_fee, customer_name, customer_phone, customer_email, customer_address,
              city, district, postal_code, customer_note, status, payment_status, customer_message, seen_at)
  on table public.orders to authenticated;                                  -- policy: admins only

-- the helpers used by the checks above
grant execute on function public.lk_districts() to anon, authenticated;
grant execute on function public.lk_mobile(text) to anon, authenticated;
grant execute on function public.valid_delivery_options(jsonb) to anon, authenticated;
grant execute on function public.valid_stock(jsonb) to anon, authenticated;

-- tell the website's API about the new functions and columns straight away
notify pgrst, 'reload schema';


-- Check: every line should say true
select
  (select count(*) = 1 from pg_proc where proname = 'place_order')                                   as place_order_ready,
  has_function_privilege('anon', 'public.place_order(jsonb, jsonb, text, text, text, uuid)', 'execute')  as guests_can_order,
  not has_table_privilege('anon', 'public.orders', 'select')                                        as guests_cant_read_orders,
  (select count(*) = 0 from pg_policies where tablename = 'orders' and policyname like 'orders: customers create%') as no_direct_customer_orders,
  (select jsonb_array_length(delivery_options) >= 1 from public.site_settings)                      as delivery_options_set,
  not has_table_privilege('anon', 'public.order_attempt_secret', 'select')
    and not has_table_privilege('authenticated', 'public.order_attempt_secret', 'select')          as ip_secret_private;
