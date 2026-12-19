// Run explicitly against an owned HTTPS deployment. Only deletes records created by this run.
// Node >=24 + Playwright + Chrome. Set JUDGE_AI=1 to include one real AI request.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {randomUUID}=require('node:crypto')
const origin=new URL(process.argv[2]).origin
assert.ok(origin.startsWith('https://'))
const output='qa/review'
fs.mkdirSync(output,{recursive:true})
const names=['01-接续对话','02-原话核对与编辑','03-本人确认','04-封存与NFC','05-私密开信']
const pause=ms=>new Promise(r=>setTimeout(r,ms))
const pass=()=>randomUUID().slice(0,14)
async function run(browser,mode){
 const mobile=mode==='mobile',ai=mode==='ai'
 const viewport=mobile?{width:375,height:812}:{width:1440,height:900}
 const context=await browser.newContext({viewport,colorScheme:mobile?'dark':'light',acceptDownloads:true,locale:'zh-CN'})
 const p=await context.newPage()
 p.setDefaultTimeout(12000)
 const started=Date.now(),errors=[],posts=[],thirdParty=[]
 let id='',deleted=false
 const key=pass(),click=s=>p.click('#'+s),fill=(s,t)=>p.fill('#'+s,t)
 const shot=async name=>{await p.evaluate(()=>document.fonts.ready);await pause(230);await p.screenshot({path:output+'/'+name+'.png',fullPage:true})}
 const safeShot=async i=>{if(!ai&&!mobile)await shot(names[i])}
 const a=['今天和妈妈在江边看了晚霞','希望以后还能一起沿着江堤散步','十年后的你，还常常陪她看日落吗？']
 const watch=page=>{
   page.on('pageerror',e=>errors.push(e.name))
   page.on('request',r=>{
     if(r.url().startsWith('http')&&new URL(r.url()).origin!==origin)thirdParty.push(new URL(r.url()).hostname)
     if(r.method()==='POST'&&r.url().startsWith(origin+'/api/'))posts.push({path:new URL(r.url()).pathname,data:r.postDataJSON()})
   })
 }
 watch(p)
 try{
  assert.equal((await p.goto(origin)).status(),200)
  await p.waitForSelector('#answer')
  assert.ok(await p.isVisible('.art-label'))
  assert.equal(await p.getAttribute('html','data-theme'),mobile?'dark':'light')
  await click('help');assert.equal(await p.locator('.resources a').count(),2);await click('close')
  if(mobile){
   await p.setViewportSize({width:320,height:740})
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
   await p.setViewportSize(viewport)
   await fill('answer','这条草稿不该留下');await p.reload()
   assert.equal(await p.inputValue('#answer'),'')
   a[0]='我和朋友吵架了，有些难过。'
   a[1]=''
   a[2]='我不想假装没关系。十年后，我还会记得那天吗？'
  }
  if(ai){
   await click('agent');await p.waitForSelector('#declineAI');await click('declineAI')
   assert.equal(posts.length,0)
   await click('agent');await p.waitForSelector('#allowAI')
   await shot('AI-授权');await click('allowAI')
  }
  const t=Date.now()
  const reply=ai?p.waitForResponse(r=>r.url()===origin+'/api/agent'&&r.request().method()==='POST',{timeout:65000}):null
  await p.locator('#answer').pressSequentially(a[0],{delay:110});await click('next')
  if(ai){
    await p.waitForSelector('#waitingTime')
    assert.match(await p.textContent('#waitingTime'),/^\d{2}:\d{2}$/)
    const r=await reply
    console.log('AI status',r.status(),'ms',Date.now()-t)
    assert.equal(r.status(),200)
    const result=await r.json()
    await p.waitForSelector('#thinking',{state:'detached'})
    assert.equal(await p.innerText('.ask h2'),result.question)
    assert.deepEqual(posts,[{path:'/api/agent',data:{consent:true,answers:[a[0]]}}])
    await shot('AI-追问')
  }else assert.match(await p.innerText('.ask h2'),mobile?/辛苦/:/家人/)
  if(mobile){
    await fill('answer','试试撤销跳过')
    p.once('dialog',d=>d.dismiss());await click('skip')
    assert.equal(await p.inputValue('#answer'),'试试撤销跳过')
    await fill('answer','');await click('skip')
  }else{
    await p.locator('#answer').pressSequentially(a[1],{delay:100})
    await safeShot(0);await click('next')
  }
  await fill('answer',a[2]);await click('prev');assert.equal(await p.inputValue('#answer'),a[1])
  await click(a[1]?'next':'skip');assert.equal(await p.inputValue('#answer'),a[2])
  await click('next')
  const original=a.filter(Boolean).map(x=>/[。？]$/.test(x)?x:x+'。').join('\n')
  const before=await p.inputValue('#edit')
  if(ai){
    assert.ok(before.endsWith(original))
    await shot('AI-选景')
    await click('swap');assert.equal(await p.inputValue('#edit'),original)
    await click('swap');assert.equal(await p.inputValue('#edit'),before)
  }else assert.equal(before,original)
  const final=mobile?before+'\n'+'我想把这些话留给自己，慢慢读。'.repeat(10)+'<留白>':before.replace('散步。','散步，慢慢走。')
  await fill('edit',final);await p.click('summary')
  assert.equal(await p.textContent('#lines'),final)
  await safeShot(1);await click('next')
  if(mobile){
    await p.check('#consent');await click('photo')
    const photo=await p.evaluate(()=>{let c=document.createElement('canvas');c.width=480;c.height=240;let g=c.getContext('2d');g.fillStyle='#1d3149';g.fillRect(0,0,480,240);g.fillStyle='#ffd488';g.beginPath();g.arc(300,100,66,0,Math.PI*2);g.fill();return c.toDataURL()})
    await p.setInputFiles('#file',{name:'moon.png',mimeType:'image/png',buffer:Buffer.from(photo.split(',')[1],'base64')})
    await p.waitForSelector('#poster[src^="data:"]')
    assert.equal(await p.isChecked('#consent'),false)
    assert.equal(await p.isVisible('.art-label'),false)
    assert.ok(await p.evaluate(()=>document.querySelector('#lines').getBoundingClientRect().bottom<document.querySelector('#pass').getBoundingClientRect().top))
    assert.ok(await p.evaluate(()=>{
      const notice=document.querySelector('#notice').getBoundingClientRect()
      return notice.bottom<document.querySelector('#pass').getBoundingClientRect().top
    }))
    await p.waitForSelector('#notice',{state:'hidden'})
    await shot('手机长信')
  }
  assert.ok(await p.evaluate(()=>{const el=document.querySelector('#lines');return el.scrollHeight<=el.clientHeight+1&&document.documentElement.scrollWidth<=innerWidth}))
  const image=await p.getAttribute('#poster','src')
  await fill('pass','123');await fill('repeat','123');await click('store')
  assert.match(await p.textContent('#notice'),/至少/)
  await fill('pass',key);await click('store');assert.match(await p.textContent('#notice'),/不一致/)
  await fill('repeat',key);await click('store');assert.match(await p.textContent('#notice'),/勾选/)
  assert.equal(posts.length,ai?1:0)
  await p.check('#consent');await p.waitForSelector('#notice',{state:'hidden'});await safeShot(2)
  await click('store');await p.waitForSelector('#link')
  const link=await p.inputValue('#link')
  assert.equal(new URL(link).origin,origin)
  assert.match(new URL(link).pathname,/^\/c\/[0-9a-f]{32}$/)
  id=link.split('/').pop()
  console.log(mode,'elapsed including first load and checks',Date.now()-started,'ms, input to saved',Date.now()-t,'ms, timer',await p.textContent('#time'))
  assert.ok(Date.now()-started<180000)
  assert.equal(posts.length,ai?2:1)
  const packet=posts.at(-1)
  assert.equal(packet.path,'/api/capsules')
  assert.deepEqual(Object.keys(packet.data).sort(),['cipher','deleteHash','iv','salt'])
  assert.ok(!JSON.stringify(packet).includes(a[0])&&!JSON.stringify(packet).includes(key))
  assert.equal(await p.evaluate(()=>localStorage.getItem('mark.links')),null)
  await safeShot(3)
  const down=p.waitForEvent('download');await click('export')
  const bytes=fs.readFileSync(await (await down).path())
  assert.deepEqual([...bytes.slice(0,5)],[209,1,bytes.length-4,85,4])
  assert.equal('https://'+bytes.subarray(5).toString(),link)
  console.log(mode,'NDEF https-only',bytes.length,'bytes')
  await click('write');await p.waitForSelector('#dialog[open]')
  await p.waitForFunction(()=>document.querySelector('#inside').textContent.includes('写卡工具'))
  await click('close')
  if(!mobile&&!ai){
    await p.evaluate(()=>{window.NDEFReader=class{async write({records},options){window.simulatedTag={records,overwrite:options.overwrite}}}})
    await click('write');await p.waitForFunction(()=>window.simulatedTag)
    assert.deepEqual(await p.evaluate(()=>window.simulatedTag),{records:[{recordType:'url',data:link}],overwrite:false})
    await click('close')
  }
  await click('test')
  assert.ok(await p.isVisible('#key')&&!await p.isVisible('#poster'))
  const other=await browser.newContext({viewport,colorScheme:mobile?'dark':'light'})
  const q=await other.newPage();watch(q);q.setDefaultTimeout(12000)
  const resp=await q.goto(link)
  assert.equal(resp.status(),200)
  assert.ok(!(await resp.text()).includes(a[0]))
  await q.fill('#key','wrong-pass');await q.click('#unlock button');await q.waitForSelector('#notice')
  assert.match(await q.textContent('#notice'),/不正确/)
  assert.ok(!await q.isVisible('#poster')&&!(await q.textContent('body')).includes(a[0]))
  await q.fill('#key',key);await q.click('#unlock button');await q.waitForSelector('#relock')
  assert.equal(await q.textContent('#lines'),final)
  assert.equal(await q.getAttribute('#poster','src'),image)
  assert.ok(await q.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  if(!ai&&!mobile){
   await q.click('[data-mode=dark]');await q.waitForSelector('#notice',{state:'hidden'})
   await q.screenshot({path:output+'/'+names[4]+'.png',fullPage:true})
   await q.click('[data-mode=auto]');await q.emulateMedia({colorScheme:'dark'});await q.waitForSelector('html[data-theme=dark]')
  }
  const copy=q.waitForEvent('download');await q.click('#backup')
  const archive=await (await copy).path()
  assert.ok(!fs.readFileSync(archive,'utf8').includes(a[0]))
  await q.click('#bookmark');await q.click('#relock')
  assert.ok(!(await q.textContent('body')).includes(a[0]))
  await q.click('#library');await q.waitForSelector('.saved')
  await q.click('#close');await q.fill('#key',key);await q.click('#unlock button');await q.waitForSelector('#erase')
  await q.click('#erase');await q.click('#cancel');await q.click('#erase')
  await q.click('#destroy');await q.waitForSelector('#deleted');deleted=true
  assert.equal((await q.request.get(origin+'/api/capsules/'+id)).status(),404)
  await q.click('#library');assert.equal(await q.locator('.saved').count(),0)
  await q.setInputFiles('#import',archive);await q.fill('#original',key);await q.click('#readcopy button');await q.waitForSelector('#lockBackup')
  assert.equal(await q.textContent('.backupBody'),final)
  await q.click('#lockBackup');await other.close()
  assert.deepEqual(errors,[]);assert.deepEqual(thirdParty,[])
  console.log('PASS',mode,'confirmation, exact text/image, second browser lock, backup, deletion and 404')
 }finally{
   if(id&&!deleted){
    const status=await p.evaluate(async ({id,key})=>{
      const service=await import('/seal.js')
      const data=await service.open(id,key)
      await service.remove(id,data.token)
      return (await fetch('/api/capsules/'+id)).status
    },{id,key})
    console.log('test cleanup',status)
   }
   await context.close()
 }
}
;(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{for(const mode of ['desktop','mobile',...(process.env.JUDGE_AI?['ai']:[])])await run(browser,mode)}
 finally{await browser.close()}
})().catch(e=>{console.error(e.stack.split('\n').filter(s=>!s.includes('https://')).slice(0,5).join('\n').slice(0,400));process.exitCode=1})
