-- =====================================================================
-- Curvana & Co — customer accounts (STEP 5 of 7)
--
-- Run AFTER 01_schema.sql and 02_seed.sql: Supabase → SQL Editor →
-- New query → paste this whole file → Run. Safe to run again.
--
-- Adds two things. Everything else customer accounts need (profiles,
-- wishlists and their security rules) is already in 01_schema.sql.
--
--   1. site_settings.customer_accounts: the on/off switch in the admin
--      dashboard (Site settings → Customer accounts). Starts OFF.
--      It only shows or hides the Sign in / My account features on the
--      website. The security rules below and in 01_schema.sql apply
--      whether it's on or off.
--
--   2. delete_my_account(): lets a signed-in customer delete their OWN
--      account (My account → Delete my account). The website's key can't
--      delete accounts by itself, so this small function does it, and
--      only ever for the person who calls it.
--        * profile (name, phone, address) and wishlist: deleted with it
--        * orders: KEPT for the shop's records. They stop being linked to
--          the account (orders.user_id becomes empty, see 01_schema.sql 1f)
--          but keep the name, phone and address the order was sent to.
--        * admins can't delete themselves here, so the shop can't lose
--          its only admin by accident. Remove the admin row first (README).
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. The "Customer accounts" switch (OFF until you turn it on)
--    Readable by everyone like the other settings; only admins can change
--    it (the existing site_settings rules in 01_schema.sql, 3b).
-- ---------------------------------------------------------------------
alter table public.site_settings
  add column if not exists customer_accounts boolean not null default false;


-- ---------------------------------------------------------------------
-- 2. delete_my_account()
--    security definer: runs with the owner's rights, because deleting a
--    sign-in account (auth.users) needs them. It takes no arguments and
--    always uses auth.uid(), the person who is signed in, so nobody can
--    use it to delete someone else's account.
-- ---------------------------------------------------------------------
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Please sign in first.' using errcode = '28000';
  end if;

  if exists (select 1 from public.admins where user_id = me) then
    raise exception 'Admin accounts can''t be deleted from the website.' using errcode = '42501';
  end if;

  -- profiles and wishlists are deleted with the account (on delete cascade);
  -- orders keep their details and lose only the link (on delete set null)
  delete from auth.users where id = me;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;


-- Check: should show customer_accounts = false and can_delete = true
select (select customer_accounts from public.site_settings) as customer_accounts,
       has_function_privilege('authenticated', 'public.delete_my_account()', 'execute') as can_delete;
