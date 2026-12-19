import QR from 'qrcode'
const ttl=300000
const seats=Array.from({length:112},(_,n)=>{
 const row=Math.floor(n/14),j=n%14+1
 return {id:'ABCDEFGH'[row]+j,price:row<2?2499:row<6?1499:799,state:(row*17+j*7)%13<3?'sold':'free'}
})
let until
const tickets=[]
async function preview(path,body){
 const now=Date.now()
 function finish(state){
  seats.filter(s=>s.state==='mine').forEach(s=>s.state=state)
  until=undefined
 }
 if(until<=now)finish('free')
 if(path==='hold'&&!until){
  for(const s of seats)if(body.ids.includes(s.id)&&s.state==='free')s.state='mine'
  until=now+ttl
 }
 if(path==='release')finish('free')
 if(path==='pay'&&until){
  if(body.result==='decline')return {error:'Payment declined. Your hold remains active.'}
  const held=seats.filter(s=>s.state==='mine')
  const ticket=crypto.randomUUID()
  tickets.push({ticket,ids:held.map(s=>s.id).join(', '),total:held.reduce((n,s)=>n+s.price,0),qr:await QR.toDataURL('FlashSeat:'+ticket)})
  finish('sold')
 }
 return {now,ttl,seats,tickets,until,authenticated:true,online:1}
}
