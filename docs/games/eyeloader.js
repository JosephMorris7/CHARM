/* CHARM Eye Loader: ASCII robot eye -> star -> pixel dissolve into the landing page */
(function(){
'use strict';
var cfg={speed:1,once:true,bg:'#0c0907',accent:'#f2804a',cream:'#f3ead8'},uc=window.EyeLoaderConfig||{};
for(var k in uc)cfg[k]=uc[k];
var root=document.documentElement,KEY='charm-eyeloader-seen';
function seen(){try{return sessionStorage.getItem(KEY)==='1'}catch(e){return false}}
function mark(){try{sessionStorage.setItem(KEY,'1')}catch(e){}}
var running=null;
function start(){
if(running)return;
if((window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches)||(cfg.once&&seen())){root.classList.add('eye-loaded','eye-static');document.dispatchEvent(new CustomEvent('eyeloader:done'));return;}
root.classList.remove('eye-loaded','eye-static');
var cover=document.createElement('style');
cover.textContent='html::after{content:"";position:fixed;inset:0;background:'+cfg.bg+';z-index:2147483646;pointer-events:none}';
(document.head||root).appendChild(cover);
var savedOverflow=root.style.overflow;root.style.overflow='hidden';
var vis=document.createElement('canvas');vis.setAttribute('aria-hidden','true');
vis.style.cssText='position:fixed;left:0;top:0;width:100%;height:100%;z-index:2147483647;display:block;pointer-events:auto;background:transparent';
root.appendChild(vis);
var frame=document.createElement('canvas'),rem=document.createElement('canvas');
var vx=vis.getContext('2d'),fx=frame.getContext('2d'),rx=rem.getContext('2d',{willReadFrequently:true});
var CW=8,CH=12,CHARS=' .`-\':,_^=;><+!rc*/z?sLTv)J7(|Fi{C}fI31tlu[neoZ5Yxjya]2ESwqkP6h9d4VpOGbUAKXHm8RD#$Bg0MNWQ%&@';
var NCH=CHARS.length;
function hex(h){h=h.replace('#','');if(h.length===3)h=h.replace(/./g,'$&$&');return[parseInt(h.substr(0,2),16),parseInt(h.substr(2,2),16),parseInt(h.substr(4,2),16)]}
function mix(a,b,t){return[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t]}
var BG=hex(cfg.bg),AC=hex(cfg.accent),CR=hex(cfg.cream),BLK=[0,0,0],WH=[255,255,255];
var deep=mix(AC,BG,.8);
function ramp(stops){var o=[];for(var i=0;i<16;i++){var p=i/15*(stops.length-1),j=Math.min(stops.length-2,Math.floor(p)),c=mix(stops[j],stops[j+1],p-j);o.push('rgb('+(c[0]|0)+','+(c[1]|0)+','+(c[2]|0)+')')}return o}
var RAMPS=[ramp([deep,mix(AC,BLK,.38),AC,mix(AC,WH,.5),WH]),ramp([deep,mix(CR,BG,.62),CR,WH])];
var dpr=Math.min(2,window.devicePixelRatio||1),W,H,Wp,Hp,cols,rows,atlas;
function buildAtlas(){
var cw=CW*dpr,ch=CH*dpr;atlas=document.createElement('canvas');atlas.width=NCH*cw;atlas.height=32*ch;
var a=atlas.getContext('2d');a.font='600 '+(11*dpr)+'px ui-monospace,Menlo,Consolas,monospace';a.textAlign='center';a.textBaseline='middle';
for(var r=0;r<2;r++)for(var s=0;s<16;s++){a.fillStyle=RAMPS[r][s];for(var i=1;i<NCH;i++)a.fillText(CHARS[i],i*cw+cw/2,(r*16+s)*ch+ch/2+dpr*.5)}
}
var bgDim,appear,jit,jitStep=-1;
function setup(){
W=window.innerWidth;H=window.innerHeight;Wp=Math.round(W*dpr);Hp=Math.round(H*dpr);
[vis,frame,rem].forEach(function(c){c.width=Wp;c.height=Hp});
cols=Math.ceil(W/CW);rows=Math.ceil(H/CH);var n=cols*rows;
bgDim=new Float32Array(n);appear=new Float32Array(n);jit=new Float32Array(n);
for(var i=0;i<n;i++){bgDim[i]=Math.random()<.55?.03+Math.random()*.1:0;appear[i]=Math.random()*.33+((i/cols|0)/rows)*.12}
jitStep=-1;
}
buildAtlas();setup();
/* sparkles (normalised positions) */
var SPN=Math.round(window.innerWidth*window.innerHeight/8000),SP=[];
for(var i=0;i<SPN;i++)SP.push({x:Math.random(),y:Math.random(),size:7+48*Math.pow(Math.random(),3.2),born:Math.random()*.75,f:2+Math.random()*3,ph:Math.random()*6.283,burst:Math.random()*.15*1.3,done:false});
/* timeline */
var T_OPEN=.5,T_LOOK=1.5,T_ZOOM=3.5,T_MORPH=4.215,T_SPARK=4.935,T_DIS=6.235,DIS=1.3;
function clamp(x,a,b){return x<a?a:x>b?b:x}
function ease(t){t=clamp(t,0,1);return t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2}
var GK=[[0,0,0],[.12,0,0],[.24,-.42,.02],[.40,-.42,.02],[.50,.38,-.04],[.64,.38,-.04],[.74,-.12,-.16],[.86,-.12,-.16],[1,0,0]];
function gazeAt(f){for(var i=0;i<GK.length-1;i++){var a=GK[i],b=GK[i+1];if(f<=b[0]){var e=ease((f-a[0])/(b[0]-a[0]||1));return[a[1]+(b[1]-a[1])*e,a[2]+(b[2]-a[2])*e]}}return[0,0]}
/* noise for iris fibres */
function tab(n){var a=[];for(var i=0;i<n;i++)a.push(Math.random());return a}
var N24=tab(24),N48=tab(48),N96=tab(96);
function vn(t,n,a){var x=(t/(Math.PI*2)+.5)*n,i=Math.floor(x),f=x-i;f=f*f*(3-2*f);return a[((i%n)+n)%n]*(1-f)+a[(((i+1)%n)+n)%n]*f}
var S={t:0,open:.04,gx:0,gy:0,lift:0,m:0,sp:0,zoom:1};
var oR=0,oP=0,oB=0;
function put(r,p,b){oR=r;oP=p;oB=b}
function field(x,y){
var ax=x<0?-x:x,ay=y<0?-y:y,m=S.m,fade=1-m,has=false;
var q=ax*ax*ax*ax+Math.pow(ay/.74,4),r=Math.sqrt(x*x+y*y);
var top=-(.5+S.lift)*S.open,bot=.5*S.open;
if(q<1){var dome=1-.32*q,br=.95*dome*(1-.12*y);if(Math.abs(ax-.74)<.012)br*=.45;if(q>.92)br*=.55;put(1,.6+.2*dome,br*fade);has=true;
var bd=Math.sqrt((ax-.82)*(ax-.82)+(ay-.47)*(ay-.47));if(bd<.025)put(1,.9,.85*fade);else if(bd<.055)put(1,.25,.2*fade)}
if(r<.67&&r>=.6){put(0,.08,.22*fade);has=true}
if(r<.6){
var rim=Math.exp(-Math.pow((r-.6)/.03,2)),b=.13+.45*rim;if(y>top)b*=1-.5*Math.exp(-(y-top)/.1);put(0,.12+.3*rim,b*fade);has=true;
var dx=x-S.gx*.5,dy=y-S.gy*.5,p=2-1.5*m,R=.47*(1-.06*m)*(m>0?1+.015*Math.sin(9*S.t):1);
var adx=dx<0?-dx:dx,ady=dy<0?-dy:dy,rr;
if(m<=0)rr=Math.sqrt(dx*dx+dy*dy)/R;else rr=Math.pow(Math.pow(adx,p)+Math.pow(ady,p),1/p)/R;
if(rr<1){
var ang=Math.atan2(dy,dx),rings=.5+.5*Math.cos(rr*9*Math.PI),fib=.5*vn(ang,24,N24)+.3*vn(ang,48,N48)+.2*vn(ang,96,N96);
var coll=.25*Math.exp(-Math.pow((rr-.6)/.06,2)),limb=rr>.9?.55:1,near=rr<.5?.9:1,light=1+.15*(dy/.47);
var ts=y>top?.55*Math.exp(-(y-top)/.12):0;
var ib=(.74+.22*rings+.12*fib+coll)*limb*near*light*(1-ts),ip=.58+.2*(1-rr)+.08*rings;
if(m>0){var sb=.62+.35*(1-rr)+.3*S.sp,spp=.5+.22*(1-rr)+.35*S.sp;ib=ib*(1-m)+sb*m;ip=ip*(1-m)+spp*m}
put(0,clamp(ip,0,1),ib);
if(m<=0){
if(rr<.39*(1+.05*Math.sin(S.t*1.6)))put(0,.1,.02);
var u=dx/.47,v=dy/.47,cu=u+.36,cv=v+.36;
if(Math.abs(cu)<.14&&Math.abs(cv)<.14&&Math.abs(cu)>.011&&Math.abs(cv)>.011)put(1,1,1);
var du=u-.3,dv=v-.28;if(du*du+dv*dv<.0036)put(1,1,1)}
}}
/* shutter plates */
var inTop=y<top&&(r<.6||(y>top-.17&&ax<.64)),inBot=y>bot&&(r<.6||(y<bot+.17&&ax<.64));
if(inTop||inBot){var ed=inTop?top-y:y-bot,pb=((Math.floor((y+10)/.042)&1)?.95:.7),pp=.56;if(ed<.025){pb+=.25;pp+=.15}
var e4=ax/.64;pb*=1-.3*e4*e4*e4*e4;put(0,pp,pb*fade);has=true}
return has}
/* state helpers */
var T=0,last=0,raf=0,dissolving=false,disInit=false,loadedAdded=false,firstDrawn=false,finished=false;
function updateState(){
var t=T;S.t=t;
var op;
if(t<T_OPEN)op=.04;else op=.04+.96*ease((t-T_OPEN)/1);
var g=[0,0];if(t>=T_LOOK){g=gazeAt(clamp((t-T_LOOK)/2,0,1))}
var bt=t-(T_LOOK+2*.45);if(bt>0&&bt<.24)op*=1-.97*Math.sin(Math.PI*bt/.24);
S.open=op;S.gx=g[0];S.gy=g[1];S.lift=Math.max(0,-g[1])*.06;
S.zoom=1+.9*ease((t-T_ZOOM)/1.3);
S.m=ease((t-T_MORPH)/1.2);
S.sp=ease((t-T_SPARK)/1.3);
}
function drawEye(){
fx.fillStyle=cfg.bg;fx.fillRect(0,0,Wp,Hp);
var step=Math.floor(T*12);if(step!==jitStep){jitStep=step;for(var i=0;i<jit.length;i++)jit[i]=(Math.random()-.5)*.16}
var unit=Math.min(W*.37,H*.6)*S.zoom,cx=W/2,cy=H/2,cw=CW*dpr,ch=CH*dpr,dimK=1-.5*S.sp;
for(var ry=0;ry<rows;ry++){
var py=(ry*CH+CH/2-cy)/unit,odd=ry&1;
for(var cx0=0;cx0<cols;cx0++){
var i=ry*cols+cx0,ap=(T-appear[i])/.15;if(ap<=0)continue;if(ap>1)ap=1;
var has=field((cx0*CW+CW/2-cx)/unit,py),r,p,b;
if(has&&oB>.01){r=oR;p=oP;b=oB}else{var d=bgDim[i];if(d===0)continue;r=1;p=.05;b=d*dimK}
b+=jit[i];if(odd)b*=.84;if(b<=0)continue;if(b>1)b=1;
var ci=Math.round(b*(NCH-1));if(ci<=0)continue;
var row=r*16+Math.round(clamp(p,0,1)*15);
fx.globalAlpha=ap*(.3+.7*b);
fx.drawImage(atlas,ci*cw,row*ch,cw,ch,cx0*cw,ry*ch,cw,ch);
}}
fx.globalAlpha=1;
/* sparkles */
var tp=T-T_SPARK;
if(tp>0){fx.textAlign='center';fx.textBaseline='middle';
for(var s=0;s<SP.length;s++){var sp=SP[s],age=tp-sp.born*1.3;if(age<=0)continue;
var fin=clamp(age/.25,0,1),tw=.65+.35*Math.sin(age*sp.f*6.283+sp.ph),sz=sp.size*(.75+.25*tw)*fin;
var cm=mix(AC,[255,230,207],clamp(age/.9,0,1)),col='rgb('+(cm[0]|0)+','+(cm[1]|0)+','+(cm[2]|0)+')';
fx.globalAlpha=fin*tw;fx.fillStyle=col;fx.shadowColor=col;fx.shadowBlur=(4+.35*sp.size)*dpr;
fx.font=(sz*dpr)+'px system-ui,"Segoe UI Symbol",sans-serif';fx.fillText('✦',sp.x*Wp,sp.y*Hp)}
fx.globalAlpha=1;fx.shadowBlur=0}
/* progress bar */
var pt=(T-T_MORPH)/(T_DIS-T_MORPH);
if(pt>0){var tw2=Math.min(260,W*.5),bx=16,by=H-42,al=clamp(pt*8,0,1);fx.globalAlpha=al;
fx.fillStyle=RAMPS[0][0];fx.fillRect(bx*dpr,by*dpr,tw2*dpr,4*dpr);fx.fillStyle=cfg.accent;fx.fillRect(bx*dpr,by*dpr,tw2*dpr*ease(pt),4*dpr);fx.globalAlpha=1}
vx.clearRect(0,0,Wp,Hp);vx.drawImage(frame,0,0);
}
/* dissolve */
var blocks=[],ptr=0,parts=[],bursts=[],pix,BS;
function initDissolve(){
disInit=true;vis.style.pointerEvents='none';
rx.clearRect(0,0,Wp,Hp);rx.drawImage(frame,0,0);pix=rx.getImageData(0,0,Wp,Hp).data;
BS=Math.round(12*dpr);var bw=Math.ceil(Wp/BS),bh=Math.ceil(Hp/BS);
var seeds=SP.map(function(s){return[s.x*Wp,s.y*Hp,s.size*dpr]});
var us=Math.min(W*.37,H*.6)*1.9;seeds.push([Wp/2,Hp/2,us*.47*2.2*dpr]);
var tmp=[],maxd=1;
for(var by=0;by<bh;by++)for(var bx=0;bx<bw;bx++){var x=bx*BS+BS/2,y=by*BS+BS/2,best=1e9;
for(var s=0;s<seeds.length;s++){var sd=seeds[s],dd=Math.sqrt((x-sd[0])*(x-sd[0])+(y-sd[1])*(y-sd[1]));dd=Math.max(0,dd-1.2*sd[2])/(1+sd[2]/dpr/30);if(dd<best)best=dd}
if(best>maxd)maxd=best;tmp.push([bx,by,best])}
blocks=tmp.map(function(b){return{x:b[0]*BS,y:b[1]*BS,d:(.72*b[2]/maxd+.15*Math.random())*DIS}});
blocks.sort(function(a,b){return a.d-b.d});ptr=0;
}
function spawn(x,y,w,col,vxs,vys){parts.push({x:x,y:y,w:w,c:col,vx:vxs,vy:vys,a:0})}
function drawDissolve(dt){
var td=T-T_DIS;
if(!loadedAdded&&td>=DIS*.25){loadedAdded=true;root.classList.add('eye-loaded')}
while(ptr<blocks.length&&blocks[ptr].d<=td){var b=blocks[ptr++],x=b.x,y=b.y,w=Math.min(BS,Wp-x),h=Math.min(BS,Hp-y);
var sr=0,sg=0,sb=0,sa=0,pts=[[.5,.5],[.2,.2],[.8,.2],[.2,.8],[.8,.8]];
for(var q=0;q<5;q++){var px=Math.min(Wp-1,Math.floor(x+w*pts[q][0])),py=Math.min(Hp-1,Math.floor(y+h*pts[q][1])),o=(py*Wp+px)*4;sr+=pix[o];sg+=pix[o+1];sb+=pix[o+2];sa+=pix[o+3]}
sr/=5;sg/=5;sb/=5;sa/=5;
rx.clearRect(x,y,w,h);
var lum=(.2126*sr+.7152*sg+.0722*sb)/255;
if(sa>20&&lum>.32){var col='rgb('+(sr|0)+','+(sg|0)+','+(sb|0)+')',kx=(Math.random()-.5)*280*dpr,ky=-(60+Math.random()*220)*dpr;
if(lum>.62){var hh=BS/2;for(var j=0;j<4;j++)spawn(x+(j&1)*hh,y+(j>>1)*hh,hh,col,(Math.random()-.5)*280*dpr,-(60+Math.random()*220)*dpr)}
else spawn(x,y,BS,col,kx,ky)}}
for(var s=0;s<SP.length;s++){var sp=SP[s];if(!sp.done&&td>=sp.burst){sp.done=true;var nb=6+Math.round(sp.size/5);
for(var j=0;j<nb&&bursts.length<400;j++){var an=Math.random()*6.283,sp2=(40+Math.random()*200)*dpr;bursts.push({x:sp.x*Wp,y:sp.y*Hp,vx:Math.cos(an)*sp2,vy:Math.sin(an)*sp2-60*dpr,w:(2+Math.random()*3)*dpr,c:Math.random()<.5?'#ffffff':'#ffd9bf',a:0})}}}
vx.clearRect(0,0,Wp,Hp);vx.drawImage(rem,0,0);
if(td<DIS*.6){for(var g=0;g<3;g++){var sh=(6+Math.random()*26)*dpr,sy=Math.random()*(Hp-sh),sft=(10+Math.random()*40)*dpr*(Math.random()<.5?-1:1);vx.drawImage(rem,0,sy,Wp,sh,sft,sy,Wp,sh)}}
var G=900*dpr;
for(var i=parts.length-1;i>=0;i--){var p=parts[i];p.a+=dt;if(p.a>=1){parts.splice(i,1);continue}p.vy+=G*dt;p.x+=p.vx*dt;p.y+=p.vy*dt;vx.globalAlpha=1-p.a;vx.fillStyle=p.c;vx.fillRect(p.x,p.y,p.w,p.w)}
vx.shadowBlur=8*dpr;
for(var i2=bursts.length-1;i2>=0;i2--){var p2=bursts[i2];p2.a+=dt;if(p2.a>=.9){bursts.splice(i2,1);continue}p2.vy+=G*.5*dt;p2.x+=p2.vx*dt;p2.y+=p2.vy*dt;vx.globalAlpha=1-p2.a/.9;vx.fillStyle=p2.c;vx.shadowColor=p2.c;vx.fillRect(p2.x,p2.y,p2.w,p2.w)}
vx.shadowBlur=0;vx.globalAlpha=1;
if(td>=DIS&&!parts.length&&!bursts.length)finish();
}
function restartAnims(){
/* replay the page's own entrance animations so they start as the loader dissolves */
try{document.getAnimations().forEach(function(a){if(a.effect&&a.effect.getTiming&&a.effect.getTiming().iterations===Infinity)return;if(a.transitionProperty)return;a.cancel();a.play()})}catch(e){}
}
function onKey(){if(!dissolving)T=Math.max(T,T_DIS)}
function onResize(){if(dissolving)return;W=window.innerWidth;H=window.innerHeight;setup()}
function loop(now){
if(finished)return;
var dt=Math.min(.1,Math.max(0,(now-last)/1000))*cfg.speed;last=now;
if(!firstDrawn){dt=0}
T+=dt;
if(T>=T_DIS&&!dissolving){dissolving=true;updateState();drawEye();initDissolve()}
if(!dissolving){updateState();drawEye()}else drawDissolve(dt);
if(!firstDrawn){firstDrawn=true;if(cover.parentNode)cover.parentNode.removeChild(cover)}
raf=requestAnimationFrame(loop);
}
function finish(){
if(finished)return;finished=true;cancelAnimationFrame(raf);
if(!loadedAdded)root.classList.add('eye-loaded');
if(vis.parentNode)vis.parentNode.removeChild(vis);if(cover.parentNode)cover.parentNode.removeChild(cover);
root.style.overflow=savedOverflow;
removeEventListener('pointerdown',onKey,true);removeEventListener('keydown',onKey,true);removeEventListener('resize',onResize);
blocks=[];pix=null;mark();running=null;
document.dispatchEvent(new CustomEvent('eyeloader:done'));
}
addEventListener('pointerdown',onKey,true);addEventListener('keydown',onKey,true);addEventListener('resize',onResize);
running={skip:function(){onKey()}};
var go=function(){last=performance.now();raf=requestAnimationFrame(loop)};
var started=false;function once(){if(started)return;started=true;go()}
if(document.fonts&&document.fonts.ready){document.fonts.ready.then(once);setTimeout(once,300)}else once();
}
window.EyeLoader={replay:function(){running=null;try{sessionStorage.removeItem(KEY)}catch(e){}start()},skip:function(){if(running)running.skip()}};
start();
})();
