import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {WebSocket} from 'ws'
import {setTimeout as delay} from 'node:timers/promises'
const base=process.env.TEST_URL
if(!base)throw Error('Run ./verify.sh to use an isolated test stack')
function client(){
 let cookie=''
 const credentials={email:randomUUID()+'@example.org',password:randomUUID()}
 async function post(path:string,body:any={}){
  const r=await fetch(base+'/'+path,{method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify(body)})
  cookie=r.headers.get('set-cookie')?.split(';')[0]||cookie
  return await r.json() as any
 }
 return {post,credentials}
}
const buyers=Array.from({length:50},client)
assert.ok((await buyers[0].post('hold',{ids:['A1']})).error)
for(let i=0;i<50;i+=5)await Promise.all(buyers.slice(i,i+5).map(async c=>assert.ok((await c.post('register',c.credentials)).ok)))
const states=await Promise.all(buyers.map(c=>c.post('state')))
const [a,b]=states[0].seats.filter((s:any)=>s.state==='free').map((s:any)=>s.id)
const socket=new WebSocket(base.replace('http','ws')+'/live',{origin:base})
await once(socket,'message')
const notification=once(socket,'message',{signal:AbortSignal.timeout(5000)})
const races=await Promise.all(buyers.map(c=>c.post('hold',{ids:[a]})))
await notification
socket.close()
assert.equal(races.filter(r=>r.until).length,1)
assert.equal(races.filter(r=>r.error?.startsWith('Seat unavailable')).length,49)
const i=races.findIndex(r=>r.until)
const winner=buyers[i],other=buyers[(i+1)%50]
assert.ok((await other.post('hold',{ids:[b,a]})).error)
const hold=await other.post('hold',{ids:[b]})
assert.ok(hold.until)
const form={key:randomUUID(),until:races[i].until,result:'approve'}
assert.ok((await winner.post('pay',{...form,result:'decline'})).error)
for(let j=0;j<2;j++)assert.equal((await winner.post('pay',form)).tickets.length,1)
assert.equal((await other.post('state')).tickets.length,0)
const extra=client()
await extra.post('register',extra.credentials)
assert.equal((await extra.post('state')).waiting,1)
assert.ok((await extra.post('hold',{ids:[b]})).error)
await winner.post('logout')
assert.equal((await winner.post('state')).authenticated,false)
assert.ok((await winner.post('login',{...winner.credentials,password:randomUUID()})).error)
assert.ok((await winner.post('login',winner.credentials)).ok)
assert.equal((await winner.post('state')).tickets.length,1)
await delay(4100)
assert.ok((await other.post('pay',{...form,until:hold.until})).error)
assert.ok((await other.post('hold',{ids:[a]})).error)
const again=await other.post('hold',{ids:[b]})
assert.ok(again.until)
assert.equal((await other.post('release',{until:again.until})).until,undefined)
console.log('PASS: 50 authenticated buyers, 1 winner, 49 conflicts. WebSocket, queue, rollback, payment retry, privacy, re-login, expiry and release passed.')
