// Run with: node tests/engine.test.js
const assert = require('assert');
global.window = {};
require(__dirname + '/../js/cards.js');
require(__dirname + '/../js/cards_es.js');
const { Game, autoTarget } = require(__dirname + '/../js/engine.js');
const DECKS = window.DECKS;

function check(g) {
  // every white card id is in exactly one place
  const s = g.s;
  const all = [...s.whiteDeck, ...s.whiteDiscard];
  for (const p of s.players) all.push(...p.hand);
  for (const k in s.submissions) all.push(...s.submissions[k]);
  assert.strictEqual(new Set(all).size, all.length, 'duplicate card');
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
  if (g.s.judgeOrder.length > 1) assert.strictEqual(g.pick(g.s.czarId, 0).ok, false, 'must reveal first');
  while (g.s.revealed < g.s.judgeOrder.length) assert.ok(g.revealNext(g.s.czarId).ok);
  assert.ok(g.pick(g.s.czarId, Math.floor(Math.random() * g.s.judgeOrder.length), opts.now).ok);
}

// ---- auto points by player count
assert.deepStrictEqual([3, 4, 5, 6, 7, 8, 12].map(autoTarget), [7, 7, 6, 6, 5, 4, 4]);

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
  const multi = trial % 3 === 0;
  g.updateSettings(host, { level, lang, multi, vote: trial % 2 ? 20 : 0 });
  assert.ok(g.start(host).ok);
  assert.strictEqual(g.target(), autoTarget(n));
  if (!multi) assert.ok(g.deck.black.every((b) => b.pick === 1), 'no pick-2 cards when multi is off');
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
  assert.ok(w.score >= g.target());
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
  g.updateSettings(h, { vote: 30, votePoint: true });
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

console.log('OK games', games, 'rounds', rounds);
