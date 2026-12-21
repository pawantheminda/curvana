-- =====================================================================
-- Curvana & Co: the "NEW ARRIVAL" photo tile at the start of "Just
-- landed" on the home page.
--
-- Run AFTER 01–07. Supabase → SQL Editor → New query → paste this whole
-- file → Run. The check at the bottom should show ONE row with every
-- column true. It's safe to run again: it never deletes anything.
--
-- What it does: site_settings gets new_arrival_image, the tile's photo
-- ({"src", "small", "w", "sw", "alt"}, like story_image). You set it in
-- the dashboard: Site photos & home page → "New arrival tile". Empty
-- ({}) = the tile shows a dark plain background.
--
-- Everyone can already read site_settings and only admins can change it
-- (01_schema.sql); the new column follows the same rules.
-- Before this is run, the home page shows the tile without a photo.
-- =====================================================================

alter table public.site_settings
  add column if not exists new_arrival_image jsonb not null default '{}'::jsonb;

alter table public.site_settings drop constraint if exists site_settings_new_arrival_image_object;
alter table public.site_settings add constraint site_settings_new_arrival_image_object
  check (jsonb_typeof(new_arrival_image) = 'object');

-- tell the website's API about the new column straight away
notify pgrst, 'reload schema';


-- =====================================================================
-- CHECK: one row, every column true.
-- =====================================================================
select
  exists (select 1 from information_schema.columns
           where table_schema = 'public' and table_name = 'site_settings'
             and column_name = 'new_arrival_image')                     as new_arrival_column_added,
  has_column_privilege('anon', 'public.site_settings', 'new_arrival_image', 'select')   as visitors_can_see_the_photo,
  not has_column_privilege('anon', 'public.site_settings', 'new_arrival_image', 'update') as visitors_cant_change_it,
  (select bool_and(relrowsecurity) from pg_class where oid = 'public.site_settings'::regclass) as row_security_on;
