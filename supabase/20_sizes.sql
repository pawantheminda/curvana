-- =====================================================================
-- 20_sizes.sql — the shop's sizes, managed in the dashboard
--
-- Run AFTER 01–19. Supabase → SQL Editor → New query → paste all of this
-- file → Run. Safe to run again: it keeps your sizes, products, stock and
-- orders exactly as they are. The last result is one row: every column
-- should be true.
--
-- Until now the sizes L, XL, 2XL, 3XL and 4XL were written into the
-- database's rules and functions. This file:
--
--   1. makes public.sizes: one row per size, with
--        label     e.g. S, M, L, XL, 2XL (capital letters and numbers, at
--                  most 6), the size's name everywhere
--        uk        its UK size, e.g. 14 (empty: none shown)
--        position  the order sizes are shown in (small first)
--        on_shop   switched on: shown on the shop and can be ordered.
--                  Switched off: hidden from the shop everywhere; the
--                  dashboard still shows it greyed, so stock can be
--                  prepared before it goes live.
--      It starts with L, XL, 2XL, 3XL and 4XL switched on (UK sizes from
--      the size guide, or 12–20), and XS, S and M switched off (no UK
--      size), ready for later.
--      Visitors and customers can read only the sizes that are on.
--      Owners add, change, re-order and delete them (the dashboard:
--      Settings → Sizes). Staff can read them all.
--      A size can't be deleted (or renamed) while any product, order,
--      bag or back-in-stock request uses it: switch it off instead.
--      Changes are written in the activity log.
--
--   2. replaces the fixed size list everywhere in the database with
--      public.size_labels() (every size, in order) or, where customers
--      order or ask for a size, public.size_labels_on() (sizes that are on):
--        place_order          a size that is off counts as sold out, so a
--                             hidden size can't be ordered, even through
--                             the API
--        request_stock_alert  only sizes that are on
--        notify_size_available  back-in-stock emails only for sizes that
--                             are on (18)
--        the rest (stock, colours, the activity log, set_product_stock,
--        orders added by hand): every size, in the order set here
--      The functions are updated where they are, so whatever later
--      changes 04–19 made are kept. If you ever run 04, 05, 07, 15, 16
--      or 17 again, run this file again afterwards.
--
--   3. adds two settings (site_settings):
--        size_range_text  optional: the size range wherever the website
--                         says it ("sizes S–4XL"). Empty: made from the
--                         first and last size that is on.
--        tagline          the brand line in page titles and emails,
--                         "Elegant plus-size fashion" until changed.
-- =====================================================================

