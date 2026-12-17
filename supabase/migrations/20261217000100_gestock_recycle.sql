begin;
alter table public.gestock_products add column archived boolean not null default false;
create table public.gestock_recycle (
 id uuid primary key default gen_random_uuid(),
 kind text not null check(kind in ('material','lot','supplier','vehicle','order')),
 original_id uuid not null,
 label text not null,
 permission text not null,
 payload jsonb not null default '{}',
 deleted_at timestamptz not null default clock_timestamp(),
 deleted_by uuid default auth.uid(),
 username text,
 restored_at timestamptz,
 restored_by uuid,
 changed boolean not null default false
);
alter table public.gestock_recycle enable row level security;
revoke all on public.gestock_recycle from public,anon,authenticated;
create index gestock_recycle_open on public.gestock_recycle(kind,original_id) where restored_at is null;

create function public.gestock_capture_removed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='gestock_suppliers' then
   insert into public.gestock_recycle(kind,original_id,label,permission,payload)
   values('supplier',old.id,old.name,'stock',jsonb_build_object('supplier',to_jsonb(old),
     'products',coalesce((select jsonb_agg(id) from public.gestock_products where supplier_id=old.id),'[]')));
   return old;
 elsif tg_table_name='gestock_vehicles' then
   insert into public.gestock_recycle(kind,original_id,label,permission)
   values('vehicle',old.id,old.name,'vehicles');
 else
   update public.gestock_recycle set changed=true
   where kind='lot' and original_id=old.id and restored_at is null and not changed
    and ((permission='remove_medical_lot' and old.medical<>new.medical)
      or (permission='remove_central_lot' and old.central<>new.central));
 end if;
 return new;
end $$;
revoke all on function public.gestock_capture_removed() from public,anon,authenticated;
create trigger recycle_supplier before delete on public.gestock_suppliers for each row execute function public.gestock_capture_removed();
create trigger recycle_vehicle after update of active on public.gestock_vehicles for each row when(old.active and not new.active) execute function public.gestock_capture_removed();
create trigger recycle_balance after update of central,medical on public.gestock_batches for each row execute function public.gestock_capture_removed();

create function public.gestock_bin() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'kind',r.kind,'name',r.label,
  'deleted_at',case when r.deleted_by is not null then r.deleted_at end,'actor',coalesce(r.username,a.username,r.deleted_by::text),
  'reason',r.payload->>'reason','changed',r.changed) order by r.deleted_at desc),'[]')
 from public.gestock_recycle r left join public.spawnvault_accounts a on a.user_id=r.deleted_by
 where r.restored_at is null and public.gestock_manager() and public.gestock_can(r.permission)
$$;

create function public.gestock_restore(p_id uuid) returns void language plpgsql security definer set search_path='' as $$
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
   update public.gestock_products set archived=false where id=r.original_id and archived;
   if not found then raise exception 'Material indisponível.'; end if;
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

alter table public.gestock_orders add column archived boolean not null default false;
create function public.gestock_archive_order(p_id uuid,p_revision integer) returns void language plpgsql security definer set search_path='' as $$
declare o public.gestock_orders;
begin
 if not public.gestock_manager() or not public.gestock_can('reports') then raise exception 'Sem autorização.'; end if;
 update public.gestock_orders set archived=true,revision=revision+1 where id=p_id and revision=p_revision and not archived returning * into o;
 if not found then raise exception 'Encomenda alterada. Atualiza a lista.'; end if;
 insert into public.gestock_recycle(kind,original_id,label,permission)
 values('order',o.id,o.number||' · '||(o.supplier->>'name'),'reports');
end $$;
revoke all on function public.gestock_archive_order(uuid,integer),public.gestock_restore(uuid),public.gestock_bin() from public,anon;
grant execute on function public.gestock_archive_order(uuid,integer),public.gestock_restore(uuid),public.gestock_bin() to authenticated;

create function public.gestock_bin_actor() returns trigger language plpgsql security definer set search_path='' as $$
begin
 select username into new.username from public.spawnvault_accounts where user_id=new.deleted_by;
 return new;
end $$;
revoke all on function public.gestock_bin_actor() from public,anon,authenticated;
create trigger recycle_user before insert on public.gestock_recycle for each row execute function public.gestock_bin_actor();
insert into public.gestock_recycle(kind,original_id,label,permission,deleted_by)
 select 'vehicle',id,name,'vehicles',null from public.gestock_vehicles where not active;
