import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, mkdirSync} from 'node:fs';
import worker from '../worker/index.js';
mkdirSync('.local',{recursive:true});
const sql=new DatabaseSync('.local/invoiceflow.sqlite');
if(!sql.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='workspaces'").get())sql.exec(readFileSync(new URL('../drizzle/0000_initial.sql',import.meta.url),'utf8'));
sql.exec(readFileSync(new URL("../drizzle/0001_changes.sql",import.meta.url),"utf8"));
const DB={prepare(query){const stmt=sql.prepare(query);return{bind(...args){return{async first(){return stmt.get(...args)??null},async all(){return{results:stmt.all(...args)}},async run(){return stmt.run(...args)}}}}}};
const port=Number(process.env.PORT||3000);
http.createServer(async (req,res)=>{
 try{
  const chunks=[];for await(const c of req)chunks.push(c);
  const body=Buffer.concat(chunks);const headers=new Headers();for(const [k,v] of Object.entries(req.headers))if(v)headers.set(k,Array.isArray(v)?v.join(','):v);
  const request=new Request('http://'+(req.headers.host||'localhost:'+port)+req.url,{method:req.method,headers,...(body.length?{body}:{} )});
  const result=await worker.fetch(request,{DB});res.writeHead(result.status,Object.fromEntries(result.headers));res.end(Buffer.from(await result.arrayBuffer()));
 }catch(e){res.writeHead(500);res.end('Local server error')}
}).listen(port,'0.0.0.0',()=>console.log('InvoiceFlow running at http://localhost:'+port));
