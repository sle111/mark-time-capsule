const {test}=require('node:test')
const assert=require('node:assert/strict')
const {openVault}=require('../backend/db.cjs')
const {createAdmin}=require('../backend/admin.cjs')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
test('Admin requires a local session, verifies counts, checks origin and creates a verified backup',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mark-admin-'))
 const vault=openVault(dir)
 const id=vault.insert({iv:Buffer.alloc(12).toString('base64'),salt:Buffer.alloc(16).toString('base64'),cipher:Buffer.alloc(64).toString('base64')})
 const {server,entry}=createAdmin(dir)
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 t.after(()=>{server.close();vault.close()})
 const base=new URL(entry()).origin
 const start=await fetch(entry(),{redirect:'manual'})
 assert.equal(start.status,303)
 const Cookie=start.headers.get('set-cookie').split(';')[0]
 const headers={Cookie,Origin:base,'X-Mark-Action':'admin'}
 assert.equal((await fetch(entry(),{redirect:'manual'})).status,403)
 assert.equal((await fetch(base+'/admin/summary')).status,403)
 const data=await (await fetch(base+'/admin/summary',{headers})).json()
 assert.equal(data.records,1)
 assert.equal(data.bytes,64)
 assert.equal(data.days.at(-1).n,1)
 assert.equal(data.healthy,true)
 assert.ok(!JSON.stringify(data).includes(id))
 assert.equal((await fetch(base+'/admin/backup',{method:'POST',headers:{...headers,Origin:'https://example.org'}})).status,403)
 for(const action of ['check','backup']){
  const r=await fetch(base+'/admin/'+action,{method:'POST',headers})
  assert.equal(r.status,200)
  assert.equal((await r.json()).copies,action==='backup'?1:0)
 }
})
