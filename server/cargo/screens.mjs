import {mountParking} from './rooms.mjs'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const routes={}
mountParking({get(){},post(path,handler){routes[path]=handler}})
const nodes={modal:{showModal(){this.open=true},close(){this.open=false}}}
const scope=vm.createContext({navigator:{userAgent:'test'},
 sessionStorage:{getItem:()=>'',setItem(){}},crypto,AbortSignal,
 setInterval(){},setTimeout(){},clearTimeout(){},window:{scrollTo(){}},
 document:{getElementById:k=>nodes[k]??={},addEventListener(){}},
 fetch:async(path,opts)=>{
  if(path.endsWith('/status'))return {json:async()=>({enabled:false})}
  assert.equal(opts.method,'POST')
  let payload
  routes[path]({body:JSON.parse(opts.body),is:t=>opts.headers['Content-Type']===t,get:k=>k==='sec-fetch-site'?'same-origin':''},{set(){},json(data){payload=data}})
  return {ok:true,headers:{get:()=> 'application/json'},json:async()=>payload}
 }
})
const run=s=>vm.runInContext(s,scope)
run(readFileSync(new URL('../../client/public/parking-test.html',import.meta.url),'utf8').split('<script>')[1].split('</script>')[0])
function check(needle,k='body'){
 assert.ok(nodes[k]?.innerHTML?.includes(needle),needle+' '+nodes.toast?.textContent)
}
check('Start practice','root')
await run('sync(null,true)')
check('DEMO101')
await run("sync({kind:'Entry',plate:'TEST2',type:'SUV',segment:'Commercial'})")
check('<svg','modal')
assert.ok(!nodes.modal.innerHTML.includes('Simulate payment'))
run("role='Security';ticket(focusId)")
check('Release vehicle','modal')
await run("sync({kind:'Exit',id:focusId})")
assert.ok(nodes.error.textContent.includes('blocked'))
run("role='Finance';ticket(focusId)")
check('Simulate payment','modal')
await run("sync({kind:'Payment',id:focusId,amount:300})")
check('Parking receipt','modal')
await run("role='Security';sync({kind:'Exit',id:focusId})")
check('Released','modal')
run("role='Owner';go('Overview')")
check('Outstanding')
run("go('Audit log')")
check('Blocked exit')
run("for(const r of ['Owner','Gate','Finance','Security']){role=r;for(const p of pages())go(p)}")


run("role='Owner';go('Rates')")
check('Issue new rate','root')
check('/images/totag-logo.png','root')
run("rateDialog('issueRate')")
check('Daily rate','modal')
await run("sync({kind:'Rate issued',type:'Van',rate:475})")
check('$4.75')
await run("sync({kind:'Rate edited',previous:'Van',type:'Van',rate:625})")
run("role='Gate';go('Rates')")
assert.ok(!nodes.body.innerHTML.includes('editRate'))
run("arrival()")
check('Van · $6.25','modal')
await run("role='Owner';sync({kind:'Rate deleted',previous:'Van'})")
check('Rate deleted')
run("role='Gate';arrival()")
assert.ok(!nodes.modal.innerHTML.includes('Van ·'))
