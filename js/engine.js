/*
 * Game engine — all the rules live here.
 * Runs inside the HOST's browser (the host is the source of truth).
 * Pure logic, no networking or DOM, so it can be tested in Node too.
 *
 * Standard rules:
 *  - Everyone holds 10 white cards. The Judge rotates every round and does not play.
 *  - Everyone else plays the number of white cards the black card asks for.
 *  - "Draw 2, Pick 3" cards: every non-czar player draws 2 extra cards before playing.
 *  - Czar reveals the answers (one at a time by default) and picks a favorite: 1 point.
 *  - Hands refill to 10.
 * Scoring:
 *  - The Judge ranks the answers: 1st = 3 points, 2nd = 2, 3rd = 1 (any group size).
 *  - First to the target score wins (host setting, default 12).
 *  - Crowd vote (20 s) after each round: the favorite earns a star,
 *    which can be spent on a whole new hand.
 * House additions:
 *  - Points to win can scale with player count (7 for 3-4, 6 for 5-6, 5 for 7, 4 for 8+).
 *  - Crowd vote: after the czar picks, everyone gets a few seconds to vote for their favorite.
 *  - Vulgarity levels 1-4, deck language, Pick 2/3 cards on/off, personalized name cards.
 *
 * Messages (errors and events) are { k, p }: an English template key and its parameters,
 * so every device can show them in its own language.
 */
