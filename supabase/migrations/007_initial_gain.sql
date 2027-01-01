-- NULL keeps legacy fee/quantity valuation intact. New cash orders have gain 0.
-- An imported holding has a baseline NAV date and no invented purchase date.
begin;
alter table public.portfolio_holdings add column if not exists initial_gain numeric(12,2);

create or replace function public.portfolio_api(access_token text, operation text, payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  h record;
  beijing timestamp := now() at time zone 'Asia/Shanghai';
  imported boolean;
begin
  if not exists (select 1 from private.portfolio_access
    where token_hash=encode(sha256(convert_to(access_token,'UTF8')),'hex'))
  then raise exception 'Access denied' using errcode='42501'; end if;

  if operation='purchase' then
    select * into h from jsonb_to_record(payload) as x(
      id uuid,symbol text,name text,amount numeric,"initialGain" numeric,"purchaseDate" date,
      "navDate" date,"afterCutoff" boolean,"costPrice" numeric,quantity numeric,
      "previousPrice" numeric,"changePercent" numeric);
    imported := h."purchaseDate" is null;
    if (h.amount > 0 and h.amount = round(h.amount,2)
        and h."initialGain" = round(h."initialGain",2) and h.amount + h."initialGain" > 0
        and h.id is not null and h.symbol ~ '^[0-9]{6}$' and length(h.name) > 0) is not true
    then raise exception 'Invalid principal or gain'; end if;
    if imported then
      if (h."afterCutoff" is null and h."navDate" <= beijing::date
          and h."costPrice" > 0 and h."costPrice" = round(h."costPrice",6)
          and h.quantity > 0 and h.quantity = round((h.amount + h."initialGain") / h."costPrice",6)) is not true
      then raise exception 'Invalid opening NAV'; end if;
    else
      if (h."initialGain" = 0 and h."costPrice" is null and h.quantity is null and h."navDate" is null
          and h."purchaseDate" = beijing::date and h."afterCutoff" = (beijing::time >= time '15:00')) is not true
      then raise exception 'Order timing changed' using errcode='PT409'; end if;
    end if;

    insert into public.portfolio_holdings(id,symbol,name,asset_type,quantity,cost_price,
      purchase_date,nav_date,purchase_amount,purchase_fee,after_cutoff,initial_gain)
    values(h.id,h.symbol,h.name,'fund',h.quantity,h."costPrice",
      h."purchaseDate",h."navDate",h.amount,0,h."afterCutoff",h."initialGain")
    on conflict(id) do nothing;

    -- Show the imported balance immediately, even before this fund's first cron run.
    if found and imported then
      insert into private.portfolio_prices(kind,symbol,price_date,price,previous_price,change_percent)
      values('fund',h.symbol,h."navDate",h."costPrice",h."previousPrice",h."changePercent")
      on conflict(kind,symbol,price_date) do nothing;
      if exists (select 1 from private.portfolio_prices where kind='fund' and symbol=h.symbol
          and (price_date > h."navDate" or (price_date=h."navDate" and price<>h."costPrice")))
      then raise exception 'Opening NAV changed' using errcode='PT409'; end if;
    end if;
  elsif operation='remove' then
    update public.portfolio_holdings set removed_at=now(),updated_at=now()
      where id=(payload->>'id')::uuid and removed_at is null and asset_type='fund';
  elsif operation is distinct from 'list' then raise exception 'Unknown operation';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id',p.id,'kind',p.asset_type,'symbol',p.symbol,'name',p.name,
    'purchaseDate',p.purchase_date,'navDate',p.nav_date,'amount',p.purchase_amount,
    'initialGain',p.initial_gain,'fee',p.purchase_fee,'afterCutoff',p.after_cutoff,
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
