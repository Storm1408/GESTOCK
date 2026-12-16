// Shared, escaped A4 checklist report template. Input is structured report data, never HTML.
const titles={order:'Nota de encomenda',consume:'Saídas de material',replenish:'Reposições efetuadas',medical:'Stock do Posto Médico',inventory:'Inventário do Armazém de Saúde',receive:'Entradas de material'};
const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function date(v){if(!v)return '—';const d=new Date(v);return Number.isNaN(d.getTime())?'—':d.toLocaleDateString('pt-PT',{timeZone:'Europe/Lisbon'});}
function emitted(v){const d=new Date(v);return Number.isNaN(d.getTime())?'—':d.toLocaleString('pt-PT',{timeZone:'Europe/Lisbon',dateStyle:'short',timeStyle:'medium'});}
function buildReportHTML(report,logo='',crest=''){
 if(!report||!titles[report.kind]||!Array.isArray(report.rows)||report.rows.length>10000)throw Error('Dados de relatório inválidos.');
 if(report.kind==='order') return orderHTML(report,logo,crest);
 const movement=['consume','replenish','receive'].includes(report.kind);
 const content=report.rows.map(row=>{
 if(!row||!Number.isInteger(row.quantity)||row.quantity<0)throw Error('Quantidade inválida no relatório.');
 return `<tr><td><strong>${escape(row.name)}</strong><small>${escape(row.brand)}</small></td><td>${escape(row.lot)}<small>Validade: ${escape(date(row.expiry))}</small></td><td class="qty">${row.quantity}</td><td>${movement?escape(report.kind==='consume'?row.vehicle:'—'):''}<small>${movement?escape(date(row.date)):''}</small></td></tr>${movement?`<tr class="meta"><td colspan="4">Registo: ${escape(row.reference)} · Utilizador: ${escape(String(row.actor||'').toUpperCase())}</td></tr>`:''}`;
 }).join('');
 const head=reportHeader(logo,crest);
 return head+`<h1>${titles[report.kind]}</h1><p>Posto Médico e Armazém de Saúde</p><div class="summary"><span>Emitido: ${escape(emitted(report.generated_at))}</span><span>Utilizador: ${escape(String(report.issuer||'—').toUpperCase())}</span>${movement?`<span>Período: ${escape(date(report.start))} a ${escape(date(report.end))}</span>`:''}</div><div class="instructions">Lista de conferência de materiais. ${movement?'Os registos incluem a identificação da operação e do utilizador.':'Inclui os lotes com quantidade neste local; confirme também as validades.'}</div><table><colgroup><col style="width:41%"><col style="width:24%"><col style="width:10%"><col style="width:25%"></colgroup><thead><tr><th>Material / marca</th><th>Lote / validade</th><th>Qtd.</th><th>${movement?'Veículo / data':'Observações'}</th></tr></thead><tbody>${content||'<tr><td class="empty" colspan="4">Sem registos para os critérios selecionados.</td></tr>'}</tbody></table><p class="note">${movement?'As quantidades correspondem aos movimentos registados.':'Os lotes expirados permanecem identificados para conferência; não podem ser utilizados em saídas.'}</p><div class="signatures"><div>Conferido por</div><div>Data e assinatura</div></div></td></tr></tbody></table></body></html>`;
}
const abbreviations={unidades:'Un.',caixas:'Cx.',peças:'Pç.',embalagens:'Emb.',litros:'L',rolos:'Rl.'};
function reportHeader(logo,crest){
 return `<!doctype html><html lang="pt-PT"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none';img-src data:;style-src 'unsafe-inline'"><style>
 @page {
   size:A4; margin:8mm 15.5mm 22mm;
   @bottom-left {content:"Todos os direitos reservados | A.H.B.V. Montijo ©";font:8pt Arial;border-top:1.4pt solid #bd162c;width:72%;vertical-align:top;padding-top:5mm}
   @bottom-right {content:"Página " counter(page) " de " counter(pages);font:bold 9pt Arial;border-top:1.4pt solid #bd162c;width:28%;vertical-align:top;padding-top:5mm}
 }
 *{box-sizing:border-box}body{font:10pt/1.35 Arial,sans-serif;color:black;margin:0;background:white;print-color-adjust:exact}
 header{position:fixed;top:0;left:0;right:0;height:36mm;display:flex;align-items:center;padding-bottom:4mm;border-bottom:2.4pt solid #bd162c;font-size:24pt}
 header img{width:25mm;height:25mm;object-fit:contain;margin-right:2mm}
 header .crest{margin:0 0 0 auto;width:30mm;height:30mm}
 .watermark{position:fixed;top:calc(50% + 7mm);left:50%;transform:translate(-50%,-50%) rotate(-39deg);font:bold 58pt Arial;color:rgba(189,22,44,.095);white-space:nowrap;z-index:-1}
 h1{font-size:22pt;margin:3mm 0 1mm;display:flex;justify-content:space-between;align-items:baseline}
 h1 span{font-size:14pt}p{margin:4px 0}.summary{display:flex;gap:18px;flex-wrap:wrap;padding:8px 0 12px;font-size:9pt}
 .instructions{padding:12px 0;border-top:.6pt solid #bd162c;font-size:9pt;break-inside:avoid}
 table{width:100%;border-collapse:collapse;table-layout:fixed}thead{display:table-header-group}
 th{text-align:left;font-size:9pt;text-transform:uppercase;border-top:1.3pt solid #bd162c;border-bottom:1pt solid #bd162c;padding:9px 4px}
 td{padding:10px 4px;border-bottom:.4pt solid #bd162c;vertical-align:top;overflow-wrap:anywhere}
 tr{break-inside:avoid}small{display:block;font-size:9pt;margin-top:3px}.qty{text-align:center;font-weight:bold}
 .meta td{padding:4px;font-size:8pt}.meta{break-before:avoid}.note{font-size:9pt;margin-top:14px}
 .signatures{display:flex;gap:16mm;padding-top:22mm;break-inside:avoid}
 .signatures div{width:50%;border-top:.75pt solid #bd162c;padding-top:6px;font-size:9pt}
 .sheet>thead>tr>td{height:40mm}.sheet>tbody>tr,.sheet>tbody>tr>td{break-inside:auto}.sheet>tbody>tr>td,.sheet>thead>tr>td{padding:0;border:0}
 </style></head><body><header><img src="${logo}" alt=""><strong>GESTOCK</strong><img class="crest" src="${crest}" alt=""></header><div class="watermark">A.H.B.V. MONTIJO</div><table class="sheet"><thead><tr><td></td></tr></thead><tbody><tr><td>`;
}
module.exports={buildReportHTML,titles};
function orderHTML(report,logo,crest){
 const {number,revision,supplier,rows}=report;
 if(!/^NE (?!0000)\d{4}\/\d{2}$/.test(number)||!Number.isSafeInteger(revision)||revision<1||!supplier?.name||!rows.length)
   throw Error('Nota de encomenda inválida.');
 const content=rows.map(row=>{
   if(!Number.isFinite(row.quantity)||row.quantity<=0)throw Error('Quantidade inválida.');
   return `<tr><td><strong>${escape(row.name)}</strong><small>${escape(row.brand)}</small></td>
     <td class="qty">${row.quantity.toLocaleString('pt-PT')}</td><td>${escape(abbreviations[row.unit] || row.unit)}</td></tr>`;
 }).join('');
 return reportHeader(logo,crest)+`<h1>Nota de encomenda <span>${number}</span></h1>
   <p>Bombeiros Voluntários de Montijo · Posto Médico e Armazém de Saúde</p>
   <div class="summary"><span>Data: ${date(report.created_at)}</span><span>Versão ${revision}</span>
   <span>Emitida em ${emitted(new Date())}</span></div>
   <div class="instructions" style="overflow-wrap:anywhere">Fornecedor<br><strong style="font-size:14px">${escape(supplier.name)}</strong>
   <p>${[supplier.contact,supplier.phone,supplier.email].filter(Boolean).map(escape).join(' · ')}</p></div>
   <table><thead><tr><th style="width:55%">Material / marca</th><th class="qty">Qtd.</th><th>Tipologia</th></tr></thead>
   <tbody>${content}</tbody></table>
   <div class="signatures"><div>Responsável pela encomenda</div><div>Data e assinatura</div></div></td></tr></tbody></table></body></html>`;
}
