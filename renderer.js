// GESTOCK v2 — Supabase online, grupos e permissões.
// Preenche a chave PÚBLICA abaixo. Nunca uses uma service_role/secret key.
const SUPABASE_URL = window.GESTOCK_CONFIG.supabaseUrl;
const SUPABASE_ANON_KEY = window.GESTOCK_CONFIG.supabaseKey;
const $ = id => document.getElementById(id);
const LOCAL_KEY = 'gestock.items.v1';
const GROUP_KEY = 'gestock.groups.v1';
const IMAGE_BUCKET = 'item-images';
let sessionUsername='',savingAccount=false,signingIn=false;
const usernamePattern=/^[A-Za-z0-9_$][A-Za-z0-9._$-]{2,39}$/;
let imageUrls = new Map(), pendingImage = null, removeImage = false, busySaving = false;
const sessionStore = { getItem: k => sessionStorage.getItem(k), setItem: (k,v) => sessionStorage.setItem(k,v), removeItem: k => sessionStorage.removeItem(k) };

let items=[], groups=[], client=null, session=null, role='user', toastTimer=null, view='dashboard', cardMode=false, favorites=new Set(), requests=[], trash=[], realtimeChannel=null, refreshPending=false, collapsedGroups=new Set();
const onlineConfigured=()=>Boolean(SUPABASE_URL && SUPABASE_ANON_KEY && !SUPABASE_ANON_KEY.startsWith('COLOCA_'));
let effectivePermissions=new Set();
const canPermission=a=>Boolean(session)&&(isDeveloper()||effectivePermissions.has(a));
const isDeveloper=()=>role==='developer' && Boolean(session);
const isAdmin=()=>['developer','admin'].includes(role) && Boolean(session);
const canEdit=()=>isAdmin();
const canCreate=()=>canPermission('products');
const canReview=()=>Boolean(session)&&['developer','admin','moderator'].includes(role);
let requestsReady=false,showRequestArchive=false;
let sessionTitle='';
const jobLabels={user:'Utilizador',warehouse_lead:'Responsável Armazém',pm_lead:'Responsável PM',section_lead:'Responsável Secção',section_coordinator:'Coordenador Secção'};
const jobKey=(base,title)=>base==='developer'?'developer':({admin:'section_lead',moderator:'warehouse_lead'}[title||base]||title||base);
const roleName=(base,title)=>base==='developer'?'Developer':jobLabels[jobKey(base,title)]||'Utilizador';
const jobOptions=selected=>Object.entries(jobLabels).map(([key,label])=>'<option value="'+key+'"'+(key===selected?' selected':'')+'>'+label+'</option>').join('');
$('createUserRole').innerHTML=jobOptions('user');
const escapeHtml=(v='')=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const normalizeRow=r=>({id:r.id??crypto.randomUUID(),name:String(r.name??r.item_name??'').trim(),spawn:String(r.spawn??r.spawn_name??'').trim(),group_id:r.group_id??null,created_at:r.created_at??null,category:String(r.category??'').trim(),description:String(r.description??'').trim(),image_path:r.image_path??null});
function notify(s,type='error'){
 const el=$('toast');el.textContent=s;el.dataset.type=type;el.setAttribute('role',type==='error'?'alert':'status');
 clearTimeout(toastTimer);if(el.matches(':popover-open'))el.hidePopover();
 // A toast dentro do diálogo ativo também continua acessível durante a modalidade.
 ([...document.querySelectorAll('dialog[open]')].at(-1)||document.body).append(el);
 el.classList.add('show');el.showPopover();
 toastTimer=setTimeout(()=>{el.classList.remove('show');if(el.matches(':popover-open'))el.hidePopover()},5000);
}
function readLocal(){try{return JSON.parse(localStorage.getItem(LOCAL_KEY))||[]}catch{return []}}
function saveLocal(){localStorage.setItem(LOCAL_KEY,JSON.stringify(items));localStorage.setItem(GROUP_KEY,JSON.stringify(groups));}
function readGroups(){try{return JSON.parse(localStorage.getItem(GROUP_KEY))||[]}catch{return []}}
const roots=()=>groups.filter(g=>!g.parent_id).sort((a,b)=>a.name.localeCompare(b.name,'pt'));
const children=id=>groups.filter(g=>g.parent_id===id).sort((a,b)=>a.name.localeCompare(b.name,'pt'));
function groupName(item){const g=groups.find(g=>g.id===item.group_id);if(!g)return item.category||'Sem subgrupo';const parent=groups.find(x=>x.id===g.parent_id);return parent?`${parent.name} / ${g.name}`:g.name;}
function groupMatches(item,id){return item.group_id===id || groups.find(g=>g.id===item.group_id)?.parent_id===id;}
function renderCategories(){const selected=$('categoryFilter').value;
 $('categoryList').innerHTML='<button class="nav-item" data-category="">◈ <span>Todos</span></button>'+roots().map(g=>`<div class="tree-root"><button class="nav-item tree-toggle" data-toggle="${escapeHtml(g.id)}">${collapsedGroups.has(g.id)?'▸':'▾'} <span>${escapeHtml(g.name)}</span></button>${collapsedGroups.has(g.id)?'':`<div class="tree-children">${children(g.id).map(c=>`<button class="nav-item" data-category="${escapeHtml(c.id)}">◇ <span>${escapeHtml(c.name)}</span></button>`).join('')}</div>`}</div>`).join('');
 $('categoryFilter').innerHTML='<option value="">Todos os grupos</option>'+roots().map(g=>`<option value="${escapeHtml(g.id)}">${escapeHtml(g.name)} (todos)</option>`+children(g.id).map(c=>`<option value="${escapeHtml(c.id)}">↳ ${escapeHtml(c.name)}</option>`).join('')).join('');$('categoryFilter').value=groups.some(g=>g.id===selected)?selected:'';$('categoryCount').textContent=groups.length;}
