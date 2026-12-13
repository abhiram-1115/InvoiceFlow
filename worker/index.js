import {dashboardJS,dashboardCSS} from './ui.generated.js';
const JSON_HEADERS = {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const json = (data,status=200) => new Response(JSON.stringify(data),{status,headers:JSON_HEADERS});
const uuid = () => crypto.randomUUID();
const date = () => new Date().toISOString().slice(0,10);
const now = () => new Date().toISOString();
const token = () => Array.from(crypto.getRandomValues(new Uint8Array(24)),x=>x.toString(16).padStart(2,'0')).join('');
const hash = async key => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key))),x=>x.toString(16).padStart(2,'0')).join('');
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
const str=(v,n,required=false)=>{if(v==null)v='';if(typeof v!=='string'||v.length>n||required&&!v.trim())fail('Invalid text value (max '+n+' characters).');return v.trim()};
const iso=(v)=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)fail('Use a valid date in YYYY-MM-DD format.');return v};
const num=(v,min,max)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)fail('Invalid amount or quantity.');return v};
const currencyList=['INR','USD','EUR','GBP','AUD','CAD','SGD','AED'];
function validate(input) {
 if(!input||typeof input!=='object')fail('Invoice must be an object.');
 const issuer=str(input.issuer,100,true),client=str(input.client,150,true);
 const currency=input.currency||'INR';if(!currencyList.includes(currency))fail('Unsupported currency.');
 const issued=iso(input.issued||date()),due=iso(input.due||issued);if(due<issued)fail('Due date cannot be before issue date.');
 const tax=num(input.tax??0,0,100);
 if(!Array.isArray(input.items)||input.items.length<1||input.items.length>30)fail('Provide between 1 and 30 line items.');
 const items=input.items.map(x=>({description:str(x.description,300,true),quantity:num(x.quantity,0.01,100000),rate:Math.round(num(x.rate,0,10000000)*100)/100}));
 const subtotalCents=items.reduce((s,x)=>s+Math.round(x.quantity*x.rate*100),0);
 const taxCents=Math.round(subtotalCents*tax/100);
 return {issuer,client,clientEmail:str(input.clientEmail,160),currency,issued,due,tax,notes:str(input.notes,1500),items,subtotal:subtotalCents/100,taxAmount:taxCents/100,total:(subtotalCents+taxCents)/100};
}
function rowToInvoice(row){return row?{...JSON.parse(row.data),id:row.id,number:row.number,status:row.status,publicId:row.public_id,createdAt:row.created_at,updatedAt:row.updated_at}:null}
async function workspace(db,key){
 if(!/^[0-9a-f]{48}$/.test(key||''))fail('Invalid or missing workspace key.',401);
 const id=await hash(key);if(!await db.prepare('SELECT id FROM workspaces WHERE id=?').bind(id).first())fail('Workspace not found.',401);
 return id;
}
async function list(db,ws){
 const {results}=await db.prepare('SELECT * FROM invoices WHERE workspace_id=? ORDER BY created_at DESC, number DESC LIMIT 200').bind(ws).all();
 return results.map(rowToInvoice);
}
async function get(db,ws,id){
 const row=await db.prepare('SELECT * FROM invoices WHERE workspace_id=? AND id=?').bind(ws,id).first();
 if(!row)fail('Invoice not found.',404);return rowToInvoice(row);
}
async function create(db,ws,input){
 const data=validate(input);
 const count=await db.prepare('SELECT COUNT(*) AS n FROM invoices WHERE workspace_id=?').bind(ws).first();
 if(count.n>=200)fail('Workspace limit is 200 invoices.',409);
 const id=uuid(),number='INV-'+id.slice(0,8).toUpperCase(),at=now();
 await db.prepare('INSERT INTO invoices (id,workspace_id,number,data,status,public_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)').bind(id,ws,number,JSON.stringify(data),'draft',null,at,at).run();
 return get(db,ws,id);
}
async function update(db,ws,id,input){
 const previous=await get(db,ws,id);
 const data=validate({...previous,...input});
 await db.prepare('UPDATE invoices SET data=?,updated_at=? WHERE workspace_id=? AND id=?').bind(JSON.stringify(data),now(),ws,id).run();
 return get(db,ws,id);
}
async function setStatus(db,ws,id,status){
 if(!['draft','sent','paid'].includes(status))fail('Unknown status.');
 const prev=await get(db,ws,id);
 const publicId=status==='draft'?null:(prev.publicId||uuid());
 await db.prepare('UPDATE invoices SET status=?,public_id=?,updated_at=? WHERE workspace_id=? AND id=?').bind(status,publicId,now(),ws,id).run();
 return get(db,ws,id);
}
async function remove(db,ws,id){await get(db,ws,id);
 if(await db.prepare('SELECT id FROM changes WHERE id=? AND workspace_id=?').bind(id,ws).first())fail('Keep linked invoices for the approval record.',409);
 await db.prepare('DELETE FROM invoices WHERE workspace_id=? AND id=?').bind(ws,id).run();}
