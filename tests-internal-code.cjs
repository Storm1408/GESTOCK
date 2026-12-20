const fs=require('node:fs'),assert=require('node:assert/strict');
module.exports=async({db,as,plan,product})=>{
 const ids=[];
 for(const n of [1,2,3]){
  const id=await product('Código '+n);
  ids.push(id);
  await as('dev','select gestock_material_plan($1,null,null,0,$2)',[id,n]);
 }
 await db.exec(fs.readFileSync('supabase/migrations/20261217000400_gestock_internal_code.sql','utf8'));
 const list=async()=> (await plan('dev')).products;
 const code=async id=>(await list()).find(p=>p.id===id).restock_order;
 const initial=await list();
 assert.deepEqual(initial.map(p=>p.restock_order),initial.map((_,i)=>i+1));
 assert.equal(await code(ids[2]),3);
 await as('admin','select gestock_archive_material($1)',[ids[2]]);
 const entry=(await as('dev','select gestock_bin() data'))[0].data.find(x=>x.kind==='material');
 const next=(await as('dev',"select gestock_create_material('Novo código','Marca',null,10) id"))[0].id;
 assert.equal(await code(next),3);
 await as('admin','select gestock_material_plan($1,null,7,8,66)',[next]);
 await as('admin','select gestock_material_plan($1,null,9,10)',[next]);
 assert.equal(await code(next),3);
 await as('dev','select gestock_restore($1)',[entry.id]);
 assert.equal(await code(ids[2]),initial.length+1);
 assert.equal(await code(next),3);
 await as('dev','select gestock_archive_material($1)',[ids[0]]);
 assert.equal(await code(await product('Reutilizar primeiro')),1);
 assert.equal(await code(ids[1]),2);
 // Code 3 has been reused, but code 2 becomes available before restoration.
 await as('dev','select gestock_archive_material($1)',[next]);
 const archived=(await as('dev','select gestock_bin() data'))[0].data.find(x=>x.kind==='material');
 const replacement=await product('Substituto do terceiro');
 assert.equal(await code(replacement),3);
 await as('dev','select gestock_archive_material($1)',[ids[1]]);
 await as('dev','select gestock_restore($1)',[archived.id]);
 assert.equal(await code(next),2);
 assert.equal(await code(replacement),3);
 await db.exec(fs.readFileSync('supabase/migrations/20261220173446_gestock_reuse_archived_material_name.sql','utf8'));
 const original=await product('Nome reutilizável');
 await assert.rejects(()=>product('Nome reutilizável'),e=>e.code==='23505');
 await as('dev','select gestock_archive_material($1)',[original]);
 const entryToRestore=(await as('dev','select gestock_bin() data'))[0].data.find(x=>x.kind==='material'&&x.name.includes('Nome reutilizável'));
 const newMaterial=await product('Nome reutilizável');
 assert.notEqual(newMaterial,original);
 await assert.rejects(()=>as('dev','select gestock_restore($1)',[entryToRestore.id]),/material ativo com o mesmo nome e marca/);
 await as('dev','select gestock_archive_material($1)',[newMaterial]);
 await as('dev','select gestock_restore($1)',[entryToRestore.id]);
 console.log('Internal code allocation, reuse and restore passed.');
};
