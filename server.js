/**
 * 1v1 SHOOTER — Multiplayer WebSocket Server
 *
 * HOW TO RUN:
 *   1. npm install
 *   2. node server.js
 *   3. Open http://<your-ip>:3000 on TWO different devices
 *
 * ARCHITECTURE:
 *   - Server is authoritative for damage & game events
 *   - Each client sends their own input state every frame
 *   - Server relays opponent state to each player
 *   - Room system with 6-char random code
 */

const http   = require('http');
const fs     = require('fs');
const path   = require('path');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = process.env.PORT || 3000;

// ─────────────────────────────────────────
//  GAME CONSTANTS (must match client)
// ─────────────────────────────────────────
const GUNS = {
  M9:    { dmg:28, rpm:300, mag:12, res:36,  lLen:130, lAng:42, reload:1.4, spread:4  },
  DEAGLE:{ dmg:55, rpm:120, mag:7,  res:21,  lLen:110, lAng:36, reload:1.8, spread:6  },
  GLOCK: { dmg:18, rpm:700, mag:18, res:54,  lLen:105, lAng:46, reload:1.2, spread:8  },
  P250:  { dmg:35, rpm:200, mag:10, res:30,  lLen:120, lAng:38, reload:1.5, spread:5  },
  AK47:  { dmg:33, rpm:600, mag:30, res:90,  lLen:200, lAng:30, reload:2.4, spread:5  },
  M4A4:  { dmg:29, rpm:666, mag:30, res:90,  lLen:210, lAng:32, reload:2.1, spread:4  },
  FAMAS: { dmg:25, rpm:800, mag:25, res:75,  lLen:185, lAng:35, reload:1.9, spread:6  },
  GALIL: { dmg:30, rpm:550, mag:35, res:105, lLen:195, lAng:28, reload:2.2, spread:4  },
  AWM:   { dmg:95, rpm:45,  mag:5,  res:20,  lLen:340, lAng:18, reload:3.2, spread:1  },
  SSG08: { dmg:75, rpm:60,  mag:5,  res:15,  lLen:300, lAng:20, reload:2.8, spread:2  },
  SCOUT: { dmg:60, rpm:100, mag:8,  res:24,  lLen:265, lAng:22, reload:2.5, spread:3  },
};

const WALLS = [
  {x:0,y:0,w:800,h:8},{x:0,y:592,w:800,h:8},
  {x:0,y:0,w:8,h:600},{x:792,y:0,w:8,h:600},
  {x:352,y:252,w:96,h:96},
  {x:90,y:75,w:90,h:16},{x:620,y:75,w:90,h:16},
  {x:190,y:145,w:16,h:75},{x:594,y:145,w:16,h:75},
  {x:295,y:100,w:16,h:65},{x:489,y:100,w:16,h:65},
  {x:90,y:275,w:75,h:16},{x:635,y:275,w:75,h:16},
  {x:165,y:365,w:16,h:85},{x:619,y:365,w:16,h:85},
  {x:260,y:445,w:16,h:75},{x:524,y:445,w:16,h:75},
  {x:90,y:510,w:90,h:16},{x:620,y:510,w:90,h:16},
  {x:345,y:130,w:110,h:16},{x:345,y:454,w:110,h:16},
];

const SPAWN_ZONES=[
  {x:55, y:55},  {x:745,y:55},  // top corners (clear)
  {x:55, y:545}, {x:745,y:545}, // bottom corners (clear)
  {x:55, y:300}, {x:745,y:300}, // left/right mid (clear)
  {x:400,y:50},  {x:400,y:550}, // top/bottom mid (clear)
  {x:230,y:310}, {x:570,y:310}, // mid left/right (clear open zone)
  {x:230,y:200}, {x:570,y:200}, // upper mid (clear)
  {x:230,y:490}, {x:570,y:490}, // lower mid (clear)
];
function randomSpawns(){
  const s=[...SPAWN_ZONES].sort(()=>Math.random()-.5);
  let p1=s[0],p2=null;
  for(let i=1;i<s.length;i++){if(Math.hypot(s[i].x-p1.x,s[i].y-p1.y)>260){p2=s[i];break;}}
  if(!p2)p2=s[1];
  return{p1:{x:p1.x,y:p1.y},p2:{x:p2.x,y:p2.y}};
}
const W=800, H=600, PR=14, TOTAL_ROUNDS=5, ROUND_TIME=90;
const HEAL_DELAY=5, HEAL_RATE=3; // 5s delay then +3hp/s

