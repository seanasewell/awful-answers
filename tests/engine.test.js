const assert=require('assert');
global.window={}; require(__dirname+'/../js/cards.js');
const {Game}=require(__dirname+'/../js/engine.js');
function cardsIn(g){ // conservation: every white card is exactly in one place
  const s=g.s; const all=[...s.whiteDeck,...s.whiteDiscard]; for(const p of s.players) all.push(...p.hand); for(const k in s.submissions) if(s.phase==='playing'||s.phase==='judging') all.push(...s.submissions[k]);
  return all; }
function check(g){ const all=cardsIn(g); assert.strictEqual(new Set(all).size, all.length, 'duplicate card'); }
let games=0, rounds=0;
for(let trial=0;trial<200;trial++){
  const g=new Game(window.DECK);
  const host=g.join('Host').player.id;
  const ids=[host]; for(let i=0;i<2+trial%6;i++) ids.push(g.join('P'+i).player.id);
  assert.strictEqual(g.join('p0').ok,false); // dup name
  assert.ok(g.start(host).ok);
  for(const p of g.s.players) assert.ok(p.hand.length>=10);
  let guard=0;
  while(g.s.phase!=='gameover' && guard++<500){
    check(g);
    if(g.s.phase==='playing'){
      const b=g.blackCard();
      for(const p of g.s.players){ if(p.id===g.s.czarId) { assert.strictEqual(p.hand.length,10); continue; }
        assert.strictEqual(p.hand.length,10+b.draw,'hand size w/ draw');
        if(!g.s.submissions[p.id]) { const r=g.submit(p.id,p.hand.slice(0,b.pick)); assert.ok(r.ok,r.error); } }
      // random late join
      if(Math.random()<0.05){ const r=g.join('Late'+guard); if(r.ok) assert.strictEqual(r.player.hand.length,10); }
    } else if(g.s.phase==='judging'){
      assert.strictEqual(g.pick('nobody',0).ok,false);
      if(g.s.judgeOrder.length>1){ assert.strictEqual(g.pick(g.s.czarId,0).ok,false,'must reveal first'); }
      const vj=g.view(g.s.players.find(p=>p.id!==g.s.czarId).id); assert.ok(vj.answers.slice(g.s.revealed).every(a=>a===null),'unrevealed hidden');
      while(g.s.revealed<g.s.judgeOrder.length) assert.ok(g.revealNext(g.s.czarId).ok);
      assert.strictEqual(g.revealNext(g.s.czarId).ok,false);
      const r=g.pick(g.s.czarId,Math.floor(Math.random()*g.s.judgeOrder.length)); assert.ok(r.ok,r.error); rounds++;
    } else if(g.s.phase==='reveal'){
      const prev=g.s.czarId; assert.ok(g.nextRound(prev).ok); assert.notStrictEqual(g.s.czarId,prev);
      // random kick
      if(Math.random()<0.05 && g.s.players.length>3){ const v=g.s.players[g.s.players.length-1]; assert.ok(g.remove(host,v.id).ok); }
      // random reboot
      const rich=g.s.players.find(p=>p.score>0&&p.id!==g.s.czarId&&!g.s.submissions[p.id]); if(rich&&Math.random()<0.1){ const sc=rich.score; assert.ok(g.reboot(rich.id).ok); assert.strictEqual(rich.score,sc-1);}
    }
  }
  assert.strictEqual(g.s.phase,'gameover'); games++;
  const w=g.player(g.s.winnerId); assert.strictEqual(w.score,7);
  // replay
  assert.ok(g.start(host).ok); assert.ok(g.s.players.every(p=>p.score===0));
  // persistence roundtrip
  const g2=Game.fromJSON(JSON.parse(JSON.stringify(g.toJSON()))); assert.strictEqual(g2.view(host).phase,'playing');
}
// czar leaves mid-round
{ const g=new Game(window.DECK); const h=g.join('H').player.id; g.join('A'); g.join('B'); g.join('C'); g.start(h);
  const nonCz=g.s.players.filter(p=>p.id!==g.s.czarId); const b=g.blackCard(); g.submit(nonCz[0].id,nonCz[0].hand.slice(0,b.pick));
  const handBefore=nonCz[0].hand.length;
  let cz=g.s.czarId; if(cz===h){ g.skipRound(h); cz=g.s.czarId; }
  else { assert.ok(g.remove(h,cz).ok); assert.notStrictEqual(g.s.czarId,cz); assert.strictEqual(g.s.phase,'playing'); assert.strictEqual(Object.keys(g.s.submissions).length,0); }
  check(g); }
