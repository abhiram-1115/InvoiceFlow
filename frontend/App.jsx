import React,{useState,useEffect,useCallback,useRef,useMemo} from 'react';
import {createRoot} from 'react-dom/client';
import {LayoutDashboard,Files,Plug,Plus,RefreshCw,Search,ChevronDown,ChevronRight,Check,CheckCircle2,Clock,Wallet,FileText,ReceiptText,ExternalLink,Copy,Link2,X,Trash2,SquarePen,Menu,PanelLeftClose,ArrowUpRight,ShieldCheck,Info,AlertCircle,Sparkles,CircleHelp,CalendarDays,Globe,ArrowDownUp,LoaderCircle,Banknote} from 'lucide-react';

const currencies=['INR','USD','EUR','GBP','AUD','CAD','SGD','AED'];
const statusNames={draft:'Draft',sent:'Sent',paid:'Paid'};
const fmt=(value,currency='INR')=>new Intl.NumberFormat(currency==='INR'?'en-IN':'en-US',{style:'currency',currency,minimumFractionDigits:0,maximumFractionDigits:2}).format(value||0);
const dateFmt=(v)=>v?new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(v+'T00:00:00Z')):'—';
const today=()=>new Date().toISOString().slice(0,10);
const afterDays=(n)=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
const DEMO_PROMPT='Create a draft invoice in InvoiceFlow from Studio North to Nova Digital. Website development: 1 × ₹20,000; monthly maintenance: 1 × ₹5,000. Currency INR, tax 0%, due in 15 days. Use create_invoice and tell me the invoice number.';
const emptyItem=()=>({description:'',quantity:1,rate:''});
const initialInvoice=()=>({issuer:'',client:'',clientEmail:'',currency:'INR',issued:today(),due:afterDays(15),tax:0,notes:'',items:[emptyItem()]});
function workspaceKey(){
  const fragment=new URLSearchParams(location.hash.slice(1)).get('workspace');
  if(fragment&&/^[0-9a-f]{48}$/.test(fragment)){
    localStorage.setItem('invoiceflow.key',fragment);
    history.replaceState(null,'',location.pathname);
  }
  return localStorage.getItem('invoiceflow.key')||'';
}
const initialKey=workspaceKey();
async function api(key,path,method='GET',data) {
  const response=await fetch(path,{method,headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},...(data===undefined?{}:{body:JSON.stringify(data)})});
  const result=await response.json().catch(()=>({}));
  if(!response.ok){const error=new Error(result.error||'Something went wrong. Please try again.');error.status=response.status;throw error;}
  return result;
}
function Brand({small=false}){
  return <div className={'brand '+(small?'brand-small':'')}><span className="brand-icon"><ReceiptText size={21} strokeWidth={2.25}/></span><span>Invoice<span className="brand-accent">Flow</span></span></div>;
}
function Button({children,icon:Icon,variant='secondary',className='',type='button',...props}){
 return <button type={type} className={'btn btn-'+variant+' '+className} {...props}>{Icon&&<Icon size={17} strokeWidth={2}/>}<span>{children}</span></button>;
}
function IconButton({icon:Icon,label,...props}){return <button type="button" className="icon-button" aria-label={label} title={label} {...props}><Icon size={19}/></button>}
function Status({status}){return <span className={'status-chip '+status}><span className="status-dot"/>{statusNames[status]||status}</span>}
function Initials({name}){let i=name.trim().split(/\s+/).slice(0,2).map(s=>s[0]?.toUpperCase()||'').join('');let color=[...name].reduce((sum,c)=>sum+c.charCodeAt(0),0)%5;return <span className={'avatar avatar-'+color}>{i||'?'}</span>}
function Amount({value,currency}){return <span className="amount-swap" key={value+'-'+currency}>{fmt(value,currency)}</span>}
function Metric({label,value,currency,icon:Icon,theme,detail,delay}){
 return <article className="metric enter" style={{animationDelay:delay+'ms'}}><div className="metric-top"><span>{label}</span><span className={'metric-icon '+theme}><Icon size={19}/></span></div><div className={'metric-number '+(theme==='green'?'green-ink':'')}><Amount value={value} currency={currency}/></div><p>{detail}</p></article>
}
function Modal({children,title,subtitle,onClose,className='',footer,side=false,busy=false}){
  const dialog=useRef(null);
  const handlers=useRef({onClose,busy}); handlers.current={onClose,busy};
  useEffect(()=>{
   const prior=document.activeElement;
   let old=document.body.style.overflow;document.body.style.overflow='hidden';
   const frame=requestAnimationFrame(()=>dialog.current?.focus());
   function keydown(e){
     if(document.querySelector('.confirm-overlay'))return;
     if(e.key==='Escape'&&!handlers.current.busy){e.preventDefault();handlers.current.onClose();}
     if(e.key==='Tab'&&dialog.current){const items=Array.from(dialog.current.querySelectorAll('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')).filter(n=>n.getClientRects().length);if(!items.length)return;if(e.shiftKey&&(document.activeElement===items[0]||document.activeElement===dialog.current)){e.preventDefault();items.at(-1).focus()}else if(!e.shiftKey&&document.activeElement===items.at(-1)){e.preventDefault();items[0].focus()}}
   }
   document.addEventListener('keydown',keydown);
   return()=>{cancelAnimationFrame(frame);document.body.style.overflow=old;document.removeEventListener('keydown',keydown);prior?.focus?.()};
  },[]);
  return <div className={'modal-overlay '+(side?'side-overlay':'')} onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)onClose()}}>
   <section className={'modal-panel '+(side?'drawer ':'')+className} ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}>
    <header className="modal-header"><div><h2>{title}</h2>{subtitle&&<p>{subtitle}</p>}</div><IconButton icon={X} label="Close" onClick={onClose} disabled={busy}/></header>
    <div className="modal-body">{children}</div>{footer&&<footer className="modal-footer">{footer}</footer>}
   </section>
  </div>
}
function ConnectPanel({keyValue,copy,onClose}){
 const endpoint=location.origin+'/connect/'+keyValue+'/mcp';
 const workspace=location.origin+'/#workspace='+keyValue;
 return <Modal title="Connect Claude" subtitle="Set up your personal InvoiceFlow connector." onClose={onClose} className="connect-modal">
  <div className="connect-intro"><span className="connection-symbol"><Plug size={25}/></span><div><h3>InvoiceFlow + Claude</h3><p>Turn a conversation into a real invoice. Your data stays in this workspace.</p></div></div>
  <div className="section-label">Remote MCP server URL</div>
  <div className="code-panel"><code>{endpoint}</code><Button icon={Copy} onClick={()=>copy(endpoint,'MCP URL copied')} variant="primary">Copy MCP URL</Button></div>
  <p className="security-note"><ShieldCheck size={16}/> Keep this link private. It grants access to your workspace.</p>
  <h3 className="connect-heading">Connect in 3 steps</h3>
  <ol className="step-list"><li><span>1</span><div><strong>Open Claude</strong><p>Go to <a href="https://claude.ai/" target="_blank" rel="noopener noreferrer">claude.ai <ExternalLink size={13}/></a> and select Customize → Connectors.</p></div></li><li><span>2</span><div><strong>Add a custom connector</strong><p>Name it InvoiceFlow, paste your MCP URL, and select No sign in if prompted.</p></div></li><li><span>3</span><div><strong>Enable and try a prompt</strong><p>Use the prompt below. Approve the tool call, then return here. Refresh Change orders or Invoices to see your draft.</p></div></li></ol>
  <div className="prompt-card"><div className="row-between"><h3>Change order prompt</h3><IconButton icon={Copy} label="Copy change prompt" onClick={()=>copy(changePrompt)}/></div><p>{changePrompt}</p></div><div className="prompt-card"><div className="row-between"><h3>Invoice prompt</h3><IconButton icon={Copy} label="Copy example prompt" onClick={()=>copy(DEMO_PROMPT,'Example prompt copied')}/></div><p>{DEMO_PROMPT}</p></div>
  <div className="share-box"><div><strong>Share your demo workspace</strong><p>Let a reviewer open this same workspace.</p></div><Button icon={Link2} onClick={()=>copy(workspace,'Workspace link copied')}>Copy link</Button></div>
 </Modal>
}
function Editor({linked,invoice,keyValue,toast,onSaved,onRemove,onClose,copy}){
 const [form,setForm]=useState(()=>invoice?{...invoice,items:invoice.items.map(x=>({...x}))}:initialInvoice());
 const [record,setRecord]=useState(invoice||null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [confirm,setConfirm]=useState('');
 const formRef=useRef(null);
 const [dirty,setDirty]=useState(false);
 useEffect(()=>{if(!confirm)return;const prior=document.activeElement;const panel=document.querySelector('.confirm-panel');const buttons=panel?.querySelectorAll('button');buttons?.[0]?.focus();const keydown=e=>{if(e.key==='Escape'&&!busy)setConfirm('');if(e.key==='Tab'&&buttons?.length){if(e.shiftKey&&document.activeElement===buttons[0]){e.preventDefault();buttons[buttons.length-1].focus()}else if(!e.shiftKey&&document.activeElement===buttons[buttons.length-1]){e.preventDefault();buttons[0].focus()}}};document.addEventListener('keydown',keydown);return()=>{document.removeEventListener('keydown',keydown);prior?.focus?.()}},[confirm,busy]);
 const change=(name,value)=>{setForm(f=>({...f,[name]:value}));setDirty(true)};
 const setItem=(idx,k,v)=>{setForm(f=>({...f,items:f.items.map((x,i)=>i===idx?{...x,[k]:v}:x)}));setDirty(true)};
 const add=()=>{if(form.items.length>=30)return toast('Maximum 30 line items',true);change('items',[...form.items,emptyItem()])};
 const delItem=(idx)=>{if(form.items.length===1)return;change('items',form.items.filter((_,i)=>i!==idx))};
 const cents=form.items.reduce((s,i)=>s+Math.round((Number(i.quantity)||0)*(Number(i.rate)||0)*100),0);
 const taxCents=Math.round(cents*(Number(form.tax)||0)/100);
 const total=(cents+taxCents)/100;
 const canClose=useCallback(()=>{if(!busy){if(dirty)setConfirm('close');else onClose()}},[busy,dirty,onClose]);
 const payload=()=>({issuer:form.issuer,client:form.client,clientEmail:form.clientEmail,currency:form.currency,issued:form.issued,due:form.due,tax:Number(form.tax)||0,notes:form.notes,items:form.items.map(i=>({description:i.description,quantity:Number(i.quantity),rate:Number(i.rate)}))});
 async function save(target){
  if(busy)return;
  if(!formRef.current?.reportValidity())return;
  if(form.due<form.issued){setError('Due date cannot be earlier than issue date.');return}
  setBusy(true);setError('');
  try{
   let res=record? await api(keyValue,'/api/invoices/'+record.id,'PATCH',payload()):await api(keyValue,'/api/invoices','POST',payload());
   setRecord(res);await onSaved(res);
   if(target)res=await api(keyValue,'/api/invoices/'+res.id+'/status','POST',{status:target});
   setRecord(res);setForm({...res,items:res.items.map(x=>({...x}))});setDirty(false);if(target)await onSaved(res);
   toast(target==='sent'?'Invoice published':target==='paid'?'Invoice marked paid':target==='draft'?'Invoice unpublished':'Invoice saved');
  }catch(e){setError(e.message);toast(e.message,true)}finally{setBusy(false)}
 }
 async function remove(){
  if(!record||busy)return;
  setBusy(true);try{await api(keyValue,'/api/invoices/'+record.id,'DELETE');await onRemove(record.id);toast('Invoice deleted');onClose()}catch(e){setError(e.message);toast(e.message,true);setConfirm('')}finally{setBusy(false)}
 }
 const editField=(label,name,opts={})=><label className="field"><span>{label}</span><input {...opts} value={form[name]??''} onChange={e=>change(name,e.target.value)} /></label>;
 const publicUrl=record?.publicId?location.origin+'/invoice/'+record.publicId:null;
 return <>
 <Modal title={record?'Edit invoice':'New invoice'} subtitle={record?record.number:'Create a draft or publish when you’re ready.'} onClose={canClose} side busy={busy} footer={<>
  <div className="footer-total"><span>Invoice total</span><strong>{fmt(total,form.currency)}</strong></div>
  <div className="footer-actions"><Button disabled={busy} onClick={()=>save()} icon={busy?LoaderCircle:Check} variant={record?.status==='draft'||!record?'secondary':'primary'} className={busy?'spinning':''}>Save {record?'changes':'draft'}</Button>
   {(!record||record.status==='draft')&&<Button disabled={busy} onClick={()=>save('sent')} icon={Globe} variant="primary">Publish invoice</Button>}
   {record?.status==='sent'&&<Button disabled={busy} onClick={()=>save('paid')} icon={CheckCircle2}>Mark paid</Button>}
  </div>
 </>}>
  {record&&<div className="record-toolbar"><Status status={record.status}/><div className="row-actions">{publicUrl&&<><Button icon={ExternalLink} onClick={()=>window.open(publicUrl,'_blank','noopener,noreferrer')}>View / print</Button><Button icon={Copy} onClick={()=>copy(publicUrl,'Invoice link copied')}>Copy link</Button></>}{record.status!=='draft'&&<Button onClick={()=>setConfirm('unpublish')}>Unpublish</Button>}{!linked&&<IconButton icon={Trash2} label="Delete invoice" onClick={()=>setConfirm('delete')}/>}</div></div>}
  {error&&<div className="error-banner" role="alert"><AlertCircle size={18}/>{error}</div>}
  {linked&&<div className="published-note">Based on approved work. Invoice edits do not change the original approval.</div>}
  {publicUrl&&<div className="published-note"><CheckCircle2 size={18}/><span>This invoice has a live, read-only link you can share with your client.</span></div>}
  <form ref={formRef} onSubmit={e=>{e.preventDefault();save()}}>
   <section className="form-section"><h3><span className="form-section-icon"><FileText size={17}/></span>Invoice details</h3>
    <div className="form-grid">
     {editField('Your business name','issuer',{required:true,maxLength:100,placeholder:'e.g. Studio North'})}
     {editField('Client name','client',{required:true,maxLength:150,placeholder:'e.g. Nova Digital'})}
     {editField('Client email (optional)','clientEmail',{type:'email',maxLength:160,placeholder:'billing@example.com'})}
     <label className="field"><span>Currency</span><div className="select-wrap"><select value={form.currency} onChange={e=>change('currency',e.target.value)}>{currencies.map(c=><option key={c}>{c}</option>)}</select><ChevronDown size={15}/></div></label>
     {editField('Issue date','issued',{type:'date',required:true})}
     {editField('Due date','due',{type:'date',required:true,min:form.issued})}
    </div>
   </section>
   <section className="form-section"><div className="row-between"><h3><span className="form-section-icon"><ReceiptText size={17}/></span>Line items</h3><Button icon={Plus} onClick={add} type="button">Add item</Button></div>
    <div className="item-grid item-labels"><span>Description</span><span>Qty</span><span>Rate</span><span>Amount</span><span/></div>
    {form.items.map((x,i)=><div key={i} className="item-grid line-item"><input aria-label={'Item '+(i+1)+' description'} maxLength={300} required value={x.description} placeholder="Service or product" onChange={e=>setItem(i,'description',e.target.value)}/><input aria-label={'Item '+(i+1)+' quantity'} type="number" min=".01" max="100000" step=".01" required value={x.quantity} onChange={e=>setItem(i,'quantity',e.target.value)}/><input aria-label={'Item '+(i+1)+' rate'} type="number" min="0" max="10000000" step=".01" required value={x.rate} placeholder="0" onChange={e=>setItem(i,'rate',e.target.value)}/><strong>{fmt((Number(x.quantity)||0)*(Number(x.rate)||0),form.currency)}</strong><IconButton icon={Trash2} label={'Remove item '+(i+1)} disabled={form.items.length===1} onClick={()=>delItem(i)}/></div>)}
    <div className="totals-box"><div><span>Subtotal</span><strong>{fmt(cents/100,form.currency)}</strong></div><div><label className="tax-entry">Tax <input aria-label="Tax percentage" type="number" min="0" max="100" step=".01" value={form.tax} onChange={e=>change('tax',e.target.value)}/><span>%</span></label><strong>{fmt(taxCents/100,form.currency)}</strong></div><div className="total-line"><strong>Total</strong><strong>{fmt(total,form.currency)}</strong></div></div>
   </section>
   <section className="form-section no-border"><h3><span className="form-section-icon"><Info size={17}/></span>Notes</h3><label className="field"><span>Notes / payment instructions (optional)</span><textarea value={form.notes} maxLength={1500} placeholder="Payment terms or bank details" onChange={e=>change('notes',e.target.value)} rows={3}/></label></section>
  </form>
 </Modal>
 {confirm&&<div className="confirm-overlay"><div className="confirm-panel" role="alertdialog" aria-label={confirm==='delete'?'Delete invoice?':confirm==='close'?'Discard unsaved changes?':'Unpublish invoice?'}><div className={'confirm-icon '+(confirm==='delete'?'danger':'')}><AlertCircle size={24}/></div><h3>{confirm==='delete'?'Delete this invoice?':confirm==='close'?'Discard unsaved changes?':'Unpublish this invoice?'}</h3><p>{confirm==='delete'?'This permanently removes the invoice and disables any public link.':confirm==='close'?'Your unsaved changes will be lost.':'Its public link will stop working and the invoice will return to draft.'}</p><div className="confirm-actions"><Button onClick={()=>setConfirm('')} disabled={busy}>Cancel</Button><Button variant={confirm==='delete'?'danger':'primary'} disabled={busy} onClick={()=>{if(confirm==='delete')remove();else if(confirm==='close')onClose();else {setConfirm('');save('draft')}}}>{confirm==='delete'?'Delete invoice':confirm==='close'?'Discard changes':'Unpublish'}</Button></div></div></div>}
 </>
}
const changePrompt='Studio North agreed to build a five-page website for Nova Digital for ₹50,000. The client now wants an analytics dashboard for ₹8,000 and 3 extra days. Compare the request with the agreement and use create_change_order for the additional work only, in INR.';
function Proposal({item,keyValue,load,toast,close}){
 const [f,set]=useState(item||{issuer:'',client:'',currency:'INR',scope:'',extra:'',fee:'',days:0});
 const [busy,wait]=useState(false),[error,warn]=useState('');
 function field(label,name,max,numeric=false){
  const props={required:true,value:f[name],onChange:e=>set({...f,[name]:e.target.value}),maxLength:max};
  return <label className="field"><span>{label}</span>{max>150?<textarea {...props} rows="3"/>:<input {...props} type={numeric?'number':'text'} min={name==='fee'?0.01:0} step={name==='fee'?0.01:1} max={numeric?max:undefined}/>}</label>
 }
 async function submit(e){
  e.preventDefault();if(busy)return;
  const share=e.nativeEvent.submitter?.value==='share';
  if(share&&!window.confirm('Lock the scope, fee and timeline and create a private client link?'))return;
  wait(true);warn('');
  try{
   const data={...f,fee:Number(f.fee),days:Number(f.days)};
   const route=f.id?'/api/changes/'+f.id+'/'+(share?'share':'save'):'/api/changes';
   await api(keyValue,route,'POST',data);await load({silent:true});
   toast(share?'Ready to share. Copy the client link.':'Change order saved');close();
  }catch(err){warn(err.message)}finally{wait(false)}
 }
 return <Modal side busy={busy} title={item?'Review change order':'New change order'} subtitle="Quote only the work beyond the original agreement." onClose={close}
 footer={<div className="footer-actions"><Button type="submit" form="proposal" disabled={busy} variant={item?'secondary':'primary'}>Save draft</Button>{item&&<Button type="submit" form="proposal" value="share" variant="primary" disabled={busy}>Create client link</Button>}</div>}>
 <form id="proposal" className="proposal" onSubmit={submit}>
 {error&&<div role="alert" className="error-banner">{error}</div>}
 <div className="form-grid">{field('Your business','issuer',100)}{field('Client','client',150)}</div>
 {field('Original agreement','scope',1000)}{field('Additional work','extra',300)}
 <div className="form-grid">{field('Extra fee','fee',10000000,true)}
 <label className="field">Currency<div className="select-wrap"><select value={f.currency} onChange={e=>set({...f,currency:e.target.value})}>{currencies.map(c=><option key={c}>{c}</option>)}</select><ChevronDown size={16}/></div></label>
 {field('Extra calendar days','days',365,true)}</div>
 <p>Save a draft first. Creating a client link locks these terms. Only share the link with the intended reviewer.</p>
 </form></Modal>
}
function Changes({items,edit,convert,copy,busy,loading,connect}){
 const [filter,select]=useState('all');
 const visible=items.filter(o=>filter==='all'||filter===o.status);
 return <section className="changes enter">
 <div className="change-tabs">{['all','draft','pending','approved','declined','invoiced'].map(s=><button key={s} aria-pressed={filter===s} onClick={()=>select(s)}>{s} · {s==='all'?items.length:items.filter(o=>o.status===s).length}</button>)}</div>
 {!visible.length&&<div className="invoice-card empty-state"><span className="empty-icon"><FileText size={28}/></span><h3>{loading?'Loading…':items.length?'No matching orders':'Get approval for extra work'}</h3>{!items.length&&!loading&&<><p>Ask Claude to compare a client request with the agreed scope, or draft the change yourself.</p><Button onClick={connect} icon={Plug}>Connect Claude</Button></>}</div>}
 {visible.map(o=><article className="change-row" key={o.id}>
 <div className="change-line"><div className="client-cell"><Initials name={o.client}/><div><strong>{o.client}</strong><small>{o.issuer} · CO-{o.id.slice(0,8)}</small></div></div><Status status={o.status}/></div>
 <div className="change-line"><div><h3>{o.extra}</h3><p>{o.days} extra calendar days</p></div><strong className="fee">{fmt(o.fee,o.currency)}</strong></div>
 <details><summary>Agreement &amp; history</summary><p>{o.scope}</p>
 {[[o.created,'Draft created'],[o.shared,'Terms locked for review'],[o.decided,o.decision+' by '+o.reviewer],[o.converted,'Created '+o.number]].map(([at,label])=>at&&<p key={label}>{new Date(at).toLocaleString()} · {label}</p>)}</details>
 <div className="change-line">
 {o.status==='draft'&&<Button onClick={()=>edit(o)} icon={SquarePen}>Review &amp; share</Button>}
 {o.link&&<><Button variant="primary" onClick={()=>copy(location.origin+o.link,'Client link copied')} icon={Copy}>Copy client link</Button><a href={o.link} target="_blank" rel="noreferrer">View proposal</a></>}
 {o.decision&&<p>{o.decision==='approved'?'Approved':'Declined'} by {o.reviewer}</p>}
 {(o.status==='approved'||o.number)&&<Button disabled={busy} variant="primary" onClick={()=>convert(o)}>{o.number?'Open '+o.number:'Create invoice'}</Button>}
 </div></article>)}
 </section>
}

function App(){
 const [changes,setChanges]=useState([]),[proposal,edit]=useState(null),[working,work]=useState(false);
 async function convert(o){
  work(true);
  try{
   const invoice=await api(keyValue,'/api/changes/'+o.id+'/convert','POST',{});
   await onSaved(invoice);setEditor({invoice});
  }catch(err){toast(err.message,true)}finally{work(false)}
 }

 const [keyValue,setKeyValue]=useState(initialKey), keyRef=useRef(initialKey);
 const [invoices,setInvoices]=useState([]);
 const [loading,setLoading]=useState(true),[refreshing,setRefreshing]=useState(false),[error,setError]=useState(''),[invalidWorkspace,setInvalidWorkspace]=useState(false);
 const [currency,setCurrency]=useState('INR'),[status,setStatus]=useState('all'),[query,setQuery]=useState(''),[sort,setSort]=useState('newest');
 const [view,setView]=useState('overview'),[mobileNav,setMobileNav]=useState(false);
 const [editor,setEditor]=useState(null),[connect,setConnect]=useState(false),[toastData,setToast]=useState(null),[samplesBusy,setSamplesBusy]=useState(false);
 const loadLock=useRef(false),toastTimeout=useRef(null);
 const toast=useCallback((message,isError=false)=>{clearTimeout(toastTimeout.current);setToast({message,isError});toastTimeout.current=setTimeout(()=>setToast(null),3800)},[]);
 const load=useCallback(async({silent=false,announce=false}={})=>{
  if(loadLock.current)return;loadLock.current=true;if(!silent)setRefreshing(true);
  try{
   if(!keyRef.current){const result=await api('','/api/workspaces','POST',{});keyRef.current=result.key;localStorage.setItem('invoiceflow.key',result.key);setKeyValue(result.key)}
   const result=await api(keyRef.current,'/api/invoices');
   setInvoices(result.invoices);setChanges(result.changes||[]);setError('');setInvalidWorkspace(false);
   if(announce)toast('Workspace refreshed');
  }catch(e){setError(e.message);setInvalidWorkspace(e.status===401);if(announce)toast(e.message,true)}
  finally{setLoading(false);setRefreshing(false);loadLock.current=false}
 },[toast]);
 useEffect(()=>{load();const onFocus=()=>{if(!document.hidden)load({silent:true})};window.addEventListener('focus',onFocus);document.addEventListener('visibilitychange',onFocus);const timer=setInterval(()=>{if(!document.hidden)load({silent:true})},18000);return()=>{clearInterval(timer);window.removeEventListener('focus',onFocus);document.removeEventListener('visibilitychange',onFocus);clearTimeout(toastTimeout.current)}},[load]);
 async function startNewWorkspace(){if(!window.confirm('Start a new workspace? Your previous workspace will not be deleted, but this browser will switch to the new one.'))return;keyRef.current='';setKeyValue('');localStorage.removeItem('invoiceflow.key');setInvoices([]);setChanges([]);setLoading(true);await load({announce:true});}
 const copy=useCallback(async(value,message='Copied to clipboard')=>{try{await navigator.clipboard.writeText(value);toast(message)}catch{const el=document.createElement('textarea');el.value=value;el.style.position='fixed';el.style.opacity=0;document.body.appendChild(el);el.select();const ok=document.execCommand('copy');el.remove();if(ok)toast(message);else toast('Copy unavailable. Select and copy the link manually.',true)}},[toast]);
 const closeEditor=useCallback(()=>setEditor(null),[]);
 const closeConnect=useCallback(()=>setConnect(false),[]);
 const sameCurrency=invoices.filter(i=>i.currency===currency);
 const totals=sameCurrency.reduce((s,i)=>{const c=Math.round(i.total*100);if(i.status==='draft')s.draft+=c;else {s.invoiced+=c;s[i.status==='paid'?'received':'outstanding']+=c;}return s},{invoiced:0,received:0,outstanding:0,draft:0});for(const k of Object.keys(totals))totals[k]/=100;
 const counts={all:sameCurrency.length,draft:sameCurrency.filter(i=>i.status==='draft').length,sent:sameCurrency.filter(i=>i.status==='sent').length,paid:sameCurrency.filter(i=>i.status==='paid').length};
 const rows=useMemo(()=>sameCurrency.filter(i=>(status==='all'||i.status===status)&&(!query.trim()||[i.client,i.number,i.issuer].some(x=>x.toLowerCase().includes(query.trim().toLowerCase())))).sort((a,b)=>sort==='amount'?b.total-a.total:sort==='due'?a.due.localeCompare(b.due):b.createdAt.localeCompare(a.createdAt)),[invoices,currency,status,query,sort]);
 const progress=totals.invoiced?Math.round(totals.received/totals.invoiced*100):0;
 const currencyOptions=[...new Set(['INR',...invoices.map(i=>i.currency),currency])];
 function navigate(next){setView(next);setMobileNav(false);setStatus('all');setQuery('');window.scrollTo({top:0,behavior:'smooth'})}
 const share=()=>keyValue&&!invalidWorkspace?copy(location.origin+'/#workspace='+keyValue,'Workspace link copied'):toast('Workspace is still loading',true);
 const openConnect=()=>keyValue&&!invalidWorkspace?setConnect(true):toast('Open a valid workspace first',true);
 async function onSaved(res){setInvoices(prev=>[res,...prev.filter(i=>i.id!==res.id)]);setCurrency(res.currency);await load({silent:true})}
 async function onRemove(id){setInvoices(prev=>prev.filter(i=>i.id!==id));await load({silent:true})}
 async function addSamples(){
  if(samplesBusy||!keyValue||!window.confirm('Add three fictional sample invoices to this workspace?'))return;
  setSamplesBusy(true);
  try{for(const [client,description,rate,st] of [['Acme Technologies','Website development',25000,'draft'],['Studio Creative','Brand identity design',35000,'paid'],['Digital Solutions','Monthly consulting',25000,'sent']]){const i=await api(keyValue,'/api/invoices','POST',{issuer:'Studio North (Demo)',client,currency:'INR',notes:'Fictional sample invoice for demonstration only.',tax:0,issued:today(),due:afterDays(15),items:[{description,quantity:1,rate}]});if(st!=='draft')await api(keyValue,'/api/invoices/'+i.id+'/status','POST',{status:st})}await load({silent:true});toast('Sample invoices added');setCurrency('INR')}catch(e){toast(e.message,true)}finally{setSamplesBusy(false)}
 }
 return <div className="app-shell">
  {mobileNav&&<div className="mobile-shade" onClick={()=>setMobileNav(false)}/>}
  <aside className={'sidebar '+(mobileNav?'mobile-open':'')}><Brand/><div className="sidebar-caption">WORKSPACE</div><nav aria-label="Main navigation">
   <button className={'nav-link '+(view==='overview'?'active':'')} onClick={()=>navigate('overview')}><LayoutDashboard size={20}/>Overview</button>
   <button className={'nav-link '+(view==='invoices'?'active':'')} onClick={()=>navigate('invoices')}><Files size={20}/>Invoices <span className="nav-count">{invoices.length}</span></button>
   <button className={'nav-link '+(view==='changes'?'active':'')} onClick={()=>navigate('changes')}><FileText size={20}/>Change orders <span className="nav-count">{changes.length}</span></button>
   <button className="nav-link" onClick={openConnect}><Plug size={20}/>Connect Claude <ChevronRight className="nav-arrow" size={16}/></button>
  </nav><div className="sidebar-bottom"><div className="private-card"><div className="private-title"><ShieldCheck size={18}/><strong>Private workspace</strong></div><p>Share access only with trusted people.</p><button onClick={share} className="workspace-copy"><Copy size={15}/> Copy workspace link</button></div><div className="sidebar-footer"><span className="workspace-avatar">IF</span><div><strong>InvoiceFlow</strong><small>Personal workspace</small></div></div></div></aside>
  <div className="main-shell"><header className="topbar"><div className="breadcrumb"><IconButton icon={Menu} label="Open menu" onClick={()=>setMobileNav(true)}/><span>Workspace</span><ChevronRight size={15}/><strong>{view==='changes'?'Change orders':view==='overview'?'Overview':'Invoices'}</strong></div><div className="topbar-right"><span className="online-label"><span className={error?'offline-dot':'online-dot'}/>{error?'Connection issue':loading?'Connecting':'Live workspace'}</span><button className="help-link" onClick={openConnect}><CircleHelp size={19}/><span>Connection help</span></button></div></header>
  <main className="main-content">
   <div className="page-heading enter"><div><h1>{view==='changes'?'Change orders':view==='overview'?'Overview':'Invoices'}</h1><p>{view==='changes'?'Get client approval before billing extra work.':view==='overview'?'Track invoices, payments and outstanding balances.':'Create, review and manage all your invoices.'}</p></div><div className="heading-actions"><Button icon={RefreshCw} onClick={()=>load({announce:true})} disabled={refreshing} className={refreshing?'spinning':''}>Refresh</Button><Button icon={Plus} variant="primary" onClick={()=>view==='changes'?edit({item:null}):setEditor({invoice:null})} disabled={!keyValue||invalidWorkspace}>{view==='changes'?'New change order':'New invoice'}</Button></div></div>
   {error&&<div role="alert" className="error-banner page-error"><AlertCircle size={19}/><span>{error}</span>{invalidWorkspace?<Button onClick={startNewWorkspace}>Start new workspace</Button>:<Button onClick={()=>load({announce:true})}>Try again</Button>}</div>}
   {view==='overview'&&<>
    <section className="summary-header"><h2>Financial summary</h2><div className="select-wrap summary-select"><select aria-label="Summary currency" value={currency} onChange={e=>setCurrency(e.target.value)}>{currencyOptions.map(x=><option key={x}>{x}</option>)}</select><ChevronDown size={15}/></div></section>
    <div className="metrics-grid">
      {loading?Array.from({length:4},(_,i)=><div key={i} className="metric skeleton"><div/><div/><div/></div>):<>
       <Metric label="Total invoiced" value={totals.invoiced} currency={currency} icon={ReceiptText} theme="blue" detail={(counts.sent+counts.paid)+' published invoice'+(counts.sent+counts.paid===1?'':'s')} delay={0}/>
       <Metric label="Payments received" value={totals.received} currency={currency} icon={CheckCircle2} theme="green" detail={counts.paid+' paid invoice'+(counts.paid===1?'':'s')} delay={45}/>
       <Metric label="Outstanding" value={totals.outstanding} currency={currency} icon={Clock} theme="amber" detail={counts.sent+' awaiting payment'} delay={90}/>
       <Metric label="Draft invoices" value={totals.draft} currency={currency} icon={FileText} theme="slate" detail={counts.draft+' draft'+(counts.draft===1?'':'s')+' to review'} delay={135}/>
      </>}
    </div>
    <div className="insight-grid">
     <section className="collection-card enter" style={{animationDelay:'130ms'}}><div className="row-between"><div><h2>Collection progress</h2><p>Payments received on published invoices</p></div><div className="progress-value">{progress}<span>%</span></div></div><div className="progress-track" aria-label={progress+' percent collected'}><div className="progress-paid" style={{width:progress+'%'}}/></div><div className="progress-legend"><span><i className="legend-paid"/>Collected <b>{fmt(totals.received,currency)}</b></span><span><i className="legend-outstanding"/>Outstanding <b>{fmt(totals.outstanding,currency)}</b></span></div></section>
     <section className="claude-card enter" style={{animationDelay:'175ms'}}><span className="claude-glow"/><div className="claude-content"><div className="claude-eyebrow"><span className="claude-symbol"><Sparkles size={17}/></span>CLAUDE INTEGRATION</div><h2>Create with Claude.</h2><p>Draft extra work, get client approval and turn it into an invoice.</p><button className="claude-btn" onClick={openConnect}><Plug size={17}/> Connect Claude <ChevronRight size={16}/></button></div><div className="claude-orb"><div className="orb-ring ring-one"/><div className="orb-ring ring-two"/><span><ReceiptText size={38} strokeWidth={1.4}/></span></div></section>
    </div>
    <button className="change-call" onClick={()=>navigate('changes')}><FileText size={21}/><span><strong>Change orders</strong> · {changes.filter(x=>x.status==='pending').length} awaiting approval · {changes.filter(x=>x.status==='approved').length} ready to invoice</span><ChevronRight size={18}/></button>
   </>}
   {view==='changes'?<Changes items={changes} edit={item=>edit({item})} convert={convert} copy={copy} busy={working} loading={loading} connect={openConnect}/>:<section className="invoice-card enter"  style={{animationDelay:view==='overview'?'210ms':'40ms'}}>
    <div className="invoice-card-head"><div><h2>{view==='overview'?'Invoice activity':'All invoices'} <span className="count-pill">{sameCurrency.length}</span></h2><p>Review drafts and track your client invoices.</p></div><div className="table-top-actions">{(view==='invoices'||!invoices.length)&&!loading&&<Button onClick={addSamples} disabled={samplesBusy||!keyValue||invalidWorkspace}>{samplesBusy?'Adding…':'Add sample invoices'}</Button>}{view==='invoices'&&<div className="select-wrap summary-select"><select aria-label="Invoice currency" value={currency} onChange={e=>setCurrency(e.target.value)}>{currencyOptions.map(x=><option key={x}>{x}</option>)}</select><ChevronDown size={15}/></div>}{view==='overview'&&<button className="text-button" onClick={()=>navigate('invoices')}>View all <ChevronRight size={16}/></button>}</div></div>
    <div className="table-toolbar"><div className="filter-tabs" aria-label="Filter by status">{[['all','All'],['draft','Draft'],['sent','Sent'],['paid','Paid']].map(([s,label])=><button key={s} onClick={()=>setStatus(s)} className={status===s?'filter-active':''} aria-pressed={status===s}>{label}<span>{counts[s]}</span></button>)}</div><div className="table-controls"><div className="search-box"><Search size={17}/><input aria-label="Search invoices" placeholder="Search invoices…" value={query} onChange={e=>setQuery(e.target.value)}/>{query&&<button onClick={()=>setQuery('')} aria-label="Clear search"><X size={15}/></button>}</div><div className="select-wrap sort-select"><ArrowDownUp size={15}/><select aria-label="Sort invoices" value={sort} onChange={e=>setSort(e.target.value)}><option value="newest">Newest</option><option value="due">Due date</option><option value="amount">Amount</option></select><ChevronDown size={14}/></div></div></div>
    <div className="table-scroll"><table className="invoice-table"><thead><tr><th>Client / Invoice</th><th>Issued</th><th>Due date</th><th className="amount-cell">Amount</th><th>Status</th><th><span className="sr-only">Open</span></th></tr></thead><tbody>
    {loading?Array.from({length:3},(_,i)=><tr key={i} className="skeleton-row">{Array.from({length:6},(_,j)=><td key={j}><span/></td>)}</tr>):rows.map(i=><tr key={i.id} onClick={()=>setEditor({invoice:i})}><td><div className="client-cell"><Initials name={i.client}/><div><strong>{i.client}</strong><small>{i.number}</small></div></div></td><td>{dateFmt(i.issued)}</td><td>{dateFmt(i.due)}</td><td className="amount-cell"><strong>{fmt(i.total,i.currency)}</strong></td><td><Status status={i.status}/></td><td><button className="row-open" aria-label={'Open invoice for '+i.client} onClick={e=>{e.stopPropagation();setEditor({invoice:i})}}><span>Open</span><ChevronRight size={16}/></button></td></tr>)}
    </tbody></table></div>
    {!loading&&!rows.length&&<div className="empty-state"><span className="empty-icon">{query?<Search size={28}/>:<FileText size={28}/>}</span><h3>{invoices.length?'No matching invoices':'Your first invoice'}</h3><p>{invoices.length?'Try changing your search, currency or status.':'Create one yourself, or use Claude to generate a draft.'}</p><div className="heading-actions">{invoices.length?<Button onClick={()=>{setQuery('');setStatus('all')}}>Clear filters</Button>:<><Button icon={Plus} variant="primary" onClick={()=>setEditor({invoice:null})} disabled={!keyValue||invalidWorkspace}>New invoice</Button><Button icon={Plug} onClick={openConnect}>Connect Claude</Button></>}</div></div>}
    <div className="table-footer"><span>Showing {rows.length} of {sameCurrency.length} invoices · {currency}</span><span className="footer-private"><ShieldCheck size={15}/> Workspace data is private</span></div>
   </section>}

  </main></div>
  {proposal&&<Proposal item={proposal.item} keyValue={keyValue} toast={toast} load={load} close={()=>edit(null)}/>}
  {editor&&<Editor linked={changes.some(o=>o.id===editor.invoice?.id)} invoice={editor.invoice} keyValue={keyValue} toast={toast} onSaved={onSaved} onRemove={onRemove} onClose={closeEditor} copy={copy}/>}
  {connect&&<ConnectPanel keyValue={keyValue} onClose={closeConnect} copy={copy}/>}
  {toastData&&<div className={'toast '+(toastData.isError?'toast-error':'')} role="status">{toastData.isError?<AlertCircle size={20}/>:<CheckCircle2 size={20}/>}<span>{toastData.message}</span><IconButton icon={X} label="Dismiss message" onClick={()=>setToast(null)}/></div>}
 </div>
}
createRoot(document.getElementById('root')).render(<App/>);
