// Server only. No secrets, passwords, JWTs or request bodies are logged.
const initialPassword='12345';
const employeeNumberPattern=/^[0-9]{7,8}$/;
const usernamePattern=/^[A-Za-z0-9_$][A-Za-z0-9._$-]{2,39}$/;
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store'};
export function createAccountHandler(env){
 const respond=(status,value)=>new Response(JSON.stringify(value),{status,headers:{...cors,'Content-Type':'application/json'}});
 async function api(path,body,{token=env.serviceKey,key=env.serviceKey,method='POST'}={}){
  const response=await env.fetch(env.url+path,{method,headers:{apikey:key,Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
  let data;try{data=await response.json()}catch{data=null}return {ok:response.ok,status:response.status,data};
 }
 const hash=async text=>Array.from(new Uint8Array(await env.crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),x=>x.toString(16).padStart(2,'0')).join('');
 return async request=>{
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
  if(request.method!=='POST')return respond(405,{error:'Método não permitido.'});
  if(!env.url||!env.serviceKey||!env.publicKey)return respond(503,{error:'Serviço de contas ainda não configurado. Contacta um administrador.'});
  try{
   if(Number(request.headers.get('content-length')||0)>8192)return respond(413,{error:'Pedido demasiado grande.'});
   const text=await request.text();if(text.length>8192)return respond(413,{error:'Pedido demasiado grande.'});
   let body;try{body=JSON.parse(text)}catch{return respond(400,{error:'Pedido inválido.'})}
   if(!body||typeof body!=='object')return respond(400,{error:'Pedido inválido.'});
   if(body.action==='lookup'){
    const username=typeof body.username==='string'?body.username.trim():'';
    if(!usernamePattern.test(username))return respond(200,{exists:false});
    const ip=(request.headers.get('x-forwarded-for')||request.headers.get('x-real-ip')||'unknown').split(',')[0].trim();
    const limit=await api('/rest/v1/rpc/spawnvault_take_login_limit',{bucket_key:'lookup:'+await hash(ip),max_hits:60});
    if(!limit.ok)return respond(503,{error:'Verificação indisponível.'});if(limit.data!==true)return respond(429,{error:'Aguarda antes de voltar a pesquisar.'});
    const result=await api('/rest/v1/rpc/spawnvault_resolve_login',{login_username:username});
    if(!result.ok)return respond(503,{error:'Verificação indisponível.'});return respond(200,{exists:Boolean(result.data?.length)});
   }
   if(body.action==='login'){
    const username=typeof body.username==='string'?body.username.trim():'';
    const password=typeof body.password==='string'?body.password:'';
    if(!usernamePattern.test(username)||!password||password.length>1024)return respond(401,{error:'Username ou palavra-passe incorretos.'});
    const ip=(request.headers.get('x-forwarded-for')||request.headers.get('x-real-ip')||'unknown').split(',')[0].trim();
    const ipLimit=await api('/rest/v1/rpc/spawnvault_take_login_limit',{bucket_key:'ip:'+await hash(ip),max_hits:60});
    const nameLimit=await api('/rest/v1/rpc/spawnvault_take_login_limit',{bucket_key:'name:'+await hash(username.toLowerCase()),max_hits:20});
    if(!ipLimit.ok||!nameLimit.ok)return respond(503,{error:'Serviço de login indisponível. Contacta um administrador.'});
    if(ipLimit.data!==true||nameLimit.data!==true)return respond(429,{error:'Demasiadas tentativas. Aguarda 15 minutos e tenta novamente.'});
    const lookup=await api('/rest/v1/rpc/spawnvault_resolve_login',{login_username:username});
    if(!lookup.ok)return respond(503,{error:'Serviço de login indisponível. Contacta um administrador.'});
    const account=lookup.data?.[0];
    // Mesmo pedido ao Auth para usernames inexistentes, sem revelar o email associado.
    const auth=await api('/auth/v1/token?grant_type=password',{email:account?.email||'invalid-login@spawnvault.invalid',password},{key:env.publicKey,token:env.publicKey});
    if(!account?.email||!auth.ok||!auth.data?.access_token||!auth.data?.refresh_token)return respond(401,{error:'Username ou palavra-passe incorretos.'});
    return respond(200,{session:{access_token:auth.data.access_token,refresh_token:auth.data.refresh_token}});
   }
   if(body.action==='change-password'){
    const token=request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
    if(!token)return respond(401,{error:'Sessão inválida.'});
    const caller=await api('/auth/v1/user',undefined,{method:'GET',key:env.publicKey,token});
    if(!caller.ok||!caller.data?.id)return respond(401,{error:'Sessão inválida.'});
    if(body.password===initialPassword)return respond(400,{error:'Escolhe uma palavra-passe diferente da inicial.'});
    if(typeof body.password!=='string'||body.password.length<6||body.password.length>128)return respond(400,{error:'A palavra-passe deve ter entre 6 e 128 caracteres.'});
    const changed=await api('/auth/v1/user',{password:body.password},{method:'PUT',key:env.publicKey,token});
    if(!changed.ok)return respond(400,{error:changed.data?.code==='same_password'?'Escolhe uma palavra-passe diferente da inicial.':'Não foi possível alterar a palavra-passe. Usa pelo menos 6 caracteres e verifica a política do projeto.'});
    const completed=await api('/rest/v1/rpc/gestock_finish_password',{p_user:caller.data.id});
    if(!completed.ok)return respond(503,{error:'A palavra-passe foi alterada, mas falta confirmar o acesso. Tenta novamente com outra palavra-passe.'});
    return respond(200,{changed:true});
   }
   if(body.action==='reset-password'){
    const token=request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
    if(!token)return respond(401,{error:'Sessão inválida.'});
    const caller=await api('/auth/v1/user',undefined,{method:'GET',key:env.publicKey,token});
    if(!caller.ok||!caller.data?.id)return respond(401,{error:'Sessão inválida.'});
    const allowed=await api('/rest/v1/rpc/gestock_can',{p_action:'users'},{key:env.publicKey,token});
    if(!allowed.ok)return respond(503,{error:'Não foi possível verificar as permissões.'});
    if(allowed.data!==true)return respond(403,{error:'Sem permissão para redefinir palavras-passe.'});
    const employeeNumber=typeof body.employeeNumber==='string'?body.employeeNumber.trim():'';
    if(!employeeNumberPattern.test(employeeNumber))return respond(400,{error:'Indica um número mecanográfico com 7 ou 8 algarismos.'});
    const result=await api('/rest/v1/rpc/gestock_reset_account_password',{
     p_actor:caller.data.id,p_employee:employeeNumber,p_hash:await env.hashInitialPassword(initialPassword)
    });
    if(!result.ok){
     if(result.data?.code==='42501')return respond(403,{error:'Sem permissão para redefinir esta conta.'});
     if(result.data?.code==='P0001')return respond(400,{error:result.data.message});
     return respond(503,{error:'Não foi possível redefinir a palavra-passe.'});
    }
    return respond(200,{changed:true});
   }
   if(body.action==='create'){
    const token=request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
    if(!token)return respond(401,{error:'Inicia sessão como administrador.'});
    const caller=await api('/auth/v1/user',undefined,{method:'GET',key:env.publicKey,token});
    if(!caller.ok||!caller.data?.id)return respond(401,{error:'Sessão inválida. Inicia sessão novamente.'});
    const allowed=await api('/rest/v1/rpc/gestock_can',{p_action:'users'}, {key:env.publicKey,token});
    if(!allowed.ok)return respond(503,{error:'Não foi possível verificar as permissões.'});
    if(allowed.data!==true)return respond(403,{error:'Apenas administradores ativos podem criar utilizadores.'});
    const username=typeof body.username==='string'?body.username.trim():'';
    const employeeNumber=typeof body.employeeNumber==='string'?body.employeeNumber.trim():'';
    const role=body.role||'user';
    if(!usernamePattern.test(username))return respond(400,{error:'Username inválido: usa 3 a 40 letras, números, ponto, _, $ ou -.'});
    if(!employeeNumberPattern.test(employeeNumber))return respond(400,{error:'Indica um número mecanográfico com 7 ou 8 algarismos.'});
    const email='m-'+employeeNumber+'@accounts.gestock.invalid';
    const groups=new Map([['user','user'],['moderator','moderator'],['admin','admin'],
      ['section_lead','admin'],['section_coordinator','admin'],['warehouse_lead','moderator'],['pm_lead','moderator']]);
    if(!groups.has(role))return respond(400,{error:'Cargo inválido.'});
    const existing=await api('/rest/v1/rpc/spawnvault_resolve_login',{login_username:username});
    if(!existing.ok)return respond(503,{error:'Aplica primeiro a migração v2.4.1 no Supabase.'});
    if(existing.data?.length)return respond(409,{error:'Já existe um utilizador com esse username.'});
    const passwordHash=await env.hashInitialPassword(initialPassword);
    const reservedId=env.crypto.randomUUID();
    const reserved=await api('/rest/v1/rpc/gestock_reserve_account',{p_id:reservedId,p_creator:caller.data.id,p_username:username,p_role:role});
    if(!reserved.ok)return respond(400,{error:'Não foi possível reservar a conta. Verifica se o username já existe e se tens permissão para atribuir esse cargo.'});
    const created=await api('/auth/v1/admin/users',{id:reservedId,email,password_hash:passwordHash,email_confirm:true,user_metadata:{username},app_metadata:{gestock_employee_number:employeeNumber,spawnvault_created_by:caller.data.id,spawnvault_username:username,spawnvault_role:groups.get(role)}});
    if(!created.ok){
     await api('/rest/v1/rpc/gestock_cancel_reservation',{p_id:reservedId});
     if(created.data?.code==='weak_password')return respond(400,{error:'Não foi possível definir a palavra-passe inicial.'});
     if(['email_exists','user_already_exists'].includes(created.data?.code))return respond(409,{error:'Já existe uma conta com esse número mecanográfico.'});
     // O trigger faz rollback da conta se houver uma colisão simultânea ou se o administrador perder acesso.
     const conflict=await api('/rest/v1/rpc/spawnvault_resolve_login',{login_username:username});
     if(conflict.ok&&conflict.data?.length)return respond(409,{error:'Já existe um utilizador com esse username.'});
     return respond(400,{error:'Não foi possível criar a conta. Verifica o número mecanográfico e as permissões.'});
    }
    if(!created.data?.id)return respond(502,{error:'Não foi possível confirmar a criação da conta. Atualiza a lista antes de tentar novamente.'});
    return respond(201,{user:{id:created.data.id,username,role}});
   }
   return respond(400,{error:'Operação inválida.'});
  }catch{return respond(503,{error:'Serviço de contas temporariamente indisponível. Tenta novamente.'})}
 };
}
