const {chromium}=require('playwright'),fs=require('node:fs'),assert=require('node:assert/strict')
const {createServer}=require('../backend/server.cjs')
const dataDir=fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'markai-'))
if(process.env.PROVIDER)process.loadEnvFile('.env.local')
const server=createServer({dataDir,agentEnv:process.env.PROVIDER?process.env:{MARK_AI_LOCAL:'1'}})
server.listen(0,'127.0.0.1',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try {
 const p=await browser.newPage({viewport:{width:1440,height:900}})
 const origin='http://127.0.0.1:'+server.address().port
 const responses=[],posts=[],errors=[]
 p.setDefaultTimeout(55000)
 p.on('pageerror',e=>errors.push(e.message))
 p.on('request',r=>{if(r.method()==='POST')posts.push(r.postDataJSON())})
 p.on('response',async r=>{if(r.url().endsWith('/api/agent')&&r.request().method()==='POST'){let v=await r.json().catch(()=>null);responses.push(v);console.log(r.status(),v)}})
 const click=sel=>p.click('#'+sel),shot=async n=>{await p.waitForTimeout(160);await p.screenshot({path:'qa/ai'+n+'.png',fullPage:true})}
 await p.goto(origin);await shot(0);await click('agent');await click('declineAI');assert.equal(posts.length,0)
 await click('agent');await shot('consent');await click('allowAI')
 const lines=['今天和妈妈在江边看了晚霞','希望以后还能一起沿着江堤散步','十年后的你，还常常陪她看日落吗？']
 for(const [i,s] of lines.entries()){
 const response=i===0?p.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/api/agent')):null
 await p.fill('#answer',s);await click('next');if(response)assert.equal((await response).status(),200);await p.waitForSelector('#thinking',{state:'detached'});await shot(i+1)
 assert.equal(posts.length,1);assert.deepEqual(posts[0],{answers:[lines[0]],consent:true})
 if(i<2)assert.equal(await p.innerText('.ask h2'),responses[0][i?'future':'question'])
 }
 const body=await p.inputValue('#edit')
 for(const text of lines)assert.ok(body.includes(text))
 await click('swap');assert.notEqual(await p.inputValue('#edit'),body)
 await p.fill('#edit','原话版的修改')
 await click('next');await click('prev')
 assert.equal(await p.innerText('#swap'),'用 AI 整理版')
 assert.equal(await p.inputValue('#edit'),'原话版的修改')
 await click('swap');assert.equal(await p.inputValue('#edit'),body)
 const img=await p.getAttribute('#poster','src');assert.ok(img.startsWith('data:image/jpeg;base64,'))
 await p.setViewportSize({width:390,height:844});await p.click('[data-mode=dark]');await shot('mobile')
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390)
 await click('next')
 const pass=require('node:crypto').randomUUID()
 await p.fill('#pass',pass);await p.fill('#repeat',pass);await click('store');assert.equal(posts.length,1)
 await p.check('#consent');await click('store');await p.waitForSelector('#link')
 assert.equal(posts.length,2);assert.ok(!JSON.stringify(posts[1]).includes(lines[0]));await click('test')
 await p.fill('#key',pass);await p.click('#unlock button');await p.waitForSelector('#relock')
 assert.equal(await p.textContent('#lines'),body);assert.equal(await p.getAttribute('#poster','src'),img)
 await p.goto(origin);await click('agent');await click('allowAI');await p.route('**/api/agent',r=>r.fulfill({status:429,json:{error:'limit'}}))
 await p.fill('#answer','我想学游泳');await click('next');await p.waitForSelector('#thinking',{state:'detached'})
 assert.equal(await p.getAttribute('#agent','aria-pressed'),'false')
 assert.match(await p.textContent('#lines'),/学游泳/)
 assert.deepEqual(errors,[]);console.log('AI E2E PASS')
 }catch(e){console.error(e.message.slice(0,350));process.exitCode=1}finally{await browser.close();server.close()}
})
