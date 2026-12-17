-- Use the same permissions and defaults as creation followed by configuration.
create function public.gestock_create_material(p_name text,p_brand text,p_supplier uuid,p_minimum integer)
returns uuid language plpgsql security definer set search_path='' as $$
declare material uuid;
begin
  material:=public.gestock_product(p_name,p_brand);
  perform public.gestock_material_plan(material,p_supplier,p_minimum,0,100);
  return material;
end $$;
revoke all on function public.gestock_create_material(text,text,uuid,integer) from public,anon;
grant execute on function public.gestock_create_material(text,text,uuid,integer) to authenticated;
