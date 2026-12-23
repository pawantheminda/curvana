-- =====================================================================
-- Curvana & Co: product page details — the "Occasion" of each product and
-- the ✓ lines under the colour note on every product page.
--
-- Run AFTER 01 (any time after 11 is fine). Supabase → SQL Editor → New
-- query → paste this whole file → Run. The check at the bottom should
-- show ONE row with every column true. It's safe to run again: it never
-- changes an occasion or ✓ lines you've already saved (or emptied).
--
-- What it does:
--   1. products gets occasion, e.g. "Smart casual / Work wear": the first
--      line of the list under the buttons (Occasion, Fabric, Fit, Care).
--      Empty at first; fill it in in the dashboard: Products → a product →
--      "4 · Details & care". Empty = no Occasion line.
--   2. site_settings gets tick_lines: up to three short lines with a thin ✓
--      in front. They start as "Islandwide delivery across Sri Lanka" and
--      "Easy ordering and quick replies on WhatsApp"; change them in the
--      dashboard: Site settings → "Product page ticks". Empty = no ✓ lines.
--
-- Everyone can already read products (published ones) and site_settings,
-- and only admins can change them (01_schema.sql); the new columns follow
-- the same rules. Until this is run, the product page shows no Occasion
-- line and the two ✓ lines above (written into app.js), and the dashboard
-- says how to make them editable.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. products.occasion
-- ---------------------------------------------------------------------
alter table public.products
  add column if not exists occasion text not null default '';

alter table public.products drop constraint if exists products_occasion_length;
alter table public.products add constraint products_occasion_length
  check (char_length(occasion) <= 80);


-- ---------------------------------------------------------------------
-- 2. site_settings.tick_lines
-- ---------------------------------------------------------------------
alter table public.site_settings
  add column if not exists tick_lines jsonb not null
    default '["Islandwide delivery across Sri Lanka", "Easy ordering and quick replies on WhatsApp"]'::jsonb;

-- a list of at most three pieces of text, kept short
alter table public.site_settings drop constraint if exists site_settings_tick_lines_valid;
alter table public.site_settings add constraint site_settings_tick_lines_valid
  check (
    jsonb_typeof(tick_lines) = 'array'
    and jsonb_array_length(tick_lines) <= 3
    and not jsonb_path_exists(tick_lines, '$[*] ? (@.type() != "string")')
    and octet_length(tick_lines::text) <= 600
  );

-- tell the website's API about the new columns straight away
notify pgrst, 'reload schema';


-- =====================================================================
-- CHECK: one row, every column true.
-- =====================================================================
select
  exists (select 1 from information_schema.columns
           where table_schema = 'public' and table_name = 'products'
             and column_name = 'occasion')                                            as occasion_column_added,
  has_column_privilege('anon', 'public.products', 'occasion', 'select')              as visitors_can_see_occasion,
  not has_column_privilege('anon', 'public.products', 'occasion', 'update')          as visitors_cant_change_occasion,
  exists (select 1 from information_schema.columns
           where table_schema = 'public' and table_name = 'site_settings'
             and column_name = 'tick_lines')                                          as tick_lines_column_added,
  has_column_privilege('anon', 'public.site_settings', 'tick_lines', 'select')       as visitors_can_see_tick_lines,
  not has_column_privilege('anon', 'public.site_settings', 'tick_lines', 'update')   as visitors_cant_change_tick_lines,
  (select bool_and(relrowsecurity) from pg_class
    where oid in ('public.products'::regclass, 'public.site_settings'::regclass))    as row_security_on,
  exists (select 1 from pg_constraint
           where conrelid = 'public.products'::regclass
             and conname = 'products_occasion_length')
  and exists (select 1 from pg_constraint
           where conrelid = 'public.site_settings'::regclass
             and conname = 'site_settings_tick_lines_valid')                          as limits_on;