function getFiltered(){const q=$('searchInput').value.trim().toLocaleLowerCase('pt'),g=$('categoryFilter').value;return items.filter(x=>(view!=='favorites'||favorites.has(x.id))&&(!g||groupMatches(x,g))&&(!q||[x.name,x.spawn,groupName(x),x.description].some(s=>String(s||'').toLocaleLowerCase('pt').includes(q)))).sort((a,b)=>a.name.localeCompare(b.name,'pt'));}
function itemButtons(x){return `<button class="copy-btn" data-copy="${escapeHtml(x.id)}">▢ Copiar</button><button class="icon-btn small ${favorites.has(x.id)?'is-favorite':''}" data-favorite="${escapeHtml(x.id)}" title="Favorito">${favorites.has(x.id)?'★':'☆'}</button>${canEdit()?`<button class="icon-btn small" data-edit="${escapeHtml(x.id)}" title="Editar">✎</button><button class="icon-btn small danger" data-delete="${escapeHtml(x.id)}" title="Reciclagem">×</button>`:''}`;}
function renderDashboard(){const latest=[...items].sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||''))).slice(0,6);$('dashboardGrid').innerHTML=[['Itens',items.length],['Grupos principais',roots().length],['Subgrupos',groups.filter(g=>g.parent_id).length],['Favoritos',favorites.size],['Pedidos pendentes',requests.filter(r=>r.status==='pending').length]].map(([k,v])=>`<div class="stat-card"><span>${escapeHtml(k)}</span><strong>${v}</strong></div>`).join('');$('dashboardRecent').innerHTML=latest.map(x=>`<div class="feature-row"><strong>${escapeHtml(x.name)}</strong><code>${escapeHtml(x.spawn)}</code><span>${escapeHtml(groupName(x))}</span></div>`).join('')||'<p class="muted">Sem itens.</p>';}
function render(){if(!canPermission('users')&&!canPermission('vehicles')){if($('adminDialog').open)$('adminDialog').close();if($('blockUserDialog').open)$('blockUserDialog').close();if($('createUserDialog').open)$('createUserDialog').close();}renderCategories();const filtered=getFiltered();$('totalCount').textContent=items.length;$('resultCount').textContent=filtered.length;$('footerCount').textContent=`${filtered.length} ${filtered.length===1?'item':'itens'}`;$('emptyState').style.display=filtered.length?'none':'block';
 $('itemsBody').innerHTML=filtered.map(x=>`<tr><td><div class="item-identity">${imageUrls.has(x.id)?`<button class="image-zoom" data-image="${escapeHtml(x.id)}" aria-label="Ampliar imagem de ${escapeHtml(x.name)}"><img class="item-thumb" src="${escapeHtml(imageUrls.get(x.id))}" alt=""></button>`:'<span class="item-thumb item-placeholder">SV</span>'}<strong>${escapeHtml(x.name)}</strong></div></td><td><code class="spawn-code">${escapeHtml(x.spawn)}</code></td><td><span class="category-chip">${escapeHtml(groupName(x))}</span></td><td class="description-cell">${escapeHtml(x.description||'—')}</td><td class="row-actions">${itemButtons(x)}</td></tr>`).join('');
 $('itemsCards').innerHTML=filtered.map(x=>`<article class="item-card">${imageUrls.has(x.id)?`<button class="image-zoom card-zoom" data-image="${escapeHtml(x.id)}" aria-label="Ampliar imagem de ${escapeHtml(x.name)}"><img class="card-image" src="${escapeHtml(imageUrls.get(x.id))}" alt=""></button>`:'<div class="card-image card-placeholder">SV</div>'}<h3>${escapeHtml(x.name)}</h3><code>${escapeHtml(x.spawn)}</code><p>${escapeHtml(groupName(x))}</p><div class="card-actions">${itemButtons(x)}</div></article>`).join('');
 $('emptyAddBtn').hidden=!canCreate();$('manageUsersBtn').hidden=!canPermission('users')&&!canPermission('vehicles');$('navTrash').hidden=!isAdmin();
 $('dashboardPanel').hidden=view!=='dashboard';$('catalogToolbar').hidden=!['catalog','favorites'].includes(view);$('catalogStats').hidden=!['catalog','favorites'].includes(view);$('catalogPanel').hidden=!['catalog','favorites'].includes(view);$('requestsPanel').hidden=view!=='requests';$('trashPanel').hidden=view!=='trash';$('itemsCards').hidden=!cardMode;$('itemsTable').hidden=cardMode;
 $('viewToggle').textContent=cardMode?'☷ Vista em tabela':'▦ Vista em cartões';document.querySelectorAll('.sidebar .nav-item[id^="nav"]').forEach(el=>el.classList.toggle('active',({dashboard:'navDashboard',catalog:'navAll',favorites:'navFavorites',requests:'navRequests',trash:'navTrash'}[view]===el.id)));
 renderDashboard();renderRequests();renderTrash();window.dispatchEvent(new Event('gestock:render'));}
