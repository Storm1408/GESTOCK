begin;
create table public.gestock_orders (
 id uuid primary key,
 order_year integer not null,
 serial_no integer not null check(serial_no between 1 and 9999),
 unique(order_year,serial_no),
 supplier jsonb not null,
 items jsonb not null,
 revision integer not null default 1,
 created_at timestamptz not null default now(),
 created_by uuid not null,
 updated_by uuid not null,
 updated_at timestamptz not null default now(),
 number text generated always as ('NE '||lpad(serial_no::text,4,'0')||'/'||right(order_year::text,2)) stored
);
alter table public.gestock_orders enable row level security;
revoke all on public.gestock_orders from public,anon,authenticated;

create function public.gestock_orders_data() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not coalesce(public.gestock_role() in ('admin','developer') and public.gestock_can('reports'),false)
 then raise exception 'Sem permissão para consultar encomendas'; end if;
 return jsonb_build_object(
 'suppliers',(select coalesce(jsonb_agg(to_jsonb(s) order by name),'[]') from public.gestock_suppliers s),
 'products',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'brand',brand,'supplier_id',supplier_id) order by name,brand),'[]') from public.gestock_products where supplier_id is not null),
 'orders',(select coalesce(jsonb_agg(to_jsonb(o) order by order_year desc,serial_no desc),'[]') from public.gestock_orders o));
end $$;

create function public.gestock_save_order(p_id uuid,p_supplier uuid,p_revision integer,p_items jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 y integer:=extract(year from now() at time zone 'Europe/Lisbon');
 n integer;
 company jsonb;
 rows_data jsonb;
 saved public.gestock_orders;
begin
 if not coalesce(public.gestock_role() in ('admin','developer') and public.gestock_can('reports'),false)
 then raise exception 'Sem permissão para guardar encomendas'; end if;
 if p_id is null or p_revision is null or p_revision<0 or jsonb_typeof(p_items) is distinct from 'array'
 or jsonb_array_length(p_items) not between 1 and 10000 then raise exception 'Seleciona pelo menos um material.'; end if;
 select to_jsonb(s) into company from public.gestock_suppliers s where id=p_supplier for share;
 if not found then raise exception 'Fornecedor indisponível.'; end if;
 select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'brand',p.brand,'quantity',i.quantity,'unit',i.unit) order by p.name,p.brand)
 into rows_data
 from jsonb_to_recordset(p_items) i(id uuid,quantity numeric,unit text)
 join public.gestock_products p on p.id=i.id and p.supplier_id=p_supplier
 where i.unit in ('unidades','caixas','peças','embalagens','litros','rolos')
 and i.quantity between 0.001 and 2147483647 and i.quantity=round(i.quantity,case when i.unit='litros' then 3 else 0 end)
 having count(distinct p.id)=jsonb_array_length(p_items);
 if rows_data is null then raise exception 'Verifica os materiais, quantidades e tipologias.'; end if;
 if p_revision=0 then
   perform pg_advisory_xact_lock(17520,y);
   select coalesce(max(serial_no)+1,1) into n from public.gestock_orders where order_year=y;
   if n>9999 then raise exception 'Numeração anual esgotada.'; end if;
   insert into public.gestock_orders(id,order_year,serial_no,supplier,items,created_by,updated_by)
   values(p_id,y,n,company,rows_data,auth.uid(),auth.uid()) returning * into saved;
 else
   update public.gestock_orders set items=rows_data,revision=revision+1,updated_by=auth.uid(),updated_at=now()
   where id=p_id and revision=p_revision and supplier->>'id'=p_supplier::text returning * into saved;
   if not found then raise exception 'Encomenda alterada. Volta a abrir a lista antes de editar.'; end if;
 end if;
 return to_jsonb(saved);
end $$;
revoke all on function public.gestock_orders_data(),public.gestock_save_order(uuid,uuid,integer,jsonb) from public,anon;
grant execute on function public.gestock_orders_data(),public.gestock_save_order(uuid,uuid,integer,jsonb) to authenticated;
commit;
