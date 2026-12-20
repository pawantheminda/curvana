-- =====================================================================
-- Curvana & Co: categories you manage in the dashboard, and the new
-- home page (hero slides, category photos, Our story) and the Koko switch.
--
-- Run AFTER 01–05. Supabase → SQL Editor → New query → paste this whole
-- file → Run. The check at the bottom should show ONE row with every
-- yes/no column true. It's safe to run again: it never deletes products,
-- categories or settings, and the starting values are only filled in
-- where nothing is there yet.
--
-- What it does:
--   1. categories table: name, web address (slug), order, on/off and the
--      photo. Everyone can read it; only admins can change it.
--   2. Starting categories: Dresses, Tops, Co-ord sets, Pants, Skirts
--      (only when the table is still empty).
--   3. Moves existing products: Shirts → Tops, Co-ords → Co-ord sets.
--      The check at the bottom lists what was moved on this run.
--   4. Replaces the fixed category list on products with a link to the
--      categories table: renaming a category renames it on its products,
--      and a category that still has products can't be deleted.
--   5. New settings: hero_slides (filled with three starting slides) and
--      koko_enabled (the "or 3 × LKR … with Koko" line on product cards,
--      off until you switch it on in Site settings).
--   6. Removes the temporary Pexels stock photos from the settings.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. categories
-- ---------------------------------------------------------------------
create table if not exists public.categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique
                check (char_length(name) between 1 and 40 and name = btrim(name)),
  slug        text not null unique
                check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 60),   -- shop.html?category=<slug>
  position    integer not null default 0,                                  -- 1 = first
  visible     boolean not null default true,                               -- false = left out of the menu, home page and shop filters
  image       jsonb not null default '{}'::jsonb
                check (jsonb_typeof(image) = 'object'),                     -- the photo {"src","small","w","sw","alt"}
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists categories_order_idx on public.categories (position, name);

drop trigger if exists categories_set_updated_at on public.categories;
create trigger categories_set_updated_at
  before update on public.categories
  for each row execute function public.set_updated_at();

alter table public.categories enable row level security;

revoke all on table public.categories from anon, authenticated;
grant select on table public.categories to anon, authenticated;
grant insert, update, delete on table public.categories to authenticated;   -- the policies limit this to admins

drop policy if exists "categories: anyone reads" on public.categories;
create policy "categories: anyone reads"
  on public.categories for select
  to anon, authenticated
  using (true);

drop policy if exists "categories: admins insert" on public.categories;
create policy "categories: admins insert"
  on public.categories for insert
  to authenticated
  with check ((select public.is_admin()));

drop policy if exists "categories: admins update" on public.categories;
create policy "categories: admins update"
  on public.categories for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "categories: admins delete" on public.categories;
create policy "categories: admins delete"
  on public.categories for delete
  to authenticated
  using ((select public.is_admin()));


-- ---------------------------------------------------------------------
-- 2. Starting categories (only while the table is empty, so a category
--    you renamed or deleted in the dashboard never comes back)
-- ---------------------------------------------------------------------
insert into public.categories (name, slug, position)
select v.name, v.slug, v.position
  from (values
    ('Dresses',     'dresses',     1),
    ('Tops',        'tops',        2),
    ('Co-ord sets', 'co-ord-sets', 3),
    ('Pants',       'pants',       4),
    ('Skirts',      'skirts',      5)
  ) as v (name, slug, position)
 where not exists (select 1 from public.categories);


-- ---------------------------------------------------------------------
-- 3 + 4. Products: from the fixed list to the categories table
-- ---------------------------------------------------------------------

-- the old fixed list (check (category in ('Dresses','Shirts','Tops','Co-ords')))
do $$
declare
  c record;
begin
  for c in
    select conname
      from pg_constraint
     where conrelid = 'public.products'::regclass
       and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%category%'
  loop
    execute format('alter table public.products drop constraint %I', c.conname);
  end loop;
