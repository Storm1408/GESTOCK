// Stock UI: all writes are server checked. Product IDs only come from explicit suggestions.
(() => {
 const $=id=>document.getElementById(id), esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const names={read:'Consultar materiais',receive:'Registar entradas',consume:'Registar saídas',replenish:'Repor o Posto Médico',products:'Adicionar materiais',reports:'Gerar relatórios',vehicles:'Gerir veículos',images:'Gerir imagens e editar materiais',stock:'Gerir material',users:'Gerir utilizadores',remove_medical_lot:'Eliminar lotes no Posto Médico',remove_central_lot:'Eliminar lotes no Armazém de Saúde'};
 const svg={eye:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>',trash:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg>'};
 const roles={developer:'Developer',admin:'Responsável Secção / Coordenador Secção',moderator:'Responsável Armazém / Responsável PM',user:'Utilizador'};
 let restockRequest=null;
 let data=null,page='medical',busy=false,generation=0,actor=null,cart=[],request=crypto.randomUUID(),imageURLs=new Map(),invalidProducts=new Set();
 const canRemove=where=>Boolean(data)&&(['developer','admin'].includes(data.role)||(where==='medical'&&data.role==='moderator'))&&can('remove_'+where+'_lot');
 const manager=()=>can('stock'),can=a=>data?.permissions.includes(a),product=id=>data.products.find(p=>p.id===id);
 async function rpc(name,args={}){if(!client||!session)throw Error('Inicia sessão para continuar.');const r=await client.rpc('gestock_'+name,args);if(r.error)throw Object.assign(new Error(r.error.message),{details:r.error.details,code:r.error.code});return r.data;}
 function photo(p){return imageURLs.has(p.id)?`<img class="material-thumb" src="${esc(imageURLs.get(p.id))}" alt="">`:'<span class="material-thumb placeholder" aria-hidden="true">▧</span>';}
 function quantity(name='p_quantity',zero=false,unlimited=false){return `<label class="quantity-field">Quantidade<input name="${name}" class="quantity-input" type="text" inputmode="numeric" pattern="[0-9]+" ${unlimited?'data-unlimited="true"':'maxlength="3"'} required ${zero?'data-zero="true"':''} autocomplete="off" aria-label="Quantidade${unlimited?'':', máximo 3 dígitos'}"></label>`;}
 function picker(){return `<div class="material-picker"><label>Nome do material<input type="search" data-product-search autocomplete="off" placeholder="Escreve para pesquisar…" required aria-autocomplete="list" aria-expanded="false"></label><input type="hidden" name="p_product"><div class="material-suggestions" role="listbox" aria-label="Materiais sugeridos" hidden></div><p class="selection-hint">Seleciona um dos materiais sugeridos.</p></div>`;}
 function table(headers,rows){return `<div class="stock-scroll"><table><thead><tr>${headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')||`<tr><td colspan="${headers.length}">Sem registos.</td></tr>`}</tbody></table></div>`;}
 function materialSearchBar(){
   const search = $('materialListSearch')?.value ?? '';
   return `
    <label class="material-management-filter">Pesquisar materiais
      <input type="search" id="materialListSearch" value="${esc(search)}"
        placeholder="Nome, marca ou número interno" aria-controls="materialListResults">
    </label>
    <p id="materialListNoResults" role="status" hidden>Nenhum material encontrado.</p>`;
 }
 function materialSearchText(p, code = p?.restock_order){
  return esc([p?.name,p?.brand,code].filter(value=>value!=null).join(' '));
 }
 function render(){
  const s=data;$('stockStatus').textContent=roleName(s.role,sessionTitle);
  let body='';
  $('stockDialog').dataset.page=page;
  if(page==='history'){
   body='<h3>As tuas últimas saídas</h3><p>Até 50 saídas registadas pela tua conta, da mais recente para a mais antiga.</p>'+table(['Data e hora','Veículo','Detalhes'],s.history.map(h=>`<tr data-history-row="${esc(h.id)}"><td>${esc(new Date(h.created_at).toLocaleString('pt-PT'))}</td><td>${esc(h.vehicle)}</td><td><button type="button" class="btn btn-secondary lot-icon-button" data-history-view="${esc(h.id)}" aria-expanded="false" aria-label="Ver materiais da saída de ${esc(new Date(h.created_at).toLocaleString('pt-PT'))}" title="Ver materiais">${svg.eye}</button></td></tr>`));
  }else if(page==='medical'){
   body=`<h3>Dar saída de material</h3><p>Uma saída corresponde a um único veículo. Adiciona os materiais e confirma a saída.</p>`;
   if(can('consume')) body+=`<form id="issueForm"><fieldset class="vehicle-checklist"><legend>Seleciona um veículo</legend>${s.vehicles.map(v=>`<label class="vehicle-choice"><input type="radio" name="vehicle" value="${esc(v.id)}" required><span>${esc(v.name)}</span></label>`).join('')||'<p>Não há veículos disponíveis. Contacta um administrador.</p>'}</fieldset><div class="issue-picker-row">${picker()}${quantity('quantity')}<button type="button" class="btn" data-add-cart>Adicionar</button></div><div id="issueCart">${cartHTML()}</div><button type="submit" class="btn btn-primary" ${!s.vehicles.length?'disabled':''}>Confirmar</button></form>`;
   else body+='<p>O teu perfil não tem permissão para registar saídas.</p>';
  }else if(page==='medicalStock'){
   body=inventory('medical');
  }else if(page==='replenish'){
   body=replenishment();
  }else if(page==='suppliers'){
   body=suppliersPage();
  }else if(page==='warehouse'){
   body=inventory('central');
  }else if(page==='receive'){
   body=`<h3>Entrada de material</h3><form class="transfer-form receive-form" data-operation="transfer">${picker()}<input type="hidden" name="p_kind" value="receive"><label>Lote (opcional)<input name="p_lot" maxlength="120" placeholder="SEM LOTE"></label><label>Validade (opcional)<input name="p_expiry" type="date"></label>${quantity('p_quantity',false,true)}<button class="btn btn-primary">Registar entrada</button></form>`;
  }else if(page==='reports'){
   body=`<h3>Relatórios PDF</h3>${isAdmin()?'<button type="button" class="btn btn-secondary" id="newOrder">Nota de encomenda</button>':''}<p>Listas de conferência com materiais, quantidades e espaço de verificação.</p><form id="pdfReportForm"><label>Relatório<select name="kind"><option value="consume">Saídas de material</option><option value="replenish">Reposições efetuadas</option><option value="medical">Stock do Posto Médico</option><option value="inventory">Inventário do Armazém de Saúde</option><option value="receive">Entradas de material</option></select></label><label>Desde<input type="date" name="start"></label><label>Até<input type="date" name="end"></label><button class="btn btn-primary">Gerar PDF</button><p class="report-period-note">O período aplica-se a movimentos; os relatórios de stock mostram a quantidade atual.</p></form>`;
  }else if(page==='movements'){
   body='<h3>Movimentos registados</h3><div id="movementTabs" role="group" aria-label="Tipo de histórico"></div><div id="movementFilters"></div><p id="movementCount" role="status"></p><div id="movementResults"></div>';
  }else if(page==='add'){
   body='<h3>Adicionar material</h3>';
   if(can('products'))body+=`<form data-operation="product"><label>Código Interno<input readonly placeholder="Automático ao guardar"></label><label>Nome<input name="p_name" maxlength="120" required></label><label>Marca (opcional)<input name="p_brand" maxlength="120"></label>${s.planning?supplierAlertFields():''}
    <button class="btn btn-primary">Adicionar material</button>
    ${s.planning?'<small class="form-hint">Deixa o alerta em branco para o desativar ou indica 0 para avisar apenas quando o stock esgotar.</small>':''}</form>`;
   else body+='<p>Sem permissão para adicionar materiais.</p>';
  }else if(page==='manage'){
   const codes=new Map(s.planning?.products.map(p=>[p.id,p.restock_order]));
   body='<h3>Gestão de Material</h3>'+materialSearchBar();
   body+=`<div class="stock-product-list" id="materialListResults">${s.products.map(p=>`<div class="managed-material" data-material-search="${materialSearchText(p,codes.get(p.id))}"><div class="product-management-row">${photo(p)}<div><strong>${codes.has(p.id)?esc(codes.get(p.id))+" · ":""}${esc(p.name)}</strong><small>${esc(p.brand)}</small></div>${can('images')?`<button type="button" class="btn btn-secondary" data-edit-product="${esc(p.id)}">Editar</button>`:''}${s.planning?`<button type="button" class="btn btn-secondary" data-material-plan="${esc(p.id)}">Configurar</button>`:''}</div></div>`).join('')||'<p>Ainda não existem materiais.</p>'}</div>`;
  }else if(page==='permissions'){
   if(s.role==='developer')body=`<h3>Permissões por cargo</h3>${table(['Permissão',roles.admin,roles.moderator,'Utilizador'],Object.entries(names).map(([a,label])=>`<tr><td>${label}</td>${['admin','moderator','user'].map(r=>{if((a==='remove_medical_lot'&&r==='user')||(a==='remove_central_lot'&&r!=='admin'))return '<td><span class="permission-minimum">Requer '+(a==='remove_medical_lot'?'Armazém ou PM':'Secção')+'</span></td>';return `<td><input type="checkbox" data-permission="${a}" data-role="${r}" aria-label="${esc(roles[r]+' - '+label)}" ${s.matrix.some(p=>p.role===r&&p.action===a)?'checked':''}></td>`;}).join('')}</tr>`))}<p>Os dois cargos de cada coluna partilham as mesmas permissões. As alterações aplicam-se de imediato no servidor. O Developer mantém acesso total e exclusivo ao seu cargo.</p>`;
   else body='<p>Apenas o Developer pode gerir as permissões.</p>';
  }
  $('stockDialog').querySelector('h2').textContent='Gestock · '+({history:'Histórico',permissions:'Gestor de permissões',medical:'Levantamento Material Posto Médico',medicalStock:'Posto Médico',suppliers:'Fornecedores',movements:'Movimentos',reports:'Relatórios',warehouse:'Armazém de Saúde',manage:'Gestão de Material',add:'Adicionar material',receive:'Entrada de material',replenish:'Reposição do Posto Médico'}[page]||'Gestão de Material');
  $('stockContent').innerHTML=body;
  if($('materialListSearch'))filterMaterials($('materialListSearch').value);
  if(page==='movements')setupMovements(s);
  if(page==='medical')for(const input of document.querySelectorAll('#issueForm [data-product-search],#issueForm [name=quantity]'))input.required=false;
 }
 function setupMovements(s){
  const normalize=value=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const batches=new Map(s.batches.map(b=>[b.id,b])), products=new Map(s.products.map(p=>[p.id,p]));
  const users=new Map(), zone={timeZone:'Europe/Lisbon'};
  const date=new Intl.DateTimeFormat('sv-SE',zone), time=new Intl.DateTimeFormat('pt-PT',{...zone,dateStyle:'short',timeStyle:'medium'});
  const sections=[];
  if(s.showStock)sections.push(['stock','Movimentos de stock']);
  if(s.activity)sections.push(['management','Gestão de material'],['admin','Atividade administrativa']);
  let section=sections[0][0];
  const tabs=$('movementTabs');
  tabs.innerHTML=sections.map(([key,label])=>`<button type="button" class="btn" data-section="${key}">${label}</button>`).join('');
  const actions={
   'stock:ADJUST':'Correção de stock','stock:CORRECT_LOT':'Correção de lote','stock:REMOVE_LOT':'Eliminação de lote','stock:RESTORE':'Restauro da Reciclagem',
   'material:CREATE':'Criação de material','material:EDIT':'Alteração de material','material:ARCHIVE':'Eliminação de material',
   'supplier:INSERT':'Criação de fornecedor','supplier:UPDATE':'Alteração de fornecedor','supplier:DELETE':'Eliminação de fornecedor',
   'order:CREATE':'Criação de encomenda','order:EDIT':'Alteração de encomenda','order:ARCHIVE':'Eliminação de encomenda',
   'vehicle:CREATE':'Criação de veículo','vehicle:EDIT':'Alteração de veículo','vehicle:ARCHIVE':'Eliminação de veículo',
   'users:CREATE':'Criação de conta','users:ROLE':'Alteração de cargo','users:USERNAME':'Alteração de nome de utilizador',
   'users:BLOCK':'Bloqueio','users:UNBLOCK':'Desbloqueio','users:PASSWORD_CHANGED':'Alteração de palavra-passe',
   'users:GRANT':'Permissão concedida','users:REVOKE':'Permissão retirada'
  };
  const entries=[...(s.showStock?s.movements:[]),...(s.activity||[])].map(m=>{
   const batch=batches.get(m.batch_id), p=products.get(batch?.product_id), at=new Date(m.created_at);
   const name=(m.username||m.actor||'').toUpperCase(), day=date.format(at);
   const actor=m.actor||name;
   users.set(actor,name);
   let detail=m.detail||'—';
   if(['users:GRANT','users:REVOKE'].includes(m.action)){
    const [group,permission]=detail.split(' · ');
    detail=(roles[group]||group)+' · '+(names[permission]||permission);
   }
   if(m.action==='users:ROLE')detail=detail.replace(/\b(section_lead|section_coordinator|warehouse_lead|pm_lead|admin|moderator|user)\b/g,key=>roleName(key));
   const cells=m.section?[time.format(at),actions[m.action]||m.action,detail,name]:[time.format(at),{consume:'Saída',receive:'Entrada',replenish:'Reposição'}[m.kind]||m.kind,
    [p?.name||'Material',p?.brand].filter(Boolean).join(' · '),batch?.lot||'—',m.quantity,name];
   return {section:m.section||'stock',actor,day,cells,text:normalize(cells.join(' '))};
  });
  const filters=$('movementFilters');
  filters.innerHTML=`<label>Pesquisar<input type="search" placeholder="Material, marca, lote, operação…" id="movementQuery"></label>
   <label>Data<input type="date" id="movementDate"></label>
   <label>Utilizador<select id="movementActor"><option value="">Todos os utilizadores</option>
   ${[...users].sort((a,b)=>a[1].localeCompare(b[1],'pt')).map(([id,name])=>`<option value="${esc(id)}">${esc(name)}</option>`).join('')}</select></label>
   <button type="button" class="btn btn-secondary">Limpar filtros</button>`;
  const query=$('movementQuery'), day=$('movementDate'), user=$('movementActor');
  function filter(){
   const words=normalize(query.value.trim()).split(/\s+/);
   const records=entries.filter(e=>e.section===section);
   const matches=records.filter(e=>(!day.value||day.value===e.day)&&(!user.value||user.value===e.actor)&&words.every(w=>e.text.includes(w)));
   $('movementCount').textContent=matches.length+' de '+records.length+(section==='stock'?' movimentos':' registos');
   $('movementResults').innerHTML=table(section==='stock'?['Data e hora','Operação','Material / marca','Lote','Quantidade','Utilizador']:['Data e hora','Operação','Detalhes','Utilizador'],
    matches.map(e=>'<tr>'+e.cells.map(c=>'<td>'+esc(c)+'</td>').join('')+'</tr>'));
  }
  filters.oninput=filter;
  filters.querySelector('button').onclick=()=>{query.value=day.value=user.value='';filter();query.focus();};
  function switchSection(key){
   section=key;
   for(const button of tabs.querySelectorAll('button'))button.setAttribute('aria-pressed',String(button.dataset.section===section));
   query.placeholder=section==='stock'?'Material, marca, lote, operação…':'Operação, detalhes, utilizador…';
   filter();
  }
  tabs.onclick=e=>{if(e.target.dataset.section)switchSection(e.target.dataset.section);};
  switchSection(section);
 }
 function suppliersPage(){
  const suppliers=data.planning.suppliers;
  return '<h3>Fornecedores</h3><div id="supplierEditor">'+supplierForm()+'</div>'+
    table(['Empresa','Contacto','Telefone','Email','Website','Ações'],suppliers.map(s=>`<tr>
      <td>${esc(s.name)}</td><td>${esc(s.contact)||'—'}</td><td>${esc(s.phone)||'—'}</td><td>${esc(s.email)||'—'}</td>
      <td>${esc(s.website)||'—'}</td>
      <td><button type="button" class="btn btn-secondary" data-edit-supplier="${esc(s.id)}">Editar</button>
      <button type="button" class="btn btn-secondary" data-delete-supplier="${esc(s.id)}">Eliminar</button></td>
    </tr>`));
 }
 function supplierForm(s={}){
  return `<form id="supplierForm">
    <input type="hidden" name="p_id" value="${esc(s.id)}">
    <label>Empresa<input name="p_name" maxlength="120" value="${esc(s.name)}" required></label>
    <label>Nome do contacto<input name="p_contact" maxlength="120" value="${esc(s.contact)}"></label>
    <label>Telefone<input name="p_phone" type="tel" inputmode="numeric" required maxlength="9" pattern="0|[0-9]{9}" placeholder="9 dígitos ou 0" aria-describedby="phoneHint" value="${esc(s.phone)}">
      <small id="phoneHint">Indica 9 dígitos ou 0 se desconhecido.</small></label>
    <label>Email<input name="p_email" type="email" maxlength="254" value="${esc(s.email)}"></label>
    <label>Website (opcional)<input name="p_website" type="text" inputmode="url" maxlength="2048" placeholder="www.exemplo.pt" value="${esc(s.website)}"></label>
    <button class="btn btn-primary">${s.id?'Guardar alterações':'Adicionar fornecedor'}</button>
    ${s.id?'<button type="button" class="btn btn-secondary" data-cancel-supplier>Cancelar</button>':''}
  </form>`;
 }
 function supplierAlertFields(p={}){
  return `    <label>Fornecedor<select name="p_supplier"><option value="">Sem fornecedor</option>
      ${data.planning.suppliers.map(s=>`<option value="${esc(s.id)}"${s.id===p.supplier_id?' selected':''}>${esc(s.name)}</option>`).join('')}
    </select></label>
    <label>Quantidade de alerta no Armazém<input type="number" name="p_minimum" min="0" max="2147483647" placeholder="Sem alerta" value="${esc(p.central_minimum)}"></label>
`;
 }
 function materialPlanForm(p){
  return `<h3>Configuração · ${esc(p.name)}</h3><form id="materialPlanForm">
    <input type="hidden" name="p_product" value="${esc(p.id)}">
    ${supplierAlertFields(p)}
    <label>Quantidade exigida no Posto Médico<input type="number" name="p_target" min="0" max="999" required value="${esc(p.target)}"></label>
    <label>Código Interno<input readonly value="${esc(p.restock_order)}"></label>
    <small class="form-hint">O alerta surge quando o stock válido é igual ou inferior ao limite. Deixa em branco para desativar ou indica 0 para avisar apenas quando esgotar.</small>
    <small class="form-hint">O Código Interno é atribuído automaticamente. A quantidade exigida de 0 desativa a reposição.</small>
    <div class="material-actions">
      <button type="submit" class="btn save-material">Guardar configuração</button>
      <button type="button" class="btn delete-material" data-archive-material="${esc(p.id)}">Apagar Material</button>
    </div>
  </form>`;
 }
 function replenishment(){
  const materials=data.planning.products.filter(p=>p.target>0||p.system_medical!=='0');
  return '<h3>Lista de reposição</h3><p>Conta o material existente e indica quanto vais repor. A sugestão na última coluna é calculada a partir da contagem.</p>'+
    (materials.some(p=>p.target>0)?'':'<p>Os administradores podem definir as quantidades exigidas em Gestão de Material.</p>')+
    '<form id="replenishForm">'+table(['Código Interno','Material','Exigida','Presente','A repor'],materials.map(p=>`<tr data-replenish-product="${esc(p.id)}">
      <td>${p.restock_order}</td><td><strong>${esc(p.name)}</strong><small>${esc(p.brand)}</small></td>
      <td>${p.target||'Sem objetivo'}</td>
      <td><input name="counted" type="number" min="0" max="9007199254740991" inputmode="numeric" aria-label="Quantidade presente de ${esc(p.name)}"></td>
      <td>${p.target>0?`<input name="restock" type="number" min="0" max="${p.target}" inputmode="numeric" placeholder="Após contagem" aria-label="Quantidade a repor de ${esc(p.name)}">`:'—'}</td>
    </tr>`))+
    (materials.some(p=>p.target>0)?'<button class="btn btn-primary">Registar reposição</button>':'')+'</form>';
 }
 function replenishmentLines(form){
  const products=new Map(data.planning.products.map(p=>[p.id,p]));
  const lines=[];
  for(const row of form.querySelectorAll('[data-replenish-product]')){
   const quantity=row.querySelector('[name=restock]')?.valueAsNumber;
   if(!quantity)continue;
   const p=products.get(row.dataset.replenishProduct), counted=row.querySelector('[name=counted]').valueAsNumber;
   if(!Number.isSafeInteger(counted)||counted<0)throw Error('Indica a quantidade presente de '+p.name+'.');
   if(quantity>Math.max(0,p.target-counted))throw Error('A quantidade a repor de '+p.name+' ultrapassa a falta indicada.');
   lines.push({product:p.id,counted,quantity,target:p.target,expected:p.system_medical});
  }
  if(!lines.length)throw Error('Indica a quantidade a repor de pelo menos um material.');
  return lines;
 }
 function cartHTML(){return table(['Material','Marca','Quantidade',''],cart.map(line=>{const p=product(line.product);return `<tr><td>${photo(p)} ${esc(p.name)}</td><td>${esc(p.brand)}</td><td>${invalidProducts.has(line.product)?`<span class="invalid-quantity" role="alert" aria-label="Quantidade inválida: ${line.quantity}">${line.quantity}</span><small class="quantity-error">Quantidade indisponível</small>`:line.quantity}</td><td><button type="button" class="btn btn-secondary" data-remove-cart="${esc(p.id)}" aria-label="Remover ${esc(p.name)}">Remover</button></td></tr>`;}));}
 function inventory(where){
  const groups=new Map();for(const b of data.batches){if(Number(b[where])<=0)continue;if(!groups.has(b.product_id))groups.set(b.product_id,[]);groups.get(b.product_id).push(b);}
  const cards=[...groups].sort(([a],[b])=>(product(a)?.name||'').localeCompare(product(b)?.name||'','pt')).map(([id,batches])=>{const p=product(id),total=batches.reduce((sum,b)=>sum+BigInt(b[where]),0n);batches.sort((a,b)=>a.expiry.localeCompare(b.expiry)||a.lot.localeCompare(b.lot,'pt'));
   return `<section class="inventory-material" data-inventory-product="${esc(id)}" data-material-search="${materialSearchText(p)}"><header>${photo(p)}<div><h4>${esc(p?.name)}</h4><small>${esc(p?.brand)}</small></div><span class="inventory-total">Total: ${total.toLocaleString('pt-PT')}</span></header>${table(['Lote','Validade','Quantidade','Ações'],batches.map(b=>`<tr data-inventory-batch="${esc(b.id)}"><td>${esc(b.lot)}</td><td>${esc(b.expiry==='infinity'?'Sem validade':new Date(b.expiry+'T12:00:00').toLocaleDateString('pt-PT'))}</td><td>${b[where]}</td><td><div class="lot-actions">${['developer','admin'].includes(data.role)&&manager()?`<button type="button" class="btn btn-secondary stock-correction-button" data-correct-batch="${esc(b.id)}" data-correct-location="${where}">Corrigir quantidade</button>${where==='central'?`<button type="button" class="btn btn-secondary stock-correction-button" data-correct-lot="${esc(b.id)}">Corrigir lote</button>`:''}`:''}${canRemove(where)?`<button type="button" class="btn lot-remove-button" data-remove-lot="${esc(b.id)}" data-remove-location="${where}" aria-label="Eliminar lote ${esc(b.lot)}" title="Eliminar lote">${svg.trash}<span>Eliminar lote</span></button>`:''}</div></td></tr>`))}</section>`;
  });
  return '<h3>'+(where==='medical'?'Posto Médico':'Inventário do Armazém de Saúde')+'</h3>'+materialSearchBar()+'<div id="materialListResults">'+(cards.join('')||'<p>Sem lotes com quantidade disponível.</p>')+'</div>'+'<div id="stockCorrectionEditor"></div>';
 }
 async function load(){const ticket=++generation,id=session?.user.id;$('stockStatus').textContent='A carregar…';try{
  if(page==='history'){const history=await rpc('history');if(ticket!==generation||session?.user.id!==id)return;data={role,history,permissions:[],products:[],batches:[]};actor=id;render();return;}
  const s=await rpc('snapshot');if(ticket!==generation||session?.user.id!==id)return;data=s;actor=id;imageURLs.clear();
  if(page==='movements' && (can('users')||(['developer','admin'].includes(s.role)&&can('reports')))){
   s.showStock=['developer','admin'].includes(s.role)&&can('reports');
   if(can('users'))s.activity=await rpc('activity');
   if(ticket!==generation||session?.user.id!==id)return;
   render();return;
  }
  if(page!=='movements')s.products=s.products.filter(p=>!p.archived);
  await Promise.all(s.products.filter(p=>p.image_path).map(async p=>{const r=await client.storage.from('gestock-images').createSignedUrl(p.image_path,600);if(!r.error)imageURLs.set(p.id,r.data.signedUrl);}));
  if(ticket!==generation||session?.user.id!==id)return;
  const admin=['developer','admin'].includes(s.role), staff=admin||s.role==='moderator';
  if(page==='permissions'&&s.role!=='developer'||page==='add'&&!can('products'))page='medical';
  if(page==='receive'&&!can('receive')||page==='replenish'&&(!staff||!can('replenish')))page='medical';
  if(page==='manage'&&!manager()||page==='reports'&&!can('reports')||page==='warehouse'&&!staff||
     page==='medicalStock'&&(!staff||!can('read'))||page==='movements'&&!can('users')&&(!admin||!can('reports'))||
     page==='suppliers'&&(!admin||!manager()))page='medical';
  if(page==='replenish'||page==='suppliers'||['manage','add'].includes(page)&&admin&&manager()){
   s.planning=await rpc('planning');
   if(ticket!==generation||session?.user.id!==id)return;
  }
  render();
 }catch(e){if(ticket===generation)$('stockStatus').textContent=e.message;}}
 async function show(p='medical'){page=p;$('stockDialog').dataset.page=p;$('stockContent').replaceChildren();if(!$('stockDialog').open)$('stockDialog').showModal();await load();}
 async function run(operation,args,message){if(busy)return;busy=true;const id=session?.user.id;const buttons=[...$('stockContent').querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);try{await rpc(operation,args);if(id!==session?.user.id)return;if(operation==='issue'){cart=[];invalidProducts.clear();request=crypto.randomUUID();}if(operation==='restock')restockRequest=null;await load();$('stockStatus').textContent=message;notify(message,'success');}catch(e){if(operation==='issue'){invalidProducts.clear();try{const detail=JSON.parse(e.details);if(detail.code==='GESTOCK_INSUFFICIENT_STOCK'&&Array.isArray(detail.products))for(const product of detail.products)if(cart.some(l=>l.product===product))invalidProducts.add(product);}catch{}if($('issueCart'))$('issueCart').innerHTML=cartHTML();$('issueCart')?.querySelector('.invalid-quantity')?.scrollIntoView({block:'nearest'});}$('stockStatus').textContent=e.message;buttons.filter(b=>b.isConnected).forEach(b=>b.disabled=false);}finally{busy=false;}}
 function selected(form){const id=form.querySelector('[name=p_product]')?.value,text=form.querySelector('[data-product-search]');const p=product(id);if(!p||text?.value!==(p.brand ? p.name+' · '+p.brand : p.name))throw Error('Clica num dos materiais sugeridos.');return p.id;}
 function readQuantity(input,zero=false){if(input.dataset.unlimited){const n=Number(input.value);if(!/^[0-9]+$/.test(input.value)||!Number.isSafeInteger(n)||n<(zero?0:1))throw Error('Indica uma quantidade inteira positiva válida.');return n;}if(!/^[0-9]{1,3}$/.test(input.value)||Number(input.value)<(zero?0:1))throw Error('A quantidade deve ser um número '+(zero?'entre 0':'entre 1')+' e 999.');return Number(input.value);}
 $('openStock').addEventListener('click',()=>show('manage'));
 for(const [id,p] of [['openMedical','medical'],['openMedicalStock','medicalStock'],['openSuppliers','suppliers'],['openWarehouse','warehouse'],['openReceive','receive'],['openReplenish','replenish'],['openReports','reports'],['openMovements','movements'],['openHistory','history'],['openPermissions','permissions'],['openAddMaterial','add']])document.addEventListener('click',e=>{if(e.target.closest('#'+id))show(p);});
 const confirmation=$('issueConfirmation');
 function confirmIssue(){
  confirmation.returnValue='no';
  confirmation.showModal();
  return new Promise(resolve=>confirmation.addEventListener('close',()=>resolve(confirmation.returnValue==='yes'),{once:true}));
 }
 $('stockDialog').addEventListener('close',()=>{if(confirmation.open)confirmation.close('no');});
 $('closeStock').addEventListener('click',()=>{if(!busy)$('stockDialog').close();});
 $('stockDialog').addEventListener('cancel',e=>{if(busy)e.preventDefault();});
 $('stockDialog').addEventListener('close',()=>{if($('stockDialog').open)return;generation++;data=null;imageURLs.clear();$('stockContent').replaceChildren();});
 const phoneError='Telefone inválido. Introduz 9 dígitos sem espaços ou apenas 0 se desconhecido.';
 // Reject the whole insertion before maxlength can silently truncate a pasted number.
 function checkPhoneInsertion(e){
  const field=e.target;
  if(field.name!=='p_phone')return;
  const text=e.clipboardData?.getData('text/plain')??e.data;
  if(!text)return;
  if(/[^0-9]/.test(text)||field.value.length-(field.selectionEnd-field.selectionStart)+text.length>9){
   e.preventDefault();
   field.setCustomValidity(phoneError);
   field.reportValidity();
  }
 }
 $('stockContent').addEventListener('beforeinput',checkPhoneInsertion);
 $('stockContent').addEventListener('paste',checkPhoneInsertion);
 $('stockContent').addEventListener('invalid',e=>{
  if(e.target.name==='p_phone')e.target.setCustomValidity(phoneError);
 },true);
 function openProductEditor(button, content) {
  const material = button.closest('.managed-material');
  if (!material) return;
  $('productEditor')?.remove();
  const editor = document.createElement('div');
  editor.id = 'productEditor';
  editor.innerHTML = content;
  material.append(editor);
  editor.scrollIntoView({block:'nearest'});
 }
 function normalizeMaterialSearch(text) {
  return String(text??'').normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt');
 }
 function materialSearchTerms(value) {
  return normalizeMaterialSearch(value).trim().split(/\s+/).filter(Boolean);
 }
 function filterMaterials(value) {
  const terms = materialSearchTerms(value);
  const rows = $('materialListResults').querySelectorAll('[data-material-search]');
  let matches = 0;
  for (const row of rows) {
   const text = normalizeMaterialSearch(row.dataset.materialSearch);
   row.hidden = !terms.every(term => text.includes(term));
   if (!row.hidden) matches++;
  }
  $('materialListNoResults').hidden = !terms.length || !rows.length || matches > 0;
 }
 $('stockContent').addEventListener('input',e=>{
  if(e.target.id==='materialListSearch'){filterMaterials(e.target.value);return;}
  if(e.target.name==='p_phone')e.target.setCustomValidity('');
  const input=e.target;if(input.classList.contains('quantity-input'))input.value=input.value.replace(/\D/g,'').slice(0,input.dataset.unlimited?16:3);
  if(input.name==='counted'){
   const next=input.closest('tr').querySelector('[name=restock]');
   if(next)next.placeholder=input.value&&input.validity.valid?String(Math.max(0,Number(next.max)-input.valueAsNumber)):'Após contagem';
  }
  if(!input.matches('[data-product-search]'))return;
  const box=input.closest('.material-picker'),list=box.querySelector('.material-suggestions');box.querySelector('[name=p_product]').value='';box.querySelector('.selection-hint').textContent='Seleciona um dos materiais sugeridos.';
  const terms=materialSearchTerms(input.value);
  const matches=terms.length?data.products.filter(p=>{
   const text=normalizeMaterialSearch([p.name,p.brand,p.restock_order].filter(v=>v!=null).join(' '));
   return terms.every(term=>text.includes(term));
  }).slice(0,12):[];
  list.innerHTML=matches.map(p=>`<button type="button" role="option" data-pick="${esc(p.id)}">${photo(p)}<span><strong>${esc(p.name)}</strong><small>${esc(p.brand)}</small></span></button>`).join('')||'<p>Sem materiais encontrados.</p>';list.hidden=!terms.length;input.setAttribute('aria-expanded',String(terms.length>0));
 });
 function closeHistoryDetails() {
  const button = $('stockContent').querySelector('[data-history-view][aria-expanded=true]');
  $('historyDetails')?.remove();
  button?.setAttribute('aria-expanded', 'false');
  button?.removeAttribute('aria-controls');
  return button;
 }
 $('stockContent').addEventListener('click',async e=>{try{
  if(busy)return;
  const editSupplier=e.target.closest('[data-edit-supplier]');
  if(editSupplier){
   $('supplierEditor').innerHTML=supplierForm(data.planning.suppliers.find(s=>s.id===editSupplier.dataset.editSupplier));
   $('supplierForm').elements.p_name.focus();
   return;
  }
  if(e.target.closest('[data-cancel-supplier]')){$('supplierEditor').innerHTML=supplierForm();return;}
  const deleteSupplier=e.target.closest('[data-delete-supplier]');
  if(deleteSupplier){
   const supplier=data.planning.suppliers.find(s=>s.id===deleteSupplier.dataset.deleteSupplier);
   if(await confirmGestock('Eliminar '+supplier.name+'? Os materiais associados ficam sem fornecedor.')){
    await run('supplier',{p_id:supplier.id,p_delete:true},'Fornecedor eliminado.');
   }
   return;
  }
  const removeMaterial=e.target.closest('[data-archive-material]');
  if(removeMaterial){
   const p=product(removeMaterial.dataset.archiveMaterial);
   if(!p)return;
   if(data.batches.some(b=>b.product_id===p.id&&(Number(b.central)>0||Number(b.medical)>0))){
    notify('Não é possível apagar um material com stock no Armazém de Saúde ou no Posto Médico.');
    return;
   }
   if(await confirmGestock('Mover «'+(p.brand ? p.name+' · '+p.brand : p.name)+'» para a Reciclagem? O histórico será mantido.')){
    await run('archive_material',{p_product:p.id},'Material movido para a Reciclagem.');
   }
   return;
  }
  const plan=e.target.closest('[data-material-plan]');
  if(plan){
   openProductEditor(plan, materialPlanForm(data.planning.products.find(p=>p.id===plan.dataset.materialPlan)));
   return;
  }
  const historyButton = e.target.closest('[data-history-view]');
  if (historyButton) {
   const issue = data.history.find(entry => entry.id === historyButton.dataset.historyView);
   const issueRow = historyButton.closest('[data-history-row]');
   if (!issue || !issueRow) return;

   closeHistoryDetails();
   const detailsRow = issueRow.parentElement.insertRow(issueRow.sectionRowIndex + 1);
   detailsRow.id = 'historyDetails';
   const cell = detailsRow.insertCell();
   cell.colSpan = issueRow.cells.length;
   cell.innerHTML = `<section class="history-details">
    <div class="history-detail-heading">
     <h3>${esc(issue.vehicle)} · ${esc(new Date(issue.created_at).toLocaleString('pt-PT'))}</h3>
     <button type="button" class="btn btn-secondary" data-history-close>Fechar detalhes</button>
    </div>
    ${table(['Material','Marca','Quantidade'], issue.lines.map(line =>
     `<tr><td>${esc(line.name)}</td><td>${esc(line.brand)}</td><td>${line.quantity}</td></tr>`
    ))}
   </section>`;
   historyButton.setAttribute('aria-expanded', 'true');
   historyButton.setAttribute('aria-controls', detailsRow.id);
   detailsRow.scrollIntoView({block:'nearest'});
   return;
  }
  if (e.target.closest('[data-history-close]')) {
   closeHistoryDetails()?.focus();
   return;
  }
  const removeLot=e.target.closest('[data-remove-lot]');if(removeLot){const where=removeLot.dataset.removeLocation;if(!canRemove(where))throw Error('Sem permissão para eliminar lotes neste local.');const b=data.batches.find(x=>x.id===removeLot.dataset.removeLot),p=product(b.product_id);$('stockCorrectionEditor').innerHTML=`<h3>Eliminar lote ${esc(b.lot)}</h3><p>${esc(p.name)} · ${where==='medical'?'Posto Médico':'Armazém de Saúde'} · ${b[where]} unidades. Os restantes lotes e o stock do outro local são preservados.</p><form id="removeLotForm"><input type="hidden" name="p_batch" value="${esc(b.id)}"><input type="hidden" name="p_location" value="${where}"><input type="hidden" name="p_expected" value="${b[where]}"><label>Motivo da eliminação<input name="p_reason" minlength="3" maxlength="300" required placeholder="Ex.: Lote danificado ou retirado"></label><button class="btn lot-remove-button">Eliminar lote deste local</button></form>`;$('stockCorrectionEditor').scrollIntoView({block:'nearest'});return;}
  const pick=e.target.closest('[data-pick]');if(pick){const box=pick.closest('.material-picker'),p=product(pick.dataset.pick);box.querySelector('[name=p_product]').value=p.id;box.querySelector('[data-product-search]').value=(p.brand ? p.name+' · '+p.brand : p.name);box.querySelector('[data-product-search]').setAttribute('aria-expanded','false');box.querySelector('.material-suggestions').hidden=true;box.querySelector('.selection-hint').textContent='Material selecionado.';return;}
  if(e.target.closest('[data-add-cart]')){const form=$('issueForm'),id=selected(form),q=readQuantity(form.querySelector('[name=quantity]'));if(cart.some(l=>l.product===id))throw Error('O material já está nesta saída. Remove-o para alterar a quantidade.');invalidProducts.delete(id);cart.push({product:id,quantity:q});$('issueCart').innerHTML=cartHTML();$('stockStatus').textContent=roleName(data.role,sessionTitle);form.querySelector('.selection-hint').textContent='Seleciona um dos materiais sugeridos.';form.querySelector('[name=p_product]').value='';form.querySelector('[data-product-search]').value='';form.querySelector('[name=quantity]').value='';return;}
  const remove=e.target.closest('[data-remove-cart]');if(remove){invalidProducts.delete(remove.dataset.removeCart);cart=cart.filter(l=>l.product!==remove.dataset.removeCart);$('issueCart').innerHTML=cartHTML();return;}
  const lotCorrection=e.target.closest('[data-correct-lot]');
  if(lotCorrection&&page==='warehouse'&&['developer','admin'].includes(data.role)&&manager()){
   const batch=data.batches.find(row=>row.id===lotCorrection.dataset.correctLot);
   if(!batch)return;
   const editor=$('stockCorrectionEditor');
   editor.innerHTML=`<h3>Corrigir lote · ${esc(product(batch.product_id)?.name)}</h3>
    <p>A correção aplica-se ao lote no Armazém de Saúde e no Posto Médico, se existir stock em ambos.</p>
    <form id="lotCorrectionForm">
     <input type="hidden" name="p_batch" value="${esc(batch.id)}">
     <input type="hidden" name="p_expected_lot" value="${esc(batch.lot)}">
     <label>Número do lote<input name="p_lot" value="${esc(batch.lot)}" required maxlength="120"></label>
     <label>Motivo da correção<input name="p_reason" required minlength="3" maxlength="300"></label>
     <button class="btn btn-primary">Guardar correção</button>
    </form>`;
   editor.scrollIntoView({block:'nearest'});
   editor.querySelector('[name=p_lot]').focus({preventScroll:true});
   return;
  }
  const correction=e.target.closest('[data-correct-batch]');if(correction&&['developer','admin'].includes(data.role)&&manager()){
   const b=data.batches.find(x=>x.id===correction.dataset.correctBatch),location=correction.dataset.correctLocation,p=product(b.product_id);
   $('stockCorrectionEditor').innerHTML=`<h3>Corrigir stock · ${esc(p.name)}</h3><p>${location==='central'?'Armazém de Saúde':'Posto Médico'} · ${esc(p.brand)} · Lote ${esc(b.lot)} · Validade ${esc(b.expiry==='infinity'?'Sem validade':b.expiry)} · Quantidade atual: ${b[location]}</p><form id="stockAdjustmentForm"><input type="hidden" name="p_batch" value="${esc(b.id)}"><input type="hidden" name="p_location" value="${esc(location)}"><input type="hidden" name="p_expected" value="${b[location]}">${quantity('p_quantity',true,true)}<label>Motivo da correção<input name="p_reason" required minlength="3" maxlength="300" placeholder="Ex.: Quantidade incorreta na entrada"></label><button class="btn btn-primary">Guardar correção</button></form>`;
   $('stockCorrectionEditor').scrollIntoView({block:'nearest'});return;
  }
  const edit=e.target.closest('[data-edit-product]');if(edit&&can('images')){const p=product(edit.dataset.editProduct);openProductEditor(edit,`<h3>Editar ${esc(p.name)}</h3><form id="productEditForm"><input type="hidden" name="id" value="${esc(p.id)}"><label>Nome<input name="name" value="${esc(p.name)}" required maxlength="120"></label><label>Marca (opcional)<input name="brand" value="${esc(p.brand)}" maxlength="120"></label><label>Mini imagem (PNG, JPG ou WebP, até 3 MB)<input type="file" name="image" accept="image/png,image/jpeg,image/webp"></label><label class="inline-check"><input type="checkbox" name="remove">Remover imagem</label><button class="btn btn-primary">Guardar alterações</button></form>`);}
 }catch(err){$('stockStatus').textContent=err.message;}});
 $('stockContent').addEventListener('submit',async e=>{e.preventDefault();if(busy)return;const f=e.target;try{
  if(f.id==='supplierForm'){
   const args=Object.fromEntries(new FormData(f));
   args.p_id=args.p_id||null;
   const website=args.p_website.trim();
   args.p_website=null;
   if(website){
    try{
     const url=new URL(/^https?:\/\//i.test(website)?website:'https://'+website);
     if(!url.hostname.includes('.')||url.username||url.password||/\s/.test(website))throw Error();
     args.p_website=url.href;
    }catch{throw Error('Website inválido. Exemplo: www.exemplo.pt');}
   }
   await run('supplier_details',args,'Fornecedor guardado.');
   return;
  }
  if(f.id==='materialPlanForm'){
   const args=Object.fromEntries(new FormData(f));
   args.p_supplier=args.p_supplier||null;
   args.p_minimum=args.p_minimum===''?null:Number(args.p_minimum);
   args.p_target=Number(args.p_target);
   await run('material_plan',args,'Configuração guardada.');
   return;
  }
  if(f.id==='replenishForm'){
   const lines=replenishmentLines(f),key=JSON.stringify(lines);
   if(restockRequest?.key!==key)restockRequest={key,id:crypto.randomUUID()};
   await run('restock',{p_request:restockRequest.id,p_lines:lines},'Reposição registada com sucesso.');
   return;
  }
  if(f.getAttribute('id')==='issueForm'){
   if(!cart.length)throw Error('Adiciona pelo menos um material à saída.');
   const v=f.querySelector('[name=vehicle]:checked');
   if(!v)throw Error('Seleciona um único veículo.');
   const ticket=generation;
   if(confirmation.open||!await confirmIssue())return;
   if(ticket!==generation||!f.isConnected||!$('stockDialog').open||actor!==session?.user.id)return;
   await run('issue',{p_vehicle:v.value,p_lines:cart,p_request:request},'Saída registada com sucesso.');
   return;
  }
  if(f.getAttribute('id')==='removeLotForm'){const args=Object.fromEntries(new FormData(f));args.p_expected=Number(args.p_expected);await run('remove_lot',args,'Lote eliminado deste local com sucesso.');return;}
  if(f.id==='lotCorrectionForm'){
   await run('correct_lot',Object.fromEntries(new FormData(f)),'Lote corrigido com sucesso.');
   return;
  }
  if(f.getAttribute('id')==='stockAdjustmentForm'){const args=Object.fromEntries(new FormData(f));args.p_quantity=readQuantity(f.querySelector('[name=p_quantity]'),true);args.p_expected=Number(args.p_expected);await run('adjust',args,'Quantidade corrigida com sucesso.');return;}
  if(f.getAttribute('id')==='pdfReportForm'){busy=true;try{const fd=new FormData(f);const report=await rpc('report',{p_kind:fd.get('kind'),p_start:fd.get('start')||null,p_end:fd.get('end')||null});const r=await window.spawnVault.saveReport(report);$('stockStatus').textContent=r.cancelled?'Exportação cancelada.':'Relatório PDF guardado.';}finally{busy=false;}return;}
  if(f.getAttribute('id')==='productEditForm'){busy=true;let uploaded=null;try{const fd=new FormData(f),p=product(fd.get('id')),file=fd.get('image');let img=fd.get('remove')?null:p.image_path;
   if(file?.size){if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>3145728)throw Error('Imagem inválida. Máximo 3 MB.');uploaded=session.user.id+'/'+crypto.randomUUID()+'.'+({ 'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[file.type]);const up=await client.storage.from('gestock-images').upload(uploaded,file,{contentType:file.type,upsert:false});if(up.error)throw up.error;img=uploaded;}
   await rpc('product_edit',{p_product:p.id,p_name:fd.get('name'),p_brand:fd.get('brand'),p_image:img});uploaded=null;await load();$('stockStatus').textContent='Item atualizado.';
  }catch(err){if(uploaded)await client.storage.from('gestock-images').remove([uploaded]);throw err;}finally{busy=false;}return;}
  const operation=f.dataset.operation,args=Object.fromEntries(new FormData(f));if(['transfer','target'].includes(operation))args.p_product=selected(f);
  if(operation==='transfer'&&args.p_kind==='receive'){
   args.p_lot=args.p_lot?.trim()||'SEM LOTE';
   args.p_expiry=args.p_expiry||null;
  }
  if(operation==='product' && 'p_minimum' in args){
   args.p_supplier=args.p_supplier||null;
   args.p_minimum=args.p_minimum===''?null:Number(args.p_minimum);
   await run('create_material',args,'Material adicionado.');
   return;
  }
  for(const k of ['p_quantity','p_target'])if(k in args)args[k]=readQuantity(f.querySelector('[name='+k+']'),k==='p_target');
  await run(operation,args,operation==='transfer'?(args.p_kind==='receive'?'Entrada registada com sucesso.':'Reposição registada com sucesso.'):'Alteração guardada.');
 }catch(err){$('stockStatus').textContent=err.message;}});
 $('stockContent').addEventListener('change',async e=>{if(e.target.dataset.permission){const input=e.target;await run('set_permission',{p_role:input.dataset.role,p_action:input.dataset.permission,p_enabled:input.checked},'Permissões guardadas.');if(data)render();}});
 async function vehicles(){const s=await rpc('snapshot');const host=$('adminVehiclesPanel');host.innerHTML=`<h3>Veículos</h3><form id="vehicleForm"><input type="hidden" name="id"><label>Designação<input name="name" required maxlength="80" placeholder="Ex.: ABSC 01"></label><button class="btn btn-primary">Guardar veículo</button></form><div>${s.vehicles.map(v=>`<div class="vehicle-admin-row"><strong>${esc(v.name)}</strong><button class="btn btn-secondary" data-vehicle-edit="${esc(v.id)}" data-vehicle-name="${esc(v.name)}">Editar</button><button class="btn btn-secondary" data-vehicle-delete="${esc(v.id)}">Eliminar</button></div>`).join('')||'<p>Sem veículos registados.</p>'}</div>`;}
 document.addEventListener('admin-tab-selected',e=>{if(e.target.id==='adminVehiclesTab')vehicles().catch(e=>notify(e.message));});
 document.addEventListener('submit',async e=>{if(e.target.getAttribute('id')!=='vehicleForm')return;e.preventDefault();if(busy)return;busy=true;try{const fd=new FormData(e.target);await rpc('vehicle',{p_name:fd.get('name'),p_id:fd.get('id')||null});await vehicles();notify('Veículo guardado.','success');}catch(e){notify(e.message);}finally{busy=false;}});
 document.addEventListener('click',async e=>{const edit=e.target.closest('[data-vehicle-edit]'),del=e.target.closest('[data-vehicle-delete]');if(edit){const f=$('vehicleForm');f.elements.id.value=edit.dataset.vehicleEdit;f.elements.name.value=edit.dataset.vehicleName;}if(del&&!busy&&await confirmGestock('Eliminar este veículo da lista? O histórico de saídas será preservado.')){busy=true;try{await rpc('vehicle',{p_name:'',p_id:del.dataset.vehicleDelete,p_delete:true});await vehicles();}catch(err){notify(err.message);}finally{busy=false;}}});
 window.GestockInventory={open:show,refresh:async()=>{if($('stockDialog').open&&!busy)await load();}};
 setInterval(()=>{if(actor&&session?.user.id!==actor){generation++;actor=null;data=null;restockRequest=null;cart=[];invalidProducts.clear();request=crypto.randomUUID();imageURLs.clear();if($('stockDialog').open)$('stockDialog').close();}},500);
})();
