import {training,mountParking} from './rooms.mjs'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const routes={}
mountParking({get(){},post(path,handler){routes[path]=handler}})
const nodes={}
const scope=vm.createContext({
 sessionStorage:{getItem:()=>'',setItem(){}},
 document:{getElementById:k=>nodes[k]??={},addEventListener(){}},
 fetch:async(path,opts)=>{
  assert.equal(opts.method,'POST')
  let payload
  routes[path]({body:JSON.parse(opts.body),is:t=>opts.headers['Content-Type']===t,get:k=>k==='sec-fetch-site'?'same-origin':''},{set(){},json(data){payload=data}})
  return {ok:true,json:async()=>payload}
 }
})
const run=s=>vm.runInContext(s,scope)
run(readFileSync(new URL('../../client/public/parking-test.html',import.meta.url),'utf8').split('<script>')[1].split('</script>')[0])
function check(needle){
 assert.ok(nodes.app.innerHTML.includes(needle),needle+' '+nodes.notice?.textContent)
 for(const a of Object.values(nodes))for(const [,handler] of (a.innerHTML||'').matchAll(/onclick="([^"]+)"/g))new Function(handler)
}
check('Start practice')
await run('sync(null,true)')
check('DEMO101')
await run("sync({kind:'Entry',plate:'TEST2',type:'SUV',segment:'Commercial'})")
check('<svg')
assert.ok(!nodes.app.innerHTML.includes('Simulate payment'))
run("role=page='Security';render()")
check('Release vehicle')
await run("sync({kind:'Exit',id:focusId})")
assert.ok(nodes.notice?.textContent.includes('blocked'))
run("role=page='Finance';render()")
check('Simulate payment')
await run("sync({kind:'Payment',id:focusId,amount:300})")
check('Payment receipt')
await run("role=page='Security';sync({kind:'Exit',id:focusId})")
check('Released')
run("role='Owner';go('Owner')")
check('Outstanding')
run("go('Audit')")
check('Blocked exit')
