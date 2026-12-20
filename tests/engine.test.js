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

// Plays one round up to the results show. opts.voters: how many people vote (default: everyone).
function playRound(g, opts = {}) {
  let now = opts.now || Date.now();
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
  assert.ok(!g.s.vote || g.s.judgeOrder.length === g.s.revealed, 'no voting before every answer is out');
  while (g.s.revealed < g.s.judgeOrder.length) assert.ok(g.revealNext(g.s.czarId).ok);
  if (order.length > 1) assert.strictEqual(g.pick(g.s.czarId, order.slice(0, 1)).ok, false, 'must rank every place');
  const before = Object.fromEntries(g.s.players.map((p) => [p.id, p.score]));
  const ranked = order.map((i) => g.s.judgeOrder[i]);
  // the Judge locks in first; nothing is revealed while the crowd is still voting
  assert.ok(g.pick(g.s.czarId, order, now).ok);
  if (g.s.vote && g.s.vote.open) {
    assert.strictEqual(g.s.phase, 'judging', 'picks stay secret during the vote');
    assert.ok(g.s.vote.endsAt >= now + 19000, 'a full 20 seconds after the Judge locks in');
    assert.strictEqual(g.castVote(g.s.czarId, 0).ok, false, 'the Judge does not vote');
    const voters = g.s.players.filter((p) => p.id !== g.s.czarId);
    const self = voters.find((p) => g.s.judgeOrder.includes(p.id));
    if (self) assert.strictEqual(g.castVote(self.id, g.s.judgeOrder.indexOf(self.id)).ok, false, 'no voting for yourself');
    const n = opts.voters == null ? voters.length : opts.voters;
    for (const p of voters.slice(0, n)) {
      if (!g.s.vote || !g.s.vote.open) break;
      const slot = g.s.judgeOrder.findIndex((pid) => pid !== p.id);
      assert.ok(g.castVote(p.id, slot).ok);
    }
    if (g.s.vote && g.s.vote.open) {
      assert.ok(g.s.vote.endsAt, 'the clock starts when the Judge locks in');
      now += 21000;
      assert.ok(g.tick(now), 'the vote times out');
    }
  }
  assert.strictEqual(g.s.phase, 'reveal');
  const pts = placePoints(order.length);
  ranked.forEach((pid, i) => {
    const p = g.player(pid);
    if (p) assert.strictEqual(p.score - before[pid], pts[i], 'place points');
  });
  return now;
}

// The host fast-forwards the results and starts the next round.
function skipShow(g) {
  g.nextRound('display');
  if (g.s.show && g.s.show.finisherId) g.tick(Date.now() + 6000);
  else if (g.s.phase === 'reveal') g.nextRound('display');
}

// Runs the results show to the end and checks its order: 3rd, 2nd, 1st, crowd favorite.
function runShow(g, now) {
  const seen = [];
  const want = g.s.result.entries.filter((e) => e.place).map((e) => 'p' + e.place).reverse();
  if (g.s.result.crowd) want.push('crowd');
  const watcher = g.s.players[0].id;
  assert.strictEqual(g.view(watcher, now).show.shown, 0, 'starts with the drumroll');
  const startScores = g.view(watcher, now).players.map((p) => p.score);
  for (let i = 0; i < 100 && g.s.phase === 'reveal'; i++) {
    now += 500;
    g.tick(now);
    if (g.s.phase !== 'reveal') break;
    const v = g.view(watcher, now);
    const last = v.show.items[v.show.items.length - 1];
    const key = last ? (last.kind === 'crowd' ? 'crowd' : 'p' + last.place) : null;
    if (key && seen[seen.length - 1] !== key) seen.push(key);
    if (seen.length === 0) assert.deepStrictEqual(v.players.map((p) => p.score), startScores, 'scores wait for the reveal');
  }
  assert.deepStrictEqual(seen, want, 'reveal order');
  if (g.s.phase === 'reveal') {
    // it waits for the next Judge, as long as everyone wants
    g.tick(now + 600000);
    assert.strictEqual(g.s.phase, 'reveal', 'no automatic next round');
    const nj = g._nextCzarId();
    const other = g.s.players.find((p) => p.id !== nj && !g.isHost(p.id));
    if (other) assert.strictEqual(g.nextRound(other.id).ok, false, 'only the next Judge starts it');
    assert.strictEqual(g.view(nj, now).show.nextJudge.id, nj);
    assert.ok(g.nextRound(nj).ok);
    assert.strictEqual(g.s.czarId, nj);
  }
  return now;
}