function summarize(invoices){
 const byCurrency={};
 for(const i of invoices){const s=byCurrency[i.currency]??={invoiced:0,received:0,outstanding:0,draft:0};
 if(i.status==='draft')s.draft+=Math.round(i.total*100);else {s.invoiced+=Math.round(i.total*100);s[i.status==='paid'?'received':'outstanding']+=Math.round(i.total*100)}}
 for(const s of Object.values(byCurrency))for(const k of Object.keys(s))s[k]/=100;
 return {count:invoices.length,byCurrency};
}
const fieldSchema={issuer:{type:'string',description:'Name of the business issuing the invoice'},client:{type:'string',description:'Client or company name'},clientEmail:{type:'string'},currency:{type:'string',enum:currencyList},issued:{type:'string',description:'YYYY-MM-DD, defaults to today'},due:{type:'string',description:'YYYY-MM-DD'},tax:{type:'number',description:'Tax rate in percent',minimum:0,maximum:100},notes:{type:'string'},items:{type:'array',minItems:1,maxItems:30,items:{type:'object',properties:{description:{type:'string'},quantity:{type:'number'},rate:{type:'number',description:'Unit price in selected currency'}},required:['description','quantity','rate'],additionalProperties:false}}};
const schema=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false});
const orderSchema=schema({
 issuer:fieldSchema.issuer,client:fieldSchema.client,currency:fieldSchema.currency,
 scope:{type:'string',description:'Original agreed scope'},
 extra:{type:'string',description:'Additional work only, max 300 characters'},
 fee:{type:'number',description:'Total extra fee only; ask the user if unknown'},
 days:{type:'integer',description:'Extra calendar days',minimum:0,maximum:365}
},['issuer','client','scope','extra','currency','fee','days']);
function checkOrder(x){
 if(!x||!currencyList.includes(x.currency)||!Number.isInteger(x.days))fail('Choose a currency and whole days.');
 return {issuer:str(x.issuer,100,true),client:str(x.client,150,true),scope:str(x.scope,1000,true),
 extra:str(x.extra,300,true),currency:x.currency,fee:Math.round(num(x.fee,.01,1e7)*100)/100,days:num(x.days,0,365)};
}
const orderSelect='SELECT c.*, i.number, i.created_at converted FROM changes c LEFT JOIN invoices i ON i.id=c.id AND i.workspace_id=c.workspace_id WHERE c.workspace_id=?';
function asOrder(r){
 return {...JSON.parse(r.data),id:r.id,revision:r.revision,created:r.created,shared:r.shared,
 reviewer:r.reviewer,decided:r.decided,decision:r.decision,converted:r.converted,number:r.number,
 status:r.number?'invoiced':r.decision||(r.shared?'pending':'draft'),
 link:r.review_key&&!r.decision?'/review/'+r.review_key:null};
}
async function orders(db,ws){
 return (await db.prepare(orderSelect+' ORDER BY c.created DESC').bind(ws).all()).results.map(asOrder);
}
async function order(db,ws,id){
 const r=await db.prepare(orderSelect+' AND c.id=?').bind(ws,id).first();
 if(!r)fail('Change order not found.',404);
 return asOrder(r);
}
async function newOrder(db,ws,x){
 const id=uuid(),data=checkOrder(x);
 if((await db.prepare('SELECT count(*) n FROM changes WHERE workspace_id=?').bind(ws).first()).n>=200)fail('Workspace limit is 200 change orders.',409);
 await db.prepare('INSERT INTO changes(id,workspace_id,data,created) VALUES(?,?,?,?)').bind(id,ws,JSON.stringify(data),now()).run();
 return order(db,ws,id);
}
async function change(db,ws,id,action,x){
 const o=await order(db,ws,id);
 if(action==='convert'){
  if(o.number)return get(db,ws,id);
  if(o.status!=='approved')fail('Client approval is required.',409);
  const data=validate({...o,due:new Date(Date.now()+15*86400000).toISOString().slice(0,10),
   notes:'Approved change '+id.slice(0,8)+' · '+o.days+' extra days',items:[{description:o.extra,rate:o.fee,quantity:1}]});
  const at=now();
  // Reuse the order UUID as the invoice primary key: retries cannot double bill.
  await db.prepare("INSERT OR IGNORE INTO invoices(id,workspace_id,number,data,status,created_at,updated_at) SELECT ?,?,?,?,'draft',?,? WHERE (SELECT COUNT(*) FROM invoices WHERE workspace_id=?)<200")
   .bind(id,ws,'INV-'+id.slice(0,8).toUpperCase(),JSON.stringify(data),at,at,ws).run();
  if(!(await order(db,ws,id)).number)fail('Cannot create invoice. Check workspace capacity.',409);
  return get(db,ws,id);
 }
 if(o.shared||x.revision!==o.revision)fail('This proposal changed or was shared. Refresh before editing.',409);
 const share=action==='share';
 const result=await db.prepare('UPDATE changes SET data=?,review_key=?,shared=?,revision=revision+1 WHERE workspace_id=? AND id=? AND revision=? AND shared IS NULL RETURNING id')
 .bind(JSON.stringify(checkOrder(x)),share?token():null,share?now():null,ws,id,o.revision).first();
 if(!result)fail('Proposal changed. Refresh and retry.',409);
 return order(db,ws,id);
}
async function review(db,key,req){
 if(req.method==='POST'){
  const form=await req.formData(),decision=form.get('decision');
  if(!['approved','declined'].includes(decision))fail('Invalid response.');
  const name=str(form.get('name'),100,true);
  const result=await db.prepare('UPDATE changes SET decision=?,reviewer=?,decided=? WHERE review_key=? AND decision IS NULL RETURNING id').bind(decision,name,now(),key).first();
  if(result)return Response.redirect(req.url,303);
 }
 const r=await db.prepare('SELECT * FROM changes WHERE review_key=?').bind(key).first();
 if(!r)return html('<h1>Review link unavailable</h1>',404);
 const o=asOrder(r);
 return html(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Review extra work · InvoiceFlow</title><style>${PUBLIC_CSS}
 .invoice-sheet{max-width:680px;overflow-wrap:anywhere}h2{font-size:16px;margin-bottom:4px}p{margin-top:4px;white-space:pre-wrap}input{border:1px solid #abc4c4;border-radius:8px;padding:12px;width:100%;font:inherit;margin:8px 0 16px}button{margin:4px}.cost{background:#eaf7f4;padding:18px;border-radius:12px;color:#09675c;margin:20px 0}.cost strong{display:block;font-size:28px}</style>
 <main class="invoice-sheet"><div class="invoice-brand"><span>IF</span>InvoiceFlow</div>
 <h1>Change order</h1><p>${escape(o.issuer)} · Prepared for ${escape(o.client)}</p>
 <h2>Original agreement</h2><p>${escape(o.scope)}</p><h2>Additional work</h2><p>${escape(o.extra)}</p>
 <div class="cost">Additional fee<strong>${money(o.fee,o.currency)}</strong>Delivery extension: ${o.days} calendar days</div>
 ${r.decision?'<h2>Response recorded: '+r.decision+'</h2><p>'+escape(r.reviewer)+' · '+escape(r.decided)+'</p>':
 '<form method="post"><p>Approving confirms the extra work, fee and timeline above. No payment is taken. Your response is final.</p><label>Your full name<input name="name" autocomplete="name" required pattern=".*\\S.*" maxlength="100"></label><button class="print-btn" name="decision" value="approved">Approve change</button><button class="print-btn" style="background:#edf1f3;color:#79352f" name="decision" value="declined">Decline</button></form>'}
 </main></html>`);
}

const tools=[
 {name:'create_change_order',description:'Draft additional work for human review. Compare scope with client requests first. Do not invent fees or timeline. Never sends or approves.',inputSchema:orderSchema},
 {name:'list_change_orders',description:'List proposals, client decisions and invoice numbers without private review links.',inputSchema:schema({}),annotations:{readOnlyHint:true}},
 {name:'create_invoice',description:'Create a persistent draft invoice in this workspace. Ask for missing issuer, client, and line items. Returns ID, total, and status for human review. Does not send or publish it.',inputSchema:schema(fieldSchema,['issuer','client','items']),annotations:{readOnlyHint:false,destructiveHint:false}},
 {name:'list_invoices',description:'List all invoices in this workspace.',inputSchema:schema({}),annotations:{readOnlyHint:true}},
 {name:'get_invoice',description:'Get an invoice by its internal ID.',inputSchema:schema({id:{type:'string'}},['id']),annotations:{readOnlyHint:true}},
 {name:'update_invoice',description:'Edit an invoice. Provide its internal ID and only fields to change. Changes are saved immediately; review the result in InvoiceFlow.',inputSchema:schema({id:{type:'string'},...fieldSchema},['id']),annotations:{readOnlyHint:false}},
 {name:'get_payment_summary',description:'Summarize issued invoices, payments, outstanding amounts and drafts grouped by currency. No currency conversion.',inputSchema:schema({}),annotations:{readOnlyHint:true}}
];
async function rpc(req,db,ws){
 if(req.method==='GET'||req.method==='DELETE')return new Response(null,{status:405,headers:{Allow:'POST'}});
 if(req.method==='OPTIONS')return new Response(null,{status:204});
 if(req.method!=='POST')return json({error:'POST required'},405);
 let m;try{m=await body(req)}catch{return json({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}},400)}
 if(m.jsonrpc!=='2.0'||typeof m.method!=='string')return json({jsonrpc:'2.0',id:m.id??null,error:{code:-32600,message:'Invalid Request'}},400);
 if(!Object.hasOwn(m,'id'))return new Response(null,{status:202});
 const result=v=>json({jsonrpc:'2.0',id:m.id,result:v});
 if(m.method==='initialize'){
  const supported=['2024-11-05','2025-03-26','2025-06-18','2025-11-25'];
  const requested=m.params?.protocolVersion;
  return result({protocolVersion:supported.includes(requested)?requested:'2025-11-25',capabilities:{tools:{}},serverInfo:{name:'InvoiceFlow',version:'1.0.0'},instructions:'Create draft invoices using create_invoice. Users review, edit and publish from the dashboard.'});
 }
 if(m.method==='server/discover')return result({supportedVersions:['2026-07-28'],capabilities:{tools:{}}});
 if(m.method==='ping')return result({});
 if(m.method==='tools/list')return result({tools});
 if(m.method==='tools/call'){
  const args=m.params?.arguments||{};let data;
  try{
   switch(m.params?.name){
    case 'create_change_order':data=await newOrder(db,ws,args);break;
    case 'list_change_orders':data=(await orders(db,ws)).map(({link,...item})=>item);break;
    case 'create_invoice':data=await create(db,ws,args);break;
    case 'list_invoices':data=await list(db,ws);break;
    case 'get_invoice':data=await get(db,ws,args.id);break;
    case 'update_invoice':data=await update(db,ws,args.id,args);break;
    case 'get_payment_summary':data=summarize(await list(db,ws));break;
    default:fail('Unknown tool');
   }
   return result({content:[{type:'text',text:JSON.stringify(data)}]});
  }catch(e){return result({content:[{type:'text',text:e.status?e.message:'The operation failed.'}],isError:true})}
 }
 return json({jsonrpc:'2.0',id:m.id,error:{code:-32601,message:'Method not found'}});
}
async function body(req){
 const text=await req.text();if(text.length>80000)fail('Request too large.',413);
 try{return JSON.parse(text)}catch{fail('Invalid JSON.')}
}
const escape=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const money=(v,c)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:c,maximumFractionDigits:2}).format(v);
const html=(s,status=200)=>new Response(s,{status,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"}});
function publicPage(i){
 const items=i.items.map(x=>'<tr><td>'+escape(x.description)+'</td><td>'+x.quantity+'</td><td>'+money(x.rate,i.currency)+'</td><td>'+money(Math.round(x.quantity*x.rate*100)/100,i.currency)+'</td></tr>').join('');
 const customerEmail=i.clientEmail?'<p>'+escape(i.clientEmail)+'</p>':'';
 return html('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+escape(i.number)+' | InvoiceFlow</title><style>'+PUBLIC_CSS+'</style></head><body><main class="invoice-sheet"><header class="invoice-top"><div class="invoice-brand"><span>IF</span>InvoiceFlow</div><button class="print-btn" onclick="print()">Print / Save PDF</button></header><section class="invoice-hero"><div><h1>Invoice</h1><p>'+escape(i.number)+'</p></div><span class="invoice-status '+i.status+'">'+(i.status==='paid'?'Paid':'Awaiting payment')+'</span></section><div class="invoice-details"><div><label>ISSUED BY</label><h2>'+escape(i.issuer)+'</h2></div><div><label>BILL TO</label><h2>'+escape(i.client)+'</h2>'+customerEmail+'</div><div><label>ISSUE DATE</label><p>'+escape(i.issued)+'</p></div><div><label>PAYMENT DUE</label><p>'+escape(i.due)+'</p></div></div><div class="public-table-area"><table><thead><tr><th>Description</th><th>Quantity</th><th>Rate</th><th>Amount</th></tr></thead><tbody>'+items+'</tbody></table></div><section class="invoice-amounts"><div><span>Subtotal</span><strong>'+money(i.subtotal,i.currency)+'</strong></div><div><span>Tax ('+i.tax+'%)</span><strong>'+money(i.taxAmount,i.currency)+'</strong></div><div class="invoice-total"><span>Amount '+(i.status==='paid'?'paid':'due')+'</span><strong>'+money(i.total,i.currency)+'</strong></div></section>'+(i.notes?'<div class="invoice-notes"><label>NOTES</label><p>'+escape(i.notes)+'</p></div>':'')+'<footer>Read-only client invoice · InvoiceFlow</footer></main></body></html>');
}
export default {async fetch(req,env){
 const url=new URL(req.url),p=url.pathname;
 try{
  if(p==='/'&&req.method==='GET')return html(page());
  if(p==='/health'&&req.method==='GET')return json({status:'ok',app:'InvoiceFlow',aiInside:false});
  if(p==='/api/workspaces'&&req.method==='POST'){
   const key=token(),id=await hash(key);
   await env.DB.prepare('INSERT INTO workspaces (id,created_at) VALUES (?,?)').bind(id,now()).run();
   return json({key},201);
  }
  const m=p.match(/^\/connect\/([0-9a-f]{48})\/mcp\/?$/);
  if(m){const ws=await workspace(env.DB,m[1]);return rpc(req,env.DB,ws)}
  const reviewPath=p.match(/^\/review\/([a-f0-9]{48})$/);
  if(reviewPath&&['GET','POST'].includes(req.method))return await review(env.DB,reviewPath[1],req);
  const pub=p.match(/^\/invoice\/([0-9a-f-]{36})$/);
  if(pub&&req.method==='GET'){
   const row=await env.DB.prepare("SELECT * FROM invoices WHERE public_id=? AND status IN ('sent','paid')").bind(pub[1]).first();
   return row?publicPage(rowToInvoice(row)):html('<h1>Invoice unavailable</h1><p>This invoice has not been published or was removed.</p>',404);
  }
  if(p.startsWith('/api/')){
   const ws=await workspace(env.DB,req.headers.get('Authorization')?.replace(/^Bearer /,''));
   if(p==='/api/changes'&&req.method==='POST')return json(await newOrder(env.DB,ws,await body(req)),201);
   const changePath=p.match(/^\/api\/changes\/([a-f0-9-]{36})\/(save|share|convert)$/);
   if(changePath&&req.method==='POST')return json(await change(env.DB,ws,changePath[1],changePath[2],await body(req)));
   if(p==='/api/invoices'&&req.method==='GET'){const invoices=await list(env.DB,ws);return json({invoices,changes:await orders(env.DB,ws),summary:summarize(invoices)})}
   if(p==='/api/invoices'&&req.method==='POST')return json(await create(env.DB,ws,await body(req)),201);
   const r=p.match(/^\/api\/invoices\/([0-9a-f-]{36})(\/status)?$/);
   if(r){
    if(r[2]&&req.method==='POST')return json(await setStatus(env.DB,ws,r[1],(await body(req)).status));
    if(!r[2]&&req.method==='PATCH')return json(await update(env.DB,ws,r[1],await body(req)));
    if(!r[2]&&req.method==='GET')return json(await get(env.DB,ws,r[1]));
    if(!r[2]&&req.method==='DELETE'){await remove(env.DB,ws,r[1]);return json({ok:true})}
   }
  }
  return json({error:'Not found'},404);
 }catch(e){return json({error:e.status?e.message:'Unexpected server error. Please retry.'},e.status||500)}
}};

const PUBLIC_CSS=`
*{box-sizing:border-box}body{margin:0;background:#f4f7f8;color:#243b49;font:16px/1.55 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif}.invoice-sheet{width:min(860px,calc(100% - 40px));margin:40px auto;background:white;border:1px solid #e0e8ec;border-radius:17px;padding:36px;box-shadow:0 7px 32px #2449510b}.invoice-top,.invoice-hero{display:flex;justify-content:space-between;gap:14px;align-items:center}.invoice-top{border-bottom:1px solid #e3ebed;padding-bottom:25px}.invoice-brand{display:flex;align-items:center;gap:9px;color:#165e56;font-size:21px;font-weight:750;letter-spacing:-.5px}.invoice-brand span{background:#087f73;color:white;width:34px;height:34px;border-radius:9px;display:grid;place-items:center;font-size:12px}.print-btn{background:#087f73;color:#fff;border:0;border-radius:9px;padding:10px 15px;font-family:inherit;font-size:14px;font-weight:700;cursor:pointer}.print-btn:hover{background:#06665f}.print-btn:focus-visible{outline:3px solid #76d8c7;outline-offset:3px}.invoice-hero{padding:26px 0 25px}.invoice-hero h1{margin:0;line-height:1.15;font-size:38px;letter-spacing:-1.5px}.invoice-hero p{margin:6px 0 0;color:#738793;font-size:14px}.invoice-status{display:inline-block;border-radius:99px;padding:7px 12px;font-size:13px;font-weight:650}.invoice-status.sent{background:#fff3df;color:#90611b}.invoice-status.paid{background:#e1f4eb;color:#117d5f}.invoice-details{display:grid;grid-template-columns:1fr 1fr;gap:22px;background:#f7fafb;border:1px solid #e3ebef;border-radius:11px;padding:20px}.invoice-details label,.invoice-notes label{display:block;font-size:12px;letter-spacing:.7px;color:#6f8693;font-weight:700;margin-bottom:6px}.invoice-details h2{font-size:18px;margin:0}.invoice-details p{margin:0;color:#526d79;overflow-wrap:anywhere}.public-table-area{overflow-x:auto;margin:25px 0}table{width:100%;border-collapse:collapse;text-align:left;min-width:450px;font-size:14px}th{background:#f5f8fa;padding:12px 10px;font-size:12px;text-transform:uppercase;letter-spacing:.45px;color:#718794;border-bottom:1px solid #e1e9ec}td{padding:14px 10px;border-bottom:1px solid #e6edef}td:last-child,th:last-child{text-align:right;font-weight:650}.invoice-amounts{margin-left:auto;width:min(340px,100%);background:#f6faf9;border:1px solid #dcebe8;border-radius:10px;padding:15px 18px}.invoice-amounts>div{display:flex;justify-content:space-between;gap:10px;padding:8px 0;color:#5e7981}.invoice-amounts strong{color:#294754}.invoice-total{border-top:1px solid #d8e6e3;margin-top:5px;align-items:center;font-size:17px;font-weight:700}.invoice-total strong{color:#087f73;font-size:25px;letter-spacing:-.7px;white-space:nowrap}.invoice-notes{margin:24px 0 0;border-top:1px solid #e1eaec;padding-top:15px}.invoice-notes p{margin:0;white-space:pre-wrap;color:#607a85;overflow-wrap:anywhere}footer{color:#8da0a9;font-size:12px;border-top:1px solid #e1eaec;margin-top:26px;padding-top:17px}@media(max-width:580px){.invoice-sheet{width:calc(100% - 20px);margin:10px auto;padding:17px}.invoice-details{padding:13px;gap:16px}.invoice-brand{font-size:18px}.print-btn{font-size:12px;padding:9px 11px}.invoice-hero h1{font-size:30px}.invoice-details h2{font-size:16px}}@media print{body{background:white}.invoice-sheet{width:100%;margin:0;border:0;box-shadow:none;padding:15px}.print-btn{display:none}.invoice-amounts,.invoice-details{print-color-adjust:exact;-webkit-print-color-adjust:exact}.public-table-area{overflow:visible}}
`;
function page(){return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>InvoiceFlow — Invoice workspace</title><meta name="theme-color" content="#182d37"><style>'+dashboardCSS+'</style></head><body><div id="root"></div><script>'+dashboardJS+'</script></body></html>';}
