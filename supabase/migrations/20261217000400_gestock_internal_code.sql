begin;
-- Keep the physical column for older clients and the existing replenishment queries.
alter table public.gestock_products drop constraint gestock_products_restock_order_check;
alter table public.gestock_products alter column restock_order drop default;
with numbered as (
 select id,row_number() over(order by restock_order,name,brand,id)::integer as code
 from public.gestock_products where not archived
)
update public.gestock_products p set restock_order=n.code from numbered n where p.id=n.id;
alter table public.gestock_products add constraint gestock_positive_code check(restock_order>0);
create unique index gestock_active_code on public.gestock_products(restock_order) where not archived;

create function public.gestock_assign_code() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' then
   new.restock_order:=old.restock_order;
   if new.archived=old.archived then return new; end if;
 end if;
 -- Serialize releases, restores and allocations across sessions.
 perform pg_advisory_xact_lock(17520,0);
 if tg_op='UPDATE' then
   if new.archived or not exists(select 1 from public.gestock_products
     where not archived and restock_order=old.restock_order) then return new; end if;
 end if;
 select coalesce(min(code+1),1) into new.restock_order
 from (
   select 0 as code
   union all select restock_order from public.gestock_products where not archived
 ) used
 where not exists(select 1 from public.gestock_products p
   where not p.archived and p.restock_order=used.code+1);
 return new;
end $$;
revoke all on function public.gestock_assign_code() from public,anon,authenticated;
create trigger gestock_assign_code before insert or update of archived,restock_order
 on public.gestock_products for each row execute function public.gestock_assign_code();

-- Accept the legacy parameter without allowing callers to overwrite the code.
create or replace function public.gestock_material_plan(p_product uuid,p_supplier uuid,p_minimum integer,p_target integer,p_order integer default null)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(public.gestock_manager() and public.gestock_can('stock'),false) then
   raise exception 'Sem permissão para configurar materiais' using errcode='42501';
 end if;
 if p_minimum<0 or p_target is null or p_target not between 0 and 999 then
   raise exception 'Confirma as quantidades';
 end if;
 update public.gestock_products set supplier_id=p_supplier,central_minimum=p_minimum,target=p_target
   where id=p_product and not archived;
 if not found then raise exception 'Material inexistente'; end if;
end $$;
commit;
