begin;
select pg_catalog.pg_advisory_xact_lock(236023,1);

alter table public.spawnvault_accounts add column archived boolean not null default false;
update public.spawnvault_accounts a set archived=true
from auth.users u where u.id=a.user_id and u.raw_app_meta_data ? 'gestock_deleted_at';
update auth.users set email='deleted-'||id::text||'@accounts.gestock.invalid'
where raw_app_meta_data ? 'gestock_deleted_at';
update auth.identities i set identity_data=jsonb_set(i.identity_data,'{email}',to_jsonb(u.email::text))
from auth.users u where u.id=i.user_id and i.provider='email' and u.raw_app_meta_data ? 'gestock_deleted_at';
create unique index spawnvault_active_username_unique
 on public.spawnvault_accounts(lower(username)) where not archived;
drop index if exists public.spawnvault_username_unique;

create or replace function public.gestock_delete_account(p_user uuid) returns void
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
 update auth.users set email='deleted-'||id::text||'@accounts.gestock.invalid',
 raw_app_meta_data=coalesce(raw_app_meta_data,'{}'::jsonb)||jsonb_build_object('gestock_deleted_at',now())
 where id=p_user and not (coalesce(raw_app_meta_data,'{}'::jsonb) ? 'gestock_deleted_at');
 if not found then return;end if;
 update public.spawnvault_accounts set archived=true where user_id=p_user;
 update auth.identities i set identity_data=jsonb_set(i.identity_data,'{email}',to_jsonb(u.email::text))
 from auth.users u where u.id=p_user and i.user_id=u.id and i.provider='email';
 insert into public.spawnvault_user_access(user_id,blocked,reason,updated_by)
 values(p_user,true,'Conta eliminada',auth.uid())
 on conflict(user_id) do update set blocked=true,reason=excluded.reason,updated_by=excluded.updated_by,updated_at=now();
 insert into public.item_audit(actor_id,actor_email,action,item_name)
 select auth.uid(),(select email from auth.users where id=auth.uid()),'users:DELETE',coalesce(a.username,p_user::text)
 from (select 1) x left join public.spawnvault_accounts a on a.user_id=p_user;
end;
$$;

create or replace function public.spawnvault_resolve_login(login_username text)
returns table(user_id uuid,email text)
language sql stable security definer set search_path='' as $$
 select a.user_id,u.email::text
 from public.spawnvault_accounts a join auth.users u on u.id=a.user_id
 where lower(a.username)=lower(login_username) and not a.archived
 and not (coalesce(u.raw_app_meta_data,'{}'::jsonb) ? 'gestock_deleted_at');
$$;

create or replace function public.gestock_reserve_account(p_id uuid,p_creator uuid,p_username text,p_role text) returns void language plpgsql security definer set search_path='' as $$ declare title text:=p_role; begin
 p_role:=public.gestock_permission_group(title);
 perform pg_catalog.pg_advisory_xact_lock(236023,1);
 if p_id is null or p_creator is null or p_username is null or p_username !~ '^[A-Za-z0-9_$][A-Za-z0-9._$-]{2,39}$' or p_role is null or p_role not in ('user','moderator','admin') then raise exception 'Dados inválidos';end if;
 if exists(select 1 from public.spawnvault_user_access where user_id=p_creator and blocked) or exists(select 1 from public.gestock_password_state where user_id=p_creator and required) or not exists(select 1 from public.spawnvault_accounts where user_id=p_creator) then raise exception 'Criador indisponível';end if;
 if not exists(select 1 from public.gestock_owner where user_id=p_creator) and not exists(select 1 from public.user_roles r join public.gestock_permissions p on p.role=r.role where r.user_id=p_creator and p.action='users') then raise exception 'Sem permissão para criar contas';end if;
 if p_role<>'user' and not exists(select 1 from public.gestock_owner where user_id=p_creator) then raise exception 'Apenas Developer pode atribuir cargos';end if;
 delete from public.gestock_account_reservations where expires_at<now();
 if exists(select 1 from public.spawnvault_accounts where lower(username)=lower(p_username) and not archived) then raise exception 'Username já existente';end if;
 insert into public.gestock_account_reservations(id,creator,username,role,job_title) values(p_id,p_creator,upper(p_username),p_role,title);
end $$;
notify pgrst,'reload schema';
commit;
