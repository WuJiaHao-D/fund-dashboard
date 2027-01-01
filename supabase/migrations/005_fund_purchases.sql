-- Keep existing lots intact. Only new off-exchange purchases have order details.
begin;
alter table public.portfolio_holdings
  add column if not exists purchase_date date,
  add column if not exists nav_date date,
  add column if not exists purchase_amount numeric(12,2),
  add column if not exists purchase_fee numeric(12,2),
  add column if not exists after_cutoff boolean;

create or replace function private.sync_portfolio()
returns integer language plpgsql set search_path = '' as $$
declare item record; successes integer := 0; failures integer := 0;
begin
  for item in select distinct symbol from public.portfolio_holdings
    where removed_at is null and asset_type='fund' loop
    begin
      perform private.fetch_close('fund',item.symbol);
      successes := successes + 1;
    exception when others then
      failures := failures + 1;
      raise warning 'Fund NAV unavailable: %',sqlerrm;
    end;
  end loop;
  if failures > 0 and successes = 0 then raise exception 'No fund NAV available'; end if;
  return successes;
end;
$$;
revoke execute on function private.sync_portfolio() from public,anon,authenticated;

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
        and h.fee = round(h.fee,2) and h."costPrice" > 0 and h."costPrice" = round(h."costPrice",6)
        and h."afterCutoff" is not null and h."navDate" <= today
        and h."navDate" >= h."purchaseDate" + h."afterCutoff"::integer
        and h.quantity = round((h.amount - h.fee) / h."costPrice",2)) is not true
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
       where kind='fund' and symbol=h.symbol and
       (fetched_at at time zone 'Asia/Shanghai')::date=today)
    then perform private.fetch_close('fund',h.symbol); end if;
  elsif operation is distinct from 'list' then raise exception 'Unknown operation';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id',p.id,'kind',p.asset_type,'symbol',p.symbol,'name',p.name,
    'purchaseDate',p.purchase_date,'navDate',p.nav_date,'amount',p.purchase_amount,
    'fee',p.purchase_fee,'afterCutoff',p.after_cutoff,
    'quantity',p.quantity,'costPrice',p.cost_price,'price',q.price,'priceDate',q.price_date,
    'fetchedAt',q.fetched_at,'changePercent',q.change_percent
  ) order by p.created_at,p.id),'[]'::jsonb)
  from public.portfolio_holdings p left join lateral (
    select * from private.portfolio_prices where symbol=p.symbol and kind='fund'
      and (p.nav_date is null or price_date >= p.nav_date)
    order by price_date desc limit 1
  ) q on true where p.removed_at is null and p.asset_type='fund');
end;
$$;
revoke execute on function public.portfolio_api(text,text,jsonb) from public,authenticated;
grant execute on function public.portfolio_api(text,text,jsonb) to anon;
commit;
