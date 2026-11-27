/*
 * Game engine — all the rules live here.
 * Runs inside the HOST's browser (the host is the source of truth).
 * Pure logic, no networking or DOM, so it can be tested in Node too.
 *
 * Standard rules implemented:
 *  - Everyone holds 10 white cards.
 *  - The Card Czar rotates every round and does not play.
 *  - Czar reveals a black card; everyone else plays the number of white cards it asks for
 *    ("Pick 2" cards are played in order).
 *  - "Draw 2, Pick 3" cards: every non-czar player draws 2 extra cards before playing.
 *  - Czar sees the answers anonymously and picks a favorite; that player wins the black card (1 point).
 *  - Hands are refilled to 10 after every round.
 *  - First to N points wins (default 7, host can change it).
 * Official optional house rule:
 *  - "Rebooting the Universe": trade in 1 point to discard your hand and draw a fresh one.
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
    const text = String(o.text || '').trim();
    if (!text) return null;
    const pick = Math.min(3, Math.max(1, o.pick || countBlanks(text) || 1));
    const draw = o.draw != null ? o.draw : pick >= 3 ? 2 : 0;
    return { text, pick, draw };
  }

  function normalizeDeck(deck) {
    const white = [];
    const seenW = new Set();
    for (const w of deck.white || []) {
      const t = String(w).trim();
      const k = t.toLowerCase();
      if (!t || seenW.has(k)) continue;
      seenW.add(k);
      white.push(t);
    }
    const black = [];
    const seenB = new Set();
    for (const b of deck.black || []) {
      const o = makeBlack(b);
      if (!o) continue;
      const k = o.text.toLowerCase();
      if (seenB.has(k)) continue;
      seenB.add(k);
      black.push(o);
    }
    // Personal templates use {name} (and optionally {name2}) for players' names.
    const pwhite = [...new Set((deck.personalWhite || []).map((t) => String(t).trim()).filter(Boolean))];
    const pblack = (deck.personalBlack || []).map(makeBlack).filter(Boolean);
    return { white, black, pwhite, pblack };
  }

  const isTemplate = (t) => /\{name2?\}/.test(t);

  // How often a freshly drawn card is a personalized one: [white, black]
  const PERSONAL_RATES = { off: [0, 0], some: [0.1, 0.2], lots: [0.25, 0.4] };

  const DEFAULT_SETTINGS = { pointsToWin: 7, handSize: 10, reboot: true, revealOneByOne: true, personal: 'some' };

  class Game {
    constructor(deck) {
      this.deck = normalizeDeck(deck);
      this.s = {
        phase: 'lobby', // lobby | playing | judging | reveal | gameover
        players: [],
        hostId: null,
        czarId: null,
        round: 0,
        black: null,
        submissions: {},
        judgeOrder: [],
        revealed: 0,
        hostIsDisplay: false,
        personalUsed: [],
        result: null,
        winnerId: null,
        settings: Object.assign({}, DEFAULT_SETTINGS),
        whiteDeck: [],
        whiteDiscard: [],
        blackDeck: [],
        blackDiscard: [],
        event: null,
        version: 0,
      };
      this._resetDecks();
    }

    // ---------- persistence ----------
    toJSON() {
      return { deck: this.deck, s: this.s };
    }
    static fromJSON(data) {
      const g = new Game({ white: [], black: [] });
      g.deck = data.deck;
      g.s = data.s;
      g.s.settings = Object.assign({}, DEFAULT_SETTINGS, g.s.settings);
      if (g.s.revealed == null) g.s.revealed = g.s.judgeOrder.length;
      if (!g.s.personalUsed) g.s.personalUsed = [];
      if (!g.deck.pwhite) g.deck.pwhite = [];
      if (!g.deck.pblack) g.deck.pblack = [];
      return g;
    }

    // ---------- helpers ----------
    _bump(event) {
      this.s.version++;
      if (event) this.s.event = { text: event, at: Date.now() };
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
      const extra = this.s.phase === 'playing' && b && p.id !== this.s.czarId ? b.draw : 0;
      return this.s.settings.handSize + extra;
    }
    _eligible() {
      return this.s.players.filter((p) => p.id !== this.s.czarId);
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
      if (!name) return { ok: false, error: 'Please enter a name.' };
      const same = this.s.players.find((p) => p.name.toLowerCase() === name.toLowerCase());
      if (same) {
        if (!same.connected) {
          // Lost their phone/browser storage — let them reclaim their seat by name.
          same.connected = true;
          if (token) same.token = token;
          this._bump(`${same.name} reconnected`);
          return { ok: true, player: same, rejoined: true };
        }
        return { ok: false, error: 'That name is already taken in this game.' };
      }
      const p = {
        id: uid(),
        token: token || uid(),
        name,
        score: 0,
        hand: [],
        won: [],
        connected: true,
        joinedRound: this.s.round,
      };
      this.s.players.push(p);
      if (!this.s.hostId) this.s.hostId = p.id;
      if (this.s.phase !== 'lobby') this._dealTo(p, this._targetHand(p));
      this._bump(this.s.phase === 'lobby' ? null : `${name} joined the game`);
      return { ok: true, player: p };
    }

    setConnected(id, connected) {
      const p = this.player(id);
      if (!p || p.connected === connected) return;
      p.connected = connected;
      this._bump();
    }

    remove(byId, id) {
      if (byId !== id && !this.isHost(byId)) return { ok: false, error: 'Only the host can remove players.' };
      if (id === this.s.hostId) return { ok: false, error: "The host can't be removed." };
      const idx = this.s.players.findIndex((p) => p.id === id);
      if (idx < 0) return { ok: false, error: 'No such player.' };
      const p = this.s.players[idx];
      const wasCzar = id === this.s.czarId;
      const midRound = this.s.phase === 'playing' || this.s.phase === 'judging';

      // their cards go to the discard pile
      this.s.whiteDiscard.push(...p.hand);
      if (this.s.submissions[id]) {
        this.s.whiteDiscard.push(...this.s.submissions[id]);
        delete this.s.submissions[id];
        const slot = this.s.judgeOrder.indexOf(id);
        if (slot >= 0 && slot < this.s.revealed) this.s.revealed--;
        this.s.judgeOrder = this.s.judgeOrder.filter((x) => x !== id);
      }
      this.s.players.splice(idx, 1);
      this._bump(`${p.name} left the game`);

      if (this.s.phase === 'lobby' || this.s.phase === 'gameover') return { ok: true };

      if (wasCzar) {
        // Czar the player now sitting in the same seat (i.e. the next one in order)
        const next = this.s.players[idx % Math.max(1, this.s.players.length)];
        if (midRound) {
          this._abortRound(next ? next.id : null, `${p.name} (the Card Czar) left — new round`);
        } else {
          this.s.czarId = next ? next.id : null;
        }
      } else if (this.s.phase === 'playing') {
        this._checkAllIn();
      } else if (this.s.phase === 'judging' && this.s.judgeOrder.length === 0) {
        this._abortRound(this._nextCzarId(), 'No answers left — new round');
      }
      return { ok: true };
    }

    // ---------- settings / setup ----------
    updateSettings(byId, patch) {
      if (!this.isHost(byId)) return { ok: false, error: 'Only the host can change settings.' };
      const st = this.s.settings;
      if (patch.pointsToWin != null) {
        const n = parseInt(patch.pointsToWin, 10);
        if (n >= 1 && n <= 99) st.pointsToWin = n;
      }
      if (patch.reboot != null) st.reboot = !!patch.reboot;
      if (patch.revealOneByOne != null) st.revealOneByOne = !!patch.revealOneByOne;
      if (patch.personal != null && PERSONAL_RATES[patch.personal]) st.personal = patch.personal;
      this._bump();
      return { ok: true };
    }

    addCustomCards(byId, whiteList, blackList) {
      if (!this.isHost(byId)) return { ok: false, error: 'Only the host can add cards.' };
      let w = 0;
      let b = 0;
      const haveW = new Set(this.deck.white.map((x) => x.toLowerCase()));
      for (const raw of whiteList || []) {
        const t = String(raw).trim();
        if (!t || haveW.has(t.toLowerCase())) continue;
        haveW.add(t.toLowerCase());
        if (isTemplate(t)) {
          this.deck.pwhite.push(t);
          w++;
          continue;
        }
        this.deck.white.push(t);
        const i = this.deck.white.length - 1;
        this.s.whiteDeck.splice(Math.floor(Math.random() * (this.s.whiteDeck.length + 1)), 0, i);
        w++;
      }
      const haveB = new Set(this.deck.black.map((x) => x.text.toLowerCase()));
      for (const raw of blackList || []) {
        const o = makeBlack(raw);
        if (!o || haveB.has(o.text.toLowerCase())) continue;
        haveB.add(o.text.toLowerCase());
        if (isTemplate(o.text)) {
          this.deck.pblack.push(o);
          b++;
          continue;
        }
        this.deck.black.push(o);
        const i = this.deck.black.length - 1;
        this.s.blackDeck.splice(Math.floor(Math.random() * (this.s.blackDeck.length + 1)), 0, i);
        b++;
      }
      this._bump(w || b ? `Host added ${w} white and ${b} black custom cards` : null);
      return { ok: true, white: w, black: b };
    }

    // ---------- game flow ----------
    start(byId) {
      if (!this.isHost(byId)) return { ok: false, error: 'Only the host can start the game.' };
      if (this.s.phase !== 'lobby' && this.s.phase !== 'gameover')
        return { ok: false, error: 'Game already running.' };
      if (this.s.players.length < 3) return { ok: false, error: 'You need at least 3 players.' };
      this._resetDecks();
      for (const p of this.s.players) {
        p.score = 0;
        p.won = [];
        p.hand = [];
      }
      this.s.round = 0;
      this.s.winnerId = null;
      this.s.result = null;
      this.s.black = null;
      // "The person who most recently pooped begins as the Card Czar." We'll go random.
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

    _startRound(event) {
      this.s.round++;
      this.s.submissions = {};
      this.s.judgeOrder = [];
      this.s.result = null;
      this.s.black = this._drawBlack();
      this.s.phase = 'playing';
      if (this.s.black == null) {
        // ran out of black cards entirely (only possible with a tiny deck)
        this._endGame();
        return;
      }
      for (const p of this.s.players) {
        const target = this._targetHand(p);
        // A cancelled "Draw 2" round can leave extra cards behind — put hands back to normal size.
        while (p.hand.length > target) this.s.whiteDiscard.push(p.hand.splice(Math.floor(Math.random() * p.hand.length), 1)[0]);
        this._dealTo(p, target);
      }
      const czar = this.player(this.s.czarId);
      this._bump(event || `Round ${this.s.round} — ${czar ? czar.name : '?'} is the Card Czar`);
    }

    // Cancel the current round: answers go back to their owners, black card discarded.
    _returnSubmissions() {
      for (const pid of Object.keys(this.s.submissions)) {
        const p = this.player(pid);
        if (p) p.hand.push(...this.s.submissions[pid]);
        else this.s.whiteDiscard.push(...this.s.submissions[pid]);
      }
      this.s.submissions = {};
      this.s.judgeOrder = [];
      if (this.s.black != null) this.s.blackDiscard.push(this.s.black);
      this.s.black = null;
    }

    _abortRound(newCzarId, event) {
      this._returnSubmissions();
      this.s.czarId = newCzarId;
      if (!newCzarId) {
        this.s.phase = 'playing';
        this._bump(event);
        return;
      }
      this._startRound(event);
    }

    submit(byId, cardIds) {
      if (this.s.phase !== 'playing') return { ok: false, error: "It's not time to play cards." };
      if (byId === this.s.czarId) return { ok: false, error: "The Card Czar doesn't play this round." };
      const p = this.player(byId);
      if (!p) return { ok: false, error: 'Unknown player.' };
      if (this.s.submissions[byId]) return { ok: false, error: 'You already played this round.' };
      const b = this.blackCard();
      if (!Array.isArray(cardIds) || cardIds.length !== b.pick)
        return { ok: false, error: `Pick exactly ${b.pick} card${b.pick > 1 ? 's' : ''}.` };
      if (new Set(cardIds).size !== cardIds.length) return { ok: false, error: 'Duplicate card.' };
      for (const c of cardIds) if (!p.hand.includes(c)) return { ok: false, error: "That card isn't in your hand." };
      p.hand = p.hand.filter((c) => !cardIds.includes(c));
      this.s.submissions[byId] = cardIds.slice();
      this._bump();
      this._checkAllIn();
      return { ok: true };
    }

    // Take back a played card (before the czar starts judging).
    retract(byId) {
      if (this.s.phase !== 'playing') return { ok: false, error: 'Too late to change your answer.' };
      const sub = this.s.submissions[byId];
      const p = this.player(byId);
      if (!sub || !p) return { ok: false, error: 'Nothing to take back.' };
      p.hand.push(...sub);
      delete this.s.submissions[byId];
      this._bump();
      return { ok: true };
    }

    _checkAllIn() {
      if (this.s.phase !== 'playing') return;
      const el = this._eligible();
      if (el.length && el.every((p) => this.s.submissions[p.id])) this._toJudging();
    }

    _toJudging() {
      this.s.judgeOrder = shuffle(Object.keys(this.s.submissions));
      this.s.revealed = this.s.settings.revealOneByOne ? 0 : this.s.judgeOrder.length;
      this.s.phase = 'judging';
      this._bump(this.s.revealed ? 'All answers are in — the Card Czar is choosing' : 'All answers are in — time to reveal them');
    }

    // Host override: stop waiting on slow/asleep players.
    forceJudging(byId) {
      if (!this.isHost(byId)) return { ok: false, error: 'Only the host can do that.' };
      if (this.s.phase !== 'playing') return { ok: false, error: 'Not in the playing phase.' };
      if (!Object.keys(this.s.submissions).length) return { ok: false, error: 'Nobody has played a card yet.' };
      this._toJudging();
      return { ok: true };
    }

    // Czar judges. If the czar's phone is offline, the host (or TV host) can step in.
    canJudge(byId) {
      if (byId === this.s.czarId) return true;
      const czar = this.player(this.s.czarId);
      return !!(czar && !czar.connected && this.isHost(byId));
    }

    revealNext(byId) {
      if (this.s.phase !== 'judging') return { ok: false, error: 'Not judging right now.' };
      if (!this.canJudge(byId)) return { ok: false, error: 'Only the Card Czar reveals answers.' };
      if (this.s.revealed >= this.s.judgeOrder.length) return { ok: false, error: 'All answers are already showing.' };
      this.s.revealed++;
      this._bump();
      return { ok: true };
    }

    pick(byId, slot) {
      if (this.s.phase !== 'judging') return { ok: false, error: 'Not judging right now.' };
      if (!this.canJudge(byId)) return { ok: false, error: 'Only the Card Czar picks the winner.' };
      if (this.s.revealed < this.s.judgeOrder.length)
        return { ok: false, error: 'Reveal every answer before picking.' };
      const winnerId = this.s.judgeOrder[slot];
      const w = this.player(winnerId);
      if (!w) return { ok: false, error: 'Invalid pick.' };
      w.score++;
      w.won.push(this.s.black);
      const entries = this.s.judgeOrder.map((pid) => ({
        playerId: pid,
        name: (this.player(pid) || { name: '?' }).name,
        cards: this.s.submissions[pid],
        winner: pid === winnerId,
      }));
      this.s.result = { winnerId, winnerName: w.name, black: this.s.black, entries };
      for (const pid of Object.keys(this.s.submissions)) this.s.whiteDiscard.push(...this.s.submissions[pid]);
      // the black card is "won" — it leaves the game until the next reshuffle/restart
      if (w.score >= this.s.settings.pointsToWin) {
        this.s.winnerId = winnerId;
        this.s.phase = 'gameover';
        this._bump(`${w.name} wins the game!`);
      } else {
        this.s.phase = 'reveal';
        this._bump(`${w.name} wins the round`);
      }
      return { ok: true };
    }

    nextRound(byId) {
      if (this.s.phase !== 'reveal') return { ok: false, error: 'Not between rounds.' };
      if (byId !== this.s.czarId && !this.isHost(byId))
        return { ok: false, error: 'The Card Czar or host starts the next round.' };
      this.s.czarId = this._nextCzarId();
      this._startRound();
      return { ok: true };
    }

    // Host escape hatch: czar fell asleep, bad card, etc.
    skipRound(byId) {
      if (!this.isHost(byId)) return { ok: false, error: 'Only the host can skip.' };
      if (this.s.phase !== 'playing' && this.s.phase !== 'judging') return { ok: false, error: 'Nothing to skip.' };
      this._abortRound(this._nextCzarId(), 'Round skipped — next Card Czar');
      return { ok: true };
    }

    // Czar can swap a black card they don't like before anyone plays.
    redrawBlack(byId) {
      if (this.s.phase !== 'playing') return { ok: false, error: 'Too late.' };
      if (byId !== this.s.czarId && !this.isHost(byId)) return { ok: false, error: 'Only the Card Czar can do that.' };
      if (Object.keys(this.s.submissions).length) return { ok: false, error: 'Someone already played a card.' };
      this.s.blackDiscard.push(this.s.black);
      this.s.black = null;
      this.s.round--;
      this._startRound('New black card drawn');
      // pick-3 extras from the old card stay in hands; that's fine
      return { ok: true };
    }

    reboot(byId) {
      if (!this.s.settings.reboot) return { ok: false, error: 'Rebooting is turned off.' };
      const p = this.player(byId);
      if (!p) return { ok: false, error: 'Unknown player.' };
      if (p.score < 1) return { ok: false, error: 'You need at least 1 point to reboot.' };
      if (this.s.phase === 'judging') return { ok: false, error: 'Wait until the czar has picked.' };
      if (this.s.phase === 'lobby' || this.s.phase === 'gameover') return { ok: false, error: 'Game not running.' };
      p.score--;
      if (p.won.length) this.s.blackDiscard.push(p.won.pop());
      this.s.whiteDiscard.push(...p.hand);
      p.hand = [];
      this._dealTo(p, this._targetHand(p));
      this._bump(`${p.name} traded a point to reboot the universe`);
      return { ok: true };
    }

    endGame(byId) {
      if (!this.isHost(byId)) return { ok: false, error: 'Only the host can end the game.' };
      if (this.s.phase === 'lobby') return { ok: false, error: 'Game not running.' };
      if (this.s.phase === 'playing' || this.s.phase === 'judging') this._returnSubmissions();
      this._endGame();
      return { ok: true };
    }

    _endGame() {
      const top = this.s.players.slice().sort((a, b) => b.score - a.score)[0];
      this.s.winnerId = top && top.score > 0 ? top.id : null;
      this.s.phase = 'gameover';
      this.s.result = null;
      this._bump('Game over');
    }

    // ---------- what each player is allowed to see ----------
    view(forId) {
      const s = this.s;
      const me = this.player(forId);
      const whiteText = (ids) => ids.map((i) => this.deck.white[i]);
      const black = this.blackCard();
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
            })),
          }
        : null;
      return {
        v: s.version,
        phase: s.phase,
        round: s.round,
        hostId: s.hostId,
        czarId: s.czarId,
        settings: s.settings,
        black,
        event: s.event,
        deck: { white: this.deck.white.length, black: this.deck.black.length },
        players: s.players.map((p) => ({
          id: p.id,
          name: p.name,
          score: p.score,
          connected: p.connected,
          submitted: !!s.submissions[p.id],
          isCzar: p.id === s.czarId,
          isHost: this.isHost(p.id),
        })),
        submittedCount: Object.keys(s.submissions).length,
        eligibleCount: this._eligible().length,
        answers:
          s.phase === 'judging'
            ? s.judgeOrder.map((pid, i) => (i < s.revealed ? whiteText(s.submissions[pid]) : null))
            : null,
        revealed: s.phase === 'judging' ? s.revealed : 0,
        hostIsDisplay: !!s.hostIsDisplay,
        result,
        winner: s.phase === 'gameover' && s.winnerId ? (this.player(s.winnerId) || {}).name : null,
        me: me
          ? {
              id: me.id,
              name: me.name,
              score: me.score,
              hand: me.hand.map((i) => ({ id: i, text: this.deck.white[i] })),
              played: s.submissions[me.id] ? whiteText(s.submissions[me.id]) : null,
              playedIds: s.submissions[me.id] || null,
              isCzar: me.id === s.czarId,
              isHost: this.isHost(me.id),
              canJudge: this.canJudge(me.id),
            }
          : null,
      };
    }
  }

  const api = { Game, normalizeDeck, shuffle, uid };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Engine = api;
})(typeof self !== 'undefined' ? self : this);
