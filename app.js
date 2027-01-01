import {initializeApp} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {getAuth,signInAnonymously} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {getDatabase,ref,get,set,onValue,onDisconnect} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

const app=initializeApp({
  apiKey:"AIzaSyA0bZsg-Fc2fRAcJZdow9UaWT-gSLsCDPA",
  authDomain:"vino-tambola-game.firebaseapp.com",
  databaseURL:"https://vino-tambola-game-default-rtdb.firebaseio.com",
  projectId:"vino-tambola-game",
  appId:"1:1020344199388:web:d1dfd410a038683a736c19"
});
const db=getDatabase(app),$=i=>document.getElementById(i);
const PRIZES=['Early five','Top line','Middle line','Bottom line','Full house'];
let uid,code,room={},called=[],stopListening,timer,busy=false,follow=false,joining=false;
const seen=new Set();
const COINS=[10,20,20,20,50];
const read=(k,d)=>JSON.parse(localStorage.getItem(k))??d;
const balance=()=>Object.values(read('wallet2',{})).reduce((a,b)=>a+b,0)-read('spent',0);
function buy(item,price){
  if(balance()<price)return;
  localStorage.setItem('spent',read('spent',0)+price);
  localStorage.setItem('owned',JSON.stringify([...read('owned',[]),item]));
}
let endPresence;
function offline(){endPresence?.();endPresence=null}
function online(){
  offline();
  const me=at('players/'+uid+'/online');
  const stop=onValue(ref(db,'.info/connected'),s=>{if(s.val())onDisconnect(me).set(false).then(()=>set(me,true)).catch(()=>{})});
  endPresence=()=>{stop();onDisconnect(me).cancel();set(me,false).catch(()=>{})};
}
const pop=document.createElement('div');
pop.style.cssText='position:fixed;inset:0;z-index:9;background:#8e1763;color:#fff;display:none;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:20px';
pop.innerHTML='<div style="font-size:5rem">🏆</div><div style="font-size:1.6rem"></div><div style="font-size:3rem;font-weight:800;overflow-wrap:anywhere;margin:16px 0"></div><button style="background:#ffc53d;color:#2a1030;font-size:1.4rem;padding:14px 48px">OK</button>';
document.body.append(pop);
const say=m=>$('msg').textContent=m;
const at=p=>ref(db,'games/'+code+(p?'/'+p:''));
const el=(tag,text,cls)=>{const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;return e};

