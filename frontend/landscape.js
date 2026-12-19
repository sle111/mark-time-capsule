// The model selects the mood. Local drawing keeps photos and text out of image services.
export function landscape(scene,words) {
 const paper=document.createElement('canvas')
 paper.width=1200;paper.height=640
 const c=paper.getContext('2d')
 let state=12345
 for(const u of words)state=(state*31+u.codePointAt(0))>>>0
 const rand=()=>((state=Math.imul(1664525,state)+1013904223>>>0)/4294967296)
 const palette={
  night:['#142146','#4d6597','#fab790','#fef9d5','#5f73a0','#39496f','#182b4a','#101b34'],
  forest:['#76b6ae','#f9dda0','#ffeab0','#ffffdb','#80a697','#497f70','#235955','#123e40'],
  ocean:['#238ec8','#7fdadf','#fff4ca','#fff3b7','#699db0','#247b97','#0b5878','#103b58'],
  sunset:['#8a80ac','#ffab89','#ffdc94','#ffe8b8','#b97277','#925569','#553d59','#32283f']
 }[scene]
 const [top,mid,edge,sun,far,hill,shade,dark]=palette
 function grad(a,b,colors){
  const g=c.createLinearGradient(0,a,0,b)
  colors.forEach((x,i)=>g.addColorStop(i/(colors.length-1),x));return g
 }
 function rect(x,y,w,h,color){c.fillStyle=color;c.fillRect(x,y,w,h)}
 function spot(x,y,r,color){c.fillStyle=color;c.beginPath();c.arc(x,y,r,0,7);c.fill()}
 function shape(pts,color){
  c.beginPath();for(const [x,y] of pts)c.lineTo(x,y);c.closePath();c.fillStyle=color;c.fill()
 }
 const sx=490+rand()*330, sy=175+rand()*85
 rect(0,0,1200,420,grad(0,392,[top,mid,edge]))
 if(scene==='night'){
  for(let i=0;i<145;i++)spot(1200*rand(),rand()*280,rand()*1.9,'#fff9cd')
 }
 const glow=c.createRadialGradient(sx,sy,56,sx,sy,220)
 glow.addColorStop(0,sun+'95');glow.addColorStop(1,sun+'00')
 rect(0,0,1200,380,glow);spot(sx,sy,scene==='night'?47:74,sun)
 for(let i=0;i<22;i++){
  const x=rand()*1450-150,y=rand()*246+80,w=rand()*186+35
  shape([[x,y],[x+w*.58,y-rand()*9],[x+w,y],[x+w*.37,y+4]],sun+'54')
 }
 function ridge(y,h,color){
  const offset=rand()*10
  let p=[[0,640]]
  for(let x=0;x<=1200;x+=5)p.push([x,y-h*(.4+.35*Math.cos(x/141+offset)+.14*Math.sin(x/39)+rand()*.06)+48*Math.sin(x/1200*Math.PI)])
  shape([...p,[1200,640]],color)
 }
 ridge(362,135,far);ridge(384,85,hill)
 rect(0,380,1200,260,grad(380,640,[scene==='ocean'?'#47bbcb':mid,hill,shade]))
 for(let i=0;i<2300;i++){
  const y=rand()*259,x=rand()*1200
  rect(x,380+y,rand()*33+2,rand()*2+.6,Math.abs(x-sx)<rand()*(65+y*.6)?sun+'db':(rand()>.5?dark+'24':sun+'38'))
 }
 for(let i=0;i<7;i++){
  let x=sx+165+rand()*225,y=85+rand()*161,w=6+rand()*16
  c.strokeStyle=shade;c.lineWidth=2.3;c.beginPath();c.moveTo(x-w,y-6);c.quadraticCurveTo(x-5,y-6,x,y+3);c.quadraticCurveTo(x+4,y-8,x+w,y-9);c.stroke()
 }
 if(scene!=='forest'){
  const x=sx-190,y=454
  shape([[x-32,y],[x+40,y],[x+28,y+10],[x-24,y+10]],dark)
  shape([[x,y-87],[x-33,y-5],[x,y-5]],sun)
  shape([[x+4,y-63],[x+4,y-5],[x+32,y-5]],'#f16d4d')
 }
 for(const sign of [1,-1]){
  c.save();if(sign<0){c.translate(1200,0);c.scale(-1,1)}
  const rise=rand()*75
  const height=x=>418+rise+x*.37+Math.sin(x*.014)*14
  const pts=[[0,640]]
  for(let x=0;x<=600;x+=4)pts.push([x,height(x)-rand()*8])
  shape([...pts,[600,680]],dark)
  for(let i=0;i<67;i++){
   const x=rand()*342,y=height(x)+10,h=(1-x/415)*(rand()*145+40)*(scene==='forest'?1.6:.85)
   rect(x-2,y-h,4,h,dark)
   for(let k=0;k<6;k++){
    const yy=y-h+k*h*.126,w=h*(.058+.022*k)
    shape([[x-w,yy+h*.31],[x,yy],[x+w,yy+h*.31]],dark)
   }
  }
  for(let i=0;i<340;i++){
   const x=rand()*514,y=height(x)+rand()*130
   spot(x,y,rand()*4,rand()<.85?shade:sun)
  }
  c.restore()
 }
 const pixels=c.getImageData(0,0,1200,640)
 for(let i=0;i<pixels.data.length;i+=4){
  const noise=rand()*15-7.5
  for(let j=0;j<3;j++)pixels.data[i+j]+=noise
 }
 c.putImageData(pixels,0,0)
 return paper.toDataURL('image/jpeg',.9)
}