// all-in auto judging + force judging + retract + redraw
{ const g=new Game(window.DECK); const h=g.join('H').player.id; g.join('A'); g.join('B'); g.join('C'); g.start(h);
  const czar=g.s.czarId; assert.ok(g.redrawBlack(czar).ok);
  const others=g.s.players.filter(p=>p.id!==czar); const b=g.blackCard();
  g.submit(others[0].id,others[0].hand.slice(0,b.pick)); assert.ok(g.retract(others[0].id).ok); g.submit(others[0].id,others[0].hand.slice(0,b.pick));
  assert.strictEqual(g.s.phase,'playing'); assert.ok(g.forceJudging(h).ok); assert.strictEqual(g.s.phase,'judging'); assert.strictEqual(g.s.judgeOrder.length,1);
  const v=g.view(others[1].id); assert.strictEqual(v.answers.length,1); assert.ok(!JSON.stringify(v.answers).includes(others[1].id));
  // view must not leak other hands
  const vv=JSON.stringify(g.view(others[1].id)); assert.ok(!vv.includes(others[2].token)); }
// min players
{ const g=new Game(window.DECK); const h=g.join('H').player.id; g.join('A'); assert.strictEqual(g.start(h).ok,false); }
// TV/display host
{ const g=new Game(window.DECK); g.setDisplayHost(); const a=g.join('Ann').player.id; const b=g.join('Bo').player.id; const c=g.join('Cy').player.id;
  assert.strictEqual(g.isHost(a),true); assert.strictEqual(g.isHost(b),false); assert.strictEqual(g.isHost('display'),true);
  assert.ok(g.start('display').ok); assert.ok(g.s.players.every(p=>p.hand.length>=10)); assert.strictEqual(g.view(null).me,null);
  assert.ok(g.s.czarId!=='display');
  assert.strictEqual(g.remove('display',a).ok,true); assert.strictEqual(g.isHost(b),true,'admin passes on'); }
// personalized cards
{ const g=new Game(window.DECK); const h=g.join('Sean').player.id; g.join('Maria'); g.join('Tyrone'); g.join('Kim');
  g.updateSettings(h,{personal:'lots'}); g.start(h);
  let pw=0,pb=0,selfName=0;
  for(let r=0;r<60;r++){
    const b=g.blackCard(); if(/Sean|Maria|Tyrone|Kim/.test(b.text)) pb++; assert.ok(!/\{name/.test(b.text));
    for(const p of g.s.players){ for(const c of p.hand){ const t=g.deck.white[c]; assert.ok(!/\{name/.test(t)); } }
    for(const p of g.s.players){ if(p.id===g.s.czarId) continue; g.submit(p.id,p.hand.slice(0,b.pick)); }
    while(g.s.revealed<g.s.judgeOrder.length) g.revealNext(g.s.czarId);
    g.pick(g.s.czarId,0); if(g.s.phase==='gameover'){ g.start(h); continue;} g.nextRound(g.s.czarId); check(g);
  }
  const names=['Sean','Maria','Tyrone','Kim'];
  pw=g.deck.white.filter(t=>names.some(n=>t.includes(n))).length;
  assert.ok(pw>10,'personal whites generated: '+pw); assert.ok(pb>5,'personal blacks: '+pb);
  // off => none
  const g2=new Game(window.DECK); const h2=g2.join('Sean').player.id; g2.join('Maria'); g2.join('Kim'); g2.updateSettings(h2,{personal:'off'}); g2.start(h2);
  assert.ok(!g2.deck.white.some(t=>/Sean|Maria|Kim/.test(t)));
  // custom template
  g2.s.phase='lobby'; const r=g2.addCustomCards(h2,['{name} forgot the ice.'],['Why is {name} like this? _']); assert.strictEqual(g2.deck.pwhite.slice(-1)[0],'{name} forgot the ice.');
  console.log('personal: white generated',pw,'black rounds',pb,'of 60'); }
console.log('OK games',games,'rounds',rounds);
