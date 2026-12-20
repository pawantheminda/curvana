-- =====================================================================
-- Curvana & Co — colours for each product, and more product details
--
-- Run AFTER 01, 02, 03 and 04:
-- Supabase → SQL Editor → New query → paste this whole file → Run.
-- Safe to run again. It never deletes products, orders or photos.
-- (If you ever run 04 again, run this file again straight after it:
--  04 would put back its older versions of the order functions.)
--
-- What it adds:
--   1. products.colours: the colours of a product, in shop order:
--        [{"id": "olive", "name": "Olive", "hex": "#6B6B3A",
--          "photos": [{"src": "...", "alt": "..."}],
--          "sizes": ["L", "XL"],              sizes in stock in this colour
--          "stock": {"L": 3}}, …]             optional counts, like before
--      "id" never changes once saved (the bag and orders use it), even if
--      the name is changed. The first colour is the main one.
--      Every existing product becomes ONE colour made from its colour
--      text, photos, sizes and stock counts, so nothing changes on the shop.
--      The old columns (colour, photos, sizes, stock) are kept, filled in
--      by the database from the colours: colour = the names ("Olive /
--      Black"), photos = the first colour's photos (shop cards), sizes =
--      sizes in stock in ANY colour, stock = the counts when there's
--      only one colour.
--   2. products.fit (e.g. "True to size") and products.product_code.
--      (Fabric, care, model height and model size were already there.)
--   3. The bag (cart_items) and wishlists remember the colour.
--   4. place_order(), the stock counts and admin-added orders check and
--      save the colour. An order line now has "colour_id" and "colour"
--      (the name), plus "code" (the product code) and the colour's photo.
--
-- Who can read and change colours: the same as the rest of the product
-- (they're a column of the products table): everyone reads published
-- products, only admins add, change or delete.
-- =====================================================================

do $$
begin
  if to_regprocedure('public.valid_stock(jsonb)') is null or to_regclass('public.cart_items') is null then
    raise exception 'Run supabase/04_cart_checkout_orders.sql first, then this file.';
  end if;
end;
$$;


-- ---------------------------------------------------------------------
-- 0. Helpers
-- ---------------------------------------------------------------------

-- "Ivory stripe" → "ivory-stripe" (a colour's id). Empty → "main".
create or replace function public.colour_slug(name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(nullif(trim(both '-' from left(trim(both '-' from
           regexp_replace(lower(coalesce(name, '')), '[^a-z0-9]+', '-', 'g')), 40)), ''), 'main');
$$;

-- A starting swatch colour for common colour names ("Dark olive" → olive).
-- Only used once, for existing products; admins can change it.
create or replace function public.guess_hex(name text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  words text[] := regexp_split_to_array(lower(trim(coalesce(name, ''))), '[^a-z]+');
  w     text;
  i     integer;
  hex   text;
begin
  -- each word from the last ("light olive" → olive), then the whole name ("off white")
  for i in reverse coalesce(array_length(words, 1), 0)..0 loop
    w := case when i = 0 then lower(trim(coalesce(name, ''))) else words[i] end;
    hex := case w
      when 'black' then '#1F1D1D'  when 'white' then '#F7F5F0'  when 'ivory' then '#F1EADB'
      when 'cream' then '#EFE6D2'  when 'offwhite' then '#F2EEE4' when 'off white' then '#F2EEE4'
      when 'beige' then '#D9C4A5'  when 'nude' then '#D8B49A'   when 'sand' then '#D6C29E'
      when 'brown' then '#6B4A32'  when 'chocolate' then '#4A2C20' when 'tan' then '#B08158'
      when 'camel' then '#C19A6B'  when 'khaki' then '#B5A77A'  when 'olive' then '#6B6B3A'
      when 'green' then '#3F6B47'  when 'emerald' then '#1F6F54' when 'sage' then '#9CAF88'
      when 'mint' then '#B6DCC4'   when 'teal' then '#2A7B7B'   when 'navy' then '#1F2A44'
      when 'blue' then '#3A5F9E'   when 'denim' then '#4F6D8F'  when 'grey' then '#8A8A8A'
      when 'gray' then '#8A8A8A'   when 'charcoal' then '#3B3B3B' when 'red' then '#B3261E'
      when 'maroon' then '#6D1A2A' when 'wine' then '#5E1A2B'   when 'burgundy' then '#6B1F2E'
      when 'pink' then '#E7A1B0'   when 'blush' then '#EAC4C0'  when 'rose' then '#C9737F'
      when 'purple' then '#6A4C93' when 'lilac' then '#C8A2C8'  when 'lavender' then '#B9A7D6'
      when 'mustard' then '#C9A227' when 'yellow' then '#E8C547' when 'orange' then '#E07B39'
      when 'rust' then '#A5482A'   when 'coral' then '#E8796B'  when 'peach' then '#F2B8A0'
      when 'gold' then '#C5A253'   when 'silver' then '#BFC1C2'
      else null
    end;
    if hex is not null then return hex; end if;
  end loop;
  return '';
end;
$$;

-- Checks the shape of products.colours (see the top of this file)
create or replace function public.valid_colours(c jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  e     jsonb;
  ids   text[] := '{}';
  names text[] := '{}';
  n     integer;
  nm    text;
begin
  if jsonb_typeof(c) is distinct from 'array' then return false; end if;
  n := jsonb_array_length(c);
  if n < 1 or n > 12 then return false; end if;
  for e in select value from jsonb_array_elements(c) loop
    if jsonb_typeof(e) <> 'object' then return false; end if;
    if coalesce(e ->> 'id', '') !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(e ->> 'id') > 40
       or (e ->> 'id') = any (ids) then return false; end if;
    ids := ids || (e ->> 'id');
    if jsonb_typeof(e -> 'name') is distinct from 'string' then return false; end if;
    nm := trim(e ->> 'name');
    if char_length(nm) > 60 then return false; end if;
    -- with two or more colours, each needs its own name
    if n > 1 and (nm = '' or lower(nm) = any (names)) then return false; end if;
    names := names || lower(nm);
    if coalesce(e ->> 'hex', '') !~ '^(#[0-9a-fA-F]{6})?$' then return false; end if;
    if jsonb_typeof(e -> 'photos') is distinct from 'array' or jsonb_array_length(e -> 'photos') > 20 then return false; end if;
    if exists (select 1 from jsonb_array_elements(e -> 'photos') ph
                where jsonb_typeof(ph) <> 'object' or jsonb_typeof(ph -> 'src') is distinct from 'string') then return false; end if;
    if jsonb_typeof(e -> 'sizes') is distinct from 'array' then return false; end if;
    if exists (select 1 from jsonb_array_elements(e -> 'sizes') s
                where jsonb_typeof(s) <> 'string' or not ((s #>> '{}') = any (array['L', 'XL', '2XL', '3XL', '4XL']))) then return false; end if;
    if e ? 'stock' and not public.valid_stock(e -> 'stock') then return false; end if;
  end loop;
  return true;
end;
$$;

-- One colour of a product, by id. '' = the first (main) colour, which is
-- what bags and orders from before this file mean. NULL if it's gone.
create or replace function public.product_colour(p_colours jsonb, p_id text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case
    when coalesce(p_id, '') = '' then p_colours -> 0
    else (select x.value from jsonb_array_elements(p_colours) x where x.value ->> 'id' = p_id limit 1)
  end;
$$;


-- ---------------------------------------------------------------------
-- 1. The new product columns
-- ---------------------------------------------------------------------
alter table public.products add column if not exists colours jsonb not null default '[]'::jsonb;
alter table public.products add column if not exists fit text not null default ''
  check (char_length(fit) <= 60);
alter table public.products add column if not exists product_code text not null default ''
  check (char_length(product_code) <= 40);


-- ---------------------------------------------------------------------
-- 2. Keep the old columns in step with the colours (every save)
--    A product saved without colours (e.g. a dashboard page opened
--    before this update) gets one colour made from the old columns.
-- ---------------------------------------------------------------------
create or replace function public.products_sync_colours()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  c          jsonb;
  all_sizes  text[] := '{}';
  names      text[] := '{}';
  missing    boolean;
begin
  missing := true;
  if jsonb_typeof(new.colours) = 'array' then
    missing := jsonb_array_length(new.colours) = 0;
  end if;
  if missing then
    new.colours := jsonb_build_array(jsonb_build_object(
      'id',     public.colour_slug(new.colour),
      'name',   coalesce(new.colour, ''),
      'hex',    public.guess_hex(new.colour),
      'photos', coalesce(new.photos, '[]'::jsonb),
      'sizes',  to_jsonb(coalesce(new.sizes, '{}'::text[])),
      'stock',  coalesce(new.stock, '{}'::jsonb)
    ));
  end if;

  for c in select value from jsonb_array_elements(new.colours) loop
    if jsonb_typeof(c -> 'sizes') = 'array' then
      all_sizes := all_sizes || array(select jsonb_array_elements_text(c -> 'sizes'));
    end if;
    if trim(coalesce(c ->> 'name', '')) <> '' then
      names := names || trim(c ->> 'name');
    end if;
  end loop;

  new.colour := left(array_to_string(names, ' / '), 60);
  new.photos := case when jsonb_typeof(new.colours -> 0 -> 'photos') = 'array'
                     then new.colours -> 0 -> 'photos' else '[]'::jsonb end;
  new.sizes  := coalesce((
    select array_agg(s order by array_position(array['L', 'XL', '2XL', '3XL', '4XL'], s))
      from (select distinct s from unnest(all_sizes) as s
             where s = any (array['L', 'XL', '2XL', '3XL', '4XL'])) x
  ), '{}');
  new.stock  := case when jsonb_array_length(new.colours) = 1 and jsonb_typeof(new.colours -> 0 -> 'stock') = 'object'
                     then new.colours -> 0 -> 'stock' else '{}'::jsonb end;
  return new;
end;
$$;
revoke all on function public.products_sync_colours() from public, anon, authenticated;

drop trigger if exists products_sync_colours on public.products;
create trigger products_sync_colours
  before insert or update on public.products
  for each row execute function public.products_sync_colours();

-- existing products: one colour each, from their colour, photos and sizes
update public.products set colours = '[]'::jsonb where jsonb_array_length(colours) = 0;

alter table public.products drop constraint if exists products_colours_valid;
alter table public.products add constraint products_colours_valid check (public.valid_colours(colours));


-- ---------------------------------------------------------------------
-- 3. The bag and the wishlist remember the colour
--    '' = the product's first colour (lines saved before this update).
-- ---------------------------------------------------------------------
alter table public.cart_items add column if not exists colour_id text not null default ''
  check (colour_id ~ '^([a-z0-9]+(-[a-z0-9]+)*)?$' and char_length(colour_id) <= 40);

-- the same piece in two colours is two lines in the bag
do $$
begin
  if not exists (
    select 1
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
     where c.conrelid = 'public.cart_items'::regclass and c.contype = 'p' and a.attname = 'colour_id'
  ) then
    alter table public.cart_items drop constraint if exists cart_items_pkey;
    alter table public.cart_items add constraint cart_items_pkey primary key (user_id, product_id, colour_id, size);
  end if;
end;
$$;

alter table public.wishlists add column if not exists colour_id text not null default ''
  check (colour_id ~ '^([a-z0-9]+(-[a-z0-9]+)*)?$' and char_length(colour_id) <= 40);


-- ---------------------------------------------------------------------
-- 4. Orders added by an admin with code: check the colour too
--    (website orders go through place_order(), section 6)
-- ---------------------------------------------------------------------
create or replace function public.orders_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  item       jsonb;
  p          public.products%rowtype;
  col        jsonb;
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
      col := public.product_colour(p.colours, item ->> 'colour_id');
      if col is null then
        raise exception 'Colour "%" of % does not exist.', item ->> 'colour_id', p.name;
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
        'product_id', p.id, 'slug', p.slug, 'name', p.name, 'code', p.product_code,
        'colour_id', col ->> 'id', 'colour', coalesce(nullif(col ->> 'name', ''), p.colour),
        'size', item_size, 'price', p.price, 'qty', item_qty,
        'photo', coalesce(col -> 'photos' -> 0 ->> 'src', p.photos -> 0 ->> 'src')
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


-- ---------------------------------------------------------------------
-- 5. Stock counts per colour and size
--    confirmed / shipped / delivered → the pieces come off that colour's
--    counts; requested / cancelled → they go back. Order lines without a
--    colour (from before this file) count against the first colour.
-- ---------------------------------------------------------------------
create or replace function public.apply_order_stock(p_items jsonb, p_direction integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  item    jsonb;
  p       public.products%rowtype;
  sz      text;
  q       integer;
  cid     text;
  idx     integer;
  col     jsonb;
  st      jsonb;
  cnt     integer;
  newcnt  integer;
  csizes  text[];
begin
  for item in select value from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    select * into p from public.products where id = (item ->> 'product_id')::uuid for update;
    if not found then continue; end if;                       -- product deleted since: nothing to count
    sz  := item ->> 'size';
    q   := coalesce((item ->> 'qty')::integer, 1);
    cid := coalesce(item ->> 'colour_id', '');
    idx := null;
    if cid = '' then
      idx := 0;
    else
      select (x.n - 1)::integer into idx
        from jsonb_array_elements(p.colours) with ordinality as x(value, n)
       where x.value ->> 'id' = cid;
    end if;
    if idx is null or idx >= jsonb_array_length(p.colours) then continue; end if;   -- colour removed since
    col := p.colours -> idx;
    st  := case when jsonb_typeof(col -> 'stock') = 'object' then col -> 'stock' else '{}'::jsonb end;
    if jsonb_typeof(st -> sz) is distinct from 'number' then continue; end if;     -- this size isn't counted
    cnt    := (st ->> sz)::integer;
    newcnt := cnt + p_direction * q;
    if newcnt < 0 then
      raise exception 'Not enough stock: % (%), size % has % left and this order needs %. Change the stock count in Products first, or clear the count to stop counting that size.',
        p.name, coalesce(nullif(col ->> 'name', ''), p.colour), sz, cnt, q
        using errcode = 'CUSTK';
    end if;
    csizes := array(select jsonb_array_elements_text(col -> 'sizes'));
    if newcnt = 0 then
      csizes := array_remove(csizes, sz);                        -- sold out in this colour
    elsif cnt = 0 and not (sz = any (csizes)) then
      csizes := csizes || sz;                                    -- back in stock
    end if;
    col := jsonb_set(col, '{stock}', jsonb_set(st, array[sz], to_jsonb(newcnt)));
    col := jsonb_set(col, '{sizes}', to_jsonb(coalesce((
      select array_agg(x order by array_position(array['L', 'XL', '2XL', '3XL', '4XL'], x))
        from (select distinct x from unnest(csizes) as x) d
    ), '{}'::text[])));
    update public.products set colours = jsonb_set(colours, array[idx::text], col) where id = p.id;
  end loop;
end;
$$;
revoke all on function public.apply_order_stock(jsonb, integer) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 6. place_order() — the checkout's "Place order" button
--
--    p_items: [{"product_id": "<uuid>", "colour_id": "olive", "size": "XL", "qty": 1}, …]
--             colour_id may be left out or "" for the first colour.
--             Anything else the browser sends, like a price, is ignored:
--             the colour, size and stock are checked here, and the price
--             comes from the products table.
--    Everything else is the same as in 04_cart_checkout_orders.sql.
--    Problems (CUITM) now say which colour: {"product_id", "colour_id",
--    "size", "problem": "unavailable" | "sold_out" | "low_stock"}.
-- ---------------------------------------------------------------------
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
  col         jsonb;
  col_sizes   text[];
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
       or coalesce(e ->> 'colour_id', '') !~ '^([a-z0-9]+(-[a-z0-9]+)*)?$'
       or char_length(coalesce(e ->> 'colour_id', '')) > 40
       or not (coalesce(e ->> 'size', '') = any (array['L', 'XL', '2XL', '3XL', '4XL']))
       or coalesce(e ->> 'qty', '') !~ '^[0-9]{1,2}$'
       or (e ->> 'qty')::integer not between 1 and 10 then
      raise exception 'Something in your bag isn''t right. Please reload the page and try again.' using errcode = 'CUVAL', hint = 'items';
    end if;
  end loop;

  -- the same piece, colour and size twice counts as one line
  for line in
    select (x.value ->> 'product_id')::uuid as product_id,
           coalesce(x.value ->> 'colour_id', '') as colour_id,
           x.value ->> 'size' as size,
           sum((x.value ->> 'qty')::integer)::integer as qty
      from jsonb_array_elements(p_items) with ordinality as x(value, n)
     group by 1, 2, 3
     order by min(x.n)
  loop
    select * into p from public.products where id = line.product_id and published;
    if not found then
      problems := problems || jsonb_build_array(jsonb_build_object(
        'product_id', line.product_id, 'colour_id', line.colour_id, 'size', line.size, 'problem', 'unavailable'));
      continue;
    end if;
    col := public.product_colour(p.colours, line.colour_id);
    if col is null then                                       -- that colour was removed
      problems := problems || jsonb_build_array(jsonb_build_object(
        'product_id', p.id, 'colour_id', line.colour_id, 'size', line.size, 'name', p.name, 'problem', 'unavailable'));
      continue;
    end if;
    col_sizes := array(select jsonb_array_elements_text(col -> 'sizes'));
    if not (line.size = any (col_sizes)) then
      problems := problems || jsonb_build_array(jsonb_build_object(
        'product_id', p.id, 'colour_id', line.colour_id, 'size', line.size, 'name', p.name, 'problem', 'sold_out'));
      continue;
    end if;
    if line.qty > 10 then
      raise exception 'You can order at most 10 of one piece in one colour and size.' using errcode = 'CUVAL', hint = 'items';
    end if;
    if jsonb_typeof(col -> 'stock' -> line.size) = 'number' and (col -> 'stock' ->> line.size)::integer < line.qty then
      problems := problems || jsonb_build_array(jsonb_build_object(
        'product_id', p.id, 'colour_id', line.colour_id, 'size', line.size, 'name', p.name, 'problem', 'low_stock',
        'available', (col -> 'stock' ->> line.size)::integer));
      continue;
    end if;

    clean := clean || jsonb_build_array(jsonb_build_object(
      'product_id', p.id,
      'slug',       p.slug,
      'name',       p.name,
      'code',       p.product_code,
      'colour_id',  col ->> 'id',
      'colour',     coalesce(nullif(col ->> 'name', ''), p.colour),
      'size',       line.size,
      'price',      p.price,                 -- the price now (NULL = price on request)
      'qty',        line.qty,
      'photo',      coalesce(col -> 'photos' -> 0 ->> 'src', p.photos -> 0 ->> 'src')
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

-- the helpers used by the checks above
grant execute on function public.colour_slug(text) to anon, authenticated;
grant execute on function public.guess_hex(text) to anon, authenticated;
grant execute on function public.valid_colours(jsonb) to anon, authenticated;
grant execute on function public.product_colour(jsonb, text) to anon, authenticated;

-- tell the website's API about the new columns straight away
notify pgrst, 'reload schema';


-- ---------------------------------------------------------------------
-- Check: one row, every column should say true
-- (the same query is in README → Colours: run it any time)
-- ---------------------------------------------------------------------
select
  (select count(*) = 0 from public.products where not public.valid_colours(colours))           as every_product_has_colours,
  (select count(*) = 0 from public.products
     where colour is distinct from left(array_to_string(array(
             select trim(x ->> 'name') from jsonb_array_elements(colours) x where trim(x ->> 'name') <> ''), ' / '), 60)) as old_colour_text_in_step,
  exists (select 1 from information_schema.columns
           where table_schema = 'public' and table_name = 'products' and column_name = 'fit')
    and exists (select 1 from information_schema.columns
           where table_schema = 'public' and table_name = 'products' and column_name = 'product_code') as detail_columns_added,
  exists (select 1 from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
           where c.conrelid = 'public.cart_items'::regclass and c.contype = 'p' and a.attname = 'colour_id')  as bag_remembers_colour,
  exists (select 1 from information_schema.columns
           where table_schema = 'public' and table_name = 'wishlists' and column_name = 'colour_id')          as wishlist_remembers_colour,
  (select prosrc like '%product_colour%' from pg_proc where proname = 'place_order')                          as place_order_checks_colour,
  has_function_privilege('anon', 'public.place_order(jsonb, jsonb, text, text, text, uuid)', 'execute')        as guests_can_order,
  not has_table_privilege('anon', 'public.products', 'insert')
    and not has_table_privilege('anon', 'public.products', 'update')                                          as visitors_cant_change_products,
  (select bool_and(rowsecurity) from pg_tables
    where schemaname = 'public' and tablename in ('products', 'cart_items', 'wishlists', 'orders'))           as row_security_on;
