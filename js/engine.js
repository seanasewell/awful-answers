/*
 * Game engine — all the rules live here.
 * Runs inside the HOST's browser (the host is the source of truth).
 * Pure logic, no networking or DOM, so it can be tested in Node too.
 *
 * Standard rules:
 *  - Everyone holds 10 white cards. The Card Czar rotates every round and does not play.
 *  - Everyone else plays the number of white cards the black card asks for.
 *  - "Draw 2, Pick 3" cards: every non-czar player draws 2 extra cards before playing.
 *  - Czar reveals the answers (one at a time by default) and picks a favorite: 1 point.
 *  - Hands refill to 10.
 * Board version:
 *  - The Czar ranks the answers: 1st = 3 points, 2nd = 2, 3rd = 1
 *    (with only two answers: 1st = 2, 2nd = 1).
 *  - Points move your piece along the board. Special spaces shake things up.
 *  - First to reach the finish wins. The board is shorter with more players.
 * House additions:
 *  - Points to win can scale with player count (7 for 3-4, 6 for 5-6, 5 for 7, 4 for 8+).
 *  - Sit out a round to swap your whole hand.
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

  const DEFAULT_SETTINGS = {
    boardLength: 'auto', // 'auto' or a number of spaces
    boardEvents: true, // special spaces on the board
    handSize: 10,
    reboot: false,
    revealOneByOne: true,
    personal: 'some',
    level: 3, // 1 family, 2 cheeky, 3 spicy, 4 filthy
    lang: 'en',
    multi: false, // Pick 2 / Pick 3 black cards
    vote: 20, // crowd vote seconds, 0 = off
    votePoint: false, // crowd favorite also earns a point
    sounds: 'auto', // auto | all | off  (used by the app)
  };

  // Board length when set to "auto": more players = shorter board, so games take about as long.
  function autoBoard(n) {
    if (n <= 3) return 13;
    if (n === 4) return 20;
    if (n === 5) return 18;
    if (n === 6) return 16;
    if (n <= 8) return 14;
    if (n <= 10) return 12;
    return 11;
  }
  const autoTarget = autoBoard;

  // Special board spaces. Landing on one (by moving forward with points) triggers it.
  const SPACE_TYPES = ['boost', 'slip', 'steal', 'fresh', 'swap', 'slip', 'boost', 'chaos'];
  function makeBoard(length, events) {
    const spaces = new Array(length + 1).fill('plain');
    spaces[0] = 'start';
    spaces[length] = 'finish';
    if (events) {
      const order = shuffle(SPACE_TYPES.slice());
      let k = 0;
      for (let i = 2; i <= length - 2; i += 3) spaces[i] = order[k++ % order.length];
    }
    return { length, spaces };
  }
  // Points for each place, given how many answers there were.
  function placePoints(n) {
    const k = Math.min(3, n);
    return Array.from({ length: k }, (_, i) => k - i);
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
        board: null,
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
      g.s.settings = Object.assign({}, DEFAULT_SETTINGS, g.s.settings);
      if (g.s.revealed == null) g.s.revealed = g.s.judgeOrder.length;
      g.s.personalUsed = g.s.personalUsed || [];
      g.s.sittingOut = g.s.sittingOut || {};
      g.s.custom = g.s.custom || { white: [], black: [], pwhite: [], pblack: [] };
      if (g.s.vote === undefined) g.s.vote = null;
      g.deck.pwhite = g.deck.pwhite || [];
      g.deck.pblack = g.deck.pblack || [];
      for (const p of g.s.players) {
        p.stars = p.stars || 0;
        p.pos = p.pos || 0;
      }
      if (!g.s.board) g.s.board = makeBoard(g.target(), g.s.settings.boardEvents);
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
    // Number of spaces to the finish line
    target() {
      if (this.s.board && this.s.phase !== 'lobby') return this.s.board.length;
      const st = this.s.settings;
      return st.boardLength === 'auto' ? autoBoard(this.s.players.length) : st.boardLength;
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
    join(name, token) {
      name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 20);
      if (token) {
        const existing = this.s.players.find((p) => p.token === token);
        if (existing) {
          existing.connected = true;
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
          this._bump('{name} reconnected', { name: same.name });
          return { ok: true, player: same, rejoined: true };
        }
        return fail('That name is already taken in this game.');
      }
      const p = {
        id: uid(),
        token: token || uid(),
        name,
        score: 0,
        stars: 0,
        pos: 0,
        hand: [],
        won: [],
        connected: true,
        joinedRound: this.s.round,
      };
      // Late joiners start level with whoever is in last place.
      if (this.s.phase !== 'lobby' && this.s.players.length) p.pos = Math.min(...this.s.players.map((x) => x.pos || 0));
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
      if (this.s.vote) delete this.s.vote.votes[id];
      this.s.players.splice(idx, 1);
      this._bump('{name} left the game', { name: p.name });

      if (this.s.phase === 'lobby' || this.s.phase === 'gameover') return { ok: true };

      if (wasCzar) {
        const next = this.s.players[idx % Math.max(1, this.s.players.length)];
        if (midRound) this._abortRound(next ? next.id : null, '{name} (the Card Czar) left — new round', { name: p.name });
        else this.s.czarId = next ? next.id : null;
      } else if (this.s.phase === 'playing') {
        this._checkAllIn();
      } else if (this.s.phase === 'judging' && this.s.judgeOrder.length === 0) {
        this._abortRound(this._nextCzarId(), 'No answers left — new round');
      } else if (this.s.phase === 'reveal') {
        this._checkVotesIn();
      }
      return { ok: true };
    }

    // ---------- settings / setup ----------
    updateSettings(byId, patch) {
      if (!this.isHost(byId)) return fail('Only the host can change settings.');
      const st = this.s.settings;
      const inLobby = this.s.phase === 'lobby' || this.s.phase === 'gameover';
      let rebuild = false;
      if (patch.boardLength != null && inLobby) {
        if (patch.boardLength === 'auto') st.boardLength = 'auto';
        else {
          const n = parseInt(patch.boardLength, 10);
          if (n >= 5 && n <= 60) st.boardLength = n;
        }
      }
      if (patch.boardEvents != null && inLobby) st.boardEvents = !!patch.boardEvents;
      if (patch.reboot != null) st.reboot = !!patch.reboot;
      if (patch.revealOneByOne != null) st.revealOneByOne = !!patch.revealOneByOne;
      if (patch.personal != null && PERSONAL_RATES[patch.personal]) st.personal = patch.personal;
      if (patch.vote != null) {
        const n = parseInt(patch.vote, 10);
        if (n >= 0 && n <= 120) st.vote = n;
      }
      if (patch.votePoint != null) st.votePoint = !!patch.votePoint;
      if (patch.sounds != null && ['auto', 'all', 'off'].includes(patch.sounds)) st.sounds = patch.sounds;
      // These change which cards are in the deck, so only between games.
      if (inLobby) {
        if (patch.level != null) {
          const n = parseInt(patch.level, 10);
          if (n >= 1 && n <= 4 && n !== st.level) (st.level = n), (rebuild = true);
        }
        if (patch.lang != null && this.src[patch.lang] && patch.lang !== st.lang) (st.lang = patch.lang), (rebuild = true);
        if (patch.multi != null && !!patch.multi !== st.multi) (st.multi = !!patch.multi), (rebuild = true);
      }
      if (rebuild) this._rebuild();
      this._bump();
      return { ok: true };
    }

    addCustomCards(byId, whiteList, blackList) {
      if (!this.isHost(byId)) return fail('Only the host can add cards.');
      const c = this.s.custom;
      let w = 0;
      let b = 0;
      const haveW = new Set(this.deck.white.concat(c.white, c.pwhite).map((x) => x.toLowerCase()));
      for (const raw of whiteList || []) {
        const t = String(raw).trim();
        if (!t || haveW.has(t.toLowerCase())) continue;
        haveW.add(t.toLowerCase());
        w++;
        if (isTemplate(t)) {
          c.pwhite.push(t);
          this.deck.pwhite.push(t);
          continue;
        }
        c.white.push(t);
        this.deck.white.push(t);
        const i = this.deck.white.length - 1;
        this.s.whiteDeck.splice(Math.floor(Math.random() * (this.s.whiteDeck.length + 1)), 0, i);
      }
      const haveB = new Set(this.deck.black.map((x) => x.text.toLowerCase()).concat(c.black.map((x) => String(x).toLowerCase())));
      for (const raw of blackList || []) {
        const o = makeBlack(raw);
        if (!o || haveB.has(o.text.toLowerCase())) continue;
        haveB.add(o.text.toLowerCase());
        b++;
        if (isTemplate(o.text)) {
          c.pblack.push(o.text);
          this.deck.pblack.push(o);
          continue;
        }
        c.black.push(o.text);
        this.deck.black.push(o);
        const i = this.deck.black.length - 1;
        this.s.blackDeck.splice(Math.floor(Math.random() * (this.s.blackDeck.length + 1)), 0, i);
      }
      if (w || b) this._bump('Host added {w} white and {b} black custom cards', { w, b });
      else this._bump();
      return { ok: true, white: w, black: b };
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
        p.pos = 0;
        p.won = [];
        p.hand = [];
      }
      const st = this.s.settings;
      this.s.board = makeBoard(st.boardLength === 'auto' ? autoBoard(this.s.players.length) : st.boardLength, st.boardEvents);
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
      else this._bump('Round {n} — {name} is the Card Czar', { n: this.s.round, name: czar ? czar.name : '?' });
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
      if (byId === this.s.czarId) return fail("The Card Czar doesn't play this round.");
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

    // Sit out this round: throw away your whole hand and get 10 new cards.
    sitOut(byId) {
      const pl = this.player(byId);
      if (!pl) return fail('Unknown player.');
      if (this.s.phase !== 'playing') return fail('You can only do that while cards are being played.');
      if (byId === this.s.czarId) return fail("The Card Czar doesn't play this round.");
      if (this.s.submissions[byId]) return fail('You already played this round.');
      if (this.s.sittingOut[byId]) return fail("You're sitting out this round.");
      this.s.sittingOut[byId] = true;
      // Draw the new hand first, so none of the old cards can come straight back.
      const old = pl.hand;
      pl.hand = [];
      this._dealTo(pl, this._targetHand(pl));
      this.s.whiteDiscard.push(...old);
      this._bump('{name} is sitting out this round for a new hand', { name: pl.name });
      this._checkAllIn();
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
      if (this.s.revealed) this._bump('All answers are in — the Card Czar is choosing');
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
      if (!this.canJudge(byId)) return fail('Only the Card Czar reveals answers.');
      if (this.s.revealed >= this.s.judgeOrder.length) return fail('All answers are already showing.');
      this.s.revealed++;
      this._bump();
      return { ok: true };
    }

    // How many places the Czar has to award this round
    places() {
      return Math.min(3, this.s.judgeOrder.length);
    }

    // slots: answer positions in order of place, e.g. [2, 0, 1] = answer 2 is 1st, answer 0 is 2nd...
    pick(byId, slots, now) {
      now = now || Date.now();
      if (this.s.phase !== 'judging') return fail('Not judging right now.');
      if (!this.canJudge(byId)) return fail('Only the Card Czar picks the winner.');
      if (this.s.revealed < this.s.judgeOrder.length) return fail('Reveal every answer before picking.');
      if (!Array.isArray(slots)) slots = [slots];
      const need = this.places();
      if (slots.length !== need) return fail('Pick a 1st, 2nd and 3rd place.', { n: need });
      if (new Set(slots).size !== slots.length) return fail('Invalid pick.');
      const ranked = slots.map((i) => this.s.judgeOrder[i]);
      if (ranked.some((pid) => !pid || !this.player(pid))) return fail('Invalid pick.');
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
          cards: this.s.submissions[pid],
          winner: pid === winnerId,
          place: place || 0,
          points: place ? pts[place - 1] : 0,
        };
      });
      entries.sort((a, b) => (a.place || 9) - (b.place || 9));
      this.s.result = { winnerId, winnerName: w.name, black: this.s.black, entries, crowd: null, moves: [] };
      for (const pid of Object.keys(this.s.submissions)) this.s.whiteDiscard.push(...this.s.submissions[pid]);
      this.s.submissions = {};
      // Move pieces: 1st place first, so the best answer crosses the finish first.
      let finisher = null;
      ranked.forEach((pid, i) => {
        const pl = this.player(pid);
        pl.score += pts[i];
        if (finisher) return; // game's over — nobody else moves
        finisher = this._move(pl, pts[i], this.s.result.moves);
      });
      if (finisher) {
        this.s.winnerId = finisher.id;
        this.s.phase = 'gameover';
        this._bump('{name} reached the finish and wins the game!', { name: finisher.name });
        return { ok: true };
      }
      this.s.phase = 'reveal';
      const st = this.s.settings;
      if (st.vote > 0 && entries.length >= 2) {
        this.s.vote = { open: true, endsAt: now + st.vote * 1000, votes: {}, nextAt: null };
        this._bump('{name} wins the round — now vote for the crowd favorite!', { name: w.name });
      } else {
        this._bump('{name} wins the round', { name: w.name });
      }
      return { ok: true };
    }

    // ---------- developer tools ----------
    // Move a piece by hand (landing on a special space still triggers it).
    devMove(id, steps) {
      const pl = this.player(id);
      if (!pl || !this.s.board || this.s.phase === 'lobby' || this.s.phase === 'gameover') return fail('Game not running.');
      const log = [];
      const f = this._move(pl, steps, log);
      if (f) {
        this.s.winnerId = f.id;
        this.s.phase = 'gameover';
        this.s.vote = null;
        this._bump('{name} reached the finish and wins the game!', { name: f.name });
      } else {
        const ev = log.find((m) => m.type !== 'move');
        this._bump(ev ? '{name} landed on a special space' : '{name} moved', { name: pl.name });
      }
      return { ok: true, log };
    }

    // ---------- the board ----------
    // Move a player forward (or back). Returns the player if they reached the finish.
    _move(pl, steps, log) {
      const L = this.s.board.length;
      const from = pl.pos;
      pl.pos = Math.max(0, Math.min(L, pl.pos + steps));
      log.push({ id: pl.id, name: pl.name, type: 'move', n: steps, from, to: pl.pos });
      if (pl.pos >= L) return pl;
      if (steps <= 0) return null;
      return this._landOn(pl, log);
    }

    // Special spaces. They only trigger once per landing (no chain reactions).
    _landOn(pl, log) {
      const L = this.s.board.length;
      const type = this.s.board.spaces[pl.pos];
      const others = this.s.players.filter((x) => x.id !== pl.id);
      const note = (extra) => log.push(Object.assign({ id: pl.id, name: pl.name, type, space: pl.pos }, extra));
      switch (type) {
        case 'boost': {
          const from = pl.pos;
          pl.pos = Math.min(L, pl.pos + 2);
          note({ from, to: pl.pos });
          return pl.pos >= L ? pl : null;
        }
        case 'slip': {
          const from = pl.pos;
          pl.pos = Math.max(0, pl.pos - 2);
          note({ from, to: pl.pos });
          return null;
        }
        case 'steal': {
          const leader = others.slice().sort((a, b) => b.pos - a.pos)[0];
          if (!leader || leader.pos <= pl.pos) {
            note({ none: true });
            return null;
          }
          leader.pos -= 1;
          const from = pl.pos;
          pl.pos += 1;
          note({ from, to: pl.pos, other: leader.name, otherId: leader.id, otherTo: leader.pos });
          return pl.pos >= L ? pl : null;
        }
        case 'swap': {
          const ahead = others.filter((x) => x.pos > pl.pos).sort((a, b) => a.pos - b.pos)[0];
          if (!ahead) {
            note({ none: true });
            return null;
          }
          const from = pl.pos;
          [pl.pos, ahead.pos] = [ahead.pos, pl.pos];
          note({ from, to: pl.pos, other: ahead.name, otherId: ahead.id, otherTo: ahead.pos });
          return null;
        }
        case 'chaos': {
          const hit = others.filter((x) => x.pos > pl.pos);
          for (const x of hit) x.pos = Math.max(0, x.pos - 1);
          note({ hit: hit.map((x) => x.name) });
          return null;
        }
        case 'fresh': {
          const old = pl.hand;
          pl.hand = [];
          this._dealTo(pl, this.s.settings.handSize);
          this.s.whiteDiscard.push(...old);
          note({});
          return null;
        }
      }
      return null;
    }

    // ---------- crowd vote ----------
    castVote(byId, targetId) {
      const v = this.s.vote;
      if (this.s.phase !== 'reveal' || !v || !v.open) return fail('Voting is closed.');
      const pl = this.player(byId);
      if (!pl) return fail('Unknown player.');
      if (byId === targetId) return fail("You can't vote for yourself.");
      if (!this.s.result.entries.some((e) => e.playerId === targetId)) return fail('Invalid vote.');
      v.votes[byId] = targetId;
      this._bump();
      this._checkVotesIn();
      return { ok: true };
    }
    _voters() {
      return this.s.players.filter((pl) => pl.connected);
    }
    _checkVotesIn() {
      const v = this.s.vote;
      if (!v || !v.open) return;
      const voters = this._voters();
      if (voters.length && voters.every((pl) => v.votes[pl.id])) this._closeVote();
    }
    _closeVote(now) {
      now = now || Date.now();
      const v = this.s.vote;
      if (!v || !v.open) return;
      v.open = false;
      const counts = {};
      for (const t of Object.values(v.votes)) counts[t] = (counts[t] || 0) + 1;
      const max = Math.max(0, ...Object.values(counts));
      const winners = max > 0 ? Object.keys(counts).filter((k) => counts[k] === max) : [];
      this.s.result.crowd = { counts, winners: winners.map((id) => ({ id, name: (this.player(id) || { name: '?' }).name })), max };
      let gameWinner = null;
      this.s.result.crowdMoves = [];
      for (const id of winners) {
        const pl = this.player(id);
        if (!pl) continue;
        pl.stars = (pl.stars || 0) + 1;
        if (this.s.settings.votePoint) {
          pl.score++;
          if (!gameWinner) gameWinner = this._move(pl, 1, this.s.result.crowdMoves);
        }
      }
      v.nextAt = now + 8000;
      if (gameWinner) {
        this.s.winnerId = gameWinner.id;
        this.s.phase = 'gameover';
        this.s.vote = null;
        this._bump('{name} reached the finish and wins the game!', { name: gameWinner.name });
        return;
      }
      if (winners.length) this._bump('Crowd favorite: {names}', { names: this.s.result.crowd.winners.map((x) => x.name).join(' & ') });
      else this._bump('Nobody voted this time');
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
      if (this.s.phase !== 'reveal' || !v) return false;
      if (v.open && now >= v.endsAt) {
        this._closeVote(now);
        return true;
      }
      if (!v.open && v.nextAt && now >= v.nextAt) {
        this._advance();
        return true;
      }
      return false;
    }

    _advance() {
      this.s.czarId = this._nextCzarId();
      this._startRound();
    }

    nextRound(byId) {
      if (this.s.phase !== 'reveal') return fail('Not between rounds.');
      if (byId !== this.s.czarId && !this.isHost(byId)) return fail('The Card Czar or host starts the next round.');
      if (this.s.vote && this.s.vote.open) {
        this._closeVote();
        if (this.s.phase !== 'reveal') return { ok: true };
      }
      this._advance();
      return { ok: true };
    }

    skipRound(byId) {
      if (!this.isHost(byId)) return fail('Only the host can skip.');
      if (this.s.phase !== 'playing' && this.s.phase !== 'judging') return fail('Nothing to skip.');
      this._abortRound(this._nextCzarId(), 'Round skipped — next Card Czar');
      return { ok: true };
    }

    redrawBlack(byId) {
      if (this.s.phase !== 'playing') return fail('Too late.');
      if (byId !== this.s.czarId && !this.isHost(byId)) return fail('Only the Card Czar can do that.');
      if (Object.keys(this.s.submissions).length) return fail('Someone already played a card.');
      const out = Object.assign({}, this.s.sittingOut);
      this.s.blackDiscard.push(this.s.black);
      this.s.black = null;
      this.s.round--;
      this._startRound('New black card drawn');
      this.s.sittingOut = out;
      return { ok: true };
    }

    reboot(byId) {
      if (!this.s.settings.reboot) return fail('Rebooting is turned off.');
      const pl = this.player(byId);
      if (!pl) return fail('Unknown player.');
      if (pl.pos < 1) return fail('You need at least 1 point to reboot.');
      if (this.s.phase === 'judging') return fail('Wait until the czar has picked.');
      if (this.s.phase === 'lobby' || this.s.phase === 'gameover') return fail('Game not running.');
      pl.pos--;
      pl.won.pop();
      this.s.whiteDiscard.push(...pl.hand);
      pl.hand = [];
      this._dealTo(pl, this._targetHand(pl));
      this._bump('{name} traded a point to reboot the universe', { name: pl.name });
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
      const top = this.s.players.slice().sort((a, b) => b.pos - a.pos || b.score - a.score)[0];
      this.s.winnerId = top && top.pos > 0 ? top.id : null;
      this.s.phase = 'gameover';
      this.s.result = null;
      this.s.vote = null;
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
      const result = s.result
        ? {
            winnerId: s.result.winnerId,
            winnerName: s.result.winnerName,
            black: this.deck.black[s.result.black],
            entries: s.result.entries.map((e) => ({
              playerId: e.playerId,
              name: e.name,
              cards: whiteText(e.cards),
              winner: e.winner,
              place: e.place || (e.winner ? 1 : 0),
              points: e.points != null ? e.points : e.winner ? 1 : 0,
            })),
            crowd: s.result.crowd,
            moves: s.result.moves || [],
            crowdMoves: s.result.crowdMoves || [],
          }
        : null;
      return {
        v: s.version,
        phase: s.phase,
        round: s.round,
        hostId: s.hostId,
        czarId: s.czarId,
        settings: s.settings,
        target: this.target(),
        board: s.board && s.phase !== 'lobby' ? s.board : null,
        places: s.phase === 'judging' ? this.places() : 0,
        placePoints: s.phase === 'judging' ? placePoints(s.judgeOrder.length) : null,
        langs: Object.keys(this.src).map((k) => ({ id: k, name: this.src[k].name || k })),
        black,
        event: s.event,
        deck: { white: this.deck.white.length, black: this.deck.black.length },
        players: s.players.map((p) => ({
          id: p.id,
          name: p.name,
          score: p.score,
          pos: p.pos || 0,
          stars: p.stars || 0,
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
        vote:
          v && s.phase === 'reveal'
            ? {
                open: v.open,
                remaining: v.open ? Math.max(0, v.endsAt - now) : 0,
                nextIn: !v.open && v.nextAt ? Math.max(0, v.nextAt - now) : 0,
                voted: Object.keys(v.votes).length,
                voters: this._voters().length,
                myVote: me ? v.votes[me.id] || null : null,
              }
            : null,
        result,
        winner: s.phase === 'gameover' && s.winnerId ? (this.player(s.winnerId) || {}).name : null,
        me: me
          ? {
              id: me.id,
              name: me.name,
              score: me.score,
              pos: me.pos || 0,
              stars: me.stars || 0,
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

  const api = { Game, normalizeDeck, buildDeck, autoTarget, autoBoard, makeBoard, placePoints, shuffle, uid, DEFAULT_SETTINGS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Engine = api;
})(typeof self !== 'undefined' ? self : this);