end;
$$;

-- what this run moves, for the check at the bottom (only lives for this run)
create temp table if not exists curvana_06_moved (product text, from_category text, to_category text);
truncate curvana_06_moved;   -- the SQL Editor can reuse a session: start this run empty

-- Shirts → Tops and Co-ords → Co-ord sets. Skipped if you later make a
-- category with the old name yourself, so running this again never undoes it.
with moved as (
  update public.products p
     set category = 'Tops'
   where p.category = 'Shirts'
     and exists (select 1 from public.categories where name = 'Tops')
     and not exists (select 1 from public.categories where name = 'Shirts')
  returning p.name
)
insert into curvana_06_moved select name, 'Shirts', 'Tops' from moved;

with moved as (
  update public.products p
     set category = 'Co-ord sets'
   where p.category = 'Co-ords'
     and exists (select 1 from public.categories where name = 'Co-ord sets')
     and not exists (select 1 from public.categories where name = 'Co-ords')
  returning p.name
)
insert into curvana_06_moved select name, 'Co-ords', 'Co-ord sets' from moved;

-- Any other category a product still uses gets a (hidden) category of its
-- own, so no product is ever left without one. Normally there are none.
insert into public.categories (name, slug, position, visible)
select x.category,
       coalesce(nullif(btrim(regexp_replace(lower(replace(x.category, '&', ' and ')), '[^a-z0-9]+', '-', 'g'), '-'), ''), 'category')
         || '-' || substr(md5(x.category), 1, 6),
       100 + row_number() over (order by x.category),
       false
  from (select distinct category from public.products) x
 where not exists (select 1 from public.categories c where c.name = x.category)
on conflict do nothing;

create index if not exists products_category_idx on public.products (category);

-- the link: renaming a category renames it on its products (on update
-- cascade); deleting a category that has products is refused (restrict)
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.products'::regclass and conname = 'products_category_fkey'
  ) then
    alter table public.products
      add constraint products_category_fkey
      foreign key (category) references public.categories (name)
      on update cascade on delete restrict;
  end if;
end;
$$;


-- ---------------------------------------------------------------------
-- 5. Home page settings (site_settings has one row; everyone reads it,
--    only admins change it: the rules from 01_schema.sql cover these too)
--
--   hero_slides   [{"image": {"src","small","w","sw","alt"}, "cta": "Shop now",
--                   "link": "shop.html", "headline": ""}, …]
--   koko_enabled  true = product cards show "or 3 × LKR … with Koko"
--   story_image, story_heading, story_text (already there) Our story
-- ---------------------------------------------------------------------
alter table public.site_settings
  add column if not exists hero_slides jsonb not null default '[]'::jsonb;
alter table public.site_settings
  add column if not exists koko_enabled boolean not null default false;

alter table public.site_settings drop constraint if exists site_settings_hero_slides_array;
alter table public.site_settings add constraint site_settings_hero_slides_array
  check (jsonb_typeof(hero_slides) = 'array' and jsonb_array_length(hero_slides) <= 8);

-- 6 first: take out the Pexels stock photos (the home page never shows
-- them now; until you upload your own, it shows a soft tinted block)
update public.site_settings
   set story_image = '{}'::jsonb
 where coalesce(story_image ->> 'stock', 'false') = 'true' or story_image ->> 'src' like '/images/stock/%';
update public.site_settings
   set story_detail_image = '{}'::jsonb
 where coalesce(story_detail_image ->> 'stock', 'false') = 'true' or story_detail_image ->> 'src' like '/images/stock/%';
update public.site_settings
   set delivery_image = '{}'::jsonb
 where coalesce(delivery_image ->> 'stock', 'false') = 'true' or delivery_image ->> 'src' like '/images/stock/%';
update public.site_settings
   set hero_image = '{}'::jsonb
 where coalesce(hero_image ->> 'stock', 'false') = 'true' or hero_image ->> 'src' like '/images/stock/%';