function rng(a){return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
function ticket(n){
  const r=rng(Number(code)*10007+n),mix=a=>{for(let i=a.length-1;i>0;i--){const j=r()*(i+1)|0;[a[i],a[j]]=[a[j],a[i]]}return a};
  let g;do{g=[0,1,2].map(()=>mix([0,1,2,3,4,5,6,7,8]).slice(0,5))}while(new Set(g.flat()).size<9);
  const t=[0,1,2].map(()=>Array(9).fill(0));
  for(let c=0;c<9;c++){
    const rows=[0,1,2].filter(i=>g[i].includes(c)),lo=c?c*10:1,hi=c==8?90:c*10+9;
    const pick=mix(Array.from({length:hi-lo+1},(_,i)=>lo+i)).slice(0,rows.length).sort((a,b)=>a-b);
    rows.forEach((row,i)=>t[row][c]=pick[i]);
  }
  return t;
}
const ended=g=>Object.values(g?.claims||{}).some(c=>c.prize==4&&c.status=='won');
const judged=new Set();
function judge(){
  if(room.hostId!=uid)return;
  for(const [id,c] of Object.entries(room.claims||{})){
    const p=room.players?.[c.uid];
    if(!p||c.status!='pending'||judged.has(code+id))continue;
    judged.add(code+id);
    const late=Object.values(room.claims).some(x=>x.prize==c.prize&&x.status=='won'&&x.at<c.at);
    set(at('claims/'+id+'/status'),!late&&valid(p.ticket,c.prize,called.slice(0,c.at))?'won':'rejected').catch(e=>{judged.delete(code+id);say(e.message)});
  }
}
function valid(n,p,called){
  const t=ticket(n),done=a=>a.filter(v=>v).every(v=>called.includes(v));
  if(p==0)return t.flat().filter(v=>called.includes(v)).length>=5;
  return p==4?done(t.flat()):done(t[p-1]);
}

async function enter(host){
  const name=$('name').value.trim();
  if(!name)return say('Enter your name.');
  stopListening?.();stopListening=null;offline();room={};
  code=host?String(Math.floor(100000+Math.random()*900000)):$('code').value.trim();
  if(!/^\d{6}$/.test(code))return say('Enter the 6-digit game code.');
  try{
    if(host)await set(at('hostId'),uid);
    const snap=await get(at());
    if(!snap.exists())return say('No game with that code.');
    if(!host&&ended(snap.val())){$('lobby').hidden=false;$('game').hidden=true;return say('This game has ended. Ask the host for a new code.')}
    const old=snap.val().players?.[uid];
    await set(at('players/'+uid),{name,ticket:old?.ticket||1+Math.floor(Math.random()*9999)});
    $('lobby').hidden=true;$('game').hidden=false;say('');
    localStorage.setItem('name',name);
    online();
    stopListening=onValue(at(),s=>{room=s.val()||{};draw()},()=>say('Connection lost.'));
  }catch(e){say('Could not connect: '+e.message)}
}

async function newGame(){
  const old=code;stopAuto();
  await enter(true);
  if(code!=old)await set(ref(db,'games/'+old+'/claims/next'),{nextCode:code}).catch(e=>say(e.message));
}
function askNext(next){
  const box=el('div','');
  box.style.cssText='position:fixed;inset:0;z-index:10;background:#8e1763;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;text-align:center;padding:20px';
  const yes=el('button','Join new game'),no=el('button','Exit');
  yes.style.cssText=no.style.cssText='background:#ffc53d;color:#2a1030;font-size:1.3rem;min-width:220px';
  yes.onclick=()=>{box.remove();joining=false;$('code').value=next;enter(false)};
  no.onclick=()=>{box.remove();joining=false;$('leave').click()};
  box.append(el('h2','Game over. A new game is ready.'),yes,no);
  document.body.append(box);
}
function announce(){
  const next=room.claims?.next?.nextCode;
  if(follow&&next&&!joining){follow=false;joining=true;askNext(next);return}
  if(pop.style.display!='none')return;
  const win=Object.entries(room.claims||{}).find(([id,c])=>c.status=='won'&&!seen.has(code+id));
  if(!win)return;
  const [id,c]=win,name=room.players?.[c.uid]?.name||'Winner';
  pop.children[1].textContent=PRIZES[c.prize]+' winner';
  pop.children[2].textContent=name+' +'+COINS[c.prize]+' 🪙';
  pop.style.display='flex';
  speechSynthesis?.speak(new SpeechSynthesisUtterance('Congratulations '+name+'. '+PRIZES[c.prize]));
  if(c.prize==4)stopAuto();
  pop.lastChild.onclick=()=>{
    seen.add(code+id);pop.style.display='none';
    if(c.prize==4){
      const waiting=Object.values(room.claims).some(x=>x.prize==4&&x.status=='pending');
      if(room.hostId!=uid)follow=true;
      else if(!waiting&&!room.claims.next){newGame();return}
    }
    announce();
  };
}
const STICKERS=[['😀',0],['👏',0],['😂',0],['🔥',50],['🎉',100],['😎',150],['🚀',200],['👑',300],['🍅',30],['⚔️',60]];
const THEMES=[['Classic',0,'#8e1763'],['Gold',100,'linear-gradient(135deg,#8a6100,#ffd75e,#8a6100)'],['Diamond',300,'linear-gradient(135deg,#1565c0,#b3f0ff,#6a3fc4)']];
const fun=document.createElement('div');$('mine').after(fun);
const shown={};let shownCode,lastSent=0;
function float(text){
  const e=el('div',text);
  e.style.cssText='position:fixed;z-index:8;bottom:0;left:'+(10+Math.random()*50)+'%;font-size:2.6rem;pointer-events:none;white-space:nowrap';
  document.body.append(e);
  e.animate([{transform:'translateY(0) scale(.5)'},{transform:'translateY(-40vh) scale(1.3) rotate(10deg)'},{transform:'translateY(-75vh) scale(1) rotate(-10deg)',opacity:0}],{duration:3000}).onfinish=()=>e.remove();
}
function fly(text,left,top,frames,ms){
  const e=el('div',text);
  e.style.cssText='position:fixed;z-index:8;pointer-events:none;white-space:nowrap;font-size:4rem;left:'+left+';top:'+top;
  document.body.append(e);
  e.animate(frames,{duration:ms,easing:'ease-in'}).onfinish=()=>e.remove();
}
const P='perspective(500px) ';
const CHAT=['I am going to win 😎','Tambola king 👑','Wait ✋','Good game 👍','Can we start?','பாடி சோடா 🥤','All the best 🍀','So close! 😅','Call fast ⏩'];
function show(s,name){
  if(CHAT.includes(s)){
    const e=el('div',name+': '+s);
    e.style.cssText='position:fixed;z-index:8;pointer-events:none;left:8%;right:8%;top:35%;background:#8e1763;color:#fff;border:3px solid #ffc53d;border-radius:18px;padding:14px;text-align:center;font-size:1.4rem;font-weight:700';
    document.body.append(e);
    e.animate([{transform:P+'rotateX(90deg) scale(.5)'},{transform:P+'rotateX(0deg) scale(1.05)',offset:.2},{transform:'none',offset:.85},{transform:'translateY(-20vh)',opacity:0}],{duration:3000}).onfinish=()=>e.remove();
  }else if(s=='🍅'){
    fly('🍅','40%','40%',[{transform:P+'translate3d(-40vw,50vh,-600px) rotate(0deg)'},{transform:P+'translate3d(0,-10vh,0) rotate(400deg)'},{transform:P+'translate3d(0,0,200px) rotate(720deg)'}],900);
    setTimeout(()=>{fly('💥','30%','35%',[{transform:'scale(.3)'},{transform:'scale(3)',opacity:0}],900);fly('🍅 '+name,'25%','50%',[{transform:'scale(1.4,.5)'},{transform:'translateY(25vh) scale(.8,1.3)',opacity:0}],1800)},850);
  }else if(s=='⚔️'){
    for(const d of [-1,1])fly('🗡️','42%','40%',[0,1,2,3,4,5,6].map(i=>({transform:P+'translate3d('+d*(i%2?5:30)+'vw,'+(i%2?-6:6)+'vh,'+(i%2?120:-80)+'px) rotateY('+d*i*180+'deg) rotateZ('+d*i*60+'deg)'})),3000);
    fly('⚔️ '+name,'25%','60%',[{transform:P+'rotateY(0deg)'},{transform:P+'rotateY(720deg)',opacity:0}],3000);
  }else{
    const M={'😀':i=>[0,30-i*12,0,i*90,0,1],'👏':i=>[(i%2?-8:8),0,i%2?150:-100,i*60,0,i%2?1.6:.8],'😂':i=>[0,-i*3,60,0,i%2?35:-35,1.3],
      '🔥':i=>[i%2?4:-4,20-i*10,i*40,i*45,0,.6+i*.3],'🎉':i=>[0,-i*6,i*60,i*120,i*120,.5+i*.35],'😎':i=>[-45+i*18,0,i%3*90,i*72,0,1.3],
      '🚀':i=>[-30+i*12,45-i*18,-300+i*120,0,45,1],'👑':i=>[0,-55+i*11,80,i*144,0,1.8]};
    const f=M[s]||M['😀'],frames=[0,1,2,3,4,5].map(i=>{const [x,y,z,ry,rz,k]=f(i);return{transform:P+'translate3d('+x+'vw,'+y+'vh,'+z+'px) rotateY('+ry+'deg) rotateZ('+rz+'deg) scale('+k+')',opacity:i==5?0:1}});
    fly(s,'40%','45%',frames,2600);fly(name,'40%','65%',[{opacity:1},{opacity:0}],2600);
  }
}
function reactions(){
  const first=shownCode!=code;shownCode=code;
  for(const [k,p] of Object.entries(room.players||{})){
    const t=p.react?.t||0,key=code+k;
    if(!first&&t&&shown[key]!=t)show(p.react.e,p.name);
    shown[key]=t;
  }
}
function extras(me){
  const host=room.hostId==uid,owned=read('owned',[]),coins=balance();
  const has=(item,price)=>!price||owned.includes(item);
  const a=el('div','','row'),b=el('div','','row');
  const shop=(item,price,label,use)=>{
    const mine=has(item,price),x=el('button',mine?label:label+' 🔒'+price);
    x.disabled=!mine&&(host||coins<price);
    x.onclick=()=>{if(mine)return use();buy(item,price);draw()};
    return x;
  };
  a.append(...STICKERS.map(([e,price])=>shop(e,price,e,()=>{
    if(Date.now()-lastSent<3000)return;lastSent=Date.now();
    set(at('players/'+uid+'/react'),{e,t:lastSent}).catch(()=>{});
  })));
  const picked=+localStorage.getItem('theme')||0,use=THEMES[picked]&&has(THEMES[picked][0],THEMES[picked][1])?picked:0;
  $('ticket').style.background=THEMES[use][2];
  if(!host)b.append(...THEMES.map(([n,price],i)=>shop(n,price,(i==use?'✓ ':'')+n,()=>{localStorage.setItem('theme',i);draw()})));
  if(!host){
    const x=el('button','Change ticket (500 coins)');x.disabled=coins<500||called.length>0;
    x.onclick=async()=>{
      if(called.length||balance()<500||!confirm('Use 500 coins for a new ticket?'))return;
      try{await set(at('players/'+uid+'/ticket'),1+Math.floor(Math.random()*9999))}catch(e){return say(e.message)}
      localStorage.setItem('spent',read('spent',0)+500);localStorage.removeItem('marks-'+code);draw();
    };
    b.append(x);
  }
  if(!host){
    const day='daily-'+new Date().toLocaleDateString('en-CA'),taken=day in read('wallet2',{});
    const d=el('button',taken?'Daily bonus taken ✓':'🎁 Get daily bonus (+20)');d.disabled=taken;
    d.onclick=()=>{const w=read('wallet2',{});if(day in w)return;w[day]=20;localStorage.setItem('wallet2',JSON.stringify(w));draw()};
    b.prepend(d);
  }
  const chat=el('div','','row');
  chat.append(...CHAT.map(m=>{
    const x=el('button',m);
    x.onclick=()=>{if(Date.now()-lastSent<3000)return;lastSent=Date.now();set(at('players/'+uid+'/react'),{e:m,t:lastSent}).catch(e=>say(e.message))};
    return x;
  }));
  const top=Object.entries(room.players||{}).filter(([k])=>k!=room.hostId).map(([,p])=>p).sort((x,y)=>(y.coins||0)-(x.coins||0)).slice(0,10);
  const board=el('div','');
  board.append(el('h3','🏆 Leaderboard'),...(top.length?top.map((p,i)=>el('div',(['🥇','🥈','🥉'][i]||i+1+'.')+' '+p.name+' – '+(p.coins||0)+' coins')):[el('div','No players yet')]));
  fun.replaceChildren(board,el('h3','Quick chat'),chat,el('h3',host?'Stickers':'Stickers and tickets (your coins: '+coins+')'),a,b);
}
let starting=null,startCode;
const joined=()=>Object.entries(room.players||{}).filter(([k,p])=>k!=room.hostId&&p.online).length;
const ready=()=>room.hostId==uid&&!called.length&&!ended(room)&&joined()>=2;
function autoStart(){
  if(startCode!=code||!ready()){clearTimeout(starting);starting=null}
  if(starting||timer||!ready())return;
  startCode=code;say('Game starts automatically in 30 seconds');
  starting=setTimeout(()=>{starting=null;if(startCode==code&&ready()&&!timer){say('');$('auto').click()}},30000);
}
function draw(){
  const host=room.hostId==uid,me=room.players?.[uid];
  called=Object.values(room.calledNumbers||{});
  $('title').textContent='Game code: '+code;
  $('ball').textContent=called.at(-1)||'–';
  $('ctl').hidden=!host;$('mine').hidden=host;
  [...$('board').children].forEach((s,i)=>s.className=called.includes(i+1)?'on':'');
  if(me&&!host){
    const wallet=JSON.parse(localStorage.getItem('wallet2')||'{}');
    for(const [id,c] of Object.entries(room.claims||{}))if(c.uid==uid&&c.status=='won')wallet[code+id]=COINS[c.prize];
    localStorage.setItem('wallet2',JSON.stringify(wallet));
    const total=balance();
    if((me.coins||0)!=total)set(at('players/'+uid+'/coins'),total).catch(()=>{});
  }
  const live=Object.entries(room.players||{}).filter(([k,p])=>k!=room.hostId&&p.online);
  $('players').textContent='Playing now: '+live.length+(live.length?' ('+live.map(([,p])=>p.name+' 🪙'+(p.coins||0)).join(', ')+')':'');
  if(!host&&me){
    const key='marks-'+code,marks=new Set(JSON.parse(localStorage.getItem(key)||'[]'));
    $('ticket').replaceChildren(...ticket(me.ticket).flat().map(v=>{
      const b=el('button',v||'',marks.has(v)&&called.includes(v)?'on':'');
      if(v)b.onclick=()=>{if(!called.includes(v))return say(v+' is not called yet');say('');marks.has(v)?marks.delete(v):marks.add(v);localStorage.setItem(key,JSON.stringify([...marks]));b.classList.toggle('on')};
      return b;
    }));
    $('prizes').replaceChildren(...PRIZES.map((p,i)=>{
      const b=el('button','Claim '+p);b.disabled=ended(room)||!!room.claims?.[uid+'_'+i]||Object.values(room.claims||{}).some(c=>c.prize==i&&c.status=='won'&&c.at<called.length);
      b.onclick=()=>!valid(me.ticket,i,called)?alert(PRIZES[i]+' is not complete. False claim blocked.'):set(at('claims/'+uid+'_'+i),{uid,prize:i,status:'pending',at:called.length}).then(()=>say('')).catch(e=>say(e.message));
      return b;
    }));
  }
  $('claims').replaceChildren(...Object.entries(room.claims||{}).map(([id,c])=>{
    const p=room.players?.[c.uid];if(!p)return el('p','');
    const row=el('div',`${p.name}: ${PRIZES[c.prize]} (${c.status})`,'row');
    return row;
  }));
  extras(me);
  reactions();
  announce();
  setTimeout(judge);
  autoStart();
}

function stopAuto(){clearInterval(timer);timer=null;$('auto').textContent='Auto call'}
async function call(){
  if(busy)return;
  if(ended(room))return stopAuto();
  const left=Array.from({length:90},(_,i)=>i+1).filter(n=>!called.includes(n));
  if(!left.length)return stopAuto();
  const n=left[Math.floor(Math.random()*left.length)];
  busy=true;
  try{await set(at('calledNumbers'),[...called,n]);speechSynthesis?.speak(new SpeechSynthesisUtterance(String(n)))}
  catch(e){stopAuto();say(e.message)}
  busy=false;
}
const invite=el('button','Invite friends');$('ctl').append(invite);
invite.onclick=async()=>{
  const url=location.origin+location.pathname+'?code='+code;
  try{
    if(navigator.share)await navigator.share({title:'Vino Thambula Game',text:'Join my tambola game',url});
    else{await navigator.clipboard.writeText(url);say('Link copied')}
  }catch(e){}
};
$('name').value=localStorage.getItem('name')||'';
for(let i=1;i<=90;i++)$('board').append(el('span',i));
$('create').onclick=()=>enter(true);
$('join').onclick=()=>enter(false);
$('next').onclick=call;
$('auto').onclick=()=>{if(timer)return stopAuto();$('auto').textContent='Pause';call();timer=setInterval(call,6000)};
$('leave').onclick=()=>{stopAuto();clearTimeout(starting);starting=null;follow=false;offline();stopListening?.();$('game').hidden=true;$('lobby').hidden=false};

document.querySelector('h1').textContent+=' v7';
const support=el('div',''),qrImg=el('img','');
qrImg.src='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAUgAAAFICAAAAAAXfzjvAAAEDElEQVR42u3dy27bMBAFUKnI//+yusjOkDwPDpG0PnfX2pbjAxK4kETxvA6ZyB8EIEGCFJAgQYIUkCBBCkiQIEEKSJAgQQpIkCAFJEiQIAUkSJAgBeRvyVf0hrN54Ovl89ficZ+O9/TvY+h7n45jRJraIEEKSJAg9ciZHnUEPS77/1H/iz6X/Xu7v8eINLVBghSQIEFKrUdGvWp13Xe2H3Z75rX59xiRpjZIkAISJEg9cjbd85DR567i60akqQ1SQIIEKSD/rR6Z7Y+v/e/1/dnPRf3ViDS1QQpIkCBBys/0yF3Xr7vXo7v3X073SyMSJEiQAhIkSD3yfW9bTXa9THV9dvX+ytOINLVBCkiQIEHK1h65+3pwdl111PvOoK/u/j1GJEiQIAUkSJB6ZK6PPb1ePR/YXS9T/d6pdeBGpKkNEqSABAlSvmtS1I+69xdm+1f1Ovdqn6w+H/0yIk1tkCAFJEiQcpfxdTbV84jV85jjRTromUakqQ0SpIAECVLua1R1X5fVfW2ejrdrv8Pu+6q/24g0tUGCFJAgQX5YyvdHdvc9jJ7/mO111f0Oz+HjGZGmNkiQAhIkSPmuWVPnI6P7Dav3YXbXVWf3wZne98aIBAkSpIAECVKPfN8Dq9eXs/tad9fZrPbR7r7cRqSpDRKkgAQJ8sPT3hcxe79jtjdmX7+Gjvv0futsTG2QAhIkSJCSyjl1/Xi1b1avN1fv25x6rpARaWqDBCkgQYKUWo+s7l8Yfb57v+Tquu6j+Pe6rm1qgwQpIEGClNukr2tXrydHfbN6HnJqv5rp9TVGJEiQIAUkSJB6ZK93TZ83rN6XWN0Xcer8oxFpaoMEKSBBgtQjZ5JdX7Mr0XnNbk91f6SpDRKkgAQJUu5r0ur+2kfQs1b3sZ7aR2f6/k0j0tQGCVJAggSpRxY/UOxj2V622lerfTL6/+r3GZGmNkiQAhIkSD2yeaDFvhb1t+x5zWxv7PZQI9LUBglSQIIEKcdxFNbZdPtk9jjV/RSrzz3v/h3OR5raIEEKSJAg5b5WXbu/IOhr3XU4u58z7vmRpjZIAQkSJEh5m/HzkU+9rfv8yennAXXPlxqRpjZIkAISJEip9cinHpjtndXzhN3r4dnzh9XXPffH1AYJUkCCBClrPTLqdavP0+nub7O6HqfbX41IUxskSAEJEqQeuTfd68tT5zGr18u7+9oYkaY2SJACEiRIPXJvn+z2wCPZ+7I9dKo/GpGmNkiQAhIkSD2y1werWd2fJnvcc/PvMCJNbZAgBSRIkHrkbJ/L9sbqupjuecfoeFGvtM7G1AYJUkCCBCn3NeliYESCBCkgQYIEKSBBghSQIEGCFJAgQYIUkCBBCkiQIEEKSJAgQQpIkP9X/gJWb/OpqjieYwAAAABJRU5ErkJggg==';
qrImg.alt='UPI QR code';qrImg.style.cssText='display:none;width:240px;max-width:100%;margin:10px auto';
const show_qr=el('button','Support the app (optional)');
show_qr.onclick=()=>qrImg.style.display=qrImg.style.display=='none'?'block':'none';
qrImg.onclick=()=>location.href='upi://pay?pa=vsvs1990-2@okhdfcbank&pn=Vinoth%20Settu&cu=INR';
qrImg.style.cursor='pointer';
support.append(show_qr,qrImg,el('p','Tap the QR code to open your UPI app, or scan it from another phone. Voluntary only: no coins, tickets or game advantage.'));
document.querySelector('main').append(support);
let taps=0;
document.querySelector('h1').onclick=()=>{
  if(!uid||++taps<5)return;
  taps=0;say('Your ID: '+uid+' (copied)');
  navigator.clipboard?.writeText(uid).catch(()=>{});
};
$('create').hidden=true;
signInAnonymously(getAuth(app))
  .then(c=>{uid=c.user.uid;$('create').disabled=$('join').disabled=false;say('Ready');
    get(ref(db,'admins/'+uid)).then(a=>{if(a.val()===true&&!new URLSearchParams(location.search).get('code'))$('create').hidden=false}).catch(()=>{});
    const invited=new URLSearchParams(location.search).get('code');
    if(invited){$('code').value=invited;$('create').hidden=true;if($('name').value)enter(false);else say('Enter your name and tap Join game')}
  })
  .catch(e=>say('Sign-in failed. Turn on Anonymous sign-in in Firebase. '+e.code));
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js');
