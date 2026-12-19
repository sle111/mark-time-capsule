import {landscape} from './landscape.js';
import {remove, decryptRecord,save,open as unlock,ndef,writeTag,validTarget} from './seal.js';
const $=id=>document.getElementById(id);
const main=$('main'),dlg=$('dialog');
const paths={
 lock:'M5 10h14v11H5z M8 10V7a4 4 0 1 1 8 0v3 M12 15v2',
 help:'M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0 M9 9a3 3 0 1 1 5 2.3Q12 12 12 14M12 17h.01',
 x:'M6 6l12 12M6 18L18 6',clock:'M21 13a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 8v5l3 2M10 1h4',
 photo:'M3 4h18v16H3zM3 17l6-6 5 5 3-3 4 4 M17 8.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
 send:'M21 3L2 10l8 4 4 8zM10 14L21 3', arrow:'M4 12h16m-7-7 7 7-7 7',
 back:'M20 12H4m7-7-7 7 7 7',check:'M4 12l6 6L20 6', copy:'M8 8h12v13H8z M4 16H3V3h12v1',
 nfc:'M4 10q2 2 0 4m4-7q5 5 0 10M12 4q8 8 0 16M16 1q11 11 0 22',
 down:'M4 16v5h16v-5M12 3v13m-5-5 5 5 5-5',pen:'M14 6l4 4M3 21l5-1L21 7l-4-4L4 16z',
};
const ico=n=>`<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[n]}"/></svg>`;
document.querySelectorAll('[data-i]').forEach(el=>el.insertAdjacentHTML('afterbegin',ico(el.dataset.i)));
const sun=`<svg class="sun" viewBox="0 0 52 52" aria-hidden="true"><g stroke="#df5b35" stroke-width="2.4" stroke-linecap="round">${Array.from({length:12},(_,i)=>`<path d="M26 3v4" transform="rotate(${i*30} 26 26)"/>`).join('')}</g><circle cx="26" cy="26" r="15.5" fill="#ffc567"/><path d="M20 24v2m11-2v2m-9 4q4 5 8-1" stroke="#663920" stroke-width="2.1" stroke-linecap="round" fill="none"/></svg>`;
const q=[
 ['最近，有什么小事让你开心？','从今天的一个小瞬间说起吧…',['今天的晚霞','和朋友相聚','完成了一件小事']],
 ['有什么是你想一直保留的？','一种习惯、一段关系，或是现在的自己…',['好奇心','记录生活的习惯','和家人一起吃饭']],
 ['最后，想对十年后的你说什么？','一句祝福、一个问题，或是一个约定…',['你还记得吗？','愿你依然快乐','别忘了照顾自己']]
];
const esc=t=>String(t).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const pad=n=>String(n).padStart(2,'0');
let start=0,elapsed=0,step=0,part=0,answers=['','',''],draft='',edited=false,picture='',busy=false,link='',now=new Date(),timer,controller;
const stampDate=()=>[now.getFullYear(),pad(now.getMonth()+1),pad(now.getDate())].join('.');
const future=()=>now.getFullYear()+10;
const stamp=()=>`<svg class="stamp" viewBox="0 0 120 108" aria-hidden="true"><defs><path id="arc" d="M17 53a37 37 0 1 1 74 0"/></defs><g fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="54" cy="53" r="49"/><circle cx="54" cy="53" r="45" stroke-dasharray="1 2"/><path d="M24 41h60M24 63h60M21 67q33 48 66 0M90 48q8 5 15 1t15-1m-30 6q8 5 15 1t15-1m-30 6q8 5 15 1t15-1"/></g><g fill="currentColor" font-family="Georgia" text-anchor="middle" font-weight="bold"><text font-size="10" letter-spacing="1.6"><textPath href="#arc" startOffset="50%">MARK · TIME</textPath></text><text x="54" y="56" font-size="12">${stampDate()}</text><text x="54" y="80" font-size="14">✦</text></g></svg>`;
function note(msg){clearTimeout(timer);$('notice').textContent=msg;$('notice').hidden=false;timer=setTimeout(()=>$('notice').hidden=true,3400)}
function modal(title,html){
 $('inside').innerHTML='<h2 id="diaTitle">'+title+'</h2>'+html;
 if(!dlg.open)dlg.showModal()
 dlg.scrollTop=0
}
$('close').onclick=()=>dlg.close();
dlg.onclose=()=>{if(dlg.open)return;controller?.abort();$('inside').replaceChildren()};
$('help').onclick=()=>modal('三分钟，寄一封信',`<h3>01　聊一聊 · 90 秒</h3><p>从最近的一件小事开始，按提示聊三句。灵感词可以改，也可以跳过后两问。开始输入后计时，到点仍可继续。</p>
<h3>02　整理信件 · 45 秒</h3><p>我们把你的原话加上标点、排成一封信。你可以对照原句修改，换上自己的照片。本地模式下，确认前图文只在当前页面。开启 AI 后，仅第一问的回答会发给模型。刷新将丢失未封存草稿。</p>
<h3>03　私密封存 · 45 秒</h3><p>设置独有长口令，核对后勾选并保存。务必单独保管链接和口令，丢失无法找回。信件可随时解锁，十年是约定的阅读时间。</p>
<p>卡片只存网址。手机写卡需可访问的 HTTPS 服务，本地版可测试链接和导出 NDEF。卡片丢失时，可开信后下载加密备份，再销毁线上信件。请自行保管口令和备份。</p>
<div class="resources"><a href="https://github.com/sle111/mark-time-capsule/blob/main/一页说明.pdf" target="_blank" rel="noreferrer">一页说明 ↗</a><a href="https://github.com/sle111/mark-time-capsule/tree/main/5张关键截图" target="_blank" rel="noreferrer">五张示例截图 ↗</a></div>`);
let viewingAI=false, versions=[];
let plan=null,ai=null,writing=false,abortAI=null,suggestions=[],framed='',art='',artName='',userPicture=false;
function modeLabel(){
 const el=$('agent')
 if(!el)return
 el.setAttribute('aria-pressed',String(!!ai))
 el.textContent=ai?'✦ AI 陪写中 · 关闭':'✦ 开启 AI 陪写'
 el.onclick=async()=>{
  if(writing)return
  if(ai){ai=null;plan=null;suggestions=[];modeLabel();if(step===0)chat();note('已关闭 AI，本封信不再发送回答');return}
  modal('开启 AI 陪写','<p id="provider">正在确认模型服务…</p>')
  const owner=$('provider')
  try{
   const res=await fetch('/api/agent',{cache:'no-store',signal:AbortSignal.timeout(6000)})
   const cfg=await res.json()
   if(!dlg.open||!owner.isConnected)return
   if(!res.ok||!cfg.available)throw Error()
   modal('让 AI 陪你写这封信',`<p>由 <strong>${esc(cfg.provider)} · ${esc(cfg.model)}</strong> 生成追问、提取原话中的意象并选择配图。你可以逐字核对，也能保留原稿。</p>
   <p>仅将第一问的回答通过应用后端发给${cfg.local?'这台电脑的本地模型':'上述模型服务，服务商可能按其规则留存请求'}。请勿填写敏感信息。后两问、照片、口令和手改信文不会发给模型。</p>
   <p>本次授权仅对这封信生效，应用不保存对话。取消等待无法撤回已发送的文字。封存仍需你单独确认。</p>
   <button id="allowAI" class="primary full">同意发送回答，开启陪写</button><button class="full" id="declineAI">继续本地写信</button>`)
   $('allowAI').onclick=()=>{ai=cfg;dlg.close();modeLabel();note('已开启 AI 陪写，点击下一步时生效')}
   $('declineAI').onclick=()=>dlg.close()
  }catch{
   if(owner.isConnected&&dlg.open)modal('当前使用本地模式','<p>AI 服务暂不可用，你可以继续按原话写信，内容不会发给模型。</p><button id="stayLocal" class="primary full">继续写信</button>')
   if($('stayLocal'))$('stayLocal').onclick=()=>dlg.close()
  }
 }
}
async function askAI(){
 if(plan?.original===answers[0])return
 const btn=$('agent')
 const area=$('panel')
 area.inert=true;writing=true;btn.disabled=true
 const ctrl=new AbortController()
 abortAI=ctrl
 const timeout=setTimeout(()=>ctrl.abort(),ai.local?31000:51000)
 area.insertAdjacentHTML('afterend','<div id="thinking" role="status"><span>✦ 正在根据第一句准备追问和配图…</span><small>用时 <b id="waitingTime"></b> / 03:00　·　可随时改用本地，保留原话。</small><button id="cancelAI">改用本地</button></div>')
 tick();$('cancelAI').onclick=()=>ctrl.abort()
 try{
  const r=await fetch('/api/agent',{method:'POST',headers:{'Content-Type':'application/json'},signal:ctrl.signal,
   body:JSON.stringify({consent:true,answers:[answers[0]]})})
  if(r.status===429)throw Error('limit')
  if(!r.ok)throw Error()
  const result=await r.json()
  if(!result.question||!result.future||!result.opening||!['sunset','forest','night','ocean'].includes(result.scene))throw Error()
  plan={...result,original:answers[0]}
  suggestions=[null,{question:plan.question},{question:plan.future}]
 }catch(e){
  ai=null;plan=null;suggestions=[]
  note((e.message==='limit'?'AI 调用已达限额':ctrl.signal.aborted?'已停止等待':'AI 服务暂不可用')+'，已用原话继续')
 }finally{
  clearTimeout(timeout);writing=false;area.inert=false;btn.disabled=false;abortAI=null;$('thinking')?.remove();modeLabel()
 }
}
function compose(list){
 return list.map(v=>v.trim()).filter(Boolean).map(v=>/[。！？…!?\.～~」”]$/u.test(v)?v:v+'。').join('\n')
}
function tick(){
 const secs=Math.floor((elapsed||(start?Date.now()-start:0))/1000);
 if($('time'))$('time').textContent=pad(Math.floor(secs/60))+':'+pad(secs%60);
 if($('waitingTime'))$('waitingTime').textContent=$('time').textContent;
 if($('meter'))$('meter').classList.toggle('late',secs>=180);
}
setInterval(tick,500);
function begin(){if(!start)start=Date.now();tick()}
const title=()=>`<h1>写给<em>十年后<svg viewBox="0 0 154 12" preserveAspectRatio="none"><path d="M3 10Q78 -3 152 7Q76 4 31 11" fill="#ed8059"/></svg></em>的自己</h1>`;
const progress=()=>`<div class="progress">${['聊一聊','整理信件','私密封存'].map((t,i)=>`<span class="${step>=i?'on':''}"><b>${step>i?ico('check'):i+1}</b>${t}</span>`).join('<i></i>')}</div>`;
const meter=()=>`<span id="meter">${ico('clock')}<strong id="time">00:00</strong> / 03:00</span>`;
const badge='<span class="art-label">AI 生成插画</span>'
function letter(body,read=false){
 return `<div class="preview"><div class="stack"><article>
 <div class="land"><img id="poster" alt="信件配图" src="${picture||'/sea.png'}">${badge}</div>
 <div class="paper"><h2>亲爱的 ${future()} 年的我，</h2>${stamp()}<div id="lines"></div>
 <div class="signed"><span>—　${now.getFullYear()} 年的我</span></div></div></article></div>
 ${read?'':`<button id="photo">${ico('photo')} 更换配图</button><input id="file" type="file" accept="image/jpeg,image/png,image/webp" hidden>`}</div>`
}
function lines(body,read=false){
 const el=$('lines');el.textContent=body||'你的话，会慢慢写在这里……';
 document.querySelector('.land .art-label').hidden=!!picture;
 el.classList.toggle('empty',!body);el.classList.toggle('read',read);
 if(!read)el.scrollTop=el.scrollHeight
}
function render(){
 const body=step?draft:compose(answers);
 main.className=step===2?'wrap work reviewing':'wrap work';
 main.innerHTML=`<section class="write">${title()}<div class="intro"><span>用 3 分钟，给 ${future()} 年的自己留一封信。</span>${step===0?'<button id="agent" type="button"></button>':''}</div>${progress()}
 <div class="panel" id="panel"></div></section>${letter(body)}`;
 lines(body,step===2);modeLabel();
 $('photo').onclick=()=>{
  modal('选择一张配图',`<p>照片只在浏览器中处理，确认后随信加密保存。</p>${art?`<button class="choose" id="mood"><img src="${art}" alt="">AI 选景 · ${artName}　${picture===art?'✓':''}</button>`:''}<button class="choose" id="sea"><img src="/sea.png" alt="">海边灯塔 · AI 生成插画　${picture?'':'✓'}</button><button class="primary full" id="upload">${ico('photo')} 上传我的照片</button><small>JPG、PNG 或 WebP，最大 12 MB。画面将居中裁切。</small>`);
  $('upload').onclick=()=>$('file').click();
  if($('mood'))$('mood').onclick=()=>changePhoto(art);
  $('sea').onclick=()=>changePhoto('')
 };
 $('file').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';if(!file)return;
  if(file.size>12*1024*1024||!/^image\/(png|jpeg|webp)$/.test(file.type))return alert('请选择 12 MB 以内的 JPG、PNG 或 WebP 图片');
  const owner=$('upload'),input=e.target;
  if(owner)owner.disabled=true;
  try{
   const img=await createImageBitmap(file),c=document.createElement('canvas');
   const scale=Math.min(1,1400/Math.max(img.width,img.height));
   c.width=Math.max(1,img.width*scale);c.height=Math.max(1,img.height*scale);
   c.getContext('2d').drawImage(img,0,0,c.width,c.height);img.close();
   if(input.isConnected&&(!dlg.open||owner?.isConnected)&&!busy)changePhoto(c.toDataURL('image/jpeg',.84))
  }catch{alert('图片加载失败，请换一张试试')}finally{if(owner)owner.disabled=false}
 };
 if(step===0)chat();else if(step===1)editor();else confirmLetter();
 tick()
}
function changePhoto(src){
 userPicture=src!==art||!src;picture=src;$('poster').src=src||'/sea.png';document.querySelector('.land .art-label').hidden=!!src;if($('consent'))$('consent').checked=false;
 dlg.close();note('配图已更新')
}
function chat(){
 let [ask,hint,ideas]=q[part];
 const last=answers[part-1]?.trim();
 if(part===1){
  if(/难过|不开心|伤心|难受|失落|没有开心|不快乐|离世|去世|分手|失去|吵架|遗憾|失败/.test(last)){
   ask='辛苦了。此刻，你想对自己说什么？';hint='可以只写几个字，也可以跳过…';ideas=['我想','我允许自己','慢慢来']
  }else if(/爸|妈|家人|爷爷|奶奶|外婆|外公/.test(last)){
   ask='和家人相处，最想留住什么？';ideas=['一起吃晚饭','周末的散步','睡前的电话']
  }else if(/朋友|同学|室友|闺蜜/.test(last)){
   ask='你们之间，有什么约定想保留？';ideas=['每年见一次','分享日常','一起去旅行']
  }else if(/晚霞|日落|风景|夕阳|海边/.test(last)){
   ask='这幅风景里，你最想记住什么？';ideas=['当时的心情','身边的人','天空的颜色']
  }else if(/第一次|终于|学会|完成|坚持|成功/.test(last)){
   ask='走到这一步，有哪个瞬间值得记住？';ideas=['一开始','我做到了','我想谢谢']
  }
 }
 if(ai&&suggestions[part]){
   ask=suggestions[part].question
   if(part===1)ideas=['我记得','那一刻','我想留住']
 }
 $('panel').innerHTML=`<div class="topline"><span class="ordinal">第 ${part+1} / 3 问</span>${meter()}</div>
 ${last?`<div class="reply">你说「${esc(last.slice(0,32))}${last.length>32?'…':''}」</div>`:''}
 <div class="ask">${sun}<h2>${esc(ask)}</h2></div>
 <div class="input"><textarea autocomplete="off" spellcheck="false" id="answer" aria-label="${esc(ask)}" maxlength="120" placeholder="${hint}"></textarea><small id="count"></small></div>
 <div class="ideas">${ideas.map(v=>`<button>${esc(v)}</button>`).join('')}</div>
 <div class="actions">${part?`<button id="prev">${ico('back')} 上一问</button><button id="skip">跳过</button>`:`<small>${ico('lock')} 确认前不会保存</small>`}<button id="next" class="primary">${part===2?'整理成信':'下一问'} ${ico('arrow')}</button></div>`;
 const field=$('answer');field.value=answers[part];
 function update(){
  answers[part]=field.value;$('count').textContent=field.value.length+' / 120';
  lines(compose(answers))
 }
 field.oninput=()=>{begin();update()};update();
 field.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('next').click()}};
 document.querySelectorAll('.ideas button').forEach(btn=>btn.onclick=()=>{
  begin();field.setRangeText(btn.textContent.slice(0,120-field.value.length+field.selectionEnd-field.selectionStart),field.selectionStart,field.selectionEnd,'end');field.focus();update()
 });
 if(part){
  $('prev').onclick=()=>{part--;chat();tick()};
  $('skip').onclick=()=>{
   if(field.value.trim()&&!confirm('跳过会清空这一问的回答。确定跳过吗？'))return;
   field.value='';update();advance()
  }
 }
 $('next').onclick=()=>{if(!field.value.trim()){field.focus();return note(part?'可以写一句话，也可以跳过':'先写一句自己的话，或点一个灵感词')}advance()};
 async function advance(){
  if(writing)return
  if(part===2){framed='';if(!userPicture)picture='';art=''}
  if(ai&&(!plan||part===0))await askAI()
  if(part===2&&ai&&plan){
    framed=plan.opening+'\n'+compose(answers)
    art=landscape(plan.scene,answers.join(''))
    artName={sunset:'江畔日落',night:'月下星河',ocean:'远海晴帆',forest:'松间湖光'}[plan.scene]
    if(!userPicture)picture=art
  }
  if(part<2){part++;chat();tick()}
  else{versions=[compose(answers),framed];viewingAI=!!framed;draft=versions[Number(viewingAI)];step=1;render();window.scrollTo(0,0)}
 }
}
function editor(){
 $('panel').innerHTML=`<div class="topline"><h2>读一遍，改成你喜欢的样子</h2>${meter()}</div>
 ${framed?`<div class="draftbar"><span>✦ AI 整理 · ${artName}</span><button id="swap" type="button">用原话版</button></div>`:''}
 <details><summary>对照聊天原话</summary><p>${answers.map(esc).filter(Boolean).join('<br>')}</p></details>
 <div class="input"><textarea autocomplete="off" id="edit" aria-label="信件正文" maxlength="600" spellcheck="false"></textarea><small id="count"></small></div>
 <div class="actions"><button id="prev">${ico('back')} 回到对话</button><button id="next" class="primary">确认图文 ${ico('arrow')}</button></div>`;
 const el=$('edit');el.value=draft;
 el.oninput=()=>{draft=el.value;edited=draft!==(viewingAI?framed:compose(answers));$('count').textContent=draft.length+' / 600';lines(draft)};el.oninput();
 if($('swap')){
   const syncVersion=()=>{
     $('swap').textContent=viewingAI?'用原话版':'用 AI 整理版'
     document.querySelector('.draftbar span').textContent=viewingAI?'✦ AI 整理 · '+artName:'当前为原话版'
   }
   syncVersion()
   $('swap').onclick=()=>{
    versions[Number(viewingAI)]=el.value;viewingAI=!viewingAI
    el.value=versions[Number(viewingAI)];el.oninput()
    syncVersion()
   }
 }
 $('prev').onclick=()=>{
  if((edited||versions[0]!==compose(answers)||versions[1]!==framed)&&!window.confirm('返回对话会用原话重新整理正文，放弃刚才的改动吗？'))return;
  step=0;render()
 };
 $('next').onclick=()=>{if(!draft.trim())return note('请留下一句话');step=2;render();window.scrollTo(0,0)}
}
const passInput=(id,label)=>`<input id="${id}" type="password" placeholder="${label}" aria-label="${label}" maxlength="128" autocomplete="off" required>`;
function confirmLetter(){
 $('panel').innerHTML=`<div class="topline"><h2>设置开信口令</h2>${meter()}</div>
 <p>请核对整封信和配图。只有同时拿到链接和口令的人才能读信。请设置独有的长口令，忘记后无法找回。</p>
 <form id="seal" autocomplete="off">${passInput('pass','输入至少 8 位的口令')}${passInput('repeat','再输入一次')}
 <label><input type="checkbox" id="remember">在本机信匣保留链接（不含口令）</label>
 <label><input type="checkbox" id="consent">我是写信人，已核对图文，同意加密保存。</label>
 <div class="actions"><button type="button" id="prev">${ico('back')} 修改信件</button><button class="primary" id="store">${ico('lock')} 加密封存</button></div></form>`;
 $('prev').onclick=()=>{step=1;render()};
 $('seal').onsubmit=async e=>{
  e.preventDefault();if(busy)return;
  const p=$('pass').value;
  if(Array.from(p.trim()).length<8)return note('请设置至少 8 位的口令');
  if(p!==$('repeat').value)return note('两次口令不一致');
  if(!$('consent').checked)return note('请本人核对并勾选同意后再保存');
  busy=true;main.inert=true;$('store').textContent='加密中…';
  try{
   const id=await save({body:draft,image:picture,date:now.getTime()},p);
   if($('remember').checked) remember(id);
   elapsed=Date.now()-start;
   link=location.origin+'/c/'+id;history.replaceState(null,'',link);
   answers.fill('');versions=[];draft=picture=framed=art='';suggestions=[];ai=null;plan=null;done();window.scrollTo(0,0)
  }catch(err){note(err.message);$('store').textContent='重新封存'}
  finally{busy=false;main.inert=false}
 }
}
function done(){
 const local=!validTarget(link);
 const bytes=ndef(link);
 main.className='wrap center';
 main.innerHTML=`<section class="panel final">
 <img src="/mail.svg" width="72" alt=""><h1>信已私密封存</h1>
 <p>用时 <b id="time"></b>　·　请保存开信链接，口令另行保管。</p>
 <div class="url"><input aria-label="开信链接" id="link" readonly><button id="copy">${ico('copy')}复制</button></div>
 <div class="nfc"><h2>${ico('nfc')} Mark印 NFC 卡</h2>
 <p>卡中只写网址，NDEF 共 ${bytes.length} 字节。${local?'本机链接仅供本机演示，手机写卡需先部署 HTTPS 服务。':'在支持 Web NFC 的手机上点下方写卡按钮，贴近空白卡。也可用写卡工具写入上方网址。移开后再碰卡试读，切勿写入口令。'}</p>
 <div class="row"><button id="write" class="primary">${ico('nfc')} ${local?'写卡说明':'写入 NFC 卡'}</button><button id="export">${ico('down')} 导出 NDEF</button></div></div>
 <div class="row"><button id="test">${ico('lock')} 打开私密页</button><a href="/">再写一封</a></div></section>`;
 tick();$('link').value=link;
 $('copy').onclick=async()=>{try{await navigator.clipboard.writeText(link);note('开信链接已复制')}catch{$('link').select();note('请手动复制已选中的网址')}};
 $('export').onclick=()=>{
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));a.download='Mark-'+(local?'local-':'')+link.slice(-6)+'.ndef';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
 };
 $('write').onclick=async()=>{
  if(local)return modal('如何写入 NFC 卡',`<p>当前网址指向这台电脑的本机服务。可先导出 NDEF 文件验证网址记录，并在本机打开私密页试读。</p><p>跨设备使用时，先按说明部署可持续访问的 HTTPS 服务，再从该地址封存信件。</p><p>在支持 Web NFC 的手机上点「写入 NFC 卡」，贴近空白卡。也可在写卡工具中添加 URL 记录，粘贴开信链接。不要写入口令。</p>`);
  controller=new AbortController();
  modal('请贴近空白 NFC 卡','<p>正在等待写入，关闭可取消。</p>');
  try{await writeTag(link,controller.signal);if(dlg.open)modal('写卡成功','<p>请移开卡片，再次贴近手机试读。</p>')}
  catch(err){if(dlg.open)modal('未写入卡片','<p>'+esc(err.message)+'</p>')}
 };
 $('test').onclick=locked
}
function locked(){
 main.className='wrap center';
 main.innerHTML=`<section class="panel final narrow"><img src="/mail.svg" width="74" alt=""><h1>一封私密来信</h1><p>输入写信时设置的口令，在此设备解锁。</p>
 <form id="unlock" autocomplete="off">${passInput('key','开信口令')}<button class="primary full">${ico('lock')} 解锁来信</button></form>
 <small>信件与配图均已加密，口令无法找回。</small><a class="home" href="/">写一封新信</a></section>`;
 $('unlock').onsubmit=async e=>{
  e.preventDefault();if(busy)return;busy=true;
  const form=e.target;form.inert=true;
  try{
   const id=location.pathname.split('/').pop();
   const data=await unlock(id,$('key').value);
   if(document.hidden)return locked();
   if(!form.isConnected||typeof data.body!=='string'||!Number.isFinite(data.date)||typeof data.image!=='string'||data.image&&!/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(data.image))throw Error('信件格式异常');
   now=new Date(data.date);picture=data.image;
   main.className='wrap center opened';
   main.innerHTML=letter(data.body,true)+`<button id="relock" class="primary">${ico('lock')} 重新锁定</button>`;
   lines(data.body,true);picture='';$('relock').onclick=locked;
   controls(id,data.token)
  }catch(err){note(err.message);if($('key'))$('key').value=''}
  finally{form.inert=false;busy=false}
 }
}
window.addEventListener('pagehide',()=>{abortAI?.abort();if(location.pathname.startsWith('/c/'))locked()});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&$('relock'))locked()});
const indexKey='mark.links';
function entries(){
 try{
  return JSON.parse(localStorage.getItem(indexKey)||'[]').filter(x=>/^[a-f0-9]{32}$/.test(x.id)&&Number.isFinite(x.time))
 }catch{return []}
}
function track(id,add){
 const list=entries().filter(x=>x.id!==id);
 if(add)list.unshift({id,time:Date.now()});
 try{localStorage.setItem(indexKey,JSON.stringify(list));return true}catch{note('本机存储不可用，请单独保留链接');return false}
}
function remember(id){return track(id,true)}
$('library').onclick=()=>{
 const list=entries();
 modal('我的信匣',`<p>本浏览器收藏的 ${list.length} 封信。这里只记录入口和收藏时间，开信仍需要口令。</p>
 ${list.map(x=>`<div class="saved"><a href="/c/${x.id}" target="_blank" rel="noopener">${ico('lock')} ${new Date(x.time).toLocaleDateString('zh-CN')} · ${x.id.slice(-6)}　开信</a><button data-forget="${x.id}">移除链接</button></div>`).join('')}
 <p>移除链接不删除原信。解锁后来信底部可下载密文或销毁信件。</p>
 <button class="primary full" id="restore">读取加密备份</button><input id="import" type="file" accept=".mark" hidden>`);
 document.querySelectorAll('[data-forget]').forEach(b=>b.onclick=()=>{
  if(confirm('移除本机链接前，请确保已另存开信地址。继续吗？')&&track(b.dataset.forget,false))$('library').click()
 });
 $('restore').onclick=()=>$('import').click();
 $('import').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  if(file.size>4300000)return alert('备份文件过大');
  try{
   const record=JSON.parse(await file.text());
   modal('在本机读取备份',`<p>文件不会上传。原链接已失效时，也能用原口令查看备份。</p><form id="readcopy">${passInput('original','原开信口令')}<button class="primary full">查看信件</button><p role="alert" id="warning"></p></form>`);
   $('readcopy').onsubmit=async ev=>{
    ev.preventDefault();
    const form=ev.target;
    try{
     const data=await decryptRecord(record,$('original').value);
     if(!form.isConnected||!dlg.open||document.hidden)return;
     if(typeof data.body!=='string'||!Number.isFinite(data.date)||typeof data.image!=='string'||data.image&&!/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(data.image))throw Error('备份格式有误');
     modal('信件备份 · '+new Date(data.date).getFullYear(),'<img class="backup" alt="备份配图">'+(data.image?'':'<small>AI 生成插画</small>')+'<p class="backupBody"></p><button class="primary full" id="lockBackup">关闭备份</button>');
     document.querySelector('.backup').src=data.image||'/sea.png';
     document.querySelector('.backupBody').textContent=data.body;
     $('lockBackup').onclick=()=>dlg.close()
    }catch(err){if(form.isConnected)$('warning').textContent=err.message}
   }
  }catch{alert('请选择有效的 .mark 加密备份')}
 }
};
function controls(id,token){
 main.insertAdjacentHTML('beforeend',`<div class="row tools"><button id="bookmark">收藏链接</button><button id="backup">下载加密备份</button>${token?'<button id="erase">销毁信件</button>':''}</div>`);
 $('bookmark').onclick=()=>{if(remember(id))note('已收藏到本机信匣')};
 $('backup').onclick=async()=>{
  try{
   const r=await fetch('/api/capsules/'+id,{cache:'no-store'});
   if(!r.ok)throw Error();
   const {cipher,salt,iv}=await r.json();
   const a=document.createElement('a');a.download='Mark-'+id.slice(-6)+'.mark';
   a.href=URL.createObjectURL(new Blob([JSON.stringify({cipher,salt,iv})],{type:'application/octet-stream'}));
   a.click();setTimeout(()=>URL.revokeObjectURL(a.href),4000)
  }catch{note('下载失败，请稍后重试')}
 };
 if(token)$('erase').onclick=()=>{
  modal('销毁这封信？','<p>将永久删除服务器中的这封信，原链接及 NFC 卡将无法再打开。已下载到本地的备份仍然保留。</p><button class="primary full" id="destroy">确认永久删除</button><button class="full" id="cancel">保留信件</button>');
  $('cancel').onclick=()=>dlg.close();
  $('destroy').onclick=async e=>{
   e.target.disabled=true;
   try{
    await remove(id,token);track(id,false);dlg.close();
    main.className='wrap center';main.innerHTML='<section id="deleted" class="panel final"><h2>信件已销毁</h2><p>开信链接和 NFC 卡已失效。</p><a href="/" class="primary">返回首页</a></section>'
   }catch(err){dlg.close();note(err.message)}
  }
 }
}
document.addEventListener('visibilitychange',()=>{
 if(!document.hidden)return;
 if($('key'))$('key').value='';
 if(dlg.open&&!$('upload')&&!$('import'))dlg.close()
});
if(location.pathname.startsWith('/c/'))locked();else render();
