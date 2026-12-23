-- =====================================================================
-- Curvana & Co: the colour note under every product's details ("Please
-- note: colours may look slightly different from the photos …").
--
-- Run AFTER 01 (any time after 10 is fine). Supabase → SQL Editor → New
-- query → paste this whole file → Run. The check at the bottom should
-- show ONE row with every column true. It's safe to run again: it never
-- changes a note you've already saved (or emptied).
--
-- What it does: site_settings gets colour_note, the note shown with a small
-- "i" under the details of every product page and quick view. It starts
-- with the sentence below; change it in the dashboard: Site settings →
-- "Colour note". Empty = no note.
--
-- Everyone can already read site_settings and only admins can change it
-- (01_schema.sql); the new column follows the same rules.
-- Until this is run, every product shows the same sentence (written into
-- app.js) and the dashboard says how to make it editable.
--
-- (The size guide's UK sizes needed no SQL: they're saved in the
-- size_guide column that's already there.)
-- =====================================================================

alter table public.site_settings
  add column if not exists colour_note text not null
    default 'Please note: colours may look slightly different from the photos because of lighting and screen settings.';

alter table public.site_settings drop constraint if exists site_settings_colour_note_length;
alter table public.site_settings add constraint site_settings_colour_note_length
  check (char_length(colour_note) <= 300);

-- tell the website's API about the new column straight away
notify pgrst, 'reload schema';


-- =====================================================================
-- CHECK: one row, every column true.
-- =====================================================================
select
  exists (select 1 from information_schema.columns
           where table_schema = 'public' and table_name = 'site_settings'
             and column_name = 'colour_note')                                          as colour_note_column_added,
  has_column_privilege('anon', 'public.site_settings', 'colour_note', 'select')       as visitors_can_see_it,
  not has_column_privilege('anon', 'public.site_settings', 'colour_note', 'update')   as visitors_cant_change_it,
  (select bool_and(relrowsecurity) from pg_class where oid = 'public.site_settings'::regclass) as row_security_on,
  exists (select 1 from pg_constraint
           where conrelid = 'public.site_settings'::regclass
             and conname = 'site_settings_colour_note_length')                         as length_limit_on;