create or replace function public.gestock_remove_lot(p_batch uuid,p_location text,p_expected bigint,p_reason text) returns uuid language plpgsql security definer set search_path='' as $$
declare r text:=public.gestock_role();b public.gestock_batches;before bigint;result uuid;begin
 if r is null or p_location is null or p_location not in ('medical','central') then raise exception 'Acesso não autorizado' using errcode='42501';end if;
 if (p_location='medical' and (r not in ('developer','admin','moderator') or not public.gestock_can('remove_medical_lot'))) or (p_location='central' and (r not in ('developer','admin') or not public.gestock_can('remove_central_lot'))) then raise exception 'Sem permissão para eliminar lotes neste local' using errcode='42501';end if;
 if p_reason is null or length(trim(p_reason)) not between 3 and 300 then raise exception 'Indica o motivo da eliminação (3 a 300 caracteres)';end if;
 if p_expected is null or p_expected<=0 then raise exception 'Quantidade esperada inválida';end if;
 -- Match the lock order used by receipts, issues and corrections.
 perform 1 from public.gestock_products where id=(select product_id from public.gestock_batches where id=p_batch) for update;
 select * into b from public.gestock_batches where id=p_batch for update;if not found then raise exception 'Lote inexistente';end if;
 before=case p_location when 'medical' then b.medical else b.central end;
 if before<>p_expected then raise exception 'O stock mudou entretanto. Fecha e volta a abrir o painel antes de eliminar o lote.';end if;
 update public.gestock_batches set medical=case p_location when 'medical' then 0 else medical end,central=case p_location when 'central' then 0 else central end where id=p_batch;
 -- A zero quantity removes the lot from that location's active inventory. Keep the batch
 -- metadata and references so previous issues, reports and audit records remain intact.
 insert into public.gestock_adjustments(batch_id,location,previous_quantity,quantity,reason,actor) values(p_batch,p_location,before,0,trim(p_reason),auth.uid()) returning id into result;
 insert into public.item_audit(actor_id,actor_email,action,item_name) select auth.uid(),u.email,'stock:REMOVE_LOT',p.name||' · '||case p_location when 'medical' then 'Posto Médico' else 'Armazém de Saúde' end||' · Lote '||b.lot||' · '||before||' → 0 · '||trim(p_reason)||' · '||result::text from public.gestock_products p left join auth.users u on u.id=auth.uid() where p.id=b.product_id;
 insert into public.gestock_recycle(kind,original_id,label,permission,payload)
 select 'lot',b.id,p.name||' · '||p.brand||' · Lote '||b.lot||' · '||to_char(b.expiry,'DD/MM/YYYY')||
  case p_location when 'medical' then ' · Posto Médico' else ' · Armazém de Saúde' end||' · Quantidade: '||before,
  'remove_'||p_location||'_lot',jsonb_build_object('amount',before,'location',p_location,'reason',trim(p_reason),'adjustment',result)
 from public.gestock_products p where p.id=b.product_id;
 return result;end $$;
create or replace function public.gestock_orders_data() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not coalesce(public.gestock_role() in ('admin','developer') and public.gestock_can('reports'),false)
 then raise exception 'Sem permissão para consultar encomendas'; end if;
 return jsonb_build_object(
 'suppliers',(select coalesce(jsonb_agg(to_jsonb(s) order by name),'[]') from public.gestock_suppliers s),
 'products',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'brand',brand,'supplier_id',supplier_id) order by name,brand),'[]') from public.gestock_products where supplier_id is not null and not archived),
 'orders',(select coalesce(jsonb_agg(to_jsonb(o) order by order_year desc,serial_no desc),'[]') from public.gestock_orders o where not o.archived));
end $$;

create or replace function public.gestock_save_order(p_id uuid,p_supplier uuid,p_revision integer,p_items jsonb)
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
 join public.gestock_products p on p.id=i.id and p.supplier_id=p_supplier and not p.archived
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
   where id=p_id and not archived and revision=p_revision and supplier->>'id'=p_supplier::text returning * into saved;
   if not found then raise exception 'Encomenda alterada. Volta a abrir a lista antes de editar.'; end if;
 end if;
 return to_jsonb(saved);
end $$;

create function public.gestock_archive_material(p_product uuid) returns void
language plpgsql security definer set search_path='' as $$
declare p public.gestock_products;
begin
 if not coalesce(public.gestock_manager() and public.gestock_can('stock'),false) then
   raise exception 'Sem permissão para apagar materiais.' using errcode='42501';
 end if;
 select * into p from public.gestock_products where id=p_product and not archived for update;
 if not found then raise exception 'Material indisponível.'; end if;
 if exists(select 1 from public.gestock_batches where product_id=p.id and (central>0 or medical>0)) then
   raise exception 'Não é possível apagar materiais com stock.';
 end if;
 update public.gestock_products set archived=true where id=p.id;
 insert into public.gestock_recycle(kind,original_id,label,permission)
 values('material',p.id,p.name||' · '||p.brand,'stock');
end $$;
revoke all on function public.gestock_archive_material(uuid) from public,anon;
grant execute on function public.gestock_archive_material(uuid) to authenticated;

-- Reject receipts from stale clients and lot restores until the material is restored.
create function public.gestock_check_active_material() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.gestock_products where id=new.product_id and not archived for share;
 if not found then raise exception 'Restaura primeiro o material na Reciclagem.'; end if;
 return new;
end $$;
revoke all on function public.gestock_check_active_material() from public,anon,authenticated;
create trigger require_active_material before insert or update on public.gestock_batches
 for each row execute function public.gestock_check_active_material();

create or replace function public.gestock_planning() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor_role text:=public.gestock_role();
declare manager boolean;
begin
  manager:=coalesce(actor_role in ('admin','developer'),false) and public.gestock_can('stock');
  if not manager and (actor_role is null or actor_role not in ('admin','developer','moderator') or not public.gestock_can('replenish')) then
    raise exception 'Sem permissão para consultar a reposição' using errcode='42501';
  end if;
  return jsonb_build_object(
    'suppliers',case when manager then (select coalesce(jsonb_agg(to_jsonb(s) order by s.name),'[]') from public.gestock_suppliers s) else '[]'::jsonb end,
    'products',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'brand',p.brand,
      'target',p.target,'restock_order',p.restock_order,
      'system_medical',coalesce(t.medical,0)::text,
      'supplier_id',case when manager then p.supplier_id end,
      'central_minimum',case when manager then p.central_minimum end)
      order by p.restock_order,p.name,p.id),'[]')
      from public.gestock_products p
      left join (select product_id,sum(medical) medical from public.gestock_batches where medical>0 group by product_id) t on t.product_id=p.id
      where not p.archived and (manager or p.target>0 or coalesce(t.medical,0)>0)));
end $$;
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
      where not p.archived and p.central_minimum is not null and coalesce(b.available,0)<=p.central_minimum
    ) m));
end $$;

commit;
