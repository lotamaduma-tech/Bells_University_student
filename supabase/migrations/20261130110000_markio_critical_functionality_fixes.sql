-- MARKIO: restore secure announcement publishing, optional signup photos,
-- record legal acceptance, keep admin search empty until a query, and scope role requests.
begin;

-- The announcement RPC was changed to SECURITY INVOKER while direct INSERT on
-- markio_announcements is revoked and no INSERT policy exists. Keep direct table
-- writes blocked; restore the narrowly guarded SECURITY DEFINER RPC instead.
alter function public.markio_publish_announcement(text,text,text,uuid) security definer;
revoke all on function public.markio_publish_announcement(text,text,text,uuid) from public, anon;
grant execute on function public.markio_publish_announcement(text,text,text,uuid) to authenticated;

-- Profile photos are optional at signup. Keep ownership checks whenever a path is supplied.
create or replace function public.complete_profile(
  display_name_value text,
  bio_value text,
  photo_path_value text,
  interests_value text[],
  sports_value text[],
  likes_value text[],
  dislikes_value text[],
  intention_value public.relationship_intention
)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor uuid := auth.uid();
  result public.profiles;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if char_length(trim(coalesce(display_name_value,''))) not between 2 and 50 then
    raise exception 'Name must be 2 to 50 characters';
  end if;
  if char_length(coalesce(bio_value,'')) > 500 then raise exception 'Bio is too long'; end if;
  if coalesce(cardinality(interests_value),0)>20
    or coalesce(cardinality(sports_value),0)>15
    or coalesce(cardinality(likes_value),0)>30
    or coalesce(cardinality(dislikes_value),0)>30 then
    raise exception 'Too many profile selections';
  end if;
  if photo_path_value is not null
    and split_part(photo_path_value,'/',1) <> actor::text then
    raise exception 'Profile photos must be uploaded to your own folder';
  end if;
  if not exists(
    select 1 from public.private_profile_data pp
    where pp.user_id=actor
      and pp.date_of_birth <= (current_date - interval '16 years')::date
  ) then
    raise exception 'MARKIO is available to Bells University students aged 16 or older';
  end if;
  update public.profiles set
    age=(select extract(year from age(current_date,pp.date_of_birth))::smallint
         from public.private_profile_data pp where pp.user_id=actor),
    display_name=trim(display_name_value),
    bio=coalesce(bio_value,''),
    photo_path=photo_path_value,
    interests=coalesce(interests_value,'{}'),
    sports=coalesce(sports_value,'{}'),
    likes=coalesce(likes_value,'{}'),
    dislikes=coalesce(dislikes_value,'{}'),
    relationship_intention=intention_value,
    university='Bells University of Technology',
    status='active',
    updated_at=now()
  where id=actor returning * into result;
  return result;
end;
$function$;

revoke all on function public.complete_profile(text,text,text,text[],text[],text[],text[],public.relationship_intention) from public,anon;
grant execute on function public.complete_profile(text,text,text,text[],text[],text[],text[],public.relationship_intention) to authenticated;

