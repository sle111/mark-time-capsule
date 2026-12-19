'use strict'
// Separate loopback process. The public Worker and frontend do not import this module.
const http=require('node:http')
const fs=require('node:fs')
const path=require('node:path')
const {randomBytes}=require('node:crypto')
const {execFile}=require('node:child_process')
const {promisify}=require('node:util')
const {DatabaseSync}=require('node:sqlite')
const {dataPath,dbPath,limits,version}=require('./db.cjs')
const command=promisify(execFile)
const view=fs.readFileSync(path.join(__dirname,'admin.html'))
function overview(dir){
 const db=new DatabaseSync(dbPath(dir),{readOnly:true})
 try{
  db.exec('BEGIN')
  const totals=db.prepare('SELECT records, bytes FROM usage WHERE singleton=1').get()
  const actual=db.prepare('SELECT COUNT(*) AS records,COALESCE(SUM(length(cipher)),0) AS bytes FROM capsules').get()
  const days=[]
  const count=db.prepare('SELECT COUNT(*) AS n FROM capsules WHERE created_ms>=? AND created_ms<?')
  for(let i=6;i>=0;i--){
   const from=new Date();from.setHours(0,0,0,0);from.setDate(from.getDate()-i)
   const to=new Date(from);to.setDate(to.getDate()+1)
   days.push({day:(from.getMonth()+1)+'/'+from.getDate(),n:count.get(+from,+to).n})
  }
  const folder=path.join(dir,'backups')
  const copies=fs.existsSync(folder)?fs.readdirSync(folder).filter(f=>/^mark-\d+-[\da-f-]+\.sqlite$/.test(f)).sort().reverse():[]
  const healthy=totals.records===actual.records&&totals.bytes===actual.bytes&&db.prepare('PRAGMA user_version').get().user_version===version&&db.prepare('PRAGMA quick_check').get().quick_check==='ok'
  return {...totals,...limits(),days,healthy,version,copies:copies.length,last:copies.length?Number(copies[0].split('-')[1]):0,time:Date.now()}
 }finally{db.close()}
}
function createAdmin(dir=dataPath()){
 const secret=randomBytes(32).toString('hex')
 let used=false,busy=false
 const server=http.createServer(async(req,res)=>{
  const host='127.0.0.1:'+server.address().port
  const finish=(code,obj)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(obj))}
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Frame-Options','DENY')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'")
  if(req.headers.host!==host)return finish(403,{error:'host'})
  if(req.method==='GET'&&!used&&req.url==='/enter/'+secret){
   used=true
   res.writeHead(303,{Location:'/admin/','Set-Cookie':'markAdmin='+secret+'; Path=/admin/; HttpOnly; SameSite=Strict'})
   return res.end()
  }
  if(!used||!(req.headers.cookie||'').split(/;\s*/).includes('markAdmin='+secret))return finish(403,{error:'请从本机管理终端打开一次性链接。'})
  try{
   if(req.method==='GET'&&req.url==='/admin/'){
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
    return res.end(view)
   }
   if(req.method==='GET'&&req.url==='/admin/summary')return finish(200,overview(dir))
   if(req.method==='POST'&&['/admin/check','/admin/backup'].includes(req.url)){
    if(req.headers.origin!=='http://'+host||req.headers['x-mark-action']!=='admin')return finish(403,{error:'origin'})
    if(busy)return finish(409,{error:'busy'})
    busy=true
    try{
     await command(process.execPath,[path.resolve(__dirname,'../scripts/db.cjs'),req.url.split('/').pop()],{env:{...process.env,DATA_DIR:dir},windowsHide:true})
     return finish(200,overview(dir))
    }finally{busy=false}
   }
   return finish(404,{error:'missing'})
  }catch{return finish(500,{error:'请确认本机 SQLite 已初始化，并检查存储空间。'})}
 })
 return {server,entry:()=> 'http://127.0.0.1:'+server.address().port+'/enter/'+secret}
}
module.exports={createAdmin,overview}
if(require.main===module){
 if(!fs.existsSync(dbPath(dataPath())))throw Error('请先运行 npm start 初始化数据库')
 const {server,entry}=createAdmin()
 server.listen(Number(process.env.ADMIN_PORT||3334),'127.0.0.1',()=>console.log('仅本人使用，请勿分享。一次性管理入口 '+entry()))
}
