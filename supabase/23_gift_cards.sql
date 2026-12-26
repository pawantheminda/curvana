-- =====================================================================
-- Curvana & Co — 23: gift cards
--
-- Run it in Supabase → SQL Editor, after 01–22. Safe to run twice.
--
-- What it does:
--   1. site_settings: gift cards on/off, the smallest and largest amount.
--   2. gift_cards: one row per card (code, amount, balance, expiry, who
--      it's from and for, when to email it). gift_card_uses: every time
--      money is taken off a card or put back. gift_attempts: wrong codes
--      tried lately (a scrambled internet address, kept 1 day).
--   3. orders: "gift" (what was bought), and the gift card part of the
--      payment (gift_used, the card, its last 4 letters).
--   4. place_gift_order(): buying a gift card. Bank transfer, no delivery.
--   5. check_gift_card(): the checkout's "Gift card" box.
--      place_order(): checks the card again, locks it, and takes the
--      money off it. The browser only ever sends the code.
--   6. When an order changes:
--        a gift card order is marked Paid   → the card is made and emailed
--        it's cancelled, refunded or unpaid → the card stops working
--        an order paid with a card is cancelled or refunded
--                                           → the amount goes back on the card
--   7. For owners: make a card by hand, change it, show its code, email
--      it again. For the "notify" function: which emails to send.
--   8. The order page, and the activity log.
--
-- Who can do what:
--   visitors and customers   buy a card; check ONE code they type (10 wrong
--                            codes in 10 minutes, then wait). They can't
--                            list or read cards at all.
--   staff                    the same as visitors, plus marking orders paid.
--   owners                   see the cards (without the full codes). "Show
--                            code" gives one full code, and is logged.
--   nobody, owners included  can write to these tables directly. A balance
--                            only changes inside the functions below.
-- =====================================================================

do $$
begin
  if to_regprocedure('public.size_labels_on()') is null
     or to_regprocedure('public.activity_add(text, text, text, text, text, jsonb)') is null
     or to_regprocedure('public.notify_post(jsonb)') is null
     or to_regprocedure('public.promo_quote(text, integer, boolean, text, boolean)') is null
     or to_regclass('public.banners') is null then
    raise exception 'Run 01–22 first (this needs the promo codes from 07, the activity log from 17, the emails from 18, the sizes from 20 and 22).';
  end if;
end;
$$;


-- ---------------------------------------------------------------------
-- 1. Settings (Dashboard → Discounts → Gift cards)
-- ---------------------------------------------------------------------
alter table public.site_settings add column if not exists gift_cards_on boolean not null default true;
alter table public.site_settings add column if not exists gift_min integer not null default 1000;
alter table public.site_settings add column if not exists gift_max integer not null default 50000;
alter table public.site_settings drop constraint if exists site_settings_gift_limits_ok;
alter table public.site_settings add constraint site_settings_gift_limits_ok
  check (gift_min >= 100 and gift_max >= gift_min and gift_max <= 1000000);


-- ---------------------------------------------------------------------
-- 2. The tables
-- ---------------------------------------------------------------------
create table if not exists public.gift_cards (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique,
  code_end         text generated always as (right(code, 4)) stored,   -- what the dashboard shows
  amount           integer not null,                 -- what it was worth at the start
  balance          integer not null,                 -- what's left
  active           boolean not null default true,    -- the owner's on/off switch
  order_paid       boolean not null default true,    -- false: the order that bought it isn't paid any more
  expires_on       date not null,                    -- the last day it works (Sri Lanka date)
  recipient_name   text not null default '',
  recipient_email  text,
  sender_name      text not null default '',
  message          text not null default '',
  send_on          date,                             -- email it on this day from 8 am (empty: straight away)
  buyer_name       text not null default '',
  buyer_email      text,
  order_id         uuid,                             -- the order that bought it (no link: the card outlives a deleted order)
  order_number     text not null default '',         -- '' = made by hand
  note             text not null default '',         -- private
  emailed_at       timestamptz,                      -- to the person it's for
  buyer_emailed_at timestamptz,                      -- the buyer's copy
  email_tries      integer not null default 0,
  email_problem    text not null default '',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
alter table public.gift_cards drop constraint if exists gift_cards_code_ok;
alter table public.gift_cards add constraint gift_cards_code_ok
  check (code ~ '^CURV-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$');
alter table public.gift_cards drop constraint if exists gift_cards_balance_ok;
alter table public.gift_cards add constraint gift_cards_balance_ok
  check (amount between 1 and 1000000 and balance between 0 and amount);
alter table public.gift_cards drop constraint if exists gift_cards_text_ok;
alter table public.gift_cards add constraint gift_cards_text_ok
  check (char_length(recipient_name) <= 80 and char_length(sender_name) <= 80 and char_length(message) <= 300
         and char_length(note) <= 200 and char_length(coalesce(recipient_email, '')) <= 254);
create unique index if not exists gift_cards_one_per_order on public.gift_cards (order_id) where order_id is not null;

create table if not exists public.gift_card_uses (
  id            bigint generated always as identity primary key,
  gift_card_id  uuid not null references public.gift_cards (id) on delete cascade,
  at            timestamptz not null default now(),
  amount        integer not null,                    -- −2000 = spent, 2000 = put back
  balance_after integer not null,
  order_id      uuid,
  order_number  text not null default ''
);
create index if not exists gift_card_uses_card_idx on public.gift_card_uses (gift_card_id, at desc);

create table if not exists public.gift_attempts (
  id          bigint generated always as identity primary key,
  ip_hash     text not null,
  created_at  timestamptz not null default now()
);
create index if not exists gift_attempts_ip_idx on public.gift_attempts (ip_hash, created_at desc);

alter table public.gift_cards     enable row level security;
alter table public.gift_card_uses enable row level security;
alter table public.gift_attempts  enable row level security;
revoke all on table public.gift_cards, public.gift_card_uses, public.gift_attempts from public, anon, authenticated;
-- signed in: these columns only (NOT the code), and the policy lets only owners see rows
grant select (id, code_end, amount, balance, active, order_paid, expires_on, recipient_name, recipient_email, sender_name,
              message, send_on, buyer_name, buyer_email, order_id, order_number, note, emailed_at, buyer_emailed_at,
              email_problem, created_at, updated_at)
  on table public.gift_cards to authenticated;
grant select on table public.gift_card_uses to authenticated;

drop policy if exists "gift_cards: owners read" on public.gift_cards;
create policy "gift_cards: owners read" on public.gift_cards for select to authenticated
  using ((select public.is_admin()));
drop policy if exists "gift_card_uses: owners read" on public.gift_card_uses;
create policy "gift_card_uses: owners read" on public.gift_card_uses for select to authenticated
  using ((select public.is_admin()));

drop trigger if exists gift_cards_set_updated_at on public.gift_cards;
create trigger gift_cards_set_updated_at
  before update on public.gift_cards
  for each row execute function public.set_updated_at();


-- ---------------------------------------------------------------------
-- 3. Orders: what was bought, and what a gift card paid.
--    total stays the order's full price; to pay = total − gift_used.
--    Nobody may write these columns through the API (no grants), and the
--    trigger in section 6 puts them back if anyone tries.
-- ---------------------------------------------------------------------
alter table public.orders add column if not exists gift jsonb;                      -- a gift card order: {amount, recipient_name, …}
alter table public.orders add column if not exists gift_card_id uuid;               -- the card used to pay
alter table public.orders add column if not exists gift_code_end text;
alter table public.orders add column if not exists gift_used integer not null default 0;
alter table public.orders add column if not exists gift_held boolean not null default false;   -- true while that amount is off the card
alter table public.orders drop constraint if exists orders_gift_ok;
alter table public.orders add constraint orders_gift_ok
  check (gift_used >= 0 and (gift_used = 0 or gift_card_id is not null) and (gift is null or jsonb_typeof(gift) = 'object'));
-- 'gift' = paid in full with a gift card
alter table public.orders drop constraint if exists orders_payment_method_check;
alter table public.orders add constraint orders_payment_method_check
  check (payment_method in ('whatsapp', 'cod', 'bank', 'card', 'gift'));
create index if not exists orders_gift_card_idx on public.orders (gift_card_id) where gift_card_id is not null;


-- ---------------------------------------------------------------------
-- 4. Small helpers (private: only the functions below use them)
-- ---------------------------------------------------------------------
-- a new code: 8 random letters and numbers, without look-alikes (0 O 1 I L).
-- About 850,000 million possibilities. The random bytes come from
-- gen_random_uuid() (the bytes that are fixed in every uuid are left out).
create or replace function public.gift_new_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  letters constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';     -- 31
  bytes   bytea;
  b       integer;
  out_    text;
begin
  loop
    out_ := '';
    while char_length(out_) < 8 loop
      bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
      for i in 0..15 loop
        continue when i in (6, 8);
        b := get_byte(bytes, i);
        continue when b >= 248;                                   -- keeps every letter equally likely
        out_ := out_ || substr(letters, b % 31 + 1, 1);
        exit when char_length(out_) = 8;
      end loop;
    end loop;
    out_ := 'CURV-' || left(out_, 4) || '-' || right(out_, 4);
    exit when not exists (select 1 from public.gift_cards where code = out_);
  end loop;
  return out_;
end;
$$;

-- "curv 7kq2 mm4x" → "CURV-7KQ2-MM4X"; NULL if it can't be a code
create or replace function public.gift_code_clean(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when x ~ '^CURV[A-Z0-9]{8}$' then 'CURV-' || substr(x, 5, 4) || '-' || substr(x, 9, 4)
              when x ~ '^[A-Z0-9]{8}$'     then 'CURV-' || left(x, 4) || '-' || right(x, 4) end
    from (select upper(regexp_replace(left(coalesce(p, ''), 60), '[^A-Za-z0-9]', '', 'g')) x) t;
$$;

-- the visitor's internet address, scrambled (NULL if there isn't one)
create or replace function public.gift_ip_hash()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  headers json;
  v_ip    text;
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
    ''));
  if v_ip = '' then return null; end if;
  return md5((select secret from public.order_attempt_secret where id) || ':gift:' || v_ip);