do $$
begin
  if not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'place_order' and prosrc like '%promo_quote%')
     or to_regprocedure('public.valid_colours(jsonb)') is null
     or to_regprocedure('public.request_stock_alert(uuid, text, text, text)') is null
     or to_regprocedure('public.set_product_stock(uuid, jsonb)') is null
     or to_regprocedure('public.activity_add(text, text, text, text, text, jsonb)') is null then
    raise exception 'Run 01–19 first (this needs place_order from 07, the stock tools from 16 and the activity log from 17).';
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. The sizes
-- ---------------------------------------------------------------------
create table if not exists public.sizes (
  label       text primary key check (label ~ '^[A-Z0-9]{1,6}$'),
  uk          text not null default '' check (char_length(uk) <= 10 and uk !~ '[<>]'),
  position    integer not null default 0,
  on_shop     boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- the sizes the shop has used so far (on), with their UK size from the
-- size guide when one was saved there, and XS, S, M ready for later (off).
-- Only the first time: run again, it never adds back a size you deleted.
insert into public.sizes (label, uk, position, on_shop)
select d.label,
       coalesce((select regexp_replace(btrim(g ->> 'uk'), '^uk\s*', '', 'i')
                   from public.site_settings s, jsonb_array_elements(s.size_guide) g
                  where jsonb_typeof(g) = 'object' and g ->> 'size' = d.label and g ? 'uk'
                  limit 1), d.uk),
       d.position, d.on_shop
  from (values ('XS', '', 10, false), ('S', '', 20, false), ('M', '', 30, false),
               ('L', '12', 40, true), ('XL', '14', 50, true), ('2XL', '16', 60, true),
               ('3XL', '18', 70, true), ('4XL', '20', 80, true)) as d(label, uk, position, on_shop)
 where not exists (select 1 from public.sizes)
on conflict (label) do nothing;

drop trigger if exists sizes_set_updated_at on public.sizes;
create trigger sizes_set_updated_at
  before update on public.sizes
  for each row execute function public.set_updated_at();

alter table public.sizes enable row level security;

drop policy if exists "sizes: read the ones on the shop" on public.sizes;
create policy "sizes: read the ones on the shop" on public.sizes
  for select to anon, authenticated using (on_shop or (select public.is_team()));
drop policy if exists "sizes: owners add" on public.sizes;
create policy "sizes: owners add" on public.sizes
  for insert to authenticated with check ((select public.is_admin()));
drop policy if exists "sizes: owners change" on public.sizes;
create policy "sizes: owners change" on public.sizes
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists "sizes: owners delete" on public.sizes;
create policy "sizes: owners delete" on public.sizes
  for delete to authenticated using ((select public.is_admin()));

revoke all on public.sizes from anon, authenticated;
grant select on public.sizes to anon, authenticated;
grant insert, update, delete on public.sizes to authenticated;
grant all on public.sizes to service_role;

-- every size in order. Read as the person asking (so visitors and customers
-- get only the sizes that are on, the team and the database itself all)
create or replace function public.size_labels()
returns text[]
language sql
stable
set search_path = ''
as $$
  select coalesce(array_agg(label order by position, label), '{}') from public.sizes;
$$;
-- the sizes that are on the shop, in order (the same for everyone)
create or replace function public.size_labels_on()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(label order by position, label), '{}') from public.sizes where on_shop;
$$;
revoke all on function public.size_labels() from public;
revoke all on function public.size_labels_on() from public;
grant execute on function public.size_labels() to anon, authenticated, service_role;
grant execute on function public.size_labels_on() to anon, authenticated, service_role;

-- how many products, orders, bags and back-in-stock requests use a size
-- (the dashboard shows it, and a size in use can't be deleted)
create or replace function public.size_usage(p_label text default null)
returns table (label text, products integer, orders integer, other integer)
language sql
stable
security definer
set search_path = ''
as $$
  select s.label,
    (select count(*)::integer from public.products p
      where s.label = any (p.sizes)
         or p.model_size = s.label
         or exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p.colours) = 'array' then p.colours else '[]'::jsonb end) c
                     where ((c -> 'sizes') ? s.label) or ((c -> 'stock') ? s.label))
         or exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p.measurements) = 'array' then p.measurements else '[]'::jsonb end) m
                     where coalesce(btrim(m ->> s.label), '') <> '')),
    (select count(*)::integer from public.orders o
      where exists (select 1 from jsonb_array_elements(case when jsonb_typeof(o.items) = 'array' then o.items else '[]'::jsonb end) i
                     where i ->> 'size' = s.label)),
    (select count(*)::integer from public.cart_items ci where ci.size = s.label)
    + coalesce((select count(*)::integer from public.stock_alerts sa where sa.size = s.label), 0)
  from public.sizes s
  where (p_label is null or s.label = p_label)
    -- the team, or the database itself (SQL Editor, the notify function); not customers
    and ((select public.is_team()) or (select auth.uid()) is null)
  order by s.position, s.label;
$$;
revoke all on function public.size_usage(text) from public, anon;
grant execute on function public.size_usage(text) to authenticated, service_role;

-- a size in use can't be deleted or renamed
create or replace function public.sizes_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  u record;
begin
  if tg_op = 'UPDATE' and new.label is not distinct from old.label then return new; end if;
  select * into u from public.size_usage(old.label);
  if found and (u.products + u.orders + u.other) > 0 then
    raise exception 'Size % is used by % and can''t be %. Switch it off instead.', old.label,
      concat_ws(', ', case when u.products > 0 then u.products || case when u.products = 1 then ' product' else ' products' end end,
                      case when u.orders > 0 then u.orders || case when u.orders = 1 then ' order' else ' orders' end end,
                      case when u.other > 0 then u.other || case when u.other = 1 then ' bag or back-in-stock request' else ' bags or back-in-stock requests' end end),
      case when tg_op = 'DELETE' then 'deleted' else 'renamed' end
      using errcode = 'CUSIZ';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke all on function public.sizes_guard() from public, anon, authenticated;
