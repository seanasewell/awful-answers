/*
 * App controller + UI.
 * One person "hosts" (their browser runs the game); everyone else joins with the link.
 * Text shown to people goes through t() so it can be translated (see i18n.js).
 */
(function () {
  'use strict';

  const GAME_NAME = 'Bad Company';
  const t = (k, p) => I18N.t(k, p);
  const msg = (m) => (m && typeof m === 'object' ? t(m.k, m.p) : t(String(m || '')));
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // In ?transport=local test mode each tab is its own player, so use per-tab storage.
  const store = (() => { try { return Net.isLocal ? sessionStorage : localStorage; } catch (e) { return null; } })();
  const LS = {
    get(k) { try { return JSON.parse(store.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { store.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { store.removeItem(k); } catch (e) {} },
  };

  // Emojis players can pick to show next to their name
  const EMOJIS = [
    '😈', '😎', '🤠', '🥸', '🤡', '👽', '👻', '💀', '🤖', '👹', '🤓', '🥳', '😏', '🙃', '😬', '🤪', '😵‍💫', '🫠', '🥴', '🤑',
    '🦄', '🐸', '🐷', '🐵', '🙈', '🦊', '🐼', '🐨', '🐯', '🦁', '🐮', '🐔', '🐧', '🦆', '🦉', '🐙', '🦑', '🦀', '🦖', '🦕',
    '🐊', '🐢', '🦩', '🦜', '🐶', '🐱', '🐍', '🦝', '🦥', '🦦', '🐐', '🦙', '🦔', '🐝', '🐞', '🦋', '🐌', '🦈', '🐳', '🐬',
    '🌮', '🍕', '🍔', '🌭', '🍟', '🥓', '🍩', '🧁', '🍦', '🌶️', '🥑', '🍍', '🍉', '🍒', '🧀', '🥨', '🍿', '🍺', '🍷', '🍸',
    '🔥', '💩', '⚡', '🌈', '⭐', '🌵', '🍄', '💎', '🎸', '🎺', '🥁', '🎮', '🎲', '🎯', '🏆', '👑', '🧠', '💅', '🦷', '👀',
    '🧢', '🕶️', '💋', '🎃', '🪩', '🧨', '🚀', '🛸', '🏴‍☠️', '🧻',
  ];
  const randomEmoji = () => EMOJIS[Math.floor(Math.random() * EMOJIS.length)];

  const A = {
    screen: 'home', // home | join | connecting | game
    mode: null, // host | client
    code: null,
    name: LS.get('aa-name') || '',
    emoji: LS.get('aa-emoji') || null, // everyone must pick one
    view: null,
    net: null,
    game: null,
    hostPid: null,
    status: '',
    selected: [],
    judgeSel: null,
    rank: [], // Czar's 1st/2nd/3rd picks (answer slots)
    lastEventAt: 0,
    sheet: null, // null | 'scores' | 'menu'
    error: '',
    fresh: false,
    display: false, // this screen is a TV display, not a player
    voteDeadline: 0,
    nextDeadline: 0,
  };

  // ---------------- utils ----------------
  function roomFromUrl() {
    const r = new URLSearchParams(location.search).get('room');
    return r ? r.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6) || null : null;
  }
  function setUrl(code) {
    const u = new URL(location.href);
    if (code) u.searchParams.set('room', code);
    else {
      u.searchParams.delete('room');
      u.searchParams.delete('tv');
    }
    history.replaceState(null, '', u.toString());
  }
  function shareUrl() {
    const u = new URL(location.href);
    u.search = '';
    u.hash = '';
    u.searchParams.set('room', A.code);
    const cur = new URLSearchParams(location.search);
    for (const k of ['transport', 'peerserver']) if (cur.get(k)) u.searchParams.set(k, cur.get(k));
    return u.toString();
  }
  function tvUrl() {
    return shareUrl() + '&tv=1';
  }
  function myHostId() {
    return A.hostPid || 'display';
  }
  function newCode() {
    const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    let c = '';
    for (let i = 0; i < 4; i++) c += L[Math.floor(Math.random() * L.length)];
    return c;
  }
  let toastT;
  function toast(text, kind) {
    const el = $('#toast');
    el.textContent = text;
    el.className = 'toast show ' + (kind || '');
    clearTimeout(toastT);
    toastT = setTimeout(() => (el.className = 'toast'), 3200);
  }
  function buzz(ms) {
    try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {}
  }
  let wakeLock = null;
  async function keepAwake() {
    try {
      if ('wakeLock' in navigator && !wakeLock && document.visibilityState === 'visible') {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => (wakeLock = null));
      }
    } catch (e) {}
  }

  // ---------------- HOST ----------------
  const H = { c2p: new Map(), p2c: new Map(), seen: new Map(), displays: new Set(), beat: null, tick: null };

  function createHost(name, display) {
    A.code = newCode();
    A.mode = 'host';
    A.fresh = true;
    A.display = !!display;
    A.game = new Engine.Game(window.DECKS);
    if (display) {
      A.game.setDisplayHost();
      A.hostPid = null;
      // The laptop/TV just runs the game; the person starting it isn't a player.
    } else {
      A.name = name;
      LS.set('aa-name', name);
      A.hostPid = A.game.join(name).player.id;
    }
    // Cards default to the host's language if we have a deck for it.
    if (window.DECKS[I18N.lang]) A.game.updateSettings(myHostId(), { lang: I18N.lang });
    setUrl(A.code);
    saveHost();
    startHostNet();
  }

  function resumeHost(hs) {
    A.mode = 'host';
    A.code = hs.code;
    A.hostPid = hs.hostPid || null;
    A.display = !!hs.display;
    A.game = Engine.Game.fromJSON(hs.game, window.DECKS);
    const me = A.game.player(A.hostPid);
    A.name = me ? me.name : '';
    for (const p of A.game.s.players) p.connected = p.id === A.hostPid || !!p.bot;
    A.fresh = false;
    startHostNet();
    toast(t('Game restored — players will reconnect automatically.'));
  }

  function saveHost() {
    if (A.mode !== 'host') return;
    LS.set('aa-host-' + A.code, { code: A.code, hostPid: A.hostPid, display: A.display, game: A.game.toJSON(), at: Date.now() });
  }

  function startHostNet() {
    A.screen = 'game';
    A.status = 'connecting';
    render();
    setView(hostView(A.hostPid));
    A.net = Net.host(A.code, {
      onStatus(st) {
        if (st === 'id-taken') {
          if (A.fresh && A.game.s.players.length <= (A.display ? 0 : 1)) {
            // super rare: someone else on the internet has this code. Pick another.
            A.net.close();
            LS.del('aa-host-' + A.code);
            A.code = newCode();
            setUrl(A.code);
            saveHost();
            startHostNet();
            return;
          }
          A.status = 'reclaiming';
          refresh();
          A.net.retry();
          return;
        }
        A.status = st;
        refresh();
      },
      onOpen(cid) { H.seen.set(cid, Date.now()); },
      onClose(cid) { hostDropConn(cid); },
      onMessage(cid, m) { hostOnMessage(cid, m); },
    });
    clearInterval(H.beat);
    H.beat = setInterval(() => {
      const now = Date.now();
      for (const [cid, ts] of H.seen) {
        if (now - ts > 20000) {
          A.net.drop(cid);
          hostDropConn(cid);
        }
      }
    }, 5000);
    // Timers: crowd vote countdown and auto next round.
    clearInterval(H.tick);
    H.tick = setInterval(() => {
      if (!A.game) return;
      let ch = A.game.tick(Date.now());
      if (DEV && Bots.auto && botStep(false)) ch = true;
      if (ch) changed();
    }, 400);
  }

  // The host adds what only it knows: whether a TV screen is watching.
  function hostView(pid) {
    const v = A.game.view(pid);
    v.hasTV = A.display || H.displays.size > 0;
    return v;
  }

  function hostDropConn(cid) {
    const wasDisplay = H.displays.delete(cid);
    const pid = H.c2p.get(cid);
    H.c2p.delete(cid);
    H.seen.delete(cid);
    if (pid && H.p2c.get(pid) === cid) {
      H.p2c.delete(pid);
      A.game.setConnected(pid, false);
      changed();
    } else if (wasDisplay) changed();
  }

  function hostOnMessage(cid, m) {
    if (!m || typeof m !== 'object') return;
    H.seen.set(cid, Date.now());
    if (m.t === 'ping') {
      A.net.send(cid, { t: 'pong' });
      return;
    }
    if (m.t === 'hello' && m.display) {
      H.displays.add(cid);
      A.net.send(cid, { t: 'welcome', display: true });
      changed();
      return;
    }
    if (m.t === 'hello') {
      const r = A.game.join(m.name, m.token, m.emoji);
      if (!r.ok) {
        A.net.send(cid, { t: 'error', error: r.error, fatal: true });
        return;
      }
      const pid = r.player.id;
      if (pid === A.hostPid) {
        A.net.send(cid, { t: 'error', error: { k: 'That name is already taken in this game.' }, fatal: true });
        return;
      }
      const old = H.p2c.get(pid);
      if (old && old !== cid) {
        H.c2p.delete(old);
        A.net.drop(old);
      }
      H.c2p.set(cid, pid);
      H.p2c.set(pid, cid);
      A.game.setConnected(pid, true);
      A.net.send(cid, { t: 'welcome', id: pid, token: r.player.token, name: r.player.name });
      changed();
      return;
    }
    const pid = H.c2p.get(cid);
    if (!pid) return;
    if (m.t === 'act') {
      const r = dispatch(pid, m.a, m.p || {});
      if (r && !r.ok) A.net.send(cid, { t: 'error', error: r.error });
      changed();
    }
  }

  function dispatch(pid, a, p) {
    const g = A.game;
    switch (a) {
      case 'start':
        if (A.pendingLang && (g.s.phase === 'lobby' || g.s.phase === 'gameover')) {
          g.updateSettings(pid, { lang: A.pendingLang });
          A.pendingLang = null;
        }
        return g.start(pid);
      case 'submit': return g.submit(pid, p.cards);
      case 'retract': return g.retract(pid);
      case 'pick': return g.pick(pid, p.slots != null ? p.slots : p.slot);
      case 'reveal': return g.revealNext(pid);
      case 'vote': return g.castVote(pid, p.slot);
      case 'closevote': return g.closeVote(pid);
      case 'next': return g.nextRound(pid);
      case 'swap': return g.swapHand(pid);
      case 'sitout': return g.sitOut(pid);
      case 'redraw': return g.redrawBlack(pid);
      case 'skip': return g.skipRound(pid);
      case 'force': return g.forceJudging(pid);
      case 'end': return g.endGame(pid);
      case 'settings': return g.updateSettings(pid, p);
      case 'kick':
      case 'leave': {
        const target = a === 'kick' ? p.id : pid;
        const r = g.remove(pid, target);
        if (r.ok) {
          const c = H.p2c.get(target);
          if (c) {
            if (a === 'kick') A.net.send(c, { t: 'kicked' });
            H.c2p.delete(c);
            H.p2c.delete(target);
            H.seen.delete(c);
            A.net.drop(c);
          }
        }
        return r;
      }
    }
    return { ok: false, error: { k: 'Unknown action.' } };
  }

  function changed() {
    if (A.mode !== 'host') return;
    saveHost();
    for (const [pid, cid] of H.p2c) A.net.send(cid, { t: 'state', view: hostView(pid) });
    if (H.displays.size) {
      const dv = hostView(null);
      for (const cid of H.displays) A.net.send(cid, { t: 'state', view: dv });
    }
    setView(hostView(A.hostPid));
  }

  function closeRoom() {
    for (const cid of [...H.p2c.values(), ...H.displays]) A.net.send(cid, { t: 'closed' });
    const net = A.net;
    setTimeout(() => net && net.close(), 400);
    clearInterval(H.beat);
    clearInterval(H.tick);
    H.c2p.clear();
    H.p2c.clear();
    H.seen.clear();
    H.displays.clear();
    LS.del('aa-host-' + A.code);
    A.net = null;
    resetToHome();
  }

  // ---------------- DEVELOPER TOOLS ----------------
  // Bots are fake players that live in the host's browser and play by themselves.
  // The 🛠 Dev button shows on the screen that starts the game.
  // TO REMOVE THE DEV TOOLS: change true to false on the next line.
  const DEV = true;
  const BOT_NAMES = ['Karen', 'Chad', 'Gary', 'Brenda', 'Doug', 'Tammy', 'Kevin', 'Linda', 'Todd', 'Deb', 'Rick', 'Crystal', 'Dwayne', 'Becky', 'Larry', 'Sheila', 'Bubba', 'Janet', 'Randy', 'Trish'];
  const SPEEDS = { slow: 2.5, normal: 1, fast: 0.35, instant: 0.03 };
  const Bots = { auto: true, speed: 'normal', open: false, wait: {}, seen: {}, moveId: '' };

  function addBots(n) {
    const g = A.game;
    for (let i = 0; i < n; i++) {
      const used = new Set(g.s.players.map((p) => p.name.toLowerCase()));
      let name = BOT_NAMES.find((x) => !used.has(x.toLowerCase())) || 'Bot ' + (g.s.players.length + 1);
      while (used.has(name.toLowerCase())) name += '2';
      const taken = new Set(g.s.players.map((p) => p.emoji));
      const free = EMOJIS.filter((e) => !taken.has(e));
      const r = g.join(name, null, free.length ? free[Math.floor(Math.random() * free.length)] : randomEmoji());
      if (r.ok) r.player.bot = true;
    }
    changed();
  }

  function removeBots() {
    for (const p of A.game.s.players.filter((x) => x.bot)) A.game.remove(myHostId(), p.id);
    changed();
  }

  // One pass over the bots. Each bot waits a moment at the start of every phase so people can follow along.
  function botStep(force) {
    const g = A.game;
    if (!g) return false;
    const s = g.s;
    const now = Date.now();
    const mult = SPEEDS[Bots.speed] || 1;
    let did = false;
    for (const p of s.players.filter((x) => x.bot)) {
      const key = s.phase + ':' + s.round + ':' + s.revealed + ':' + !!(s.vote && s.vote.open) + ':' + !!(s.show && s.show.done);
      if (!force && Bots.seen[p.id] !== key) {
        Bots.seen[p.id] = key;
        Bots.wait[p.id] = now + (700 + Math.random() * 1800) * mult;
        continue;
      }
      if (!force && now < (Bots.wait[p.id] || 0)) continue;
      if (s.phase === 'playing' && p.id !== s.czarId && !s.submissions[p.id] && !s.sittingOut[p.id]) {
        const b = g.blackCard();
        const hand = Engine.shuffle(p.hand.slice());
        if (hand.length >= b.pick && g.submit(p.id, hand.slice(0, b.pick)).ok) did = true;
      } else if (s.phase === 'judging' && p.id === s.czarId) {
        if (s.revealed < s.judgeOrder.length) g.revealNext(p.id);
        else if (!s.ranked) g.pick(p.id, Engine.shuffle([...s.judgeOrder.keys()]).slice(0, g.places()));
        did = true;
      } else if (s.phase === 'judging' && s.vote && s.vote.open && !s.vote.votes[p.id]) {
        const opts = [...s.judgeOrder.keys()].filter((i) => s.judgeOrder[i] !== p.id);
        if (opts.length) {
          g.castVote(p.id, opts[Math.floor(Math.random() * opts.length)]);
          did = true;
        }
      } else if (s.phase === 'reveal' && s.show && s.show.done && !s.show.finisherId && p.id === g._nextCzarId()) {
        if (Bots.wait['next:' + s.round] == null) Bots.wait['next:' + s.round] = now + 2500 * mult;
        else if (now >= Bots.wait['next:' + s.round]) {
          g.nextRound(p.id);
          did = true;
        }
      }
      if (did) Bots.wait[p.id] = now + (900 + Math.random() * 1500) * mult;
    }
    return did;
  }

  function devHTML() {
    if (!DEV || A.mode !== 'host' || A.screen !== 'game' || !A.game) return '';
    if (!Bots.open) return `<button class="devbtn" data-a="dev-toggle">&#128736; Dev</button>`;
    const ps = A.game.s.players;
    const speedOpts = Object.keys(SPEEDS)
      .map((k) => `<option value="${k}"${k === Bots.speed ? ' selected' : ''}>${k}</option>`)
      .join('');
    const moveOpts = ps.map((p) => `<option value="${p.id}"${p.id === Bots.moveId ? ' selected' : ''}>${esc(p.name)}${p.bot ? ' &#129302;' : ''}</option>`).join('');
    return `<div class="devpanel">
      <div class="devhead"><b>&#128736; Developer tools</b><button class="x" data-a="dev-toggle" aria-label="Close">&times;</button></div>
      <div class="devlbl">Bot players</div>
      <div class="devrow"><button class="btn small" data-a="dev-add" data-n="1">+1 bot</button><button class="btn small" data-a="dev-add" data-n="3">+3</button><button class="btn small" data-a="dev-add" data-n="8">+8</button><button class="btn small ghost" data-a="dev-remove">Remove bots</button></div>
      <label class="devchk"><input type="checkbox" data-dev="auto"${Bots.auto ? ' checked' : ''}> Bots play by themselves</label>
      <label class="devchk">Speed <select data-dev="speed">${speedOpts}</select></label>
      <div class="devrow"><button class="btn small" data-a="dev-step">Bots act now</button><button class="btn small" data-a="dev-closevote">End vote timer</button></div>
      <div class="devlbl">Give points</div>
      <div class="devrow"><select data-dev="moveId">${moveOpts}</select></div>
      <div class="devrow"><button class="btn small" data-a="dev-move" data-n="-1">&minus;1</button><button class="btn small" data-a="dev-move" data-n="1">+1</button><button class="btn small" data-a="dev-move" data-n="3">+3</button><button class="btn small" data-a="dev-move" data-n="99">Make them win</button></div>
      <div id="devstat" class="fine"></div>
    </div>`;
  }
  function devStat() {
    const g = A.game;
    if (!g) return '';
    const bots = g.s.players.filter((p) => p.bot).length;
    return `${g.s.players.length} players (${bots} bots) &middot; ${g.s.phase} &middot; round ${g.s.round}`;
  }

  // ---------------- CLIENT ----------------
  const C = { lastPong: 0, backoff: 1000, timer: null, ping: null };

  function startClient() {
    A.mode = 'client';
    A.screen = 'connecting';
    A.status = 'connecting';
    A.error = '';
    render();
    A.net = Net.client(A.code, {
      onStatus(st) {
        if (A.status !== 'no-host') A.status = st;
        refresh();
      },
      onUp() {
        A.status = 'online';
        C.backoff = 1000;
        C.lastPong = Date.now();
        if (A.display) {
          A.net.send({ t: 'hello', display: true });
        } else {
          const tok = LS.get('aa-token-' + A.code);
          A.net.send({ t: 'hello', name: A.name, emoji: A.emoji, token: tok && tok.token });
        }
        refresh();
      },
      onDown(reason) {
        A.status = reason === 'no-host' ? 'no-host' : 'reconnecting';
        refresh();
        clearTimeout(C.timer);
        C.timer = setTimeout(() => A.net && A.net.reconnect(), C.backoff);
        C.backoff = Math.min(C.backoff * 1.6, 8000);
      },
      onMessage: clientOnMessage,
    });
    clearInterval(C.ping);
    C.ping = setInterval(() => {
      if (!A.net || !A.net.isUp()) return;
      A.net.send({ t: 'ping' });
      if (Date.now() - C.lastPong > 20000) {
        C.lastPong = Date.now();
        A.status = 'reconnecting';
        refresh();
        A.net.reconnect();
      }
    }, 5000);
  }

  function clientOnMessage(m) {
    if (!m || typeof m !== 'object') return;
    C.lastPong = Date.now();
    switch (m.t) {
      case 'welcome':
        if (m.display) break;
        LS.set('aa-token-' + A.code, { token: m.token, name: m.name, at: Date.now() });
        A.name = m.name;
        LS.set('aa-name', m.name);
        break;
      case 'state':
        setView(m.view);
        break;
      case 'error':
        if (m.fatal) {
          stopClient();
          LS.del('aa-token-' + A.code);
          A.error = msg(m.error);
          if (m.error && m.error.k === 'That emoji is taken. Pick another one.') {
            A.emoji = null;
            LS.del('aa-emoji');
          }
          A.screen = 'join';
          render();
        } else toast(msg(m.error), 'err');
        break;
      case 'kicked':
        LS.del('aa-token-' + A.code);
        resetToHome(t('The host removed you from the game.'));
        break;
      case 'closed':
        LS.del('aa-token-' + A.code);
        resetToHome(t('The host closed the game.'));
        break;
    }
  }

  function stopClient() {
    clearInterval(C.ping);
    clearTimeout(C.timer);
    if (A.net) A.net.close();
    A.net = null;
  }

  function resetToHome(text) {
    if (A.mode === 'client') stopClient();
    else if (A.net) A.net.close();
    clearInterval(H.beat);
    clearInterval(H.tick);
    A.net = null;
    A.mode = null;
    A.view = null;
    A.game = null;
    A.code = null;
    A.sheet = null;
    A.selected = [];
    A.display = false;
    A.hostPid = null;
    A.screen = 'home';
    setUrl(null);
    render();
    if (text) toast(text);
  }

  // ---------------- confetti (game over) ----------------
  function confetti() {
    const colors = ['#ff5a5a', '#ffd24a', '#51cf66', '#4dabf7', '#cc5de8', '#ff922b', '#ffffff', '#f06595'];
    const box = document.createElement('div');
    box.className = 'confetti';
    for (let i = 0; i < 160; i++) {
      const c = document.createElement('i');
      const size = 6 + Math.random() * 8;
      c.style.left = Math.random() * 100 + 'vw';
      c.style.width = size + 'px';
      c.style.height = size * (0.4 + Math.random() * 0.8) + 'px';
      c.style.background = colors[i % colors.length];
      c.style.animationDuration = 2.8 + Math.random() * 2.6 + 's';
      c.style.animationDelay = Math.random() * 1.6 + 's';
      c.style.setProperty('--drift', (Math.random() * 30 - 15).toFixed(1) + 'vw');
      c.style.setProperty('--spin', (360 + Math.random() * 720).toFixed(0) + 'deg');
      if (Math.random() < 0.3) c.style.borderRadius = '50%';
      box.appendChild(c);
    }
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 7500);
  }

  // ---------------- shared ----------------
  function setView(v) {
    const prev = A.view;
    A.view = v;
    if (A.screen !== 'game') {
      A.screen = 'game';
      render();
    }
    if (!prev || prev.round !== v.round || prev.phase !== v.phase || (prev.answers || []).length !== (v.answers || []).length) {
      A.judgeSel = null;
      A.rank = [];
    }
    if (prev && prev.round !== v.round) A.selected = [];
    const ids = new Set((v.me ? v.me.hand : []).map((c) => c.id));
    A.selected = A.selected.filter((id) => ids.has(id));
    // countdowns are sent as "time left" so device clocks don't matter
    A.voteDeadline = v.vote && v.vote.open && v.vote.timed ? Date.now() + v.vote.remaining : 0;
    A.nextDeadline = 0;
    if (v.event && v.event.at !== A.lastEventAt) {
      if (A.lastEventAt && prev) toast(msg(v.event));
      A.lastEventAt = v.event.at;
    }
    if (prev && prev.phase !== 'gameover' && v.phase === 'gameover') confetti();
    if (prev && v.me && prev.phase !== v.phase) {
      if (v.phase === 'playing' && !v.me.isCzar) buzz(60);
      if (v.phase === 'judging' && v.me.isCzar) buzz([60, 80, 60]);
    }
    if (prev && v.me && v.vote && v.vote.open && !(prev.vote && prev.vote.open) && !v.me.isCzar) buzz(40);
    if (prev && v.me && !v.me.isCzar && v.vote && v.vote.timed && !(prev.vote && prev.vote.timed)) buzz([60, 40, 60]);
    if (prev && v.me && v.show && v.show.nextJudge && v.show.nextJudge.id === v.me.id && !(prev.show && prev.show.nextJudge)) buzz([60, 40, 60]);
    if (prev && v.show && (!prev.show || prev.show.shown !== v.show.shown)) {
      const last = v.show.items[v.show.items.length - 1];
      if (last && last.kind === 'place' && last.place === 1) buzz([80, 60, 160]);
    }
    refresh();
  }

  function act(a, p = {}) {
    if (A.mode === 'host') {
      const r = dispatch(myHostId(), a, p);
      if (r && !r.ok) toast(msg(r.error), 'err');
      changed();
      return r;
    }
    if (!A.net || !A.net.send({ t: 'act', a, p })) toast(t('Not connected — reconnecting…'), 'err');
    return null;
  }

  // ---------------- rendering helpers ----------------
  function trimP(s) {
    return s.replace(/\.$/, '');
  }

  function blackCardHTML(b, fills) {
    if (!b) return '';
    let i = 0;
    const hasBlank = /_/.test(b.text);
    let html = esc(b.text).replace(/_+/g, () => {
      const f = fills && fills[i++];
      return f ? `<span class="fill">${esc(trimP(f))}</span>` : '<span class="blank"></span>';
    });
    if (!hasBlank && fills && fills.length) html += fills.map((f) => `<span class="fill block">${esc(f)}</span>`).join('');
    const pick = b.pick > 1 ? `<span class="pick">${b.draw ? t('DRAW {n}', { n: b.draw }) + ' &middot; ' : ''}${t('PICK {n}', { n: b.pick })}</span>` : '';
    return `<div class="card black"><div class="txt">${html}</div><div class="foot"><span class="mark">${GAME_NAME}</span>${pick}</div></div>`;
  }

  function whiteCardHTML(c, opts = {}) {
    const order = opts.order ? `<span class="ord">${opts.order}</span>` : '';
    const tag = opts.button ? 'button' : 'div';
    const attrs = opts.button ? ` data-a="card" data-id="${c.id}"` : '';
    return `<${tag} class="card white${opts.order ? ' sel' : ''}${opts.dim ? ' dim' : ''}"${attrs}><span class="txt">${esc(
      c.text
    )}</span>${order}<span class="mark">${GAME_NAME}</span></${tag}>`;
  }

  function czar() {
    return A.view.players.find((p) => p.isCzar);
  }
  function host() {
    return A.view.players.find((p) => p.isHost);
  }
  function judgeFills(v, sel) {
    if (sel != null && v.answers[sel]) return v.answers[sel];
    // once every answer is out (voting time), don't spotlight any one of them
    if (v.revealed >= v.answers.length) return null;
    if (v.revealed > 0 && v.answers[v.revealed - 1]) return v.answers[v.revealed - 1];
    return null;
  }
  function winningCards(r) {
    const e = r.entries.find((x) => x.winner);
    return e ? e.cards : null;
  }
  function qrSVG(url) {
    try {
      const q = qrcode(0, 'M');
      q.addData(url);
      q.make();
      return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    } catch (e) {
      return '';
    }
  }
  function secs(deadline) {
    return Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  }
  // Countdown numbers are filled in by a timer so the rest of the page doesn't redraw every second.
  const cd = (which) => `<b class="cd" data-cd="${which}">${secs(which === 'vote' ? A.voteDeadline : A.nextDeadline)}</b>`;
  setInterval(() => {
    document.querySelectorAll('[data-cd]').forEach((el) => {
      el.textContent = secs(el.dataset.cd === 'vote' ? A.voteDeadline : A.nextDeadline);
    });
  }, 250);

  function langPicker() {
    return `<select class="langpick" data-uilang aria-label="Language">${I18N.langs
      .map((l) => `<option value="${l.id}"${l.id === I18N.lang ? ' selected' : ''}>${l.name}</option>`)
      .join('')}</select>`;
  }

  // ---------------- top-level render ----------------
  function render() {
    const app = $('#app');
    document.documentElement.lang = I18N.lang;
    if (A.screen === 'home') app.innerHTML = homeHTML();
    else if (A.screen === 'join') app.innerHTML = joinHTML();
    else if (A.screen === 'connecting') app.innerHTML = connectingHTML();
    else if (A.display)
      app.innerHTML = `<div id="banner"></div><div class="tv"><main class="tv-main"><div id="tvmain"></div><div id="tvctl"></div></main>
        <aside id="tvside" class="tv-side"></aside></div><div id="sheet"></div>`;
    else
      app.innerHTML = `<header id="top" class="top"></header><div id="banner"></div>
      <div class="layout"><main class="main"><section id="stage" class="stage"></section><section id="play" class="play"></section></main>
      <aside id="side" class="side"></aside></div><div id="sheet"></div>`;
    refresh();
    requestAnimationFrame(autosizeSelects);
    const n = $('#name');
    if (n && !n.value) n.focus();
  }

  function patch(id, html) {
    const el = document.getElementById(id);
    if (!el) return;
    if (el._h !== html) {
      el.innerHTML = html;
      el._h = html;
    }
  }

  // Size each dropdown to the option that's showing, instead of the longest option.
  let measureCtx = null;
  function autosizeSelects() {
    measureCtx = measureCtx || document.createElement('canvas').getContext('2d');
    document.querySelectorAll('select').forEach((el) => {
      if (el.closest('.devrow')) return; // dev panel dropdowns stay full width
      const cs = getComputedStyle(el);
      measureCtx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const opt = el.options[el.selectedIndex];
      const text = opt ? opt.text : '';
      const w =
        measureCtx.measureText(text).width +
        parseFloat(cs.paddingLeft) +
        parseFloat(cs.paddingRight) +
        parseFloat(cs.borderLeftWidth) +
        parseFloat(cs.borderRightWidth);
      el.style.width = Math.ceil(w + 2) + 'px';
    });
  }

  function refresh() {
    requestAnimationFrame(autosizeSelects);
    patch('dev', devHTML());
    patch('devstat', devStat());
    if (A.screen === 'connecting') return patch('connmsg', connMsg());
    if (A.screen !== 'game' || !A.view) return;
    document.body.classList.toggle('tvmode', A.display);
    if (A.display) {
      patch('banner', bannerHTML());
      patch('tvmain', tvMainHTML());
      patch('tvctl', tvCtlHTML());
      patch('tvside', tvSideHTML());
      patch('sheet', sheetHTML());
      return;
    }
    patch('top', topHTML());
    patch('banner', bannerHTML());
    patch('stage', stageHTML());
    patch('play', playHTML());
    patch('side', scoresHTML());
    patch('sheet', sheetHTML());
  }

  // ---------------- pre-game screens ----------------
  function logoHTML() {
    return `<div class="logo"><div class="card black big"><div class="txt">${GAME_NAME}.</div><div class="foot"><span class="mark">${t(
      'Good friends. Terrible answers.'
    )}</span></div></div></div>`;
  }

  function emojiPicker() {
    return `<label class="lbl">${t('Pick your emoji')}</label>
      <div class="emojis">${EMOJIS.map(
        (e) => `<button class="emo${e === A.emoji ? ' sel' : ''}" data-a="emoji" data-e="${e}" aria-label="${e}">${e}</button>`
      ).join('')}</div>`;
  }

  // A player's emoji + name, ready to drop into the page
  function who(p) {
    if (!p) return '?';
    return `${p.emoji ? `<span class="emo-in">${p.emoji}</span> ` : ''}${esc(p.name)}`;
  }
  function whoId(id, fallbackName) {
    const p = A.view && A.view.players.find((x) => x.id === id);
    return p ? who(p) : esc(fallbackName || '?');
  }

  function homeHTML() {
    return `<div class="welcome"><div class="langrow">${langPicker()}</div>${logoHTML()}
      <button class="btn primary wide" data-a="create-tv">${t('Start a new game')}</button>
    </div>`;
  }

  function joinHTML() {
    return `<div class="welcome"><div class="langrow">${langPicker()}</div>${logoHTML()}
      <div class="joining">${t('Joining game {code}', { code: `<b>${esc(A.code)}</b>` })}</div>
      ${A.error ? `<div class="err">${esc(A.error)}</div>` : ''}
      <label class="lbl">${t('Your name')}</label>
      <input id="name" class="inp" maxlength="20" autocomplete="nickname" placeholder="${t('e.g. Sam')}" value="${esc(A.name)}">
      ${emojiPicker()}
      <button class="btn primary wide" data-a="join">${t('Join game')}</button>
    </div>`;
  }

  function connectingHTML() {
    return `<div class="welcome">${logoHTML()}<div id="connmsg" class="connmsg"></div>
      <button class="btn ghost wide" data-a="home">${t('Cancel')}</button></div>`;
  }

  function connMsg() {
    if (A.status === 'no-host')
      return `<div class="spin"></div><p>${t("Can't find game {code} yet.", { code: `<b>${esc(A.code)}</b>` })}</p><p class="fine">${t(
        'Check the code, and make sure the host still has the game open. Retrying…'
      )}</p>`;
    return `<div class="spin"></div><p>${t('Connecting to game {code}…', { code: `<b>${esc(A.code)}</b>` })}</p>`;
  }

  // ---------------- in-game (phone) ----------------
  function topHTML() {
    const v = A.view;
    const me = v.me;
    return `<div class="brand">${GAME_NAME}</div>
      <div class="room">${t('Room')} <b>${esc(A.code)}</b></div>
      <div class="spacer"></div>
      ${me ? `<div class="mine"><span class="nm">${who(me)}</span><span class="pts">${t('{n} of {L} pts', { n: me.score, L: v.target })}</span></div>` : ''}
      <button class="btn small scoresbtn" data-a="sheet" data-s="scores">${t('Scores')}</button>
      <button class="btn small" data-a="sheet" data-s="menu" aria-label="${t('Menu')}">&#9776;</button>`;
  }

  function bannerHTML() {
    let b = '';
    if (A.mode === 'host') {
      if (A.status === 'reclaiming' || A.status === 'connecting') b = `<div class="banner">${t('Opening the room so players can connect…')}</div>`;
      else if (A.status === 'reconnecting' || A.status === 'error')
        b = `<div class="banner warn">${t('Lost connection to the internet matchmaker — retrying. Players already connected can keep playing.')}</div>`;
    } else if (A.status === 'no-host')
      b = `<div class="banner warn">${t("Can't reach the host. Make sure the host's game screen is still open. Retrying…")}</div>`;
    else if (A.status !== 'online') b = `<div class="banner warn">${t('Reconnecting…')}</div>`;
    return b;
  }

  function stageHTML() {
    const v = A.view;
    if (v.phase === 'lobby') return lobbyStageHTML();
    if (v.phase === 'gameover') {
      return `<div class="trophy"><div class="big">&#127942;</div><h1>${v.winner ? t('{name} wins!', { name: esc(v.winner) }) : t('Game over')}</h1>
        <p class="fine">${t('First to {n} points.', { n: v.target })}</p></div>
        ${v.result ? `<div class="center">${blackCardHTML(v.result.black, winningCards(v.result))}</div>` : ''}`;
    }
    if (v.phase === 'reveal') return v.show ? showHTML(v.show) : '';
    let fills = null;
    if (v.phase === 'playing' && v.me && !v.me.isCzar) {
      if (v.me.played) fills = v.me.played;
      else if (A.selected.length) fills = A.selected.map((id) => v.me.hand.find((c) => c.id === id).text);
    }
    if (v.phase === 'judging') {
      const mine = v.myRanking || A.rank;
      const sel = mine.length ? mine[mine.length - 1] : v.vote && v.vote.myVote != null && v.vote.myVote >= 0 ? v.vote.myVote : null;
      fills = judgeFills(v, sel);
    }
    return `<div class="status">${statusText()}</div><div class="center">${blackCardHTML(v.black, fills)}</div>`;
  }

  function statusText() {
    const v = A.view;
    const me = v.me || {};
    const cz = czar();
    const czName = `<b>${cz ? who(cz) : '?'}</b>`;
    const prog = `${v.submittedCount}/${v.eligibleCount}`;
    if (v.phase === 'playing') {
      if (me.isCzar) return t("You're the Judge. Read the card out loud. Waiting for answers ({prog}).", { prog });
      if (me.sittingOut) return t("You're sitting out this round with a fresh hand. Waiting for others ({prog}).", { prog });
      if (me.played) return t('Your answer is in. Waiting for others ({prog}).', { prog });
      const n = v.black.pick;
      return n > 1 ? t('{czar} is the Judge. Pick {n} cards in order.', { czar: czName, n }) : t('{czar} is the Judge. Pick 1 card.', { czar: czName });
    }
    if (v.phase === 'judging') {
      const n = v.answers.length;
      const allOut = v.revealed >= n;
      if (me.isCzar && allOut && v.judgeLocked)
        return v.vote && v.vote.open
          ? t('Locked in! Waiting for the crowd vote ({x}/{y})…', { x: v.vote.voted, y: v.vote.voters })
          : t('Locked in!');
      if (me.isCzar)
        return allOut
          ? v.places > 1
            ? t('Rank your favorites: tap your 1st place, then 2nd{third}.', { third: v.places > 2 ? t(', then 3rd') : '' })
            : t('Tap your favorite answer to pick the winner.')
          : t('Tap Reveal to show each answer, then read it out loud. ({r}/{n})', { r: v.revealed, n });
      if (me.sittingOut) return t("You're sitting out this round — no crowd vote for you. Fresh hand next round!");
      if (allOut && v.vote && v.vote.open)
        return v.vote.myVote != null && v.vote.myVote >= 0
          ? t('Vote in! You can change it until time runs out.')
          : t('Crowd vote! Tap the answer you think was the best.');
      return allOut ? t('{czar} is choosing the winner…', { czar: czName }) : t('{czar} is revealing the answers… ({r}/{n})', { czar: czName, r: v.revealed, n });
    }
    return '';
  }

  function settingsHTML(v) {
    const st = v.settings;
    const sel = (key, options, cur) =>
      `<select data-setting="${key}">${options
        .map(([val, label]) => `<option value="${val}"${String(cur) === String(val) ? ' selected' : ''}>${label}</option>`)
        .join('')}</select>`;
    const levels = [
      [1, '&#128118; ' + t('Family friendly')],
      [2, '&#128527; ' + t('Cheeky')],
      [3, '&#127798;&#65039; ' + t('Spicy')],
      [4, '&#128293; ' + t('Filthy')],
    ];
    return `<div class="panel">
        <h3>${t('Game settings')}</h3>
        <label class="setting">${t('How bad?')} ${sel('level', levels, st.level)}</label>
        <label class="setting">${t('Points to win')} ${sel('pointsToWin', Array.from({ length: 28 }, (_, i) => [i + 3, String(i + 3)]), st.pointsToWin)}</label>
        <label class="setting">${t("Players' names on cards")} ${sel('personal', [['off', t('Off')], ['some', t('A sprinkle')], ['lots', t('Lots')]], st.personal)}</label>
        <div class="rules">
          <h3>${t('How it works')}</h3>
          <p>${t('The Judge reveals the answers one at a time, then picks one winner. 🥇 The winning card gets 3 points.')}</p>
          <p>${t('The first player to reach the points to win takes the game.')}</p>
          <p>${t("While the Judge decides, everyone else votes for the crowd favorite (20 seconds once the Judge locks in). Nobody sees the votes or the Judge's pick until the results: 🥇 the winner, then the ⭐ crowd favorite. A ⭐ buys you a brand-new hand if yours sucks.")}</p>
          <p>${t("Hate your hand and have no ⭐? Sit out a round for 10 brand-new cards — you don't play a card or vote that round.")}</p>
        </div>
      </div>`;
  }

  function lobbyStageHTML() {
    const v = A.view;
    const url = shareUrl();
    const hostTools = v.me && v.me.isHost ? settingsHTML(v) : '';
    return `<div class="lobby">
      <div class="invite">
        <div class="qr">${qrSVG(url)}</div>
        <div class="invite-text">
          <div class="codebig">${t('Room')} <b>${esc(A.code)}</b></div>
          <p>${t('Scan the code or send this link. People can join any time — even mid-game.')}</p>
          <div class="row"><input class="inp link" readonly value="${esc(url)}" onclick="this.select()">
          <button class="btn small" data-a="copy">${t('Copy')}</button>${
            navigator.share ? `<button class="btn small" data-a="share">${t('Share')}</button>` : ''
          }</div>
        </div>
      </div>
      ${hostTools}
    </div>`;
  }

  // Full screen for the TV: hides the browser so it looks like an app.
  function fsElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }
  function fsSupported() {
    const el = document.documentElement;
    return !!(el.requestFullscreen || el.webkitRequestFullscreen);
  }
  function fullscreenBtn() {
    if (!fsSupported()) return '';
    const on = !!fsElement();
    return `<button class="btn small ghost tv-fs" data-a="fullscreen" title="${t(on ? 'Exit full screen' : 'Full screen')}">${on ? '&#10005;' : '&#9974;'} ${t(on ? 'Exit full screen' : 'Full screen')}</button>`;
  }
  function toggleFullscreen() {
    const el = document.documentElement;
    try {
      if (fsElement()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else {
        const r = (el.requestFullscreen || el.webkitRequestFullscreen).call(el, { navigationUI: 'hide' });
        if (r && r.catch) r.catch(() => {});
      }
    } catch (e) {}
  }
  ['fullscreenchange', 'webkitfullscreenchange'].forEach((ev) => document.addEventListener(ev, () => render()));

  // After the results: only the next Judge (or the host, as a backup) starts the next round.
  function nextRoundCTA(sh, opts) {
    const nj = sh.nextJudge;
    if (!nj) return '';
    const me = A.view && A.view.me;
    const label = `${nj.emoji ? esc(nj.emoji) + ' ' : ''}<b>${esc(nj.name)}</b>`;
    if (!opts.tv && me && me.id === nj.id)
      return `<div class="nextcta"><p>${t("You're the next Judge. Start when everyone's ready.")}</p><button class="btn primary wide big" data-a="next">${t('Start the next round')}</button></div>`;
    return `<div class="nextcd">${t('Waiting for {name}, the next Judge, to start the next round', { name: label })}</div>`;
  }

  // The results show: 🥉, then 🥈, then 🥇 front and center, then the ⭐ crowd favorite, then a countdown.
  function showHTML(sh, opts = {}) {
    const medal = { 1: '&#129351;', 2: '&#129352;', 3: '&#129353;' };
    const single = !sh.items.some((x) => x.kind === 'place' && x.place > 1) && sh.total <= 2;
    const label = { 1: single ? t('Round winner') : t('1st place'), 2: t('2nd place'), 3: t('3rd place') };
    const newest = sh.items.length - 1;
    const card = (cards) => `<div class="card white podcard"><div class="txt">${cards.map(esc).join(' <span class="sep">/</span> ')}</div></div>`;
    const name = (x) => `<div class="pname">${x.emoji ? `<span class="em">${esc(x.emoji)}</span> ` : ''}${esc(x.name)}</div>`;
    const blocks = sh.items.map((it, i) => {
      const cls = `${i === newest ? ' pop' : ''}`;
      if (it.kind === 'crowd') {
        if (!it.winners.length)
          return { order: 9, html: `<div class="podium crowd${cls}"><div class="medal">&#11088;</div><div class="plabel">${t('Crowd favorite')}</div><p class="fine">${t('Nobody voted this time')}</p></div>` };
        return {
          order: 9,
          html: `<div class="podium crowd${cls}"><div class="medal">&#11088;</div><div class="plabel">${t('Crowd favorite')}</div><div class="cws">${it.winners
            .map(
              (w) => `<div class="cw">${name(w)}${card(w.cards)}<div class="votemojis">${w.voters.map((x) => `<span>${esc(x)}</span>`).join('')}</div></div>`
            )
            .join('')}</div></div>`,
        };
      }
      return {
        order: it.place,
        html: `<div class="podium p${it.place}${cls}"><div class="medal">${medal[it.place]}</div><div class="plabel">${label[it.place]}</div>${name(it)}${card(it.cards)}<div class="ppts">+${it.points}</div></div>`,
      };
    });
    blocks.sort((a, b) => a.order - b.order);
    let foot = '';
    if (sh.done) {
      const w = sh.items.find((x) => x.kind === 'place' && x.place === 1);
      foot = sh.final
        ? `<div class="nextcd final">&#127942; ${t('{name} wins the game!', { name: `<b>${esc(w ? w.name : '')}</b>` })}</div>`
        : nextRoundCTA(sh, opts);
    }
    return `<div class="show${opts.tv ? ' tv' : ''}">
      <div class="show-black">${blackCardHTML(sh.black, null)}</div>
      ${sh.shown === 0 ? `<div class="drum">&#129345; ${t('And the results are…')}</div>` : ''}
      <div class="podiums">${blocks.map((b) => b.html).join('')}</div>
      ${foot}
    </div>`;
  }

  function playHTML() {
    const v = A.view;
    const me = v.me;
    if (!me) return `<p class="fine center">${t("You're not in this game.")}</p>`;
    const isHost = me.isHost;

    if (v.phase === 'lobby') {
      const n = v.players.length;
      const list = v.players
        .map(
          (p) =>
            `<li class="${p.connected ? '' : 'off'}">${who(p)}${p.bot ? ' &#129302;' : ''}${p.isHost ? ` <i class="tag">${t('host')}</i>` : ''}${
              p.id === me.id ? ` <i class="tag you">${t('you')}</i>` : ''
            }${isHost && !p.isHost ? `<button class="x" data-a="kick" data-id="${p.id}" aria-label="${t('Remove')}">&times;</button>` : ''}</li>`
        )
        .join('');
      const action = isHost
        ? `<button class="btn primary wide" data-a="start"${n < 3 ? ' disabled' : ''}>${t('Start game ({n} players)', { n })}</button>
           ${n < 3 ? `<p class="fine center">${t('You need at least 3 players.')}</p>` : ''}`
        : `<p class="waiting">${t('Waiting for {name} to start the game…', { name: `<b>${esc(host() ? host().name : t('the host'))}</b>` })}</p>`;
      return `<h2>${t('Players ({n})', { n })}</h2><ul class="plist">${list}</ul>${action}`;
    }

    if (v.phase === 'playing') {
      let html = '';
      const hostBar = [];
      if (isHost && v.submittedCount > 0 && v.submittedCount < v.eligibleCount)
        hostBar.push(`<button class="btn small" data-a="force">${t('Stop waiting — judge now')}</button>`);
      if (me.isCzar && v.submittedCount === 0) hostBar.unshift(`<button class="btn small ghost" data-a="redraw">${t('Draw a different black card')}</button>`);
      const bar = hostBar.length ? `<div class="bar">${hostBar.join('')}</div>` : '';

      const starBtn = me.stars
        ? `<p class="center"><button class="btn small starbtn" data-a="swap-hand">&#11088; ${t('Use a star for a brand-new hand ({n})', { n: me.stars })}</button></p>`
        : '';
      const sitBtn =
        !me.isCzar && !me.sittingOut && !me.played
          ? `<p class="center"><button class="btn small ghost sitbtn" data-a="sit-out">&#128260; ${t('Sit out this round for a new hand')}</button></p>`
          : '';
      const dimHand = `<h3 class="sub">${t('Your hand')}</h3><div class="hand">${me.hand.map((c) => whiteCardHTML(c, { dim: true })).join('')}</div>`;
      if (me.isCzar) {
        html += `<div class="czarnote">${t("You don't play this round. When everyone's in, you'll pick the funniest answer.")}</div>`;
        return html + bar + starBtn + dimHand;
      }
      if (me.sittingOut) {
        return `<div class="czarnote">&#128260; ${t("You're sitting out this round. Here's your brand new hand for next round.")}</div>${bar}${starBtn}${dimHand.replace(
          / dim/g,
          ''
        )}`;
      }
      if (me.played) {
        html += `<div class="played"><h3 class="sub">${t('You played')}</h3><div class="hand">${me.played
          .map((tx) => whiteCardHTML({ text: tx }))
          .join('')}</div><button class="btn small ghost" data-a="retract">${t('Take it back')}</button></div>`;
        return html + bar + starBtn + dimHand;
      }
      const ready = A.selected.length === 1;
      html += starBtn + sitBtn;
      html += `<div class="hand">${me.hand
        .map((c) => whiteCardHTML(c, { button: true, order: A.selected.includes(c.id) ? '&#10003;' : 0 }))
        .join('')}</div>`;
      html += `<div class="dock"><button class="btn primary wide" data-a="submit"${ready ? '' : ' disabled'}>${
        ready ? t('Play this card') : t('Select {n} more', { n: 1 })
      }</button></div>`;
      return html + bar;
    }

    if (v.phase === 'judging') {
      const canPick = me.canJudge;
      const n = v.answers.length;
      const allOut = v.revealed >= n;
      const vote = v.vote;
      const voting = !!(vote && vote.open && allOut && !me.isCzar && !me.sittingOut);
      const locked = v.judgeLocked;
      const ranking = v.myRanking || A.rank;
      const medal = ['', '&#129351;', '&#129352;', '&#129353;'];
      let html = '';
      if (allOut && vote && vote.open && !me.sittingOut)
        html += `<div class="votehead">&#11088; ${me.isCzar ? t('Everyone else is voting for the crowd favorite') : t('Crowd vote')}${
          vote.timed ? ` <span class="timer">&#9201; ${cd('vote')}</span>` : ''
        }${!vote.timed && !me.isCzar ? `<div class="fine">${t('The {n}-second timer starts when the Judge locks in.', { n: v.settings.vote })}</div>` : ''}</div>`;
      else if (allOut && vote && !locked && !me.isCzar && !me.sittingOut) html += `<div class="votehead done">${t('Votes are in — waiting for the Judge…')}</div>`;
      html += `<div class="answers">${v.answers
        .map((cards, i) => {
          if (!cards) return `<div class="answer down"><span>${i + 1}</span></div>`;
          const mine = i === v.myAnswer;
          let tag = 'div';
          if (canPick && allOut && !locked) tag = `button data-a="answer" data-slot="${i}"`;
          else if (voting && !mine) tag = `button data-a="vote" data-slot="${i}"`;
          const place = canPick ? ranking.indexOf(i) + 1 : 0;
          const badge = place ? `<span class="rankbadge">${medal[place]} +${v.placePoints[place - 1]}</span>` : '';
          const chosen = voting && vote.myVote === i;
          const yours = mine ? `<span class="yours">${t('(yours)')}</span>` : '';
          return `<${tag} class="answer${place ? ' sel ranked p' + place : ''}${chosen ? ' voted' : ''}${voting && !mine ? ' votable' : ''}${i === v.revealed - 1 && !allOut ? ' fresh' : ''}">${badge}${yours}${cards
            .map((tx, j) => `<span class="atext">${cards.length > 1 ? `<i>${j + 1}</i>` : ''}${esc(tx)}</span>`)
            .join('')}${chosen ? `<span class="myvote">&#11088; ${t('Your vote')}</span>` : ''}</${tag.split(' ')[0]}>`;
        })
        .join('')}</div>`;
      if (canPick && !locked) {
        if (!me.isCzar) html = `<p class="fine center">${t('The Judge is offline — as host, you can judge for them.')}</p>` + html;
        const need = v.places;
        const nextPlace = A.rank.length + 1;
        const labels = ['', t('1st place'), t('2nd place'), t('3rd place')];
        html += allOut
          ? `<div class="dock"><button class="btn primary wide" data-a="pick"${A.rank.length < need ? ' disabled' : ''}>${
              A.rank.length < need
                ? need === 1
                  ? t('Tap the winning card (+{n})', { n: v.placePoints[0] })
                  : t('Tap your {place} (+{n})', { place: `${medal[nextPlace]} ${labels[nextPlace]}`, n: v.placePoints[nextPlace - 1] })
                : need === 1
                ? t('Lock in the winner')
                : t('Lock in the winners')
            }</button></div>${A.rank.length ? `<p class="center"><button class="link" data-a="rank-clear">${t('Start over')}</button></p>` : ''}`
          : `<div class="dock"><button class="btn primary wide" data-a="reveal">${t('Reveal answer {a} of {b}', { a: v.revealed + 1, b: n })}</button></div>`;
      } else if (canPick && locked) {
        html += `<p class="fine center">${t('Your picks stay secret until the results show.')}</p>`;
      }
      if (allOut && vote && vote.open && isHost)
        html += `<p class="center"><button class="link" data-a="closevote">${t('End voting now')}</button></p>`;
      return html;
    }

    if (v.phase === 'reveal') {
      let html = '';
      html += `<h3 class="sub">${t('Scores')}</h3>` + scoreListHTML(false);
      return html;
    }

    if (v.phase === 'gameover') {
      let html = `<h3 class="sub">${t('Final scores')}</h3>` + scoreListHTML(false);
      html += isHost
        ? `<div class="dock"><button class="btn primary wide" data-a="start"${v.players.length < 3 ? ' disabled' : ''}>${t(
            'Play again'
          )}</button></div>`
        : `<p class="waiting">${t('Waiting for the host to start a new game…')}</p>`;
      return html;
    }
    return '';
  }

  function scoreListHTML(withControls) {
    const v = A.view;
    const me = v.me || {};
    const top = Math.max(...v.players.map((x) => x.score));
    const rows = v.players
      .map((p, i) => ({ p, i }))
      .sort((a, b) => b.p.score - a.p.score || a.i - b.i)
      .map(({ p }) => {
        let st = '';
        if (!p.connected) st = v.phase === 'lobby' ? `<span class="st">${t('not joined yet')}</span>` : `<span class="st off">${t('offline')}</span>`;
        else if (v.phase === 'playing')
          st = p.isCzar ? '' : p.sittingOut ? `<span class="st">${t('sitting out')}</span>` : p.submitted ? `<span class="st ok">${t('played')}</span>` : `<span class="st">${t('thinking…')}</span>`;
        const tags =
          (p.isCzar && v.phase !== 'lobby' && v.phase !== 'gameover' ? ` <i class="tag czar">${t('judge')}</i>` : '') + (p.isHost ? ` <i class="tag">${t('host')}</i>` : '');
        const kick =
          withControls && (me.isHost || A.display) && (A.display || !p.isHost)
            ? `<button class="x" data-a="kick" data-id="${p.id}" aria-label="${t('Remove')}">&times;</button>`
            : '';
        const stars = p.stars ? `<span class="stars">&#11088;${p.stars}</span>` : '';
        return `<li class="${p.id === me.id ? 'me' : ''}${p.connected ? '' : ' off'}${v.phase === 'gameover' && v.winner && p.score === top ? ' lead' : ''}"><span class="nm">${who(p)}${p.bot ? ' &#129302;' : ''}${tags}</span>${st}${stars}<b class="pts">${p.score}</b>${kick}</li>`;
      })
      .join('');
    return `<ul class="scores">${rows}</ul>`;
  }

  // "First to N points" is only known once the game starts (it depends on how many people joined).
  function targetLine(v) {
    return `<p class="fine">${t('First to {n} points wins', { n: v.target })}</p>`;
  }

  function scoresHTML() {
    const v = A.view;
    return `<h2>${t('Scoreboard')}</h2>${targetLine(v)}${scoreListHTML(true)}`;
  }

  function sheetHTML() {
    if (!A.sheet) return '';
    const v = A.view;
    const me = v.me || {};
    let body = '';
    if (A.sheet === 'scores') body = scoresHTML();
    else {
      const url = shareUrl();
      const running = v.phase !== 'lobby' && v.phase !== 'gameover';
      const gameMenu = `${me.isHost && running ? `<button class="btn wide" data-a="skip">${t('Skip this round')}</button><button class="btn wide" data-a="end">${t('End game now')}</button>` : ''}
        ${
          A.mode === 'host'
            ? `${
                A.display && running
                  ? `<button class="btn wide" data-a="skip">${t('Skip this round')}</button><button class="btn wide" data-a="end">${t('End game now')}</button>`
                  : ''
              }`
            : A.display
            ? `<button class="btn wide danger" data-a="home">${t('Stop showing this game')}</button>`
            : `<button class="btn wide danger" data-a="leave">${t('Leave game')}</button>`
        }`.trim();
      body = `<h2>${t('Invite more players')}</h2>
        <div class="row"><input class="inp link" readonly value="${esc(url)}" onclick="this.select()"><button class="btn small" data-a="copy">${t('Copy')}</button></div>
        <div class="menu-code"><span class="fine">${t('Room code')}</span><b>${esc(A.code)}</b></div>
        ${
          v.hostIsDisplay
            ? ''
            : `<h2>${t('Put it on a TV')}</h2>
        <p class="fine">${t('Open this link on a laptop or smart TV (then cast or plug it into the TV). It shows the black card, answers and scores — no hand.')}</p>
        <div class="row"><input class="inp link" readonly value="${esc(tvUrl())}" onclick="this.select()"><button class="btn small" data-a="copy-tv">${t('Copy')}</button></div>`
        }
        ${gameMenu ? `<h2>${t('Game')}</h2><div class="menu">${gameMenu}</div>` : ''}`;
    }
    return `<div class="sheet-bg" data-a="sheet-close"></div><div class="sheet"><button class="x sheet-x" data-a="sheet-close" aria-label="${t(
      'Close'
    )}">&times;</button>${body}</div>`;
  }

  // ---------------- TV / big-screen display ----------------
  function tvMainHTML() {
    const v = A.view;
    const cz = czar();
    const czName = `<b>${cz ? who(cz) : '?'}</b>`;
    const url = shareUrl();
    if (v.phase === 'lobby') {
      const chips = v.players.map((p) => `<span class="chip${p.connected ? '' : ' off'}">${who(p)}${p.bot ? ' &#129302;' : ''}</span>`).join('');
      return `<div class="tv-lobby">
        <div class="tv-logo">${logoHTML()}</div>
        <div class="tv-invite"><div class="qr">${qrSVG(url)}</div>
          <div><p class="tv-big">${t('Scan to join on your phone')}</p>
          <div class="tv-linkrow"><span class="fine">${t('or open {url}', { url: `<b class="tv-url">${esc(url.replace(/^https?:\/\//, ''))}</b>` })}</span>
            <button class="btn small" data-a="copy">${t('Copy link')}</button></div>
          <p class="tv-roomline">${t('Room code')} <b class="tv-code">${esc(A.code)}</b></p></div></div>
        <h2>${t('Players ({n})', { n: v.players.length })}</h2>
        <div class="tv-players">${chips || `<span class="fine">${t('Nobody here yet…')}</span>`}</div>
        ${A.mode === 'host' ? '' : `<p class="tv-wait">${t('Waiting for the host to start the game…')}</p>`}
      </div>`;
    }
    if (v.phase === 'playing') {
      const chips = v.players
        .filter((p) => !p.isCzar)
        .map(
          (p) =>
            `<span class="chip${p.submitted ? ' done' : ''}${p.sittingOut ? ' out' : ''}${p.connected ? '' : ' off'}">${p.submitted ? '&#10003; ' : p.sittingOut ? '&#128260; ' : ''}${who(p)}</span>`
        )
        .join('');
      return `<div class="tv-status">${t('Round {n}', { n: v.round })} &middot; ${t('{czar} is the Judge', { czar: czName })}</div>
        <div class="tv-card">${blackCardHTML(v.black, null)}</div>
        <div class="tv-progress">${t('Answers in:')} <b>${v.submittedCount} / ${v.eligibleCount}</b></div>
        <div class="tv-players">${chips}</div>`;
    }
    if (v.phase === 'judging') {
      const n = v.answers.length;
      const allOut = v.revealed >= n;
      const vote = v.vote;
      const status = allOut
        ? vote && vote.open
          ? `${
              vote.timed
                ? `&#11088; ${t('Crowd vote')} <span class="timer">&#9201; ${cd('vote')}</span>`
                : `&#11088; ${t('Crowd vote! Vote on your phone while {czar} ranks the answers.', { czar: czName })}`
            }
             <div class="tv-sub">${t('Votes: {x}/{y}', { x: `<b>${vote.voted}</b>`, y: vote.voters })} &middot; ${v.judgeLocked ? t('Judge: locked in &#10003;') : t('Judge: ranking…')}</div>`
          : v.judgeLocked
          ? t('Here come the results…')
          : t('{czar} is picking the winner…', { czar: czName })
        : v.revealed === 0
        ? t('{czar}, tap Reveal on your phone to show the first answer', { czar: czName })
        : t('Answer {a} of {b}', { a: `<b>${v.revealed}</b>`, b: n });
      const row = v.answers
        .map((cards, i) =>
          cards
            ? `<div class="tv-ans${i === v.revealed - 1 && !allOut ? ' cur' : ''}">${cards.map(esc).join(' <span class="sep">/</span> ')}</div>`
            : `<div class="tv-ans down">${i + 1}</div>`
        )
        .join('');
      return `<div class="tv-status">${status}</div>
        <div class="tv-card">${blackCardHTML(v.black, judgeFills(v, null))}</div>
        <div class="tv-answers">${row}</div>`;
    }
    if (v.phase === 'reveal') return v.show ? showHTML(v.show, { tv: true }) : '';
    if (v.phase === 'gameover') {
      return `<div class="trophy"><div class="big">&#127942;</div><h1 class="tv-winner">${v.winner ? t('{name} wins!', { name: esc(v.winner) }) : t('Game over')}</h1></div>
        <div class="tv-results">${scoreListHTML(false)}</div>
        ${A.mode === 'host' ? '' : `<p class="tv-wait">${t('Waiting for the host to start a new game…')}</p>`}`;
    }
    return '';
  }

  // Buttons for the screen that is running the game (e.g. a laptop hooked up to the TV).
  function tvCtlHTML() {
    const v = A.view;
    if (A.mode !== 'host') return '';
    const n = v.players.length;
    if (v.phase === 'lobby')
      return `<div class="tv-controls"><button class="btn primary" data-a="start"${n < 3 ? ' disabled' : ''}>${t('Start game ({n} players)', { n })}</button>${
        n < 3 ? `<span class="fine">${t('You need at least 3 players.')}</span>` : ''
      }</div>${settingsHTML(v)}`;
    if (v.phase === 'playing') {
      const b = [];
      if (v.submittedCount > 0 && v.submittedCount < v.eligibleCount) b.push(`<button class="btn small" data-a="force">${t('Stop waiting — judge now')}</button>`);
      return `<div class="tv-controls">${b.join('')}</div>`;
    }
    if (v.phase === 'judging' && v.vote && v.vote.open && v.revealed >= v.answers.length)
      return `<div class="tv-controls"><button class="btn small ghost" data-a="closevote">${t('End voting now')}</button></div>`;
    if (v.phase === 'reveal')
      return v.show && v.show.done && !v.show.final
        ? `<div class="tv-controls"><button class="btn small ghost" data-a="next">${t('Start the next round')}</button></div>`
        : '';
    if (v.phase === 'gameover')
      return `<div class="tv-controls"><button class="btn primary" data-a="start"${n < 3 ? ' disabled' : ''}>${t('Play again')}</button></div>`;
    return '';
  }

  function tvSideHTML() {
    const v = A.view;
    const url = shareUrl();
    const join =
      v.phase === 'lobby'
        ? ''
        : `<div class="tv-join"><div class="qr">${qrSVG(url)}</div><div><div class="fine">${t('Join any time')}</div><div class="tv-code">${esc(A.code)}</div></div></div>`;
    const menu = `<div class="tv-menurow">${fullscreenBtn()}<button class="btn small ghost tv-menu" data-a="sheet" data-s="menu">&#9776; ${t('Menu')}</button>${langPicker()}</div>`;
    return `${menu}<div class="tv-panel"><h2>${t('Scoreboard')}</h2>${targetLine(v)}${scoreListHTML(A.mode === 'host')}${join}</div>`;
  }

  // ---------------- events ----------------
  function readName() {
    const n = ($('#name') ? $('#name').value : '').replace(/\s+/g, ' ').trim().slice(0, 20);
    if (!n) {
      toast(t('Enter your name first'), 'err');
      $('#name') && $('#name').focus();
      return null;
    }
    A.name = n;
    LS.set('aa-name', n);
    return n;
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-a]');
    if (!b || b.disabled) return;
    const a = b.dataset.a;
    keepAwake();
    const v = A.view;
    switch (a) {
      case 'create': {
        const n = readName();
        if (n) createHost(n);
        break;
      }
      case 'create-tv':
        createHost(null, true);
        break;
      case 'join-code': {
        const n = readName();
        const code = ($('#code').value || '').toUpperCase().replace(/[^A-Z]/g, '');
        if (!n) break;
        if (code.length < 4) return toast(t('Enter the 4-letter room code'), 'err');
        A.code = code;
        setUrl(code);
        startClient();
        break;
      }
      case 'join': {
        const n = readName();
        if (!n) break;
        if (!A.emoji) {
          toast(t('Pick an emoji first'), 'err');
          break;
        }
        startClient();
        break;
      }
      case 'join-tv': {
        A.display = true;
        const u = new URL(location.href);
        u.searchParams.set('tv', '1');
        history.replaceState(null, '', u.toString());
        startClient();
        break;
      }
      case 'home':
        resetToHome();
        break;
      case 'emoji':
        A.emoji = b.dataset.e;
        LS.set('aa-emoji', A.emoji);
        document.querySelectorAll('.emo').forEach((x) => x.classList.toggle('sel', x === b));
        break;
      case 'dev-toggle':
        Bots.open = !Bots.open;
        refresh();
        break;
      case 'dev-add':
        addBots(Number(b.dataset.n) || 1);
        break;
      case 'dev-remove':
        removeBots();
        break;
      case 'dev-step':
        botStep(true);
        changed();
        break;
      case 'dev-closevote':
        if (A.game.s.vote && A.game.s.vote.open) A.game._closeVote();
        changed();
        break;
      case 'dev-move': {
        const id = Bots.moveId || (A.game.s.players[0] || {}).id;
        const r = A.game.devPoints(id, Number(b.dataset.n));
        if (!r.ok) toast(msg(r.error), 'err');
        changed();
        break;
      }
      case 'card': {
        const id = Number(b.dataset.id);
        const pick = v.black.pick;
        const i = A.selected.indexOf(id);
        if (i >= 0) A.selected.splice(i, 1);
        else if (A.selected.length < pick) A.selected.push(id);
        else if (pick === 1) A.selected = [id];
        else return toast(t("You've already picked {n}. Tap one to unselect it.", { n: pick }));
        refresh();
        break;
      }
      case 'submit':
        if (A.selected.length === v.black.pick) {
          act('submit', { cards: A.selected.slice() });
          A.selected = [];
          refresh();
        }
        break;
      case 'answer': {
        const slot = Number(b.dataset.slot);
        const i = A.rank.indexOf(slot);
        if (i >= 0) A.rank.splice(i); // un-pick this one and anything ranked after it
        else if (v.places === 1) A.rank = [slot]; // one winner: tapping another card switches to it
        else if (A.rank.length < v.places) A.rank.push(slot);
        refresh();
        break;
      }
      case 'rank-clear':
        A.rank = [];
        refresh();
        break;
      case 'pick':
        if (A.rank.length === v.places) act('pick', { slots: A.rank.slice() });
        break;
      case 'reveal':
        act('reveal');
        break;
      case 'vote':
        act('vote', { slot: +b.dataset.slot });
        break;
      case 'sit-out':
        if (confirm(t("Sit out this round for 10 brand-new cards? You won't play a card or vote in the crowd vote this round."))) act('sitout');
        break;
      case 'swap-hand':
        if (confirm(t('Use 1 ⭐ to swap your whole hand for 10 brand-new cards?'))) {
          A.selected = [];
          act('swap');
        }
        break;
      case 'skip':
        if (confirm(t('Skip this round? Played cards go back to their owners and the next person becomes Judge.'))) {
          act('skip');
          A.sheet = null;
          refresh();
        }
        break;
      case 'end':
        if (confirm(t('End the game now? The current leader wins.'))) {
          act('end');
          A.sheet = null;
          refresh();
        }
        break;
      case 'kick': {
        const p = v.players.find((x) => x.id === b.dataset.id);
        if (p && confirm(t('Remove {name} from the game?', { name: p.name }))) act('kick', { id: p.id });
        break;
      }
      case 'leave':
        if (confirm(t('Leave the game? Your points will be lost.'))) {
          act('leave');
          LS.del('aa-token-' + A.code);
          setTimeout(() => resetToHome(t('You left the game.')), 200);
        }
        break;
      case 'close-room':
        if (confirm(t('Close the room? Everyone will be disconnected and the game will be deleted.'))) closeRoom();
        break;
      case 'copy':
      case 'copy-tv': {
        const url = a === 'copy' ? shareUrl() : tvUrl();
        (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject())
          .then(() => toast(t('Link copied!')))
          .catch(() => {
            const inp = b.parentElement.querySelector('input');
            if (inp) {
              inp.select();
              document.execCommand('copy');
              toast(t('Link copied!'));
            }
          });
        break;
      }
      case 'share':
        navigator.share({ title: GAME_NAME, text: t('Join my {game} game!', { game: GAME_NAME }), url: shareUrl() }).catch(() => {});
        break;
      case 'fullscreen':
        toggleFullscreen();
        break;
      case 'sheet':
        A.sheet = b.dataset.s;
        refresh();
        break;
      case 'sheet-close':
        A.sheet = null;
        refresh();
        break;
      default:
        if (['start', 'next', 'retract', 'force', 'redraw', 'closevote'].includes(a)) act(a);
    }
  });

  document.addEventListener('change', (e) => {
    if (e.target.tagName === 'SELECT') requestAnimationFrame(autosizeSelects);
    if (e.target.matches('[data-uilang]')) {
      I18N.set(e.target.value);
      // On the TV that runs the game, this also picks the card language.
      if (A.mode === 'host' && A.display && A.game) {
        const lang = window.DECKS[e.target.value] ? e.target.value : null;
        const ph = A.game.s.phase;
        if (lang && lang !== A.game.s.settings.lang) {
          if (ph === 'lobby' || ph === 'gameover') act('settings', { lang });
          else {
            A.pendingLang = lang;
            toast(t('The cards switch to this language when the next game starts.'));
          }
        }
      }
      // Keep typed-in name when switching language on the home screen
      const n = $('#name');
      if (n) A.name = n.value;
      if (A.screen === 'game') {
        // force a full redraw in the new language
        render();
      } else render();
      return;
    }
    const dv = e.target.closest('[data-dev]');
    if (dv) {
      const k = dv.dataset.dev;
      Bots[k] = dv.type === 'checkbox' ? dv.checked : dv.value;
      refresh();
      return;
    }
    const s = e.target.closest('[data-setting]');
    if (!s) return;
    const k = s.dataset.setting;
    act('settings', { [k]: s.type === 'checkbox' ? s.checked : s.value });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    if (e.target.id === 'name') {
      const btn = $('[data-a="join"]') || $('[data-a="create-tv"]');
      if (btn) btn.click();
    } else if (e.target.id === 'code') $('[data-a="join-code"]').click();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    keepAwake();
    if (A.mode === 'client' && A.net && !A.net.isUp()) {
      clearTimeout(C.timer);
      A.net.reconnect();
    }
  });

  // ---------------- boot ----------------
  function boot() {
    // tidy up old saved games (> 3 days)
    try {
      for (let i = store.length - 1; i >= 0; i--) {
        const k = store.key(i);
        if (k && (k.startsWith('aa-host-') || k.startsWith('aa-token-'))) {
          const d = LS.get(k);
          if (!d || !d.at || Date.now() - d.at > 3 * 864e5) store.removeItem(k);
        }
      }
    } catch (e) {}

    const room = roomFromUrl();
    if (room) {
      A.code = room;
      const hs = LS.get('aa-host-' + room);
      if (hs && hs.game) {
        try {
          return resumeHost(hs);
        } catch (e) {
          LS.del('aa-host-' + room);
        }
      }
      if (new URLSearchParams(location.search).get('tv')) {
        A.display = true;
        return startClient();
      }
      const tok = LS.get('aa-token-' + room);
      if (tok && tok.name) {
        A.name = tok.name;
        return startClient();
      }
      A.screen = 'join';
      return render();
    }
    A.screen = 'home';
    render();
  }

  // test hook
  window.__AA = A;
  boot();
})();
