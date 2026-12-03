import{createHash,randomUUID,randomBytes}from'node:crypto';
import bcrypt from'bcrypt';
// Only explicit organization-wide assignments qualify for this milestone.
// Legacy review roles, department-scoped assignments and job titles grant nothing.
const scopeSql=`SELECT DISTINCT o.id,o.code,o.name,o.kind,p.permission_code
FROM codex_staging.iam_assignments a
JOIN codex_staging.accounts u ON u.id=a.account_id AND u.active
JOIN codex_staging.iam_organizations o ON o.id=a.organization_id AND o.active
JOIN codex_staging.iam_roles r ON r.id=a.role_id AND r.organization_id=o.id AND r.active
JOIN codex_staging.iam_role_permissions p ON p.role_id=r.id
WHERE a.account_id=$1 AND a.active AND a.department_id IS NULL AND a.position_id IS NULL
AND p.permission_code IN ('structure.read','structure.manage','roles.read','roles.manage','accounts.read','accounts.manage','accounts.activate','accounts.credentials','accounts.suspend','assignments.read','assignments.manage','assignments.reassign','audit.read')`;
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const label=v=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=160;
const code=v=>typeof v==='string'&&/^[a-z][a-z0-9_]{1,39}$/.test(v);
const digest=value=>createHash('sha256').update(value).digest('hex');
const validPassword=value=>typeof value==='string'&&[...value].length>=15&&Buffer.byteLength(value)<=72;
const activationCode=/^[A-Za-z0-9_-]{43}$/;
const credentialLifetimeSeconds=900;
const staffAccountSql=`SELECT u.id,u.active,u.password_hash,p.organization_id FROM codex_staging.accounts u
 JOIN codex_staging.iam_account_profiles p ON p.account_id=u.id
 WHERE u.id=$1 AND u.role='employee' AND u.username ~ '^staff_[a-z0-9][a-z0-9_.-]{2,63}$'`;
class Refusal extends Error{constructor(status){super('IAM request refused');this.status=status}}
async function tx(pool,account,fn){
 const db=await pool.connect();
 try{
  await db.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
  let scopes=[];
  if(account){
   const{rows:[current]}=await db.query('SELECT u.password_hash,s.credential_tag FROM codex_staging.accounts u JOIN codex_staging.sessions s ON s.account_id=u.id WHERE u.id=$1 AND u.active AND s.token_hash=$2 AND s.expires_at>now() FOR SHARE OF u,s',[account.id,account.token_hash]);
   if(!current||current.credential_tag!==digest(current.password_hash))throw new Refusal(401);
   scopes=(await db.query(scopeSql,[account.id])).rows;
  }
  const result=await fn(db,scopes);
  await db.query('COMMIT');return result;
 }catch(e){await db.query('ROLLBACK');throw e}finally{db.release()}
}
const can=(scopes,id,write=false)=>scopes.some(s=>s.id===id&&(s.permission_code==='structure.manage'||!write&&s.permission_code==='structure.read'));
const authorize=(scopes,id,write)=>{if(!can(scopes,id,write))throw new Refusal(403)};
const handle=(wrap,fn)=>wrap(async(req,res)=>{
 try{
  const result=await fn(req);
  if(result.location)return res.redirect(303,result.location);
  return res.status(result.status||200).json(result.body);
 }catch(e){
  if(e instanceof Refusal)return res.sendStatus(e.status);
  if(['23505','23503','23514','40001','40P01'].includes(e.code))return res.sendStatus(409);
  throw e;
 }
});
const recordAudit=(db,actor,organization,action,subject)=>db.query(
 'INSERT INTO codex_staging.iam_audit_events(actor_id,organization_id,action,subject_id) VALUES($1,$2,$3,$4)',
 [actor,organization,action,subject]);