function renderGroupOptions(selected=null){$('itemGroupOptions').innerHTML=roots().map(g=>`<div class="option-root"><strong>▾ ${escapeHtml(g.name)}</strong>${children(g.id).map(c=>`<label class="group-option"><input type="checkbox" name="itemGroup" value="${escapeHtml(c.id)}" ${c.id===selected?'checked':''}><span>${escapeHtml(c.name)}</span></label>`).join('')||'<p class="muted">Sem subgrupos</p>'}</div>`).join('')||'<div class="group-empty">Cria primeiro um grupo principal e um subgrupo.</div>';}
function renderGroupManager(){const counts=new Map(groups.map(g=>[g.id,items.filter(x=>groupMatches(x,g.id)).length]));$('newGroupParent').innerHTML='<option value="">Grupo principal</option>'+roots().map(g=>`<option value="${escapeHtml(g.id)}">Subgrupo de ${escapeHtml(g.name)}</option>`).join('');$('groupManagerList').innerHTML=roots().map(g=>`<div class="manager-root"><div class="group-manager-row"><span class="group-name">▣ <strong>${escapeHtml(g.name)}</strong> <small>(${counts.get(g.id)} itens)</small></span><button class="btn btn-secondary" data-rename="${escapeHtml(g.id)}">Editar</button><button class="btn btn-secondary" data-remove="${escapeHtml(g.id)}" ${children(g.id).length?'disabled':''}>Eliminar</button></div>${children(g.id).map(c=>`<div class="group-manager-row manager-child"><span class="group-name">↳ ${escapeHtml(c.name)} <small>(${counts.get(c.id)} itens)</small></span><button class="btn btn-secondary" data-rename="${escapeHtml(c.id)}">Editar</button><button class="btn btn-secondary" data-remove="${escapeHtml(c.id)}" ${counts.get(c.id)?'disabled':''}>Eliminar</button></div>`).join('')}</div>`).join('')||'<p class="muted">Sem grupos.</p>';}
async function loadOnline(){if(!client||!session)return;await ensureSpawnVaultAccess();if(!session)return;const [g,i,r]=await Promise.all([client.from('groups').select('id,name,parent_id').order('name'),client.from('items').select('*').is('deleted_at',null).order('name'),client.from('user_roles').select('role').eq('user_id',session.user.id).maybeSingle()]);for(const x of [g,i,r])if(x.error)throw x.error;groups=g.data||[];items=(i.data||[]).map(x=>normalizeRow({...x,spawn:x.spawn_name}));role=r.data?.role||'user';const identity=await client.rpc('gestock_access_status');if(identity.error)throw identity.error;role=identity.data?.role||role;sessionTitle=identity.data?.job_title||'';effectivePermissions=new Set(identity.data?.permissions||[]);const account=await client.from('spawnvault_accounts').select('username').eq('user_id',session.user.id).maybeSingle();if(account.error&&!['42P01','PGRST205'].includes(account.error.code))throw account.error;sessionUsername=account.data?.username||session.user.user_metadata?.username||session.user.email?.split('@')[0]||'';await Promise.all([loadFavorites(),loadRequests(),isAdmin()?loadTrash():Promise.resolve()]);await refreshImageUrls();render();updateConnection();}
async function refreshImageUrls(){
 imageUrls=new Map(); if(!client||!session)return;
 const withImages=items.filter(x=>x.image_path);
 await Promise.all(withImages.map(async x=>{
   const {data,error}=await client.storage.from(IMAGE_BUCKET).createSignedUrl(x.image_path,3600);
   if(!error&&data?.signedUrl)imageUrls.set(x.id,data.signedUrl);
 }));
}
async function uploadImage(file){
 if(!file)return null;
 const allowed=['image/png','image/jpeg','image/webp','image/gif'];
 if(!allowed.includes(file.type))throw Error('Formato não suportado. Usa PNG, JPG, WebP ou GIF.');
 if(file.size>3*1024*1024)throw Error('A imagem deve ter no máximo 3 MB.');
 const ext={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif'}[file.type];
 const path=`${crypto.randomUUID()}.${ext}`;
 const {error}=await client.storage.from(IMAGE_BUCKET).upload(path,file,{contentType:file.type,upsert:false});
 if(error)throw error;
 return path;
}
async function saveItem(item){
 if(!client||!session)throw Error('Inicia sessão para continuar.');if(!items.some(x=>x.id===item.id)&&!canCreate())throw Error('Apenas o Developer pode adicionar itens.');
 if(!groups.some(g=>g.id===item.group_id&&g.parent_id))throw Error('Seleciona um subgrupo existente.');
 const previous=items.find(x=>x.id===item.id);
 if(previous&&!isAdmin())throw Error('Apenas administradores podem editar itens.');
 const oldPath=previous?.image_path||null;
 let newPath=null,committed=false;
 try{
   if(pendingImage)newPath=await uploadImage(pendingImage);
   const path=newPath||(removeImage?null:oldPath);
   const payload={name:item.name,spawn_name:item.spawn,category:groupName(item),group_id:item.group_id,description:item.description,image_path:path};
   const query=pendingRequestId?client.rpc('spawnvault_review_request',{request_id:pendingRequestId,decision:'approved',item_data:payload}):previous?client.from('items').update(payload).eq('id',item.id).select('id'):client.from('items').insert({...payload,created_by:session.user.id}).select('id');
   const {data,error}=await query;
   if(error)throw error;
   if(!data||Array.isArray(data)&&!data.length)throw Error('Não foi possível guardar. Verifica as permissões da base de dados.');
   committed=true;pendingRequestId=null;
   try{await loadOnline()}catch(e){notify('Item guardado. Não foi possível atualizar o catálogo: '+e.message);}
   if(oldPath&&oldPath!==path)await client.storage.from(IMAGE_BUCKET).remove([oldPath]);
 }catch(e){if(newPath&&!committed)await client.storage.from(IMAGE_BUCKET).remove([newPath]);throw e;}
}
async function deleteItem(id){if(!isAdmin())return;if(!confirm('Mover este item para a reciclagem?'))return;try{const {data,error}=await client.from('items').update({deleted_at:new Date().toISOString()}).eq('id',id).select('id');if(error)throw error;if(!data?.length)throw Error('Sem permissão.');await loadOnline();notify('Item movido para a reciclagem.','success')}catch(e){notify(`Erro: ${e.message}`)}}
function openItem(item=null){if(item?!isAdmin():!canCreate())return;pendingRequestId=null; if(!groups.some(g=>g.parent_id)){notify('Cria primeiro um subgrupo em «Gerir grupos».');return;}$('itemForm').reset();pendingImage=null;removeImage=false;$('itemImagePreview').src=item?.id&&imageUrls.has(item.id)?imageUrls.get(item.id):'';$('itemImagePreview').hidden=!Boolean(item?.id&&imageUrls.has(item.id));$('removeImageBtn').hidden=!Boolean(item?.image_path);$('itemImage').value='';$('itemId').value=item?.id||'';$('itemName').value=item?.name||'';$('itemSpawn').value=item?.spawn||'';$('itemDescription').value=item?.description||'';$('dialogTitle').textContent=item?'Editar item':'Adicionar item';renderGroupOptions(item?.group_id||groups.find(g=>g.id===$('categoryFilter').value&&g.parent_id)?.id||null);$('dialogNote').textContent='Cada item pertence a um único grupo existente.';$('itemDialog').showModal();}
async function createGroup(name,parent_id=null){if(!isAdmin())throw Error('Sem permissão.');name=name.trim();if(!name||name.length>60)throw Error('Nome inválido.');if(parent_id&&!roots().some(g=>g.id===parent_id))throw Error('Grupo principal inválido.');if(groups.some(g=>g.name.toLocaleLowerCase('pt')===name.toLocaleLowerCase('pt')))throw Error('Já existe um grupo com esse nome.');const {error}=await client.from('groups').insert({name,parent_id,created_by:session.user.id});if(error)throw error;await loadOnline();renderGroupManager();}
async function renameGroup(id,name){if(!isAdmin())throw Error('Sem permissão.');name=name.trim();if(!name||name.length>60)throw Error('Nome inválido.');if(groups.some(g=>g.id!==id&&g.name.toLocaleLowerCase('pt')===name.toLocaleLowerCase('pt')))throw Error('Já existe um grupo com esse nome.');const {data,error}=await client.from('groups').update({name}).eq('id',id).select('id');if(error)throw error;if(!data?.length)throw Error('Não foi possível alterar o grupo.');await loadOnline();renderGroupManager();}
async function removeGroup(id){if(!isAdmin())return;if(items.some(x=>groupMatches(x,id))||children(id).length)return notify('Grupo com itens ou subgrupos associados.');if(!confirm('Eliminar este grupo?'))return;try{const {error}=await client.from('groups').delete().eq('id',id);if(error)throw error;await loadOnline();renderGroupManager();notify('Grupo eliminado.','success')}catch(e){notify(`Erro: ${e.message}`)}}
function showLogin(){$('appShell').hidden=true;if(!$('authDialog').open)$('authDialog').showModal();}
function updateConnection(){const online=Boolean(client&&session);$('connectionDot').classList.toggle('online',online);$('connectionText').textContent=online?'Ligado à nuvem':(onlineConfigured()?'Sessão não iniciada':'Modo local');$('userText').textContent=session?.user?.email?`${(sessionUsername||session.user.email).toUpperCase()} · ${roleName(role,sessionTitle)}`:(onlineConfigured()?'Clica para iniciar sessão':'Dados neste computador');$('syncPill').textContent=online?'Sincronizado':(onlineConfigured()?'Sem sessão':'Local');$('syncPill').classList.toggle('online-pill',online);}
async function onSession(s){if(s?.user.id!==session?.user.id){view='dashboard';recycleSelecting=false;recycleSelection.clear();}session=s;effectivePermissions=new Set();role='user';sessionTitle='';sessionUsername='';items=[];groups=[];favorites=new Set();requests=[];requestsReady=false;showRequestArchive=false;trash=[];imageUrls=new Map();if(realtimeChannel&&client){await client.removeChannel(realtimeChannel);realtimeChannel=null;}if(session){try{if(!await window.GestockPasswordGate.check()){window.dispatchEvent(new Event('gestock:session'));return;}await loadOnline();subscribeRealtime();$('appShell').hidden=false;if($('authDialog').open)$('authDialog').close();}catch(e){$('appShell').hidden=true;showLogin();$('authMessage').textContent=e.code==='SPAWNVAULT_BLOCKED'?e.message:`Erro de sincronização: ${e.message}`;}}else{render();showLogin()}updateConnection();window.dispatchEvent(new Event('gestock:session'));}
async function setupSupabase(){if(!onlineConfigured()){showLogin();$('authMessage').textContent='Configura o URL e a chave pública do Supabase no renderer.js.';return;}if(!window.supabase){notify('Não foi possível carregar o Supabase. Verifica a internet.');showLogin();updateConnection();return;}client=window.supabase.createClient(SUPABASE_URL,SUPABASE_ANON_KEY,{auth:{storage:sessionStore,persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});const {data,error}=await client.auth.getSession();if(error)throw error;client.auth.onAuthStateChange((_event,s)=>{if(s?.access_token===session?.access_token)return;setTimeout(()=>onSession(s),0)});await onSession(data.session);}
async function loadFavorites(){favorites=new Set();if(!session)return;const {data,error}=await client.from('item_favorites').select('item_id').eq('user_id',session.user.id);if(error)throw error;favorites=new Set((data||[]).map(x=>x.item_id));}
async function toggleFavorite(id){if(!session)return;const had=favorites.has(id);const {error}=had?await client.from('item_favorites').delete().eq('user_id',session.user.id).eq('item_id',id):await client.from('item_favorites').insert({user_id:session.user.id,item_id:id});if(error)return notify(`Erro: ${error.message}`);had?favorites.delete(id):favorites.add(id);render();}
async function loadRequests(){
 if(!session)return;const {data,error}=await client.rpc('spawnvault_list_requests');
 if(error){
  if(!['PGRST202','42883'].includes(error.code))throw error;
  requestsReady=false;const old=await client.from('item_requests').select('*').order('created_at',{ascending:false}).limit(200);
  if(old.error)throw old.error;requests=old.data||[];return;
 }
 requestsReady=true;requests=data||[];
}
async function loadTrash(){
 const id=session?.user.id;
 if(!isAdmin())return;
 const [legacy,bin]=await Promise.all([
  client.from('items').select('id,name,spawn_name,deleted_at').not('deleted_at','is',null).order('deleted_at',{ascending:false}).limit(200),
  client.rpc('gestock_bin')
 ]);
 if(session?.user.id!==id||!isAdmin())return;
 trash=[...(bin.data||[]),...(legacy.data||[]).map(x=>({...x,kind:'catalog'}))].sort((a,b)=>Date.parse(b.deleted_at)-Date.parse(a.deleted_at));
 trashIncomplete=Boolean(bin.error||legacy.error);
}
let trashIncomplete=false;
let recycleSelecting=false,recycleDeleting=false;
const recycleSelection=new Set();
const recycleKey=entry=>entry.kind+':'+entry.id;
function renderRequests(){
 $('requestMigrationHint').hidden=requestsReady;
 $('requestArchiveBtn').disabled=!requestsReady;
 $('requestArchiveBtn').textContent=showRequestArchive?'← Voltar aos pedidos':'Arquivo ('+requests.filter(r=>r.is_archived).length+')';
 $('requestArchiveBtn').setAttribute('aria-pressed',String(showRequestArchive));
 const visible=requests.filter(r=>Boolean(r.is_archived)===showRequestArchive);
 const status={pending:'Pendente',approved:'Aceite',rejected:'Rejeitado'};
 $('requestsList').innerHTML=visible.map(r=>{
  const id=escapeHtml(r.id),pending=r.status==='pending';
  const actions=requestsReady?(pending?
   (isDeveloper()?'<button class="btn btn-primary" data-approve="'+id+'">Aprovar</button>':'')+(canReview()?'<button class="btn btn-secondary" data-reject="'+id+'">Rejeitar</button>':'')+
   (r.requested_by===session?.user.id?'<button class="btn btn-secondary" data-cancel-request="'+id+'">Eliminar pedido</button>':''):
   '<button class="btn btn-secondary" '+(r.is_archived?'data-unarchive':'data-archive')+'="'+id+'">'+(r.is_archived?'Retirar do arquivo':'Arquivar')+'</button>'):'';
  return '<div class="feature-row request-row"><div><strong>'+escapeHtml(r.name)+'</strong> <code>'+escapeHtml(r.spawn_name)+'</code><p class="muted">'+escapeHtml(r.reason||'Sem observações')+'</p><p>Pedido por: <strong>'+escapeHtml((r.requester_username||r.requested_by||'Conta removida').toUpperCase())+'</strong></p><small>'+escapeHtml(status[r.status]||r.status)+(pending?'':' · '+(r.status==='approved'?'Aceite':'Rejeitado')+' por: '+escapeHtml((r.reviewer_username||'Conta removida').toUpperCase()))+'</small></div><div class="request-actions">'+actions+'</div></div>';
 }).join('')||'<p class="muted panel-padding">'+(showRequestArchive?'O teu arquivo está vazio.':'Sem pedidos nesta lista.')+'</p>';
}
function renderTrash(){
 const kinds={material:'Material',lot:'Lote',vehicle:'Veículo',supplier:'Fornecedor',order:'Encomenda',catalog:'Catálogo'};
 const list=$('trashList');
 if(!isAdmin()){list.replaceChildren();return;}
 for(const key of recycleSelection)if(!trash.some(entry=>recycleKey(entry)===key))recycleSelection.delete(key);
 list.innerHTML=(trashIncomplete?'<p role="alert">Não foi possível consultar todos os registos. Volta a abrir a Reciclagem.</p>':'')+
 trash.map(x=>`<article class="recycle-row">${recycleSelecting?`<input type="checkbox" data-recycle-select="${escapeHtml(recycleKey(x))}" aria-label="Selecionar ${escapeHtml(x.name)}" ${recycleSelection.has(recycleKey(x))?'checked':''} ${recycleDeleting?'disabled':''}>`:''}<div><small>${kinds[x.kind]} · ${x.deleted_at?escapeHtml(new Date(x.deleted_at).toLocaleString('pt-PT',{timeZone:'Europe/Lisbon'})):'Data desconhecida'} · ${escapeHtml(x.actor||'Utilizador desconhecido')}</small>
 <strong>${escapeHtml(x.name)}</strong>${x.reason||x.spawn_name?`<span>${escapeHtml(x.reason||x.spawn_name)}</span>`:''}</div>
 ${recycleSelecting?'':x.changed?'<span>Saldo alterado. Confirma o stock físico.</span>':`<button class="btn" data-restore="${escapeHtml(x.id)}">Restaurar</button>`}</article>`).join('')+
 (!trash.length&&!trashIncomplete?'<p class="panel-padding">Reciclagem vazia.</p>':'');
 updateRecycleControls();
}
async function reloadFeatures(){await Promise.all([loadFavorites(),loadRequests(),isAdmin()?loadTrash():Promise.resolve()]);render();}
function subscribeRealtime(){if(!client||!session)return;realtimeChannel=client.channel('spawnvault-v22').on('postgres_changes',{event:'*',schema:'public',table:'items'},scheduleRefresh).on('postgres_changes',{event:'*',schema:'public',table:'groups'},scheduleRefresh).on('postgres_changes',{event:'*',schema:'public',table:'item_requests'},scheduleRefresh).subscribe();}
function scheduleRefresh(){if(refreshPending)return;refreshPending=true;setTimeout(async()=>{refreshPending=false;if(!session)return;try{await loadOnline()}catch(e){notify(`Sincronização: ${e.message}`)}},650);}
$('emptyAddBtn').addEventListener('click',()=>openItem());$('closeDialog').addEventListener('click',()=>{pendingRequestId=null;$('itemDialog').close()});$('cancelDialog').addEventListener('click',()=>{pendingRequestId=null;$('itemDialog').close()});$('searchInput').addEventListener('input',render);$('categoryFilter').addEventListener('change',render);$('refreshBtn').addEventListener('click',async()=>{try{if(client&&session)await loadOnline();else if(!onlineConfigured()){items=readLocal();groups=readGroups();render()}notify('Catálogo atualizado.','success')}catch(e){notify(`Erro: ${e.message}`)}});$('navAll').addEventListener('click',()=>{view='catalog';$('categoryFilter').value='';render()});$('categoryList').addEventListener('click',e=>{const b=e.target.closest('[data-category]');if(b){view='catalog';$('categoryFilter').value=b.dataset.category;render()}const t=e.target.closest('[data-toggle]');if(t){const id=t.dataset.toggle;collapsedGroups.has(id)?collapsedGroups.delete(id):collapsedGroups.add(id);renderCategories()}});
$('itemGroupOptions').addEventListener('change',e=>{if(e.target.matches('input[type="checkbox"]')&&e.target.checked)$('itemGroupOptions').querySelectorAll('input').forEach(c=>{if(c!==e.target)c.checked=false})});
$('itemsBody').addEventListener('click',handleItemAction);$('itemsCards').addEventListener('click',handleItemAction);async function handleItemAction(e){const image=e.target.closest('[data-image]');if(image){await openImage(image.dataset.image);return;}const copy=e.target.closest('[data-copy]'),edit=e.target.closest('[data-edit]'),del=e.target.closest('[data-delete]');if(copy){const item=items.find(x=>x.id===copy.dataset.copy);if(item){try{await window.spawnVault.copyText(item.spawn);notify(`Spawn "${item.spawn}" copiado.`,'success')}catch(err){notify(`Erro ao copiar: ${err.message}`)}}}if(edit){const item=items.find(x=>x.id===edit.dataset.edit);if(item)openItem(item)}if(del)await deleteItem(del.dataset.delete);const fav=e.target.closest('[data-favorite]');if(fav)await toggleFavorite(fav.dataset.favorite);}
$('itemImage').addEventListener('change',e=>{const file=e.target.files[0];if(!file)return;if(!['image/png','image/jpeg','image/webp','image/gif'].includes(file.type)||file.size>3*1024*1024){notify('Imagem inválida: PNG, JPG, WebP ou GIF, até 3 MB.');e.target.value='';return;}pendingImage=file;removeImage=false;const reader=new FileReader();reader.onload=()=>{$('itemImagePreview').src=reader.result;$('itemImagePreview').hidden=false};reader.readAsDataURL(file);$('removeImageBtn').hidden=false;});
$('removeImageBtn').addEventListener('click',()=>{pendingImage=null;removeImage=true;$('itemImage').value='';$('itemImagePreview').hidden=true;$('itemImagePreview').removeAttribute('src');$('removeImageBtn').hidden=true;});
$('itemForm').addEventListener('submit',async e=>{e.preventDefault();const selected=$('itemGroupOptions').querySelector('input:checked');if(!selected)return notify('Seleciona um subgrupo.');const item=normalizeRow({id:$('itemId').value||crypto.randomUUID(),name:$('itemName').value,spawn:$('itemSpawn').value,group_id:selected.value,description:$('itemDescription').value});if(!item.name||!item.spawn)return notify('Preenche o nome e o spawn.');if(items.some(x=>x.id!==item.id&&x.spawn.toLowerCase()===item.spawn.toLowerCase()))return notify('Já existe um item com este nome de spawn.');if(busySaving)return;busySaving=true;try{await saveItem(item); $('itemDialog').close();notify('Item guardado.','success')}catch(err){notify(`Erro ao guardar: ${err.message}`)}finally{busySaving=false}});
$('groupForm').addEventListener('submit',async e=>{e.preventDefault();try{await createGroup($('newGroupName').value,$('newGroupParent').value||null);$('newGroupName').value='';notify('Grupo criado.','success')}catch(err){notify(`Erro: ${err.message}`)}});$('groupManagerList').addEventListener('click',async e=>{const rename=e.target.closest('[data-rename]'),remove=e.target.closest('[data-remove]');if(rename){const g=groups.find(g=>g.id===rename.dataset.rename);if(!g)return;const row=rename.closest('.group-manager-row');row.innerHTML=`<form class="rename-group-form" data-group="${escapeHtml(g.id)}"><input maxlength="60" required aria-label="Novo nome do grupo" value="${escapeHtml(g.name)}"><button class="btn btn-primary" type="submit">Guardar</button><button class="btn btn-secondary" type="button" data-cancel-rename>Cancelar</button></form>`;row.querySelector('input').focus();}if(remove)await removeGroup(remove.dataset.remove);if(e.target.closest('[data-cancel-rename]'))renderGroupManager();});
$('groupManagerList').addEventListener('submit',async e=>{const form=e.target.closest('.rename-group-form');if(!form)return;e.preventDefault();try{await renameGroup(form.dataset.group,form.querySelector('input').value);notify('Grupo atualizado.','success')}catch(err){notify(`Erro: ${err.message}`)}});
$('authDialog').addEventListener('cancel',e=>e.preventDefault());$('authDialog').addEventListener('close',()=>{if(!session)showLogin();else $('authMessage').textContent='';});$('userText').addEventListener('click',()=>{if(!session)showLogin()});async function accountService(body){
 const {data,error}=await client.functions.invoke('spawnvault-accounts',{body});
 if(error){let detail;try{detail=await error.context?.json()}catch{}throw Error(detail?.error||'Serviço de contas indisponível. Verifica a ligação ou contacta um administrador.');}
 if(data?.error)throw Error(data.error);if(!data)throw Error('Resposta inválida do serviço de contas.');return data;
}
$('authForm').addEventListener('submit',async e=>{
 e.preventDefault();if(!client||signingIn)return;
 const username=$('authUsername').value.trim(),password=$('authPassword').value;
 if(!usernamePattern.test(username)){$('authMessage').textContent='Indica o username atribuído pela administração.';return;}
 signingIn=true;const button=$('authForm').querySelector('button[type=submit]');button.disabled=true;$('authMessage').textContent='A iniciar sessão…';
 try{const data=await accountService({action:'login',username,password});
  if(!data.session?.access_token||!data.session?.refresh_token)throw Error('Não foi possível confirmar a sessão.');
  const {error}=await client.auth.setSession(data.session);if(error)throw error;
  $('authPassword').value='';$('authMessage').textContent='';
 }catch(error){$('authMessage').textContent=error.message;}
 finally{signingIn=false;button.disabled=false;}
});$('signOutBtn').addEventListener('click',async()=>{if(client)await client.auth.signOut();await onSession(null);notify('Sessão terminada.','success')});
showLogin();setupSupabase().catch(e=>{items=[];groups=[];role='user';render();updateConnection();showLogin();$('authMessage').textContent=`Erro de ligação: ${e.message}`;});

// Encerramento normal: revogar sessão antes de fechar a janela.
if(window.spawnVault?.onBeforeClose){window.spawnVault.onBeforeClose(async()=>{
 try{if(client)await Promise.race([client.auth.signOut(),new Promise(resolve=>setTimeout(resolve,1200))]);}catch(_){}
 sessionStorage.clear();window.spawnVault.closeReady();
});}

async function loadAdminPanel(){
 if(!canPermission('users'))return;
 const [{data:users,error:ue},{data:titles,error:te}]=await Promise.all([
   client.rpc('spawnvault_list_accounts'),
   client.rpc('gestock_job_titles')
 ]);
 if(ue)throw ue;if(te)throw te;
 $('userManagerList').innerHTML=(users||[]).map(u=>`<div class="group-manager-row" data-account-search="${escapeHtml([u.username, /^\d+$/.test(u.email??'') ? u.email : ''].join(' '))}"><span class="group-name"><strong>${escapeHtml((u.username||'Username por configurar').toUpperCase())}</strong><small>${escapeHtml(u.email||u.user_id)} · ${escapeHtml(roleName(u.role,titles?.[u.user_id]))}</small></span><div class="account-controls"><input aria-label="Username de ${escapeHtml(u.email||u.user_id)}" data-username-input="${escapeHtml(u.user_id)}" value="${escapeHtml((u.username||'').toUpperCase())}" minlength="3" maxlength="40" autocomplete="off"><button type="button" class="btn btn-secondary" data-save-username="${escapeHtml(u.user_id)}">Guardar username</button><select aria-label="Cargo de ${escapeHtml(u.username||u.email||u.user_id)}" data-user-role="${escapeHtml(u.user_id)}">${u.role==='developer'?'<option value="developer" selected>Developer</option>':''}${jobOptions(jobKey(u.role,titles?.[u.user_id]))}</select>${u.role!=='developer'&&u.user_id!==session?.user.id&&(u.role!=='admin'||isDeveloper())?`<button type="button" class="btn btn-secondary" data-delete-account="${escapeHtml(u.user_id)}" data-account-name="${escapeHtml(u.username)}">Eliminar utilizador</button>`:''}</div></div>`).join('')||'<p>Sem utilizadores.</p>';
 filterAdminUsers();

}
$('manageUsersBtn').addEventListener('click',async()=>{if(!canPermission('users')&&!canPermission('vehicles'))return;renderGroupManager();$('adminDialog').showModal();try{await loadAdminPanel()}catch(e){notify(`Erro no painel: ${e.message}`)}});
$('closeAdmin').addEventListener('click',()=>$('adminDialog').close());
$('userManagerList').addEventListener('change',async e=>{const el=e.target.closest('[data-user-role]');if(!el)return;if(!confirm('Alterar o cargo deste utilizador?')){await loadAdminPanel();return;}try{const {error}=await client.rpc('gestock_set_role',{p_user:el.dataset.userRole,p_role:el.value});if(error)throw error;await loadAdminPanel();notify('Cargo atualizado.','success')}catch(err){notify(`Erro: ${err.message}`);await loadAdminPanel();}});

// Navegação, pedidos, reciclagem e atualização.
$('navDashboard').addEventListener('click',()=>{view='dashboard';render()});
$('navFavorites').addEventListener('click',()=>{view='favorites';render()});
$('navRequests').addEventListener('click',()=>{view='requests';render()});
$('navTrash').addEventListener('click',async()=>{if(!isAdmin()||recycleDeleting)return;recycleSelecting=false;recycleSelection.clear();await loadTrash();view='trash';render()});
$('viewToggle').addEventListener('click',()=>{cardMode=!cardMode;render()});
$('newRequestBtn').addEventListener('click',()=>{$('requestForm').reset();$('requestDialog').showModal()});
$('closeRequest').addEventListener('click',()=>$('requestDialog').close());
$('requestForm').addEventListener('submit',async e=>{e.preventDefault();const payload={name:$('requestName').value.trim(),spawn_name:$('requestSpawn').value.trim(),reason:$('requestReason').value.trim(),requested_by:session.user.id};if(!payload.name||!payload.spawn_name)return;const {error}=await client.from('item_requests').insert(payload);if(error)return notify(`Erro: ${error.message}`);$('requestDialog').close();await loadRequests();render();notify('Pedido enviado.','success')});
$('requestArchiveBtn').addEventListener('click',async()=>{showRequestArchive=!showRequestArchive;try{await loadRequests();renderRequests()}catch(e){notify(e.message)}});
const requestActionsBusy=new Set();
$('requestsList').addEventListener('click',async e=>{
 const b=e.target.closest('[data-approve],[data-reject],[data-cancel-request],[data-archive],[data-unarchive]');
 if(!b||!requestsReady)return;
 const id=b.dataset.approve||b.dataset.reject||b.dataset.cancelRequest||b.dataset.archive||b.dataset.unarchive;
 const req=requests.find(x=>x.id===id);if(!req||requestActionsBusy.has(id))return;
 try{
  if(b.dataset.approve){
   if(!canReview()||req.status!=='pending')return;
   if(items.some(x=>x.spawn.toLowerCase()===req.spawn_name.toLowerCase()))throw Error('Já existe um item com esse spawn.');
   if(!groups.some(g=>g.parent_id))throw Error('Pede a um administrador que crie primeiro um subgrupo.');
   view='catalog';render();openItem();$('itemName').value=req.name;$('itemSpawn').value=req.spawn_name;pendingRequestId=id;
   notify('Escolhe o subgrupo e guarda o item para concluir o pedido.','info');return;
  }
  if(b.dataset.cancelRequest){
   if(req.requested_by!==session.user.id||req.status!=='pending')return;
   if(!confirm('Eliminar este pedido pendente?'))return;
  }
  requestActionsBusy.add(id);b.disabled=true;let result;
  if(b.dataset.reject){if(!canReview()||req.status!=='pending')return;result=await client.rpc('spawnvault_review_request',{request_id:id,decision:'rejected'});}
  else if(b.dataset.cancelRequest){result=await client.from('item_requests').delete().eq('id',id).eq('requested_by',session.user.id).eq('status','pending').select('id');if(!result.error&&!result.data?.length)throw Error('O pedido já foi analisado ou eliminado.');}
  else if(b.dataset.archive){if(req.status==='pending')return;result=await client.from('item_request_archives').insert({user_id:session.user.id,request_id:id});}
  else result=await client.from('item_request_archives').delete().eq('user_id',session.user.id).eq('request_id',id);
  if(result.error)throw result.error;await loadRequests();render();notify(b.dataset.reject?'Pedido rejeitado.':b.dataset.cancelRequest?'Pedido eliminado.':b.dataset.archive?'Pedido arquivado.':'Pedido retirado do arquivo.','success');
 }catch(err){notify(err.message);try{await loadRequests();renderRequests()}catch{}}
 finally{requestActionsBusy.delete(id);b.disabled=false;}
});
async function openImage(id){
 const item=items.find(x=>x.id===id);if(!item?.image_path)return;
 try{const {data,error}=await client.storage.from(IMAGE_BUCKET).createSignedUrl(item.image_path,3600);if(error||!data?.signedUrl)throw error||Error('Imagem indisponível.');
 $('imageViewerTitle').textContent=item.name;$('imageViewerImage').alt=item.name;$('imageViewerImage').src=data.signedUrl;$('imageViewerDialog').showModal();
 }catch(e){notify('Não foi possível abrir a imagem: '+e.message)}
}
$('closeImageViewer').addEventListener('click',()=>$('imageViewerDialog').close());
$('imageViewerDialog').addEventListener('close',()=>$('imageViewerImage').removeAttribute('src'));
$('imageViewerImage').addEventListener('error',()=>notify('Não foi possível carregar a imagem. Tenta novamente.'));

let pendingRequestId=null;
function updateRecycleControls(){
 const all=$('recycleSelectAll'),count=recycleSelection.size;
 $('recycleSelectAllLabel').hidden=!recycleSelecting;
 $('recycleCancel').hidden=!recycleSelecting;
 $('recycleCancel').disabled=recycleDeleting;
 all.checked=trash.length>0&&count===trash.length;
 all.indeterminate=count>0&&count<trash.length;
 all.disabled=recycleDeleting||!trash.length;
 $('recycleDelete').textContent=recycleSelecting?'Eliminar'+(count?' ('+count+')':''):'Apagar Reciclagem';
 $('recycleDelete').disabled=recycleDeleting||trashIncomplete||!trash.length||(recycleSelecting&&!count);
}
$('trashList').addEventListener('change',event=>{
 const checkbox=event.target.closest('[data-recycle-select]');
 if(!checkbox||!recycleSelecting||recycleDeleting)return;
 if(checkbox.checked)recycleSelection.add(checkbox.dataset.recycleSelect);
 else recycleSelection.delete(checkbox.dataset.recycleSelect);
 updateRecycleControls();
});
$('recycleSelectAll').addEventListener('change',event=>{
 recycleSelection.clear();
 if(event.target.checked)for(const entry of trash)recycleSelection.add(recycleKey(entry));
 renderTrash();
 $('recycleSelectAll').focus();
});
$('recycleCancel').addEventListener('click',()=>{
 recycleSelecting=false;
 recycleSelection.clear();
 renderTrash();
 $('recycleDelete').focus();
});
$('recycleDelete').addEventListener('click',async ()=>{
 if(!isAdmin()||recycleDeleting||trashIncomplete||!trash.length)return;
 if(!recycleSelecting){recycleSelecting=true;renderTrash();$('recycleSelectAll').focus();return;}
 const selected=trash.filter(entry=>recycleSelection.has(recycleKey(entry)));
 if(!selected.length||!confirm('Eliminar definitivamente '+selected.length+(selected.length===1?' registo':' registos')+' da Reciclagem? Esta ação não pode ser desfeita.'))return;
 const account=session?.user.id;
 recycleDeleting=true;
 renderTrash();
 try {
  const {error}=await client.rpc('gestock_purge_recycle',{
   p_stock_ids:selected.filter(entry=>entry.kind!=='catalog').map(entry=>entry.id),
   p_catalog_ids:selected.filter(entry=>entry.kind==='catalog').map(entry=>entry.id)
  });
  if(session?.user.id!==account)return;
  if(error)throw error;
  recycleSelecting=false;
  recycleSelection.clear();
  await loadTrash();
  if(session?.user.id===account)notify('Registos eliminados da Reciclagem.','success');
 }catch(error){if(session?.user.id===account)notify(error.message);}
 finally{recycleDeleting=false;renderTrash();}
});
$('trashList').addEventListener('click',async e=>{
 const button=e.target.closest('[data-restore]');
 if(!button||!isAdmin())return;
 const entry=trash.find(x=>x.id===button.dataset.restore);
 if(!entry||entry.changed||!confirm('Restaurar '+entry.name+'?'+(entry.kind==='lot'?' Confirma que a quantidade física corresponde à indicada.':'')))return;
 button.disabled=true;
 try{
  if(entry.kind==='catalog'){
   const {data,error}=await client.from('items').update({deleted_at:null}).eq('id',entry.id).eq('deleted_at',entry.deleted_at).select('id');
   if(error||!data?.length)throw error||Error('Registo já alterado.');
  }else{
   const {error}=await client.rpc('gestock_restore',{p_id:entry.id});
   if(error)throw error;
  }
  await loadOnline();notify('Registo restaurado.','success');
 }catch(error){notify(error.message);button.disabled=false;}
});
$('checkUpdatesBtn').addEventListener('click',async()=>{const result=await window.spawnVault.checkUpdates();notify(result?.message||'Verificação iniciada.',result?.ok===false?'error':'info');});

// Contas e usernames: só os administradores acedem a estas ações; o servidor volta a validar.
$('newUserBtn').addEventListener('click',()=>{if(!canPermission('users'))return;$('createUserForm').reset();$('createUserRole').disabled=!isDeveloper();$('createUserMessage').textContent='';$('createUserDialog').showModal()});
$('closeCreateUser').addEventListener('click',()=>{if(!savingAccount)$('createUserDialog').close()});
$('createUserDialog').addEventListener('cancel',e=>{if(savingAccount)e.preventDefault()});
$('createUserForm').addEventListener('submit',async e=>{
 e.preventDefault();if(!canPermission('users')||savingAccount)return;
 const username=$('createUserUsername').value.trim();if(!usernamePattern.test(username))return notify('Username inválido: usa 3 a 40 letras, números, ponto, _, $ ou -.');
 savingAccount=true;$('createUserSubmit').disabled=true;$('createUserMessage').textContent='A criar utilizador…';
 try{const data=await accountService({action:'create',username,employeeNumber:$('createUserEmployeeNumber').value.trim(),role:$('createUserRole').value});
  if(!data.user?.id)throw Error('Não foi possível confirmar a criação da conta. Atualiza a lista antes de tentar novamente.');
  $('createUserDialog').close();notify('Utilizador '+data.user.username.toUpperCase()+' criado.','success');
  try{await loadAdminPanel()}catch{notify('Utilizador criado. Atualiza a lista para o visualizar.','info')}
 }catch(error){$('createUserMessage').textContent=error.message;notify(error.message)}
 finally{savingAccount=false;$('createUserSubmit').disabled=false;}
});
$('userManagerList').addEventListener('click',async e=>{
 const b=e.target.closest('[data-save-username]');if(!b||!canPermission('users')||b.disabled)return;
 const target=b.dataset.saveUsername,input=[...$('userManagerList').querySelectorAll('[data-username-input]')].find(i=>i.dataset.usernameInput===target),username=input?.value.trim();
 if(!username||!usernamePattern.test(username))return notify('Username inválido: usa 3 a 40 letras, números, ponto, _, $ ou -.');
 b.disabled=true;try{const {error}=await client.rpc('spawnvault_set_username',{target_user:target,new_username:username});if(error)throw error;
  if(target===session.user.id){sessionUsername=username;updateConnection()}await loadAdminPanel();notify('Username atualizado.','success');
 }catch(error){notify(error.code==='23505'?'Já existe um utilizador com esse username.':error.message)}finally{b.disabled=false}
});

function filterAdminUsers() {
 const query = $('adminUserSearch').value.trim().toLocaleLowerCase('pt');
 const rows = [...$('userManagerList').querySelectorAll('[data-account-search]')];
 for (const row of rows) row.hidden = !row.dataset.accountSearch.toLocaleLowerCase('pt').includes(query);
 $('adminUserSearchEmpty').hidden = !query || rows.some(row => !row.hidden);
}
$('adminUserSearch').addEventListener('input', filterAdminUsers);
$('adminDialog').addEventListener('close', () => {
 $('adminUserSearch').value = '';
 filterAdminUsers();
});
$('userManagerList').addEventListener('click', async event => {
 const button = event.target.closest('[data-delete-account]');
 if (!button || button.disabled || !canPermission('users')) return;
 if (!confirm('Eliminar a conta ' + button.dataset.accountName + '? O acesso será retirado e o histórico ficará disponível.')) return;
 button.disabled = true;
 try {
  const {error} = await client.rpc('gestock_delete_account', {p_user:button.dataset.deleteAccount});
  if (error) throw error;
  await loadAdminPanel();
  notify('Utilizador eliminado.', 'success');
 } catch(error) {
  notify(error.message);
 } finally {
  button.disabled = false;
 }
});