// ─────────────────────────────────────────
//  PHYSICS HELPERS (server-side)
// ─────────────────────────────────────────
function wallAt(x,y,r){
  for(const w of WALLS){
    const cx=Math.max(w.x,Math.min(x,w.x+w.w));
    const cy=Math.max(w.y,Math.min(y,w.y+w.h));
    if((x-cx)**2+(y-cy)**2<r*r) return true;
  }
  return false;
}
function segRect(x1,y1,x2,y2,rx1,ry1,rx2,ry2){
  if(Math.max(x1,x2)<rx1||Math.min(x1,x2)>rx2||Math.max(y1,y2)<ry1||Math.min(y1,y2)>ry2) return false;
  const dx=x2-x1,dy=y2-y1;
  const s=[dx*(ry1-y1)-dy*(rx1-x1),dx*(ry1-y1)-dy*(rx2-x1),dx*(ry2-y1)-dy*(rx2-x1),dx*(ry2-y1)-dy*(rx1-x1)];
  return !(Math.min(...s)>0||Math.max(...s)<0);
}
function rayWall(x1,y1,x2,y2){
  for(const w of WALLS)
    if(segRect(x1,y1,x2,y2,w.x,w.y,w.x+w.w,w.y+w.h)) return true;
  return false;
}
function canSee(shooter, tx, ty){
  const g = GUNS[shooter.gunId];
  const dx=tx-shooter.x, dy=ty-shooter.y;
  const dist=Math.sqrt(dx*dx+dy*dy);
  if(dist>g.lLen) return false;
  let diff=Math.atan2(dy,dx)-shooter.angle;
  while(diff> Math.PI) diff-=Math.PI*2;
  while(diff<-Math.PI) diff+=Math.PI*2;
  if(Math.abs(diff)>(g.lAng/2)*(Math.PI/180)) return false;
  const offs=[[0,0],[10,0],[-10,0],[0,10],[0,-10]];
  for(const[ox,oy] of offs){
    if(!rayWall(shooter.x,shooter.y,tx+ox,ty+oy)) return true;
  }
  return false;
}

// ─────────────────────────────────────────
//  ROOM MANAGEMENT
// ─────────────────────────────────────────
const rooms = new Map();

function genRoomId(){
  const c='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let id='';
  for(let i=0;i<6;i++) id+=c[Math.floor(Math.random()*c.length)];
  return id;
}

function makePlayerState(x,y){
  return { x, y, angle:0, hp:100, alive:true, gunId:'M9',
           ammo:12, res:36, grenades:3, smkbombs:3, reloading:false,
           healDelay:0, healActive:false };
}

function makeRoomState(){
  return {
    round: 1,
    scores: [0,0],
    roundTimer: ROUND_TIME,
    phase: 'gunsel', // gunsel | playing | roundend
    bullets: [],
    smokes: [],
    grenades: [],
    p1: makePlayerState(80,300),
    p2: makePlayerState(720,300),
    p1GunConfirmed: false,
    p2GunConfirmed: false,
    p1GunId: 'M9',
    p2GunId: 'M9',
    lastTick: Date.now(),
    tickInterval: null,
  };
}

function send(ws, obj){
  if(ws && ws.readyState===WebSocket.OPEN) ws.send(JSON.stringify(obj));
}
function broadcast(room, obj){
  send(room.p1ws, obj);
  send(room.p2ws, obj);
}

