-- Additive only: rate-limit shared-password attempts without touching portfolio data.
begin;

create schema if not exists private;

create table if not exists private.portfolio_login_attempts (
  key_hash text primary key check (key_hash ~ '^[0-9a-f]{64}$'),
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  window_started_at timestamptz not null default now(),
  blocked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table private.portfolio_login_attempts enable row level security;
revoke all on private.portfolio_login_attempts from public, anon, authenticated;

create or replace function public.portfolio_login_reserve(
  p_key_hash text,
  p_max_attempts integer default 6
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  attempt_time timestamptz := clock_timestamp();
  attempt private.portfolio_login_attempts%rowtype;
  next_count integer;
  next_window timestamptz;
  next_block timestamptz;
begin
  if p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid rate-limit key';
  end if;
  if p_max_attempts < 2 or p_max_attempts > 100 then
    raise exception 'Invalid rate-limit threshold';
  end if;

  insert into private.portfolio_login_attempts
    (key_hash, failed_attempts, window_started_at, blocked_until, updated_at)
  values (p_key_hash, 1, attempt_time, null, attempt_time)
  on conflict (key_hash) do nothing;

  select * into attempt
  from private.portfolio_login_attempts
  where key_hash = p_key_hash
  for update;

  if attempt.blocked_until is not null and attempt.blocked_until > attempt_time then
    return jsonb_build_object(
      'allowed', false,
      'retry_after', greatest(
        1,
        ceil(extract(epoch from (attempt.blocked_until - attempt_time)))::integer
      )
    );
  end if;

  if attempt.window_started_at <= attempt_time - interval '15 minutes' then
    update private.portfolio_login_attempts
    set failed_attempts = 1,
        window_started_at = attempt_time,
        blocked_until = null,
        updated_at = attempt_time
    where key_hash = p_key_hash;
    return jsonb_build_object('allowed', true);
  end if;

  next_count := attempt.failed_attempts + 1;
  next_window := attempt.window_started_at;
  next_block := case
    when next_count >= p_max_attempts then attempt_time + interval '15 minutes'
    else null
  end;

  update private.portfolio_login_attempts
  set failed_attempts = next_count,
      window_started_at = next_window,
      blocked_until = next_block,
      updated_at = attempt_time
  where key_hash = p_key_hash;

  return jsonb_build_object(
    'allowed', next_block is null,
    'retry_after', case
      when next_block is not null then
        greatest(1, ceil(extract(epoch from (next_block - attempt_time)))::integer)
      else 0
    end
  );
end;
$$;

create or replace function public.portfolio_login_success(p_key_hash text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid rate-limit key';
  end if;
  delete from private.portfolio_login_attempts
  where key_hash = p_key_hash;
end;
$$;

revoke execute on function public.portfolio_login_reserve(text, integer)
  from public, anon, authenticated;
revoke execute on function public.portfolio_login_success(text)
  from public, anon, authenticated;
grant execute on function public.portfolio_login_reserve(text, integer) to service_role;
grant execute on function public.portfolio_login_success(text) to service_role;

commit;
