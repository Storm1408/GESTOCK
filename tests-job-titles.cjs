const fs=require('node:fs'),assert=require('node:assert/strict');
module.exports=async({db,as,deny,ids})=>{
 const status=async who=>(await as(who,'select gestock_access_status() s'))[0].s;
 const previous={admin:await status('admin'),moderator:await status('mod'),user:await status('user')};
 await db.exec(fs.readFileSync('supabase/migrations/20261217000500_gestock_job_titles.sql','utf8'));
 const set='select gestock_set_role($1,$2)';
 await deny('admin',set,[ids.user,'section_lead']);
 await deny('dev',set,[ids.dev,'user']);
 await deny('dev',set,[ids.user,'bad']);
 for(const [title,base] of Object.entries({section_lead:'admin',section_coordinator:'admin',warehouse_lead:'moderator',pm_lead:'moderator',user:'user'})){
   await as('dev',set,[ids.user,title]);
   const actual=await status('user');
   assert.equal(actual.role,base);
   assert.equal(actual.job_title,title);
   assert.deepEqual(actual.permissions.sort(),previous[base].permissions.sort());
   assert.equal((await as('dev','select gestock_job_titles() j'))[0].j[ids.user],title);
   const id=crypto.randomUUID();
   await db.query('select gestock_reserve_account($1,$2,$3,$4)',[id,ids.dev,'test_'+title,title]);
   await db.query('insert into auth.users(id) values($1)',[id]);
   assert.deepEqual((await db.query('select role,job_title from user_roles where user_id=$1',[id])).rows[0],{role:base,job_title:title});
 }
 assert.deepEqual((await as('user','select gestock_job_titles() j'))[0].j,{});
 assert.equal((await status('dev')).role,'developer');
 console.log('Job titles, provisioning, permission parity and owner protection passed.');
};
