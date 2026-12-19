const $=id=>document.getElementById(id), money=n=>'₹'+n.toLocaleString('en-IN')
let data,selected=new Set(),loading=false,end=0,key,previous=''
let tasks=Promise.resolve()
function request(...args){
 tasks=tasks.then(()=>execute(...args))
 return tasks
}
async function execute(path='state',body={}){
 if(loading)return
 loading=true
 try{
  const result=await (await fetch('/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})).json()
  if(result.error){$('message').textContent=result.error;return}
  if(result.authenticated===undefined)return
  if(path!=='state'||!data||$('message').textContent.startsWith('Connection'))$('message').textContent=''
  if(data?.until&&!result.until&&path==='state')$('message').textContent='Your hold has ended. Check My tickets or select again.'
  data=result
  $('account').textContent=data.authenticated?'Sign out':'Sign in'
  if(data.waiting)$('message').textContent='Waiting room · Position '+data.waiting+'. You can reserve when admitted.'
  else if($('message').textContent.startsWith('Waiting room'))$('message').textContent=''
  end=Date.now()+data.until-data.now
  if(path!=='state'||data.until)selected.clear()
  for(const id of selected)if(!data.seats.some(s=>s.id===id&&s.state==='free')){selected.delete(id);$('message').textContent='A selected seat became unavailable.'}
  render()
  if(path==='pay')show(true)
 }catch{$('message').textContent='Connection interrupted. Retrying…'}
 finally{loading=false}
}
function render(){
 const signature=JSON.stringify([data.seats,[...selected],data.until,data.authenticated,data.waiting])
 if(signature===previous)return
 previous=signature
 const seats=data.seats,chosen=seats.filter(s=>s.state==='mine'||selected.has(s.id))
 $('available').textContent=seats.filter(s=>s.state==='free').length+' open'
 $('map').innerHTML=[...'ABCDEFGH'].map((r,i)=>{
 const group=seats.filter(s=>s.id.startsWith(r))
 return ([0,2,6].includes(i)?'<div class="tier">'+({0:'Front row',2:'Premium',6:'Standard'})[i]+' · '+money(group[0].price)+'</div>':'')+'<div class="row">'+r+group.map(s=>'<button aria-label="Seat '+s.id+' '+s.state+'" data-id="'+s.id+'" class="'+(chosen.includes(s)?'selected':s.state)+'" '+(data.until||s.state!=='free'?'disabled':'')+'>'+s.id.slice(1)+'</button>').join('')+'</div>'
 }).join('')
 $('summary').innerHTML=(data.until?'<p>Reserved for <b id="time"></b></p>':'')+(chosen.length?chosen.map(s=>line('Seat '+s.id,money(s.price))).join(''):'<p>Select up to 6 seats on the map.</p>')+'<hr>'+line('Total',money(chosen.reduce((a,s)=>a+s.price,0)))+(data.until?'<button class="primary" id="pay">Pay · Test mode</button><button id="decline">Simulate decline</button><button id="release">Release seats</button>':'<button class="primary" id="hold" '+(!chosen.length||data.waiting?'disabled':'')+'>'+(data.authenticated?'Reserve for '+data.ttl/60000+' min':'Sign in to reserve')+'</button>')
 if(data.until){
 key=crypto.randomUUID()
 for(const id of ['pay','decline','release'])$(id).onclick=()=>request(id==='release'?id:'pay',{key,until:data.until,result:id==='pay'?'approve':'decline'})
 tick()
 }else $('hold').onclick=()=>data.authenticated?request('hold',{ids:[...selected]}):openAuth()
}
function line(a,b){return '<div class="line"><span>'+a+'</span><b>'+b+'</b></div>'}
$('map').onclick=e=>{
 const id=e.target.dataset.id
 if(!id||loading)return
 $('message').textContent=''
 if(!selected.delete(id)&&selected.size<6)selected.add(id)
 render()
}
function tick(){
 const n=Math.max(0,Math.ceil((end-Date.now())/1000))
 if($('time'))$('time').textContent=Math.floor(n/60)+':'+String(n%60).padStart(2,'0')
}
function show(tickets){
 if(!data)return
 const sold=data.seats.filter(s=>s.state==='sold')
 $('details').innerHTML=tickets?'<h2>My tickets</h2>'+(data.tickets.map(t=>'<hr>Neon Nights · Prism Hall<br>20 Mar 2027 · 7:30 PM'+line(t.ids,money(t.total))+'<img alt="Demo ticket QR" src="/qr/'+t.ticket+'"><p>'+t.ticket+'</p>').join('')||'<p>No bookings on this account yet.</p>'):'<h2>Event snapshot</h2><hr>'+line('Active accounts',data.online)+line('Sold incl. demo seats',sold.length)+line('On hold',data.seats.filter(s=>['busy','mine'].includes(s.state)).length)+line('Sold value incl. demo',money(sold.reduce((a,s)=>a+s.price,0)))
 $('details').parentNode.showModal()
}
$('tickets').onclick=()=>data?.authenticated?show(true):openAuth()
$('stats').onclick=()=>show(false)
$('close').onclick=()=>$('close').parentNode.close()
request()
setInterval(()=>request(),12000)
setInterval(tick,250)
let registering=false
function mode(flag){
 registering=flag
 $('heading').textContent=$('submit').textContent=flag?'Create account':'Sign in'
 $('switch').textContent=flag?'Already registered? Sign in':'Create an account'
 $('password').autocomplete=flag?'new-password':'current-password'
 $('error').textContent=''
}
function openAuth(){mode(false);$('auth').showModal()}
$('cancel').onclick=()=>$('auth').close()
$('switch').onclick=()=>mode(!registering)
async function account(action,input={}){
 const response=await fetch('/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)})
 const result=await response.json()
 if(!response.ok)throw Error(result.error)
}
$('account').onclick=async()=>{
 if(!data?.authenticated)return openAuth()
 try{await account('logout');location.reload()}catch(e){$('message').textContent=e.message}
}
$('credentials').onsubmit=async e=>{
 e.preventDefault()
 $('submit').disabled=true
 try{
  await account(registering?'register':'login',{email:$('email').value,password:$('password').value})
  $('password').value=''
  $('auth').close()
  $('message').textContent=''
  await request()
 }catch(e){$('error').textContent=e.message}
 finally{$('submit').disabled=false}
}
function connect(){
 const socket=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/live')
 socket.onopen=()=>$('live').textContent='● Live'
 let timer
 socket.onmessage=()=>{if(!timer)timer=setTimeout(()=>{timer=null;request()},100)}
 socket.onclose=()=>{$('live').textContent='Reconnecting';setTimeout(connect,2500)}
}
connect()