// ---- place points: 3/2/1, or 2/1 with two answers
assert.deepStrictEqual(placePoints(5), [1], 'one winner per round, 1 point');
assert.deepStrictEqual(placePoints(3), [1]);
assert.deepStrictEqual(placePoints(2), [1]);
assert.deepStrictEqual(placePoints(1), [1]);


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
  let now = Date.now();
  while (g.s.phase !== 'gameover' && guard++ < 400) {
    check(g);
    if (g.s.phase === 'playing') {
      now = playRound(g, { now, voters: trial % 3 });
      rounds++;
      if (trial % 4 === 3 && g.s.players.some((p) => g.isHost(p.id))) {
        const host = g.s.players.find((p) => g.isHost(p.id)).id;
        assert.ok(g.nextRound(host).ok, 'the host can fast-forward the show');
        assert.ok(g.s.show.done);
        if (!g.s.show.finisherId) assert.ok(g.nextRound(host).ok, 'and start the next round as a backup');
        else g.tick(now + 6000);
      } else now = runShow(g, now);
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
  assert.ok(g.s.result.crowd.winners.length >= 1, 'closes early when all voted');
  const fav = g.player(g.s.result.crowd.winners[0].id);
  assert.ok(fav.stars >= 1);
  assert.strictEqual(g.view(fav.id).me.stars, 0, 'the star shows up with the crowd favorite reveal');
  runShow(g, Date.now());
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
    if (g.s.phase === 'reveal') skipShow(g);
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
  assert.strictEqual(g.places(), 1);
  assert.strictEqual(g.pick(g.s.czarId, [1, 0]).ok, false, 'only one winner');
  assert.ok(g.pick(g.s.czarId, [1]).ok);
  const sc = g.s.players.filter((p) => p.id !== g.s.czarId).map((p) => p.score).sort();
  assert.deepStrictEqual(sc, [0, 1]);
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

// ---- emojis are unique; votes and the Judge's picks stay secret until the show
{
  const g = new Game(DECKS);
  g.setDisplayHost();
  assert.ok(g.join('A', null, '😈').ok);
  assert.strictEqual(g.join('B', null, '😈').ok, false, 'emoji taken');
  g.join('B', null, '🦄');
  g.join('C', null, '🌮');
  g.join('D', null, '🍕');
  g.start('display');
  for (const p of g.s.players) if (p.id !== g.s.czarId) g.submit(p.id, p.hand.slice(0, 1));
  while (g.s.revealed < g.s.judgeOrder.length) g.revealNext(g.s.czarId);
  assert.ok(g.s.vote && g.s.vote.open, 'the vote opens once every answer is out');
  assert.ok(g.pick(g.s.czarId, [0]).ok);
  const voter = g.s.players.find((p) => p.id !== g.s.czarId && p.id !== g.s.judgeOrder[0]);
  assert.ok(g.castVote(voter.id, 0).ok);
  const v = g.view(voter.id);
  assert.strictEqual(v.phase, 'judging');
  assert.strictEqual(v.vote.myVote, 0);
  assert.ok(!('tally' in v.vote), 'no live tally');
  assert.strictEqual(v.myRanking, null, "players can't see the Judge's picks");
  assert.strictEqual(v.judgeLocked, true);
  assert.deepStrictEqual(g.view(g.s.czarId).myRanking, [0], 'the Judge sees their own pick');
  assert.ok(!JSON.stringify(v).includes('"place"'), 'no places leak');
  g._closeVote();
  assert.strictEqual(g.s.phase, 'reveal');
  let now = Date.now();
  const sv = g.view(null, now);
  assert.strictEqual(sv.show.items.length, 0);
  assert.ok(sv.players.every((p) => p.score === 0), 'scores wait for the reveal');
  now = runShow(g, now);
  assert.strictEqual(g.s.phase, 'playing');
  assert.strictEqual(g.s.result, null);
}

// ---- the show: crowd favorite carries the voters' emojis, then a 10 second countdown
{
  const g = new Game(DECKS);
  g.setDisplayHost();
  ['A', 'B', 'C', 'D'].forEach((n, i) => g.join(n, null, ['😈', '🦄', '🌮', '🍕'][i]));
  g.start('display');
  for (const p of g.s.players) if (p.id !== g.s.czarId) g.submit(p.id, p.hand.slice(0, 1));
  while (g.s.revealed < g.s.judgeOrder.length) g.revealNext(g.s.czarId);
  const target = g.s.judgeOrder[0];
  const voters = g.s.players.filter((p) => p.id !== g.s.czarId && p.id !== target);
  for (const p of voters) g.castVote(p.id, 0);
  g.pick(g.s.czarId, [2]);
  let now = Date.now();
  // the remaining voter (the target) has not voted, so time it out
  if (g.s.phase === 'judging') {
    now += 21000;
    g.tick(now);
  }
  for (let i = 0; i < 60 && !g.s.show.done; i++) g.tick((now += 500));
  const v = g.view(null, now);
  const crowd = v.show.items[v.show.items.length - 1];
  assert.strictEqual(crowd.kind, 'crowd');
  assert.strictEqual(crowd.winners[0].playerId, target);
  assert.deepStrictEqual(crowd.winners[0].voters.sort(), voters.map((p) => p.emoji).sort());
  assert.strictEqual(v.show.items[0].place, 1, 'the winner, then the crowd favorite');
  assert.ok(v.show.done && v.show.nextJudge, 'waits for the next Judge');
  g.tick(now + 60000);
  assert.strictEqual(g.s.phase, 'reveal');
  assert.ok(g.nextRound(v.show.nextJudge.id).ok);
  assert.strictEqual(g.s.phase, 'playing');
}

console.log('OK games', games, 'rounds', rounds);

// ---- sitting out: a whole new hand, but no answer and no crowd vote this round
{
  const g = new Game(DECKS);
  g.setDisplayHost();
  ['A', 'B', 'C', 'D'].forEach((n, i) => g.join(n, null, ['😈', '🦄', '🌮', '🍕'][i]));
  g.start('display');
  const others = g.s.players.filter((p) => p.id !== g.s.czarId);
  const sitter = others[0];
  assert.strictEqual(g.sitOut(g.s.czarId).ok, false, "the Judge can't sit out");
  const old = sitter.hand.slice();
  assert.ok(g.sitOut(sitter.id).ok);
  assert.strictEqual(sitter.hand.length, 10);
  assert.ok(sitter.hand.every((c) => !old.includes(c)), 'brand-new cards');
  assert.strictEqual(g.sitOut(sitter.id).ok, false, 'only once');
  assert.strictEqual(g.submit(sitter.id, sitter.hand.slice(0, 1)).ok, false, 'no answer this round');
  for (const p of others.slice(1)) g.submit(p.id, p.hand.slice(0, 1));
  assert.strictEqual(g.s.phase, 'judging', 'the round goes on without the sitter');
  assert.strictEqual(g.s.judgeOrder.length, 2);
  while (g.s.revealed < g.s.judgeOrder.length) g.revealNext(g.s.czarId);
  assert.strictEqual(g.castVote(sitter.id, 0).ok, false, 'no crowd vote');
  assert.ok(!g._voters().some((p) => p.id === sitter.id));
  const v = g.view(sitter.id);
  assert.ok(v.me.sittingOut);
  // after a played card you can't sit out
  const g2 = new Game(DECKS);
  g2.setDisplayHost();
  ['A', 'B', 'C'].forEach((n, i) => g2.join(n, null, ['😈', '🦄', '🌮'][i]));
  g2.start('display');
  const p2 = g2.s.players.find((p) => p.id !== g2.s.czarId);
  g2.submit(p2.id, p2.hand.slice(0, 1));
  assert.strictEqual(g2.sitOut(p2.id).ok, false, 'already played');
  // and it's only for this round
  g.pick(g.s.czarId, [0]);
  for (const p of g.s.players) if (p.id !== g.s.czarId && p.id !== sitter.id && g.s.vote && g.s.vote.open) g.castVote(p.id, g.s.judgeOrder.findIndex((x) => x !== p.id));
  if (g.s.phase === 'judging') g.tick(Date.now() + 30000);
  g.nextRound('display');
  if (g.s.phase === 'reveal') g.nextRound('display');
  assert.strictEqual(g.s.phase, 'playing');
  assert.ok(!g.s.sittingOut[sitter.id], 'back in next round');
  console.log('OK sit out');
}
