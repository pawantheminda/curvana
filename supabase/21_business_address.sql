-- =====================================================================
-- Curvana & Co: the business address, shown in the footer of every page
-- and on the Terms and Returns pages.
--
-- Run AFTER 01 (any time after 20 is fine). Supabase → SQL Editor → New
-- query → paste this whole file → Run. The check at the bottom should
-- show ONE row with every column true. It's safe to run again: it never
-- changes an address you've already saved.
--
-- What it does: site_settings gets business_address (empty at first, at
-- most 300 characters). Fill it in in the dashboard: Site settings →
-- Contact → Business address. Empty = no address is shown.
--
-- Everyone can already read site_settings and only admins can change it
-- (01_schema.sql); the new column follows the same rules.
-- =====================================================================

alter table public.site_settings
  add column if not exists business_address text not null default '';

alter table public.site_settings drop constraint if exists site_settings_business_address_length;
alter table public.site_settings add constraint site_settings_business_address_length
  check (char_length(business_address) <= 300);

-- tell the website's API about the new column straight away
notify pgrst, 'reload schema';


-- =====================================================================
-- CHECK: one row, every column true.
-- =====================================================================
select
  exists (select 1 from information_schema.columns
           where table_schema = 'public' and table_name = 'site_settings'
             and column_name = 'business_address')                                         as address_column_added,
  has_column_privilege('anon', 'public.site_settings', 'business_address', 'select')      as visitors_can_see_it,
  not has_column_privilege('anon', 'public.site_settings', 'business_address', 'update')  as visitors_cant_change_it,
  (select bool_and(relrowsecurity) from pg_class where oid = 'public.site_settings'::regclass) as row_security_on,
  exists (select 1 from pg_constraint
           where conrelid = 'public.site_settings'::regclass
             and conname = 'site_settings_business_address_length')                        as length_limit_on;
