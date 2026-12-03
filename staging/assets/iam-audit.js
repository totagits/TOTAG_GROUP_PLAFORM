const org=document.querySelector('#audit-org');
const status=document.querySelector('#audit-status');
const output=document.querySelector('#audit-events');
const more=document.querySelector('#audit-more');
const filters=document.querySelector('#audit-filters');
const submit=document.querySelector('#audit-submit');
let token, generation=0, cursor=null, query=null;

async function api(path){
 const res=await fetch('/api/staging/iam/'+path,{headers:{'X-Codex-Access-Token':token},credentials:'same-origin'});
 if(res.status===403)throw Error('Administrative audit access is unavailable for this organization.');
 if(!res.ok)throw Error('Audit request refused ('+res.status+').');
 return res.json();
}
function addEvent(event){
 const item=document.createElement('li');
 const action=document.createElement('strong');
 action.textContent=event.action;
 const time=document.createElement('time');
 time.dateTime=event.created_at;
 time.textContent=new Date(event.created_at).toLocaleString();
 item.append(action,' · ',time,' · Actor '+event.actor_id+' · Subject '+event.subject_id);
 output.firstElementChild.append(item);
}
async function load(append=false){
 const version=++generation;
 if(!append){
  query=new URLSearchParams();
  const action=document.querySelector('#audit-action').value.trim();
  const subject=document.querySelector('#audit-subject').value.trim();
  if(action)query.set('action',action);
  if(subject)query.set('subject',subject);
  cursor=null;
  output.replaceChildren(document.createElement('ol'));
 }
 more.hidden=!append;
 more.disabled=true;
 status.textContent='Loading events…';
 try{
  const params=new URLSearchParams(query);
  if(append)params.set('before',cursor);
  const data=await api('organizations/'+org.value+'/audit?'+params);
  if(version!==generation)return;
  data.events.forEach(addEvent);
  cursor=data.next;
  const count=output.firstElementChild.childElementCount;
  status.textContent=count?count+(count===1?' event shown.':' events shown.'):'No matching events.';
  more.hidden=!cursor;
 }catch(e){if(version===generation)status.textContent=e.message}
 finally{if(version===generation)more.disabled=false}
}
filters.onsubmit=e=>{e.preventDefault();if(org.value)load()};
org.onchange=()=>load();
more.onclick=()=>{if(cursor)load(true)};
(async()=>{
 try{
  const res=await fetch('/api/staging/session',{credentials:'same-origin'});
  if(!res.ok)throw Error('Sign in required.');
  ({token}=await res.json());
  const organizations=await api('audit-organizations');
  for(const o of organizations)org.append(new Option(o.name,o.id));
  org.disabled=false;
  submit.disabled=false;
  await load();
 }catch(e){status.textContent=e.message}
})();
