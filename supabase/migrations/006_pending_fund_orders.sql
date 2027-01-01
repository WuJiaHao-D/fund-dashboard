-- Keep a single transaction log. An unpriced order has neither units nor a cost price.
begin;
alter table public.portfolio_holdings
  alter column quantity drop not null,
  alter column cost_price drop not null;
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.portfolio_holdings'::regclass
    and conname='portfolio_pricing_state') then
    alter table public.portfolio_holdings add constraint portfolio_pricing_state check (
      (quantity is not null and cost_price is not null)
      or (quantity is null and cost_price is null and nav_date is null and asset_type='fund'
        and purchase_date is not null and after_cutoff is not null
        and purchase_amount is not null and purchase_fee is not null
        and purchase_amount > purchase_fee and purchase_fee >= 0)
    );
  end if;
end;
$$;
alter table private.portfolio_prices add column if not exists previous_price numeric(18,6);

-- Reuse the existing daily job. Fetch contiguous NAVs so a missed run cannot
-- turn a multi-day price change into a single day's gain or misprice a late order.
create or replace function private.fetch_close(k text, s text)
returns date language plpgsql set search_path = '' as $$
declare
  cutoff date := (now() at time zone 'Asia/Shanghai')::date - 1;
  earliest date;
  oldest date;
  page_no integer := 1;
  doc jsonb;
  items jsonb;
  history jsonb := '[]'::jsonb;
  latest date;
begin
  if k is distinct from 'fund' or s is null or s !~ '^[0-9]{6}$' then
    raise exception 'Expected a fund';
  end if;
  perform extensions.http_set_curlopt('CURLOPT_CONNECTTIMEOUT_MS','4000');
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS','6500');
  select min(purchase_date + after_cutoff::integer) into earliest
    from public.portfolio_holdings where symbol=s and asset_type='fund'
    and removed_at is null and quantity is null;
  loop
    select content::jsonb into doc from extensions.http((
      'GET','https://api.fund.eastmoney.com/f10/lsjz?fundCode=' || s ||
        '&pageIndex=' || page_no || '&pageSize=20',
      array[extensions.http_header('Referer','https://fundf10.eastmoney.com/')],null,null
    )::extensions.http_request) where status=200;
    items := doc #> '{Data,LSJZList}';
    if doc->>'ErrCode' is distinct from '0' or coalesce(jsonb_array_length(items),0)=0
      or (doc->>'PageIndex')::integer is distinct from page_no
      or exists (select 1 from jsonb_array_elements(items) r
        where coalesce(r->>'DWJZ','') !~ '^[0-9]+([.][0-9]{1,6})?$'
          or (r->>'DWJZ')::numeric <= 0 or r->>'FSRQ' is null)
    then raise exception 'Invalid NAV response'; end if;
    history := history || items;
    select min((r->>'FSRQ')::date) into oldest from jsonb_array_elements(items) r;
    exit when earliest is null or oldest <= earliest
      or jsonb_array_length(history) >= (doc->>'TotalCount')::integer;
    page_no := page_no + 1;
  end loop;

  select max((r->>'FSRQ')::date) into latest from jsonb_array_elements(history) r
    where (r->>'FSRQ')::date <= cutoff;
  if latest is null or latest < (select max(price_date) from private.portfolio_prices
    where kind='fund' and symbol=s) then raise exception 'Missing or stale NAV'; end if;

  insert into private.portfolio_prices(kind,symbol,price_date,price,change_percent,previous_price)
  select 'fund',s,d,v,pct,lag(v) over (order by d)
  from (
    select (r->>'FSRQ')::date d, (r->>'DWJZ')::numeric v,
      case when r->>'JZZZL' ~ '^[+-]?[0-9]+([.][0-9]+)?$' then (r->>'JZZZL')::numeric end pct
    from jsonb_array_elements(history) r
  ) quotes where d <= cutoff
  on conflict(kind,symbol,price_date) do update
    set price=excluded.price,change_percent=excluded.change_percent,fetched_at=now(),
      previous_price=coalesce(excluded.previous_price,private.portfolio_prices.previous_price);

  if earliest <= latest then
    with matched as (
      select p.id,q.price_date,q.price,round((p.purchase_amount-p.purchase_fee)/q.price,2) units
      from public.portfolio_holdings p cross join lateral (
        select price_date,price from private.portfolio_prices
          where kind='fund' and symbol=s and fetched_at=now()
            and price_date >= p.purchase_date + p.after_cutoff::integer
          order by price_date limit 1
      ) q where p.asset_type='fund' and p.symbol=s and p.removed_at is null and p.quantity is null
        and p.purchase_date + p.after_cutoff::integer >= earliest
    )
    update public.portfolio_holdings p
      set quantity=m.units,cost_price=m.price,nav_date=m.price_date,updated_at=now()
      from matched m where p.id=m.id and p.quantity is null and p.removed_at is null and m.units>0;
  end if;
  return latest;
