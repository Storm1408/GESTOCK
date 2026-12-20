begin;
create function public.gestock_purge_recycle(p_stock_ids uuid[], p_catalog_ids uuid[])
returns integer language plpgsql security definer set search_path='' as $$
declare
 stock_count integer;
 catalog_count integer;
begin
 if not public.gestock_ready() or not public.gestock_manager() then
  raise exception 'Sem autorização.' using errcode='42501';
 end if;
 if exists(select 1 from unnest(p_stock_ids) as selected(id) where not exists(
  select 1 from public.gestock_recycle r
  where r.id=selected.id and r.restored_at is null and public.gestock_can(r.permission)
 )) then raise exception 'A seleção mudou. Atualiza a Reciclagem e tenta novamente.';end if;

 delete from public.gestock_recycle r
 where r.id=any(p_stock_ids) and r.restored_at is null and public.gestock_can(r.permission);
 get diagnostics stock_count=row_count;
 delete from public.items i
 where i.id=any(p_catalog_ids) and i.deleted_at is not null;
 get diagnostics catalog_count=row_count;
 if stock_count<>coalesce(cardinality(p_stock_ids),0) or catalog_count<>coalesce(cardinality(p_catalog_ids),0) then
  raise exception 'A seleção mudou. Atualiza a Reciclagem e tenta novamente.';
 end if;
 if stock_count+catalog_count>0 then
  insert into public.item_audit(actor_id,actor_email,action,item_name)
  select id,email,'stock:PURGE_RECYCLE',(stock_count+catalog_count)::text || ' registos' from auth.users where id=auth.uid();
 end if;
 return stock_count+catalog_count;
end;
$$;
revoke all on function public.gestock_purge_recycle(uuid[],uuid[]) from public,anon;
grant execute on function public.gestock_purge_recycle(uuid[],uuid[]) to authenticated;
notify pgrst,'reload schema';
commit;
