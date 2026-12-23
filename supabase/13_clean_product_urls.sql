-- =====================================================================
-- Curvana & Co: clean product addresses — curvanaco.lk/product/<slug>,
-- e.g. /product/verona-golden-brown-co-ord-set, and old links that keep
-- working for ever.
--
-- Run AFTER 01 (any time after 12 is fine). Supabase → SQL Editor → New
-- query → paste this whole file → Run. The check at the bottom should
-- show ONE row with every column true. It's safe to run again.
--
-- What it does:
--   1. product_old_slugs: every address a product used to have
--      (old slug → the product). worker.js sends /product/<old slug>,
--      /product?id=<old slug> and product.html?id=<old slug> on to the
--      product's address now (301, "moved for good"), so links shared on
--      Instagram or WhatsApp, and in past orders, never break.
--      Anyone can read it (only for products on the shop); nobody can
--      change it from the website: only the trigger below writes to it.
--   2. A trigger: whenever a product's slug changes (dashboard → Web
--      address), the old one is remembered automatically. When a slug is
--      given to a product, it stops pointing anywhere else.
--   3. public.clean_slug(name): a product name → its address, the same
--      rule as the dashboard: small letters, words joined with "-",
--      "The" at the start, "(copy)" and "-copy" left out.
--      "THE VERONA  GOLDEN BROWN CO -ORD SET" → "verona-golden-brown-co-ord-set"
--   4. ONCE: gives every product a clean address from its name now
--      (-2, -3 … if two products have the same name), and remembers the
--      old ones. It only runs while product_old_slugs is still empty, so
--      running this file again never undoes addresses changed later in
--      the dashboard.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. product_old_slugs
-- ---------------------------------------------------------------------
create table if not exists public.product_old_slugs (
  old_slug    text primary key
                check (old_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  product_id  uuid not null references public.products (id) on delete cascade,
  created_at  timestamptz not null default now()
);
create index if not exists product_old_slugs_product_idx on public.product_old_slugs (product_id);

alter table public.product_old_slugs enable row level security;

revoke all on table public.product_old_slugs from anon, authenticated;
grant select on table public.product_old_slugs to anon, authenticated;

-- read: old addresses of products that are on the shop (admins: all)
drop policy if exists "product_old_slugs: read for products on the shop" on public.product_old_slugs;
create policy "product_old_slugs: read for products on the shop"
  on public.product_old_slugs for select
  to anon, authenticated
  using (
    exists (select 1 from public.products p where p.id = product_id and p.published)
    or (select public.is_admin())
  );


-- ---------------------------------------------------------------------
-- 2. remember old slugs (runs as the table's owner, so the website
--    itself never needs to write to product_old_slugs)
-- ---------------------------------------------------------------------
create or replace function public.products_remember_old_slug()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- the one-time clean-up below writes its own rows
  if current_setting('curvana.skip_slug_history', true) = 'on' then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.slug is distinct from old.slug then
    insert into public.product_old_slugs (old_slug, product_id)
    values (old.slug, new.id)
    on conflict (old_slug) do update set product_id = excluded.product_id, created_at = now();
  end if;
  -- an address now in use belongs to this product only
  delete from public.product_old_slugs where old_slug = new.slug;
  return new;
end;
$$;
revoke all on function public.products_remember_old_slug() from public, anon, authenticated;

drop trigger if exists products_remember_old_slug on public.products;
create trigger products_remember_old_slug
  after insert or update of slug on public.products
  for each row execute function public.products_remember_old_slug();


-- ---------------------------------------------------------------------
-- 3. clean_slug(name) — the same rule as slugify() in admin/admin.js
-- ---------------------------------------------------------------------
create or replace function public.clean_slug(name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(nullif(
    regexp_replace(                                     -- no dash at the end after cutting to 80
      left(
        regexp_replace(                                 -- "-copy", "-copy-2" at the end
          regexp_replace(                               -- "the-" at the start
            trim(both '-' from
              regexp_replace(
                replace(lower(coalesce(name, '')), '&', ' and '),
                '[^a-z0-9]+', '-', 'g')),
            '^the-', ''),
          '(-copy(-[0-9]+)?)+$', ''),
        80),
      '-+$', ''),
  ''), 'product');
$$;


-- ---------------------------------------------------------------------
-- 4. once: a clean address for every product, from its name
-- ---------------------------------------------------------------------
do $$
declare
  r record;
  base text;
  candidate text;
  n integer;
  taken text[] := array[]::text[];
  changed integer := 0;
begin
  if exists (select 1 from public.product_old_slugs) then
    raise notice 'Product addresses were already cleaned once: left as they are.';
    return;
  end if;

  create temporary table if not exists slug_plan (id uuid primary key, old_slug text, new_slug text) on commit drop;
  truncate slug_plan;

  -- shop order first, so the first of two same-named products keeps the plain address
  for r in select id, slug, name from public.products order by position nulls last, created_at, id loop
    base := public.clean_slug(r.name);
    candidate := base;
    n := 2;
    while candidate = any (taken) loop
      candidate := regexp_replace(left(base, 75), '-+$', '') || '-' || n;
      n := n + 1;
    end loop;
    taken := taken || candidate;
    insert into slug_plan values (r.id, r.slug, candidate);
  end loop;

  perform set_config('curvana.skip_slug_history', 'on', true);
  -- two steps, so two products can swap addresses without a clash
  update public.products p set slug = 'tmp-' || replace(p.id::text, '-', '')
    from slug_plan s where s.id = p.id and s.new_slug <> s.old_slug;
  update public.products p set slug = s.new_slug
    from slug_plan s where s.id = p.id and s.new_slug <> s.old_slug;
  insert into public.product_old_slugs (old_slug, product_id)
    select old_slug, id from slug_plan
     where new_slug <> old_slug
       and old_slug not in (select new_slug from slug_plan)   -- an address now in use belongs to its new product
    on conflict (old_slug) do nothing;
  get diagnostics changed = row_count;
  perform set_config('curvana.skip_slug_history', 'off', true);

  raise notice 'Gave % product(s) a clean address.', changed;
end;
$$;

notify pgrst, 'reload schema';


-- The new addresses, for you to look at (the old ones still work):
select p.name, p.slug as address_now,
       coalesce((select string_agg(o.old_slug, ', ') from public.product_old_slugs o where o.product_id = p.id), '') as old_addresses
  from public.products p
 order by p.position nulls last, p.name;


-- =====================================================================
-- CHECK: one row, every column true.
-- =====================================================================
select
  to_regclass('public.product_old_slugs') is not null                                   as old_slugs_table_ready,
  (select relrowsecurity from pg_class where oid = 'public.product_old_slugs'::regclass) as row_security_on,
  has_table_privilege('anon', 'public.product_old_slugs', 'select')                     as visitors_can_follow_old_links,
  not has_table_privilege('anon', 'public.product_old_slugs', 'insert')
  and not has_table_privilege('anon', 'public.product_old_slugs', 'update')
  and not has_table_privilege('anon', 'public.product_old_slugs', 'delete')
  and not has_table_privilege('authenticated', 'public.product_old_slugs', 'insert')
  and not has_table_privilege('authenticated', 'public.product_old_slugs', 'update')
  and not has_table_privilege('authenticated', 'public.product_old_slugs', 'delete')    as only_the_trigger_writes,
  exists (select 1 from pg_trigger
           where tgrelid = 'public.products'::regclass
             and tgname = 'products_remember_old_slug' and not tgisinternal)            as old_slugs_remembered,
  public.clean_slug('THE VERONA  GOLDEN BROWN CO -ORD SET (copy)') = 'verona-golden-brown-co-ord-set'
  and public.clean_slug('Wrap & Tie Dress') = 'wrap-and-tie-dress'
  and public.clean_slug('???') = 'product'                                              as clean_slug_works,
  not exists (select 1 from public.products where slug ~ '-copy(-[0-9]+)?$')            as no_copy_addresses,
  not exists (select 1 from public.products p
               join public.product_old_slugs o on o.old_slug = p.slug)                  as old_and_new_never_clash;
