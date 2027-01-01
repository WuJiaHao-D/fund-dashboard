-- Single-owner portfolio. The public API key alone cannot read holdings or quote history.
create extension if not exists pg_cron;
create extension if not exists http with schema extensions;
create schema if not exists private;

create table if not exists public.portfolio_holdings (
  id uuid primary key default gen_random_uuid(),
  symbol text not null check (symbol ~ '^[0-9]{6}$'),
  name text not null,
  asset_type text not null check (asset_type in ('stock','etf','fund')),
  quantity numeric(20,6) not null check (quantity > 0),
  cost_price numeric(18,6) not null check (cost_price > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.portfolio_holdings add column if not exists removed_at timestamptz;
alter table public.portfolio_holdings enable row level security;
drop policy if exists "public can read portfolio holdings" on public.portfolio_holdings;
revoke all on public.portfolio_holdings from public, anon, authenticated;

create table if not exists private.portfolio_access (
  singleton boolean primary key default true check (singleton),
  token_hash text not null check (length(token_hash)=64)
);
create table if not exists private.portfolio_prices (
  kind text not null, symbol text not null, price_date date not null,
  price numeric(18,6) not null check (price > 0),
  name text, fetched_at timestamptz not null default now(),
  primary key (kind,symbol,price_date)
);
alter table private.portfolio_access enable row level security;
alter table private.portfolio_prices enable row level security;
revoke all on private.portfolio_access, private.portfolio_prices from public, anon, authenticated;

create or replace function private.fetch_close(k text, s text)
returns date language plpgsql set search_path = ''
as $$
declare
  cutoff date := (now() at time zone 'Asia/Shanghai')::date - 1;
  doc jsonb;
  label text;
  d date;
  v numeric;
  bar text;
  secid text;
begin
  perform extensions.http_set_curlopt('CURLOPT_CONNECTTIMEOUT_MS','4000');
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS','6500');
  if s !~ '^[0-9]{6}$' or k not in ('stock','etf','fund') then
    raise exception 'Invalid instrument';
  end if;
  if k = 'fund' then
    select content::jsonb into doc from extensions.http((
      'GET','https://api.fund.eastmoney.com/f10/lsjz?fundCode=' || s || '&pageIndex=1&pageSize=3',
      array[extensions.http_header('Referer','https://fundf10.eastmoney.com/')],null,null
    )::extensions.http_request) where status=200;
    select (r->>'FSRQ')::date,(r->>'DWJZ')::numeric into d,v
    from jsonb_array_elements(doc #> '{Data,LSJZList}') r
    where (r->>'FSRQ')::date <= cutoff and r->>'DWJZ' ~ '^[0-9]+([.][0-9]+)?$'
    order by 1 desc limit 1;
  else
    secid := case when s ~ '^[56]' then '1.' else '0.' end || s;
    select content::jsonb->'data' into doc from extensions.http_get(
      'https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=' || secid ||
      '&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56&klt=101&fqt=0&end=' ||
      to_char(cutoff,'YYYYMMDD') || '&lmt=2'
    ) where status=200;
    if doc->>'code' is distinct from s then raise exception 'Missing instrument'; end if;
    label := doc->>'name';
    bar := doc #>> '{klines,-1}';
    d := split_part(bar,',',1)::date;
    v := split_part(bar,',',3)::numeric;
  end if;
  if d is null or d > cutoff or v is null or v <= 0 or
     d < (select max(price_date) from private.portfolio_prices where kind=k and symbol=s)
  then raise exception 'Missing or outdated closing price'; end if;
  insert into private.portfolio_prices(kind,symbol,price_date,price,name)
  values(k,s,d,v,label)
  on conflict(kind,symbol,price_date) do update
  set price=excluded.price, name=excluded.name, fetched_at=now();
  return d;
end;
$$;

-- One request per held instrument. Failure on one symbol keeps the previous price.
create or replace function private.sync_portfolio()
returns integer language plpgsql set search_path = '' as $$
declare item record; successes integer := 0; failures integer := 0;
begin
  for item in select distinct asset_type,symbol from public.portfolio_holdings where removed_at is null loop
    begin
      perform private.fetch_close(item.asset_type,item.symbol);
      successes := successes + 1;
    exception when others then
      failures := failures + 1;
      raise warning 'Closing price unavailable: %',sqlerrm;
    end;
  end loop;
  if failures > 0 and successes = 0 then raise exception 'No closing prices available'; end if;
  return successes;
end;
$$;
revoke execute on function private.fetch_close(text,text), private.sync_portfolio() from public,anon,authenticated;

-- Import keeps the browser UUID. Removed lots cannot be recreated by a stale browser.
create or replace function public.portfolio_api(access_token text, operation text, payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare h record;
begin
  if not exists (select 1 from private.portfolio_access
    where token_hash=encode(sha256(convert_to(access_token,'UTF8')),'hex'))
  then raise exception 'Access denied' using errcode='42501'; end if;
  if operation='save' then
    insert into public.portfolio_holdings(id,symbol,name,asset_type,quantity,cost_price)
    select id,symbol,name,kind,quantity,"costPrice" from jsonb_to_recordset(payload)
      as p(id uuid,symbol text,name text,kind text,quantity numeric,"costPrice" numeric)
    on conflict(id) do nothing;
  elsif operation='remove' then
    update public.portfolio_holdings set removed_at=now(),updated_at=now()
      where id=(payload->>'id')::uuid and removed_at is null;
  elsif operation='initial' then
    select asset_type,symbol into h from public.portfolio_holdings
      where id=(payload->>'id')::uuid and removed_at is null;
    if found and not exists (select 1 from private.portfolio_prices
       where kind=h.asset_type and symbol=h.symbol and
       (fetched_at at time zone 'Asia/Shanghai')::date=(now() at time zone 'Asia/Shanghai')::date)
    then perform private.fetch_close(h.asset_type,h.symbol); end if;
  elsif operation is distinct from 'list' then raise exception 'Unknown operation';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id',p.id,'kind',p.asset_type,'symbol',p.symbol,'name',coalesce(nullif(p.name,p.symbol),q.name,p.name),
    'quantity',p.quantity,'costPrice',p.cost_price,'price',q.price,'priceDate',q.price_date,
    'fetchedAt',q.fetched_at
  ) order by p.created_at,p.id),'[]'::jsonb)
  from public.portfolio_holdings p left join lateral (
    select * from private.portfolio_prices where symbol=p.symbol and kind=p.asset_type
    order by price_date desc limit 1
  ) q on true where p.removed_at is null);
end;
$$;
revoke execute on function public.portfolio_api(text,text,jsonb) from public,authenticated;
grant execute on function public.portfolio_api(text,text,jsonb) to anon;

select cron.schedule('fund-dashboard-daily-portfolio','0 16 * * *','select private.sync_portfolio()');
