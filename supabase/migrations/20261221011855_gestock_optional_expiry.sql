-- PostgreSQL infinity represents no expiry and sorts after dated lots.
begin;
create or replace function public.gestock_transfer(p_kind text,p_product uuid,p_quantity bigint,p_lot text default null,p_expiry date default null) returns void language plpgsql security definer set search_path='' as $$ declare b record;remaining bigint:=p_quantity;take integer;bid uuid;begin
 if p_kind is null or p_kind not in ('receive','replenish') or not public.gestock_can(p_kind) then raise exception 'Sem permissão';end if;
 if p_quantity is null or p_quantity<1 or p_quantity>9007199254740991 then raise exception 'Quantidade inteira positiva inválida';end if;
 perform 1 from public.gestock_products where id=p_product for update;if not found then raise exception 'Produto inexistente';end if;
 if p_kind='receive' then
 p_expiry:=coalesce(p_expiry,'infinity'::date);
 p_lot:=coalesce(nullif(btrim(p_lot, E' \t\n\r'),''),'SEM LOTE');
 if p_expiry<current_date then raise exception 'Validade inválida';end if;
 insert into public.gestock_batches(product_id,lot,expiry) values(p_product,trim(p_lot),p_expiry) on conflict(product_id,lot,expiry) do nothing;
 select id into bid from public.gestock_batches where product_id=p_product and lot=trim(p_lot) and expiry=p_expiry for update;
 update public.gestock_batches set central=central+p_quantity where id=bid and central+p_quantity<=9007199254740991;if not found then raise exception 'Quantidade acumulada excede a precisão suportada';end if;
 insert into public.gestock_movements(batch_id,kind,quantity,actor) values(bid,'receive',p_quantity,auth.uid());return;end if;
 if p_quantity>999 then raise exception 'Reposição: quantidade entre 1 e 999';end if;
 for b in select * from public.gestock_batches where product_id=p_product and expiry>=current_date and central>0 order by expiry,id for update loop
 take=least(remaining,b.central);update public.gestock_batches set central=central-take,medical=medical+take where id=b.id;
 insert into public.gestock_movements(batch_id,kind,quantity,actor) values(b.id,'replenish',take,auth.uid());remaining=remaining-take;exit when remaining=0;end loop;
 if remaining<>0 then raise exception 'Stock insuficiente no Armazém de Saúde';end if;end $$;
notify pgrst,'reload schema';
commit;