end;
$$;
revoke execute on function private.fetch_close(text,text) from public,anon,authenticated;

create or replace function public.portfolio_api(access_token text, operation text, payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  h record;
  today date := (now() at time zone 'Asia/Shanghai')::date;
begin
  if not exists (select 1 from private.portfolio_access
    where token_hash=encode(sha256(convert_to(access_token,'UTF8')),'hex'))
  then raise exception 'Access denied' using errcode='42501'; end if;
  if operation='purchase' then
    select * into h from jsonb_to_record(payload) as x(
      id uuid,symbol text,name text,amount numeric,fee numeric,"purchaseDate" date,
      "navDate" date,"afterCutoff" boolean,"costPrice" numeric,quantity numeric);
    if (h.amount > h.fee and h.fee >= 0 and h.amount = round(h.amount,2)
        and h.fee = round(h.fee,2) and h."purchaseDate" <= today
        and h."afterCutoff" is not null and (
          (h."costPrice" is null and h.quantity is null and h."navDate" is null)
          or (h."costPrice" > 0 and h."costPrice" = round(h."costPrice",6)
            and h."navDate" <= today
            and h."navDate" >= h."purchaseDate" + h."afterCutoff"::integer
            and h.quantity = round((h.amount - h.fee) / h."costPrice",2)))) is not true
    then raise exception 'Invalid fund purchase'; end if;
    insert into public.portfolio_holdings(id,symbol,name,asset_type,quantity,cost_price,
      purchase_date,nav_date,purchase_amount,purchase_fee,after_cutoff)
    values(h.id,h.symbol,h.name,'fund',h.quantity,h."costPrice",
      h."purchaseDate",h."navDate",h.amount,h.fee,h."afterCutoff")
    on conflict(id) do nothing;
  elsif operation='remove' then
    update public.portfolio_holdings set removed_at=now(),updated_at=now()
      where id=(payload->>'id')::uuid and removed_at is null and asset_type='fund';
  elsif operation='initial' then
    select symbol into h from public.portfolio_holdings
      where id=(payload->>'id')::uuid and removed_at is null and asset_type='fund';
    if found and not exists (select 1 from private.portfolio_prices
       where kind='fund' and symbol=h.symbol and previous_price is not null and
       (fetched_at at time zone 'Asia/Shanghai')::date=today)
    then perform private.fetch_close('fund',h.symbol); end if;
  elsif operation is distinct from 'list' then raise exception 'Unknown operation';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id',p.id,'kind',p.asset_type,'symbol',p.symbol,'name',p.name,
    'purchaseDate',p.purchase_date,'navDate',p.nav_date,'amount',p.purchase_amount,
    'fee',p.purchase_fee,'afterCutoff',p.after_cutoff,
    'status',case when p.quantity is null then 'pending' else 'confirmed' end,
    'previousPrice',q.previous_price,'quantity',p.quantity,'costPrice',p.cost_price,'price',q.price,'priceDate',q.price_date,
    'fetchedAt',q.fetched_at,'changePercent',q.change_percent
  ) order by p.created_at,p.id),'[]'::jsonb)
  from public.portfolio_holdings p left join lateral (
    select * from private.portfolio_prices where symbol=p.symbol and kind='fund'
      and p.quantity is not null and (p.nav_date is null or price_date >= p.nav_date)
    order by price_date desc limit 1
  ) q on true where p.removed_at is null and p.asset_type='fund');
end;
$$;
revoke execute on function public.portfolio_api(text,text,jsonb) from public,authenticated;
grant execute on function public.portfolio_api(text,text,jsonb) to anon;
commit;
