begin;

-- Store an omitted brand as an empty string so uniqueness and reports
-- continue to work with the existing schema.
alter table public.gestock_products
  drop constraint if exists gestock_products_brand_check,
  add constraint gestock_products_brand_check check (length(btrim(brand)) <= 120);

create or replace function public.gestock_product(p_name text, p_brand text default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  result uuid;
begin
  if not public.gestock_can('products') then
    raise exception 'Sem permissão';
  end if;

  insert into public.gestock_products(name, brand)
  values (btrim(p_name), coalesce(btrim(p_brand, E' \t\n\r'), ''))
  returning id into result;
  return result;
end;
$$;

create or replace function public.gestock_product_edit(p_product uuid,p_name text,p_brand text,p_image text default null) returns void language plpgsql security definer set search_path='' as $$ declare old_path text;begin
 if not public.gestock_can('images') then raise exception 'Sem permissão';end if;
 select image_path into old_path from public.gestock_products where id=p_product for update;if not found then raise exception 'Produto inexistente';end if;
 if p_image is not null and p_image is distinct from old_path and p_image not like auth.uid()::text||'/%' then raise exception 'Imagem inválida';end if;
 if p_image is not null and not exists(select 1 from storage.objects where bucket_id='gestock-images' and name=p_image) then raise exception 'Carrega a imagem antes de guardar';end if;
 update public.gestock_products set name=trim(p_name),brand=coalesce(btrim(p_brand, E' \t\n\r'), ''),image_path=p_image where id=p_product;end $$;

notify pgrst, 'reload schema';
commit;
