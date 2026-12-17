const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('stock.js','utf8');
const code=src.slice(src.indexOf(' const confirmation='),src.indexOf(" $('closeStock').addEventListener"));
const submit=src.slice(src.indexOf("  if(f.getAttribute('id')==='issueForm')"),src.indexOf("  if(f.getAttribute('id')==='productEditForm')"));
const modal=new EventTarget();
modal.showModal=()=>modal.open=true;
modal.close=value=>{modal.returnValue=value;modal.open=false;modal.dispatchEvent(new Event('close'));};
const stock=new EventTarget();stock.open=true;
const cart=[{product:'A',quantity:2}],calls=[];
const ctx={$:id=>id==='issueConfirmation'?modal:stock,cart,actor:'A',session:{user:{id:'A'}},request:'id',generation:1,run:(op,args)=>calls.push({op,args}),f:{isConnected:true,getAttribute:()=>'issueForm',querySelector:()=>({value:'ABSC'})}};
const send=vm.runInNewContext(code+'\n(async()=>{'+submit+'})',ctx);
(async()=>{
 const first=send();assert(modal.open);assert.equal(calls.length,0);
 modal.close('no');await first;assert.equal(calls.length,0);assert(stock.open);assert.equal(cart[0].quantity,2);
 const second=send();await send();modal.close('yes');await second;
 assert.equal(calls.length,1);assert.equal(calls[0].op,'issue');assert.equal(calls[0].args.p_vehicle,'ABSC');
 const last=send();ctx.generation++;modal.close('yes');await last;assert.equal(calls.length,1);
 console.log('Issue confirmation passed');
})().catch(e=>{console.error(e);process.exitCode=1});
