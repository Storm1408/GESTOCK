begin;
-- Permissions continue to use user_roles.role. Titles cannot grant permissions.
alter table public.user_roles add column job_title text;
alter table public.gestock_account_reservations add column job_title text;
create function public.gestock_permission_group(title text) returns text
language sql immutable set search_path='' as $$
 select case title when 'section_lead' then 'admin' when 'section_coordinator' then 'admin'
   when 'warehouse_lead' then 'moderator' when 'pm_lead' then 'moderator'
   when 'admin' then 'admin' when 'moderator' then 'moderator' when 'user' then 'user' end;
$$;
alter table public.user_roles add constraint gestock_valid_title check(job_title is null or
 (public.gestock_permission_group(job_title) is not null and public.gestock_permission_group(job_title)=role));
create function public.gestock_job_titles() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_object_agg(user_id,job_title),'{}') from public.user_roles
 where job_title is not null and (public.gestock_can('users') or public.gestock_manager());
$$;
revoke all on function public.gestock_job_titles() from public,anon;
grant execute on function public.gestock_job_titles() to authenticated;
create or replace function public.gestock_reserve_account(p_id uuid,p_creator uuid,p_username text,p_role text) returns void language plpgsql security definer set search_path='' as $$ declare title text:=p_role; begin
 p_role:=public.gestock_permission_group(title);
 perform pg_catalog.pg_advisory_xact_lock(236023,1);
 if p_id is null or p_creator is null or p_username is null or p_username !~ '^[A-Za-z0-9_$][A-Za-z0-9._$-]{2,39}$' or p_role is null or p_role not in ('user','moderator','admin') then raise exception 'Dados inválidos';end if;
 if exists(select 1 from public.spawnvault_user_access where user_id=p_creator and blocked) or exists(select 1 from public.gestock_password_state where user_id=p_creator and required) or not exists(select 1 from public.spawnvault_accounts where user_id=p_creator) then raise exception 'Criador indisponível';end if;
 if not exists(select 1 from public.gestock_owner where user_id=p_creator) and not exists(select 1 from public.user_roles r join public.gestock_permissions p on p.role=r.role where r.user_id=p_creator and p.action='users') then raise exception 'Sem permissão para criar contas';end if;
 if p_role<>'user' and not exists(select 1 from public.gestock_owner where user_id=p_creator) then raise exception 'Apenas Developer pode atribuir cargos';end if;
 delete from public.gestock_account_reservations where expires_at<now();
 if exists(select 1 from public.spawnvault_accounts where lower(username)=lower(p_username)) then raise exception 'Username já existente';end if;
 insert into public.gestock_account_reservations(id,creator,username,role,job_title) values(p_id,p_creator,upper(p_username),p_role,title);
end $$;
create or replace function public.spawnvault_provision_account() returns trigger language plpgsql security definer set search_path='' as $$ declare r public.gestock_account_reservations;begin
 select * into r from public.gestock_account_reservations where id=new.id and expires_at>now() for update;
 if r.id is null then raise exception 'Reserva de conta inexistente';end if;
 -- Recheck permissions at INSERT, even if revoked after reserving.
 if exists(select 1 from public.spawnvault_user_access where user_id=r.creator and blocked) or exists(select 1 from public.gestock_password_state where user_id=r.creator and required) then raise exception 'Criador indisponível';end if;
 if not exists(select 1 from public.gestock_owner where user_id=r.creator) and not exists(select 1 from public.user_roles u join public.gestock_permissions p on p.role=u.role where u.user_id=r.creator and p.action='users') then raise exception 'Sem permissão';end if;
 if r.role<>'user' and not exists(select 1 from public.gestock_owner where user_id=r.creator) then raise exception 'Apenas Developer';end if;
 insert into public.spawnvault_accounts(user_id,username) values(new.id,r.username);
 insert into public.user_roles(user_id,role,job_title) values(new.id,r.role,r.job_title);
 insert into public.gestock_password_state(user_id,required) values(new.id,true);
 insert into public.item_audit(actor_id,actor_email,action,item_name) values(r.creator,(select email from auth.users where id=r.creator),'users:CREATE',r.username);
 delete from public.gestock_account_reservations where id=new.id;return new;end $$;
create or replace function public.gestock_set_role(p_user uuid,p_role text) returns void language plpgsql security definer set search_path='' as $$
declare previous text; title text:=p_role;begin
 p_role:=public.gestock_permission_group(title);
 perform pg_catalog.pg_advisory_xact_lock(236023,1);
 if not public.gestock_developer() then raise exception 'Apenas Developer';end if;
 if p_role is null or p_role not in ('admin','moderator','user') then raise exception 'Papel inválido';end if;
 if exists(select 1 from public.gestock_owner where user_id=p_user) then raise exception 'Developer protegido';end if;
 if not exists(select 1 from auth.users where id=p_user) then raise exception 'Utilizador inexistente';end if;
 select coalesce(job_title,role) into previous from public.user_roles where user_id=p_user;
 insert into public.user_roles(user_id,role,job_title) values(p_user,p_role,title) on conflict(user_id) do update set role=excluded.role,job_title=excluded.job_title;
 insert into public.gestock_roles(user_id,role) values(p_user,p_role) on conflict(user_id) do update set role=excluded.role;
 if previous is distinct from title then insert into public.item_audit(actor_id,actor_email,action,item_name) values(auth.uid(),(select email from auth.users where id=auth.uid()),'users:ROLE',p_user::text||': '||coalesce(previous,'user')||' → '||title);end if;
end $$;
create or replace function public.gestock_access_status() returns jsonb language plpgsql stable security definer set search_path='' as $$ begin
 if auth.uid() is null or public.spawnvault_is_blocked() or not exists(select 1 from public.spawnvault_accounts where user_id=auth.uid()) then raise exception 'Acesso não autorizado' using errcode='42501';end if;
 return jsonb_build_object('job_title',(select job_title from public.user_roles where user_id=auth.uid()),'role',case when exists(select 1 from public.gestock_owner where user_id=auth.uid()) then 'developer' else coalesce((select role from public.user_roles where user_id=auth.uid()),'user') end,'password_required',exists(select 1 from public.gestock_password_state where user_id=auth.uid() and required),'permissions',(select coalesce(jsonb_agg(a),'[]') from unnest(array['read','receive','consume','replenish','products','targets','reports','vehicles','images','stock','users','remove_medical_lot','remove_central_lot']) a where public.gestock_can(a)));
end $$;
commit;
