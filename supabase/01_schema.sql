-- =====================================================================
-- Curvana & Co — database schema (STEP 2 of 7: database only)
--
-- Paste this whole file into Supabase → SQL Editor → New query → Run.
-- It is written for a NEW project, and is also safe to run again: it only
-- creates things that don't exist yet and replaces functions/policies with
-- the same names. It never deletes data. (One exception, only for a database
-- made with an earlier version of this file: the old orders.admin_note
-- column is removed AFTER its notes are copied to order_admin_notes.)
--
-- After this, run 02_seed.sql to copy in the current products and settings.
--
-- Security model in one paragraph:
--   * Row Level Security (RLS) is ON for every table. With RLS on, a table
--     returns/changes NOTHING unless a policy below allows it.
--   * On top of that, the website's two roles ("anon" = visitors who are not
--     logged in, "authenticated" = logged-in users) only get the table and
--     column permissions they need (the GRANT lines). So even a wrong policy
--     can't let a customer write to a column they were never granted.
--   * Admin = having a row in public.admins. Nobody can add that row through
--     the website or the API; only you, in the SQL Editor (see README).
--   * The SQL Editor and the service_role key bypass all of this. Never put
--     the service_role key in any website file.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 0. Shared helper: keep updated_at current on every UPDATE
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;


