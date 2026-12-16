create or replace function public.gestock_alerts() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor_role text:=public.gestock_role();
declare today date:=(now() at time zone 'Europe/Lisbon')::date;
begin
  if actor_role is null or actor_role not in ('admin','developer') or not public.gestock_can('read') then
    raise exception 'Sem permissão para consultar alertas' using errcode='42501';
  end if;
  return jsonb_build_object(
    'expiries',(select coalesce(jsonb_agg(to_jsonb(e) order by e.expiry,e.name,e.lot),'[]') from (
      select p.name,p.brand,b.lot,b.expiry,b.central::text,b.medical::text
      from public.gestock_batches b join public.gestock_products p on p.id=b.product_id
      where (b.central>0 or b.medical>0) and b.expiry<=(today + interval '1 month')::date
    ) e),
    'minimums',(select coalesce(jsonb_agg(to_jsonb(m) order by m.name,m.brand),'[]') from (
      select p.name,p.brand,p.central_minimum minimum,coalesce(b.available,0)::text available
      from public.gestock_products p
      left join (select product_id,sum(central) available from public.gestock_batches where expiry>=today and central>0 group by product_id) b on b.product_id=p.id
      where p.central_minimum is not null and coalesce(b.available,0)<=p.central_minimum
    ) m));
end $$;
