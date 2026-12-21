const {PGlite}=require('@electric-sql/pglite');const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const db=new PGlite();const ids={dev:'10000000-0000-4000-8000-000000000001',admin:'10000000-0000-4000-8000-000000000002',user:'10000000-0000-4000-8000-000000000003',mod:'10000000-0000-4000-8000-000000000004'};
async function as(who,sql,args=[]){await db.exec('set role authenticated');try{await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]]);return(await db.query(sql,args)).rows;}finally{await db.exec('reset role');}}
const deny=async(who,sql,args=[])=>assert.rejects(()=>as(who,sql,args));
(async()=>{try{
await db.exec(`create role anon;create role service_role;create role authenticated;create schema auth;create schema storage;
create table auth.users(id uuid primary key,email text,raw_app_meta_data jsonb);create table public.item_audit(actor_id uuid,actor_email text,action text,item_name text,created_at timestamptz default now());create table public.user_roles(user_id uuid primary key references auth.users,role text);create table public.spawnvault_accounts(user_id uuid primary key,username text);create table public.spawnvault_user_access(user_id uuid primary key,blocked boolean);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function public.spawnvault_is_blocked() returns boolean language sql security definer as $$select exists(select 1 from public.spawnvault_user_access where user_id=auth.uid() and blocked)$$;
create table public.items(id uuid primary key default gen_random_uuid());alter table public.items enable row level security;grant insert on public.items to authenticated;create policy test_permissive on public.items for insert to authenticated with check(true);
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);alter table storage.objects enable row level security;
grant usage on schema public,auth,storage to anon,authenticated;`);
await db.exec(fs.readFileSync(path.join(__dirname,'supabase/migration_gestock_v1.sql'),'utf8'));
const migration=fs.readdirSync(path.join(__dirname,'supabase/migrations')).find(p=>p.endsWith('_gestock_v110.sql'));await db.exec(fs.readFileSync(path.join(__dirname,'supabase/migrations',migration),'utf8'));
for(const [who,id]of Object.entries(ids)){await db.query('insert into auth.users(id) values($1)',[id]);await db.query('insert into public.user_roles values($1,$2)',[id,who==='dev'?'admin':who==='mod'?'moderator':who]);await db.query('insert into public.spawnvault_accounts values($1,$2)',[id,who]);}
await db.query('insert into public.gestock_owner(user_id) values($1)',[ids.dev]);

const migration2=fs.readdirSync('supabase/migrations').find(x=>x.endsWith('_gestock_v120.sql'));await db.exec(fs.readFileSync('supabase/migrations/'+migration2,'utf8'));
await db.exec('create trigger test_provision after insert on auth.users for each row execute function public.spawnvault_provision_account()');

const migration3=fs.readdirSync('supabase/migrations').find(x=>x.endsWith('_gestock_v130.sql'));await db.exec(fs.readFileSync('supabase/migrations/'+migration3,'utf8'));

const migration4=fs.readdirSync('supabase/migrations').find(x=>x.endsWith('_gestock_v140.sql'));await db.exec(fs.readFileSync('supabase/migrations/'+migration4,'utf8'));
const migrations=fs.readdirSync(path.join(__dirname,'supabase/migrations'));
await db.exec(fs.readFileSync(path.join(__dirname,'supabase/migrations',migrations.find(x=>x.endsWith('_gestock_v141.sql'))),'utf8'));
const product=async name=>(await as('dev',"select gestock_product($1,'Marca') id",[name]))[0].id;
const plan=async who=>(await as(who,'select gestock_planning() data'))[0].data;
const alerts=async who=>(await as(who,'select gestock_alerts() data'))[0].data;
const supplierArgs=[null,'Material de Saúde','Ana','210 000 000','ana@example.test'];
const p=await product('Compressas');
const second=await product('Ligaduras');
const empty=await product('Máscaras');
const supplier=(await as('admin','select gestock_supplier($1,$2,$3,$4,$5) id',supplierArgs))[0].id;
await deny('mod','select gestock_supplier($1,$2,$3,$4,$5)',supplierArgs);
await deny('user','select gestock_planning()');
await deny('user','select gestock_alerts()');
await deny('admin','select * from gestock_suppliers');
await deny('admin','select gestock_supplier($1,$2,$3,$4,$5)',[null,'material de saúde','','','']);
await as('admin','select gestock_supplier($1,$2,$3,$4,$5)',[supplier,'Fornecedor Saúde','João','','joao@example.test']);
await as('admin','select gestock_material_plan($1,$2,10,8,20)',[p,supplier]);
await as('admin','select gestock_material_plan($1,null,null,5,10)',[second]);
await as('admin','select gestock_material_plan($1,null,1,0,100)',[empty]);
await deny('mod','select gestock_material_plan($1,null,10,8,20)',[p]);
assert.equal((await plan('admin')).suppliers[0].contact,'João');
assert.deepEqual((await plan('mod')).products.map(x=>x.id),[second,p]);
assert.deepEqual((await plan('mod')).suppliers,[]);
assert.equal((await plan('mod')).products[1].central_minimum,null);
assert.equal((await as('user','select gestock_snapshot() data'))[0].data.products.find(x=>x.id===p).supplier_id,undefined);
await as('admin','select gestock_supplier(p_id=>$1,p_delete=>true)',[supplier]);
assert.equal((await plan('admin')).products.find(x=>x.id===p).supplier_id,null);

await db.query(`insert into gestock_batches(product_id,lot,expiry,central,medical) values
  ($1,'Fora do prazo',(now() at time zone 'Europe/Lisbon')::date-1,99,0),
  ($1,'A vencer',(now() at time zone 'Europe/Lisbon')::date+30,11,2),
  ($2,'Longe',(now() at time zone 'Europe/Lisbon')::date+31,1,0),
  ($3,'Vazio',(now() at time zone 'Europe/Lisbon')::date,0,0)`,[p,second,empty]);
const alert=await alerts('mod');
assert.deepEqual(alert.expiries.map(x=>[x.lot,x.central,x.medical]),[['Fora do prazo','99','0'],['A vencer','11','2']]);
assert.deepEqual(alert.minimums.map(x=>[x.name,x.available,x.minimum]),[['Compressas','11',10],['Máscaras','0',1]]);
await as('dev',"select gestock_set_permission('moderator','read',false)");
await deny('mod','select gestock_alerts()');
await as('dev',"select gestock_set_permission('moderator','read',true)");

const request='20000000-0000-4000-8000-000000000001';
const restock=(who,id,lines)=>as(who,'select gestock_restock($1,$2) id',[id,JSON.stringify(lines)]);
const line={product:p,counted:4,quantity:4,target:8,expected:'2'};
const low={product:second,counted:0,quantity:2,target:5,expected:'0'};
await assert.rejects(()=>restock('mod',request,[line,{...line,product:empty,target:0,expected:'0'}]),/ultrapassa/);
assert.equal((await plan('mod')).products.find(x=>x.id===p).system_medical,'2');
assert.equal((await db.query("select count(*)::int n from gestock_movements where kind='replenish'")).rows[0].n,0);
await assert.rejects(()=>restock('mod',request,[line,low]),/Stock insuficiente/);
await as('admin',"select gestock_transfer('receive',$1,4,'Novo','2099-12-31')",[second]);
await assert.rejects(()=>restock('mod',request,[{...line,expected:'3'}]),/mudou/);
await assert.rejects(()=>restock('mod',request,[{...line,quantity:5}]),/ultrapassa/);
await assert.rejects(()=>restock('user',request,[line]),/Sem permissão/);
assert.equal((await restock('mod',request,[line,low]))[0].id,request);
assert.equal((await restock('mod',request,[line,low]))[0].id,request);
await assert.rejects(()=>restock('admin',request,[line,low]),/já utilizado/);
const actual=await plan('mod');
assert.equal(actual.products.find(x=>x.id===p).system_medical,'6');
assert.equal(actual.products.find(x=>x.id===second).system_medical,'2');
const movements=(await db.query("select actor,quantity::int from gestock_movements where kind='replenish'")).rows;
assert.equal(movements.length,3);
assert(movements.every(m=>m.actor===ids.mod));
assert.equal((await db.query('select count(*)::int n from gestock_restock_runs')).rows[0].n,1);
assert.equal((await db.query("select has_function_privilege('anon','public.gestock_alerts()','EXECUTE') allowed")).rows[0].allowed,false);
await db.exec(fs.readFileSync('supabase/migrations/20261216000100_gestock_alerts.sql','utf8'));
await deny('mod','select gestock_alerts()');
await deny('user','select gestock_alerts()');
await db.exec("update gestock_batches set central=0,medical=0; update gestock_products set central_minimum=null");
assert.deepEqual(await alerts('admin'),{minimums:[],expiries:[]});
await as('admin','select gestock_material_plan($1,null,10,8,20)',[p]);
assert.equal((await alerts('dev')).minimums[0].available,'0');
await db.query(`insert into gestock_batches(product_id,lot,expiry,central,medical) values
 ($1,'Limite',((now() at time zone 'Europe/Lisbon')::date+interval '1 month')::date,0,1),
 ($1,'Depois',((now() at time zone 'Europe/Lisbon')::date+interval '1 month')::date+1,11,0)`,[p]);
assert.deepEqual((await alerts('admin')).expiries.map(x=>x.lot),['Limite']);
assert.deepEqual((await alerts('admin')).minimums,[]);
await db.exec("update gestock_batches set central=10 where lot='Depois'");
assert.equal((await alerts('admin')).minimums[0].available,'10');
await require('./tests-orders.cjs')({db,as,deny,p,second});
await require('./tests-recycle.cjs')({db,as,deny,p});
await db.exec(fs.readFileSync('supabase/migrations/20261217000200_gestock_supplier_phone.sql','utf8'));
const phoneSql="select gestock_supplier($1,'Teste telefone','',$2,'') id";
const phoneId=(await as('admin',phoneSql,[null,'0']))[0].id;
for(const phone of [null,'','1','00','12345678','1234567890','12345a789','123 45 67',' 123456789','+351123456789']){
  await deny('admin',phoneSql,[null,phone]);
  await deny('admin',phoneSql,[phoneId,phone]);
}
await as('admin',phoneSql,[phoneId,'012345678']);
assert.equal((await plan('admin')).suppliers.find(x=>x.id===phoneId).phone,'012345678');
await as('admin',phoneSql,[phoneId,'0']);
await as('admin','select gestock_supplier(p_id=>$1,p_delete=>true)',[phoneId]);
const details="select gestock_supplier_details($1,'Fornecedor web','','912345678','',$2) id";
await deny('mod',details,[null,null]);
const webId=(await as('admin',details,[null,null]))[0].id;
const website=async()=>(await plan('admin')).suppliers.find(x=>x.id===webId).website;
assert.equal(await website(),null);
await as('admin',details,[webId,'https://www.exemplo.pt/']);
assert.equal(await website(),'https://www.exemplo.pt/');
await deny('admin',details,[webId,'javascript:alert(1)']);
await as('admin',details,[webId,'']);
assert.equal(await website(),null);
console.log('Supplier phone and optional website checks passed.');
await db.exec(fs.readFileSync('supabase/migrations/20261217000300_gestock_create_material.sql','utf8'));
const createMaterial="select gestock_create_material($1,'Marca',$2,$3) id";
await deny('user',createMaterial,['Negado',webId,10]);
await deny('dev',createMaterial,['Inválido',webId,-1]);
await deny('dev',createMaterial,['Inválido',crypto.randomUUID(),2]);
assert.equal((await db.query("select id from gestock_products where name='Inválido'")).rows.length,0);
for(const minimum of [10,0,null]){
 const company=minimum===null?null:webId;
 const id=(await as('dev',createMaterial,['Material '+minimum,company,minimum]))[0].id;
 const created=(await plan('dev')).products.find(row=>row.id===id);
 assert.equal(created.central_minimum,minimum);
 assert.equal(created.supplier_id,company);
}
await db.exec(fs.readFileSync('supabase/migrations/20261220161335_gestock_optional_product_brand.sql','utf8'));
const noBrand=(await as('dev',"select gestock_create_material('Sem marca',null,null,null) id"))[0].id;
assert.equal((await db.query('select brand from gestock_products where id=$1',[noBrand])).rows[0].brand,'');
await as('dev',"select gestock_product_edit($1,'Sem marca editado',null)",[noBrand]);
assert.equal((await db.query('select brand from gestock_products where id=$1',[noBrand])).rows[0].brand,'');
console.log('Material creation and rollback passed.');
await require('./tests-internal-code.cjs')({db,as,plan,product});
await db.exec(fs.readFileSync('supabase/migrations/20261220165134_gestock_inventory_search_codes.sql','utf8'));
const staffProduct=(await as('dev','select gestock_snapshot() data'))[0].data.products.find(row=>row.id===noBrand);
assert.equal(staffProduct.restock_order,(await db.query('select restock_order from gestock_products where id=$1',[noBrand])).rows[0].restock_order);
const userProduct=(await as('user','select gestock_snapshot() data'))[0].data.products.find(row=>row.id===noBrand);
assert.equal(userProduct.restock_order,null);

await require('./tests-job-titles.cjs')({db,as,deny,ids});
await require('./tests-activity.cjs')({db,as,deny,product,ids});

await db.exec('alter table public.spawnvault_user_access add column reason text, add column updated_by uuid, add column updated_at timestamptz');
await db.exec(fs.readFileSync('supabase/migrations/20261220170038_gestock_account_archive.sql','utf8'));
await db.query("update auth.users set raw_app_meta_data=jsonb_build_object('gestock_employee_number','0012345') where id=$1",[ids.user]);
assert.equal((await as('dev','select * from spawnvault_list_accounts()')).find(row=>row.user_id===ids.user).email,'0012345');
await deny('user','select gestock_delete_account($1)',[ids.mod]);
await deny('dev','select gestock_delete_account($1)',[ids.dev]);
await as('dev','select gestock_delete_account($1)',[ids.user]);
assert(!(await as('dev','select * from spawnvault_list_accounts()')).some(row=>row.user_id===ids.user));
await deny('user','select gestock_snapshot()');
assert.equal((await db.query('select count(*)::int as n from auth.users where id=$1',[ids.user])).rows[0].n,1);

await db.exec('alter table public.items add column deleted_at timestamptz');
await db.exec(fs.readFileSync('supabase/migrations/20261220173659_gestock_purge_recycle.sql','utf8'));
const purgeMaterial=await product('Eliminar da reciclagem');
await as('dev','select gestock_archive_material($1)',[purgeMaterial]);
const purgeEntry=(await as('dev','select gestock_bin() data'))[0].data.find(x=>x.kind==='material'&&x.name.includes('Eliminar da reciclagem'));
const deletedItem=(await db.query('insert into public.items(deleted_at) values(now()) returning id')).rows[0].id;
const activeItem=(await db.query('insert into public.items default values returning id')).rows[0].id;
const purge='select gestock_purge_recycle($1,$2) n';
await deny('mod',purge,[[purgeEntry.id],[deletedItem]]);
await deny('dev',purge,[[purgeEntry.id],[activeItem]]);
assert((await as('dev','select gestock_bin() data'))[0].data.some(x=>x.id===purgeEntry.id));
assert.equal((await as('dev',purge,[[purgeEntry.id],[deletedItem]]))[0].n,2);
assert(!(await as('dev','select gestock_bin() data'))[0].data.some(x=>x.id===purgeEntry.id));
await deny('dev','select gestock_restore($1)',[purgeEntry.id]);
assert.equal((await db.query('select archived from gestock_products where id=$1',[purgeMaterial])).rows[0].archived,true);
assert.equal((await db.query('select id from public.items where id=$1',[deletedItem])).rows.length,0);
await db.exec("create table auth.identities(user_id uuid,provider text,identity_data jsonb); create unique index spawnvault_username_unique on public.spawnvault_accounts(lower(username));");
await db.query("update auth.users set email='m-0012345@accounts.gestock.invalid' where id=$1",[ids.user]);
await db.query("insert into auth.identities values($1,'email',jsonb_build_object('email','m-0012345@accounts.gestock.invalid'))",[ids.user]);
await db.exec(fs.readFileSync('supabase/migrations/20261220194117_gestock_reuse_account_identifiers.sql','utf8'));
assert((await db.query('select email from auth.users where id=$1',[ids.user])).rows[0].email.startsWith('deleted-'));
assert((await db.query('select identity_data from auth.identities where user_id=$1',[ids.user])).rows[0].identity_data.email.startsWith('deleted-'));
assert.equal((await db.query("select * from spawnvault_resolve_login('user')")).rows.length,0);
const recreated=crypto.randomUUID();
await db.query("select gestock_reserve_account($1,$2,'user','user')",[recreated,ids.dev]);
await db.query("insert into auth.users(id,email,raw_app_meta_data) values($1,'m-0012345@accounts.gestock.invalid',jsonb_build_object('gestock_employee_number','0012345'))",[recreated]);
assert.equal((await db.query("select user_id from spawnvault_resolve_login('USER')")).rows[0].user_id,recreated);
await assert.rejects(()=>db.query("select gestock_reserve_account($1,$2,'user','user')",[crypto.randomUUID(),ids.dev]),/Username já existente/);
await deny('user','select gestock_snapshot()');
await as('dev','select gestock_delete_account($1)',[recreated]);
assert.equal((await db.query("select * from spawnvault_resolve_login('user')")).rows.length,0);
assert((await db.query('select username from spawnvault_accounts where user_id=$1',[ids.user])).rows[0].username);

await db.exec('alter table auth.users add column encrypted_password text, add column updated_at timestamptz; create table auth.sessions(user_id uuid); create table auth.refresh_tokens(user_id text);');
await db.exec(fs.readFileSync('supabase/migrations/20261220195414_gestock_reset_account_password.sql','utf8'));
await db.query("update auth.users set raw_app_meta_data=jsonb_build_object('gestock_employee_number','1076543') where id=$1",[ids.mod]);
const hash='$2b$10$'+'A'.repeat(53);
const reset='select gestock_reset_account_password($1,$2,$3)';
await deny('dev',reset,[ids.dev,'1076543',hash]);
await assert.rejects(()=>db.query(reset,[ids.mod,'1076543',hash]),/Sem permissão/);
await db.query('insert into auth.sessions values($1)',[ids.mod]);
await db.query('insert into auth.refresh_tokens values($1)',[ids.mod]);
await db.query(reset,[ids.dev,'1076543',hash]);
assert.equal((await db.query('select encrypted_password from auth.users where id=$1',[ids.mod])).rows[0].encrypted_password,hash);
assert.equal((await as('mod','select gestock_access_status() s'))[0].s.password_required,true);
assert.equal((await db.query('select * from auth.sessions')).rows.length,0);
assert.equal((await db.query('select * from auth.refresh_tokens')).rows.length,0);
await deny('mod','select gestock_snapshot()');

await db.exec(fs.readFileSync('supabase/migrations/20261220205804_gestock_correct_lot.sql','utf8'));
const lotProduct=await product('Correção de lote');
const lots=(await db.query("insert into gestock_batches(product_id,lot,expiry,central,medical) values($1,'A','2099-12-31',10,3),($1,'B','2099-12-31',2,0) returning id",[lotProduct])).rows;
const correct='select gestock_correct_lot($1,$2,$3,$4)';
await deny('mod',correct,[lots[0].id,'A','C','Erro de registo']);
await assert.rejects(()=>as('dev',correct,[lots[0].id,'A','B','Erro de registo']),/Já existe um lote/);
await as('dev',correct,[lots[0].id,'A','C','Erro de registo']);
await assert.rejects(()=>as('dev',correct,[lots[0].id,'A','D','Erro de registo']),/O lote mudou/);
const corrected=(await db.query('select lot,central::int,medical::int from gestock_batches where id=$1',[lots[0].id])).rows[0];
assert.deepEqual(corrected,{lot:'C',central:10,medical:3});
assert((await db.query("select item_name from item_audit where action='stock:CORRECT_LOT'")).rows[0].item_name.includes('A → C'));
await db.exec(fs.readFileSync('supabase/migrations/20261221011855_gestock_optional_expiry.sql','utf8'));
const noExpiry=await product('Sem data de validade');
await as('dev',"select gestock_transfer('receive',$1,10)",[noExpiry]);
await as('dev',"select gestock_transfer('receive',$1,3,'  ',null)",[noExpiry]);
await as('dev',"select gestock_transfer('replenish',$1,4)",[noExpiry]);
const undated=(await db.query("select lot,expiry::text,central::int,medical::int from gestock_batches where product_id=$1",[noExpiry])).rows;
assert.deepEqual(undated,[{lot:'SEM LOTE',expiry:'infinity',central:9,medical:4}]);
await assert.rejects(()=>as('dev',"select gestock_transfer('receive',$1,1,'L','2000-01-01')",[noExpiry]),/Validade inválida/);
console.log('Gestock 1.4.1 SQL passed: suppliers, scoped access, alert thresholds, ordered atomic restock and safe retries.');
}finally{await db.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