drop trigger if exists sizes_guard on public.sizes;
create trigger sizes_guard
  before update of label or delete on public.sizes
  for each row execute function public.sizes_guard();

-- the activity log: added, deleted, switched on or off, UK size changed
-- (only re-ordering isn't written: it changes every row)
create or replace function public.sizes_log_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  bits text[] := '{}';
begin
  if tg_op = 'INSERT' then
    perform public.activity_add('settings', 'size', new.label, 'Size ' || new.label,
      'Added size ' || new.label || case when new.uk <> '' then ' (UK ' || new.uk || ')' else '' end ||
      case when new.on_shop then ', on the shop' else ', hidden on the shop' end);
    return null;
  end if;
  if tg_op = 'DELETE' then
    perform public.activity_add('settings', 'size', old.label, 'Size ' || old.label, 'Deleted size ' || old.label);
    return null;
  end if;
  if new.label is distinct from old.label then bits := bits || ('renamed ' || old.label || ' → ' || new.label); end if;
  if new.on_shop is distinct from old.on_shop then
    bits := bits || case when new.on_shop then 'switched on (shown on the shop)' else 'switched off (hidden on the shop)' end;
  end if;
  if new.uk is distinct from old.uk then
    bits := bits || ('UK size ' || coalesce(nullif(old.uk, ''), '—') || ' → ' || coalesce(nullif(new.uk, ''), '—'));
  end if;
  if array_length(bits, 1) > 0 then
    perform public.activity_add('settings', 'size', new.label, 'Size ' || new.label,
      'Size ' || new.label || ': ' || array_to_string(bits, '; '));
  end if;
  return null;
end;
$$;
revoke all on function public.sizes_log_activity() from public, anon, authenticated;
drop trigger if exists sizes_log_activity on public.sizes;
create trigger sizes_log_activity
  after insert or update or delete on public.sizes
  for each row execute function public.sizes_log_activity();

-- ---------------------------------------------------------------------
-- 2. The tables' fixed size rules → checks against the sizes table.
--    (Triggers, not table rules: a backup then restores in any order.)
-- ---------------------------------------------------------------------
alter table public.products drop constraint if exists products_sizes_check;
alter table public.products drop constraint if exists products_model_size_check;
alter table public.cart_items drop constraint if exists cart_items_size_check;
alter table public.stock_alerts drop constraint if exists stock_alerts_size_check;
alter table public.products alter column sizes set default '{}'::text[];

create or replace function public.sizes_known_check()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  known text[] := public.size_labels();   -- as the person saving: customers only know the sizes that are on
  bad   text;
begin
  if tg_table_name = 'products' then
    select string_agg(distinct s, ', ') into bad
      from (select unnest(new.sizes) s
            union all select nullif(new.model_size, '')
            union all select jsonb_array_elements_text(c -> 'sizes')
              from jsonb_array_elements(case when jsonb_typeof(new.colours) = 'array' then new.colours else '[]'::jsonb end) c
             where jsonb_typeof(c -> 'sizes') = 'array'
            union all select jsonb_object_keys(c -> 'stock')
              from jsonb_array_elements(case when jsonb_typeof(new.colours) = 'array' then new.colours else '[]'::jsonb end) c
             where jsonb_typeof(c -> 'stock') = 'object') x
     where s is not null and not (s = any (known));
  else
    if not (new.size = any (known)) then bad := new.size; end if;
  end if;
  if bad is not null then
    raise exception 'Unknown size: %. Add it in Settings → Sizes first.', bad using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.sizes_known_check() from public;
grant execute on function public.sizes_known_check() to anon, authenticated, service_role;

-- (named so it runs before the other "before" triggers on products)
drop trigger if exists products_a_sizes_known on public.products;
create trigger products_a_sizes_known
  before insert or update of sizes, model_size, colours on public.products
  for each row execute function public.sizes_known_check();
drop trigger if exists cart_items_sizes_known on public.cart_items;
create trigger cart_items_sizes_known
  before insert or update of size on public.cart_items
  for each row execute function public.sizes_known_check();
drop trigger if exists stock_alerts_sizes_known on public.stock_alerts;
create trigger stock_alerts_sizes_known
  before insert or update of size on public.stock_alerts
  for each row execute function public.sizes_known_check();

-- ---------------------------------------------------------------------
-- 3. The functions with the fixed list, updated where they are
-- ---------------------------------------------------------------------
do $$
declare
  fixed   constant text := 'array[''L'', ''XL'', ''2XL'', ''3XL'', ''4XL'']';
  r       record;
  def     text;
  before_ text;
begin
  for r in
    select p.oid, p.proname
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prosrc like '%' || fixed || '%'
  loop
    def := pg_get_functiondef(r.oid);
    before_ := def;
    if r.proname in ('valid_colours', 'valid_stock') then
      -- these are table rules: they check the shape only (a size name);
      -- the trigger above checks the size exists
      def := replace(def, '(s #>> ''{}'') = any (' || fixed || ')', '(s #>> ''{}'') ~ ''^[A-Z0-9]{1,6}$''');
      def := replace(def, 'kv.key = any (' || fixed || ')', 'kv.key ~ ''^[A-Z0-9]{1,6}$''');
    elsif r.proname = 'request_stock_alert' then
      def := replace(def, fixed, 'public.size_labels_on()');
    elsif r.proname = 'place_order' then
      -- a known size …
      def := replace(def, fixed, 'public.size_labels()');
      -- … that is switched off counts as sold out
      def := replace(def,
        'col_sizes := array(select jsonb_array_elements_text(col -> ''sizes''));',
        'col_sizes := array(select x from jsonb_array_elements_text(col -> ''sizes'') x where x = any (public.size_labels_on()));');
    else
      def := replace(def, fixed, 'public.size_labels()');
    end if;
    if def = before_ or position(fixed in def) > 0 then
      raise exception 'Couldn''t update %() (it has been changed since 19). Ask Pawan.', r.proname;
    end if;
    execute def;
  end loop;
end;
$$;

-- place_order: a size that is switched off is sold out. (Run again: checks
-- the line above is there; if the function was replaced since, it's added.)
do $$
declare
  def text;
begin
  -- (whichever version is there: 23 gives it one more box)
  select pg_get_functiondef(p.oid) into def from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname = 'place_order' order by p.pronargs desc limit 1;
  if position('size_labels_on()' in def) = 0 then
    if position('col_sizes := array(select jsonb_array_elements_text(col -> ''sizes''));' in def) = 0 then
      raise exception 'Couldn''t update place_order() (it has been changed since 19). Ask Pawan.';
    end if;
    execute replace(def,
      'col_sizes := array(select jsonb_array_elements_text(col -> ''sizes''));',
      'col_sizes := array(select x from jsonb_array_elements_text(col -> ''sizes'') x where x = any (public.size_labels_on()));');
  end if;
end;
$$;

-- back-in-stock emails (18): only for sizes that are on the shop
do $$
begin
  if to_regprocedure('public.notify_size_available(jsonb, text, text)') is not null then
    execute $f$
      create or replace function public.notify_size_available(p_colours jsonb, p_colour text, p_size text)
      returns boolean
      language sql
      stable
      security definer
      set search_path = ''
      as $body$
        select p_size = any (public.size_labels_on()) and coalesce((
          select (c -> 'sizes') ? p_size
             and (jsonb_typeof(c -> 'stock' -> p_size) is distinct from 'number' or (c -> 'stock' ->> p_size)::integer > 0)
            from (select public.product_colour(p_colours, p_colour) as c) x
           where jsonb_typeof(c -> 'sizes') = 'array'
        ), false);
      $body$;
      revoke all on function public.notify_size_available(jsonb, text, text) from public, anon, authenticated;
      grant execute on function public.notify_size_available(jsonb, text, text) to service_role;
    $f$;
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. The size range and the tagline (Site settings)
-- ---------------------------------------------------------------------
alter table public.site_settings add column if not exists size_range_text text not null default '';
alter table public.site_settings add column if not exists tagline text not null default 'Elegant plus-size fashion';
alter table public.site_settings drop constraint if exists site_settings_size_range_text_check;
alter table public.site_settings add constraint site_settings_size_range_text_check
  check (char_length(size_range_text) <= 40 and size_range_text !~ '[<>{}]');
alter table public.site_settings drop constraint if exists site_settings_tagline_check;
alter table public.site_settings add constraint site_settings_tagline_check
  check (char_length(tagline) <= 80 and tagline !~ '[<>{}]');

notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------
-- 5. Check: one row, every column true
-- ---------------------------------------------------------------------
select
  exists (select 1 from public.sizes where on_shop)                                                    as sizes_ready,
  -- every size a product, order, bag or request uses is in the list
  not exists (select 1 from public.products p, unnest(p.sizes) s where not exists (select 1 from public.sizes z where z.label = s))
    and not exists (select 1 from public.orders o, jsonb_array_elements(case when jsonb_typeof(o.items) = 'array' then o.items else '[]'::jsonb end) i
                     where coalesce(i ->> 'size', '') <> '' and not exists (select 1 from public.sizes z where z.label = i ->> 'size'))
    and not exists (select 1 from public.cart_items c where not exists (select 1 from public.sizes z where z.label = c.size))
                                                                                                       as every_used_size_listed,
  (select relrowsecurity from pg_class where oid = 'public.sizes'::regclass)
    and exists (select 1 from pg_policies where tablename = 'sizes' and policyname = 'sizes: read the ones on the shop'
                 and qual like '%on_shop%')
    and not has_table_privilege('anon', 'public.sizes', 'insert')
    and not has_table_privilege('anon', 'public.sizes', 'update')
    and not has_table_privilege('anon', 'public.sizes', 'delete')                                       as visitors_read_only_sizes_on,
  (select count(*) = 4 from pg_policies where tablename = 'sizes')
    and exists (select 1 from pg_policies where tablename = 'sizes' and cmd = 'DELETE' and qual like '%is_admin%')
    and exists (select 1 from pg_policies where tablename = 'sizes' and cmd = 'UPDATE' and qual like '%is_admin%')
    and exists (select 1 from pg_policies where tablename = 'sizes' and cmd = 'INSERT' and with_check like '%is_admin%') as owners_change_sizes,
  exists (select 1 from pg_trigger where tgname = 'sizes_guard' and tgrelid = 'public.sizes'::regclass)
    and exists (select 1 from pg_trigger where tgname = 'sizes_log_activity' and tgrelid = 'public.sizes'::regclass) as sizes_in_use_kept_and_logged,
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
               where n.nspname = 'public' and p.prosrc like '%''4XL''%' and p.proname not in ('sizes_known_check'))
    and not exists (select 1 from pg_constraint where pg_get_constraintdef(oid) like '%''4XL''%')
    and coalesce((select column_default from information_schema.columns
                    where table_schema = 'public' and table_name = 'products' and column_name = 'sizes'), '') not like '%4XL%' as no_fixed_sizes_left,
  exists (select 1 from pg_trigger where tgname = 'products_a_sizes_known' and tgrelid = 'public.products'::regclass)
    and exists (select 1 from pg_trigger where tgname = 'cart_items_sizes_known' and tgrelid = 'public.cart_items'::regclass)
    and exists (select 1 from pg_trigger where tgname = 'stock_alerts_sizes_known' and tgrelid = 'public.stock_alerts'::regclass) as unknown_sizes_refused,
  (select bool_and(prosrc like '%size_labels_on()%') from pg_proc where pronamespace = 'public'::regnamespace and proname = 'place_order')
    and (select prosrc like '%size_labels_on()%' from pg_proc where oid = 'public.request_stock_alert(uuid, text, text, text)'::regprocedure)
                                                                                                       as hidden_sizes_cant_be_ordered,
  not exists (select 1 from public.products where not public.valid_colours(colours))                    as products_kept,
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'site_settings' and column_name = 'size_range_text')
    and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'site_settings' and column_name = 'tagline')
                                                                                                       as range_and_tagline_ready;
