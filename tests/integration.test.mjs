import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import vm from 'node:vm';
import worker from '../worker/index.js';

const sql=new DatabaseSync(':memory:');
sql.exec(readFileSync(new URL('../drizzle/0000_initial.sql',import.meta.url),'utf8').replaceAll('--> statement-breakpoint',''));
sql.exec(readFileSync(new URL("../drizzle/0001_changes.sql",import.meta.url),"utf8"));
const DB={prepare(query){const stmt=sql.prepare(query);return{bind(...args){return{async first(){return stmt.get(...args)??null},async all(){return{results:stmt.all(...args)}},async run(){return stmt.run(...args)}}}}}};
const base='https://invoiceflow.example';
async function req(path,{method='GET',key,data}={}){
 return worker.fetch(new Request(base+path,{method,headers:{'Content-Type':'application/json',...(key?{Authorization:'Bearer '+key}:{})},body:data===undefined?undefined:JSON.stringify(data)}),{DB});
}
async function rpc(key,method,params,id=1){
 const r=await req('/connect/'+key+'/mcp',{method:'POST',data:{jsonrpc:'2.0',id,method,params}});assert.equal(r.status,200);const data=await r.json();assert.equal(data.id,id);assert.ok(data.result);return data.result;
}
test('Full assignment workflow: handshake, create via MCP, edit, publish, payment and isolation',async()=>{
 const page=await req('/');assert.equal(page.status,200);const markup=await page.text();assert.match(markup,/InvoiceFlow/);const js=markup.match(/<script>([\s\S]+)<\/script>/)[1];new vm.Script(js);
 const workspace=await req('/api/workspaces',{method:'POST',data:{}});assert.equal(workspace.status,201);const {key}=await workspace.json();
 const {key:other}=await (await req('/api/workspaces',{method:'POST',data:{}})).json();
 const init=await rpc(key,'initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'test',version:'1'}});assert.equal(init.protocolVersion,'2025-06-18');
 const notification=await req('/connect/'+key+'/mcp',{method:'POST',data:{jsonrpc:'2.0',method:'notifications/initialized'}});assert.equal(notification.status,202);
 const toolList=await rpc(key,'tools/list',{});assert.equal(toolList.tools.length,7);
 const args={issuer:'Studio North',client:'Acme Technologies',currency:'INR',issued:'2026-12-13',due:'2026-12-28',tax:0,items:[{description:'Website design',quantity:1,rate:20000},{description:'Maintenance',quantity:1,rate:5000}]};
 const created=await rpc(key,'tools/call',{name:'create_invoice',arguments:args});
 const invoice=JSON.parse(created.content[0].text);assert.equal(invoice.total,25000);assert.equal(invoice.status,'draft');assert.equal(invoice.publicId,null);
 const list=await (await req('/api/invoices',{key})).json();assert.equal(list.invoices.length,1);assert.equal(list.invoices[0].id,invoice.id);
 assert.equal((await req('/api/invoices/'+invoice.id,{key:other})).status,404);
 assert.equal((await req('/api/invoices',{key:'bad'})).status,401);
 const edited=await (await req('/api/invoices/'+invoice.id,{method:'PATCH',key,data:{items:[args.items[0],{...args.items[1],rate:7000}]}})).json();assert.equal(edited.total,27000);
 const publish=await (await req('/api/invoices/'+invoice.id+'/status',{method:'POST',key,data:{status:'sent'}})).json();assert.ok(publish.publicId);const publicPath='/invoice/'+publish.publicId;
 const served=await req(publicPath);assert.equal(served.status,200);assert.match(await served.text(),/27,000/);
 const paid=await (await req('/api/invoices/'+invoice.id+'/status',{method:'POST',key,data:{status:'paid'}})).json();assert.equal(paid.publicId,publish.publicId);
 const money=await rpc(key,'tools/call',{name:'get_payment_summary',arguments:{}});assert.equal(JSON.parse(money.content[0].text).byCurrency.INR.received,27000);
 const invalid=await rpc(key,'tools/call',{name:'create_invoice',arguments:{...args,items:[{description:'Invalid',quantity:1,rate:-100}]}});assert.equal(invalid.isError,true);
 const update=await rpc(key,'tools/call',{name:'update_invoice',arguments:{id:invoice.id,notes:'Updated by MCP'}});assert.equal(JSON.parse(update.content[0].text).notes,'Updated by MCP');
 const unpublish=await req('/api/invoices/'+invoice.id+'/status',{method:'POST',key,data:{status:'draft'}});assert.equal(unpublish.status,200);assert.equal((await req(publicPath)).status,404);
 assert.equal((await req('/api/invoices/'+invoice.id,{method:'DELETE',key})).status,200);
 assert.equal((await (await req('/api/invoices',{key})).json()).invoices.length,0);
});

test('Claude proposal, scoped review, final decision and single invoice',async()=>{
 const make=async()=> (await (await req('/api/workspaces',{method:'POST'})).json()).key;
 const key=await make(),other=await make();
 const args={issuer:'North',client:'Nova',currency:'INR',scope:'Website',extra:'Dashboard <script>',fee:8000,days:3};
 const draft=async()=>JSON.parse((await rpc(key,'tools/call',{name:'create_change_order',arguments:args})).content[0].text);
 const post=(o,action,data={},owner=key)=>req('/api/changes/'+o.id+'/'+action,{method:'POST',key:owner,data});
 const decide=(o,decision)=>worker.fetch(new Request(base+o.link,{method:'POST',body:new URLSearchParams({name:'Sam',decision})}),{DB});
 const a=await draft();
 assert.equal(a.status,'draft');
 assert.equal((await post(a,'share',a,other)).status,404);
 const b=await (await post(a,'save',{...a,fee:9000})).json();
 assert.equal((await post(a,'share',a)).status,409);
 const c=await (await post(b,'share',b)).json();
 assert.equal(c.status,'pending');
 assert.equal((await post(c,'save',c)).status,409);
 const page=await (await req(c.link)).text();
 assert.match(page,/Dashboard &lt;script&gt;/);assert.ok(!page.includes(key));
 assert.equal((await post(c,'convert')).status,409);
 assert.equal((await decide(c,'approved')).status,303);
 await decide(c,'declined');
 const bills=await Promise.all([1,2].map(async()=> (await post(c,'convert')).json()));
 assert.equal(bills[0].total,9000);assert.equal(bills[0].id,bills[1].id);
 assert.equal((await req('/api/invoices/'+c.id,{method:'DELETE',key})).status,409);
 const d=await draft(),e=await (await post(d,'share',d)).json();
 await decide(e,'declined');assert.equal((await post(e,'convert')).status,409);
 const list=JSON.parse((await rpc(key,'tools/call',{name:'list_change_orders',arguments:{}})).content[0].text);
 assert.deepEqual(list.map(x=>x.status).sort(),['declined','invoiced']);
 assert.equal((await (await req('/api/invoices',{key})).json()).invoices.length,1);
 assert.equal((await (await req('/api/invoices',{key:other})).json()).changes.length,0);
});
