create or replace function public.gestock_supplier(p_id uuid, p_name text default null, p_contact text default null, p_phone text default null, p_email text default null, p_delete boolean default false)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  if public.gestock_role() is null or public.gestock_role() not in ('admin','developer') or not public.gestock_can('stock') then
    raise exception 'Sem permissão para gerir fornecedores' using errcode='42501';
  end if;

  if p_delete then
    delete from public.gestock_suppliers where id=p_id returning id into result;
  else
    if p_phone is null or p_phone !~ '^(0|[0-9]{9})$' then
      raise exception 'Telefone inválido. Introduz 9 dígitos sem espaços ou apenas 0 se desconhecido.';
    end if;
    if coalesce(length(trim(p_name)),0) not between 1 and 120
      or length(coalesce(p_contact,''))>120
      or length(coalesce(p_email,''))>254
      or (coalesce(trim(p_email),'')<>'' and trim(p_email) !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$') then
      raise exception 'Confirma o nome e os dados de contacto do fornecedor';
    end if;
    if p_id is null then
      insert into public.gestock_suppliers(name,contact,phone,email)
        values(trim(p_name),trim(coalesce(p_contact,'')),trim(coalesce(p_phone,'')),trim(coalesce(p_email,'')))
        returning id into result;
    else
      update public.gestock_suppliers set name=trim(p_name),contact=trim(coalesce(p_contact,'')),
        phone=trim(coalesce(p_phone,'')),email=trim(coalesce(p_email,''))
        where id=p_id returning id into result;
    end if;
  end if;
  if result is null then raise exception 'Fornecedor inexistente';end if;
  return result;
end $$;

alter table public.gestock_suppliers add column website text
 check (website is null or (length(website)<=2048 and website ~ '^https?://[^/[:space:]@]+[.][^/[:space:]@]+(/[^[:space:]]*)?$'));

create function public.gestock_supplier_details(p_id uuid,p_name text,p_contact text,p_phone text,p_email text,p_website text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  -- The existing RPC enforces permissions and validates the contact details.
  result:=public.gestock_supplier(p_id,p_name,p_contact,p_phone,p_email,false);
  update public.gestock_suppliers set website=nullif(trim(p_website),'') where id=result;
  return result;
end $$;
revoke all on function public.gestock_supplier_details(uuid,text,text,text,text,text) from public,anon;
grant execute on function public.gestock_supplier_details(uuid,text,text,text,text,text) to authenticated;
