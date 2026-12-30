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
function valid(n,p){
  const t=ticket(n),done=a=>a.filter(v=>v).every(v=>called.includes(v));
  if(p==0)return t.flat().filter(v=>called.includes(v)).length>=5;
  return p==4?done(t.flat()):done(t[p-1]);
}

async function enter(host){
  const name=$('name').value.trim();
  if(!name)return say('Enter your name.');
  code=host?String(Math.floor(100000+Math.random()*900000)):$('code').value.trim();
  if(!/^\d{6}$/.test(code))return say('Enter the 6-digit game code.');
  try{
    if(host)await set(at('hostId'),uid);
    const snap=await get(at());
    if(!snap.exists())return say('No game with that code.');
    const old=snap.val().players?.[uid];
    await set(at('players/'+uid),{name,ticket:old?.ticket||1+Math.floor(Math.random()*9999)});
    $('lobby').hidden=true;$('game').hidden=false;say('');
    online();
    stopListening?.();room={};
    stopListening=onValue(at(),s=>{room=s.val()||{};draw()},()=>say('Connection lost.'));
  }catch(e){say('Could not connect: '+e.message)}
}

async function newGame(){
  const old=code;stopAuto();
  await enter(true);
  if(code!=old)await set(ref(db,'games/'+old+'/claims/next'),{nextCode:code}).catch(e=>say(e.message));
}
function announce(){
  const next=room.claims?.next?.nextCode;
  if(follow&&next&&!joining){follow=false;joining=true;$('code').value=next;enter(false).finally(()=>joining=false);return}
  if(pop.style.display!='none')return;
  const win=Object.entries(room.claims||{}).find(([id,c])=>c.status=='won'&&!seen.has(code+id));
  if(!win)return;
  const [id,c]=win,name=room.players?.[c.uid]?.name||'Winner';
  pop.children[1].textContent=PRIZES[c.prize]+' winner';
  pop.children[2].textContent=name;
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
function draw(){
  const host=room.hostId==uid,me=room.players?.[uid];
  called=Object.values(room.calledNumbers||{});
  $('title').textContent='Game code: '+code;
  $('ball').textContent=called.at(-1)||'–';
  $('ctl').hidden=!host;$('mine').hidden=host;
  [...$('board').children].forEach((s,i)=>s.className=called.includes(i+1)?'on':'');
  const live=Object.entries(room.players||{}).filter(([k,p])=>k!=room.hostId&&p.online);
  $('players').textContent='Playing now: '+live.length+(live.length?' ('+live.map(([,p])=>p.name).join(', ')+')':'');
  if(!host&&me){
    const key='marks-'+code,marks=new Set(JSON.parse(localStorage.getItem(key)||'[]'));
    $('ticket').replaceChildren(...ticket(me.ticket).flat().map(v=>{
      const b=el('button',v||'',marks.has(v)?'on':'');
      if(v)b.onclick=()=>{marks.has(v)?marks.delete(v):marks.add(v);localStorage.setItem(key,JSON.stringify([...marks]));b.classList.toggle('on')};
      return b;
    }));
    $('prizes').replaceChildren(...PRIZES.map((p,i)=>{
      const b=el('button','Claim '+p);b.disabled=!!room.claims?.[uid+'_'+i];
      b.onclick=()=>set(at('claims/'+uid+'_'+i),{uid,prize:i,status:'pending'}).catch(e=>say(e.message));
      return b;
    }));
  }
  $('claims').replaceChildren(...Object.entries(room.claims||{}).map(([id,c])=>{
    const p=room.players?.[c.uid];if(!p)return el('p','');
    const row=el('div',`${p.name}: ${PRIZES[c.prize]} (${c.status})`,'row');
    if(host&&c.status=='pending'){
      row.append(el('span',valid(p.ticket,c.prize)?'Ticket is correct':'Ticket is NOT complete'));
      for(const s of ['won','rejected']){const b=el('button',s=='won'?'Accept':'Reject');b.onclick=()=>set(at('claims/'+id+'/status'),s);row.append(b)}
    }
    return row;
  }));
  announce();
}

function stopAuto(){clearInterval(timer);timer=null;$('auto').textContent='Auto call'}
async function call(){
  if(busy)return;
  const left=Array.from({length:90},(_,i)=>i+1).filter(n=>!called.includes(n));
  if(!left.length)return stopAuto();
  const n=left[Math.floor(Math.random()*left.length)];
  busy=true;
  try{await set(at('calledNumbers'),[...called,n]);speechSynthesis?.speak(new SpeechSynthesisUtterance(String(n)))}
  catch(e){stopAuto();say(e.message)}
  busy=false;
}
for(let i=1;i<=90;i++)$('board').append(el('span',i));
$('create').onclick=()=>enter(true);
$('join').onclick=()=>enter(false);
$('next').onclick=call;
$('auto').onclick=()=>{if(timer)return stopAuto();$('auto').textContent='Pause';call();timer=setInterval(call,6000)};
$('leave').onclick=()=>{stopAuto();follow=false;offline();stopListening?.();$('game').hidden=true;$('lobby').hidden=false};

signInAnonymously(getAuth(app))
  .then(c=>{uid=c.user.uid;$('create').disabled=$('join').disabled=false;say('Ready')})
  .catch(e=>say('Sign-in failed. Turn on Anonymous sign-in in Firebase. '+e.code));
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js');
