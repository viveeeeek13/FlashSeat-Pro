import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {randomUUID,scrypt,timingSafeEqual} from 'node:crypto'
import {promisify} from 'node:util'
import {Pool} from 'pg'
import {createClient} from 'redis'
import {WebSocketServer} from 'ws'
import QR from 'qrcode'

const origin=process.env.PUBLIC_ORIGIN || process.env.RENDER_EXTERNAL_URL
const publicOrigin=origin && new URL(origin).origin
const secure=publicOrigin?.startsWith('https://')
const db=new Pool(process.env.DATABASE_URL?{connectionString:process.env.DATABASE_URL}:{database:'flash'})
db.on('error',e=>console.error('Idle PostgreSQL connection closed',e.name))
await db.query(readFileSync('schema.sql','utf8'))
const redis=createClient({url:process.env.REDIS_URL,disableOfflineQueue:true})
const sub=redis.duplicate()
for(const c of [redis,sub]){c.on('error',e=>console.error(e.message));await c.connect()}
const sockets=new WebSocketServer({noServer:true,maxPayload:1024})
await sub.subscribe('inventory',()=>{
 for(const s of sockets.clients)if(s.readyState===1)s.send('refresh')
})
const ttl=Number(process.env.HOLD_MS||300000)
const capacity=Number(process.env.CAPACITY||100)
const clock='floor(extract(epoch from clock_timestamp())*1000)::bigint'
class Problem extends Error{
 status:number
 constructor(message:string,status=409){super(message);this.status=status}
}
const hash=promisify(scrypt)
async function authenticate(path:string,input:any){
 const email=String(input.email).trim().toLowerCase()
 const password=input.password
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||typeof password!=='string'||password.length<10||password.length>128)
  throw new Problem('Enter a valid email and a 10–128 character password.',400)
 const key='attempts:'+email
 if(await redis.incr(key)===1)await redis.expire(key,300)
 else if(Number(await redis.get(key))>10)throw new Problem('Try again in five minutes.',429)
 const existing=(await db.query('SELECT * FROM users WHERE email=$1',[email])).rows[0]
 const id=existing?.id||randomUUID()
 const digest=await hash(password,id,64) as Buffer
 if(path==='/register'){
  const inserted=await db.query('INSERT INTO users VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[id,email,digest.toString('hex')])
  if(!inserted.rowCount)throw new Problem('Email already registered. Sign in instead.')
 }else if(!existing||!timingSafeEqual(digest,Buffer.from(existing.digest,'hex')))throw new Problem('Incorrect email or password.',401)
 const token=randomUUID()
 await redis.set('session:'+token,id,{EX:86400})
 return token
}
// The score records arrival order. A second sorted set tracks idle clients.
async function admission(id:string){
 const rank=await redis.eval(`
 local stale=redis.call('ZRANGEBYSCORE','seen',0,ARGV[2]-35000)
 for _,v in ipairs(stale) do
 redis.call('ZREM','seen',v)
 redis.call('ZREM','line',v)
 end
 redis.call('ZADD','seen',ARGV[2],ARGV[1])
 redis.call('ZADD','line','NX',redis.call('INCR','sequence'),ARGV[1])
 return redis.call('ZRANK','line',ARGV[1])`,{arguments:[id,String(Date.now())]})
 return Math.max(0,Number(rank)+1-capacity)
}
async function change(id:string,path:string,input:any){
 const c=await db.connect()
 try{
  await c.query('BEGIN')
  await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[id])
  if(path==='/hold'){
   const ids=input.ids
   if(!Array.isArray(ids)||!ids.length||ids.length>6||new Set(ids).size!==ids.length||ids.some(x=>typeof x!=='string'))throw new Problem('Choose 1–6 seats.')
   if((await c.query('SELECT 1 FROM seats WHERE owner=$1 AND expires>'+clock,[id])).rowCount)throw new Problem('Finish your current reservation first.')
   await c.query('SELECT id FROM seats WHERE id=ANY($1) ORDER BY id FOR UPDATE',[ids])
   const updated=await c.query('UPDATE seats SET owner=$1,expires=$2 WHERE id=ANY($3) AND ticket IS NULL AND (owner IS NULL OR expires<='+clock+')',[id,Date.now()+ttl,ids])
   if(updated.rowCount!==ids.length)throw new Problem('Seat unavailable. Please choose again.')
  }else{
   if(!Number.isSafeInteger(input.until))throw new Problem('Invalid reservation.')
   if(path==='/release'){
    await c.query('UPDATE seats SET owner=NULL,expires=NULL WHERE owner=$1 AND expires=$2',[id,input.until])
   }else{
    if(input.result!=='approve')throw new Problem('Payment declined. Your hold remains active.')
    if(typeof input.key!=='string'||!/^[a-f0-9-]{36}$/.test(input.key))throw new Problem('Invalid payment reference.')
    const ticket=id+'-'+input.key
    if(!(await c.query('SELECT 1 FROM seats WHERE ticket=$1',[ticket])).rowCount){
     const locked=await c.query('SELECT id FROM seats WHERE owner=$1 AND expires=$2 ORDER BY id FOR UPDATE',[id,input.until])
     const paid=await c.query('UPDATE seats SET ticket=$3,expires=NULL WHERE owner=$1 AND expires=$2 AND expires>'+clock,[id,input.until,ticket])
     if(!paid.rowCount||paid.rowCount!==locked.rowCount)throw new Problem('Hold expired or changed.')
    }
   }
  }
  await c.query('COMMIT')
 }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
 await redis.publish('inventory','changed')
}
async function snapshot(id:string|null){
 const now=Date.now()
 const rows=(await db.query(`SELECT id,price,CASE WHEN ticket IS NOT NULL THEN 'sold'
 WHEN expires IS NULL OR expires<=$2 THEN 'free' WHEN owner=$1 THEN 'mine' ELSE 'busy' END state,
 CASE WHEN owner=$1 THEN expires END deadline, CASE WHEN owner=$1 THEN ticket END code
 FROM seats ORDER BY left(id,1),substring(id,2)::int`,[id,now])).rows
 const tickets=Array.from(new Set(rows.map(r=>r.code).filter(Boolean))).map(ticket=>{
  const group=rows.filter(r=>r.code===ticket)
  return {ticket,ids:group.map(r=>r.id).join(', '),total:group.reduce((n,r)=>n+r.price,0)}
 })
 return {authenticated:!!id,now,ttl,tickets,online:await redis.zCount('seen',now-35000,'+inf'),
 until:Number(rows.find(r=>r.state==='mine')?.deadline)||undefined,
 seats:rows.map(({id,price,state})=>({id,price,state}))}
}
const server=createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store')
 res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; object-src 'none'")
 const path=req.url||'/'
 const json=(value:unknown,status=200)=>{
  res.writeHead(status,{'Content-Type':'application/json'})
  res.end(JSON.stringify(value))
 }
 try{
  if(path==='/health')return json({ready:redis.isReady && sub.isReady},redis.isReady && sub.isReady?200:503)
  if(['/','/app.js','/style.css'].includes(path)){
   res.setHeader('Content-Type',path==='/'?'text/html; charset=utf-8':path.endsWith('js')?'text/javascript':'text/css')
   return res.end(readFileSync('public'+(path==='/'?'/index.html':path)))
  }
  const token=req.headers.cookie?.match(/(?:^|; )flashpro=([a-f0-9-]{36})/)?.[1]
  const id=token?await redis.get('session:'+token):null
  if(path.startsWith('/qr/')&&id&&(await db.query('SELECT 1 FROM seats WHERE owner=$1 AND ticket=$2',[id,path.slice(4)])).rowCount){
   res.setHeader('Content-Type','image/png')
   return res.end(await QR.toBuffer('FlashSeat:'+path.slice(4)))
  }
  if(req.method!=='POST'||req.headers['content-type']!=='application/json'||!['/state','/hold','/pay','/release','/login','/register','/logout'].includes(path))return json({error:'Unknown endpoint'},404)
  let body=''
  req.setEncoding('utf8')
  for await(const part of req){body+=part;if(body.length>4096)throw new Problem('Request too large',413)}
  const input=JSON.parse(body)
  if(!input||typeof input!=='object')throw new Problem('Invalid input',400)
  if(['/login','/register','/logout'].includes(path)){
   const next=path==='/logout'?'':await authenticate(path,input)
   if(token)await redis.del('session:'+token)
   res.setHeader('Set-Cookie','flashpro='+next+'; HttpOnly; SameSite=Strict; Path=/; Max-Age='+(next?86400:0)+(secure?'; Secure':''))
   return json({ok:true})
  }
  if(!id&&path!=='/state')throw new Problem('Please sign in.',401)
  if(id){
   const waiting=await admission(id)
   if(waiting&&path==='/hold')throw new Problem('Waiting room position '+waiting)
   if(path!=='/state')await change(id,path,input)
   return json({...await snapshot(id),waiting})
  }
  json(await snapshot(null))
 }catch(e){
  if(e instanceof Problem)return json({error:e.message},e.status)
  if(e instanceof SyntaxError)return json({error:'Invalid JSON'},400)
  console.error(e);json({error:'Service unavailable. Refresh before retrying.'},503)
 }
})
server.on('upgrade',(req,socket,head)=>{
 if(req.url!=='/live'||req.headers.origin!==(publicOrigin||'http://'+req.headers.host))return socket.destroy()
 sockets.handleUpgrade(req,socket,head,s=>{s.on('error',()=>s.terminate());s.send('refresh')})
})
setInterval(async()=>{
 try{
  if(!sockets.clients.size)return
  const freed=await db.query('UPDATE seats SET owner=NULL,expires=NULL WHERE expires<='+clock)
  if(freed.rowCount)await redis.publish('inventory','expired')
 }catch(e){console.error(e)}
},1000)
server.listen(Number(process.env.PORT||4174),'0.0.0.0',()=>console.log('FlashSeat Pro ready'))
