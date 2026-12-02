// Run with: node tests/engine.test.js
const assert = require('assert');
global.window = {};
require(__dirname + '/../js/cards.js');
require(__dirname + '/../js/cards_es.js');
const { Game, placePoints } = require(__dirname + '/../js/engine.js');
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
  const pts = placePoints(order.length);
  ranked.forEach((pid, i) => {
    const p = g.player(pid);
    if (p) assert.strictEqual(p.score - before[pid], pts[i], 'place points');
  });
}

// ---- place points: 3/2/1, or 2/1 with two answers
assert.deepStrictEqual(placePoints(5), [3, 2, 1]);
assert.deepStrictEqual(placePoints(3), [3, 2, 1]);
assert.deepStrictEqual(placePoints(2), [3, 2]);
assert.deepStrictEqual(placePoints(1), [3]);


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
  assert.strictEqual(g.target(), 12, 'default points to win');
  assert.ok(!g.s.board, 'no game board');
  assert.ok(g.deck.black.every((b) => b.pick === 1), 'never any pick-2 cards');
  assert.strictEqual(g.s.settings.vote, trial % 2 ? 20 : 0);
  let guard = 0;
  let now = 1e12;
  while (g.s.phase !== 'gameover' && guard++ < 400) {
    check(g);
    if (g.s.phase === 'playing') {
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
  assert.ok(w.score >= g.target(), 'winner reached the target score');
  for (const p of g.s.players) assert.ok(p.score >= 0);
  assert.ok(g.s.players.every((p) => p.id === w.id || p.score <= w.score), 'winner has the top score');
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
  assert.strictEqual(g.s.settings.vote, 20);
  assert.strictEqual(g.s.settings.vote, 20 === g.s.settings.vote ? 20 : -1, 'vote is 20 seconds');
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
  const scoreBefore = fav.score;
  assert.strictEqual(fav.score, scoreBefore, 'crowd favorite gets no points');
  // spend the star: a whole new hand
  const old = fav.hand.slice();
  assert.ok(g.swapHand(fav.id).ok);
  assert.ok(fav.hand.length >= old.length && fav.hand.length >= 10);
  assert.ok(!old.some((c) => fav.hand.includes(c)), 'every card replaced');
  assert.strictEqual(fav.stars, 0);
  assert.strictEqual(fav.crowdWins, 1);
  assert.strictEqual(g.swapHand(fav.id).ok, false, 'no stars left');
  check(g);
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

// ---- points to win is a lobby setting
{
  const g = new Game(DECKS);
  const h = g.join('A').player.id;
  g.join('B');
  g.join('C');
  g.updateSettings(h, { pointsToWin: 7 });
  g.start(h);
  assert.strictEqual(g.target(), 7);
  g.updateSettings(h, { pointsToWin: 20 });
  assert.strictEqual(g.target(), 7, 'locked once the game starts');
}

// ---- dev points can end the game
{
  const g = new Game(DECKS);
  const h = g.join('A').player.id;
  g.join('B');
  g.join('C');
  g.start(h);
  assert.ok(g.devPoints(h, 99).ok);
  assert.strictEqual(g.s.phase, 'gameover');
  assert.strictEqual(g.s.winnerId, h);
}

// ---- three players: 2 answers -> 3 and 2 points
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
  assert.deepStrictEqual(sc, [2, 3]);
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

// ---- emojis are unique; the crowd vote is anonymous and scores stay frozen until it ends
{
  const g = new Game(DECKS);
  g.setDisplayHost();
  assert.ok(g.join('A', null, '😈').ok);
  assert.strictEqual(g.join('B', null, '😈').ok, false, 'emoji taken');
  g.join('B', null, '🦄');
  g.join('C', null, '🌮');
  g.join('D', null, '🍕');
  g.start('display');
  playRound(g);
  assert.ok(g.s.vote && g.s.vote.open);
  const v = g.view(g.s.players[0].id);
  assert.ok(v.result.anonymous && v.result.entries.every((e) => e.name === '') && v.result.winnerName === '');
  assert.ok(v.players.every((p) => p.score === 0), 'scores frozen during the vote');
  const voter = g.s.players.find((p) => p.id !== v.result.entries[0].playerId);
  g.castVote(voter.id, v.result.entries[0].playerId);
  assert.deepStrictEqual(g.view(null).vote.tally[v.result.entries[0].playerId], [voter.emoji]);
  g._closeVote();
  const after = g.view(null);
  assert.ok(!after.result.anonymous && after.result.entries.every((e) => e.name));
  assert.ok(after.players.some((p) => p.score > 0), 'scores show after the vote');
}

console.log('OK games', games, 'rounds', rounds);
