begin;
-- Keep the existing stock and account audit writers. Record only missing events.
create function public.gestock_audit_management() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  event_name text;
  detail text;
  entry jsonb;
begin
  if tg_op='DELETE' then entry:=to_jsonb(old); else entry:=to_jsonb(new); end if;
  if tg_op='UPDATE' and to_jsonb(old)=entry then return null; end if;
  case tg_table_name
    when 'gestock_products' then
      if tg_op='UPDATE' and old.archived and not new.archived then return null; end if;
      event_name:=case when tg_op='INSERT' then 'material:CREATE' when new.archived then 'material:ARCHIVE' else 'material:EDIT' end;
      detail:=new.name||' · '||new.brand||' · Código '||new.restock_order;
      if tg_op='UPDATE' and old.name<>new.name then detail:=old.name||' → '||detail; end if;
    when 'gestock_suppliers' then
      if tg_op='INSERT' and exists(select 1 from public.gestock_recycle where kind='supplier' and original_id=new.id) then return null; end if;
      event_name:='supplier:'||tg_op;
      detail:=entry->>'name';
      if tg_op='UPDATE' and old.name<>new.name then detail:=old.name||' → '||detail; end if;
    when 'gestock_orders' then
      if tg_op='UPDATE' and old.archived and not new.archived then return null; end if;
      event_name:=case when tg_op='INSERT' then 'order:CREATE' when new.archived then 'order:ARCHIVE' else 'order:EDIT' end;
      detail:=new.number||' · '||(new.supplier->>'name')||' · v'||new.revision;
    when 'gestock_permissions' then
      event_name:=case when tg_op='DELETE' then 'users:REVOKE' else 'users:GRANT' end;
      detail:=(entry->>'role')||' · '||(entry->>'action');
    when 'gestock_vehicles' then
      if tg_op='UPDATE' and not old.active and new.active then return null; end if;
      event_name:=case when tg_op='INSERT' then 'vehicle:CREATE' when new.active then 'vehicle:EDIT' else 'vehicle:ARCHIVE' end;
      detail:=new.name;
  end case;
  insert into public.item_audit(actor_id,actor_email,action,item_name)
    values(auth.uid(),(select email from auth.users where id=auth.uid()),event_name,detail);
  return null;
end $$;
revoke all on function public.gestock_audit_management() from public,anon,authenticated;
create trigger audit_material after insert or update on public.gestock_products for each row execute function public.gestock_audit_management();
create trigger audit_supplier after insert or update or delete on public.gestock_suppliers for each row execute function public.gestock_audit_management();
create trigger audit_order after insert or update on public.gestock_orders for each row execute function public.gestock_audit_management();
create trigger audit_permission after insert or delete on public.gestock_permissions for each row execute function public.gestock_audit_management();
create trigger audit_vehicle after insert or update on public.gestock_vehicles for each row execute function public.gestock_audit_management();

-- Same permission as the former administration log. Stock transactions already
-- come from gestock_snapshot with their own permission checks.
create function public.gestock_activity() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not coalesce(public.gestock_can('users'),false) then
   raise exception 'Sem permissão para consultar o histórico.' using errcode='42501';
 end if;
 return (select coalesce(jsonb_agg(jsonb_build_object(
   'created_at',l.created_at,'actor',l.actor_id,'username',coalesce(a.username,l.actor_email,'Sistema'),
   'action',l.action,'detail',l.item_name,
   'section',case when l.action like 'users:%' then 'admin' else 'management' end
 ) order by l.created_at desc),'[]')
 from public.item_audit l left join public.spawnvault_accounts a on a.user_id=l.actor_id
 where l.action not in ('stock:CONSUME','stock:RECEIVE','stock:REPLENISH'));
end $$;
revoke all on function public.gestock_activity() from public,anon;
grant execute on function public.gestock_activity() to authenticated;
commit;
