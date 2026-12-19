import {readFileSync,writeFileSync,copyFileSync} from 'node:fs'
import {build} from 'esbuild'
const read=p=>readFileSync(p,'utf8')
const html=read('public/index.html').replace('/style.css','style.css').replace('/app.js','app.js')
 .replace(/<dialog id="auth"[\s\S]*?<\/dialog>/,'').replace('Connecting','Browser demo').replace('Sign in','Reset demo')
 .replace('Demo event · Simulated payments only','Simulated checkout · Data resets on reload<br><br><a href="https://github.com/viveeeeek13/FlashSeat-Pro">Explore the full-stack source ↗</a>')
writeFileSync('docs/index.html',html)
copyFileSync('public/style.css','docs/style.css')
const js=read('public/app.js').split('let registering')[0]
 .replace(/const result=await .*fetch.*/, 'const result=await preview(path,body)')
 .replace(/.*account.*textContent.*/,'')
 .replace('src="/qr/\'+t.ticket','src="\'+t.qr')
 .replace('12000','1000')
await build({stdin:{contents:read('preview.mjs')+'\n'+js+"\n$('account').onclick=()=>location.reload()",resolveDir:process.cwd()},bundle:true,minify:true,outfile:'docs/app.js'})
