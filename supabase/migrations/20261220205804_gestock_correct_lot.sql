begin;
create function public.gestock_correct_lot(p_batch uuid,p_expected_lot text,p_lot text,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare
 batch public.gestock_batches;
 new_lot text := btrim(p_lot);
 reason text := btrim(p_reason);
begin
 if not public.gestock_manager() or not public.gestock_can('stock') then
  raise exception 'Sem permissão' using errcode='42501';
 end if;
 if new_lot is null or length(new_lot) not between 1 and 120
    or reason is null or length(reason) not between 3 and 300 then
  raise exception 'Indica o novo lote e um motivo válido.';
 end if;
 perform 1 from public.gestock_products
 where id=(select product_id from public.gestock_batches where id=p_batch) and not archived
 for update;
 if not found then raise exception 'Material indisponível.';end if;
 select * into batch from public.gestock_batches where id=p_batch for update;
 if not found or batch.central<=0 or batch.lot is distinct from p_expected_lot then
  raise exception 'O lote mudou. Atualiza o inventário e tenta novamente.';
 end if;
 if batch.lot=new_lot then raise exception 'Indica um número de lote diferente.';end if;
 update public.gestock_batches set lot=new_lot where id=batch.id;
 insert into public.item_audit(actor_id,actor_email,action,item_name)
 select auth.uid(),u.email,'stock:CORRECT_LOT',p.name||' · Lote '||batch.lot||' → '||new_lot||' · '||reason
 from public.gestock_products p left join auth.users u on u.id=auth.uid() where p.id=batch.product_id;
exception when unique_violation then
 raise exception 'Já existe um lote com esse número e validade para este material.';
end;
$$;
revoke all on function public.gestock_correct_lot(uuid,text,text,text) from public,anon;
grant execute on function public.gestock_correct_lot(uuid,text,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