-- =====================================================================
-- 1. TABLES
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1a. profiles — one row per user, id = auth.users.id.
--     Created automatically by a trigger when someone signs up (1g).
--     There is deliberately NO "is_admin" column here: admin status lives
--     only in public.admins, which users cannot write to.
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text check (char_length(full_name) <= 120),
  phone       text check (char_length(phone) <= 30),
  address     text check (char_length(address) <= 500),
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 1b. admins — being in this table = being an admin. Just the user id.
-- ---------------------------------------------------------------------
create table if not exists public.admins (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 1c. products — every field from data/products/*.json.
--     JSON file field          →  column
--     (file name)              →  slug          e.g. "wrap-midi" (product.html?id=wrap-midi)
--     basic.name               →  name
--     basic.category           →  category
--     basic.colour             →  colour
--     basic.price              →  price         whole rupees; NULL = "Price on request"
--     basic.isNew              →  is_new
--     basic.description        →  description
--     basic.order              →  position      1 = first; NULL = after the numbered ones
--     sizing.sizes             →  sizes         sizes in stock, e.g. {L,XL,2XL}
--     sizing.measurements      →  measurements  [{"name":"Bust","L":"44",...}, ...]
--     fabricCare.fabric/care   →  fabric, care
--     model.height/wearing     →  model_height, model_size
--     photos                   →  photos        [{"src":"...","alt":"..."}, ...] first = main photo
--     (new)                    →  published     false = hidden from the shop
-- ---------------------------------------------------------------------
create table if not exists public.products (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null unique
                  check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),          -- lowercase-with-dashes, used in links
  name          text not null check (char_length(trim(name)) between 1 and 120),
  category      text not null
                  check (category in ('Dresses', 'Shirts', 'Tops', 'Co-ords')),  -- see README: to add a category, change this list
  colour        text not null default '' check (char_length(colour) <= 60),
  price         integer check (price >= 0),                         -- NULL = "Price on request"
  sizes         text[] not null default array['L','XL','2XL','3XL','4XL']
                  check (sizes <@ array['L','XL','2XL','3XL','4XL']), -- only our real sizes; empty = sold out
  description   text not null default '',
  fabric        text not null default '',
  care          text not null default '',
  model_height  text not null default '',                           -- e.g. 5'5"
  model_size    text not null default ''
                  check (model_size in ('', 'L', 'XL', '2XL', '3XL', '4XL')),
  measurements  jsonb not null default '[]'::jsonb
                  check (jsonb_typeof(measurements) = 'array'),
  is_new        boolean not null default false,
  position      integer check (position >= 1),
  photos        jsonb not null default '[]'::jsonb
                  check (jsonb_typeof(photos) = 'array'),
  published     boolean not null default false,                     -- new products start hidden until ready
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- Shop order: position first (empty last), then name — same as build-products.js
create index if not exists products_shop_order_idx
  on public.products (published, position nulls last, name);

drop trigger if exists products_set_updated_at on public.products;
create trigger products_set_updated_at
  before update on public.products
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- 1d. site_settings — exactly ONE row holding what's in data/site.json.
--     The "id boolean ... check (id)" trick means the only possible id is
--     TRUE, so a second row can never be created.
--     Photo columns hold {"src": "...", "alt": "...", "stock": true/false}.
-- ---------------------------------------------------------------------
create table if not exists public.site_settings (
  id                  boolean primary key default true check (id),
  whatsapp            text not null default '',   -- as typed, e.g. 070 369 9555
  email               text not null default '',
  instagram           text not null default '',   -- username without @
  delivery_charge     text not null default '',
  delivery_time       text not null default '',
  exchange_policy     text not null default '',
  story_heading       text not null default '',
  story_text          text not null default '',
  story_vision        text not null default '',   -- optional quote
  hero_image          jsonb not null default '{}'::jsonb,
  plus_image          jsonb not null default '{}'::jsonb,
  plus_detail_image   jsonb not null default '{}'::jsonb,
  delivery_image      jsonb not null default '{}'::jsonb,
  story_image         jsonb not null default '{}'::jsonb,
  story_detail_image  jsonb not null default '{}'::jsonb,
  instagram_photos    jsonb not null default '[]'::jsonb check (jsonb_typeof(instagram_photos) = 'array'),
  size_guide          jsonb not null default '[]'::jsonb check (jsonb_typeof(size_guide) = 'array'),  -- [{"size":"L","bust":"","waist":"","hip":""}, ...]
  updated_at          timestamptz not null default now()
);

drop trigger if exists site_settings_set_updated_at on public.site_settings;
create trigger site_settings_set_updated_at
  before update on public.site_settings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- 1e. wishlists — one row per (user, product); the pair is unique.
-- ---------------------------------------------------------------------
create table if not exists public.wishlists (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  product_id  uuid not null references public.products (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, product_id)
);

create index if not exists wishlists_product_idx on public.wishlists (product_id);

-- ---------------------------------------------------------------------
-- 1f. orders
--     order_number: short number for customers, CUR-0001, CUR-0002 …
--                   (after CUR-9999 it simply continues CUR-10000).
--     items:        [{"product_id","slug","name","colour","size","price","qty"}]
--                   The browser only needs to send product_id, size and qty;
--                   the trigger below fills in name/colour/price FROM THE
--                   PRODUCTS TABLE, so a customer can't change a price.
--     total:        sum of price × qty; NULL if any item is "price on request".
--     user_id:      kept as NULL if the customer later deletes their account,
--                   so your order history isn't lost.
--     customer_message: optional note FROM YOU TO THE CUSTOMER (e.g. "Ships
--                   Monday"). The customer sees it on their order; only
--                   admins can write it. Private notes go in
--                   order_admin_notes (1f-2), which customers can't see.
-- ---------------------------------------------------------------------
create sequence if not exists public.order_number_seq;

create table if not exists public.orders (
  id                uuid primary key default gen_random_uuid(),
  order_number      text not null unique,
  user_id           uuid default auth.uid() references auth.users (id) on delete set null,
  items             jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) > 0),
  total             integer check (total >= 0),
  customer_name     text not null check (char_length(trim(customer_name)) between 1 and 120),
  customer_phone    text not null check (char_length(trim(customer_phone)) between 7 and 30),
  customer_address  text not null check (char_length(trim(customer_address)) between 5 and 500),
  status            text not null default 'requested'
                      check (status in ('requested', 'confirmed', 'shipped', 'delivered', 'cancelled')),
  customer_message  text not null default '' check (char_length(customer_message) <= 2000),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- For a database made with an earlier version of this file (which had
-- no customer_message): add the column. Does nothing if it's already there.
alter table public.orders
  add column if not exists customer_message text not null default ''
  check (char_length(customer_message) <= 2000);

create index if not exists orders_user_idx    on public.orders (user_id, created_at desc);
create index if not exists orders_status_idx  on public.orders (status, created_at desc);


-- ---------------------------------------------------------------------
-- 1f-2. order_admin_notes — PRIVATE notes on an order, admins only.
--     Kept in a separate table because Postgres security rules work per
--     row, not per column: anyone who may read an order row would also
--     see a note column on it. Customers can't read this table at all.
--     One note per order; deleted with the order.
-- ---------------------------------------------------------------------
create table if not exists public.order_admin_notes (
  order_id    uuid primary key references public.orders (id) on delete cascade,
  note        text not null default '' check (char_length(note) <= 2000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

drop trigger if exists order_admin_notes_set_updated_at on public.order_admin_notes;
create trigger order_admin_notes_set_updated_at
  before update on public.order_admin_notes
  for each row execute function public.set_updated_at();

-- Upgrade from an earlier version of this file, which kept the note in
-- orders.admin_note (where customers could read it): copy every non-empty
-- note into order_admin_notes, then remove the old column. After the first
-- run the column is gone, so this does nothing.
do $$
begin
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'orders' and column_name = 'admin_note'
  ) then
    insert into public.order_admin_notes (order_id, note)
    select id, admin_note from public.orders where admin_note <> ''
    on conflict (order_id) do nothing;

    alter table public.orders drop column admin_note;
  end if;
end;
$$;

-- Before a new order is saved: check who it's for, rebuild the items from
-- the real product data, work out the total, and give it a number. Runs as the table owner (security definer) so it can
-- use the number sequence; customers get no direct access to the sequence.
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
  -- Customers: only for themselves, always starting as "requested", and
  -- they can't write the message-to-customer (that's yours to write).
  -- (The policy in 3f enforces this too; checking here first gives a clear
  -- message and avoids using up an order number on a rejected order.)
  if not public.is_admin() then
    if new.user_id is distinct from auth.uid() then
      raise exception 'You can only place orders for your own account.';
    end if;
    if new.status is distinct from 'requested' then
      raise exception 'New orders start as "requested".';
    end if;
    new.customer_message := '';
  end if;

  if jsonb_typeof(new.items) is distinct from 'array' or jsonb_array_length(new.items) = 0 then
    raise exception 'An order needs at least one item.';
  end if;
  if jsonb_array_length(new.items) > 20 then
    raise exception 'An order can have at most 20 items.';
  end if;

  for item in select value from jsonb_array_elements(new.items) loop
    select * into p
      from public.products
     where id = (item ->> 'product_id')::uuid
       and published;
    if not found then
      raise exception 'Product % is not available.', item ->> 'product_id';
    end if;

    item_size := item ->> 'size';
    if item_size is null or not (item_size = any (p.sizes)) then
      raise exception 'Size % of % is not in stock.', coalesce(item_size, '(none)'), p.name;
    end if;

    item_qty := coalesce((item ->> 'qty')::integer, 1);
    if item_qty < 1 or item_qty > 10 then
      raise exception 'Quantity must be between 1 and 10.';
    end if;

    clean := clean || jsonb_build_array(jsonb_build_object(
      'product_id', p.id,
      'slug',       p.slug,
      'name',       p.name,
      'colour',     p.colour,
      'size',       item_size,
      'price',      p.price,          -- price at the time of the order (NULL = on request)
      'qty',        item_qty
    ));

    if p.price is null then
      unknown := true;
    else
      sum_total := sum_total + p.price * item_qty;
    end if;
  end loop;

  new.items := clean;
  new.total := case when unknown then null else sum_total end;

  -- Taken last, after every check, so rejected orders don't skip numbers.
  -- (A number can still be skipped very rarely, e.g. if a name or phone is
  -- too long; that's harmless.)
  n := nextval('public.order_number_seq');
  new.order_number := 'CUR-' || lpad(n::text, greatest(4, char_length(n::text)), '0');

  new.created_at := now();
  new.updated_at := now();
  return new;
end;
$$;

-- (the trigger itself is created after is_admin() exists, in section 2)

drop trigger if exists orders_set_updated_at on public.orders;
create trigger orders_set_updated_at
  before update on public.orders
  for each row execute function public.set_updated_at();


-- ---------------------------------------------------------------------
-- 1g. Auto-create a profile when someone signs up.
--     Copies full_name and phone if the sign-up form sent them as
--     user metadata (options.data in supabase.auth.signUp).
-- ---------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, phone)
  values (
    new.id,
    left(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), 120),
    left(nullif(trim(new.raw_user_meta_data ->> 'phone'), ''), 30)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Users who signed up before this trigger existed also get a profile
insert into public.profiles (id)
select id from auth.users
on conflict (id) do nothing;


-- =====================================================================
-- 2. is_admin() — true if the logged-in user is in public.admins.
--    security definer: it can read admins even though users can't.
--    search_path = '': nobody can trick it with a look-alike table.
--    The website can also call it (supabase.rpc('is_admin')) to decide
--    whether to show the dashboard; the database still checks every action.
-- =====================================================================
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.admins where user_id = (select auth.uid())
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- Only the triggers may run these (not callable from the website)
revoke all on function public.handle_new_user()       from public, anon, authenticated;
revoke all on function public.orders_before_insert()  from public, anon, authenticated;

drop trigger if exists orders_before_insert on public.orders;
create trigger orders_before_insert
  before insert on public.orders
  for each row execute function public.orders_before_insert();


-- =====================================================================
-- 3. ROW LEVEL SECURITY + PERMISSIONS
--    Pattern for each table:
--      a) turn RLS on
--      b) remove Supabase's default "everything" grants, then grant back
--         only what the website needs (table- or column-level)
--      c) policies decide WHICH ROWS each person may see/change
--    (select auth.uid()) / (select public.is_admin()) are wrapped in
--    "select" so Postgres works them out once per query, not per row.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 3a. products — everyone reads published ones; admins do everything.
-- ---------------------------------------------------------------------
alter table public.products enable row level security;

revoke all on table public.products from anon, authenticated;
grant select on table public.products to anon, authenticated;
grant insert, update, delete on table public.products to authenticated;   -- policies limit this to admins

drop policy if exists "products: read published (admins read all)" on public.products;
create policy "products: read published (admins read all)"
  on public.products for select
  to anon, authenticated
  using (published or (select public.is_admin()));

drop policy if exists "products: admins insert" on public.products;
create policy "products: admins insert"
  on public.products for insert
  to authenticated
  with check ((select public.is_admin()));

drop policy if exists "products: admins update" on public.products;
create policy "products: admins update"
  on public.products for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "products: admins delete" on public.products;
create policy "products: admins delete"
  on public.products for delete
  to authenticated
  using ((select public.is_admin()));

-- ---------------------------------------------------------------------
-- 3b. site_settings — everyone reads; admins edit. Nobody can delete it.
-- ---------------------------------------------------------------------
alter table public.site_settings enable row level security;

revoke all on table public.site_settings from anon, authenticated;
grant select on table public.site_settings to anon, authenticated;
grant insert, update on table public.site_settings to authenticated;      -- policies limit this to admins

drop policy if exists "site_settings: anyone reads" on public.site_settings;
create policy "site_settings: anyone reads"
  on public.site_settings for select
  to anon, authenticated
  using (true);

drop policy if exists "site_settings: admins insert" on public.site_settings;
create policy "site_settings: admins insert"
  on public.site_settings for insert
  to authenticated
  with check ((select public.is_admin()));

drop policy if exists "site_settings: admins update" on public.site_settings;
create policy "site_settings: admins update"
  on public.site_settings for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- ---------------------------------------------------------------------
-- 3c. profiles — you read/update only your own; admins read all.
--     Users may only ever change full_name, phone and address (column
--     grant), so they can't change their id or anything else.
--     Rows are created by the sign-up trigger, so no insert permission.
-- ---------------------------------------------------------------------
alter table public.profiles enable row level security;

revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;
grant update (full_name, phone, address) on table public.profiles to authenticated;

drop policy if exists "profiles: read own (admins read all)" on public.profiles;
create policy "profiles: read own (admins read all)"
  on public.profiles for select
  to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists "profiles: update own" on public.profiles;
create policy "profiles: update own"
  on public.profiles for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- ---------------------------------------------------------------------
-- 3d. admins — only admins can see the list. NO insert/update/delete
--     policies and no write grants: nobody can add, change or remove an
--     admin through the website or API, including admins themselves.
--     Manage admins in the SQL Editor (see README).
-- ---------------------------------------------------------------------
alter table public.admins enable row level security;

revoke all on table public.admins from anon, authenticated;
grant select on table public.admins to authenticated;

drop policy if exists "admins: admins read" on public.admins;
create policy "admins: admins read"
  on public.admins for select
  to authenticated
  using ((select public.is_admin()));

-- ---------------------------------------------------------------------
-- 3e. wishlists — you read, add and remove only your own rows.
--     (No update: to "change" a wishlist you add or remove rows.)
-- ---------------------------------------------------------------------
alter table public.wishlists enable row level security;

revoke all on table public.wishlists from anon, authenticated;
grant select, insert, delete on table public.wishlists to authenticated;

drop policy if exists "wishlists: read own" on public.wishlists;
create policy "wishlists: read own"
  on public.wishlists for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "wishlists: add own" on public.wishlists;
create policy "wishlists: add own"
  on public.wishlists for insert
  to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "wishlists: remove own" on public.wishlists;
create policy "wishlists: remove own"
  on public.wishlists for delete
  to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------
-- 3f. orders
--     Customers: create orders only for themselves, starting as
--                "requested"; read only their own; can't update or delete.
--     Admins:    read and update all orders (status, message to customer,
--                details), and may create orders (e.g. one taken on WhatsApp).
--     Nobody deletes orders through the website: cancel them instead.
--     Customers can only send these columns; order_number, total, status
--     changes and customer_message are set by the database or by admins.
-- ---------------------------------------------------------------------
alter table public.orders enable row level security;

revoke all on table public.orders from anon, authenticated;
grant select on table public.orders to authenticated;
grant insert (user_id, items, customer_name, customer_phone, customer_address, status, customer_message)
  on table public.orders to authenticated;
grant update (items, total, customer_name, customer_phone, customer_address, status, customer_message)
  on table public.orders to authenticated;                                -- policy limits updates to admins

drop policy if exists "orders: customers create own, as requested" on public.orders;
create policy "orders: customers create own, as requested"
  on public.orders for insert
  to authenticated
  with check (user_id = (select auth.uid()) and status = 'requested');

drop policy if exists "orders: admins create" on public.orders;
create policy "orders: admins create"
  on public.orders for insert
  to authenticated
  with check ((select public.is_admin()));

drop policy if exists "orders: read own (admins read all)" on public.orders;
create policy "orders: read own (admins read all)"
  on public.orders for select
  to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists "orders: admins update" on public.orders;
create policy "orders: admins update"
  on public.orders for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- The order-number sequence is only used by the trigger above
revoke all on sequence public.order_number_seq from anon, authenticated;

-- ---------------------------------------------------------------------
-- 3g. order_admin_notes — admins only, for everything. Customers and
--     visitors can't read, add, change or delete a single row.
-- ---------------------------------------------------------------------
alter table public.order_admin_notes enable row level security;

revoke all on table public.order_admin_notes from anon, authenticated;
grant select, insert, update, delete on table public.order_admin_notes to authenticated;  -- policies limit this to admins

drop policy if exists "order_admin_notes: admins read" on public.order_admin_notes;
create policy "order_admin_notes: admins read"
  on public.order_admin_notes for select
  to authenticated
  using ((select public.is_admin()));

drop policy if exists "order_admin_notes: admins add" on public.order_admin_notes;
create policy "order_admin_notes: admins add"
  on public.order_admin_notes for insert
  to authenticated
  with check ((select public.is_admin()));

drop policy if exists "order_admin_notes: admins update" on public.order_admin_notes;
create policy "order_admin_notes: admins update"
  on public.order_admin_notes for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "order_admin_notes: admins delete" on public.order_admin_notes;
create policy "order_admin_notes: admins delete"
  on public.order_admin_notes for delete
  to authenticated
  using ((select public.is_admin()));


-- =====================================================================
-- 4. STORAGE — public bucket "product-photos"
--    Public bucket = anyone can VIEW a photo by its public URL; no policy
--    is needed for that. Only admins can upload, replace or delete.
--    Limits: images only, 5 MB each. (Home page photos can go here too,
--    e.g. in a "site/" folder.)
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'product-photos', 'product-photos', true, 5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif']
)
on conflict (id) do nothing;

-- Admins can list the bucket (the dashboard needs this, and so does
-- "replace", which checks the existing file). Visitors don't need it:
-- they load photos by URL. Leaving it out stops anyone listing every file.
drop policy if exists "product-photos: admins list" on storage.objects;
create policy "product-photos: admins list"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'product-photos' and (select public.is_admin()));

drop policy if exists "product-photos: admins upload" on storage.objects;
create policy "product-photos: admins upload"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'product-photos' and (select public.is_admin()));

drop policy if exists "product-photos: admins replace" on storage.objects;
create policy "product-photos: admins replace"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'product-photos' and (select public.is_admin()))
  with check (bucket_id = 'product-photos' and (select public.is_admin()));

drop policy if exists "product-photos: admins delete" on storage.objects;
create policy "product-photos: admins delete"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'product-photos' and (select public.is_admin()));