// ─────────────────────────────────────────
//  GAME TICK (server authoritative)
// ─────────────────────────────────────────
function startGameTick(roomId){
  const room = rooms.get(roomId);
  if(!room) return;
  if(room.state.tickInterval) clearInterval(room.state.tickInterval);

  room.state.tickInterval = setInterval(()=>{
    const r = rooms.get(roomId);
    if(!r){ clearInterval(room.state.tickInterval); return; }
    if(r.state.phase !== 'playing') return;

    const dt = 1; // 1 tick = ~16ms at 60fps
    const gs = r.state;

    // ── Timer
    gs.roundTimer -= 1/60;
    if(gs.roundTimer <= 0){ endRound(roomId); return; }

    // ── Bullets
    const bToRemove=[];
    for(let i=gs.bullets.length-1;i>=0;i--){
      const b=gs.bullets[i];
      b.x+=b.vx; b.y+=b.vy; b.life--;
      if(b.x<8||b.x>792||b.y<8||b.y>592||wallAt(b.x,b.y,3)||b.life<=0){
        bToRemove.push(i); continue;
      }
      const shooter = b.owner==='p1' ? gs.p1 : gs.p2;
      const tgt     = b.owner==='p1' ? gs.p2 : gs.p1;
      if(tgt.alive && Math.hypot(tgt.x-b.x,tgt.y-b.y)<PR+4){
        if(canSee(shooter, tgt.x, tgt.y)){
          tgt.hp = Math.max(0, tgt.hp - b.dmg);
          tgt.healDelay = HEAL_DELAY;  // reset heal timer on hit
          tgt.healActive = false;
          broadcast(r,{ type:'hit', target: b.owner==='p1'?'p2':'p1', hp: tgt.hp, x:b.x, y:b.y });
          if(tgt.hp<=0){ tgt.alive=false; endRound(roomId); return; }
        }
        bToRemove.push(i);
      }
    }
    bToRemove.sort((a,b)=>b-a).forEach(i=>gs.bullets.splice(i,1));

    // ── Grenades / smokes (flying)
    for(let i=gs.grenades.length-1;i>=0;i--){
      const g=gs.grenades[i];
      g.x+=g.vx; g.y+=g.vy; g.vx*=0.97; g.vy*=0.97; g.life--;
      if(g.x<13||g.x>787) g.vx*=-0.6;
      if(g.y<13||g.y>587) g.vy*=-0.6;
      if(g.life<=0){
        if(g.gtype==='grenade'){
          // area damage
          const R=80;
          for(const p of[gs.p1,gs.p2]){
            if(!p.alive) continue;
            const d=Math.hypot(p.x-g.x,p.y-g.y);
            if(d<R){ p.hp=Math.max(0,p.hp-Math.floor(60*(1-d/R)));
                   p.healDelay=HEAL_DELAY; p.healActive=false;
                   if(p.hp<=0){p.alive=false;} }
          }
          broadcast(r,{ type:'explode', x:g.x, y:g.y, p1hp:gs.p1.hp, p2hp:gs.p2.hp });
          if(!gs.p1.alive||!gs.p2.alive){ endRound(roomId); return; }
        } else {
          gs.smokes.push({x:g.x,y:g.y,r:0,life:320});
          broadcast(r,{ type:'smoke_start', x:g.x, y:g.y });
        }
        gs.grenades.splice(i,1);
      }
    }

    // ── Smokes decay
    for(let i=gs.smokes.length-1;i>=0;i--){
      gs.smokes[i].life--;
      if(gs.smokes[i].r<65) gs.smokes[i].r+=2;
      if(gs.smokes[i].life<=0) gs.smokes.splice(i,1);
    }

    // ── Healing: 5s after last hit → +3hp/s
    for(const p of [gs.p1, gs.p2]){
      if(p.alive && p.hp > 0 && p.hp < 100){
        if(p.healDelay > 0){
          p.healDelay -= 1/60;
          p.healActive = false;
        } else {
          p.healActive = true;
          p.hp = Math.min(100, p.hp + (HEAL_RATE/60));
        }
      } else {
        p.healActive = false;
      }
    }

    // ── Send state snapshot to both players
    broadcast(r,{
      type:'state',
      p1:{ x:gs.p1.x,y:gs.p1.y,angle:gs.p1.angle,hp:gs.p1.hp,alive:gs.p1.alive,
           gunId:gs.p1.gunId,ammo:gs.p1.ammo,res:gs.p1.res,reloading:gs.p1.reloading,
           grenades:gs.p1.grenades,smkbombs:gs.p1.smkbombs,
           healActive:gs.p1.healActive,healDelay:gs.p1.healDelay },
      p2:{ x:gs.p2.x,y:gs.p2.y,angle:gs.p2.angle,hp:gs.p2.hp,alive:gs.p2.alive,
           gunId:gs.p2.gunId,ammo:gs.p2.ammo,res:gs.p2.res,reloading:gs.p2.reloading,
           grenades:gs.p2.grenades,smkbombs:gs.p2.smkbombs,
           healActive:gs.p2.healActive,healDelay:gs.p2.healDelay },
      bullets: gs.bullets.map(b=>({x:b.x,y:b.y,col:b.col})),
      smokes:  gs.smokes.map(s=>({x:s.x,y:s.y,r:s.r,life:s.life})),
      grenades:gs.grenades.map(g=>({x:g.x,y:g.y,gtype:g.gtype})),
      timer:   gs.roundTimer,
      scores:  gs.scores,
      round:   gs.round,
    });
  }, 16); // ~60fps
}

