-- Include internal material codes in inventory snapshots for staff.
create or replace function public.gestock_snapshot() returns jsonb language plpgsql stable security definer set search_path='' as $$ declare r text:=public.gestock_role();begin
 if not public.gestock_ready() then raise exception 'Acesso não autorizado';end if;
 return jsonb_build_object('role',r,'permissions',(public.gestock_access_status()->'permissions'),
 'products',(select coalesce(jsonb_agg((to_jsonb(p)-ARRAY['supplier_id','central_minimum'])||case when r='user' then jsonb_build_object('target',null,'restock_order',null) else '{}'::jsonb end order by p.name),'[]') from public.gestock_products p where public.gestock_can('read') or public.gestock_can('stock')),
 'batches',case when r='user' then '[]'::jsonb else(select coalesce(jsonb_agg(b),'[]') from public.gestock_batches b where public.gestock_can('read') or public.gestock_can('stock')) end,
 'vehicles',(select coalesce(jsonb_agg(v order by name),'[]') from public.gestock_vehicles v where active),
 'movements',case when r in ('developer','admin') and public.gestock_can('reports') then(select coalesce(jsonb_agg(to_jsonb(m)||jsonb_build_object('username',upper(a.username)) order by m.created_at desc),'[]') from public.gestock_movements m left join public.spawnvault_accounts a on a.user_id=m.actor) else '[]'::jsonb end,
 'matrix',case when public.gestock_developer() then(select coalesce(jsonb_agg(p),'[]') from public.gestock_permissions p) else '[]'::jsonb end);end $$;
