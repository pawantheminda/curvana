-- =====================================================================
-- Curvana & Co: the words of the home page's "Our story" section (the
-- sentence that lights up word by word as you scroll).
--
-- Run AFTER 01 (any time after 06 is fine). Supabase → SQL Editor → New
-- query → paste this whole file → Run. The check at the bottom should
-- show ONE row with every column true. It's safe to run again: it never
-- changes text you've already saved.
--
-- What it does: site_settings gets story_statement, the sentence, with key
-- words between asterisks (*curve*): those are shown in italics with a
-- hand-drawn line under them. It starts with the sentence below; change it
-- in the dashboard: Site photos & home page → "Our story".
--
-- Everyone can already read site_settings and only admins can change it
-- (01_schema.sql); the new column follows the same rules.
-- Until this is run, the home page shows the same sentence (written into
-- index.html) and the dashboard says how to make it editable.
--
-- (09 is the newsletter, so this one is 10.)
-- =====================================================================

alter table public.site_settings
  add column if not exists story_statement text not null
    default 'Every body has a story. We design for every *curve*, so you can walk into any room feeling *confident*, comfortable and completely you.';

alter table public.site_settings drop constraint if exists site_settings_story_statement_length;
alter table public.site_settings add constraint site_settings_story_statement_length
  check (char_length(story_statement) <= 300);

-- tell the website's API about the new column straight away
notify pgrst, 'reload schema';


-- =====================================================================
-- CHECK: one row, every column true.
-- =====================================================================
select
  exists (select 1 from information_schema.columns
           where table_schema = 'public' and table_name = 'site_settings'
             and column_name = 'story_statement')                                       as story_text_column_added,
  has_column_privilege('anon', 'public.site_settings', 'story_statement', 'select')    as visitors_can_see_it,
  not has_column_privilege('anon', 'public.site_settings', 'story_statement', 'update') as visitors_cant_change_it,
  (select bool_and(relrowsecurity) from pg_class where oid = 'public.site_settings'::regclass) as row_security_on,
  coalesce((select bool_and(story_statement <> '') from public.site_settings), true)   as text_filled_in;
