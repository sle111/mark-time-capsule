// Bundle the exact frontend and the API as one ESM Worker, without runtime dependencies.
const fs=require('node:fs'),path=require('node:path');
const out=process.argv[2]||'build';
fs.mkdirSync(out,{recursive:true});
const types={'.html':'text/html; charset=utf-8','.svg':'image/svg+xml','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png'};
const assets={};
for(const file of fs.readdirSync('frontend')){
 const type=types[path.extname(file)];
 if(type)assets['/'+file]=[type,fs.readFileSync('frontend/'+file).toString('base64')]
}
function serveAssets(request){
 let key=new URL(request.url).pathname;
 if(key==='/'||/^\/c\/[a-f0-9]{32}$/.test(key))key='/index.html';
 const asset=files[key];
 if(!asset||!['GET','HEAD'].includes(request.method))return new Response('Not found',{status:404});
 const data=Uint8Array.fromBase64?Uint8Array.fromBase64(asset[1]):Uint8Array.from(atob(asset[1]),s=>s.charCodeAt(0));
 return new Response(request.method==='HEAD'?null:data,{headers:{'content-type':asset[0],'cache-control':key==='/sea.png'?'public, max-age=86400':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff','x-frame-options':'DENY'}})
}
fs.writeFileSync(path.join(out,'index.js'),fs.readFileSync('cloud/worker.mjs','utf8').replace("import {aiStatus,runAI,countCloud} from '../backend/agent.mjs';",()=>fs.readFileSync('backend/agent.mjs','utf8'))+'\nconst files='+JSON.stringify(assets)+';\n'+serveAssets.toString());