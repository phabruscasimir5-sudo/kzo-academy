create table if not exists public.site_visits (
  id bigint generated always as identity primary key,
  visitor_id uuid not null,
  session_id uuid not null,
  path text not null check (char_length(path) between 1 and 500 and left(path, 1) = '/'),
  referrer_host text check (referrer_host is null or char_length(referrer_host) <= 253),
  created_at timestamptz not null default now()
);

create index if not exists site_visits_created_at_idx on public.site_visits (created_at desc);
create index if not exists site_visits_visitor_created_idx on public.site_visits (visitor_id, created_at desc);
create index if not exists site_visits_session_created_idx on public.site_visits (session_id, created_at desc);

alter table public.site_visits enable row level security;
revoke all on table public.site_visits from anon, authenticated;
grant insert on table public.site_visits to anon, authenticated;
grant select on table public.site_visits to authenticated;

drop policy if exists site_visits_public_insert on public.site_visits;
create policy site_visits_public_insert on public.site_visits
  for insert to anon, authenticated with check (
    visitor_id is not null and session_id is not null
    and char_length(path) between 1 and 500
    and left(path, 1) = '/'
    and (referrer_host is null or char_length(referrer_host) <= 253)
  );

drop policy if exists site_visits_admin_read on public.site_visits;
create policy site_visits_admin_read on public.site_visits
  for select to authenticated using (public.is_admin());

create or replace function public.admin_site_analytics(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_days integer := greatest(7, least(coalesce(p_days, 30), 90));
  v_result jsonb;
begin
  if not public.is_admin() then
    raise exception 'not_authorized';
  end if;

  select jsonb_build_object(
    'totals', jsonb_build_object(
      'pageviews_all', (select count(*) from public.site_visits),
      'visitors_all', (select count(distinct visitor_id) from public.site_visits),
      'pageviews_today', (select count(*) from public.site_visits where created_at >= date_trunc('day', now())),
      'visitors_today', (select count(distinct visitor_id) from public.site_visits where created_at >= date_trunc('day', now())),
      'visitors_7d', (select count(distinct visitor_id) from public.site_visits where created_at >= now() - interval '7 days'),
      'visitors_30d', (select count(distinct visitor_id) from public.site_visits where created_at >= now() - interval '30 days'),
      'active_sessions_5m', (select count(distinct session_id) from public.site_visits where created_at >= now() - interval '5 minutes')
    ),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object('day', d.day::date, 'views', coalesce(v.views, 0), 'visitors', coalesce(v.visitors, 0)) order by d.day)
      from generate_series(current_date - (v_days - 1), current_date, interval '1 day') as d(day)
      left join (
        select created_at::date as day, count(*) as views, count(distinct visitor_id) as visitors
        from public.site_visits
        where created_at >= current_date - (v_days - 1)
        group by created_at::date
      ) v on v.day = d.day::date
    ), '[]'::jsonb),
    'top_pages', coalesce((
      select jsonb_agg(jsonb_build_object('path', path, 'views', views, 'visitors', visitors) order by views desc)
      from (
        select path, count(*) as views, count(distinct visitor_id) as visitors
        from public.site_visits
        where created_at >= now() - make_interval(days => v_days)
        group by path order by count(*) desc limit 8
      ) p
    ), '[]'::jsonb),
    'referrers', coalesce((
      select jsonb_agg(jsonb_build_object('source', source, 'visits', visits) order by visits desc)
      from (
        select coalesce(nullif(referrer_host, ''), 'Direct') as source, count(*) as visits
        from public.site_visits
        where created_at >= now() - make_interval(days => v_days)
        group by coalesce(nullif(referrer_host, ''), 'Direct')
        order by count(*) desc limit 8
      ) r
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

revoke all on function public.admin_site_analytics(integer) from public, anon;
grant execute on function public.admin_site_analytics(integer) to authenticated;