-- Announcements are mandatory in-app notices for every selected recipient; personal
-- notification preferences must not suppress them. Keep the existing push enqueue trigger.
create or replace function public.markio_emit_notification(
  p_recipient uuid,p_actor uuid,p_kind text,p_category text,p_title text,
  p_body text,p_path text,p_dedupe text,p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_recipient is null then return; end if;
  if p_category not in ('account_security','admin','announcements') then
    if exists(
      select 1 from public.markio_notification_preferences pref
      where pref.user_id=p_recipient and
        ((p_category='orders' and not pref.order_notifications)
         or (p_category='seller_activity' and not pref.seller_activity)
         or (p_category='product_updates' and not pref.product_updates))
    ) then return; end if;
  end if;
  insert into public.markio_notifications(
    recipient_id,actor_id,kind,category,title,body,target_path,dedupe_key,metadata
  ) values(
    p_recipient,p_actor,p_kind,p_category,p_title,
    case when p_category='announcements' then coalesce(p_body,'') else left(coalesce(p_body,''),1000) end,coalesce(p_path,'/'),p_dedupe,coalesce(p_metadata,'{}'::jsonb)
  ) on conflict(recipient_id,dedupe_key) do nothing;
end;
$function$;
revoke all on function public.markio_emit_notification(uuid,uuid,text,text,text,text,text,text,jsonb) from public,anon,authenticated;

-- Student search is intentionally empty until a meaningful name/username query is supplied.
create or replace function private.admin_list_marketplace_users(search_text text default null)
returns table(user_id uuid, display_name text, username text, admin_role text, seller_status text)
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if (select auth.uid()) is null
    or not exists(select 1 from public.bellsconnect_admins a where a.user_id=(select auth.uid())) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  if char_length(trim(coalesce(search_text,''))) < 2 then return; end if;
  return query
    select p.id,p.display_name,p.username,a.role,sp.status
    from public.profiles p
    left join public.bellsconnect_admins a on a.user_id=p.id
    left join public.seller_profiles sp on sp.user_id=p.id
    where p.display_name ilike '%'||trim(search_text)||'%'
       or p.username ilike '%'||trim(search_text)||'%'
    order by p.display_name nulls last
    limit 100;
end;
$function$;

-- Extend the existing request type constraint without changing the existing request types.
alter table public.marketplace_account_requests
  drop constraint if exists marketplace_account_requests_request_type_check;
alter table public.marketplace_account_requests
  add constraint marketplace_account_requests_request_type_check
  check (request_type = any(array['deactivation','deletion','support','admin_privilege']::text[]));

-- Existing Account Requests are deactivation, deletion and support. Admin privilege
-- requests are a separate request type and can only be reviewed by the Super Admin.
drop policy if exists "Admins update account requests" on public.marketplace_account_requests;
drop policy if exists "Admins update non-role account requests" on public.marketplace_account_requests;
drop policy if exists "Super admins update admin privilege requests" on public.marketplace_account_requests;
create policy "Admins update non-role account requests"
on public.marketplace_account_requests for update to authenticated
using (
  request_type <> 'admin_privilege'
  and exists(select 1 from public.bellsconnect_admins a where a.user_id=(select auth.uid()))
)
with check (
  request_type <> 'admin_privilege'
  and exists(select 1 from public.bellsconnect_admins a where a.user_id=(select auth.uid()))
);
create policy "Super admins update admin privilege requests"
on public.marketplace_account_requests for update to authenticated
using (
  request_type = 'admin_privilege'
  and exists(select 1 from public.bellsconnect_admins a where a.user_id=(select auth.uid()) and a.role='super_admin')
)
with check (
  request_type = 'admin_privilege'
  and exists(select 1 from public.bellsconnect_admins a where a.user_id=(select auth.uid()) and a.role='super_admin')
);

-- Immutable evidence of the policy versions accepted at account creation.
create table if not exists public.marketplace_legal_acceptances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  terms_version text not null,
  privacy_version text not null,
  accepted_at timestamptz not null default now(),
  unique(user_id,terms_version,privacy_version)
);
alter table public.marketplace_legal_acceptances enable row level security;
drop policy if exists "Users read own legal acceptances" on public.marketplace_legal_acceptances;
create policy "Users read own legal acceptances"
on public.marketplace_legal_acceptances for select to authenticated
using(user_id=(select auth.uid()));
revoke all on public.marketplace_legal_acceptances from public,anon,authenticated;
grant select on public.marketplace_legal_acceptances to authenticated;

create or replace function public.record_markio_legal_acceptance_on_signup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  accepted_terms text := coalesce(new.raw_user_meta_data->>'markio_terms_accepted','false');
  terms_version_value text := new.raw_user_meta_data->>'markio_terms_version';
  privacy_version_value text := new.raw_user_meta_data->>'markio_privacy_version';
begin
  if accepted_terms <> 'true'
    or terms_version_value <> '2026-11-30'
    or privacy_version_value <> '2026-11-30' then
    raise exception 'MARKIO Terms of Service and Privacy Policy acceptance is required';
  end if;
  insert into public.marketplace_legal_acceptances(user_id,terms_version,privacy_version)
  values(new.id,terms_version_value,privacy_version_value)
  on conflict(user_id,terms_version,privacy_version) do nothing;
  return new;
end;
$function$;
revoke all on function public.record_markio_legal_acceptance_on_signup() from public,anon,authenticated;
drop trigger if exists markio_record_legal_acceptance on auth.users;
create trigger markio_record_legal_acceptance
after insert on auth.users
for each row execute function public.record_markio_legal_acceptance_on_signup();

commit;
