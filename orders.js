(() => {
  const $ = id => document.getElementById(id);
  const dialog = $('ordersDialog'), body = $('ordersBody'), status = $('ordersStatus');
  const units = ['unidades','caixas','peças','embalagens','litros','rolos'];
  const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const allowed = () => isAdmin() && canPermission('reports');
  let data, draft, actor, generation = 0, saving = false;

  function close() {
    generation++;
    actor = data = draft = null;
    body.replaceChildren();
    dialog.close();
  }
  $('closeOrders').onclick = close;
  dialog.oncancel = e => { e.preventDefault(); if (!saving) close(); };
  for (const event of ['gestock:session','gestock:render']) {
    window.addEventListener(event, () => {
      if (dialog.open && (!allowed() || actor !== session?.user.id)) close();
    });
  }
  $('openOrders').onclick = () => open(false);
  $('stockContent').addEventListener('click', e => {
    if (e.target.closest('#newOrder')) open(true);
  });

  async function open(create) {
    if (!allowed() || saving) return;
    const token = ++generation;
    actor = session.user.id;
    data = draft = null;
    body.replaceChildren();
    $('ordersTitle').textContent = create ? 'Nota de encomenda' : 'Encomendas';
    status.textContent = 'A carregar…';
    if (!dialog.open) dialog.showModal();
    try {
      const result = await client.rpc('gestock_orders_data');
      if (token !== generation) return;
      if (result.error) throw result.error;
      data = result.data;
      if (create) edit(); else list();
    } catch (error) {
      if (token === generation) status.textContent = error.message;
    }
  }

  function list() {
    draft = null;
    $('ordersTitle').textContent = 'Encomendas';
    status.textContent = '';
    body.innerHTML = `<button type="button" class="btn btn-primary" data-new>Nova nota de encomenda</button>` +
      (data.orders.length ? `<table><thead><tr><th>Nota</th><th>Data</th><th>Fornecedor</th><th>Itens</th><th>Ações</th></tr></thead>
      <tbody>${data.orders.map(order=>`<tr><td>${esc(order.number)} · v${order.revision}</td>
        <td>${new Date(order.created_at).toLocaleDateString('pt-PT',{timeZone:'Europe/Lisbon'})}</td>
        <td>${esc(order.supplier.name)}</td><td>${order.items.length}</td>
        <td><button class="btn" data-edit="${order.id}">Editar</button>
        <button class="btn" data-pdf="${order.id}">Gerar PDF</button>
        <button class="btn" data-archive="${order.id}">Reciclar</button></td></tr>`).join('')}</tbody></table>`
        : '<p>Ainda não existem encomendas.</p>');
    dialog.scrollTop = 0;
  }

  function edit(order) {
    draft = order || {id:crypto.randomUUID(),revision:0,items:[]};
    $('ordersTitle').textContent = order ? 'Editar nota '+order.number : 'Nota de encomenda';
    status.textContent = '';
    body.innerHTML = `<button class="btn" data-list>Voltar às encomendas</button>
      <form id="orderForm"><label>Fornecedor<select id="orderSupplier" required ${order?'disabled':''}>
      <option value="">Seleciona um fornecedor</option>${data.suppliers.map(s=>
      `<option value="${s.id}" ${s.id===order?.supplier.id?'selected':''}>${esc(s.name)}</option>`).join('')}
      </select></label><div id="orderLines"></div></form>`;
    $('orderSupplier').onchange = lines;
    if (order && !$('orderSupplier').value) status.textContent = 'O fornecedor foi removido. O PDF original continua disponível.';
    else if (!data.suppliers.length) status.textContent = 'Adiciona um fornecedor antes de criar a encomenda.';
    else lines();
  }

  function lines() {
    const id = $('orderSupplier').value, target = $('orderLines');
    target.replaceChildren();
    status.textContent = '';
    if (!id) return;
    const products = data.products.filter(p=>p.supplier_id===id);
    const chosen = new Map(draft.items.map(item=>[item.id,item]));
    if (draft.items.some(item=>!products.some(p=>p.id===item.id))) {
      status.textContent = 'Há materiais que deixaram de pertencer a este fornecedor. Verifica as associações em Gestão de Material antes de editar.';
      return;
    }
    if (!products.length) {
      target.textContent = 'Sem materiais associados. Usa Gestão de Material → Configurar para associar materiais a este fornecedor.';
      return;
    }
    target.innerHTML = `<p>Seleciona os materiais e indica a quantidade e a tipologia.</p>
      <table><thead><tr><th>Material / marca</th><th>Quantidade</th><th>Tipologia</th></tr></thead><tbody>
      ${products.map(p=>{
        const item = chosen.get(p.id);
        const name = esc([p.name,p.brand].filter(Boolean).join(' · '));
        return `<tr><td><label><input type="checkbox" value="${p.id}" ${item?'checked':''}> ${name}</label></td>
          <td><input aria-label="Quantidade de ${name}" type="number" max="2147483647" required value="${item?.quantity??1}"></td>
          <td><select aria-label="Tipologia de ${name}">${units.map(u=>`<option ${u===item?.unit?'selected':''}>${u}</option>`).join('')}</select></td></tr>`;
      }).join('')}</tbody></table>
      <div class="dialog-actions">${draft.revision?'<button class="btn" value="save">Guardar alterações</button>':''}
      <button class="btn btn-primary" value="pdf">Guardar e gerar PDF</button></div>`;
    for (const row of target.querySelectorAll('tbody tr')) {
      const [check,quantity,unit] = row.querySelectorAll('input,select');
      const sync = () => {
        quantity.disabled = unit.disabled = !check.checked;
        quantity.min = quantity.step = unit.value==='litros'?'0.001':'1';
        row.classList.toggle('chosen',check.checked);
      };
      check.onchange = unit.onchange = sync;
      sync();
    }
  }

  async function archive(order){
    if (!order || !await confirmGestock('Mover '+order.number+' para a Reciclagem? O número continua reservado.')) return;
    const token=generation;
    saving=true;
    body.inert=$('closeOrders').disabled=true;
    try {
      const {error}=await client.rpc('gestock_archive_order',{p_id:order.id,p_revision:order.revision});
      if(token!==generation)return;
      if(error)throw error;
      data.orders=data.orders.filter(o=>o.id!==order.id);
      list();
      status.textContent='Encomenda movida para a Reciclagem.';
    }catch(error){if(token===generation)status.textContent=error.message;}
    finally{saving=false;body.inert=$('closeOrders').disabled=false;}
  }
  async function pdf(order) {
    const token = generation;
    try {
      const result = await window.spawnVault.saveReport({...order,kind:'order',rows:order.items});
      if (token === generation) status.textContent = 'Nota '+order.number+' guardada. '+(result.cancelled?'Exportação cancelada.':'PDF criado.');
    } catch {
      if (token === generation) status.textContent = 'Nota guardada. Não foi possível criar o PDF. Tenta novamente em Encomendas.';
    }
  }
  body.addEventListener('click',e=>{
    const button = e.target.closest('button');
    if (!button || saving || !data) return;
    const action = button.dataset;
    if ('new' in action) edit();
    if ('list' in action) open(false);
    if (action.edit) edit(data.orders.find(o=>o.id===action.edit));
    if (action.archive) archive(data.orders.find(o=>o.id===action.archive));
    if (action.pdf) pdf(data.orders.find(o=>o.id===action.pdf));
  });
  body.addEventListener('submit',async e=>{
    e.preventDefault();
    if (saving || !allowed() || !draft) return;
    const items = [...body.querySelectorAll('input:checked')].map(check=>{
      const row = check.closest('tr');
      return {id:check.value,quantity:row.querySelector('input[type=number]').valueAsNumber,unit:row.querySelector('select').value};
    });
    if (!items.length) { status.textContent='Seleciona pelo menos um material.'; dialog.scrollTop=0; return; }
    const token = generation, print = e.submitter?.value==='pdf';
    saving = true;
    body.inert = $('closeOrders').disabled = true;
    status.textContent = 'A guardar…';
    try {
      const {data:order,error} = await client.rpc('gestock_save_order',{
        p_id:draft.id,p_revision:draft.revision,p_supplier:$('orderSupplier').value,p_items:items
      });
      if (token !== generation) return;
      if (error) throw error;
      data.orders = [order,...data.orders.filter(o=>o.id!==order.id)];
      list();
      status.textContent = 'Nota '+order.number+' guardada.';
      if (print) await pdf(order);
    } catch(error) {
      if (token === generation) { status.textContent=error.message; dialog.scrollTop=0; }
    } finally {
      saving = false;
      body.inert = $('closeOrders').disabled = false;
    }
  });
})();