function endRound(roomId){
  const room = rooms.get(roomId);
  if(!room || room.state.phase==='roundend') return;
  const gs = room.state;
  gs.phase = 'roundend';
  clearInterval(gs.tickInterval);

  let winner = -1;
  if(!gs.p1.alive && gs.p2.alive)  winner=1;
  else if(!gs.p2.alive && gs.p1.alive) winner=0;
  else if(gs.roundTimer<=0){ if(gs.p1.hp>gs.p2.hp) winner=0; else if(gs.p2.hp>gs.p1.hp) winner=1; }
  if(winner>=0) gs.scores[winner]++;

  broadcast(room,{ type:'round_end', winner, scores:gs.scores, round:gs.round });

  setTimeout(()=>{
    if(!rooms.has(roomId)) return;
    if(gs.round>=TOTAL_ROUNDS || gs.scores[0]>=3 || gs.scores[1]>=3){
      broadcast(room,{ type:'match_over', scores:gs.scores });
    } else {
      gs.round++;
      gs.phase='gunsel';
      gs.p1GunConfirmed=false; gs.p2GunConfirmed=false;
      broadcast(room,{ type:'gun_select', round:gs.round, scores:gs.scores });
    }
  }, 3000);
}

function launchRound(roomId){
  const room = rooms.get(roomId);
  if(!room) return;
  const gs = room.state;
  // Random spawn positions each round
  const spawns = randomSpawns();
  gs.p1 = makePlayerState(spawns.p1.x, spawns.p1.y);
  gs.p2 = makePlayerState(spawns.p2.x, spawns.p2.y);
  gs.p1.gunId=gs.p1GunId; gs.p1.ammo=GUNS[gs.p1GunId].mag; gs.p1.res=GUNS[gs.p1GunId].res;
  gs.p2.gunId=gs.p2GunId; gs.p2.ammo=GUNS[gs.p2GunId].mag; gs.p2.res=GUNS[gs.p2GunId].res;
  gs.p2.angle=Math.PI;
  gs.bullets=[]; gs.smokes=[]; gs.grenades=[];
  gs.roundTimer=ROUND_TIME;
  gs.phase='playing';
  broadcast(room,{ type:'round_start', round:gs.round, p1gun:gs.p1GunId, p2gun:gs.p2GunId, spawns });
  startGameTick(roomId);
}

// ─────────────────────────────────────────
//  HTTP + WS
// ─────────────────────────────────────────
const server = http.createServer((req,res)=>{
  const fp=path.join(__dirname,'index.html');
  fs.readFile(fp,(err,data)=>{
    if(err){res.writeHead(404);res.end('Not found');return;}
    res.writeHead(200,{'Content-Type':'text/html'});
    res.end(data);
  });
});

const wss = new WebSocketServer({server});

