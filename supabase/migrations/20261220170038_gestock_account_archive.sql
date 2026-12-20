begin;
create or replace function public.spawnvault_is_blocked() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.spawnvault_user_access where user_id=auth.uid() and blocked)
 or exists(select 1 from auth.users where id=auth.uid() and raw_app_meta_data ? 'gestock_deleted_at');
$$;

create function public.gestock_delete_account(p_user uuid) returns void
language plpgsql security definer set search_path='' as $$
declare target_role text;
begin
 perform pg_catalog.pg_advisory_xact_lock(236023,1);
 if not public.gestock_can('users') then raise exception 'Sem permissão' using errcode='42501';end if;
 if p_user=auth.uid() or exists(select 1 from public.gestock_owner where user_id=p_user)
 then raise exception 'Conta protegida' using errcode='42501';end if;
 select role into target_role from public.user_roles where user_id=p_user;
 if target_role='admin' and not public.gestock_developer()
 then raise exception 'Apenas o Developer pode eliminar administradores' using errcode='42501';end if;
 update auth.users set raw_app_meta_data=coalesce(raw_app_meta_data,'{}'::jsonb)||jsonb_build_object('gestock_deleted_at',now())
 where id=p_user and not (coalesce(raw_app_meta_data,'{}'::jsonb) ? 'gestock_deleted_at');
 if not found then return;end if;
 insert into public.spawnvault_user_access(user_id,blocked,reason,updated_by)
 values(p_user,true,'Conta eliminada',auth.uid())
 on conflict(user_id) do update set blocked=true,reason=excluded.reason,updated_by=excluded.updated_by,updated_at=now();
 insert into public.item_audit(actor_id,actor_email,action,item_name)
 select auth.uid(),(select email from auth.users where id=auth.uid()),'users:DELETE',coalesce(a.username,p_user::text)
 from (select 1) x left join public.spawnvault_accounts a on a.user_id=p_user;
end;
$$;
revoke all on function public.gestock_delete_account(uuid) from public,anon;
grant execute on function public.gestock_delete_account(uuid) to authenticated;

create or replace function public.spawnvault_list_accounts() returns table(user_id uuid,email text,role text,username text) language plpgsql stable security definer set search_path='' as $$ begin
 if not public.gestock_can('users') then raise exception 'Sem permissão';end if;
 return query select u.id,coalesce(u.raw_app_meta_data->>'gestock_employee_number',u.email::text),case when o.user_id is not null then 'developer' else coalesce(r.role,'user') end,upper(a.username) from auth.users u left join public.user_roles r on r.user_id=u.id left join public.spawnvault_accounts a on a.user_id=u.id left join public.gestock_owner o on o.user_id=u.id where not (coalesce(u.raw_app_meta_data,'{}'::jsonb) ? 'gestock_deleted_at') order by lower(a.username),u.id;end $$;
create or replace function public.spawnvault_resolve_login(login_username text)
returns table(user_id uuid,email text)
language sql stable security definer set search_path='' as $$
 select a.user_id,case when u.raw_app_meta_data ? 'gestock_deleted_at' then null else u.email::text end
 from public.spawnvault_accounts a join auth.users u on u.id=a.user_id
 where lower(a.username)=lower(login_username);
$$;
revoke all on function public.spawnvault_resolve_login(text) from public,anon,authenticated;
grant execute on function public.spawnvault_resolve_login(text) to service_role;
notify pgrst,'reload schema';
commit;