async function replaceVerifier(db,id,verifier,suspend=false){
 if(suspend)await db.query('UPDATE codex_staging.accounts SET password_hash=$2,active=false WHERE id=$1',[id,verifier]);
 else await db.query('UPDATE codex_staging.accounts SET password_hash=$2 WHERE id=$1',[id,verifier]);
 await db.query('DELETE FROM codex_staging.sessions WHERE account_id=$1',[id]);
 await db.query('DELETE FROM codex_staging.iam_password_setups WHERE account_id=$1',[id]);
}
export function registerPasswordSetup(app,pool,wrap){
 app.post('/staging/password/setup',handle(wrap,req=>tx(pool,null,async db=>{
  const {token,password}=req.body??{};
  if(typeof token!=='string'||!activationCode.test(token)||!validPassword(password))throw new Refusal(400);
  const tokenHash=digest(token);
  const {rows:[setup]}=await db.query('SELECT account_id FROM codex_staging.iam_password_setups WHERE token_hash=$1 AND expires_at>clock_timestamp()',[tokenHash]);
  if(!setup)throw new Refusal(400);
  const {rows:[account]}=await db.query(staffAccountSql+
   ' AND u.active AND EXISTS(SELECT 1 FROM codex_staging.iam_organizations o WHERE o.id=p.organization_id AND o.active) FOR UPDATE OF u',[setup.account_id]);
  if(!account)throw new Refusal(400);
  const verifier=await bcrypt.hash(password,12);
  const consumed=await db.query('DELETE FROM codex_staging.iam_password_setups WHERE account_id=$1 AND token_hash=$2 AND expires_at>clock_timestamp()',[account.id,tokenHash]);
  if(!consumed.rowCount)throw new Refusal(400);
  await replaceVerifier(db,account.id,verifier);
  await recordAudit(db,account.id,account.organization_id,'account_password_setup',account.id);
  return req.is('application/x-www-form-urlencoded')?{location:'/staging/login'}:{body:{updated:true}};
 })));
}
export function registerStructureRoutes(app,pool,wrap){
 const run=fn=>handle(wrap,req=>tx(pool,req.account,(db,scopes)=>fn(req,db,scopes)));
 app.post('/api/staging/iam/password/change',run(async(req,db)=>{
  const {current_password,password}=req.body??{};
  if(typeof current_password!=='string'||!current_password||Buffer.byteLength(current_password)>72||!validPassword(password)||current_password===password)throw new Refusal(400);
  const {rows:[account]}=await db.query(staffAccountSql+' AND u.active FOR UPDATE OF u',[req.account.id]);
  if(!account)throw new Refusal(403);
  if(!await bcrypt.compare(current_password,account.password_hash))throw new Refusal(401);
  await replaceVerifier(db,account.id,await bcrypt.hash(password,12));
  await recordAudit(db,account.id,account.organization_id,'account_password_change',account.id);
  return{body:{updated:true}};
 }));
 app.get('/api/staging/iam/audit-organizations',run(async(_req,_db,scopes)=>{
  const organizations=scopes.filter(s=>s.permission_code==='audit.read')
   .map(({id,code,name,kind})=>({id,code,name,kind}));
  if(!organizations.length)throw new Refusal(403);
  return{body:organizations.sort((a,b)=>a.code.localeCompare(b.code))};
 }));
 app.get('/api/staging/iam/organizations/:org/audit',run(async(req,db,scopes)=>{
  const {org}=req.params;
  const {action,subject,before}=req.query;
  if(!uuid(org)||action!==undefined&&(typeof action!=='string'||!/^[a-z_]{1,80}$/.test(action))
   ||subject!==undefined&&!uuid(subject)||before!==undefined&&!uuid(before))throw new Refusal(400);
  if(!scopes.some(s=>s.id===org.toLowerCase()&&s.permission_code==='audit.read'))throw new Refusal(403);
  if(before&&!(await db.query('SELECT 1 FROM codex_staging.iam_audit_events WHERE organization_id=$1 AND id=$2',[org,before])).rowCount)throw new Refusal(404);
  const pageSize=50;
  const {rows}=await db.query(`SELECT id,actor_id,action,subject_id,created_at
   FROM codex_staging.iam_audit_events
   WHERE organization_id=$1 AND ($2::text IS NULL OR action=$2) AND ($3::uuid IS NULL OR subject_id=$3)
    AND ($4::uuid IS NULL OR (created_at,id)<(
     SELECT created_at,id FROM codex_staging.iam_audit_events WHERE organization_id=$1 AND id=$4))
   ORDER BY created_at DESC,id DESC LIMIT $5`,[org,action??null,subject??null,before??null,pageSize+1]);
  const events=rows.slice(0,pageSize);
  return{body:{events,next:rows.length>pageSize?events.at(-1).id:null}};
 }));
 app.get('/api/staging/iam/organizations',run(async(_req,_db,scopes)=>{
  scopes=scopes.filter(s=>can(scopes,s.id));if(!scopes.length)throw new Refusal(403);
  const map=new Map();for(const s of scopes){const {permission_code,...org}=s;map.set(s.id,{...org,manage:can(scopes,s.id,true)})}
  return{body:[...map.values()].sort((a,b)=>a.code.localeCompare(b.code))};
 }));
 // Onboarding creates an inactive identity and never issues credentials.
 const accountCan=(scopes,id,write=false)=>scopes.some(s=>s.id===id&&(s.permission_code==='accounts.manage'||!write&&s.permission_code==='accounts.read'));
 const hasPermission=(scopes,id,permission)=>scopes.some(s=>s.id===id&&s.permission_code===permission);
 const lifecyclePermissions=['accounts.activate','accounts.credentials','accounts.suspend'];
 const accountAuth=(scopes,id,write)=>{if(!accountCan(scopes,id,write))throw new Refusal(403)};
 app.get('/api/staging/iam/account-organizations',run(async(_req,_db,scopes)=>{
  const map=new Map();for(const s of scopes.filter(s=>accountCan(scopes,s.id))){const{permission_code,...org}=s;map.set(s.id,{...org,manage:accountCan(scopes,s.id,true),lifecycle:lifecyclePermissions.filter(p=>hasPermission(scopes,s.id,p))})}
  if(!map.size)throw new Refusal(403);return{body:[...map.values()].sort((a,b)=>a.code.localeCompare(b.code))};
 }));
 app.get('/api/staging/iam/organizations/:org/accounts',run(async(req,db,scopes)=>{
  const org=req.params.org;if(!uuid(org))throw new Refusal(400);accountAuth(scopes,org,false);
  const q=req.query.q??'';if(typeof q!=='string'||q.length>80)throw new Refusal(400);
  const rows=(await db.query(`SELECT u.id,u.username,u.active,p.display_name,p.created_at, EXISTS(SELECT 1 FROM codex_staging.iam_assignments a WHERE a.account_id=u.id) AS assigned
  FROM codex_staging.iam_account_profiles p JOIN codex_staging.accounts u ON u.id=p.account_id
  WHERE p.organization_id=$1 AND (strpos(lower(u.username),lower($2))>0 OR strpos(lower(p.display_name),lower($2))>0)
  ORDER BY u.username LIMIT 100`,[org,q])).rows;return{body:rows};
 }));
 app.post('/api/staging/iam/organizations/:org/accounts',run(async(req,db,scopes)=>{
  const org=req.params.org;if(!uuid(org))throw new Refusal(400);accountAuth(scopes,org,true);
  const b=req.body;if(!b||typeof b!=='object'||Array.isArray(b))throw new Refusal(400);
  const {action,id,display_name,username}=b;
  const keys=action==='create'?['action','username','display_name']:action==='rename'?['action','id','display_name']:[];
  if(!keys.length||Object.keys(b).some(k=>!keys.includes(k))||keys.some(k=>!(k in b))||!label(display_name))throw new Refusal(400);
  let subject;
  if(action==='create'){
   if(typeof username!=='string'||!/^staff_[a-z0-9][a-z0-9_.-]{2,63}$/.test(username))throw new Refusal(400);
   subject=randomUUID();
   // Unknown random verifier and inactive account: no password issued or returned.
   const verifier=await bcrypt.hash(randomBytes(32).toString('base64url'),12);
   await db.query("INSERT INTO codex_staging.accounts(id,username,password_hash,role,active) VALUES($1,$2,$3,'employee',false)",[subject,username,verifier]);
   await db.query('INSERT INTO codex_staging.iam_account_profiles(account_id,organization_id,display_name) VALUES($1,$2,$3)',[subject,org,display_name.trim()]);
  }else{
   if(!uuid(id)||id===req.account.id)throw new Refusal(400);
   const result=await db.query(`UPDATE codex_staging.iam_account_profiles p SET display_name=$3
   WHERE p.account_id=$1 AND p.organization_id=$2
   AND EXISTS(SELECT 1 FROM codex_staging.accounts u WHERE u.id=p.account_id AND NOT u.active AND u.role='employee')
   AND NOT EXISTS(SELECT 1 FROM codex_staging.iam_assignments a WHERE a.account_id=p.account_id)
   RETURNING account_id`,[id,org,display_name.trim()]);
   if(!result.rowCount)throw new Refusal(404);subject=id;
  }
  await recordAudit(db,req.account.id,org,'account_'+action,subject);
  return{status:action==='create'?201:200,body:{id:subject}};
 }));
 // Role mutation is intentionally limited to unassigned roles and delegable structure permissions.
 const roleCan=(scopes,id,write=false)=>scopes.some(s=>s.id===id&&(s.permission_code==='roles.manage'||!write&&s.permission_code==='roles.read'));
 const roleAuth=(scopes,id,write)=>{if(!roleCan(scopes,id,write))throw new Refusal(403)};
 const delegable=['structure.read','structure.manage'];
 app.get('/api/staging/iam/role-organizations',run(async(_req,_db,scopes)=>{
  const map=new Map();for(const s of scopes.filter(s=>roleCan(scopes,s.id))){const{permission_code,...org}=s;map.set(s.id,{...org,manage:roleCan(scopes,s.id,true)})}
  if(!map.size)throw new Refusal(403);
  return{body:[...map.values()].sort((a,b)=>a.code.localeCompare(b.code))};
 }));
 app.get('/api/staging/iam/organizations/:org/roles',run(async(req,db,scopes)=>{
  const org=req.params.org;if(!uuid(org))throw new Refusal(400);roleAuth(scopes,org,false);
  const roles=(await db.query(`SELECT r.id,r.code,r.name,r.active,
  ARRAY(SELECT permission_code FROM codex_staging.iam_role_permissions WHERE role_id=r.id ORDER BY permission_code) AS permissions,
  EXISTS(SELECT 1 FROM codex_staging.iam_assignments WHERE role_id=r.id) AS assigned
  FROM codex_staging.iam_roles r WHERE r.organization_id=$1 ORDER BY r.code`,[org])).rows;
  const catalog=(await db.query('SELECT code,description FROM codex_staging.iam_permissions ORDER BY code')).rows;
  return{body:{roles,catalog,delegable:delegable.filter(p=>can(scopes,org,p==='structure.manage'))}};
 }));
 app.post('/api/staging/iam/organizations/:org/roles',run(async(req,db,scopes)=>{
  const org=req.params.org;if(!uuid(org))throw new Refusal(400);roleAuth(scopes,org,true);
  const b=req.body;if(!b||typeof b!=='object'||Array.isArray(b))throw new Refusal(400);
  const {action,id,name,active,permissions}=b;
  if(!['create','update'].includes(action)||!label(name)||!Array.isArray(permissions)||permissions.length>delegable.length||new Set(permissions).size!==permissions.length||permissions.some(p=>!delegable.includes(p)))throw new Refusal(400);
  const keys=action==='create'?['action','code','name','permissions']:['action','id','name','active','permissions'];
  if(Object.keys(b).some(k=>!keys.includes(k))||keys.some(k=>!(k in b)))throw new Refusal(400);
  if(action==='create'&&!code(b.code)||action==='update'&&(!uuid(id)||typeof active!=='boolean'))throw new Refusal(400);
  if(permissions.some(p=>!can(scopes,org,p==='structure.manage')))throw new Refusal(403);
  let roleId;
  if(action==='create'){
   roleId=(await db.query('INSERT INTO codex_staging.iam_roles(organization_id,code,name) VALUES($1,$2,$3) RETURNING id',[org,b.code,name.trim()])).rows[0].id;
  }else{
   const old=(await db.query('SELECT id FROM codex_staging.iam_roles WHERE organization_id=$1 AND id=$2 FOR UPDATE',[org,id])).rows[0];
   if(!old)throw new Refusal(404);
   // Any assignment, including inactive assignments, protects the role.
   const assigned=(await db.query('SELECT 1 FROM codex_staging.iam_assignments WHERE role_id=$1 LIMIT 1',[id])).rowCount;
   const previous=(await db.query('SELECT permission_code FROM codex_staging.iam_role_permissions WHERE role_id=$1',[id])).rows;
   if(assigned||previous.some(p=>!delegable.includes(p.permission_code)||!can(scopes,org,p.permission_code==='structure.manage')))throw new Refusal(403);
   await db.query('UPDATE codex_staging.iam_roles SET name=$3,active=$4 WHERE organization_id=$1 AND id=$2',[org,id,name.trim(),active]);
   await db.query('DELETE FROM codex_staging.iam_role_permissions WHERE role_id=$1',[id]);
   roleId=id;
  }
  for(const p of permissions)await db.query('INSERT INTO codex_staging.iam_role_permissions(role_id,permission_code) VALUES($1,$2)',[roleId,p]);
  await recordAudit(db,req.account.id,org,'role_'+action,roleId);
  return{status:action==='create'?201:200,body:{id:roleId}};
 }));
 // Both home and destination authority are required for cross-organization onboarding.
 const assignmentCan=(scopes,id,write=false)=>scopes.some(s=>s.id===id&&(s.permission_code==='assignments.manage'||!write&&s.permission_code==='assignments.read'));
 const canReassign=(scopes,id)=>assignmentCan(scopes,id,true)&&hasPermission(scopes,id,'assignments.reassign');
 const assignmentAuth=(scopes,id,write)=>{if(!assignmentCan(scopes,id,write))throw new Refusal(403)};
 const eligibleRole=async(db,scopes,org,id)=>{
  const role=(await db.query('SELECT id FROM codex_staging.iam_roles WHERE organization_id=$1 AND id=$2 AND active FOR SHARE',[org,id])).rows[0];
  if(!role)return false;
  const perms=(await db.query('SELECT permission_code FROM codex_staging.iam_role_permissions WHERE role_id=$1',[id])).rows;
  return perms.every(p=>delegable.includes(p.permission_code)&&can(scopes,org,p.permission_code==='structure.manage'));
 };
 app.post('/api/staging/iam/organizations/:org/accounts/:id/activate',run(async(req,db,scopes)=>{
  const {org,id}=req.params;
  if(!uuid(org)||!uuid(id)||req.body&&(Array.isArray(req.body)||Object.keys(req.body).length))throw new Refusal(400);
  const mayActivate=organization=>scopes.some(s=>s.id===organization&&s.permission_code==='accounts.activate');
  if(id.toLowerCase()===req.account.id||!mayActivate(org.toLowerCase()))throw new Refusal(403);
  const account=(await db.query(`SELECT u.active FROM codex_staging.accounts u
   JOIN codex_staging.iam_account_profiles p ON p.account_id=u.id
   JOIN codex_staging.iam_organizations home ON home.id=p.organization_id AND home.active
   WHERE u.id=$1 AND home.id=$2 AND u.role='employee'
    AND u.username ~ '^staff_[a-z0-9][a-z0-9_.-]{2,63}$'
   FOR UPDATE OF u`,[id,org])).rows[0];
  if(!account)throw new Refusal(404);
  if(account.active)throw new Refusal(409);
  const assignments=(await db.query(`SELECT a.organization_id,a.role_id,
    o.active AND (a.department_id IS NULL OR d.active IS TRUE)
             AND (a.position_id IS NULL OR t.active IS TRUE) AS eligible
   FROM codex_staging.iam_assignments a
   JOIN codex_staging.iam_organizations o ON o.id=a.organization_id
   LEFT JOIN codex_staging.iam_departments d ON d.id=a.department_id
    AND d.organization_id=a.organization_id
   LEFT JOIN codex_staging.iam_positions t ON t.id=a.position_id
    AND t.organization_id=a.organization_id AND t.department_id=a.department_id
   WHERE a.account_id=$1 AND a.active
   ORDER BY a.organization_id,a.role_id,a.id FOR SHARE OF a`,[id])).rows;
  if(!assignments.length)throw new Refusal(409);
  if(assignments.some(a=>!mayActivate(a.organization_id)))throw new Refusal(403);
  for(const assignment of assignments){
   if(!assignment.eligible)throw new Refusal(409);
   if(!await eligibleRole(db,scopes,assignment.organization_id,assignment.role_id))throw new Refusal(403);
  }
  await db.query('UPDATE codex_staging.accounts SET active=true WHERE id=$1',[id]);
  await recordAudit(db,req.account.id,org,'account_activate',id);
  return{body:{id,active:true}};
 }));
 for(const [action,permission] of [['password-setup','accounts.credentials'],['suspend','accounts.suspend']]){
  app.post('/api/staging/iam/organizations/:org/accounts/:id/'+action,run(async(req,db,scopes)=>{
   const {org,id}=req.params;
   if(!uuid(org)||!uuid(id)||req.body&&(Array.isArray(req.body)||Object.keys(req.body).length))throw new Refusal(400);
   const allowed=organization=>scopes.some(s=>s.id===organization&&s.permission_code===permission);
   if(id.toLowerCase()===req.account.id||!allowed(org.toLowerCase()))throw new Refusal(403);
   const {rows:[account]}=await db.query(staffAccountSql+' AND p.organization_id=$2 FOR UPDATE OF u',[id,org]);
   if(!account)throw new Refusal(404);
   if(!account.active)throw new Refusal(409);
   const {rows:assignments}=await db.query(
    'SELECT organization_id,role_id FROM codex_staging.iam_assignments WHERE account_id=$1 AND active ORDER BY organization_id,role_id,id FOR SHARE',[id]);
   if(assignments.some(a=>!allowed(a.organization_id)))throw new Refusal(403);
   const suspend=action==='suspend';
   if(!suspend){
    if(!assignments.length)throw new Refusal(409);
    for(const assignment of assignments){
     if(!await eligibleRole(db,scopes,assignment.organization_id,assignment.role_id))throw new Refusal(403);
    }
   }
   await replaceVerifier(db,id,await bcrypt.hash(randomBytes(32).toString('base64url'),12),suspend);
   if(suspend){
    await recordAudit(db,req.account.id,org,'account_suspend',id);
    return{body:{id,active:false}};
   }
   const token=randomBytes(32).toString('base64url');
   await db.query("INSERT INTO codex_staging.iam_password_setups(account_id,token_hash,expires_at) VALUES($1,$2,clock_timestamp()+($3*interval '1 second'))",
    [id,digest(token),credentialLifetimeSeconds]);
   await recordAudit(db,req.account.id,org,'account_password_setup_issued',id);
   return{status:201,body:{id,token,expires_in:credentialLifetimeSeconds}};
  }));
 }
 app.get('/api/staging/iam/assignment-organizations',run(async(_req,_db,scopes)=>{
  const map=new Map();for(const s of scopes.filter(s=>assignmentCan(scopes,s.id))){const{permission_code,...org}=s;map.set(s.id,{...org,manage:assignmentCan(scopes,s.id,true),reassign:canReassign(scopes,s.id)})}
  if(!map.size)throw new Refusal(403);return{body:[...map.values()].sort((a,b)=>a.code.localeCompare(b.code))};
 }));
 app.get('/api/staging/iam/organizations/:org/assignments',run(async(req,db,scopes)=>{
  const org=req.params.org;if(!uuid(org))throw new Refusal(400);assignmentAuth(scopes,org,false);
  const homes=[...new Set(scopes.filter(s=>assignmentCan(scopes,s.id)&&accountCan(scopes,s.id)).map(s=>s.id))];
  const assignments=(await db.query(`SELECT a.id,a.account_id,a.department_id,a.position_id,a.role_id,a.active,p.organization_id AS home_id,u.active AS account_active,
  p.display_name,u.username,r.name AS role_name,d.name AS department_name,t.title AS position_title
  FROM codex_staging.iam_assignments a JOIN codex_staging.iam_account_profiles p ON p.account_id=a.account_id
  JOIN codex_staging.accounts u ON u.id=a.account_id JOIN codex_staging.iam_roles r ON r.id=a.role_id
  LEFT JOIN codex_staging.iam_departments d ON d.id=a.department_id LEFT JOIN codex_staging.iam_positions t ON t.id=a.position_id
  WHERE a.organization_id=$1 AND p.organization_id=ANY($2::uuid[]) ORDER BY a.created_at,a.id LIMIT 200`,[org,homes])).rows;
  const writableHomes=homes.filter(h=>assignmentCan(scopes,h,true)&&accountCan(scopes,h,true));
  const accounts=(await db.query(`SELECT u.id,u.username,p.display_name,p.organization_id FROM codex_staging.iam_account_profiles p
  JOIN codex_staging.accounts u ON u.id=p.account_id WHERE p.organization_id=ANY($1::uuid[]) AND NOT u.active AND u.role='employee' AND u.id<>$2 ORDER BY u.username LIMIT 200`,[writableHomes,req.account.id])).rows;
  const roles=[];if(assignmentCan(scopes,org,true))for(const role of (await db.query('SELECT id,name FROM codex_staging.iam_roles WHERE organization_id=$1 AND active ORDER BY name',[org])).rows)if(await eligibleRole(db,scopes,org,role.id))roles.push(role);
  const departments=(await db.query('SELECT id,name FROM codex_staging.iam_departments WHERE organization_id=$1 AND active ORDER BY name',[org])).rows;
  const positions=(await db.query('SELECT t.id,t.department_id,t.title FROM codex_staging.iam_positions t JOIN codex_staging.iam_departments d ON d.id=t.department_id WHERE t.organization_id=$1 AND t.active AND d.active ORDER BY t.title',[org])).rows;
  return{body:{assignments,accounts,roles,departments,positions}};
 }));
 const assignmentLocation=async(db,org,department,position)=>{
  if(department&&!(await db.query('SELECT 1 FROM codex_staging.iam_departments WHERE id=$1 AND organization_id=$2 AND active FOR SHARE',[department,org])).rowCount)throw new Refusal(404);
  if(position&&!(await db.query('SELECT 1 FROM codex_staging.iam_positions WHERE id=$1 AND organization_id=$2 AND department_id=$3 AND active FOR SHARE',[position,org,department])).rowCount)throw new Refusal(404);
 };
 app.post('/api/staging/iam/organizations/:org/assignments/:id/reassign',run(async(req,db,scopes)=>{
  const {org,id}=req.params;
  const b=req.body;
  if(!uuid(org)||!uuid(id)||!b||Object.keys(b).length!==4)throw new Refusal(400);
  const {organization_id:destination,role_id:role,department_id:department,position_id:position}=b;
  if(!uuid(destination)||!uuid(role)||!(department===null||uuid(department))||!(position===null||uuid(position))||position&&!department)throw new Refusal(400);
  for(const scope of [org,destination])if(!canReassign(scopes,scope.toLowerCase()))throw new Refusal(403);
  const {rows:[source]}=await db.query('SELECT account_id,role_id FROM codex_staging.iam_assignments WHERE id=$1 AND organization_id=$2 AND active',[id,org]);
  if(!source)throw new Refusal(404);
  if(source.account_id===req.account.id)throw new Refusal(403);
  const {rows:[account]}=await db.query(staffAccountSql+' AND u.active FOR UPDATE OF u',[source.account_id]);
  if(!account)throw new Refusal(404);
  if(!canReassign(scopes,account.organization_id)||!accountCan(scopes,account.organization_id,true))throw new Refusal(403);
  if(!await eligibleRole(db,scopes,org.toLowerCase(),source.role_id)||!await eligibleRole(db,scopes,destination.toLowerCase(),role))throw new Refusal(403);
  await assignmentLocation(db,destination,department,position);
  const {rows:[replacement]}=await db.query(`INSERT INTO codex_staging.iam_assignments(account_id,organization_id,department_id,position_id,role_id)
   VALUES($1,$2,$3,$4,$5)
   ON CONFLICT(account_id,organization_id,department_id,position_id,role_id)
   DO UPDATE SET active=true WHERE NOT codex_staging.iam_assignments.active RETURNING id`,
   [account.id,destination,department,position,role]);
  if(!replacement)throw new Refusal(409);
  await db.query('UPDATE codex_staging.iam_assignments SET active=false WHERE id=$1',[id]);
  await db.query('DELETE FROM codex_staging.sessions WHERE account_id=$1',[account.id]);
  await db.query('DELETE FROM codex_staging.iam_password_setups WHERE account_id=$1',[account.id]);
  await recordAudit(db,req.account.id,org,'assignment_transferred_out',id);
  await recordAudit(db,req.account.id,destination,'assignment_transferred_in',replacement.id);
  return{body:{id:replacement.id}};
 }));
 app.post('/api/staging/iam/organizations/:org/assignments',run(async(req,db,scopes)=>{
  const org=req.params.org;if(!uuid(org))throw new Refusal(400);assignmentAuth(scopes,org,true);
  const b=req.body;if(!b||typeof b!=='object'||Array.isArray(b))throw new Refusal(400);
  const keys=b.action==='create'?['action','account_id','role_id','department_id','position_id']:b.action==='revoke'?['action','id']:[];
  if(!keys.length||Object.keys(b).some(k=>!keys.includes(k))||keys.some(k=>!(k in b)))throw new Refusal(400);
  let target,role,department,position,subject;
  if(b.action==='create'){
   if(!uuid(b.account_id)||!uuid(b.role_id)||!(b.department_id===null||uuid(b.department_id))||!(b.position_id===null||uuid(b.position_id))||b.position_id&&!b.department_id)throw new Refusal(400);
   target=b.account_id;role=b.role_id;department=b.department_id;position=b.position_id;
  }else{
   if(!uuid(b.id))throw new Refusal(400);
   const existing=(await db.query('SELECT * FROM codex_staging.iam_assignments WHERE id=$1 AND organization_id=$2 AND active FOR UPDATE',[b.id,org])).rows[0];
   if(!existing)throw new Refusal(404);target=existing.account_id;role=existing.role_id;subject=existing.id;
  }
  if(target===req.account.id)throw new Refusal(403);
  const profile=(await db.query(`SELECT p.organization_id FROM codex_staging.iam_account_profiles p JOIN codex_staging.accounts u ON u.id=p.account_id
  WHERE p.account_id=$1 AND NOT u.active AND u.role='employee' FOR SHARE OF u,p`,[target])).rows[0];
  if(!profile)throw new Refusal(404);
  if(!assignmentCan(scopes,profile.organization_id,true)||!accountCan(scopes,profile.organization_id,true))throw new Refusal(403);
  if(!await eligibleRole(db,scopes,org,role))throw new Refusal(403);
  if(b.action==='create'){
   await assignmentLocation(db,org,department,position);
   subject=(await db.query('INSERT INTO codex_staging.iam_assignments(account_id,organization_id,department_id,position_id,role_id) VALUES($1,$2,$3,$4,$5) RETURNING id',[target,org,department,position,role])).rows[0].id;
  }else await db.query('UPDATE codex_staging.iam_assignments SET active=false WHERE id=$1',[subject]);
  await recordAudit(db,req.account.id,org,'assignment_'+b.action,subject);
  return{status:b.action==='create'?201:200,body:{id:subject}};
 }));
 app.get('/api/staging/iam/organizations/:org/structure',run(async(req,db,scopes)=>{
  const org=req.params.org;if(!uuid(org))throw new Refusal(400);authorize(scopes,org,false);
  const departments=(await db.query('SELECT id,code,name,active FROM codex_staging.iam_departments WHERE organization_id=$1 ORDER BY name,id',[org])).rows;
  const positions=(await db.query('SELECT id,department_id,title,active FROM codex_staging.iam_positions WHERE organization_id=$1 ORDER BY title,id',[org])).rows;
  return{body:{departments,positions}};
 }));
 app.post('/api/staging/iam/organizations/:org/structure',run(async(req,db,scopes)=>{
  const org=req.params.org;if(!uuid(org))throw new Refusal(400);authorize(scopes,org,true);
  const b=req.body;if(!b||typeof b!=='object'||Array.isArray(b))throw new Refusal(400);
  const {kind,action,id,active}=b;let result;
  if(!['department','position'].includes(kind)||!['create','update'].includes(action))throw new Refusal(400);
  const keys=kind==='department'?(action==='create'?['kind','action','code','name']:['kind','action','id','name','active']):(action==='create'?['kind','action','department_id','title']:['kind','action','id','title','active']);
  if(Object.keys(b).some(k=>!keys.includes(k))||keys.some(k=>!(k in b)))throw new Refusal(400);
  if(action==='update'&&(!uuid(id)||typeof active!=='boolean'))throw new Refusal(400);
  if(kind==='department'){
   if(!label(b.name)||action==='create'&&!code(b.code))throw new Refusal(400);
   if(action==='create')result=await db.query('INSERT INTO codex_staging.iam_departments(organization_id,code,name) VALUES($1,$2,$3) RETURNING id',[org,b.code,b.name.trim()]);
   else result=await db.query('UPDATE codex_staging.iam_departments SET name=$3,active=$4 WHERE organization_id=$1 AND id=$2 RETURNING id',[org,id,b.name.trim(),active]);
  }else{
   if(!label(b.title)||action==='create'&&!uuid(b.department_id))throw new Refusal(400);
   if(action==='create')result=await db.query('INSERT INTO codex_staging.iam_positions(organization_id,department_id,title) SELECT organization_id,id,$3 FROM codex_staging.iam_departments WHERE organization_id=$1 AND id=$2 AND active RETURNING id',[org,b.department_id,b.title.trim()]);
   else result=await db.query('UPDATE codex_staging.iam_positions SET title=$3,active=$4 WHERE organization_id=$1 AND id=$2 AND (NOT $4 OR EXISTS(SELECT 1 FROM codex_staging.iam_departments d WHERE d.id=department_id AND d.organization_id=$1 AND d.active)) RETURNING id',[org,id,b.title.trim(),active]);
  }
  if(!result.rowCount)throw new Refusal(404);
  const subject=result.rows[0].id;
  await recordAudit(db,req.account.id,org,kind+'_'+action,subject);
  return{status:action==='create'?201:200,body:{id:subject}};
 }));
}
