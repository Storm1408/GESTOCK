begin;
create function public.gestock_reset_account_password(p_actor uuid,p_employee text,p_hash text)
returns void language plpgsql security definer set search_path='' as $$
declare target_id uuid; target_name text;
begin
 perform pg_catalog.pg_advisory_xact_lock(236023,1);
 perform set_config('request.jwt.claim.sub',coalesce(p_actor::text,''),true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',p_actor)::text,true);
 if not public.gestock_can('users') then raise exception 'Sem permissão' using errcode='42501';end if;
 if p_employee is null or p_employee !~ '^[0-9]{7,8}$' or p_hash is null
 or p_hash !~ '^\$2[ab]\$10\$[./A-Za-z0-9]{53}$' then raise exception 'Dados inválidos';end if;
 select u.id,a.username into strict target_id,target_name
 from auth.users u join public.spawnvault_accounts a on a.user_id=u.id
 where u.raw_app_meta_data->>'gestock_employee_number'=p_employee
 and not a.archived and not (u.raw_app_meta_data ? 'gestock_deleted_at')
 for update of u;
 if target_id=p_actor or exists(select 1 from public.gestock_owner where user_id=target_id)
 or (not public.gestock_developer() and exists(select 1 from public.user_roles where user_id=target_id and role='admin'))
 then raise exception 'Conta protegida' using errcode='42501';end if;
 update auth.users set encrypted_password=p_hash,updated_at=now() where id=target_id;
 insert into public.gestock_password_state(user_id,required) values(target_id,true)
 on conflict(user_id) do update set required=true;
 delete from auth.refresh_tokens where user_id=target_id::text;
 delete from auth.sessions where user_id=target_id;
 insert into public.item_audit(actor_id,actor_email,action,item_name)
 select id,email,'users:RESET_PASSWORD',target_name from auth.users where id=p_actor;
exception
 when no_data_found then raise exception 'Nenhum utilizador ativo com esse número mecanográfico.';
 when too_many_rows then raise exception 'O número mecanográfico identifica mais do que uma conta.';
end;
$$;
revoke all on function public.gestock_reset_account_password(uuid,text,text) from public,anon,authenticated;
grant execute on function public.gestock_reset_account_password(uuid,text,text) to service_role;
notify pgrst,'reload schema';
commit;
