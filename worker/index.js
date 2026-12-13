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
async function remove(db,ws,id){await get(db,ws,id);await db.prepare('DELETE FROM invoices WHERE workspace_id=? AND id=?').bind(ws,id).run();}
function summarize(invoices){
 const byCurrency={};
 for(const i of invoices){const s=byCurrency[i.currency]??={invoiced:0,received:0,outstanding:0,draft:0};
 if(i.status==='draft')s.draft+=Math.round(i.total*100);else {s.invoiced+=Math.round(i.total*100);s[i.status==='paid'?'received':'outstanding']+=Math.round(i.total*100)}}
 for(const s of Object.values(byCurrency))for(const k of Object.keys(s))s[k]/=100;
 return {count:invoices.length,byCurrency};
}
const fieldSchema={issuer:{type:'string',description:'Name of the business issuing the invoice'},client:{type:'string',description:'Client or company name'},clientEmail:{type:'string'},currency:{type:'string',enum:currencyList},issued:{type:'string',description:'YYYY-MM-DD, defaults to today'},due:{type:'string',description:'YYYY-MM-DD'},tax:{type:'number',description:'Tax rate in percent',minimum:0,maximum:100},notes:{type:'string'},items:{type:'array',minItems:1,maxItems:30,items:{type:'object',properties:{description:{type:'string'},quantity:{type:'number'},rate:{type:'number',description:'Unit price in selected currency'}},required:['description','quantity','rate'],additionalProperties:false}}};
const schema=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false});
const tools=[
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
 return html('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+escape(i.number)+' | InvoiceFlow</title><style>'+CSS+' .public{max-width:850px;margin:40px auto;padding:40px;background:white;border:1px solid #e1e6e5;border-radius:20px}.public table{margin:24px 0}.public h1{font-size:34px}.public .total{font-size:28px;text-align:right}@media print{body{background:#fff}.public{margin:0;padding:0;border:none;box-shadow:none}.no-print{display:none}}@media(max-width:600px){.public{margin:12px;padding:20px}} </style><main class="public"><div class="bar"><div><div class="brand"><span class="mark">IF</span> InvoiceFlow</div><h1>Invoice</h1><p class="muted">'+escape(i.number)+'</p></div><div><span class="status '+i.status+'">'+(i.status==='paid'?'Paid':'Awaiting payment')+'</span></div></div><hr><div class="two"><div><label>FROM</label><h2>'+escape(i.issuer)+'</h2></div><div><label>BILL TO</label><h2>'+escape(i.client)+'</h2><p>'+escape(i.clientEmail)+'</p></div><div><label>ISSUED</label><p>'+escape(i.issued)+'</p></div><div><label>DUE</label><p>'+escape(i.due)+'</p></div></div><table><thead><tr><th>Description</th><th>Qty</th><th>Rate</th><th>Amount</th></tr></thead><tbody>'+i.items.map(x=>'<tr><td>'+escape(x.description)+'</td><td>'+x.quantity+'</td><td>'+money(x.rate,i.currency)+'</td><td>'+money(Math.round(x.quantity*x.rate*100)/100,i.currency)+'</td></tr>').join('')+'</tbody></table><div class="amountline"><span>Subtotal</span><b>'+money(i.subtotal,i.currency)+'</b></div><div class="amountline"><span>Tax ('+i.tax+'%)</span><b>'+money(i.taxAmount,i.currency)+'</b></div><hr><div class="amountline"><b>Total</b><b class="total">'+money(i.total,i.currency)+'</b></div><p style="white-space:pre-wrap">'+escape(i.notes)+'</p><hr><button class="primary no-print" onclick="print()">Print / Save PDF</button><footer class="muted">Managed with InvoiceFlow • Read-only customer copy</footer></main></html>');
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
  const pub=p.match(/^\/invoice\/([0-9a-f-]{36})$/);
  if(pub&&req.method==='GET'){
   const row=await env.DB.prepare("SELECT * FROM invoices WHERE public_id=? AND status IN ('sent','paid')").bind(pub[1]).first();
   return row?publicPage(rowToInvoice(row)):html('<h1>Invoice unavailable</h1><p>This invoice has not been published or was removed.</p>',404);
  }
  if(p.startsWith('/api/')){
   const ws=await workspace(env.DB,req.headers.get('Authorization')?.replace(/^Bearer /,''));
   if(p==='/api/invoices'&&req.method==='GET'){const invoices=await list(env.DB,ws);return json({invoices,summary:summarize(invoices)})}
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

const CSS=`
*{box-sizing:border-box} :root{font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#202b2b;background:#f4f7f6;line-height:1.5;font-size:16px}body{margin:0}button,input,select,textarea{font:inherit}button{cursor:pointer;border:1px solid #d5dfdc;background:white;border-radius:9px;padding:10px 15px;font-weight:650;color:#263735;transition:.15s}button:hover{background:#edf5f1;border-color:#9fbab0}button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible,a:focus-visible{outline:3px solid #2bb68d;outline-offset:2px}button:disabled{opacity:.45;cursor:wait}.primary{background:#194c3e;color:#fff;border-color:#194c3e}.primary:hover{background:#2a6d58;color:white}.danger{color:#b13535;border:1px solid #eccdcd}.ghost{background:transparent;border-color:transparent}.brand{display:flex;align-items:center;gap:10px;letter-spacing:-.7px;font-size:23px;font-weight:750;color:#173f34;white-space:nowrap}.mark{display:inline-grid;place-items:center;width:34px;height:34px;background:#26634f;color:#fff;border-radius:10px;font-size:14px;letter-spacing:-.5px}.layout{display:grid;grid-template-columns:232px minmax(0,1fr);min-height:100vh}.sidebar{background:#fff;padding:27px 18px;display:flex;flex-direction:column;border-right:1px solid #e0e6e4;position:sticky;top:0;height:100vh}.sidebar .brand{margin:0 0 48px 8px}.nav{display:flex;flex-direction:column;gap:6px}.nav button{display:flex;gap:12px;align-items:center;padding:12px;border-color:transparent;text-align:left;background:transparent;color:#62716e;font-size:15px}.nav button.selected{background:#e6f1ec;color:#174a39;font-weight:700}.nav i{font-style:normal;font-size:19px;line-height:1}.sidebar-bottom{margin-top:auto;border:1px solid #dbe8e2;background:#f5faf7;border-radius:12px;padding:14px}.sidebar-bottom p{font-size:14px;margin:8px 0 12px;color:#52665f}.sidebar-bottom strong{font-size:14px}.sidebar-bottom button{width:100%;font-size:14px;padding:8px}.main{min-width:0;padding:34px 38px 48px;max-width:1600px;width:100%;margin:0 auto}.bar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}.actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}h1,h2,h3,p{margin:0}h1{font-size:30px;letter-spacing:-1.15px;line-height:1.25}h2{font-size:19px;letter-spacing:-.35px}h3{font-size:16px}.muted{color:#687975}.sub{font-size:15px;color:#687975;margin-top:7px}.header{margin-bottom:26px}.stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:15px;margin-bottom:22px}.metric{background:white;border:1px solid #e1e8e4;border-radius:14px;padding:19px;min-width:0}.metric .caption{font-size:14px;font-weight:600;color:#687975}.metric b{display:block;font-size:27px;letter-spacing:-.9px;margin:8px 0 0;overflow-wrap:anywhere}.metric small{font-size:13px;color:#74837e}.metric.green b{color:#1c7853}.card{border:1px solid #e0e7e3;background:#fff;border-radius:15px;overflow:hidden}.cardtop{padding:20px 22px;border-bottom:1px solid #edf0ee}.cardtop p{font-size:14px;margin-top:4px}.filters{padding:14px 22px;display:flex;gap:10px;flex-wrap:wrap;border-bottom:1px solid #edf0ee;align-items:center}.filters input{min-width:160px;flex:1;max-width:320px}.filters select{flex:0 1 150px}.field,select,input,textarea{border:1px solid #d9e2de;border-radius:8px;padding:10px 12px;color:#22352e;background:#fff;min-width:0}input,textarea{width:100%}textarea{resize:vertical;min-height:72px}table{width:100%;border-collapse:collapse;font-size:14px;text-align:left}th{font-weight:650;color:#6b7975;background:#f9fbfa;padding:13px 16px;white-space:nowrap}td{padding:16px;border-bottom:1px solid #edf0ee;vertical-align:middle}th:first-child,td:first-child{padding-left:22px}th:last-child,td:last-child{padding-right:22px;text-align:right}tbody tr:last-child td{border:0}.table-scroll{overflow-x:auto}tbody tr:hover{background:#f7fbf9}.status{font-size:13px;font-weight:700;padding:5px 10px;border-radius:999px;display:inline-block;white-space:nowrap}.draft{color:#52605d;background:#edf0ef}.sent{color:#99621c;background:#fff2da}.paid{color:#176b48;background:#ddf2e7}.client{font-weight:690;color:#24332e}.small{font-size:13px;color:#74837e;margin-top:3px}.empty{text-align:center;padding:52px 16px}.empty .symbol{display:grid;place-items:center;background:#eaf4ef;color:#28654c;border-radius:16px;width:52px;height:52px;margin:0 auto 15px;font-size:25px}.empty p{margin:8px auto 18px;max-width:440px;color:#6c7c76}.foot{margin-top:16px;font-size:13px;color:#77857e}.overlay{position:fixed;inset:0;background:#122c236a;display:none;align-items:flex-start;justify-content:center;overflow-y:auto;padding:28px 15px;z-index:10}.overlay.active{display:flex}.modal{width:min(840px,100%);background:#fff;border-radius:17px;box-shadow:0 18px 90px #0c2c2336;padding:26px;position:relative}.modal.compact{width:min(690px,100%)}.modal .bar{margin-bottom:20px}.close{font-size:22px;padding:2px 10px;border:none;color:#62766f}.two{display:grid;grid-template-columns:1fr 1fr;gap:15px}.three{display:grid;grid-template-columns:repeat(3,1fr);gap:15px}.formrow{margin-bottom:15px}label{display:block;font-size:13px;font-weight:700;letter-spacing:.15px;color:#556963;margin-bottom:5px}hr{border:0;border-top:1px solid #e4eae6;margin:20px 0}.item-label,.item{display:grid;grid-template-columns:minmax(0,3fr) minmax(58px,0.7fr) minmax(85px,1fr) minmax(86px,1fr) 36px;gap:8px;align-items:center;margin:8px 0}.item-label{font-size:13px;font-weight:650;color:#66776f}.item input{padding:9px}.item output{text-align:right;font-size:14px;font-weight:700;overflow-wrap:anywhere}.item button{padding:6px;color:#9d4848}.amounts{max-width:310px;margin:20px 0 20px auto}.amountline{display:flex;justify-content:space-between;gap:10px;margin:8px 0;font-size:15px}.amountline.total{font-size:20px;font-weight:750;border-top:1px solid #dfebe4;padding-top:11px}.modal-footer{border-top:1px solid #e4eae6;padding-top:16px;display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}.connection-box{background:#f2f8f4;border:1px solid #cddfd4;padding:16px;border-radius:12px;margin:13px 0 20px}.connection-box p{font-size:14px;overflow-wrap:anywhere}.codebox{display:block;font-family:ui-monospace,monospace;font-size:13px;overflow-wrap:anywhere;white-space:pre-wrap;background:#eff3f1;color:#234439;padding:13px;border-radius:9px;border:1px solid #dce7e0}.steps{padding-left:22px;margin:12px 0}.steps li{margin:9px 0}.toast{position:fixed;bottom:20px;right:22px;background:#194c3e;color:white;padding:14px 20px;border-radius:10px;box-shadow:0 8px 20px #102c2333;z-index:30;max-width:min(460px,90vw);display:none}.toast.show{display:block}.toast.error{background:#a23e35}footer{margin-top:24px;font-size:14px}.loading{padding:20px;color:#6e7d76}.mobile-brand{display:none}.topnote{display:flex;gap:12px;align-items:center;background:#e8f4ed;border:1px solid #d2e9db;margin-bottom:22px;border-radius:12px;padding:15px 18px}.topnote .mark{background:#d3eadd;color:#28644c}.topnote p{font-size:14px;color:#59716a}.topnote strong{display:block;color:#235241}.topnote button{margin-left:auto;white-space:nowrap}.chart{display:flex;height:9px;border-radius:999px;overflow:hidden;background:#edf0ed;margin-top:10px}.chart span{height:100%;background:#49a980}.chart span+span{background:#dca85b}
@media(max-width:1100px){.layout{grid-template-columns:190px minmax(0,1fr)}.main{padding:28px 24px}.sidebar{padding:24px 12px}.metric b{font-size:23px}.stats{gap:10px}.metric{padding:14px}}@media(max-width:760px){.layout{display:block}.sidebar{position:static;height:auto;border-right:none;border-bottom:1px solid #ddd;display:flex;flex-direction:row;align-items:center;justify-content:space-between;padding:12px 16px}.sidebar .brand{margin:0;font-size:20px}.nav{flex-direction:row}.nav button{padding:8px;font-size:13px}.nav i{display:none}.sidebar-bottom{display:none}.main{padding:22px 16px}.stats{grid-template-columns:repeat(2,1fr)}.topnote{align-items:flex-start;flex-wrap:wrap}.topnote button{margin-left:0}.header .actions{margin-top:6px}h1{font-size:26px}.modal{padding:19px}.three{grid-template-columns:1fr 1fr}.two{gap:12px}.item-label,.item{grid-template-columns:minmax(105px,2fr) 62px 82px 35px}.item-label span:nth-child(4),.item output{display:none}.item input{padding:8px 5px}.modal-footer .actions{width:100%}}@media(max-width:440px){.sidebar .brand{font-size:17px}.nav button{font-size:12px;padding:6px}.mark{width:30px;height:30px}.two,.three{grid-template-columns:1fr}.stats{gap:9px}.metric b{font-size:21px}.topnote .mark{display:none}.cardtop,.filters{padding:14px}.modal{padding:15px}}
`;
function page(){return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>InvoiceFlow — Invoice workspace</title><style>'+CSS+'</style></head><body><div class="layout"><aside class="sidebar"><div class="brand"><span class="mark">IF</span> InvoiceFlow</div><nav class="nav"><button class="selected" id="overviewNav"><i>▦</i> Overview</button><button id="allNav"><i>≡</i> Invoices</button><button id="connectNav"><i>⌘</i> Connect Claude</button></nav><div class="sidebar-bottom"><strong>Private workspace</strong><p>Invoices are stored online. Your connection link is your workspace key.</p><button id="shareWorkspace">Copy workspace link</button></div></aside><main class="main"><header class="bar header"><div><h1 id="title">Overview</h1><p class="sub" id="subtitle">Manage every invoice, from first draft to payment.</p></div><div class="actions"><button id="refresh">Refresh</button><button class="primary" id="new">+ New invoice</button></div></header><div class="topnote"><span class="mark">MCP</span><div><strong>Turn a Claude conversation into an invoice</strong><p>Connect your workspace, create a draft in Claude, then review and publish it here.</p></div><button id="connect">Connect Claude</button></div><div class="stats" id="stats"></div><section class="card"><div class="bar cardtop"><div><h2>Invoices</h2><p class="muted" id="count">Loading your workspace…</p></div><div class="actions"><button id="sample">Add sample invoices</button><select id="currencyFilter" aria-label="Currency"><option>INR</option></select></div></div><div class="filters"><input id="search" placeholder="Search invoice or client" aria-label="Search invoices"><select id="filter" aria-label="Status"><option value="all">All statuses</option><option value="draft">Draft</option><option value="sent">Sent</option><option value="paid">Paid</option></select></div><div class="table-scroll" id="table"><div class="loading">Opening workspace…</div></div></section><p class="foot">No AI processing inside InvoiceFlow. Your connected AI assistant does the thinking.</p></main></div><div class="overlay" id="overlay" role="dialog" aria-modal="true" aria-label="Invoice editor"><div class="modal" id="modal"></div></div><div id="toast" class="toast" role="status"></div><script>('+client.toString()+')();</script></body></html>'}
function client(){
 const $=s=>document.getElementById(s);const esc=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
 const currencies=['INR','USD','EUR','GBP','AUD','CAD','SGD','AED'];
 const money=(n,c)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:c,maximumFractionDigits:2}).format(n||0);
 let key='',invoices=[],summary={byCurrency:{}},current=null,timer,requestBusy=false;
 const fragment=new URLSearchParams(location.hash.slice(1)).get('workspace');
 if(fragment&&/^[0-9a-f]{48}$/.test(fragment)){localStorage.setItem('invoiceflow.key',fragment);history.replaceState(null,'',location.pathname)}
 key=localStorage.getItem('invoiceflow.key')||'';
 function toast(msg,error=false){$('toast').textContent=msg;$('toast').className='toast show'+(error?' error':'');clearTimeout(timer);timer=setTimeout(()=>$('toast').className='toast',4200)}
 async function api(path,method='GET',data){
  const r=await fetch(path,{method,headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:data===undefined?undefined:JSON.stringify(data)});
  let result;try{result=await r.json()}catch{throw Error('Unexpected response. Please retry.')}
  if(!r.ok)throw Error(result.error||'Request failed');
  return result;
 }
 async function makeWorkspace(){const data=await api('/api/workspaces','POST',{});key=data.key;localStorage.setItem('invoiceflow.key',key)}
 async function load(announce=false){
  try{
   if(!key)await makeWorkspace();
   const data=await api('/api/invoices');invoices=data.invoices;summary=data.summary;
   render();if(announce)toast('Workspace refreshed');
  }catch(e){$('count').textContent='Could not load workspace';$('table').innerHTML='<div class="empty"><h3>Unable to load invoices</h3><p>'+esc(e.message)+'</p><button id="retry">Retry</button></div>';$('retry').onclick=()=>load();toast(e.message,true)}
 }
 function render(){
  let c=$('currencyFilter').value||'INR';const set=new Set(['INR',...invoices.map(x=>x.currency)]);
  $('currencyFilter').innerHTML=[...set].map(v=>'<option '+(v===c?'selected':'')+'>'+v+'</option>').join('');c=$('currencyFilter').value;
  const s=summary.byCurrency[c]||{};const total=s.invoiced||0,received=s.received||0,outstanding=s.outstanding||0,dr=s.draft||0;
  const metrics=[['Total invoiced',total,'Published invoices',''],['Paid',received,'Payments recorded','green'],['Outstanding',outstanding,'Awaiting payment',''],['Drafts',dr,invoices.filter(i=>i.status==='draft'&&i.currency===c).length+' drafts to review','']];
  $('stats').innerHTML=metrics.map((m,i)=>'<article class="metric '+m[3]+'"><span class="caption">'+m[0]+'</span><b>'+money(m[1],c)+'</b><small>'+m[2]+'</small>'+(i===0?'<div class="chart"><span style="width:'+(total?received/total*100:0)+'%"></span><span style="width:'+(total?outstanding/total*100:0)+'%"></span></div>':'')+'</article>').join('');
  renderTable();
 }
 function renderTable(){
  const q=$('search').value.trim().toLowerCase(),f=$('filter').value,c=$('currencyFilter').value;
  const rows=invoices.filter(i=>i.currency===c&&(f==='all'||i.status===f)&&(!q||(i.client+' '+i.number+' '+i.issuer).toLowerCase().includes(q)));
  $('count').textContent=rows.length+' invoice'+(rows.length===1?'':'s')+' · '+c;
  if(!rows.length){$('table').innerHTML='<div class="empty"><div class="symbol">▤</div><h2>'+(invoices.length?'No matching invoices':'Your first invoice starts here')+'</h2><p>'+(invoices.length?'Try another status, currency or search.':'Create a draft manually, or connect Claude and ask it to create one for you.')+'</p><div class="actions" style="justify-content:center"><button class="primary" id="emptyNew">+ New invoice</button><button id="emptyConnect">Connect Claude</button></div></div>';$('emptyNew').onclick=()=>edit();$('emptyConnect').onclick=connect;return}
  $('table').innerHTML='<table><thead><tr><th>Invoice / Client</th><th>Issued</th><th>Due date</th><th>Amount</th><th>Status</th><th>Action</th></tr></thead><tbody>'+rows.map(i=>'<tr><td><div class="client">'+esc(i.client)+'</div><div class="small">'+esc(i.number)+'</div></td><td>'+esc(i.issued)+'</td><td>'+esc(i.due)+'</td><td><b>'+money(i.total,i.currency)+'</b></td><td><span class="status '+i.status+'">'+({draft:'Draft',sent:'Sent',paid:'Paid'}[i.status])+'</span></td><td><button data-edit="'+i.id+'">Open</button></td></tr>').join('')+'</tbody></table>';
  document.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>edit(invoices.find(i=>i.id===b.dataset.edit)));
 }
 function show(content,compact=false){$('modal').className='modal'+(compact?' compact':'');$('modal').innerHTML=content;$('overlay').classList.add('active');$('close').onclick=close}
 function close(){$('overlay').classList.remove('active');current=null}
 async function copy(value){try{await navigator.clipboard.writeText(value);toast('Copied to clipboard')}catch{prompt('Copy this link:',value)}}
 function connect(){
  if(!key){toast('Workspace is still opening. Please refresh.',true);return}
  const endpoint=location.origin+'/connect/'+key+'/mcp';
  show('<div class="bar"><div><h2>Connect InvoiceFlow to Claude</h2><p class="sub">Your workspace, directly from your own AI assistant.</p></div><button class="close" id="close" aria-label="Close">×</button></div><label>YOUR REMOTE MCP URL</label><div class="connection-box"><p class="codebox" id="endpoint">'+esc(endpoint)+'</p><p style="margin-top:10px">This link grants access to this workspace. Treat it like a password.</p><button id="copyMcp" class="primary" style="margin-top:12px">Copy MCP URL</button></div><h3>Connect in Claude</h3><ol class="steps"><li>Open <a target="_blank" rel="noopener noreferrer" href="https://claude.ai">Claude</a> → Customize → Connectors.</li><li>Select Add → Custom → Web (or Add custom connector).</li><li>Name it InvoiceFlow, paste the URL above, and select No sign-in if asked. The unique URL already authenticates the workspace.</li><li>Enable the connector and send the prompt below. Approve the tool call.</li><li>Return here and click Refresh. Open the draft, edit it and publish.</li></ol><label>TRY THIS PROMPT</label><div class="codebox" id="prompt">Create a draft invoice in InvoiceFlow from Studio North to Acme Technologies. Website design: 1 × ₹20,000; maintenance: 1 × ₹5,000. Currency INR, tax 0%, due in 15 days. Use create_invoice and tell me the invoice number.</div><button style="margin-top:12px" id="copyPrompt">Copy demo prompt</button><hr><h3>Evaluator access</h3><p class="sub">Share this workspace with your evaluator, or let them open a new one from the home page. Do not share real financial data in the demo.</p><button id="copyWorkspace" style="margin-top:12px">Copy workspace link</button>',true);
  $('copyMcp').onclick=()=>copy(endpoint);$('copyPrompt').onclick=()=>copy($('prompt').textContent);$('copyWorkspace').onclick=share;
 }
 function share(){if(!key)return toast('Workspace is still opening.',true);copy(location.origin+'/#workspace='+key)}
 function itemRow(item={description:'',quantity:1,rate:0}){
  const el=document.createElement('div');el.className='item';
  el.innerHTML='<input class="desc" aria-label="Item description" placeholder="e.g. Website design" maxlength="300" required value="'+esc(item.description)+'"><input class="qty" aria-label="Quantity" type="number" min="0.01" max="100000" step="0.01" required value="'+item.quantity+'"><input class="rate" aria-label="Unit rate" type="number" min="0" max="10000000" step="0.01" required value="'+item.rate+'"><output></output><button type="button" aria-label="Remove item">×</button>';
  el.querySelector('button').onclick=()=>{if($('items').children.length>1){el.remove();calc()}else toast('An invoice needs at least one item.',true)};
  el.querySelectorAll('input').forEach(x=>x.oninput=calc);$('items').append(el);calc();
 }
 function dataFromEditor(){return {issuer:$('issuer').value,client:$('client').value,clientEmail:$('email').value,currency:$('currency').value,issued:$('issued').value,due:$('due').value,tax:Number($('tax').value),notes:$('notes').value,items:[...$('items').children].map(el=>({description:el.querySelector('.desc').value,quantity:Number(el.querySelector('.qty').value),rate:Number(el.querySelector('.rate').value)}))}}
 function calc(){if(!$('items'))return;const currency=$('currency').value;let cents=0;[...$('items').children].forEach(el=>{let a=Math.round(Number(el.querySelector('.qty').value)*Number(el.querySelector('.rate').value)*100);cents+=a;el.querySelector('output').textContent=money(a/100,currency)});const tax=Math.round(cents*Number($('tax').value)/100);$('subtotal').textContent=money(cents/100,currency);$('taxAmount').textContent=money(tax/100,currency);$('total').textContent=money((cents+tax)/100,currency)}
 function edit(i){
  current=i||null;const d=i||{issuer:'',client:'',clientEmail:'',issued:new Date().toISOString().slice(0,10),due:new Date(Date.now()+15*86400000).toISOString().slice(0,10),currency:'INR',tax:0,notes:'',items:[{description:'',quantity:1,rate:0}]};
  show('<div class="bar"><div><h2>'+(i?'Edit invoice':'New invoice')+'</h2><p class="sub">'+(i?esc(i.number)+' · '+i.status.toUpperCase():'Create a draft. Publish only once you are happy with it.')+'</p></div><button class="close" id="close" aria-label="Close">×</button></div><form id="invoiceForm"><div class="two formrow"><div><label for="issuer">Your business name</label><input id="issuer" required maxlength="100" value="'+esc(d.issuer)+'" placeholder="Studio North"></div><div><label for="client">Client name</label><input required id="client" maxlength="150" value="'+esc(d.client)+'" placeholder="Acme Technologies"></div><div><label for="email">Client email (optional)</label><input type="email" id="email" maxlength="160" value="'+esc(d.clientEmail)+'" placeholder="billing@example.com"></div><div><label for="currency">Currency</label><select id="currency">'+currencies.map(x=>'<option '+(x===d.currency?'selected':'')+'>'+x+'</option>').join('')+'</select></div><div><label for="issued">Issue date</label><input required type="date" id="issued" value="'+d.issued+'"></div><div><label for="due">Due date</label><input required type="date" id="due" value="'+d.due+'"></div></div><hr><div class="bar" style="margin-bottom:8px"><h3>Line items</h3><button type="button" id="addItem">+ Add item</button></div><div class="item-label"><span>Description</span><span>Qty</span><span>Rate</span><span style="text-align:right">Amount</span><span></span></div><div id="items"></div><div class="two formrow" style="margin-top:18px"><div><label for="tax">Tax (%)</label><input id="tax" type="number" min="0" max="100" step="0.01" value="'+d.tax+'"></div><div><label for="notes">Notes / payment instructions</label><textarea id="notes" maxlength="1500" placeholder="Payment terms or bank details">'+esc(d.notes)+'</textarea></div></div><div class="amounts"><div class="amountline"><span>Subtotal</span><b id="subtotal"></b></div><div class="amountline"><span>Tax</span><b id="taxAmount"></b></div><div class="amountline total"><span>Total</span><b id="total"></b></div></div><div class="modal-footer"><div class="actions">'+(i?'<button type="button" class="danger" id="delete">Delete</button>':'')+(i?.publicId?'<button type="button" id="copyInvoice">Copy invoice link</button><button type="button" id="viewPublic">View / print</button>':'')+'</div><div class="actions"><button type="submit" id="save" class="primary">'+(i?'Save changes':'Save draft')+'</button>'+(i?'<button type="button" id="publish">'+(i.status==='draft'?'Publish invoice':i.status==='sent'?'Mark paid':'Mark unpaid')+'</button>':'')+(i?.publicId?'<button type="button" id="unpublish">Unpublish</button>':'')+'</div></div></form>');
  d.items.forEach(itemRow);$('tax').oninput=calc;$('currency').onchange=calc;$('addItem').onclick=()=>{if($('items').children.length<30)itemRow();else toast('Maximum 30 items.',true)};
  $('invoiceForm').onsubmit=async e=>{e.preventDefault();await save(false)};
  if(i){$('delete').onclick=async()=>{if(!confirm('Delete this invoice permanently?'))return;try{await api('/api/invoices/'+i.id,'DELETE');close();await load();toast('Invoice deleted')}catch(e){toast(e.message,true)}};$('publish').onclick=async()=>{if(!$('invoiceForm').reportValidity())return;await save(true)}}
  if(i?.publicId){$('copyInvoice').onclick=()=>copy(location.origin+'/invoice/'+i.publicId);$('viewPublic').onclick=()=>open('/invoice/'+i.publicId,'_blank','noopener');$('unpublish').onclick=async()=>{if(!confirm('Unpublish this invoice? Its customer link will stop working.'))return;try{const updated=await api('/api/invoices/'+i.id+'/status','POST',{status:'draft'});await load();edit(updated);toast('Invoice unpublished')}catch(e){toast(e.message,true)}}}
  calc();
 }
 async function save(changeStatus){
  if(requestBusy)return;requestBusy=true;$('save').disabled=true;
  try{
   const previous=current;let i=await api(previous?'/api/invoices/'+previous.id:'/api/invoices',previous?'PATCH':'POST',dataFromEditor());
   if(changeStatus){const status=i.status==='draft'?'sent':i.status==='sent'?'paid':'sent';i=await api('/api/invoices/'+i.id+'/status','POST',{status})}
   await load();edit(i);toast(changeStatus?(i.status==='paid'?'Payment marked as received':i.status==='sent'?'Invoice published / awaiting payment':'Status updated'):'Invoice saved');
  }catch(e){toast(e.message,true)}finally{requestBusy=false;if($('save'))$('save').disabled=false}
 }
 async function sample(){
  if(!key)return toast('Wait for your workspace to load.',true);
  if(!confirm('Add three fictional sample invoices to your workspace?'))return;
  const b=$('sample');b.disabled=true;
  try{
   const samples=[['Acme Technologies','Website development',25000,'draft'],['Studio Creative','Brand identity design',35000,'paid'],['Digital Solutions','Monthly consulting',25000,'sent']];
   for(const s of samples){const i=await api('/api/invoices','POST',{issuer:'Studio North (Demo)',client:s[0],currency:'INR',items:[{description:s[1],quantity:1,rate:s[2]}],notes:'Fictional sample invoice for demonstration only.',tax:0,issued:new Date().toISOString().slice(0,10),due:new Date(Date.now()+15*86400000).toISOString().slice(0,10)});if(s[3]!=='draft')await api('/api/invoices/'+i.id+'/status','POST',{status:s[3]})}
   await load();toast('Sample invoices added');
  }catch(e){toast(e.message,true)}finally{b.disabled=false}
 }
 $('new').onclick=()=>edit();$('connect').onclick=connect;$('connectNav').onclick=connect;$('shareWorkspace').onclick=share;$('refresh').onclick=()=>load(true);$('sample').onclick=sample;$('search').oninput=renderTable;$('filter').onchange=renderTable;$('currencyFilter').onchange=render;
 $('overviewNav').onclick=()=>{$('title').textContent='Overview';$('subtitle').textContent='Manage every invoice, from first draft to payment.';$('overviewNav').classList.add('selected');$('allNav').classList.remove('selected');window.scrollTo(0,0)};
 $('allNav').onclick=()=>{$('title').textContent='Invoices';$('subtitle').textContent='Review, edit, organize and publish your invoices.';$('allNav').classList.add('selected');$('overviewNav').classList.remove('selected');document.querySelector('.card').scrollIntoView({behavior:'smooth',block:'start'})};
 $('overlay').onclick=e=>{if(e.target===$('overlay'))close()};document.addEventListener('keydown',e=>{if(e.key==='Escape')close()});
 load();window.addEventListener('focus',()=>{if(!$('overlay').classList.contains('active')&&key)load()});
}
