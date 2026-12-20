-- =====================================================================
-- Curvana & Co: discounts. Sale prices on products, and promo codes at
-- checkout.
--
-- Run AFTER 01–06. Supabase → SQL Editor → New query → paste this whole
-- file → Run. The check at the bottom should show ONE row with every
-- yes/no column true. It's safe to run again: it never deletes products,
-- codes or orders.
--
-- IMPORTANT: if you ever run 04_cart_checkout_orders.sql or
-- 05_colour_variants.sql again, run this file again straight after.
-- They put back their older place_order(), which knows nothing about
-- sales or codes.
--
-- What it does:
--   1. Products get an optional sale price, with optional first and last
--      days (Sri Lanka dates; both days included). Empty dates = from now
--      on / until you remove it.
--   2. promo_codes: the codes you make in the dashboard (Discounts tab):
--      percent off, LKR off, or free delivery; optional minimum order,
--      first and last day, total number of uses, one use per mobile
--      number, and an on/off switch. ONLY ADMINS can read or change them.
--   3. Orders keep the code, what kind it was and the discount.
--   4. check_promo(): the checkout's "Apply" button. Visitors can ask
--      "is this code good for my bag?", one code at a time; they can never
--      list the codes. Too many wrong codes from one internet connection
--      and it stops answering for a while.
--   5. place_order(): as before (05), plus: every price is the sale price
--      when a sale is on (decided here, by the database's own date), and
--      the code is checked again and the discount worked out here. Nothing
--      the browser says about prices or discounts is used.
--   6. get_order_receipt(): also returns the code and the discount.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 0. Today's date in Sri Lanka, and "is this sale on today?"
-- ---------------------------------------------------------------------
create or replace function public.shop_today()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'Asia/Colombo')::date;
$$;

create or replace function public.sale_on(p_price integer, p_sale integer, p_starts date, p_ends date)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_sale is not null and p_price is not null and p_sale < p_price
     and (p_starts is null or p_starts <= public.shop_today())
     and (p_ends   is null or p_ends   >= public.shop_today());
$$;


-- ---------------------------------------------------------------------
-- 1. Sale prices on products
--    sale_price:  the price during the sale (whole rupees), lower than
--                 the normal price. Empty = no sale.
--    sale_starts: the first day of the sale (empty = straight away)
--    sale_ends:   the last day of the sale (empty = until you remove it)
-- ---------------------------------------------------------------------
alter table public.products add column if not exists sale_price  integer;
alter table public.products add column if not exists sale_starts date;
alter table public.products add column if not exists sale_ends   date;

alter table public.products drop constraint if exists products_sale_check;
alter table public.products add constraint products_sale_check check (
  sale_price is null
  or (sale_price >= 1 and price is not null and sale_price < price)
);
alter table public.products drop constraint if exists products_sale_dates_check;
alter table public.products add constraint products_sale_dates_check check (
  sale_starts is null or sale_ends is null or sale_ends >= sale_starts
);
-- (products: everyone already reads published rows and only admins change
--  them, 01_schema.sql; the new columns follow the same rules)