(function (root) {
  'use strict';

  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function uid() {
    return Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
  }

  function countBlanks(text) {
    return (text.match(/_{1,}/g) || []).length;
  }

  function makeBlack(b) {
    const o = typeof b === 'string' ? { text: b } : b;
    const text = String((o && o.text) || '').trim();
    if (!text) return null;
    const pick = Math.min(3, Math.max(1, o.pick || countBlanks(text) || 1));
    const draw = o.draw != null ? o.draw : pick >= 3 ? 2 : 0;
    return { text, pick, draw };
  }

  const isTemplate = (t) => /\{name2?\}/.test(t);
  const fail = (k, p) => ({ ok: false, error: { k, p: p || {} } });

  // How often a freshly drawn card is a personalized one: [white, black]
  const PERSONAL_RATES = { off: [0, 0], some: [0.1, 0.2], lots: [0.25, 0.4] };

  // Fixed rules (not settings): crowd vote lasts 20 seconds,
  // answers are revealed one at a time, single-answer cards only.
  const VOTE_SECONDS = 20;
  // The results show: 3rd, then 2nd, then 1st, then the crowd favorite, then a countdown.
  const SHOW = { intro: 1800, place: 3200, first: 5000, gameover: 5000 };

  const DEFAULT_SETTINGS = {
    handSize: 10,
    revealOneByOne: true,
    personal: 'some',
    pointsToWin: 12, // the host picks this in the lobby
    level: 3, // 1 family, 2 cheeky, 3 spicy, 4 filthy
    lang: 'en',
    multi: false, // Pick 2 / Pick 3 black cards are never used
    vote: VOTE_SECONDS, // crowd vote seconds
  };

  // Always 3 / 2 / 1, no matter how many players (with two answers: 3 and 2).
  function placePoints(n) {
    return [3, 2, 1].slice(0, Math.min(3, n));
  }

  // Accept either the multi-language level format (window.DECKS) or a plain {white:[], black:[]} deck.
  function asSources(src) {
    if (!src) return { en: {} };
    if (Array.isArray(src.white) || Array.isArray(src.black)) {
      return { en: { white: { 3: src.white || [] }, black: { 3: src.black || [] }, personalWhite: { 3: src.personalWhite || [] }, personalBlack: { 3: src.personalBlack || [] } } };
    }
    return src;
  }

  // Build the playable deck for a language / vulgarity level / pick-2 setting.
  function buildDeck(sources, settings, custom) {
    const src = sources[settings.lang] || sources.en || Object.values(sources)[0] || {};
    const take = (group) => {
      const out = [];
      if (!group) return out;
      if (Array.isArray(group)) return group.slice();
      for (let L = 1; L <= settings.level; L++) if (group[L]) out.push(...group[L]);
      return out;
    };
    const white = [];
    const seenW = new Set();
    for (const w of take(src.white).concat(custom.white)) {
      const t = String(w).trim();
      const k = t.toLowerCase();
      if (!t || seenW.has(k)) continue;
      seenW.add(k);
      white.push(t);
    }
    const black = [];
    const seenB = new Set();
    for (const b of take(src.black).concat(custom.black)) {
      const o = makeBlack(b);
      if (!o) continue;
      if (!settings.multi && o.pick > 1) continue;
      const k = o.text.toLowerCase();
      if (seenB.has(k)) continue;
      seenB.add(k);
      black.push(o);
    }
    const pwhite = [...new Set(take(src.personalWhite).concat(custom.pwhite).map((t) => String(t).trim()).filter(Boolean))];
    const pblack = take(src.personalBlack)
      .concat(custom.pblack)
      .map(makeBlack)
      .filter((o) => o && (settings.multi || o.pick === 1));
    return { white, black, pwhite, pblack };
  }

  // Compat for older code/tests
  function normalizeDeck(deck) {
    return buildDeck(asSources(deck), Object.assign({}, DEFAULT_SETTINGS, { level: 4, multi: true }), {
      white: [],
      black: [],
      pwhite: [],
      pblack: [],
    });
  }

  class Game {
    constructor(sources) {
      this.src = asSources(sources);
      this.s = {
        phase: 'lobby', // lobby | playing | judging | reveal | gameover
        players: [],
        hostId: null,
        czarId: null,
        round: 0,
        black: null,
        submissions: {},
        sittingOut: {},
        judgeOrder: [],
        revealed: 0,
        hostIsDisplay: false,
        personalUsed: [],
        custom: { white: [], black: [], pwhite: [], pblack: [] },
        result: null,
        vote: null,
        ranked: null, // the Judge's secret picks until the vote is over too
        show: null, // the results show after each round
        target: null,
        winnerId: null,
        settings: Object.assign({}, DEFAULT_SETTINGS),
        whiteDeck: [],
        whiteDiscard: [],
        blackDeck: [],
        blackDiscard: [],
        event: null,
        version: 0,
      };
      this._rebuild();
    }

    // ---------- persistence ----------
    toJSON() {
      return { deck: this.deck, s: this.s };
    }
    static fromJSON(data, sources) {
      const g = new Game(sources);
      g.deck = data.deck;
      g.s = data.s;
      const old = g.s.settings || {};
      g.s.settings = Object.assign({}, DEFAULT_SETTINGS, {
        level: old.level || 3,
        lang: old.lang || 'en',
        personal: old.personal || 'some',
        pointsToWin: typeof old.pointsToWin === 'number' ? old.pointsToWin : DEFAULT_SETTINGS.pointsToWin,
      });
      if (g.s.revealed == null) g.s.revealed = g.s.judgeOrder.length;
      g.s.personalUsed = g.s.personalUsed || [];
      g.s.sittingOut = g.s.sittingOut || {};
      g.s.custom = g.s.custom || { white: [], black: [], pwhite: [], pblack: [] };
      if (g.s.vote === undefined) g.s.vote = null;
      if (g.s.ranked === undefined) g.s.ranked = null;
      if (g.s.show === undefined) g.s.show = null;
      g.deck.pwhite = g.deck.pwhite || [];
      g.deck.pblack = g.deck.pblack || [];
      for (const p of g.s.players) p.stars = p.stars || 0;
      if (!g.s.target) g.s.target = g.s.settings.pointsToWin;
      delete g.s.board;
      // an event key from an older version is just shown as-is
      if (g.s.event && g.s.event.text && !g.s.event.k) g.s.event = { k: g.s.event.text, p: {}, at: g.s.event.at };
      return g;
    }

    // ---------- helpers ----------
    _bump(k, p) {
      this.s.version++;
      if (k) this.s.event = { k, p: p || {}, at: Date.now() };
    }
    _rebuild() {
      this.deck = buildDeck(this.src, this.s.settings, this.s.custom);
      this._resetDecks();
    }
    _resetDecks() {
      this.s.whiteDeck = shuffle(this.deck.white.map((_, i) => i));
      this.s.blackDeck = shuffle(this.deck.black.map((_, i) => i));
      this.s.whiteDiscard = [];
      this.s.blackDiscard = [];
    }
    player(id) {
      return this.s.players.find((p) => p.id === id) || null;
    }
    // Points needed to win (locked in when the game starts)
    target() {
      if (this.s.target && this.s.phase !== 'lobby') return this.s.target;
      return this.s.settings.pointsToWin;
    }
    // A TV/laptop screen can host without being a player. Then the first player
    // in the list also gets host controls on their phone.
    setDisplayHost() {
      this.s.hostId = 'display';
      this.s.hostIsDisplay = true;
    }
    adminId() {
      return this.s.hostIsDisplay && this.s.players[0] ? this.s.players[0].id : null;
    }
    isHost(id) {
      return !!id && (id === this.s.hostId || id === this.adminId());
    }

    // ---------- personalized cards ----------
    _pickNames(count, excludeId) {
      const names = shuffle(this.s.players.filter((p) => p.id !== excludeId).map((p) => p.name));
      return names.length >= count ? names.slice(0, count) : null;
    }
    _fillTemplate(templates, excludeId, keyOf) {
      if (!templates.length) return null;
      const used = new Set(this.s.personalUsed);
      for (let tries = 0; tries < 12; tries++) {
        const t = templates[Math.floor(Math.random() * templates.length)];
        const text = keyOf(t);
        const names = this._pickNames(/\{name2\}/.test(text) ? 2 : 1, excludeId);
        if (!names) continue;
        const out = text.replace(/\{name\}/g, names[0]).replace(/\{name2\}/g, names[1] || names[0]);
        if (used.has(out)) continue;
        this.s.personalUsed.push(out);
        if (this.s.personalUsed.length > 500) this.s.personalUsed.shift();
        return { t, out };
      }
      return null;
    }
    _personalWhite(forId) {
      const r = this._fillTemplate(this.deck.pwhite, forId, (t) => t);
      if (!r) return null;
      this.deck.white.push(r.out);
      return this.deck.white.length - 1;
    }
    _personalBlack() {
      const r = this._fillTemplate(this.deck.pblack, null, (b) => b.text);
      if (!r) return null;
      this.deck.black.push(Object.assign({}, r.t, { text: r.out, personal: true }));
      return this.deck.black.length - 1;
    }
    _rate(i) {
      if (this.s.players.length < 2) return 0;
      return (PERSONAL_RATES[this.s.settings.personal] || PERSONAL_RATES.off)[i];
    }

    _drawWhite(forId) {
      if (Math.random() < this._rate(0)) {
        const c = this._personalWhite(forId);
        if (c != null) return c;
      }
      if (!this.s.whiteDeck.length) {
        if (!this.s.whiteDiscard.length) return null;
        this.s.whiteDeck = shuffle(this.s.whiteDiscard);
        this.s.whiteDiscard = [];
      }
      return this.s.whiteDeck.pop();
    }
    _drawBlack() {
      if (Math.random() < this._rate(1)) {
        const c = this._personalBlack();
        if (c != null) return c;
      }
      if (!this.s.blackDeck.length) {
        if (!this.s.blackDiscard.length) return null;
        this.s.blackDeck = shuffle(this.s.blackDiscard);
        this.s.blackDiscard = [];
      }
      return this.s.blackDeck.pop();
    }
    _dealTo(p, target) {
      while (p.hand.length < target) {
        const c = this._drawWhite(p.id);
        if (c == null) break;
        p.hand.push(c);
      }
    }
    _targetHand(p) {
      const b = this.s.black != null ? this.deck.black[this.s.black] : null;
      const plays = this.s.phase === 'playing' && b && p.id !== this.s.czarId && !this.s.sittingOut[p.id];
      return this.s.settings.handSize + (plays ? b.draw : 0);
    }
    _eligible() {
      return this.s.players.filter((p) => p.id !== this.s.czarId && !this.s.sittingOut[p.id]);
    }
    blackCard() {
      return this.s.black != null ? this.deck.black[this.s.black] : null;
    }

    // ---------- players ----------
    join(name, token, emoji) {
      name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 20);
      emoji = String(emoji || '').trim().slice(0, 8);
      if (token) {
        const existing = this.s.players.find((p) => p.token === token);
        if (existing) {
          existing.connected = true;
          if (emoji) existing.emoji = emoji;
          this._bump();
          return { ok: true, player: existing, rejoined: true };
        }
      }
      if (!name) return fail('Please enter a name.');
      const same = this.s.players.find((p) => p.name.toLowerCase() === name.toLowerCase());
      if (same) {
        if (!same.connected) {
          // Lost their phone/browser storage — let them reclaim their seat by name.
          same.connected = true;
          if (token) same.token = token;
          if (emoji && !this.s.players.some((x) => x !== same && x.emoji === emoji)) same.emoji = emoji;
          this._bump('{name} reconnected', { name: same.name });
          return { ok: true, player: same, rejoined: true };
        }
        return fail('That name is already taken in this game.');
      }
      // Emojis are how people see who voted for what, so no two players share one.
      if (emoji && this.s.players.some((x) => x.emoji === emoji)) return fail('That emoji is taken. Pick another one.');
      const p = {
        id: uid(),
        token: token || uid(),
        name,
        emoji: emoji || '',
        score: 0,
        stars: 0,
        hand: [],
        won: [],
        connected: true,
        joinedRound: this.s.round,
      };
      // Late joiners start level with whoever is in last place.
      if (this.s.phase !== 'lobby' && this.s.players.length) p.score = Math.min(...this.s.players.map((x) => x.score || 0));
      this.s.players.push(p);
      if (!this.s.hostId) this.s.hostId = p.id;
      if (this.s.phase !== 'lobby') this._dealTo(p, this._targetHand(p));
      if (this.s.phase === 'lobby') this._bump();
      else this._bump('{name} joined the game', { name });
      return { ok: true, player: p };
    }

    setConnected(id, connected) {
      const p = this.player(id);
      if (!p || p.connected === connected) return;
      p.connected = connected;
      this._bump();
    }

    remove(byId, id) {
      if (byId !== id && !this.isHost(byId)) return fail('Only the host can remove players.');
      if (id === this.s.hostId) return fail("The host can't be removed.");
      const idx = this.s.players.findIndex((p) => p.id === id);
      if (idx < 0) return fail('No such player.');
      const p = this.s.players[idx];
      const wasCzar = id === this.s.czarId;
      const midRound = this.s.phase === 'playing' || this.s.phase === 'judging';

      this.s.whiteDiscard.push(...p.hand);
      if (this.s.submissions[id]) {
        this.s.whiteDiscard.push(...this.s.submissions[id]);
        delete this.s.submissions[id];
        const slot = this.s.judgeOrder.indexOf(id);
        if (slot >= 0 && slot < this.s.revealed) this.s.revealed--;
        this.s.judgeOrder = this.s.judgeOrder.filter((x) => x !== id);
      }
      delete this.s.sittingOut[id];
      if (this.s.vote) {
        delete this.s.vote.votes[id];
        for (const k of Object.keys(this.s.vote.votes)) if (this.s.vote.votes[k] === id) delete this.s.vote.votes[k];
      }
      if (this.s.ranked && this.s.ranked.includes(id)) this.s.ranked = null; // the Judge picks again
      this.s.players.splice(idx, 1);
      this._bump('{name} left the game', { name: p.name });

      if (this.s.phase === 'lobby' || this.s.phase === 'gameover') return { ok: true };

      // Not enough people left to keep playing: back to the lobby.
      if (this.s.players.length < 2) {
        this._returnSubmissions();
        this.s.phase = 'lobby';
        this.s.round = 0;
        this.s.czarId = null;
        this.s.result = null;
        this.s.vote = null;
        this.s.ranked = null;
        this.s.show = null;
        this._bump('Not enough players — back to the lobby');
        return { ok: true };
      }

      if (wasCzar) {
        const next = this.s.players[idx % Math.max(1, this.s.players.length)];
        if (midRound) this._abortRound(next ? next.id : null, '{name} (the Judge) left — new round', { name: p.name });
        else this.s.czarId = next ? next.id : null;
      } else if (this.s.phase === 'playing') {
        this._checkAllIn();
      } else if (this.s.phase === 'judging' && this.s.judgeOrder.length === 0) {
        this._abortRound(this._nextCzarId(), 'No answers left — new round');
      } else if (this.s.phase === 'judging') {
        if (this.s.revealed >= this.s.judgeOrder.length) this._openVote();
        this._checkVotesIn();
        this._maybeFinish();
      }
      return { ok: true };
    }

    // ---------- settings / setup ----------
    // Hosts can change: how dirty the cards are, the card language, and players' names on cards.
    updateSettings(byId, patch) {
      if (!this.isHost(byId)) return fail('Only the host can change settings.');
      const st = this.s.settings;
      const inLobby = this.s.phase === 'lobby' || this.s.phase === 'gameover';
      let rebuild = false;
      if (patch.personal != null && PERSONAL_RATES[patch.personal]) st.personal = patch.personal;
      // These change which cards are in the deck, so only between games.
      if (inLobby) {
        if (patch.pointsToWin != null) {
          const n = parseInt(patch.pointsToWin, 10);
          if (n >= 3 && n <= 50) st.pointsToWin = n;
        }
        if (patch.level != null) {
          const n = parseInt(patch.level, 10);
          if (n >= 1 && n <= 4 && n !== st.level) (st.level = n), (rebuild = true);
        }
        if (patch.lang != null && this.src[patch.lang] && patch.lang !== st.lang) (st.lang = patch.lang), (rebuild = true);
      }
      // Test-only knobs (used by the automated tests, not shown to players)
      if (patch._test) Object.assign(st, patch._test);
      if (rebuild) this._rebuild();
      this._bump();
      return { ok: true };
    }

    // ---------- game flow ----------
    start(byId) {
      if (!this.isHost(byId)) return fail('Only the host can start the game.');
      if (this.s.phase !== 'lobby' && this.s.phase !== 'gameover') return fail('Game already running.');
      if (this.s.players.length < 3) return fail('You need at least 3 players.');
      this._rebuild();
      for (const p of this.s.players) {
        p.score = 0;
        p.stars = 0;
        p.crowdWins = 0;
        p.won = [];
        p.hand = [];
      }
      this.s.target = this.s.settings.pointsToWin;
      this.s.round = 0;
      this.s.winnerId = null;
      this.s.result = null;
      this.s.vote = null;
      this.s.black = null;
      this.s.personalUsed = [];
      this.s.czarId = this.s.players[Math.floor(Math.random() * this.s.players.length)].id;
      this._startRound('Game on!');
      return { ok: true };
    }

    _nextCzarId() {
      const ps = this.s.players;
      if (!ps.length) return null;
      const i = ps.findIndex((p) => p.id === this.s.czarId);
      return ps[(i + 1) % ps.length].id;
    }

    _startRound(k, p) {
      this.s.round++;
      this.s.submissions = {};
      this.s.sittingOut = {};
      this.s.judgeOrder = [];
      this.s.result = null;
      this.s.vote = null;
      this.s.ranked = null;
      this.s.show = null;
      this.s.black = this._drawBlack();
      this.s.phase = 'playing';
      if (this.s.black == null) {
        this._endGame();
        return;
      }
      for (const pl of this.s.players) {
        const target = this._targetHand(pl);
        // A cancelled "Draw 2" round can leave extra cards behind — put hands back to normal size.
        while (pl.hand.length > target) this.s.whiteDiscard.push(pl.hand.splice(Math.floor(Math.random() * pl.hand.length), 1)[0]);
        this._dealTo(pl, target);
      }
      const czar = this.player(this.s.czarId);
      if (k) this._bump(k, p);
      else this._bump('Round {n} — {name} is the Judge', { n: this.s.round, name: czar ? czar.name : '?' });
    }

    _returnSubmissions() {
      for (const pid of Object.keys(this.s.submissions)) {
        const pl = this.player(pid);
        if (pl) pl.hand.push(...this.s.submissions[pid]);
        else this.s.whiteDiscard.push(...this.s.submissions[pid]);
      }
      this.s.submissions = {};
      this.s.judgeOrder = [];
      if (this.s.black != null) this.s.blackDiscard.push(this.s.black);
      this.s.black = null;
    }

    _abortRound(newCzarId, k, p) {
      this._returnSubmissions();
      this.s.czarId = newCzarId;
      if (!newCzarId) {
        this.s.phase = 'playing';
        this._bump(k, p);
        return;
      }
      this._startRound(k, p);
    }

    submit(byId, cardIds) {
      if (this.s.phase !== 'playing') return fail("It's not time to play cards.");
      if (byId === this.s.czarId) return fail("The Judge doesn't play this round.");
      const pl = this.player(byId);
      if (!pl) return fail('Unknown player.');
      if (this.s.sittingOut[byId]) return fail("You're sitting out this round.");
      if (this.s.submissions[byId]) return fail('You already played this round.');
      const b = this.blackCard();
      if (!Array.isArray(cardIds) || cardIds.length !== b.pick) return fail('Pick exactly {n} card(s).', { n: b.pick });
      if (new Set(cardIds).size !== cardIds.length) return fail('Duplicate card.');
      for (const c of cardIds) if (!pl.hand.includes(c)) return fail("That card isn't in your hand.");
      pl.hand = pl.hand.filter((c) => !cardIds.includes(c));
      this.s.submissions[byId] = cardIds.slice();
      this._bump();
      this._checkAllIn();
      return { ok: true };
    }

    retract(byId) {
      if (this.s.phase !== 'playing') return fail('Too late to change your answer.');
      const sub = this.s.submissions[byId];
      const pl = this.player(byId);
      if (!sub || !pl) return fail('Nothing to take back.');
      pl.hand.push(...sub);
      delete this.s.submissions[byId];
      this._bump();
      return { ok: true };
    }

    _checkAllIn() {
      if (this.s.phase !== 'playing') return;
      const el = this._eligible();
      if (el.length && el.every((pl) => this.s.submissions[pl.id])) this._toJudging();
    }

    _toJudging() {
      this.s.judgeOrder = shuffle(Object.keys(this.s.submissions));
      this.s.revealed = this.s.settings.revealOneByOne ? 0 : this.s.judgeOrder.length;
      this.s.phase = 'judging';
      this.s.vote = null;
      this.s.ranked = null;
      if (this.s.revealed) this._openVote();
      else this._bump('All answers are in — time to reveal them');
    }

    forceJudging(byId) {
      if (!this.isHost(byId)) return fail('Only the host can do that.');
      if (this.s.phase !== 'playing') return fail('Not in the playing phase.');
      if (!Object.keys(this.s.submissions).length) return fail('Nobody has played a card yet.');
      this._toJudging();
      return { ok: true };
    }

    canJudge(byId) {
      if (byId === this.s.czarId) return true;
      const czar = this.player(this.s.czarId);
      return !!(czar && !czar.connected && this.isHost(byId));
    }

    revealNext(byId) {
      if (this.s.phase !== 'judging') return fail('Not judging right now.');
      if (!this.canJudge(byId)) return fail('Only the Judge reveals answers.');
      if (this.s.revealed >= this.s.judgeOrder.length) return fail('All answers are already showing.');
      this.s.revealed++;
      if (this.s.revealed >= this.s.judgeOrder.length) this._openVote();
      else this._bump();
      return { ok: true };
    }

    // How many places the Czar has to award this round
    places() {
      return Math.min(3, this.s.judgeOrder.length);
    }

    // slots: answer positions in order of place, e.g. [2, 0, 1] = answer 2 is 1st, answer 0 is 2nd...
    // The picks stay secret until the crowd vote is over, so nobody's vote is swayed by them.
    pick(byId, slots, now) {
      now = now || Date.now();
      if (this.s.phase !== 'judging') return fail('Not judging right now.');
      if (!this.canJudge(byId)) return fail('Only the Judge picks the winner.');
      if (this.s.revealed < this.s.judgeOrder.length) return fail('Reveal every answer before picking.');
      if (this.s.ranked) return fail('The Judge already locked in.');
      if (!Array.isArray(slots)) slots = [slots];
      const need = this.places();
      if (slots.length !== need) return fail('Pick a 1st, 2nd and 3rd place.', { n: need });
      if (new Set(slots).size !== slots.length) return fail('Invalid pick.');
      const ranked = slots.map((i) => this.s.judgeOrder[i]);
      if (ranked.some((pid) => !pid || !this.player(pid))) return fail('Invalid pick.');
      this.s.ranked = ranked;
      const v = this.s.vote;
      if (v && v.open) {
        v.endsAt = now + this.s.settings.vote * 1000;
        this._bump('The Judge locked in — {n} seconds left to vote!', { n: this.s.settings.vote });
      }
      this._maybeFinish(now);
      return { ok: true };
    }

    _maybeFinish(now) {
      if (this.s.phase !== 'judging' || !this.s.ranked) return;
      if (this.s.vote && this.s.vote.open) return;
      this._finishRound(now || Date.now());
    }

    // Score the round, hand out stars, then start the results show.
    _finishRound(now) {
      const ranked = this.s.ranked;
      const pts = placePoints(this.s.judgeOrder.length);
      const winnerId = ranked[0];
      const w = this.player(winnerId);
      w.won.push(this.s.black);
      // Played black cards go back in rotation once the deck runs out.
      this.s.blackDiscard.push(this.s.black);
      const entries = this.s.judgeOrder.map((pid) => {
        const place = ranked.indexOf(pid) + 1;
        return {
          playerId: pid,
          name: (this.player(pid) || { name: '?' }).name,
          emoji: (this.player(pid) || {}).emoji || '',
          cards: this.s.submissions[pid],
          winner: pid === winnerId,
          place: place || 0,
          points: place ? pts[place - 1] : 0,
        };
      });
      entries.sort((a, b) => (a.place || 9) - (b.place || 9));
      // the crowd vote
      const v = this.s.vote;
      let crowd = null;
      if (v) {
        const counts = {};
        const voters = {};
        for (const [voter, target] of Object.entries(v.votes)) {
          counts[target] = (counts[target] || 0) + 1;
          const pl = this.player(voter);
          (voters[target] = voters[target] || []).push(pl ? pl.emoji || '🙂' : '🙂');
        }
        const max = Math.max(0, ...Object.values(counts));
        const winners = max > 0 ? Object.keys(counts).filter((k) => counts[k] === max) : [];
        crowd = { counts, voters, max, winners: winners.map((id) => ({ id, name: (this.player(id) || { name: '?' }).name })) };
        // Crowd favorites earn a star. A star buys a whole new hand.
        for (const id of winners) {
          const pl = this.player(id);
          if (!pl) continue;
          pl.stars = (pl.stars || 0) + 1;
          pl.crowdWins = (pl.crowdWins || 0) + 1;
        }
      }
      this.s.result = { winnerId, winnerName: w.name, black: this.s.black, entries, crowd };
      for (const pid of Object.keys(this.s.submissions)) this.s.whiteDiscard.push(...this.s.submissions[pid]);
      this.s.submissions = {};
      ranked.forEach((pid, i) => {
        this.player(pid).score += pts[i];
      });
      // Anyone at or over the target? Highest score wins; a tie goes to the better place this round.
      const target = this.target();
      const finisher = ranked
        .map((pid) => this.player(pid))
        .filter((pl) => pl.score >= target)
        .sort((a, b) => b.score - a.score)[0];
      // 3rd, 2nd, 1st, then the crowd favorite
      const steps = [];
      for (let place = ranked.length; place >= 1; place--) steps.push('p' + place);
      if (crowd) steps.push('crowd');
      this.s.phase = 'reveal';
      this.s.vote = null;
      this.s.show = { steps, shown: 0, nextAt: now + SHOW.intro, finisherId: finisher ? finisher.id : null, done: false };
      this._bump('And the results are…');
    }

    // Move the results show along. Returns true if something changed.
    _stepShow(now) {
      const sh = this.s.show;
      if (!sh || !(now >= sh.nextAt)) return false;
      if (sh.done) {
        if (sh.finisherId && !this.player(sh.finisherId)) sh.finisherId = null;
        if (sh.finisherId) {
          const pl = this.player(sh.finisherId);
          this.s.winnerId = pl.id;
          this.s.phase = 'gameover';
          this.s.show = null;
          this._bump('{name} wins the game!', { name: pl.name });
          return true;
        }
        return false; // the next Judge starts the next round when everyone's done laughing
      }
      sh.shown++;
      const step = sh.steps[sh.shown - 1];
      if (sh.shown >= sh.steps.length) {
        sh.done = true;
        sh.nextAt = sh.finisherId ? now + SHOW.gameover : Infinity;
      } else sh.nextAt = now + (step === 'p1' ? SHOW.first : SHOW.place);
      // the last step after 1st place is the crowd favorite; give 1st place its moment first
      this._bump();
      return true;
    }

    // ---------- developer tools ----------
    // Give (or take) points by hand.
    devPoints(id, n) {
      const pl = this.player(id);
      if (!pl || this.s.phase === 'lobby' || this.s.phase === 'gameover') return fail('Game not running.');
      pl.score = Math.max(0, pl.score + n);
      if (pl.score >= this.target()) {
        this.s.winnerId = pl.id;
        this.s.phase = 'gameover';
        this.s.vote = null;
        this.s.show = null;
        this._bump('{name} wins the game!', { name: pl.name });
      } else this._bump();
      return { ok: true };
    }

    // ---------- crowd vote ----------
    // Opens once every answer is showing. Everyone but the Judge votes while the Judge ranks.
    _openVote(now) {
      now = now || Date.now();
      const st = this.s.settings;
      if (this.s.vote || !(st.vote > 0) || this.s.judgeOrder.length < 2 || !this._voters().length) {
        this._bump('All answers are in — the Judge is choosing');
        this._maybeFinish(now);
        return;
      }
      // No clock yet: it starts when the Judge locks in, so nobody gets rushed.
      this.s.vote = { open: true, endsAt: null, votes: {} };
      this._bump('Crowd vote! Pick your favorite while the Judge decides.');
    }
    // slot: the answer's position on screen
    castVote(byId, slot) {
      const v = this.s.vote;
      if (this.s.phase !== 'judging' || !v || !v.open) return fail('Voting is closed.');
      const pl = this.player(byId);
      if (!pl) return fail('Unknown player.');
      if (byId === this.s.czarId) return fail('The Judge picks the places instead.');
      if (this.s.sittingOut[byId]) return fail("You're sitting out this round.");
      const targetId = this.s.judgeOrder[slot];
      if (!targetId) return fail('Invalid vote.');
      if (byId === targetId) return fail("You can't vote for yourself.");
      v.votes[byId] = targetId;
      this._bump();
      this._checkVotesIn();
      return { ok: true };
    }
    _voters() {
      return this.s.players.filter((pl) => pl.connected && pl.id !== this.s.czarId && !this.s.sittingOut[pl.id]);
    }
    _checkVotesIn() {
      const v = this.s.vote;
      if (!v || !v.open) return;
      const voters = this._voters();
      if (voters.length && voters.every((pl) => v.votes[pl.id])) this._closeVote();
    }
    _closeVote(now) {
      const v = this.s.vote;
      if (!v || !v.open) return;
      v.open = false;
      if (!this.s.ranked) this._bump('Votes are in — waiting for the Judge');
      this._maybeFinish(now);
    }
    closeVote(byId) {
      if (!this.isHost(byId) && byId !== this.s.czarId) return fail('Only the host can do that.');
      if (!this.s.vote || !this.s.vote.open) return fail('Voting is closed.');
      this._closeVote();
      return { ok: true };
    }
    // Called by the host on a timer. Returns true if something changed.
    tick(now) {
      now = now || Date.now();
      const v = this.s.vote;
      if (this.s.phase === 'judging' && v && v.open && v.endsAt && now >= v.endsAt) {
        this._closeVote(now);
        return true;
      }
      if (this.s.phase === 'reveal') {
        if (!this.s.show) {
          this._advance(); // saved by an older version
          return true;
        }
        return this._stepShow(now);
      }
      return false;
    }

    _advance() {
      this.s.czarId = this._nextCzarId();
      this._startRound();
    }

    // After the results show, the next Judge starts the next round (the host can too, as a backup).
    nextRound(byId) {
      if (this.s.phase !== 'reveal') return fail('Not between rounds.');
      const sh = this.s.show;
      if (sh && !sh.done) {
        // the host can fast-forward to the full results
        if (!this.isHost(byId)) return fail('Wait for the results.');
        sh.shown = sh.steps.length;
        sh.done = true;
        sh.nextAt = sh.finisherId ? Date.now() + SHOW.gameover : Infinity;
        this._bump();
        return { ok: true };
      }
      if (sh && sh.finisherId) return fail('Not between rounds.');
      if (byId !== this._nextCzarId() && !this.isHost(byId)) return fail('The next Judge starts the next round.');
      this._advance();
      return { ok: true };
    }

    skipRound(byId) {
      if (!this.isHost(byId)) return fail('Only the host can skip.');
      if (this.s.phase !== 'playing' && this.s.phase !== 'judging') return fail('Nothing to skip.');
      this._abortRound(this._nextCzarId(), 'Round skipped — next Judge');
      return { ok: true };
    }

    redrawBlack(byId) {
      if (this.s.phase !== 'playing') return fail('Too late.');
      if (byId !== this.s.czarId && !this.isHost(byId)) return fail('Only the Judge can do that.');
      if (Object.keys(this.s.submissions).length) return fail('Someone already played a card.');
      const out = Object.assign({}, this.s.sittingOut);
      this.s.blackDiscard.push(this.s.black);
      this.s.black = null;
      this.s.round--;
      this._startRound('New black card drawn');
      this.s.sittingOut = out;
      return { ok: true };
    }

    // The free way to a new hand: sit out the whole round (no answer, no crowd vote).
    sitOut(byId) {
      const pl = this.player(byId);
      if (!pl) return fail('Unknown player.');
      if (this.s.phase !== 'playing') return fail('You can only sit out while cards are being played.');
      if (byId === this.s.czarId) return fail("The Judge can't sit out.");
      if (this.s.submissions[byId]) return fail('You already played a card this round.');
      if (this.s.sittingOut[byId]) return fail("You're already sitting out this round.");
      // Draw the new hand first, so none of the old cards can come straight back.
      const old = pl.hand;
      pl.hand = [];
      this.s.sittingOut[byId] = true;
      this._dealTo(pl, this.s.settings.handSize);
      this.s.whiteDiscard.push(...old);
      this._bump('{name} is sitting out this round for a new hand', { name: pl.name });
      if (!this._eligible().length) this._abortRound(this._nextCzarId(), 'Everyone sat out — new round');
      else this._checkAllIn();
      return { ok: true };
    }

    // Spend a crowd-vote star on a whole new hand.
    swapHand(byId) {
      const pl = this.player(byId);
      if (!pl) return fail('Unknown player.');
      if (this.s.phase !== 'playing' && this.s.phase !== 'reveal') return fail('You can swap cards while cards are being played or between rounds.');
      if ((pl.stars || 0) < 1) return fail('You need a ⭐ to swap cards. Win a crowd vote to earn one.');
      pl.stars--;
      // Draw the new hand first, so none of the old cards can come straight back.
      const old = pl.hand;
      const size = Math.max(old.length, this.s.settings.handSize);
      pl.hand = [];
      this._dealTo(pl, size);
      this.s.whiteDiscard.push(...old);
      this._bump('{name} used a ⭐ for a brand-new hand', { name: pl.name });
      return { ok: true };
    }

    endGame(byId) {
      if (!this.isHost(byId)) return fail('Only the host can end the game.');
      if (this.s.phase === 'lobby') return fail('Game not running.');
      if (this.s.phase === 'playing' || this.s.phase === 'judging') this._returnSubmissions();
      this._endGame();
      return { ok: true };
    }

    _endGame() {
      const top = this.s.players.slice().sort((a, b) => b.score - a.score)[0];
      this.s.winnerId = top && top.score > 0 ? top.id : null;
      this.s.phase = 'gameover';
      this.s.result = null;
      this.s.vote = null;
      this.s.ranked = null;
      this.s.show = null;
      this._bump('Game over');
    }

    // ---------- what each player is allowed to see ----------
    view(forId, now) {
      now = now || Date.now();
      const s = this.s;
      const me = this.player(forId);
      const whiteText = (ids) => ids.map((i) => this.deck.white[i]);
      const black = this.blackCard();
      const v = s.vote;
      const sh = s.phase === 'reveal' ? s.show : null;
      const shownSteps = sh ? sh.steps.slice(0, sh.shown) : [];
      // During the results show, points and stars only count once their moment is revealed.
      const roundPts = {};
      const hiddenStar = {};
      if (sh && s.result) {
        for (const e of s.result.entries) if (e.points && !shownSteps.includes('p' + e.place)) roundPts[e.playerId] = e.points;
        if (s.result.crowd && !shownSteps.includes('crowd')) for (const w of s.result.crowd.winners) hiddenStar[w.id] = 1;
      }
      const shownScore = (p) => p.score - (roundPts[p.id] || 0);
      const shownStars = (p) => (p.stars || 0) - (hiddenStar[p.id] || 0);
      const entryView = (e) => ({ playerId: e.playerId, name: e.name, emoji: e.emoji || '', cards: whiteText(e.cards), place: e.place, points: e.points });
      const show =
        sh && s.result
          ? {
              black: this.deck.black[s.result.black],
              total: sh.steps.length,
              shown: sh.shown,
              done: sh.done,
              final: !!sh.finisherId,
              nextIn: sh.done && sh.finisherId ? Math.max(0, sh.nextAt - now) : 0,
              nextJudge: sh.done && !sh.finisherId ? (() => {
                const nj = this.player(this._nextCzarId());
                return nj ? { id: nj.id, name: nj.name, emoji: nj.emoji || '' } : null;
              })() : null,
              items: shownSteps.map((st) => {
                if (st === 'crowd') {
                  const c = s.result.crowd;
                  return {
                    kind: 'crowd',
                    winners: c.winners.map((w) => {
                      const e = s.result.entries.find((x) => x.playerId === w.id);
                      return Object.assign(e ? entryView(e) : { playerId: w.id, name: w.name, cards: [] }, { voters: c.voters[w.id] || [] });
                    }),
                  };
                }
                const e = s.result.entries.find((x) => x.place === +st.slice(1));
                return Object.assign({ kind: 'place' }, entryView(e));
              }),
            }
          : null;
      const result =
        s.result && s.phase === 'gameover'
          ? {
              winnerId: s.result.winnerId,
              winnerName: s.result.winnerName,
              black: this.deck.black[s.result.black],
              entries: s.result.entries.map((e) => Object.assign(entryView(e), { winner: e.winner })),
              crowd: s.result.crowd,
            }
          : null;
      const judging = s.phase === 'judging';
      return {
        v: s.version,
        phase: s.phase,
        round: s.round,
        hostId: s.hostId,
        czarId: s.czarId,
        settings: s.settings,
        target: this.target(),
        places: s.phase === 'judging' ? this.places() : 0,
        placePoints: s.phase === 'judging' ? placePoints(s.judgeOrder.length) : null,
        langs: Object.keys(this.src).map((k) => ({ id: k, name: this.src[k].name || k })),
        black,
        event: s.event,
        deck: { white: this.deck.white.length, black: this.deck.black.length },
        players: s.players.map((p) => ({
          id: p.id,
          name: p.name,
          emoji: p.emoji || '',
          score: shownScore(p),
          stars: shownStars(p),
          crowdWins: p.crowdWins || 0,
          bot: !!p.bot,
          connected: p.connected,
          submitted: !!s.submissions[p.id],
          sittingOut: !!s.sittingOut[p.id],
          isCzar: p.id === s.czarId,
          isHost: this.isHost(p.id),
        })),
        submittedCount: Object.keys(s.submissions).length,
        eligibleCount: this._eligible().length,
        answers:
          s.phase === 'judging' ? s.judgeOrder.map((pid, i) => (i < s.revealed ? whiteText(s.submissions[pid]) : null)) : null,
        revealed: s.phase === 'judging' ? s.revealed : 0,
        hostIsDisplay: !!s.hostIsDisplay,
        // The crowd vote: no running tally, so nobody is swayed. Results come out in the show.
        vote:
          v && judging
            ? {
                open: v.open,
                timed: !!v.endsAt,
                remaining: v.open && v.endsAt ? Math.max(0, v.endsAt - now) : 0,
                voted: Object.keys(v.votes).length,
                voters: this._voters().length,
                myVote: me && v.votes[me.id] ? s.judgeOrder.indexOf(v.votes[me.id]) : null,
              }
            : null,
        myAnswer: judging && me ? s.judgeOrder.indexOf(me.id) : -1,
        judgeLocked: judging && !!s.ranked,
        // only the Judge sees their own picks before the show
        myRanking: judging && s.ranked && me && this.canJudge(me.id) ? s.ranked.map((pid) => s.judgeOrder.indexOf(pid)) : null,
        show,
        result,
        winner: s.phase === 'gameover' && s.winnerId ? (this.player(s.winnerId) || {}).name : null,
        me: me
          ? {
              id: me.id,
              name: me.name,
              emoji: me.emoji || '',
              score: shownScore(me),
              stars: shownStars(me),
              hand: me.hand.map((i) => ({ id: i, text: this.deck.white[i] })),
              played: s.submissions[me.id] ? whiteText(s.submissions[me.id]) : null,
              sittingOut: !!s.sittingOut[me.id],
              isCzar: me.id === s.czarId,
              isHost: this.isHost(me.id),
              canJudge: this.canJudge(me.id),
            }
          : null,
      };
    }
  }

  const api = { Game, normalizeDeck, buildDeck, placePoints, shuffle, uid, DEFAULT_SETTINGS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Engine = api;
})(typeof self !== 'undefined' ? self : this);
