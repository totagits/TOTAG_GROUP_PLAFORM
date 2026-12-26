const initialRates={'Motorcycle':50,'Sedan':200,'SUV':300,'Pickup':400,'Minibus':500,'Light truck':600,'Heavy truck':1000,'Trailer':1500}
export const day=86400000
export function balance(t,now){
  const days=Math.max(1,Math.ceil(((t.exit||now)-t.at)/day))
  return {days,due:days*t.rate-t.paid-t.credit}
}
export function apply(events){
  const tickets={},counts=[],survey=[]
  const rates={...initialRates}
  for(const a of events){
    if(a.kind==='Rate deleted'||(a.kind==='Rate edited'&&a.previous!==a.type)) delete rates[a.previous]
    if(a.kind==='Rate issued'||a.kind==='Rate edited') rates[a.type]=a.rate
    if(a.kind==='Entry') tickets[a.id]={...a,paid:0,credit:0}
    if(a.kind==='Payment') tickets[a.id].paid+=a.amount
    if(a.kind==='Credit') tickets[a.id].credit+=a.amount
    if(a.kind==='Hold') tickets[a.id].hold=a.reason
    if(a.kind==='Clear') delete tickets[a.id].hold
    if(a.kind==='Exit') tickets[a.id].exit=a.at
    if(a.kind==='Count') counts.push(a)
    if(a.kind==='Survey') survey.push(a)
  }
  const active=Object.values(tickets).filter(t=>!t.exit)
  return {tickets,counts,survey,active,rates}
}
export function record(events,input,role,at=Date.now(),capacity=24){
  function check(ok,msg){if(!ok)throw Error(msg)}
  const {kind,type,amount,segment,reason}=input
  const {tickets,active,rates}=apply(events)
  const id=input.id
  const e={kind,at,role}
  check(['Owner','Gate','Finance','Security'].includes(role),'Sign in again')
  if(['Rate issued','Rate edited','Rate deleted'].includes(kind)){
    check(role==='Owner','Only the Owner can manage rates.')
    const previous=kind==='Rate issued'?null:input.previous
    if(kind!=='Rate issued')check(typeof previous==='string'&&Object.hasOwn(rates,previous),'Refresh the rates list.')
    const before=previous===null?null:rates[previous]
    if(kind==='Rate deleted')return {...e,previous,before,rate:null}
    const name=typeof type==='string'?type.trim().replace(/ +/g,' '):''
    check(/^[A-Za-z0-9][A-Za-z0-9 ()&+./-]{0,39}$/.test(name)&&!Object.hasOwn(Object.prototype,name),'Enter a vehicle class of up to 40 characters, starting with a letter or number.')
    check(!Object.keys(rates).some(k=>k!==previous&&k.toLowerCase()===name.toLowerCase()),'That vehicle class already exists. Use Edit.')
    check(Number.isSafeInteger(input.rate)&&input.rate>=1&&input.rate<=99999999,'Enter a daily USD rate between 0.01 and 999999.99.')
    check(previous!==name||before!==input.rate,'Change the vehicle class or daily rate first.')
    return {...e,previous,before,type:name,rate:input.rate}
  }
  if(kind==='Entry'||kind==='Survey'){
    check(typeof type==='string'&&Object.hasOwn(rates,type),'Select a vehicle class')
    check(['Private crossing','Commercial','Other'].includes(segment),'Select a purpose')
    Object.assign(e,{type,segment,rate:rates[type]})
  }
  if(kind==='Entry'){
    const plate=String(input.plate||'').toUpperCase().replace(/[ -]/g,'')
    check(/^[A-Z0-9]{2,16}$/.test(plate),'Enter 2–16 letters or digits')
    check(!active.some(t=>t.plate===plate),'Already parked under this plate')
    const photo=input.photo||''
    check(!photo||(typeof photo==='string'&&photo.length<120000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo)),'Photo too large or invalid')
    const available=Array.from({length:capacity},(_,i)=>'B'+String(i+1).padStart(2,'0')).filter(b=>!active.some(t=>t.bay===b))
    const bay=input.bay||available[0]
    check(available.includes(bay),'This bay is unavailable. Select another space.')
    return {...e,plate,photo,bay,id:'BW-'+String(events.length+1).padStart(6,'0')}
  }
  if(kind==='Survey'){
    check(['Yes','No','Unsure'].includes(input.answer)&&Number.isInteger(input.days)&&input.days>=1&&input.days<=365,'Check stay and answer')
    return {...e,answer:input.answer,days:input.days}
  }
  if(kind==='Count'){
    check(Number.isInteger(input.count)&&input.count>=0&&input.count<=9999,'Invalid count')
    return {...e,count:input.count,expected:active.length}
  }
  check(typeof id==='string'&&active.some(t=>t.id===id),'Ticket closed or missing')
  const {due}=balance(tickets[id],at)
  if(kind==='Hold'||kind==='Clear'){
    check(kind==='Hold'?!tickets[id].hold:!!tickets[id].hold,'Check the current hold status.')
    check(typeof reason==='string'&&reason.trim().length>=4&&reason.length<=100,'Enter a reason, 4–100 characters.')
    return {...e,id,reason:reason.trim()}
  }
  if(kind==='Exit'){
    if(due||tickets[id].hold)return {...e,id,kind:'Blocked exit',due,held:!!tickets[id].hold}
    const photo=input.photo||''
    check(!photo||(typeof photo==='string'&&photo.length<120000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo)),'Exit photo too large or invalid')
    return {...e,id,kind:'Exit',due,held:false,photo}
  }
  check(Number.isSafeInteger(amount)&&amount>0&&amount<=due,'Balance changed. Review the ticket.')
  if(kind==='Credit'){
    check(role==='Owner'&&typeof reason==='string'&&reason.trim().length>=4&&reason.length<=100,'Owner and reason required')
    return {...e,id,amount,reason}
  }
  check(kind==='Payment'&&amount===due,'The amount must match the current balance.')
  return {...e,id,amount,reference:'TEST-'+(events.length+1)}
}


