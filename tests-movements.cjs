const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('stock.js','utf8');
const fields={},button={};
const $=id=>fields[id]??={value:'',querySelectorAll:()=>[],querySelector:()=>button,focus(){}};
const sample={showStock:true,activity:[{section:'admin',action:'users:BLOCK',actor:'b',username:'Bruno',detail:'Ana',created_at:'2026-07-02T10:00:00Z'},{section:'management',action:'stock:ADJUST',actor:'a',username:'Ana',detail:'Máscara',created_at:'2026-07-01T10:00:00Z'}],products:[{id:1,name:'Máscara',brand:'Marca'}],batches:[{id:1,product_id:1,lot:'L42'}],
 movements:['2026-07-01T23:15:00Z','2026-07-01T10:00:00Z','2026-07-02T11:00:00Z'].map((created_at,i)=>({
 created_at,actor:i===2?'b':'a',username:i===2?'Bruno':'Ana',kind:'consume',batch_id:1,quantity:1}))};
vm.runInNewContext(source.slice(source.indexOf(' function setupMovements'),source.indexOf(' function suppliersPage'))+';setupMovements(sample)',{$,sample,esc:String,table:(_,rows)=>rows.join('')});
function check(n){$('movementFilters').oninput();assert.equal($('movementCount').textContent,n+' de 3 movimentos');}
check(3);
$('movementDate').value='2026-07-02';check(2);
$('movementActor').value='a';check(1);
$('movementQuery').value='mascara SAIDA l42';check(1);
$('movementQuery').value='Bruno';check(0);
button.onclick();check(3);
$('movementActor').value='b';check(1);
console.log('Movement filters passed.');
const tab=section=>$('movementTabs').onclick({target:{dataset:{section}}});
tab('management');
assert.equal($('movementCount').textContent,'0 de 1 registos');
tab('admin');
assert($('movementResults').innerHTML.includes('Bloqueio'));
button.onclick();
tab('management');
$('movementQuery').value='correcao mascara';
$('movementFilters').oninput();
assert($('movementResults').innerHTML.includes('Correção de stock'));
console.log('Shared history filters passed.');
