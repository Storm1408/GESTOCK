const fs=require('fs'),assert=require('node:assert/strict');
module.exports=async({db,as,deny,product,ids})=>{
 await db.exec(fs.readFileSync('supabase/migrations/20261217000600_gestock_activity.sql','utf8'));
 const activity=async who=>(await as(who,'select gestock_activity() data'))[0].data;
 await deny('user','select gestock_activity()');
 await deny('mod','select gestock_activity()');
 const p=await product('Teste histórico');
 const supplier=(await as('admin',"select gestock_supplier(null,'Fornecedor teste','','0','') id"))[0].id;
 await as('admin','select gestock_material_plan($1,$2,8,2)',[p,supplier]);
 const order=(await as('dev','select gestock_save_order($1,$2,0,$3) data',[crypto.randomUUID(),supplier,JSON.stringify([{id:p,unit:'caixas',quantity:1}])]))[0].data;
 await as('admin','select gestock_archive_order($1,1)',[order.id]);
 await as('admin','select gestock_supplier(p_id=>$1,p_delete=>true)',[supplier]);
 await as('dev',"select gestock_set_permission('moderator','users',true)");
 const records=await activity('mod');
 await as('dev',"select gestock_set_permission('moderator','users',false)");
 await deny('mod','select gestock_activity()');
 for(const action of ['material:CREATE','material:EDIT','supplier:INSERT','supplier:DELETE','order:CREATE','order:ARCHIVE','stock:REMOVE_LOT','stock:RESTORE'])
   assert(records.some(e=>e.section==='management'&&e.action===action),action);
 assert(records.some(e=>e.action==='users:GRANT'&&e.section==='admin'&&e.actor===ids.dev));
 assert(records.some(e=>e.action==='users:ROLE'&&e.section==='admin'));
 assert(!records.some(e=>['stock:CONSUME','stock:RECEIVE','stock:REPLENISH'].includes(e.action)));
 assert((await activity('dev')).some(e=>e.action==='users:REVOKE'));
 console.log('Activity history and access checks passed.');
};
