const org=document.querySelector('#assignment-org'),panel=document.querySelector('#assignment-panel'),status=document.querySelector('#assignment-status');
let token,organizations=[],generation=0;
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n};
async function api(path,body){const res=await fetch('/api/staging/iam/'+path,{method:body?'POST':'GET',credentials:'same-origin',headers:{'X-Codex-Access-Token':token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});if(!res.ok)throw Error('Request refused ('+res.status+').');return res.json()}
function select(form,label,rows,optional=false){const l=el('label',label),s=el('select');if(optional){const o=el('option','None');o.value='';s.append(o)}for(const row of rows){const o=el('option',row.name);o.value=row.id;s.append(o)}s.required=!optional;l.append(s);form.append(l);return s}
function reassignment(card,assignment,source){
 const form=el('form');form.hidden=true;
 const destinations=organizations.filter(o=>o.reassign);
 const destination=select(form,'Destination organization',destinations);
 const fields=el('fieldset');form.append(fields);
 const button=el('button','Reassign employee');card.append(button,form);
 let version=0;
 async function load(){
  const current=++version;
  fields.replaceChildren();
  try{
   const data=await api('organizations/'+destination.value+'/assignments');
   if(current!==version||form.hidden)return;
   if(!data.roles.length){fields.append(el('p','No eligible destination roles.'));return}
   const role=select(fields,'Destination role',data.roles);
   const department=select(fields,'Destination department',data.departments,true);
   const position=select(fields,'Destination position',[],true);
   department.onchange=()=>{
    position.replaceChildren(new Option('None',''));
    for(const p of data.positions.filter(p=>p.department_id===department.value))position.append(new Option(p.title,p.id));
   };
   const save=el('button','Transfer assignment');fields.append(save);
   form.onsubmit=async e=>{
    e.preventDefault();save.disabled=true;
    try{
     await api('organizations/'+source.id+'/assignments/'+assignment.id+'/reassign',{
      organization_id:destination.value,role_id:role.value,department_id:department.value||null,position_id:position.value||null
     });
     if(org.value===source.id){status.textContent='Assignment transferred. Employee sessions revoked.';await refresh()}
    }catch(e){if(org.value===source.id)status.textContent=e.message}
    finally{save.disabled=false}
   };
  }catch(e){if(current===version)fields.append(el('p',e.message))}
 }
 destination.onchange=load;
 button.onclick=()=>{form.hidden=!form.hidden;if(!form.hidden)load()};
}
async function refresh(){const version=++generation;panel.replaceChildren();const selected=organizations.find(o=>o.id===org.value);if(!selected)return;const path='organizations/'+selected.id+'/assignments';try{const data=await api(path);if(version!==generation)return;panel.append(el('h2','Staff assignments'));if(!data.assignments.length)panel.append(el('p','No visible assignments.'));for(const a of data.assignments){const card=el('article');card.append(el('h3',a.display_name+' — '+a.username),el('p',[a.role_name,a.department_name,a.position_title,a.active?'Assigned':'Revoked'].filter(Boolean).join(' · ')));if(selected.manage&&a.active&&!a.account_active){const b=el('button','Revoke assignment');b.onclick=async()=>{if(!confirm('Revoke this assignment?'))return;b.disabled=true;try{await api(path,{action:'revoke',id:a.id});if(org.value===selected.id){status.textContent='Assignment revoked.';await refresh()}}catch(e){status.textContent=e.message}finally{b.disabled=false}};card.append(b)}if(selected.reassign&&a.active&&a.account_active&&organizations.some(o=>o.id===a.home_id&&o.reassign))reassignment(card,a,selected);panel.append(card)}
if(!selected.manage)return;const form=el('form');form.append(el('h2','Create staff assignment'));if(!data.accounts.length||!data.roles.length){panel.append(el('p','No eligible inactive staff or delegable roles.'));return}const account=select(form,'Staff account',data.accounts.map(a=>({id:a.id,name:a.display_name+' ('+a.username+') — '+(organizations.find(o=>o.id===a.organization_id)?.name||'Authorized home organization')}))),role=select(form,'Role',data.roles),department=select(form,'Department',data.departments,true),position=select(form,'Position',[],true);department.onchange=()=>{position.replaceChildren();const none=el('option','None');none.value='';position.append(none);for(const p of data.positions.filter(p=>p.department_id===department.value)){const o=el('option',p.title);o.value=p.id;position.append(o)}};const save=el('button','Create assignment');form.append(save);panel.append(form);form.onsubmit=async e=>{e.preventDefault();save.disabled=true;try{await api(path,{action:'create',account_id:account.value,role_id:role.value,department_id:department.value||null,position_id:position.value||null});if(org.value===selected.id){status.textContent='Assignment saved. Account remains inactive.';await refresh()}}catch(e){status.textContent=e.message}finally{save.disabled=false}}}catch(e){if(version===generation)status.textContent=e.message}}
org.onchange=()=>{status.textContent='';refresh()};
(async()=>{try{const s=await fetch('/api/staging/session',{credentials:'same-origin'});if(!s.ok)throw Error('Sign in required.');({token}=await s.json());organizations=await api('assignment-organizations');for(const o of organizations){const opt=el('option',o.name);opt.value=o.id;org.append(opt)}org.disabled=false;await refresh()}catch(e){status.textContent=e.message}})();
