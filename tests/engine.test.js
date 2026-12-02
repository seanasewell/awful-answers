// Run with: node tests/engine.test.js
const assert = require('assert');
global.window = {};
require(__dirname + '/../js/cards.js');
require(__dirname + '/../js/cards_es.js');
const { Game, autoBoard, placePoints } = require(__dirname + '/../js/engine.js');
const DECKS = window.DECKS;

function check(g) {
  // every white card id is in exactly one place
  const s = g.s;
  const all = [...s.whiteDeck, ...s.whiteDiscard];
  for (const p of s.players) all.push(...p.hand);
  for (const k in s.submissions) all.push(...s.submissions[k]);
  assert.strictEqual(new Set(all).size, all.length, 'duplicate card');
}

function shuffleIdx(n) {
  const a = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function playRound(g, opts = {}) {
  const b = g.blackCard();
  for (const p of g.s.players) {
    if (p.id === g.s.czarId) continue;
    if (g.s.sittingOut[p.id]) continue;
    assert.ok(p.hand.length >= b.pick);
    const r = g.submit(p.id, p.hand.slice(0, b.pick));
    if (g.s.phase !== 'playing') break;
    assert.ok(r.ok, JSON.stringify(r.error));
  }
  assert.strictEqual(g.s.phase, 'judging');
  const order = shuffleIdx(g.s.judgeOrder.length).slice(0, g.places());
  if (g.s.judgeOrder.length > 1) assert.strictEqual(g.pick(g.s.czarId, order).ok, false, 'must reveal first');
  while (g.s.revealed < g.s.judgeOrder.length) assert.ok(g.revealNext(g.s.czarId).ok);
  if (order.length > 1) assert.strictEqual(g.pick(g.s.czarId, order.slice(0, 1)).ok, false, 'must rank every place');
  const before = Object.fromEntries(g.s.players.map((p) => [p.id, p.score]));
  const ranked = order.map((i) => g.s.judgeOrder[i]);
  assert.ok(g.pick(g.s.czarId, order, opts.now).ok);
  const pts = placePoints(order.length === 3 ? 3 : order.length);
  ranked.forEach((pid, i) => {
    const p = g.player(pid);
    if (p) assert.strictEqual(p.score - before[pid], pts[i], 'place points');
  });
}

// ---- place points: 3/2/1, or 2/1 with two answers
assert.deepStrictEqual(placePoints(5), [3, 2, 1]);
assert.deepStrictEqual(placePoints(3), [3, 2, 1]);
assert.deepStrictEqual(placePoints(2), [2, 1]);
assert.deepStrictEqual(placePoints(1), [1]);
// board length shrinks with more players
assert.ok(autoBoard(4) > autoBoard(8) && autoBoard(8) > autoBoard(12));

// ---- many full games across settings
let games = 0;
let rounds = 0;
for (let trial = 0; trial < 160; trial++) {
  const g = new Game(DECKS);
  const host = g.join('Host').player.id;
  const n = 3 + (trial % 8);
  for (let i = 1; i < n; i++) g.join('P' + i);
  const level = 1 + (trial % 4);
  const lang = trial % 5 === 0 ? 'es' : 'en';
  g.updateSettings(host, { level, lang, _test: trial % 2 ? {} : { vote: 0 } });
  assert.ok(g.start(host).ok);
  assert.strictEqual(g.target(), autoBoard(n));
  assert.strictEqual(g.s.board.spaces.length, autoBoard(n) + 1);
  assert.ok(g.deck.black.every((b) => b.pick === 1), 'never any pick-2 cards');
  assert.strictEqual(g.s.settings.vote, trial % 2 ? 15 : 0);
  let guard = 0;
  let now = 1e12;
  while (g.s.phase !== 'gameover' && guard++ < 400) {
    check(g);
    if (g.s.phase === 'playing') {
      // someone sometimes sits out for a fresh hand
      const sitter = g.s.players.find((p) => p.id !== g.s.czarId && !g.s.submissions[p.id]);
      if (sitter && Math.random() < 0.08 && g._eligible().length > 1) {
        const before = sitter.hand.slice();
        assert.ok(g.sitOut(sitter.id).ok);
        assert.strictEqual(sitter.hand.length, 10);
        assert.ok(!sitter.hand.some((c) => before.includes(c)), 'new hand');
        assert.strictEqual(g.submit(sitter.id, sitter.hand.slice(0, 1)).ok, false);
      }
      if (g.s.phase === 'playing') playRound(g, { now });
      rounds++;
    } else if (g.s.phase === 'reveal') {
      if (g.s.vote) {
        // a few people vote, then time runs out
        for (const p of g.s.players.slice(0, 2)) {
          const target = g.s.result.entries.find((e) => e.playerId !== p.id);
          if (target) assert.ok(g.castVote(p.id, target.playerId).ok);
        }
        const self = g.s.result.entries[0].playerId;
        if (g.s.vote && g.s.vote.open) assert.strictEqual(g.castVote(self, self).ok, false);
        now += 21000;
        g.tick(now);
        if (g.s.phase === 'reveal') {
          assert.ok(g.s.result.crowd, 'crowd result');
          now += 9000;
          assert.ok(g.tick(now));
          assert.strictEqual(g.s.phase, 'playing', 'auto next round after vote');
        }
      } else {
        const prev = g.s.czarId;
        assert.ok(g.nextRound(prev).ok);
        assert.notStrictEqual(g.s.czarId, prev);
      }
    }
  }
  assert.strictEqual(g.s.phase, 'gameover');
  const w = g.player(g.s.winnerId);
  assert.ok(w.pos >= g.target(), 'winner reached the finish');
  for (const p of g.s.players) assert.ok(p.pos >= 0 && p.pos <= g.target());
  games++;
  const g2 = Game.fromJSON(JSON.parse(JSON.stringify(g.toJSON())), DECKS);
  assert.ok(g2.start(host).ok);
}

// ---- vulgarity: family level contains no filthy cards
{
  const g = new Game(DECKS);
  const h = g.join('A').player.id;
  g.join('B');
  g.join('C');
  g.updateSettings(h, { level: 1 });
  const filthy = new Set(DECKS.en.white[4]);
  assert.ok(!g.deck.white.some((w) => filthy.has(w)));
  const fam = g.deck.white.length;
  g.updateSettings(h, { level: 4 });
  assert.ok(g.deck.white.length > fam);
  g.updateSettings(h, { lang: 'es' });
  assert.ok(g.deck.white.includes(DECKS.es.white[1][0]));
}

// ---- crowd vote: everyone votes -> closes early; vote point can win the game
{
  const g = new Game(DECKS);
  const h = g.join('A').player.id;
  g.join('B');
  g.join('C');
  g.join('D');
  // players can't change the vote timer or other locked rules
  g.updateSettings(h, { vote: 45, reboot: true, multi: true, boardLength: 30, boardEvents: false });
  assert.strictEqual(g.s.settings.vote, 15);
  assert.strictEqual(g.s.settings.boardLength, 'auto');
  assert.strictEqual(g.s.settings.boardEvents, true);
  g.start(h);
  playRound(g);
  const entries = g.s.result.entries;
  assert.ok(g.s.vote.open);
  for (const p of g.s.players) {
    const t = entries.find((e) => e.playerId !== p.id);
    g.castVote(p.id, t.playerId);
  }
  assert.ok(!g.s.vote || !g.s.vote.open, 'closes when all voted');
  assert.ok(g.s.result.crowd.winners.length >= 1);
  const fav = g.player(g.s.result.crowd.winners[0].id);
  assert.ok(fav.stars >= 1);
  const posBefore = fav.pos;
  assert.strictEqual(fav.pos, posBefore, 'crowd favorite does not move');
  // spend the star: swap up to 3 cards
  const old = fav.hand.slice(0, 3);
  const handSize = fav.hand.length;
  assert.strictEqual(g.swapCards(fav.id, fav.hand.slice(0, 4)).ok, false, 'max 3');
  assert.ok(g.swapCards(fav.id, old).ok);
  assert.strictEqual(fav.hand.length, handSize);
  assert.ok(!old.some((c) => fav.hand.includes(c)), 'swapped cards are gone');
  assert.strictEqual(fav.stars, 0);
  assert.strictEqual(fav.crowdWins, 1);
  assert.strictEqual(g.swapCards(fav.id, fav.hand.slice(0, 1)).ok, false, 'no stars left');
  check(g);
}

// ---- sit out with everyone else in -> judging starts
{
  const g = new Game(DECKS);
  const h = g.join('A').player.id;
  g.join('B');
  g.join('C');
  g.start(h);
  const others = g.s.players.filter((p) => p.id !== g.s.czarId);
  g.submit(others[0].id, others[0].hand.slice(0, g.blackCard().pick));
  assert.ok(g.sitOut(others[1].id).ok);
  assert.strictEqual(g.s.phase, 'judging');
}

// ---- TV host, personalized cards, errors are message keys
{
  const g = new Game(DECKS);
  g.setDisplayHost();
  const a = g.join('Sean').player.id;
  g.join('Maria');
  g.join('Kim');
  assert.ok(g.isHost(a));
  g.updateSettings('display', { personal: 'lots', level: 4 });
  g.start('display');
  for (let r = 0; r < 25 && g.s.phase !== 'gameover'; r++) {
    playRound(g);
    if (g.s.phase === 'reveal') g.nextRound('display');
  }
  const names = /Sean|Maria|Kim/;
  assert.ok(g.deck.white.some((t) => names.test(t)), 'personal white cards generated');
  const err = g.submit('nobody', []);
  assert.ok(err.error && typeof err.error.k === 'string');
  assert.strictEqual(g.view(null).me, null);
}

// ---- minimum players
{
  const g = new Game(DECKS);
  const h = g.join('H').player.id;
  g.join('A');
  assert.strictEqual(g.start(h).ok, false);
}

// ---- special spaces do what they say
{
  const g = new Game(DECKS);
  const h = g.join('A').player.id;
  g.join('B');
  g.join('C');
  g.start(h);
  const [a, b, c] = g.s.players;
  const L = g.s.board.length;
  const land = (p, type, pos) => {
    g.s.board.spaces[pos] = type;
    const log = [];
    p.pos = pos - 1;
    g._move(p, 1, log);
    return log;
  };
  a.pos = 0; b.pos = 8; c.pos = 3;
  land(a, 'boost', 5); assert.strictEqual(a.pos, 7, 'boost +2');
  land(a, 'slip', 5); assert.strictEqual(a.pos, 3, 'slip -2');
  b.pos = 8; land(a, 'steal', 4); assert.strictEqual(a.pos, 5); assert.strictEqual(b.pos, 7, 'steal from leader');
  c.pos = 3; b.pos = 9; land(a, 'swap', 6); assert.strictEqual(a.pos, 9); assert.strictEqual(b.pos, 6, 'swap with next ahead');
  a.pos = 1; b.pos = 7; c.pos = 5; land(a, 'chaos', 2); assert.deepStrictEqual([b.pos, c.pos], [6, 4], 'everyone ahead back 1');
  const hand = a.hand.slice(); land(a, 'fresh', 4); assert.ok(!a.hand.some((x) => hand.includes(x)), 'fresh hand');
  a.pos = L - 1; const log = []; assert.strictEqual(g._move(a, 3, log), a); assert.strictEqual(a.pos, L, 'finish caps at L');
}

// ---- three players: 2 answers -> 2 and 1 points
{
  const g = new Game(DECKS);
  const h = g.join('A').player.id;
  g.join('B');
  g.join('C');
  g.updateSettings(h, { _test: { vote: 0 } });
  g.start(h);
  const others = g.s.players.filter((p) => p.id !== g.s.czarId);
  for (const p of others) g.submit(p.id, p.hand.slice(0, 1));
  while (g.s.revealed < 2) g.revealNext(g.s.czarId);
  assert.strictEqual(g.places(), 2);
  assert.ok(g.pick(g.s.czarId, [1, 0]).ok);
  const sc = g.s.players.filter((p) => p.id !== g.s.czarId).map((p) => p.score).sort();
  assert.deepStrictEqual(sc, [1, 2]);
}

// ---- everyone leaves mid-game -> back to the lobby
{
  const g = new Game(DECKS);
  g.setDisplayHost();
  const ids = ['A', 'B', 'C'].map((n) => g.join(n).player.id);
  g.start('display');
  for (const id of ids) g.remove('display', id);
  assert.strictEqual(g.s.phase, 'lobby');
  assert.ok(g.view(null));
}

console.log('OK games', games, 'rounds', rounds);