wss.on('connection',(ws)=>{
  ws.roomId=null; ws.role=null;

  ws.on('message',(raw)=>{
    let msg; try{msg=JSON.parse(raw);}catch{return;}
    const room = ws.roomId ? rooms.get(ws.roomId) : null;
    const gs   = room ? room.state : null;

    switch(msg.type){

      case 'create_room':{
        let id; do{id=genRoomId();}while(rooms.has(id));
        const state=makeRoomState();
        rooms.set(id,{p1ws:ws,p2ws:null,state});
        ws.roomId=id; ws.role='p1';
        send(ws,{type:'room_created',roomId:id});
        console.log(`[${id}] Created`);
        break;
      }

      case 'join_room':{
        const id=(msg.roomId||'').toUpperCase().trim();
        if(!rooms.has(id)){send(ws,{type:'error',msg:'Room not found.'});return;}
        const r=rooms.get(id);
        if(r.p2ws){send(ws,{type:'error',msg:'Room is full.'});return;}
        r.p2ws=ws; ws.roomId=id; ws.role='p2';
        send(ws,    {type:'room_joined',roomId:id,role:'p2'});
        send(r.p1ws,{type:'opponent_joined',role:'p1'});
        console.log(`[${id}] P2 joined — starting gun select`);
        // Start gun selection
        r.state.phase='gunsel';
        broadcast(r,{type:'gun_select',round:1,scores:[0,0]});
        break;
      }

      case 'gun_confirm':{
        if(!room||!gs) return;
        if(ws.role==='p1'){gs.p1GunId=msg.gunId;gs.p1GunConfirmed=true;}
        else             {gs.p2GunId=msg.gunId;gs.p2GunConfirmed=true;}
        broadcast(room,{type:'gun_confirm_ack',role:ws.role,gunId:msg.gunId});
        if(gs.p1GunConfirmed&&gs.p2GunConfirmed) launchRound(ws.roomId);
        break;
      }

      // Client sends input state each frame
      case 'input':{
        if(!room||!gs||gs.phase!=='playing') return;
        const pl = ws.role==='p1' ? gs.p1 : gs.p2;
        const PSPEED=1.1;
        // Movement
        let dx=0,dy=0;
        if(msg.up)   dy-=PSPEED;
        if(msg.down) dy+=PSPEED;
        if(msg.left) dx-=PSPEED;
        if(msg.right)dx+=PSPEED;
        if(dx&&dy){dx*=0.707;dy*=0.707;}
        // Move with wall collision
        if(!wallAt(pl.x+dx,pl.y,PR)) pl.x+=dx;
        if(!wallAt(pl.x,pl.y+dy,PR)) pl.y+=dy;
        pl.x=Math.max(PR+8,Math.min(W-PR-8,pl.x));
        pl.y=Math.max(PR+8,Math.min(H-PR-8,pl.y));
        // Angle
        pl.angle=msg.angle||0;
        // Firing
        if(msg.fire && pl.alive && !pl.reloading && pl.ammo>0){
          const g=GUNS[pl.gunId];
          const coolMs=60000/g.rpm;
          const now=Date.now();
          if(!pl.lastFire||now-pl.lastFire>=coolMs){
            pl.lastFire=now;
            pl.ammo--;
            const sp=(Math.random()-.5)*(g.spread*Math.PI/180);
            const ang=pl.angle+sp;
            const bx=pl.x+Math.cos(pl.angle)*20;
            const by=pl.y+Math.sin(pl.angle)*20;
            gs.bullets.push({x:bx,y:by,vx:Math.cos(ang)*10,vy:Math.sin(ang)*10,
              owner:ws.role,dmg:g.dmg,col:ws.role==='p1'?'#00ddcc':'#ff4455',life:130});
            broadcast(room,{type:'shot',role:ws.role,x:bx,y:by,angle:ang});
            if(pl.ammo===0){
              pl.reloading=true;
              setTimeout(()=>{
                if(!pl.reloading) return;
                const take=Math.min(g.mag-pl.ammo,pl.res);
                pl.ammo+=take; pl.res-=take; pl.reloading=false;
              }, g.reload*1000);
            }
          }
        }
        // Reload
        if(msg.reload && pl.alive && !pl.reloading && pl.res>0){
          const g=GUNS[pl.gunId];
          pl.reloading=true;
          broadcast(room,{type:'reloading',role:ws.role});
          setTimeout(()=>{
            const take=Math.min(g.mag-pl.ammo,pl.res);
            pl.ammo+=take; pl.res-=take; pl.reloading=false;
          }, g.reload*1000);
        }
        // Grenade
        if(msg.grenade && pl.alive && pl.grenades>0){
          pl.grenades--;
          const enemy=ws.role==='p1'?gs.p2:gs.p1;
          const tx=enemy.x+(Math.random()-.5)*70,ty=enemy.y+(Math.random()-.5)*70;
          const d=Math.hypot(tx-pl.x,ty-pl.y)||1;
          gs.grenades.push({x:pl.x,y:pl.y,vx:(tx-pl.x)/d*5.5,vy:(ty-pl.y)/d*5.5,life:50,gtype:'grenade'});
          broadcast(room,{type:'threw_grenade',role:ws.role});
        }
        // Smoke
        if(msg.smoke && pl.alive && pl.smkbombs>0){
          pl.smkbombs--;
          gs.grenades.push({x:pl.x,y:pl.y,vx:Math.cos(pl.angle)*5,vy:Math.sin(pl.angle)*5,life:35,gtype:'smoke'});
          broadcast(room,{type:'threw_smoke',role:ws.role});
        }
        break;
      }

      case 'ping': send(ws,{type:'pong'}); break;
    }
  });

  ws.on('close',()=>{
    if(!ws.roomId) return;
    const room=rooms.get(ws.roomId);
    if(!room) return;
    if(room.state.tickInterval) clearInterval(room.state.tickInterval);
    const other=ws.role==='p1'?room.p2ws:room.p1ws;
    if(other&&other.readyState===WebSocket.OPEN)
      send(other,{type:'opponent_disconnected'});
    rooms.delete(ws.roomId);
    console.log(`[${ws.roomId}] Room closed`);
  });

  ws.on('error',()=>{});
});

server.listen(PORT,()=>{
  console.log(`\n🎮  1v1 SHOOTER Multiplayer Server`);
  console.log(`    http://localhost:${PORT}`);
  console.log(`    Share your IP so the other player can connect\n`);
});
