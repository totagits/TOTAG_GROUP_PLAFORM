const org=document.querySelector('#account-org'),panel=document.querySelector('#account-panel'),status=document.querySelector('#account-status'),search=document.querySelector('#account-search');
let token,organizations=[],generation=0;
const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node};
async function api(path,body){const res=await fetch('/api/staging/iam/'+path,{method:body?'POST':'GET',credentials:'same-origin',headers:{'X-Codex-Access-Token':token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});if(!res.ok)throw Error('Request refused ('+res.status+').');return res.json()}
function field(form,label,value='',max=160){const l=el('label',label),input=el('input');input.value=value;input.required=true;input.maxLength=max;l.append(input);form.append(l);return input}
function editor(parent,record,selected){const form=el('form');form.append(el('h3',record?'Edit onboarding profile':'Register inactive staff account'));const name=field(form,'Display name',record?.display_name||'');let username;if(!record){username=field(form,'Username','staff_',70);username.pattern='staff_[a-z0-9][a-z0-9_.-]{2,63}';form.append(el('p','Account remains inactive until separate authorization and credential provisioning.'))}const save=el('button',record?'Save profile':'Register account');form.append(save);parent.append(form);form.onsubmit=async e=>{e.preventDefault();save.disabled=true;try{await api('organizations/'+selected.id+'/accounts',record?{action:'rename',id:record.id,display_name:name.value}:{action:'create',username:username.value,display_name:name.value});if(org.value===selected.id){status.textContent='Account profile saved.';await refresh()}}catch(e){status.textContent=e.message}finally{save.disabled=false}}}
function lifecycle(card,row,selected){
 const actions=row.active?[
  ['accounts.credentials','password-setup','Issue setup or reset code','Issue a code and revoke existing sign-ins?'],
  ['accounts.suspend','suspend','Suspend account','Suspend this account and revoke all sessions?']
 ]:[['accounts.activate','activate','Activate account','Activate this employee account?']];
 for(const [permission,action,label,prompt] of actions){
  if(!selected.lifecycle.includes(permission))continue;
  const button=el('button',label);card.append(button);
  button.onclick=async()=>{
   if(!confirm(prompt))return;
   const version=generation;
   button.disabled=true;
   try{
    const result=await api('organizations/'+selected.id+'/accounts/'+row.id+'/'+action,{});
    if(version!==generation)return;
    if(action==='password-setup'){
     card.querySelector('[data-setup-code]')?.remove();
     const notice=el('div');notice.dataset.setupCode='';
     notice.append(el('p','Share this one-time code privately with the employee. It expires in '+Math.floor(result.expires_in/60)+' minutes.'),el('code',result.token));
     const setup=el('a','Employee password setup');setup.href='/staging/password/setup';
     const hide=el('button','Hide code');hide.onclick=()=>notice.remove();
     const controls=el('p');controls.append(setup,' ',hide);notice.append(controls);card.append(notice);
     setTimeout(()=>notice.remove(),result.expires_in*1000);
     status.textContent='Setup code issued.';
    }else{
     status.textContent=action==='activate'?'Account activated.':'Account suspended.';
     await refresh();
    }
   }catch(e){if(version===generation)status.textContent=e.message}
   finally{button.disabled=false}
  };
 }
}
async function refresh(){
 const version=++generation;panel.replaceChildren();
 const selected=organizations.find(o=>o.id===org.value);if(!selected)return;
 try{
  const rows=await api('organizations/'+selected.id+'/accounts?q='+encodeURIComponent(search.value));
  if(version!==generation)return;
  panel.append(el('h2','Staff accounts'));
  if(!rows.length)panel.append(el('p','No matching accounts.'));
  for(const row of rows){
   const card=el('article');
   card.append(el('h3',row.display_name),el('p',row.username+' — '+(row.active?'Active':'Inactive')));
   lifecycle(card,row,selected);
   if(selected.manage&&!row.active&&!row.assigned)editor(card,row,selected);
   panel.append(card);
  }
  if(selected.manage)editor(panel,null,selected);
 }catch(e){if(version===generation)status.textContent=e.message}
}
org.onchange=()=>{status.textContent='';refresh()};document.querySelector('#account-search-form').onsubmit=e=>{e.preventDefault();refresh()};
(async()=>{try{const s=await fetch('/api/staging/session',{credentials:'same-origin'});if(!s.ok)throw Error('Sign in required.');({token}=await s.json());organizations=await api('account-organizations');for(const o of organizations){const opt=el('option',o.name);opt.value=o.id;org.append(opt)}org.disabled=false;await refresh()}catch(e){status.textContent=e.message}})();