end;
$$;

-- one typed code: {"ok": true, id, code_end, balance, expires_on} or
-- {"ok": false, "message"}. Counts wrong codes; p_lock holds the card
-- until the order is saved, so two orders can't spend the same money.
create or replace function public.gift_try(p_code text, p_lock boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  max_wrong_10_minutes constant integer := 10;
  who     text := public.gift_ip_hash();
  g       public.gift_cards%rowtype;
  problem text;
begin
  if who is not null and (select count(*) from public.gift_attempts
       where ip_hash = who and created_at > now() - interval '10 minutes') >= max_wrong_10_minutes then
    return jsonb_build_object('ok', false, 'message', 'Too many codes tried. Please wait 10 minutes and try again.');
  end if;

  if p_lock then
    select * into g from public.gift_cards where code = public.gift_code_clean(p_code) for update;
  else
    select * into g from public.gift_cards where code = public.gift_code_clean(p_code);
  end if;
  problem := case
    when g.id is null then 'We don''t recognise that gift card code. Check the letters and try again.'
    when not g.active or not g.order_paid then 'This gift card isn''t active. Please message us on WhatsApp.'
    when g.expires_on < public.shop_today() then 'This gift card expired on ' || to_char(g.expires_on, 'FMDD FMMonth YYYY') || '.'
    when g.balance = 0 then 'This gift card has been fully used.'
  end;
  if problem is not null then
    if who is not null then
      insert into public.gift_attempts (ip_hash) values (who);
    end if;
    delete from public.gift_attempts where created_at < now() - interval '1 day';
    return jsonb_build_object('ok', false, 'message', problem);
  end if;
  return jsonb_build_object('ok', true, 'id', g.id, 'code_end', g.code_end, 'balance', g.balance, 'expires_on', g.expires_on);
end;
$$;

-- the ONLY place a balance changes: p_amount < 0 spends, > 0 puts back
create or replace function public.gift_move(p_card uuid, p_amount integer, p_order uuid, p_number text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  left_ integer;
begin
  if coalesce(p_amount, 0) = 0 then return; end if;
  perform set_config('curvana.gift_order', coalesce(p_number, ''), true);      -- for the activity log
  update public.gift_cards set balance = balance + p_amount where id = p_card returning balance into left_;
  perform set_config('curvana.gift_order', '', true);
  if left_ is null then
    raise exception 'That gift card doesn''t exist any more.' using errcode = 'CUGFT';
  end if;
  insert into public.gift_card_uses (gift_card_id, amount, balance_after, order_id, order_number)
  values (p_card, p_amount, left_, p_order, coalesce(p_number, ''));
end;
$$;

revoke all on function public.gift_new_code() from public, anon, authenticated;
revoke all on function public.gift_code_clean(text) from public, anon, authenticated;
revoke all on function public.gift_ip_hash() from public, anon, authenticated;
revoke all on function public.gift_try(text, boolean) from public, anon, authenticated;
revoke all on function public.gift_move(uuid, integer, uuid, text) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 5a. check_gift_card() — the checkout's "Gift card" box. Only looks:
--     nothing is taken off until the order is placed.
-- ---------------------------------------------------------------------
create or replace function public.check_gift_card(p_code text)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  select public.gift_try(p_code, false) - 'id';
$$;
revoke all on function public.check_gift_card(text) from public;
grant execute on function public.check_gift_card(text) to anon, authenticated;


-- ---------------------------------------------------------------------
-- 5b. place_gift_order() — buying a gift card (its own order: no pieces,
--     no delivery, no promo code or gift card, paid by bank transfer).
--     p_gift:     {"amount", "recipient_name", "recipient_email",
--                  "sender_name", "message", "send_on"}
--     p_customer: {"name", "phone", "email"}
--     The same spam limits as place_order.
-- ---------------------------------------------------------------------
create or replace function public.place_gift_order(
  p_gift     jsonb,
  p_customer jsonb,
  p_trap     text default '',
  p_ref      uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  max_per_phone_hour  constant integer := 3;      -- the same numbers as in place_order
  max_per_phone_day   constant integer := 8;
  max_per_ip_hour     constant integer := 15;
  max_shop_10_minutes constant integer := 40;
  s        public.site_settings%rowtype;
  g        jsonb := coalesce(p_gift, '{}'::jsonb);
  c        jsonb := coalesce(p_customer, '{}'::jsonb);
  v_name   text := regexp_replace(trim(coalesce(c ->> 'name', '')), '\s+', ' ', 'g');
  v_phone  text := public.lk_mobile(c ->> 'phone');
  v_email  text := lower(trim(coalesce(c ->> 'email', '')));
  r_name   text := regexp_replace(trim(coalesce(g ->> 'recipient_name', '')), '\s+', ' ', 'g');
  r_email  text := lower(trim(coalesce(g ->> 'recipient_email', '')));
  s_name   text := regexp_replace(trim(coalesce(g ->> 'sender_name', '')), '\s+', ' ', 'g');
  msg      text := trim(coalesce(g ->> 'message', ''));
  v_amount integer;
  v_send   date;
  headers  json;
  v_ip     text;
  v_hash   text;
  o        public.orders%rowtype;
  mail     constant text := '^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$';
begin
  if coalesce(p_trap, '') <> '' then
    raise exception 'Your order couldn''t be sent. Please message us on WhatsApp instead.' using errcode = 'CUSPM';
  end if;
  select * into s from public.site_settings limit 1;
  if not found or not s.gift_cards_on then
    raise exception 'Gift cards aren''t on sale at the moment. Please message us on WhatsApp.' using errcode = 'CUSET';
  end if;
  if not ('bank' = any (s.payment_methods)) then
    raise exception 'Gift cards are paid by bank transfer, which isn''t available at the moment. Please message us on WhatsApp.' using errcode = 'CUSET';
  end if;

  -- the gift card
  if coalesce(g ->> 'amount', '') !~ '^[0-9]{1,7}$' then
    raise exception 'Please choose an amount.' using errcode = 'CUVAL', hint = 'amount';
  end if;
  v_amount := (g ->> 'amount')::integer;
  if v_amount not between s.gift_min and s.gift_max then
    raise exception 'Please choose an amount from % to %.', public.activity_lkr(s.gift_min), public.activity_lkr(s.gift_max)
      using errcode = 'CUVAL', hint = 'amount';
  end if;
  if char_length(r_name) not between 1 and 80 then
    raise exception 'Please type the name of the person it''s for.' using errcode = 'CUVAL', hint = 'recipient_name';
  end if;
  if char_length(r_email) > 254 or r_email !~ mail then
    raise exception 'Please type their email address: the gift card is sent there.' using errcode = 'CUVAL', hint = 'recipient_email';
  end if;
  if char_length(s_name) not between 1 and 80 then
    raise exception 'Please type who it''s from.' using errcode = 'CUVAL', hint = 'sender_name';
  end if;
  if char_length(msg) > 300 then
    raise exception 'Please keep the message under 300 characters.' using errcode = 'CUVAL', hint = 'message';
  end if;
  if coalesce(g ->> 'send_on', '') <> '' then
    begin
      v_send := (g ->> 'send_on')::date;
    exception when others then
      raise exception 'Please choose a date, or leave it empty.' using errcode = 'CUVAL', hint = 'send_on';
    end;
    if v_send < public.shop_today() or v_send > public.shop_today() + 365 then
      raise exception 'Please choose a date from today up to a year ahead.' using errcode = 'CUVAL', hint = 'send_on';
    end if;
  end if;

  -- the buyer
  if char_length(v_name) not between 2 and 120 then
    raise exception 'Please type your full name.' using errcode = 'CUVAL', hint = 'name';
  end if;
  if v_phone is null then
    raise exception 'Please type a Sri Lankan mobile number, e.g. 077 123 4567.' using errcode = 'CUVAL', hint = 'phone';
  end if;
  if char_length(v_email) > 254 or v_email !~ mail then
    raise exception 'Please type your email address: we send you a copy of the gift card.' using errcode = 'CUVAL', hint = 'email';
  end if;

  -- the same attempt again (e.g. the connection dropped): the same order
  if p_ref is not null then
    select * into o from public.orders where client_ref = p_ref and customer_phone = v_phone and gift is not null;
  end if;
  if o.id is null then
    if (select count(*) from public.orders where customer_phone = v_phone and created_at > now() - interval '1 hour') >= max_per_phone_hour
       or (select count(*) from public.orders where customer_phone = v_phone and created_at > now() - interval '1 day') >= max_per_phone_day then
      raise exception 'We''ve already received several orders from this number today. Please message us on WhatsApp and we''ll help.' using errcode = 'CURAT';
    end if;
    begin
      headers := nullif(current_setting('request.headers', true), '')::json;
    exception when others then
      headers := null;
    end;
    v_ip := trim(coalesce(headers ->> 'cf-connecting-ip',
      nullif(trim(split_part(coalesce(headers ->> 'x-forwarded-for', ''), ',', 1)), ''), headers ->> 'x-real-ip', ''));
    if v_ip <> '' then
      v_hash := md5((select secret from public.order_attempt_secret where id) || ':' || v_ip);
      if (select count(*) from public.order_attempts where ip_hash = v_hash and created_at > now() - interval '1 hour') >= max_per_ip_hour then
        raise exception 'Too many orders from this internet connection. Please wait a while, or message us on WhatsApp.' using errcode = 'CURAT';
      end if;
    end if;
    if (select count(*) from public.orders where created_at > now() - interval '10 minutes') >= max_shop_10_minutes then
      raise exception 'We''re receiving a lot of orders right now. Please try again in a few minutes, or message us on WhatsApp.' using errcode = 'CURAT';
    end if;

    perform set_config('curvana.placing_order', 'on', true);
    insert into public.orders (
      user_id, items, subtotal, delivery_fee, total, customer_name, customer_phone, customer_email, customer_address,
      delivery_method, delivery_label, payment_method, payment_status, source, client_ref, gift
    ) values (
      auth.uid(),
      jsonb_build_array(jsonb_build_object('kind', 'gift_card', 'product_id', null, 'slug', null, 'name', 'Gift card', 'code', null,
        'colour_id', '', 'colour', '', 'size', '', 'price', v_amount, 'was_price', null, 'qty', 1, 'photo', null)),
      v_amount, 0, v_amount, v_name, v_phone, v_email, 'Gift card, sent by email',
      'email', 'Sent by email', 'bank', 'unpaid', 'website', p_ref,
      jsonb_build_object('amount', v_amount, 'recipient_name', r_name, 'recipient_email', r_email,
        'sender_name', s_name, 'message', msg, 'send_on', v_send)
    )
    returning * into o;
    perform set_config('curvana.placing_order', 'off', true);
    if v_hash is not null then
      insert into public.order_attempts (ip_hash) values (v_hash);
    end if;
  end if;

  return public.get_order_receipt(o.public_token);
end;
$$;
revoke all on function public.place_gift_order(jsonb, jsonb, text, uuid) from public;
grant execute on function public.place_gift_order(jsonb, jsonb, text, uuid) to anon, authenticated;


-- ---------------------------------------------------------------------
-- 5c. place_order() — the same as in 07 (with the sizes from 20), plus:
--       p_gift: the gift card code typed (optional). The card is checked
--       and locked here, and pays as much of the total as it can.
--     A gift card that doesn't work comes back as {"gift_error": "…"} and
--     no order is saved. (Not as an error: an error would also undo the
--     count of wrong codes, and with it the limit on guessing.)
-- ---------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in select p.oid::regprocedure as f from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname = 'place_order'
              and p.oid is distinct from to_regprocedure('public.place_order(jsonb, jsonb, text, text, text, uuid, text, text)')::oid
  loop
    execute 'drop function ' || r.f;
  end loop;
end;
$$;

create or replace function public.place_order(
  p_items           jsonb,
  p_customer        jsonb,
  p_delivery_method text,
  p_payment_method  text,
  p_trap            text default '',
  p_ref             uuid default null,
  p_promo           text default null,
  p_gift            text default null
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
  card        jsonb;
  v_total     integer;
  gift_part   integer := 0;
  paid_up     boolean := false;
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
        'gift_used', o.gift_used, 'gift_code_end', o.gift_code_end, 'payment_status', o.payment_status,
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
       or not (coalesce(e ->> 'size', '') = any (public.size_labels()))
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
    col_sizes := array(select x from jsonb_array_elements_text(col -> 'sizes') x where x = any (public.size_labels_on()));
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

  -- 6. the promo code, checked again here (and locked, for its use limit)
  if nullif(btrim(coalesce(p_promo, '')), '') is not null then
    promo := public.promo_quote(p_promo, subtotal, unknown, v_phone, true);
    disc  := (promo ->> 'discount')::integer;
    if (promo ->> 'free_delivery')::boolean then
      fee := 0;
    end if;
  end if;

  v_total := case when unknown or fee is null then null else subtotal - disc + fee end;

  -- 7. the gift card: checked, and locked until the order is saved
  if nullif(btrim(coalesce(p_gift, '')), '') is not null then
    if unknown then
      return jsonb_build_object('gift_error', 'A gift card can''t be used while your bag has a piece with “price on request”. Message us on WhatsApp and we''ll help.');
    end if;
    card := public.gift_try(p_gift, true);
    if not (card ->> 'ok')::boolean then
      return jsonb_build_object('gift_error', card ->> 'message');
    end if;
    -- it pays as much as it can (without the delivery charge while that isn't known)
    gift_part := least((card ->> 'balance')::integer, coalesce(v_total, subtotal - disc));
    paid_up   := gift_part > 0 and gift_part = v_total;
  end if;

  -- 8. the rest is paid the way they chose
  if not paid_up and not (coalesce(p_payment_method, '') = any (s.payment_methods)) then
    raise exception 'That way of paying isn''t available. Please choose another.' using errcode = 'CUSET', hint = 'payment';
  end if;

  -- 9. save it
  perform set_config('curvana.placing_order', 'on', true);
  insert into public.orders (
    user_id, items, subtotal, delivery_fee, total,
    customer_name, customer_phone, customer_email, customer_address, city, district, postal_code, customer_note,
    delivery_method, delivery_label, payment_method, payment_status, source, client_ref,
    promo_code, promo_code_id, promo_kind, discount,
    gift_card_id, gift_code_end, gift_used, gift_held
  ) values (
    me, clean, case when unknown then null else subtotal end, fee,
    v_total,
    v_name, v_phone, v_email, v_address, v_city, v_district, v_postal, v_note,
    opt ->> 'id', opt ->> 'label', case when paid_up then 'gift' else p_payment_method end, case when paid_up then 'paid' else 'unpaid' end, 'website', p_ref,
    promo ->> 'code', (promo ->> 'id')::uuid, promo ->> 'kind', disc,
    case when gift_part > 0 then (card ->> 'id')::uuid end, case when gift_part > 0 then card ->> 'code_end' end, gift_part, gift_part > 0
  )
  returning * into o;
  perform set_config('curvana.placing_order', 'off', true);
  if gift_part > 0 then
    perform public.gift_move((card ->> 'id')::uuid, -gift_part, o.id, o.order_number);
  end if;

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
    'gift_used',      o.gift_used,
    'gift_code_end',  o.gift_code_end,
    'payment_status', o.payment_status,
    'customer_name',  o.customer_name,
    'city',           o.city,
    'district',       o.district
  );
end;
$$;

revoke all on function public.place_order(jsonb, jsonb, text, text, text, uuid, text, text) from public;
grant execute on function public.place_order(jsonb, jsonb, text, text, text, uuid, text, text) to anon, authenticated;


-- ---------------------------------------------------------------------
-- 6. When an order changes
-- ---------------------------------------------------------------------
-- 6a. An order paid with a gift card (runs before the change is saved).
--     (Named so it runs after orders_before_update.)
create or replace function public.orders_gift_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  live boolean := new.status <> 'cancelled' and new.payment_status <> 'refunded';
  g    public.gift_cards%rowtype;
begin
  -- set by the database only
  new.gift          := old.gift;
  new.gift_card_id  := old.gift_card_id;
  new.gift_code_end := old.gift_code_end;
  new.gift_used     := old.gift_used;
  new.gift_held     := old.gift_held;
  if old.gift_card_id is null or old.gift_used = 0 then
    return new;
  end if;

  if old.gift_held and not live then
    -- cancelled or refunded: back on the card
    perform public.gift_move(old.gift_card_id, old.gift_used, old.id, old.order_number);
    new.gift_held := false;
  elsif not old.gift_held and live then
    -- opened again: off the card again, if it's still there
    select * into g from public.gift_cards where id = old.gift_card_id for update;
    if g.id is null or not g.active or not g.order_paid or g.balance < old.gift_used then
      raise exception 'This order used % from gift card …%, which went back on the card when it was cancelled. The card %, so the order can''t be opened again. Make a new order instead.',
        public.activity_lkr(old.gift_used), old.gift_code_end,
        case when g.id is null or not g.active or not g.order_paid then 'isn''t active now' else 'now has only ' || public.activity_lkr(g.balance) end
        using errcode = 'CUGFT';
    end if;
    perform public.gift_move(old.gift_card_id, -old.gift_used, old.id, old.order_number);
    new.gift_held := true;
  elsif live and new.total is not null and new.total < old.gift_used then
    -- the total was lowered below what the card paid: the rest goes back
    perform public.gift_move(old.gift_card_id, old.gift_used - new.total, old.id, old.order_number);
    new.gift_used := new.total;
  end if;
  return new;
end;
$$;
revoke all on function public.orders_gift_payment() from public, anon, authenticated;
drop trigger if exists orders_gift_payment on public.orders;
create trigger orders_gift_payment
  before update on public.orders
  for each row execute function public.orders_gift_payment();

-- 6b. An order that bought a gift card (runs after the change is saved):
--     Paid makes the card (once); not paid any more stops it.
create or replace function public.orders_gift_issue()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  paid boolean := new.payment_status = 'paid' and new.status <> 'cancelled';
  card uuid;
  send date;
begin
  if new.gift is null or paid = (old.payment_status = 'paid' and old.status <> 'cancelled') then
    return null;
  end if;
  update public.gift_cards set order_paid = paid where order_id = new.id returning id into card;
  if paid and card is null then
    send := (new.gift ->> 'send_on')::date;
    insert into public.gift_cards (code, amount, balance, expires_on, recipient_name, recipient_email, sender_name, message,
                                   send_on, buyer_name, buyer_email, order_id, order_number)
    values (public.gift_new_code(), new.subtotal, new.subtotal,
            (greatest(public.shop_today(), coalesce(send, public.shop_today())) + interval '1 year')::date,
            new.gift ->> 'recipient_name', new.gift ->> 'recipient_email', new.gift ->> 'sender_name', coalesce(new.gift ->> 'message', ''),
            send, new.customer_name, new.customer_email, new.id, new.order_number)
    returning id into card;
  end if;
  if paid then
    perform public.notify_post(jsonb_build_object('action', 'gift-cards', 'gift_card_id', card));
  end if;
  return null;
end;
$$;
revoke all on function public.orders_gift_issue() from public, anon, authenticated;
drop trigger if exists orders_gift_issue on public.orders;
create trigger orders_gift_issue
  after update on public.orders
  for each row execute function public.orders_gift_issue();


-- ---------------------------------------------------------------------
-- 7a. For owners (Dashboard → Discounts → Gift cards). Each one checks
--     for an owner itself.
-- ---------------------------------------------------------------------
create or replace function public.gift_card_row(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$ select to_jsonb(g) - 'code' - 'email_tries' from public.gift_cards g where g.id = p_id; $$;
revoke all on function public.gift_card_row(uuid) from public, anon, authenticated;

-- p: {amount, expires_on, recipient_name, recipient_email, sender_name,
-- message, send_on, note, active}. p_id empty = a new card. The amount
-- and the code can't be changed afterwards; neither can the balance.
create or replace function public.gift_card_save(p_id uuid, p jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  g    public.gift_cards%rowtype;
  mail text := nullif(lower(trim(coalesce(p ->> 'recipient_email', ''))), '');
  send date;
  exp_ date;
  amt  integer;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only an owner can change gift cards.' using errcode = '42501';
  end if;
  begin
    send := nullif(p ->> 'send_on', '')::date;
    exp_ := nullif(p ->> 'expires_on', '')::date;
  exception when others then
    raise exception 'One of the dates isn''t right.' using errcode = 'CUGFT', hint = 'expires_on';
  end;
  if mail is not null and (char_length(mail) > 254 or mail !~ '^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$') then
    raise exception 'That email address doesn''t look right.' using errcode = 'CUGFT', hint = 'recipient_email';
  end if;
  if char_length(coalesce(p ->> 'message', '')) > 300 or char_length(coalesce(p ->> 'note', '')) > 200
     or char_length(coalesce(p ->> 'recipient_name', '')) > 80 or char_length(coalesce(p ->> 'sender_name', '')) > 80 then
    raise exception 'One of the texts is too long.' using errcode = 'CUGFT', hint = 'message';
  end if;

  if p_id is null then
    if coalesce(p ->> 'amount', '') !~ '^[0-9]{1,7}$' or (p ->> 'amount')::integer not between 1 and 1000000 then
      raise exception 'Type the amount in rupees, e.g. 5000.' using errcode = 'CUGFT', hint = 'amount';
    end if;
    amt := (p ->> 'amount')::integer;
    exp_ := coalesce(exp_, (greatest(public.shop_today(), coalesce(send, public.shop_today())) + interval '1 year')::date);
    if exp_ < public.shop_today() then
      raise exception 'The expiry date has already passed.' using errcode = 'CUGFT', hint = 'expires_on';
    end if;
    insert into public.gift_cards (code, amount, balance, expires_on, recipient_name, recipient_email, sender_name, message, send_on, note)
    values (public.gift_new_code(), amt, amt, exp_, trim(coalesce(p ->> 'recipient_name', '')), mail,
            coalesce(nullif(trim(coalesce(p ->> 'sender_name', '')), ''), 'Curvana & Co'), trim(coalesce(p ->> 'message', '')), send, trim(coalesce(p ->> 'note', '')))
    returning * into g;
    if mail is not null then
      perform public.notify_post(jsonb_build_object('action', 'gift-cards', 'gift_card_id', g.id));
    end if;
    -- the full code, this once, for whoever made the card
    return public.gift_card_row(g.id) || jsonb_build_object('code', g.code);
  end if;

  select * into g from public.gift_cards where id = p_id for update;
  if not found then
    raise exception 'That gift card doesn''t exist any more.' using errcode = 'CUGFT';
  end if;
  if exp_ is null then
    raise exception 'Choose the last day the card works.' using errcode = 'CUGFT', hint = 'expires_on';
  end if;
  update public.gift_cards set
    expires_on      = exp_,
    recipient_name  = trim(coalesce(p ->> 'recipient_name', '')),
    recipient_email = mail,
    sender_name     = trim(coalesce(p ->> 'sender_name', '')),
    message         = trim(coalesce(p ->> 'message', '')),
    send_on         = send,
    note            = trim(coalesce(p ->> 'note', '')),
    active          = coalesce((p ->> 'active')::boolean, active),
    email_tries     = case when mail is distinct from g.recipient_email then 0 else email_tries end,
    email_problem   = case when mail is distinct from g.recipient_email then '' else email_problem end
  where id = p_id;
  if g.emailed_at is null and mail is not null then
    perform public.notify_post(jsonb_build_object('action', 'gift-cards', 'gift_card_id', g.id));
  end if;
  return public.gift_card_row(p_id);
end;
$$;

-- the list's On switch
create or replace function public.gift_card_active(p_id uuid, p_on boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only an owner can change gift cards.' using errcode = '42501';
  end if;
  update public.gift_cards set active = coalesce(p_on, false) where id = p_id;
  if not found then
    raise exception 'That gift card doesn''t exist any more.' using errcode = 'CUGFT';
  end if;
  return public.gift_card_row(p_id);
end;
$$;

-- one full code; every look is in the activity log
create or replace function public.gift_card_code(p_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  g public.gift_cards%rowtype;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only an owner can see a gift card''s code.' using errcode = '42501';
  end if;
  select * into g from public.gift_cards where id = p_id;
  if not found then
    raise exception 'That gift card doesn''t exist any more.' using errcode = 'CUGFT';
  end if;
  perform public.activity_add('discount', 'viewed', g.id::text, 'Gift card …' || g.code_end, 'Looked at the full code of gift card …' || g.code_end);
  return g.code;
end;
$$;

-- "Email it again" to the person it's for (now, whatever the send date)
create or replace function public.gift_card_resend(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  g public.gift_cards%rowtype;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only an owner can send gift cards.' using errcode = '42501';
  end if;
  select * into g from public.gift_cards where id = p_id for update;
  if not found or g.recipient_email is null then
    raise exception 'This gift card has no email address to send to.' using errcode = 'CUGFT', hint = 'recipient_email';
  end if;
  if not g.active or not g.order_paid or g.balance = 0 or g.expires_on < public.shop_today() then
    raise exception 'This gift card doesn''t work at the moment, so it can''t be emailed.' using errcode = 'CUGFT';
  end if;
  update public.gift_cards set emailed_at = null, send_on = least(send_on, public.shop_today() - 1), email_tries = 0, email_problem = '' where id = p_id;
  perform public.activity_add('discount', 'emailed', g.id::text, 'Gift card …' || g.code_end, 'Sent gift card …' || g.code_end || ' again to ' || g.recipient_email);
  perform public.notify_post(jsonb_build_object('action', 'gift-cards', 'gift_card_id', g.id));
  return public.gift_card_row(p_id);
end;
$$;

revoke all on function public.gift_card_save(uuid, jsonb), public.gift_card_active(uuid, boolean),
  public.gift_card_code(uuid), public.gift_card_resend(uuid) from public, anon;
grant execute on function public.gift_card_save(uuid, jsonb), public.gift_card_active(uuid, boolean),
  public.gift_card_code(uuid), public.gift_card_resend(uuid) to authenticated;


-- ---------------------------------------------------------------------
-- 7b. For the "notify" function only (service_role): the emails to send
--     now, and "I'm sending this one" (true for the first caller only, so
--     nobody gets the same email twice).
--     The buyer's copy goes as soon as the order is paid. The card itself
--     goes straight away, or from 8 am (Sri Lanka) on the chosen day.
-- ---------------------------------------------------------------------
create or replace function public.gift_cards_to_email(p_id uuid default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]'::jsonb)
    from (
      select g.id, g.code, g.code_end, g.amount, g.balance, g.expires_on, g.recipient_name, g.recipient_email, g.sender_name,
             g.message, g.send_on, g.buyer_name, g.buyer_email, g.order_number, g.created_at,
             (g.buyer_email is not null and g.buyer_emailed_at is null) as to_buyer,
             (g.recipient_email is not null and g.emailed_at is null and g.email_problem <> 'unsubscribed'
               and (g.send_on is null or now() >= ((g.send_on + time '08:00') at time zone 'Asia/Colombo'))) as to_recipient,
             exists (select 1 from public.email_suppressions e where lower(e.email) = lower(g.recipient_email)) as unsubscribed
        from public.gift_cards g
       where (p_id is null or g.id = p_id)
         and g.active and g.order_paid and g.balance > 0 and g.expires_on >= public.shop_today()
         and g.email_tries < 24
         and (g.emailed_at is null or g.buyer_emailed_at is null)
    ) x
   where x.to_buyer or x.to_recipient;
$$;

-- p_who: 'buyer' or 'recipient'. p_problem: it didn't go (try again at the
-- next hourly check, 24 times at most; 'unsubscribed' isn't tried again)
create or replace function public.gift_card_emailed(p_id uuid, p_who text, p_problem text default null)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_problem is not null then
    update public.gift_cards set
      emailed_at       = case when p_who = 'recipient' then null else emailed_at end,
      buyer_emailed_at = case when p_who = 'buyer' then null else buyer_emailed_at end,
      email_tries      = email_tries + 1,
      email_problem    = left(p_problem, 200)
    where id = p_id;
  elsif p_who = 'recipient' then
    update public.gift_cards set emailed_at = now(), email_problem = '' where id = p_id and emailed_at is null;
  elsif p_who = 'buyer' then
    update public.gift_cards set buyer_emailed_at = now() where id = p_id and buyer_emailed_at is null;
  else
    return false;
  end if;
  return found;
end;
$$;
revoke all on function public.gift_cards_to_email(uuid) from public, anon, authenticated;
revoke all on function public.gift_card_emailed(uuid, text, text) from public, anon, authenticated;
grant execute on function public.gift_cards_to_email(uuid) to service_role;
grant execute on function public.gift_card_emailed(uuid, text, text) to service_role;


-- ---------------------------------------------------------------------
-- 8a. get_order_receipt() — the order page: as in 15, plus the gift card
--     (never a code, nor the other person's email or message)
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
    'gift_used',        o.gift_used,
    'gift_code_end',    o.gift_code_end,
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
  ) || case when o.gift is null then '{}'::jsonb else jsonb_build_object('gift', jsonb_build_object(
    'amount',           o.subtotal,
    'recipient_name',   o.gift ->> 'recipient_name',
    'send_on',          o.gift ->> 'send_on',
    'emailed',          exists (select 1 from public.gift_cards g where g.order_id = o.id and g.emailed_at is not null))) end
  from public.orders o
  where o.public_token = p_token
    and o.created_at > now() - interval '90 days';
$$;
revoke all on function public.get_order_receipt(uuid) from public;
grant execute on function public.get_order_receipt(uuid) to anon, authenticated;


-- ---------------------------------------------------------------------
-- 8b. The activity log (never a full code)
-- ---------------------------------------------------------------------
create or replace function public.gift_cards_log_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  nm      text := 'gift card …' || new.code_end;
  num     text := coalesce(nullif(current_setting('curvana.gift_order', true), ''), '');
  bits    text[] := '{}';
  changed text[];
begin
  if tg_op = 'INSERT' then
    perform public.activity_add('discount', 'created', new.id::text, 'Gift card …' || new.code_end,
      case when new.order_number <> '' then 'Order ' || new.order_number || ' paid: made ' else 'Made ' end || nm || ' (' || public.activity_lkr(new.amount) || ')'
        || case when new.recipient_name <> '' then ' for ' || new.recipient_name else '' end
        || case when new.order_number = '' then ', by hand' else '' end);
    return null;
  end if;
  if new.balance <> old.balance then
    bits := bits || (case when new.balance < old.balance then public.activity_lkr(old.balance - new.balance) || ' used'
                          else public.activity_lkr(new.balance - old.balance) || ' put back' end
      || case when num <> '' then ' (order ' || num || ')' else '' end || ', ' || public.activity_lkr(new.balance) || ' left');
  end if;
  if new.active <> old.active then
    bits := bits || (case when new.active then 'switched on' else 'switched off' end)::text;
  end if;
  if new.order_paid <> old.order_paid then
    bits := bits || (case when new.order_paid then 'works again: order ' || new.order_number || ' is paid'
      else 'stopped: order ' || new.order_number || ' isn''t paid any more'
        || case when old.balance < old.amount then ' (' || public.activity_lkr(old.amount - old.balance) || ' of it was already used)' else '' end end);
  end if;
  if new.expires_on <> old.expires_on then
    bits := bits || ('expiry ' || to_char(old.expires_on, 'FMDD Mon YYYY') || ' → ' || to_char(new.expires_on, 'FMDD Mon YYYY'));
  end if;
  changed := public.activity_changed(to_jsonb(old), to_jsonb(new), array['updated_at', 'balance', 'active', 'order_paid', 'expires_on',
    'emailed_at', 'buyer_emailed_at', 'email_tries', 'email_problem']);
  -- "Email it again" moves the send date itself: it has its own line in the log
  if old.emailed_at is not null and new.emailed_at is null then
    changed := array_remove(changed, 'send_on');
  end if;
  if array_length(changed, 1) > 0 then
    bits := bits || ('changed ' || public.activity_words(changed));
  end if;
  if array_length(bits, 1) > 0 then
    perform public.activity_add('discount', case when new.balance <> old.balance then 'balance' else 'edited' end, new.id::text,
      'Gift card …' || new.code_end, 'G' || substr(nm, 2) || ': ' || array_to_string(bits, '; '),
      jsonb_build_object('balance', jsonb_build_array(old.balance, new.balance)));
  end if;
  return null;
end;
$$;
revoke all on function public.gift_cards_log_activity() from public, anon, authenticated;
drop trigger if exists gift_cards_log_activity on public.gift_cards;
create trigger gift_cards_log_activity
  after insert or update on public.gift_cards
  for each row execute function public.gift_cards_log_activity();

-- the order's own line in the log leaves the gift columns out (the card has its own)
do $$
declare
  def text := pg_get_functiondef('public.orders_log_activity()'::regprocedure);
begin
  if position('gift_held' in def) = 0 then
    if position('''stock_deducted'', ''status'', ''payment_status''' in def) = 0 then
      raise exception 'Couldn''t update orders_log_activity() (it has been changed since 17).';
    end if;
    execute replace(def, '''stock_deducted'', ''status'', ''payment_status''', '''stock_deducted'', ''status'', ''payment_status'', ''gift_held'', ''gift_used''');
  end if;
end;
$$;

-- the words for the new settings (the rest as in 22)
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
           when 'related_ids' then 'related products'
           when 'whatsapp'    then 'WhatsApp number'
           when 'whatsapp_templates' then 'WhatsApp messages'
           when 'customer_accounts'  then 'customer accounts'
           when 'gift_cards_on' then 'gift cards on sale'
           when 'gift_min'    then 'smallest gift card'
           when 'gift_max'    then 'largest gift card'
           when 'send_on'     then 'send date'
           else replace(k, '_', ' ') end, ', ' order by k)
    from unnest(keys) k;
$$;
revoke all on function public.activity_words(text[]) from public, anon, authenticated;

notify pgrst, 'reload schema';


-- =====================================================================
-- CHECK: one row, every column true.
-- =====================================================================
select
  (select count(*) = 3 from information_schema.columns where table_schema = 'public' and table_name = 'site_settings'
      and column_name in ('gift_cards_on', 'gift_min', 'gift_max'))                          as settings_ready,
  (select bool_and(relrowsecurity) from pg_class
    where oid in ('public.gift_cards'::regclass, 'public.gift_card_uses'::regclass, 'public.gift_attempts'::regclass)) as row_security_on,
  not exists (select 1 from information_schema.columns c where c.table_schema = 'public'
      and c.table_name in ('gift_cards', 'gift_card_uses', 'gift_attempts')
      and has_column_privilege('anon', ('public.' || c.table_name)::regclass, c.column_name, 'select'))   as visitors_cant_see_cards,
  not has_column_privilege('authenticated', 'public.gift_cards', 'code', 'select')
    and (select count(*) = 2 from pg_policies where schemaname = 'public' and tablename in ('gift_cards', 'gift_card_uses')
          and cmd = 'SELECT' and qual like '%is_admin%')                                      as only_owners_see_cards_without_codes,
  not exists (select 1 from information_schema.columns c, unnest(array['anon', 'authenticated']) r, unnest(array['insert', 'update']) a
      where c.table_schema = 'public' and c.table_name in ('gift_cards', 'gift_card_uses', 'gift_attempts')
        and has_column_privilege(r, ('public.' || c.table_name)::regclass, c.column_name, a))
    and not has_table_privilege('authenticated', 'public.gift_cards', 'delete')              as nobody_writes_cards_directly,
  not exists (select 1 from unnest(array['gift', 'gift_card_id', 'gift_code_end', 'gift_used', 'gift_held']) c,
      unnest(array['anon', 'authenticated']) r, unnest(array['insert', 'update']) a
      where has_column_privilege(r, 'public.orders', c, a))                                    as order_gift_amounts_locked,
  not has_function_privilege('anon', 'public.gift_move(uuid, integer, uuid, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.gift_move(uuid, integer, uuid, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.gift_try(text, boolean)', 'execute')
    and not has_function_privilege('authenticated', 'public.gift_cards_to_email(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.gift_card_code(uuid)', 'execute')          as inner_functions_private,
  has_function_privilege('anon', 'public.check_gift_card(text)', 'execute')
    and has_function_privilege('anon', 'public.place_gift_order(jsonb, jsonb, text, uuid)', 'execute')
    and has_function_privilege('anon', 'public.place_order(jsonb, jsonb, text, text, text, uuid, text, text)', 'execute') as guests_can_buy_and_use,
  (select count(*) = 1 and bool_and(prosrc like '%gift_try%' and prosrc like '%promo_quote%' and prosrc like '%size_labels_on()%')
     from pg_proc where proname = 'place_order' and pronamespace = 'public'::regnamespace)    as one_place_order_with_gift_cards,
  (select count(*) = 2 from pg_trigger where tgrelid = 'public.orders'::regclass
      and tgname in ('orders_gift_payment', 'orders_gift_issue'))                             as paid_and_cancelled_handled,
  exists (select 1 from pg_trigger where tgrelid = 'public.gift_cards'::regclass and tgname = 'gift_cards_log_activity') as changes_recorded,
  public.gift_new_code() ~ '^CURV-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$'                    as codes_work;
