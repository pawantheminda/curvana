-- =====================================================================
-- Curvana & Co: the dashboard's ready-made WhatsApp messages to customers
-- ("Hi Hiruni, your Curvana & Co order CUR-0015 has been shipped!").
--
-- Run AFTER 01 (any time after 13 is fine). Supabase → SQL Editor → New
-- query → paste this whole file → Run. The check at the bottom should
-- show ONE row with every column true. It's safe to run again: it never
-- changes messages you've already saved.
--
-- What it does: site_settings gets whatsapp_templates, one message for each
-- stage of an order: awaiting_payment, paid, shipped, delivered, cancelled.
-- {name} becomes the customer's first name, {order} the order number and
-- {total} the total. Change them in the dashboard: Settings → "WhatsApp
-- messages". An empty message uses the dashboard's own wording.
--
-- Everyone can already read site_settings and only admins can change it
-- (01_schema.sql); the new column follows the same rules. So these are
-- not secret: never put passwords or private details in them.
-- Until this is run, the dashboard uses its own wording and says how to
-- make the messages editable. Nothing else changes.
-- =====================================================================

alter table public.site_settings
  add column if not exists whatsapp_templates jsonb not null default '{}'::jsonb;

alter table public.site_settings drop constraint if exists site_settings_whatsapp_templates_shape;
alter table public.site_settings add constraint site_settings_whatsapp_templates_shape
  check (jsonb_typeof(whatsapp_templates) = 'object' and length(whatsapp_templates::text) <= 6000);

-- tell the website's API about the new column straight away
notify pgrst, 'reload schema';


-- =====================================================================
-- CHECK: one row, every column true.
-- =====================================================================
select
  exists (select 1 from information_schema.columns
           where table_schema = 'public' and table_name = 'site_settings'
             and column_name = 'whatsapp_templates')                                         as templates_column_added,
  has_column_privilege('anon', 'public.site_settings', 'whatsapp_templates', 'select')       as same_read_rule_as_other_settings,
  not has_column_privilege('anon', 'public.site_settings', 'whatsapp_templates', 'update')   as visitors_cant_change_it,
  (select bool_and(relrowsecurity) from pg_class where oid = 'public.site_settings'::regclass) as row_security_on,
  exists (select 1 from pg_constraint
           where conrelid = 'public.site_settings'::regclass
             and conname = 'site_settings_whatsapp_templates_shape')                         as size_limit_on;
