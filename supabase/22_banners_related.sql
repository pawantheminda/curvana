-- =====================================================================
-- Curvana & Co: seasonal banners (the thin bar at the top of every page
-- and the banner on the home page) and "related products" per product.
--
-- Run AFTER 01–21. Supabase → SQL Editor → New query → paste this whole
-- file → Run. The check at the bottom should show ONE row with every
-- column true. It's safe to run again: it never deletes or changes a
-- banner or a product.
--
-- What it does:
--   1. banners: one row per banner, made in the dashboard (Site photos &
--      home page → Banners). Each has a text, an optional link and photo,
--      where it shows (the top bar, the home page, or both), an On/Off
--      switch, and a start and an end (both optional: no start = straight
--      away, no end = until it's switched off).
--      Visitors can read a banner ONLY while it's on and between its start
--      and its end. The database checks this with its own clock, so a
--      banner prepared for Avurudu can't be seen before its time, and
--      nothing has to run for it to appear or disappear.
--      Only owners can see all of them, add, change or delete (staff can't).
--      Changes are written in the activity log.
--   2. products.related_ids: the pieces an owner picked for "You may also
--      like" on that product (up to 8, in order). Empty = the website
--      chooses by itself. It holds only the ids of other products; what
--      visitors can read about those products doesn't change.
-- =====================================================================

do $$
begin
  if to_regprocedure('public.activity_add(text, text, text, text, text, jsonb)') is null
     or to_regprocedure('public.activity_changed(jsonb, jsonb, text[])') is null then
    raise exception 'Run 17_team_and_activity.sql first, then this file.';
  end if;
end;
$$;


-- ---------------------------------------------------------------------
-- 1. Banners
-- ---------------------------------------------------------------------
create table if not exists public.banners (
  id          uuid primary key default gen_random_uuid(),
  place       text not null default 'bar',             -- bar = top of every page, home = home page, both
  text        text not null,
  link        text not null default '',                -- a page of the shop, or a full web address
  photo       jsonb not null default '{}'::jsonb,      -- {"src","small","w","sw","alt","fx","fy"}
  starts_at   timestamptz,                             -- empty = straight away
  ends_at     timestamptz,                             -- empty = until it's switched off
  is_on       boolean not null default false,
  position    integer not null default 0,              -- 1 = first
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table public.banners drop constraint if exists banners_place_ok;
alter table public.banners add constraint banners_place_ok
  check (place in ('bar', 'home', 'both'));
alter table public.banners drop constraint if exists banners_text_ok;
alter table public.banners add constraint banners_text_ok
  check (text = btrim(text) and char_length(text) between 1 and 140);
-- http(s) addresses and pages of this website only: no javascript:, no //other.site
alter table public.banners drop constraint if exists banners_link_ok;
alter table public.banners add constraint banners_link_ok
  check (char_length(link) <= 300
         and link !~ '\s' and strpos(link, chr(92)) = 0 and link !~ '^//'
         and (link !~* '^[a-z][a-z0-9+.-]*:' or link ~* '^https?://'));
alter table public.banners drop constraint if exists banners_photo_ok;
alter table public.banners add constraint banners_photo_ok
  check (jsonb_typeof(photo) = 'object' and char_length(photo::text) <= 4000);
alter table public.banners drop constraint if exists banners_dates_ok;
alter table public.banners add constraint banners_dates_ok
  check (starts_at is null or ends_at is null or ends_at > starts_at);

create index if not exists banners_order_idx on public.banners (position, created_at);

drop trigger if exists banners_set_updated_at on public.banners;
create trigger banners_set_updated_at
  before update on public.banners
  for each row execute function public.set_updated_at();

alter table public.banners enable row level security;
revoke all on table public.banners from anon, authenticated;
grant select on table public.banners to anon, authenticated;
grant insert, update, delete on table public.banners to authenticated;     -- the policies limit this to owners

drop policy if exists "banners: read live (owners read all)" on public.banners;
create policy "banners: read live (owners read all)"
  on public.banners for select
  to anon, authenticated
  using (
    (is_on and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now()))
    or (select public.is_admin())
  );
drop policy if exists "banners: owners add" on public.banners;
create policy "banners: owners add"
  on public.banners for insert to authenticated
  with check ((select public.is_admin()));
drop policy if exists "banners: owners change" on public.banners;
create policy "banners: owners change"
  on public.banners for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists "banners: owners delete" on public.banners;
create policy "banners: owners delete"
  on public.banners for delete to authenticated
  using ((select public.is_admin()));

-- the activity log (17), under "Settings"
create or replace function public.banners_log_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed text[];
begin
  if tg_op = 'INSERT' then
    perform public.activity_add('settings', 'banner', new.id::text, 'Banner',
      'Added banner “' || new.text || '”' || case when new.is_on then '' else ' (switched off)' end);
  elsif tg_op = 'DELETE' then
    perform public.activity_add('settings', 'banner', old.id::text, 'Banner', 'Deleted banner “' || old.text || '”');
  else
    changed := public.activity_changed(to_jsonb(old), to_jsonb(new), array['updated_at', 'created_at', 'position']);
    if array_length(changed, 1) > 0 then
      perform public.activity_add('settings', 'banner', new.id::text, 'Banner',
        case when changed = array['is_on'] then (case when new.is_on then 'Switched on banner “' else 'Switched off banner “' end) || new.text || '”'
             else 'Edited banner “' || new.text || '”: ' ||
               (select string_agg(case k when 'is_on' then 'on/off' when 'starts_at' then 'start' when 'ends_at' then 'end' else k end, ', ' order by k)
                  from unnest(changed) k) end,
        jsonb_build_object('fields', to_jsonb(changed)));
    end if;
  end if;
  return null;
end;
$$;
revoke all on function public.banners_log_activity() from public, anon, authenticated;
drop trigger if exists banners_log_activity on public.banners;
create trigger banners_log_activity
  after insert or update or delete on public.banners
  for each row execute function public.banners_log_activity();


-- ---------------------------------------------------------------------
-- 2. Related products
-- ---------------------------------------------------------------------
alter table public.products
  add column if not exists related_ids uuid[] not null default '{}';

alter table public.products drop constraint if exists products_related_ids_ok;
alter table public.products add constraint products_related_ids_ok
  check (cardinality(related_ids) <= 8
         and array_position(related_ids, null) is null
         and not (id = any (related_ids)));

-- the activity log says "related products" instead of "related ids"
create or replace function public.activity_words(keys text[])
returns text
language sql
immutable
set search_path = ''
as $$
  select string_agg(case k
           when 'published'   then 'on the shop'
           when 'publish_at'  then 'launch time'
           when 'is_new'      then 'New label'
           when 'colours'     then 'colours or photos'
           when 'measurements' then 'size chart'
           when 'related_ids' then 'related products'
           when 'whatsapp'    then 'WhatsApp number'
           when 'whatsapp_templates' then 'WhatsApp messages'
           when 'customer_accounts'  then 'customer accounts'
           else replace(k, '_', ' ') end, ', ' order by k)
    from unnest(keys) k;
$$;
revoke all on function public.activity_words(text[]) from public, anon, authenticated;

-- tell the website's API about the new table and column straight away
notify pgrst, 'reload schema';


-- =====================================================================
-- CHECK: one row, every column true.
-- =====================================================================
select
  to_regclass('public.banners') is not null                                                as banners_table_ready,
  (select relrowsecurity from pg_class where oid = 'public.banners'::regclass)             as row_security_on,
  (select count(*) = 1 from pg_policies
    where schemaname = 'public' and tablename = 'banners' and cmd = 'SELECT'
      and qual like '%is_on%' and qual like '%starts_at%' and qual like '%ends_at%')       as visitors_see_only_live_banners,
  has_table_privilege('anon', 'public.banners', 'select')
    and not has_table_privilege('anon', 'public.banners', 'insert')
    and not has_table_privilege('anon', 'public.banners', 'update')
    and not has_table_privilege('anon', 'public.banners', 'delete')                        as visitors_cant_change_them,
  (select count(*) = 3 from pg_policies
    where schemaname = 'public' and tablename = 'banners' and cmd <> 'SELECT'
      and coalesce(qual, '') || coalesce(with_check, '') like '%is_admin%')                as only_owners_change_them,
  (select count(*) = 5 from pg_constraint
    where conrelid = 'public.banners'::regclass
      and conname in ('banners_place_ok', 'banners_text_ok', 'banners_link_ok',
                      'banners_photo_ok', 'banners_dates_ok'))                             as banner_checks_on,
  (select count(*) = 2 from pg_trigger
    where tgrelid = 'public.banners'::regclass
      and tgname in ('banners_set_updated_at', 'banners_log_activity'))                    as banner_changes_recorded,
  exists (select 1 from information_schema.columns
           where table_schema = 'public' and table_name = 'products'
             and column_name = 'related_ids')                                              as related_products_ready,
  exists (select 1 from pg_constraint
           where conrelid = 'public.products'::regclass
             and conname = 'products_related_ids_ok')                                      as related_products_limit_on;