update public.site_settings
   set instagram_photos = coalesce((
         select jsonb_agg(ph order by n)
           from jsonb_array_elements(instagram_photos) with ordinality as t (ph, n)
          where coalesce(ph ->> 'stock', 'false') <> 'true'
            and coalesce(ph ->> 'src', '') not like '/images/stock/%'
       ), '[]'::jsonb)
 where instagram_photos::text like '%/images/stock/%' or instagram_photos::text like '%"stock": true%';

-- starting hero slides (only while there are none). Slide 1 uses the big
-- photo you already uploaded for the old home page, if there is one.
update public.site_settings s
   set hero_slides = jsonb_build_array(
         jsonb_build_object(
           'image', case when coalesce(s.hero_image ->> 'src', '') <> ''
                         then jsonb_build_object('src', s.hero_image ->> 'src', 'alt', coalesce(s.hero_image ->> 'alt', ''))
                         else '{}'::jsonb end,
           'cta', 'Shop now', 'link', 'shop.html', 'headline', ''),
         jsonb_build_object('image', '{}'::jsonb, 'cta', 'Shop dresses', 'link', 'shop.html?category=dresses', 'headline', ''),
         jsonb_build_object('image', '{}'::jsonb, 'cta', 'Shop co-ords', 'link', 'shop.html?category=co-ord-sets', 'headline', '')
       )
 where s.hero_slides = '[]'::jsonb;



-- =====================================================================
-- CHECK: one row, every yes/no column true. "moved_on_this_run" lists the
-- products this run moved to a new category (empty when run again).
-- =====================================================================
select
  to_regclass('public.categories') is not null                                         as categories_table_ready,
  (select count(*) from public.categories) >= 1                                        as categories_set,
  (select string_agg(name, ', ' order by position, name) from public.categories)       as categories,
  not exists (select 1 from public.products p
               where not exists (select 1 from public.categories c where c.name = p.category)) as every_product_has_a_category,
  not exists (select 1 from public.products where category in ('Shirts', 'Co-ords')
               and not exists (select 1 from public.categories c where c.name = products.category)) as old_categories_moved,
  exists (select 1 from pg_constraint
           where conrelid = 'public.products'::regclass and conname = 'products_category_fkey') as products_linked_to_categories,
  not exists (select 1 from pg_constraint
               where conrelid = 'public.products'::regclass and contype = 'c'
                 and pg_get_constraintdef(oid) ilike '%category%')                     as old_fixed_list_removed,
  (select relrowsecurity from pg_class where oid = 'public.categories'::regclass)      as row_security_on,
  has_table_privilege('anon', 'public.categories', 'select')                           as visitors_read_categories,
  not has_table_privilege('anon', 'public.categories', 'insert')
    and not has_table_privilege('anon', 'public.categories', 'update')
    and not has_table_privilege('anon', 'public.categories', 'delete')                 as visitors_cant_change_categories,
  (select count(*) = 3 from pg_policies
    where schemaname = 'public' and tablename = 'categories'
      and cmd in ('INSERT', 'UPDATE', 'DELETE')
      and coalesce(qual, '') || coalesce(with_check, '') like '%is_admin%')            as only_admins_change_categories,
  (select count(*) = 2 from information_schema.columns
    where table_schema = 'public' and table_name = 'site_settings'
      and column_name in ('hero_slides', 'koko_enabled'))                              as home_page_columns_added,
  (select jsonb_array_length(hero_slides) > 0 from public.site_settings limit 1)       as hero_slides_filled_in,
  (select site_settings::text not like '%/images/stock/%' from public.site_settings limit 1) as stock_photos_removed,
  coalesce((select string_agg(product || ' (' || from_category || ' → ' || to_category || ')', '; ')
              from curvana_06_moved), '')                                              as moved_on_this_run;
