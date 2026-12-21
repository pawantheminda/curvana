-- =====================================================================
-- Curvana & Co: the newsletter list ("Join the Curvana list" above the
-- footer on every page).
--
-- Run AFTER 01 (it uses is_admin()). Supabase → SQL Editor → New query →
-- paste this whole file → Run. The check at the bottom should show ONE row
-- with every column true. It's safe to run again: it never deletes anyone
-- from the list.
--
-- It only collects email addresses. Nothing here sends emails.
--
-- What it does:
--   1. newsletter_subscribers: one row per email address (kept in small
--      letters, without spaces; each address only once), the page it was
--      typed on, when, and an "unsubscribed" switch.
--      Visitors can't read, change or delete anything in it. ONLY ADMINS
--      can read the list, and the only thing they can change is the
--      "unsubscribed" switch (dashboard → Newsletter).
--   2. subscribe_newsletter(email, source): the only way in from the
--      website. It checks the address, adds it (or turns a person who had
--      unsubscribed back on), and answers with one word only:
--        ok        on the list (newly added, back on, or already there:
--                  the same answer, so nobody can find out who's on it)
--        invalid   that isn't an email address
--        busy      too many sign-ups: try again in a few minutes
--      It never returns anything else about the list.
--   3. Limits, so nobody can flood the list: at most 5 tries per internet
--      connection in 10 minutes, and 300 sign-ups in total in 10 minutes.
--      Internet connections are kept only as a scrambled code (like the
--      checkout's), for 1 day, and nobody can read them from the website.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. The list
-- ---------------------------------------------------------------------
create table if not exists public.newsletter_subscribers (
  id            uuid primary key default gen_random_uuid(),
  email         text not null
                  constraint newsletter_subscribers_email_key unique
                  constraint newsletter_subscribers_email_check
                    check (email = lower(btrim(email))
                           and char_length(email) between 6 and 254
                           and email ~ '^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$'),
  source        text not null default ''
                  check (char_length(source) <= 120),               -- the page it was typed on, e.g. /shop.html
  created_at    timestamptz not null default now(),
  unsubscribed  boolean not null default false
);
create index if not exists newsletter_subscribers_created_idx on public.newsletter_subscribers (created_at desc);

alter table public.newsletter_subscribers enable row level security;
-- visitors and customers: nothing at all. Admins (signed in): read, and the switch only.
revoke all on table public.newsletter_subscribers from anon, authenticated;
grant select on table public.newsletter_subscribers to authenticated;
grant update (unsubscribed) on table public.newsletter_subscribers to authenticated;

drop policy if exists "Admins read the newsletter list" on public.newsletter_subscribers;
create policy "Admins read the newsletter list"
  on public.newsletter_subscribers for select
  to authenticated
  using ((select public.is_admin()));

drop policy if exists "Admins mark people unsubscribed" on public.newsletter_subscribers;
create policy "Admins mark people unsubscribed"
  on public.newsletter_subscribers for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));


-- ---------------------------------------------------------------------
-- 2. Sign-up tries, for the limits (a scrambled code per internet
--    connection; kept 1 day; nobody can read it from the website)
-- ---------------------------------------------------------------------
create table if not exists public.newsletter_attempts (
  id          bigint generated always as identity primary key,
  ip_hash     text,
  created_at  timestamptz not null default now()
);
create index if not exists newsletter_attempts_ip_idx on public.newsletter_attempts (ip_hash, created_at desc);
create index if not exists newsletter_attempts_time_idx on public.newsletter_attempts (created_at desc);
alter table public.newsletter_attempts enable row level security;
revoke all on table public.newsletter_attempts from anon, authenticated;

-- the secret mixed into those codes (made at random the first time, never readable from the website)
create table if not exists public.newsletter_secret (
  id      boolean primary key default true check (id),
  secret  text not null default (gen_random_uuid()::text || gen_random_uuid()::text)
);
insert into public.newsletter_secret (id) values (true) on conflict (id) do nothing;
alter table public.newsletter_secret enable row level security;
revoke all on table public.newsletter_secret from anon, authenticated;


-- ---------------------------------------------------------------------
-- 3. subscribe_newsletter(): the sign-up box's "Subscribe" button
-- ---------------------------------------------------------------------
create or replace function public.subscribe_newsletter(p_email text, p_source text default '')
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  max_per_ip_10_minutes  constant integer := 5;
  max_all_10_minutes     constant integer := 300;
  v_email    text := lower(btrim(coalesce(p_email, '')));
  v_source   text := left(regexp_replace(coalesce(p_source, ''), '[^A-Za-z0-9._/?=&#-]', '', 'g'), 120);
  headers    json;
  v_ip       text;
  v_ip_hash  text;
  v_unsub    boolean;
