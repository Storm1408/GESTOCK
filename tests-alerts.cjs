const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const events = {};
const element = () => ({
  append(){}, addEventListener(){}, replaceChildren(){}, createTHead: element,
  createTBody: element, insertRow: element, insertCell: element,
  showModal(){ this.open = true; }, close(){ this.open = false; }
});
const dialog = element(), title = {}, content = element();
const elements = {stockAlertsDialog:dialog, stockAlertsTitle:title, stockAlertsContent:content,
  closeStockAlerts:element(), appShell:{hidden:false}};
const data = {minimums:[], expiries:[]};
let calls = 0;
const ctx = {
  document:{getElementById:id=>elements[id], createElement:element},
  window:{addEventListener:(name,fn)=>events[name]=fn},
  client:{rpc:async()=>{calls++;return {data};}},
  isAdmin:()=>ctx.session?.admin, canPermission:()=>true
};
vm.runInNewContext(fs.readFileSync('planning.js','utf8'),ctx);
const login = (id,admin=true) => {
  ctx.session = id ? {user:{id},admin} : null;
  return events['gestock:session']();
};
(async()=>{
  await login('moderator',false);
  assert.equal(calls,0);
  await login('a');
  assert(!dialog.open);
  await events['gestock:alerts']();
  assert.equal(content.textContent,'Não existem alertas ativos.');
  dialog.close();
  data.minimums.push({name:'Compressas',brand:'A',available:'0',minimum:2});
  await login(null);
  await login('a');
  assert(dialog.open);
  assert.equal(title.textContent,'NOVOS ALERTAS');
  dialog.close();
  await login('a');
  assert(!dialog.open);
  await login('b');
  assert(dialog.open);
  await login(null);
  assert(!dialog.open);
  const pending = login('a');
  await login(null);
  await pending;
  assert(!dialog.open);
  console.log('Alert login and manual checks passed');
})().catch(err=>{console.error(err);process.exitCode=1;});
