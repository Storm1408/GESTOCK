begin;
create unique index gestock_active_material_name_brand on public.gestock_products(name,brand) where not archived;
alter table public.gestock_products drop constraint gestock_products_name_brand_key;

create or replace function public.gestock_restore(p_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare r public.gestock_recycle; loc text; amount bigint; s public.gestock_suppliers;
begin
 if not public.gestock_manager() then raise exception 'Sem autorização.'; end if;
 select * into r from public.gestock_recycle where id=p_id and restored_at is null;
 if not found or not public.gestock_can(r.permission) then raise exception 'Registo indisponível ou sem permissão.'; end if;
 if r.kind='lot' then
   perform 1 from public.gestock_products where id=(select product_id from public.gestock_batches where id=r.original_id) for update;
   perform 1 from public.gestock_batches where id=r.original_id for update;
 end if;
 update public.gestock_recycle set restored_at=clock_timestamp(),restored_by=auth.uid()
 where id=p_id and restored_at is null and not changed;
 if not found then raise exception 'O registo já foi restaurado ou o saldo mudou.'; end if;
 if r.kind='material' then
   begin
     update public.gestock_products set archived=false where id=r.original_id and archived;
     if not found then raise exception 'Material indisponível.'; end if;
   exception when unique_violation then
     raise exception 'Já existe um material ativo com o mesmo nome e marca. Altera ou elimina o material ativo antes de restaurar.';
   end;
 elsif r.kind='supplier' then
   s:=jsonb_populate_record(null::public.gestock_suppliers,r.payload->'supplier');
   insert into public.gestock_suppliers select s.*;
   update public.gestock_products set supplier_id=s.id where supplier_id is null
    and id in (select value::uuid from jsonb_array_elements_text(r.payload->'products'));
 elsif r.kind='order' then
   update public.gestock_orders set archived=false where id=r.original_id and archived;
   if not found then raise exception 'Encomenda indisponível.'; end if;
 elsif r.kind='vehicle' then
   update public.gestock_vehicles set active=true where id=r.original_id and not active;
   if not found then raise exception 'Veículo indisponível.'; end if;
 elsif r.kind='lot' then
   loc:=r.payload->>'location'; amount:=(r.payload->>'amount')::bigint;
   update public.gestock_batches set central=case when loc='central' then amount else central end,
     medical=case when loc='medical' then amount else medical end
     where id=r.original_id and (case when loc='central' then central else medical end)=0;
   if not found then raise exception 'O saldo mudou. Confirma o stock físico.'; end if;
   insert into public.gestock_adjustments(batch_id,location,previous_quantity,quantity,reason,actor)
   values(r.original_id,loc,0,amount,'Restauro da reciclagem '||p_id,auth.uid());
 end if;
 insert into public.item_audit(actor_id,actor_email,action,item_name)
 select id,email,'stock:RESTORE',r.label||' · '||p_id from auth.users where id=auth.uid();
exception when unique_violation then raise exception 'Já existe um registo ativo com o mesmo nome.';
end $$;
commit;