begin
  -- not an email address: answered straight away, nothing is written
  if char_length(v_email) not between 6 and 254 or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$' then
    return 'invalid';
  end if;

  -- the visitor's internet connection (from the request), as a scrambled code
  begin
    headers := nullif(current_setting('request.headers', true), '')::json;
  exception when others then
    headers := null;
  end;
  v_ip := trim(coalesce(
    headers ->> 'cf-connecting-ip',
    nullif(trim(split_part(coalesce(headers ->> 'x-forwarded-for', ''), ',', 1)), ''),
    headers ->> 'x-real-ip',
    ''
  ));
  if v_ip <> '' then
    v_ip_hash := md5((select secret from public.newsletter_secret where id) || ':newsletter:' || v_ip);
    if (select count(*) from public.newsletter_attempts
         where ip_hash = v_ip_hash and created_at > now() - interval '10 minutes') >= max_per_ip_10_minutes then
      return 'busy';
    end if;
  end if;
  if (select count(*) from public.newsletter_attempts
       where created_at > now() - interval '10 minutes') >= max_all_10_minutes then
    return 'busy';
  end if;
  insert into public.newsletter_attempts (ip_hash) values (v_ip_hash);
  delete from public.newsletter_attempts where created_at < now() - interval '1 day';

  -- new, back on the list, or already on it: the answer is always 'ok', so the
  -- form never tells anyone whether an address was on the list
  select s.unsubscribed into v_unsub from public.newsletter_subscribers s where s.email = v_email;
  if not found then
    insert into public.newsletter_subscribers (email, source) values (v_email, v_source)
      on conflict (email) do nothing;          -- the same address sent twice at once: one row
  elsif v_unsub then
    -- they had unsubscribed and signed up again: back on the list
    update public.newsletter_subscribers set unsubscribed = false where email = v_email;
  end if;
  return 'ok';
end;
$$;
revoke all on function public.subscribe_newsletter(text, text) from public;
grant execute on function public.subscribe_newsletter(text, text) to anon, authenticated;

-- tell the website's API about the new table and function straight away
notify pgrst, 'reload schema';


-- =====================================================================
-- CHECK: one row, every column true.
-- (rejects_bad_emails calls the sign-up with a bad address: nothing is written.)
-- =====================================================================
select
  to_regclass('public.newsletter_subscribers') is not null                                  as list_ready,
  exists (select 1 from pg_constraint
           where conrelid = 'public.newsletter_subscribers'::regclass and contype = 'u'
             and conname = 'newsletter_subscribers_email_key')                              as each_email_once,
  exists (select 1 from pg_constraint
           where conrelid = 'public.newsletter_subscribers'::regclass and contype = 'c'
             and conname = 'newsletter_subscribers_email_check')                            as emails_kept_lower_case,
  (select bool_and(relrowsecurity) from pg_class
    where oid in ('public.newsletter_subscribers'::regclass, 'public.newsletter_attempts'::regclass,
                  'public.newsletter_secret'::regclass))                                    as row_security_on,
  not has_table_privilege('anon', 'public.newsletter_subscribers', 'select')
    and not has_table_privilege('anon', 'public.newsletter_subscribers', 'insert')
    and not has_table_privilege('anon', 'public.newsletter_subscribers', 'update')
    and not has_table_privilege('anon', 'public.newsletter_subscribers', 'delete')          as visitors_cant_touch_the_list,
  not has_table_privilege('authenticated', 'public.newsletter_subscribers', 'insert')
    and not has_table_privilege('authenticated', 'public.newsletter_subscribers', 'delete')
    and not has_column_privilege('authenticated', 'public.newsletter_subscribers', 'email', 'update')
    and has_column_privilege('authenticated', 'public.newsletter_subscribers', 'unsubscribed', 'update') as admins_change_only_the_switch,
  (select count(*) = 2 from pg_policies
    where schemaname = 'public' and tablename = 'newsletter_subscribers'
      and coalesce(qual, '') || coalesce(with_check, '') like '%is_admin%')                 as only_admins_read_the_list,
  not has_table_privilege('anon', 'public.newsletter_attempts', 'select')
    and not has_table_privilege('authenticated', 'public.newsletter_attempts', 'select')
    and not has_table_privilege('anon', 'public.newsletter_secret', 'select')
    and not has_table_privilege('authenticated', 'public.newsletter_secret', 'select')      as limits_private,
  has_function_privilege('anon', 'public.subscribe_newsletter(text, text)', 'execute')      as visitors_can_sign_up,
  (select prosecdef from pg_proc where oid = 'public.subscribe_newsletter(text, text)'::regprocedure) as sign_up_runs_safely,
  public.subscribe_newsletter('not an email', 'check') = 'invalid'                          as rejects_bad_emails;