-- ---------------------------------------------------------------------
-- 2. promo_codes
--    code:   what customers type. Saved in capitals; customers can type it
--            any way (summer10 = SUMMER10). 3–30 letters, numbers, - or _.
--    kind:   'percent' (value = 1–100), 'amount' (value = LKR off) or
--            'free_delivery' (no value)
--    min_total:      optional: the pieces must come to at least this much
--                    (after sale prices, before delivery)
--    starts_on, ends_on: optional first and last day (Sri Lanka dates)
--    max_uses:       optional: how many orders can use it in total
--                    (cancelled orders don't count)
--    once_per_phone: one order per mobile number
--    active:         the on/off switch
-- ---------------------------------------------------------------------
create table if not exists public.promo_codes (
  id              uuid primary key default gen_random_uuid(),
  code            text not null check (code ~ '^[A-Z0-9][A-Z0-9_-]{2,29}$'),
  kind            text not null check (kind in ('percent', 'amount', 'free_delivery')),
  value           integer,
  min_total       integer check (min_total is null or min_total >= 1),
  starts_on       date,
  ends_on         date,
  max_uses        integer check (max_uses is null or max_uses >= 1),
  once_per_phone  boolean not null default false,
  active          boolean not null default true,
  note            text not null default '' check (char_length(note) <= 200),   -- private, for you
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint promo_codes_value_check check (
       (kind = 'percent'       and value between 1 and 100)
    or (kind = 'amount'        and value >= 1)
    or (kind = 'free_delivery' and value is null)
  ),
  constraint promo_codes_dates_check check (starts_on is null or ends_on is null or ends_on >= starts_on)
);
create unique index if not exists promo_codes_code_key on public.promo_codes (upper(code));

-- codes are kept in capitals, without spaces
create or replace function public.promo_codes_tidy()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.code := upper(regexp_replace(coalesce(new.code, ''), '\s', '', 'g'));
  new.note := btrim(coalesce(new.note, ''));
  return new;
end;
$$;
revoke all on function public.promo_codes_tidy() from public, anon, authenticated;

drop trigger if exists promo_codes_tidy on public.promo_codes;
create trigger promo_codes_tidy
  before insert or update on public.promo_codes
  for each row execute function public.promo_codes_tidy();

drop trigger if exists promo_codes_set_updated_at on public.promo_codes;
create trigger promo_codes_set_updated_at
  before update on public.promo_codes
  for each row execute function public.set_updated_at();

alter table public.promo_codes enable row level security;
revoke all on table public.promo_codes from anon, authenticated;
grant select, insert, update, delete on table public.promo_codes to authenticated;   -- the policies limit this to admins

drop policy if exists "promo codes: admins read" on public.promo_codes;
create policy "promo codes: admins read"
  on public.promo_codes for select
  to authenticated
  using ((select public.is_admin()));

drop policy if exists "promo codes: admins insert" on public.promo_codes;
create policy "promo codes: admins insert"
  on public.promo_codes for insert
  to authenticated
  with check ((select public.is_admin()));

drop policy if exists "promo codes: admins update" on public.promo_codes;
create policy "promo codes: admins update"
  on public.promo_codes for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "promo codes: admins delete" on public.promo_codes;
create policy "promo codes: admins delete"
  on public.promo_codes for delete
  to authenticated
  using ((select public.is_admin()));

-- wrong codes typed at checkout, per internet connection (a scrambled
-- code, like order_attempts in 04), so nobody can try code after code.
-- Kept for 1 day. Nobody can read it from the website.
create table if not exists public.promo_attempts (
  id          bigint generated always as identity primary key,
  ip_hash     text not null,
  created_at  timestamptz not null default now()
);
create index if not exists promo_attempts_ip_idx on public.promo_attempts (ip_hash, created_at desc);
alter table public.promo_attempts enable row level security;
revoke all on table public.promo_attempts from anon, authenticated;


-- ---------------------------------------------------------------------
-- 3. Orders: the code and the discount
--    promo_code:    the code as it was used, e.g. SUMMER10
--    promo_code_id: which code (kept even if you rename it; empty if
--                   you delete the code)
--    promo_kind:    percent / amount / free_delivery
--    discount:      LKR taken off the pieces (0 for free delivery: the
--                   delivery charge is 0 instead)
--    total = subtotal − discount + delivery_fee
--    Only place_order() fills these in; nobody can change them later.
-- ---------------------------------------------------------------------
alter table public.orders add column if not exists promo_code text
  check (promo_code is null or char_length(promo_code) <= 30);
alter table public.orders add column if not exists promo_code_id uuid;
alter table public.orders add column if not exists promo_kind text
  check (promo_kind is null or promo_kind in ('percent', 'amount', 'free_delivery'));
alter table public.orders add column if not exists discount integer not null default 0
  check (discount >= 0);

do $$
begin
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.orders'::regclass and conname = 'orders_promo_code_id_fkey') then
    alter table public.orders
      add constraint orders_promo_code_id_fkey
      foreign key (promo_code_id) references public.promo_codes (id) on delete set null;
  end if;
end;
$$;
create index if not exists orders_promo_idx on public.orders (promo_code_id, customer_phone) where promo_code_id is not null;


-- ---------------------------------------------------------------------
-- 4. The promo code rules (used by check_promo and place_order only)
--    Returns {id, code, kind, value, min_total, discount, free_delivery,
--    label}, or stops with a message for the customer (code CUPRO).
--    p_lock: place_order locks the code, so two orders at the same moment
--    can't both take its last use.
-- ---------------------------------------------------------------------
create or replace function public.promo_quote(
  p_code      text,
  p_subtotal  integer,
  p_unknown   boolean,
  p_phone     text,
  p_lock      boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code   text := upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g'));
  pc       public.promo_codes%rowtype;
  today    date := public.shop_today();
  used     integer;
  disc     integer := 0;
begin
  if v_code = '' then
    raise exception 'Please type a promo code.' using errcode = 'CUPRO', hint = 'promo';
  end if;
  if v_code !~ '^[A-Z0-9][A-Z0-9_-]{2,29}$' then
    raise exception 'We don''t recognise that code. Check the spelling and try again.' using errcode = 'CUPRO', hint = 'promo';
  end if;

  if p_lock then
    select * into pc from public.promo_codes where upper(code) = v_code for update;
  else
    select * into pc from public.promo_codes where upper(code) = v_code;
  end if;
  if not found then
    raise exception 'We don''t recognise that code. Check the spelling and try again.' using errcode = 'CUPRO', hint = 'promo';
  end if;
  if not pc.active then
    raise exception 'This code isn''t valid any more.' using errcode = 'CUPRO', hint = 'promo';
  end if;
  if pc.starts_on is not null and pc.starts_on > today then
    raise exception 'This code starts on %.', to_char(pc.starts_on, 'FMDD FMMonth YYYY') using errcode = 'CUPRO', hint = 'promo';
  end if;
  if pc.ends_on is not null and pc.ends_on < today then
    raise exception 'This code expired on %.', to_char(pc.ends_on, 'FMDD FMMonth YYYY') using errcode = 'CUPRO', hint = 'promo';
  end if;
  if pc.max_uses is not null then
    select count(*) into used from public.orders where promo_code_id = pc.id and status <> 'cancelled';
    if used >= pc.max_uses then
      raise exception 'Sorry, this code has been fully used.' using errcode = 'CUPRO', hint = 'promo';
    end if;
  end if;
  if pc.once_per_phone and public.lk_mobile(p_phone) is not null
     and exists (select 1 from public.orders
                  where promo_code_id = pc.id and customer_phone = public.lk_mobile(p_phone) and status <> 'cancelled') then
    raise exception 'This code has already been used with this mobile number.' using errcode = 'CUPRO', hint = 'promo';
  end if;
  if p_unknown and (pc.kind <> 'free_delivery' or pc.min_total is not null) then
    raise exception 'This code can''t be used while your bag has a piece with “price on request”. Message us on WhatsApp and we''ll help.' using errcode = 'CUPRO', hint = 'promo';
  end if;
  if pc.min_total is not null and coalesce(p_subtotal, 0) < pc.min_total then
    raise exception 'This code needs an order of at least LKR % (before delivery).', to_char(pc.min_total, 'FM999,999,990') using errcode = 'CUPRO', hint = 'promo';
  end if;

  if pc.kind = 'percent' then
    disc := round(coalesce(p_subtotal, 0) * pc.value / 100.0)::integer;
  elsif pc.kind = 'amount' then
    disc := least(pc.value, coalesce(p_subtotal, 0));
  end if;

  return jsonb_build_object(
    'id',            pc.id,
    'code',          pc.code,
    'kind',          pc.kind,
    'value',         pc.value,
    'min_total',     pc.min_total,
    'discount',      greatest(disc, 0),
    'free_delivery', pc.kind = 'free_delivery',
    'label',         case pc.kind
                       when 'percent' then pc.value || '% off'
                       when 'amount'  then 'LKR ' || to_char(pc.value, 'FM999,999,990') || ' off'
                       else 'Free delivery' end
  );
end;
$$;
-- not for the website: only check_promo and place_order use it
revoke all on function public.promo_quote(text, integer, boolean, text, boolean) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 5. check_promo() — the checkout's "Apply" button
--    p_items: the bag, as for place_order. The pieces are priced here
--             (sale prices included), so the discount shown is right.
--    p_phone: optional, for "one use per mobile number"
--    Returns {"ok": true, code, kind, value, min_total, discount,
--    free_delivery, label, subtotal} or {"ok": false, "message": "…"}.
--    After 10 wrong codes in 10 minutes from one internet connection, it
--    asks the customer to wait.
-- ---------------------------------------------------------------------
create or replace function public.check_promo(p_code text, p_items jsonb, p_phone text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  max_wrong_10_minutes constant integer := 10;
  headers   json;
  v_ip      text;
  v_ip_hash text;
  e         jsonb;
  p         public.products%rowtype;
  q         integer;
  subtotal  integer := 0;
  unknown   boolean := false;
  res       jsonb;
  problem   text;
begin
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
    v_ip_hash := md5((select secret from public.order_attempt_secret where id) || ':promo:' || v_ip);
    if (select count(*) from public.promo_attempts
         where ip_hash = v_ip_hash and created_at > now() - interval '10 minutes') >= max_wrong_10_minutes then
      return jsonb_build_object('ok', false, 'message', 'Too many codes tried. Please wait 10 minutes and try again.');
    end if;
  end if;

  -- the bag, priced here (anything unusable is simply left out)
  if jsonb_typeof(p_items) = 'array' then
    for e in select value from jsonb_array_elements(p_items) with ordinality as x(value, n) where n <= 20 loop
      continue when jsonb_typeof(e) <> 'object'
        or coalesce(e ->> 'product_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        or coalesce(e ->> 'qty', '') !~ '^[0-9]{1,2}$';
      q := least(greatest((e ->> 'qty')::integer, 1), 10);
      select * into p from public.products where id = (e ->> 'product_id')::uuid and published;
      continue when not found;
      if p.price is null then
        unknown := true;
      else
        subtotal := subtotal + q * case when public.sale_on(p.price, p.sale_price, p.sale_starts, p.sale_ends)
                                        then p.sale_price else p.price end;
      end if;
    end loop;
  end if;

  begin
    res := public.promo_quote(p_code, subtotal, unknown, p_phone, false);
  exception when sqlstate 'CUPRO' then
    problem := sqlerrm;
  end;

  if problem is not null then
    if v_ip_hash is not null then
      insert into public.promo_attempts (ip_hash) values (v_ip_hash);
    end if;
    delete from public.promo_attempts where created_at < now() - interval '1 day';
    return jsonb_build_object('ok', false, 'message', problem);
  end if;

  return (res - 'id') || jsonb_build_object('ok', true, 'subtotal', case when unknown then null else subtotal end);
end;
$$;
revoke all on function public.check_promo(text, jsonb, text) from public;
grant execute on function public.check_promo(text, jsonb, text) to anon, authenticated;


-- ---------------------------------------------------------------------
-- 6. place_order() — the checkout's "Place order" button
--    The same as in 05_colour_variants.sql, plus:
--      p_promo: the promo code typed (optional). Checked again here.
--      Each piece is priced at its sale price when its sale is on today
--      (Sri Lanka date). The order's pieces keep "price" (what they
--      cost in this order) and "was_price" (the normal price, on sale).
--      total = subtotal − discount + delivery charge.
--    A code that doesn't work stops the order with its message (CUPRO),
--    so the customer never pays more than the checkout showed them.
-- ---------------------------------------------------------------------
drop function if exists public.place_order(jsonb, jsonb, text, text, text, uuid);

create or replace function public.place_order(
  p_items           jsonb,
  p_customer        jsonb,
  p_delivery_method text,
  p_payment_method  text,
  p_trap            text default '',
  p_ref             uuid default null,
  p_promo           text default null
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
  on_sale     boolean;
  unit        integer;
  opt         jsonb;
  fee         integer;
  promo       jsonb;
  disc        integer := 0;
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
        'promo_code', o.promo_code, 'promo_kind', o.promo_kind, 'discount', o.discount,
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

    -- the price today: the sale price while the sale is on
    on_sale := public.sale_on(p.price, p.sale_price, p.sale_starts, p.sale_ends);
    unit    := case when on_sale then p.sale_price else p.price end;

    clean := clean || jsonb_build_array(jsonb_build_object(
      'product_id', p.id,
      'slug',       p.slug,
      'name',       p.name,
      'code',       p.product_code,
      'colour_id',  col ->> 'id',
      'colour',     coalesce(nullif(col ->> 'name', ''), p.colour),
      'size',       line.size,
      'price',      unit,                    -- what it costs in this order (NULL = price on request)
      'was_price',  case when on_sale then p.price end,   -- the normal price, when on sale
      'qty',        line.qty,
      'photo',      coalesce(col -> 'photos' -> 0 ->> 'src', p.photos -> 0 ->> 'src')
    ));
    if unit is null then unknown := true; else subtotal := subtotal + unit * line.qty; end if;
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
  -- "free over": the pieces' total after sale prices, before a promo code
  if fee is not null and not unknown and jsonb_typeof(opt -> 'free_over') = 'number'
     and subtotal >= (opt ->> 'free_over')::integer then
    fee := 0;
  end if;

  if not (coalesce(p_payment_method, '') = any (s.payment_methods)) then
    raise exception 'That way of paying isn''t available. Please choose another.' using errcode = 'CUSET', hint = 'payment';
  end if;

  -- 6. the promo code, checked again here (and locked, for its use limit)
  if nullif(btrim(coalesce(p_promo, '')), '') is not null then
    promo := public.promo_quote(p_promo, subtotal, unknown, v_phone, true);
    disc  := (promo ->> 'discount')::integer;
    if (promo ->> 'free_delivery')::boolean then
      fee := 0;
    end if;
  end if;

  -- 7. save it
  perform set_config('curvana.placing_order', 'on', true);
  insert into public.orders (
    user_id, items, subtotal, delivery_fee, total,
    customer_name, customer_phone, customer_email, customer_address, city, district, postal_code, customer_note,
    delivery_method, delivery_label, payment_method, payment_status, source, client_ref,
    promo_code, promo_code_id, promo_kind, discount
  ) values (
    me, clean, case when unknown then null else subtotal end, fee,
    case when unknown or fee is null then null else subtotal - disc + fee end,
    v_name, v_phone, v_email, v_address, v_city, v_district, v_postal, v_note,
    opt ->> 'id', opt ->> 'label', p_payment_method, 'unpaid', 'website', p_ref,
    promo ->> 'code', (promo ->> 'id')::uuid, promo ->> 'kind', disc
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
    'promo_code',     o.promo_code,
    'promo_kind',     o.promo_kind,
    'discount',       o.discount,
    'customer_name',  o.customer_name,
    'city',           o.city,
    'district',       o.district
  );
end;
$$;

revoke all on function public.place_order(jsonb, jsonb, text, text, text, uuid, text) from public;
grant execute on function public.place_order(jsonb, jsonb, text, text, text, uuid, text) to anon, authenticated;


-- ---------------------------------------------------------------------
-- 7. get_order_receipt() — the order page: now with the code and discount
--    (as in 04: never the phone number, email or street address)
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
    'district',         o.district
  )
  from public.orders o
  where o.public_token = p_token
    and o.created_at > now() - interval '90 days';
$$;

revoke all on function public.get_order_receipt(uuid) from public;
grant execute on function public.get_order_receipt(uuid) to anon, authenticated;


-- ---------------------------------------------------------------------
-- 8. How many orders used each code (the Discounts tab). Runs with the
--    caller's own rights: admins see every order, anyone else sees none
--    (or only their own).
-- ---------------------------------------------------------------------
create or replace function public.promo_code_usage()
returns table (promo_code_id uuid, used bigint, cancelled bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select o.promo_code_id,
         count(*) filter (where o.status <> 'cancelled'),
         count(*) filter (where o.status = 'cancelled')
    from public.orders o
   where o.promo_code_id is not null
   group by o.promo_code_id;
$$;
revoke all on function public.promo_code_usage() from public, anon;
grant execute on function public.promo_code_usage() to authenticated;

grant execute on function public.shop_today() to anon, authenticated;
grant execute on function public.sale_on(integer, integer, date, date) to anon, authenticated;

-- tell the website's API about the new columns and functions straight away
notify pgrst, 'reload schema';


-- =====================================================================
-- CHECK: one row, every yes/no column true. "sri_lanka_today" is the date
-- the database uses for sales and codes.
-- =====================================================================
select
  public.shop_today()                                                                       as sri_lanka_today,
  (select count(*) = 3 from information_schema.columns
    where table_schema = 'public' and table_name = 'products'
      and column_name in ('sale_price', 'sale_starts', 'sale_ends'))                       as sale_columns_added,
  to_regclass('public.promo_codes') is not null                                             as promo_codes_ready,
  (select count(*) = 4 from information_schema.columns
    where table_schema = 'public' and table_name = 'orders'
      and column_name in ('promo_code', 'promo_code_id', 'promo_kind', 'discount'))        as order_discount_columns_added,
  (select bool_and(relrowsecurity) from pg_class
    where oid in ('public.promo_codes'::regclass, 'public.promo_attempts'::regclass))       as row_security_on,
  not has_table_privilege('anon', 'public.promo_codes', 'select')
    and not has_table_privilege('anon', 'public.promo_codes', 'insert')
    and not has_table_privilege('anon', 'public.promo_codes', 'update')
    and not has_table_privilege('anon', 'public.promo_codes', 'delete')                    as visitors_cant_read_codes,
  (select count(*) = 4 from pg_policies
    where schemaname = 'public' and tablename = 'promo_codes'
      and coalesce(qual, '') || coalesce(with_check, '') like '%is_admin%')                 as only_admins_see_codes,
  not has_table_privilege('anon', 'public.promo_attempts', 'select')
    and not has_table_privilege('authenticated', 'public.promo_attempts', 'select')        as attempts_private,
  not has_function_privilege('anon', 'public.promo_quote(text, integer, boolean, text, boolean)', 'execute')
    and not has_function_privilege('authenticated', 'public.promo_quote(text, integer, boolean, text, boolean)', 'execute') as code_rules_private,
  has_function_privilege('anon', 'public.check_promo(text, jsonb, text)', 'execute')        as guests_can_check_a_code,
  (select count(*) = 1 from pg_proc where proname = 'place_order'
     and pronamespace = 'public'::regnamespace)                                              as one_place_order,
  (select prosrc like '%promo_quote%' and prosrc like '%sale_on%' from pg_proc
    where proname = 'place_order' and pronamespace = 'public'::regnamespace)                as place_order_prices_sales_and_codes,
  has_function_privilege('anon', 'public.place_order(jsonb, jsonb, text, text, text, uuid, text)', 'execute') as guests_can_order,
  (select prosrc like '%discount%' from pg_proc
    where proname = 'get_order_receipt' and pronamespace = 'public'::regnamespace)          as order_page_shows_discount,
  not has_table_privilege('anon', 'public.orders', 'select')                                as guests_cant_read_orders;
