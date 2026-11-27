/*
 * App controller + UI.
 * One person "hosts" (their browser runs the game); everyone else joins with the link.
 */
(function () {
  'use strict';

  const GAME_NAME = 'Awful Answers';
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

  const A = {
    screen: 'home', // home | join | connecting | game
    mode: null, // host | client
    code: null,
    name: LS.get('aa-name') || '',
    view: null,
    net: null,
    game: null,
    hostPid: null,
    status: '',
    selected: [],
    judgeSel: null,
    lastEventAt: 0,
    sheet: null, // null | 'scores' | 'menu'
    error: '',
    fresh: false,
    display: false, // this screen is a TV display, not a player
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
  function tvUrl() {
    return shareUrl() + '&tv=1';
  }
  function myHostId() {
    return A.hostPid || 'display';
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
  function newCode() {
    const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    let c = '';
    for (let i = 0; i < 4; i++) c += L[Math.floor(Math.random() * L.length)];
    return c;
  }
  let toastT;
  function toast(msg, kind) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'toast show ' + (kind || '');
    clearTimeout(toastT);
    toastT = setTimeout(() => (t.className = 'toast'), 3200);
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
  const H = { c2p: new Map(), p2c: new Map(), seen: new Map(), displays: new Set(), beat: null };

  function createHost(name, display) {
    A.code = newCode();
    A.mode = 'host';
    A.fresh = true;
    A.display = !!display;
    A.game = new Engine.Game(window.DECK);
    if (display) {
      A.game.setDisplayHost();
      A.hostPid = null;
    } else {
      A.name = name;
      LS.set('aa-name', name);
      A.hostPid = A.game.join(name).player.id;
    }
    setUrl(A.code);
    saveHost();
    startHostNet();
  }

  function resumeHost(hs) {
    A.mode = 'host';
    A.code = hs.code;
    A.hostPid = hs.hostPid || null;
    A.display = !!hs.display;
    A.game = Engine.Game.fromJSON(hs.game);
    if (!A.game.deck.pwhite.length && !A.game.deck.pblack.length) {
      const d = Engine.normalizeDeck(window.DECK);
      A.game.deck.pwhite = d.pwhite;
      A.game.deck.pblack = d.pblack;
    }
    const me = A.game.player(A.hostPid);
    A.name = me ? me.name : '';
    for (const p of A.game.s.players) p.connected = p.id === A.hostPid;
    A.fresh = false;
    startHostNet();
    toast('Game restored — players will reconnect automatically.');
  }

  function saveHost() {
    if (A.mode !== 'host') return;
    LS.set('aa-host-' + A.code, { code: A.code, hostPid: A.hostPid, display: A.display, game: A.game.toJSON(), at: Date.now() });
  }

  function startHostNet() {
    A.screen = 'game';
    A.status = 'connecting';
    render();
    setView(A.game.view(A.hostPid));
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
      for (const [cid, t] of H.seen) {
        if (now - t > 20000) {
          A.net.drop(cid);
          hostDropConn(cid);
        }
      }
    }, 5000);
  }

  function hostDropConn(cid) {
    H.displays.delete(cid);
    const pid = H.c2p.get(cid);
    H.c2p.delete(cid);
    H.seen.delete(cid);
    if (pid && H.p2c.get(pid) === cid) {
      H.p2c.delete(pid);
      A.game.setConnected(pid, false);
      changed();
    }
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
      A.net.send(cid, { t: 'state', view: A.game.view(null) });
      return;
    }
    if (m.t === 'hello') {
      const r = A.game.join(m.name, m.token);
      if (!r.ok) {
        A.net.send(cid, { t: 'error', error: r.error, fatal: true });
        return;
      }
      const pid = r.player.id;
      if (pid === A.hostPid) {
        A.net.send(cid, { t: 'error', error: 'That name is taken.', fatal: true });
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
      case 'start': return g.start(pid);
      case 'submit': return g.submit(pid, p.cards);
      case 'retract': return g.retract(pid);
      case 'pick': return g.pick(pid, p.slot);
      case 'reveal': return g.revealNext(pid);
      case 'next': return g.nextRound(pid);
      case 'reboot': return g.reboot(pid);
      case 'redraw': return g.redrawBlack(pid);
      case 'skip': return g.skipRound(pid);
      case 'force': return g.forceJudging(pid);
      case 'end': return g.endGame(pid);
      case 'settings': return g.updateSettings(pid, p);
      case 'addcards': return g.addCustomCards(pid, p.white, p.black);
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
    return { ok: false, error: 'Unknown action.' };
  }

  function changed() {
    if (A.mode !== 'host') return;
    saveHost();
    for (const [pid, cid] of H.p2c) A.net.send(cid, { t: 'state', view: A.game.view(pid) });
    if (H.displays.size) {
      const dv = A.game.view(null);
      for (const cid of H.displays) A.net.send(cid, { t: 'state', view: dv });
    }
    setView(A.game.view(A.hostPid));
  }

  function closeRoom() {
    for (const cid of [...H.p2c.values(), ...H.displays]) A.net.send(cid, { t: 'closed' });
    const net = A.net;
    setTimeout(() => net && net.close(), 400);
    clearInterval(H.beat);
    H.c2p.clear();
    H.p2c.clear();
    H.seen.clear();
    H.displays.clear();
    LS.del('aa-host-' + A.code);
    resetToHome();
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
          A.net.send({ t: 'hello', name: A.name, token: tok && tok.token });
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
          A.error = m.error;
          A.screen = 'join';
          render();
        } else toast(m.error, 'err');
        break;
      case 'kicked':
        LS.del('aa-token-' + A.code);
        resetToHome('The host removed you from the game.');
        break;
      case 'closed':
        LS.del('aa-token-' + A.code);
        resetToHome('The host closed the game.');
        break;
    }
  }

  function stopClient() {
    clearInterval(C.ping);
    clearTimeout(C.timer);
    if (A.net) A.net.close();
    A.net = null;
  }

  function resetToHome(msg) {
    if (A.mode === 'client') stopClient();
    else if (A.net) A.net.close();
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
    if (msg) toast(msg);
  }

  // ---------------- shared ----------------
  function setView(v) {
    const prev = A.view;
    A.view = v;
    if (A.screen !== 'game') {
      A.screen = 'game';
      render();
    }
    if (!prev || prev.round !== v.round || prev.phase !== v.phase) A.judgeSel = null;
    if (prev && prev.round !== v.round) A.selected = [];
    const ids = new Set((v.me ? v.me.hand : []).map((c) => c.id));
    A.selected = A.selected.filter((id) => ids.has(id));
    if (v.event && v.event.at !== A.lastEventAt) {
      if (A.lastEventAt && prev) toast(v.event.text);
      A.lastEventAt = v.event.at;
    }
    if (prev && v.me && prev.phase !== v.phase) {
      if (v.phase === 'playing' && !v.me.isCzar) buzz(60);
      if (v.phase === 'judging' && v.me.isCzar) buzz([60, 80, 60]);
    }
    refresh();
  }

  function act(a, p = {}) {
    if (A.mode === 'host') {
      const r = dispatch(myHostId(), a, p);
      if (r && !r.ok) toast(r.error, 'err');
      else if (a === 'addcards' && r) toast(`Added ${r.white} white and ${r.black} black cards`);
      changed();
      return r;
    }
    if (!A.net || !A.net.send({ t: 'act', a, p })) toast('Not connected — reconnecting…', 'err');
    return null;
  }

  // ---------------- rendering ----------------
  function trimP(s) {
    return s.replace(/\.$/, '');
  }

  function blackCardHTML(b, fills) {
    let i = 0;
    const hasBlank = /_/.test(b.text);
    let html = esc(b.text).replace(/_+/g, () => {
      const f = fills && fills[i++];
      return f ? `<span class="fill">${esc(trimP(f))}</span>` : '<span class="blank"></span>';
    });
    if (!hasBlank && fills && fills.length)
      html += fills.map((f) => `<span class="fill block">${esc(f)}</span>`).join('');
    const pick =
      b.pick > 1 ? `<span class="pick">${b.draw ? `DRAW ${b.draw} &middot; ` : ''}PICK ${b.pick}</span>` : '';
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

  function name(pid) {
    const p = A.view && A.view.players.find((x) => x.id === pid);
    return p ? p.name : '?';
  }
  function czar() {
    return A.view.players.find((p) => p.isCzar);
  }
  function host() {
    return A.view.players.find((p) => p.isHost);
  }

  function render() {
    const app = $('#app');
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

  function refresh() {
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

  // ----- pre-game screens -----
  function logoHTML() {
    return `<div class="logo"><div class="card black big"><div class="txt">${GAME_NAME}.</div><div class="foot"><span class="mark">A party game for horrible people</span></div></div></div>`;
  }

  function homeHTML() {
    return `<div class="welcome">${logoHTML()}
      <label class="lbl">Your name</label>
      <input id="name" class="inp" maxlength="20" autocomplete="nickname" placeholder="e.g. Sam" value="${esc(A.name)}">
      <button class="btn primary wide" data-a="create">Start a new game</button>
      <button class="btn ghost wide" data-a="create-tv">&#128250; Start a game on this screen as the TV</button>
      <div class="or">or join a friend's game</div>
      <div class="row"><input id="code" class="inp code" maxlength="6" placeholder="CODE" autocapitalize="characters"><button class="btn" data-a="join-code">Join</button></div>
      <p class="fine">Everyone plays on their own phone. The person who starts the game is the host — keep that screen open.
      Got a TV? Start the game from a laptop with <b>&#128250; on this screen as the TV</b>, then cast or plug that laptop into the TV.</p>
    </div>`;
  }

  function joinHTML() {
    return `<div class="welcome">${logoHTML()}
      <div class="joining">Joining game <b>${esc(A.code)}</b></div>
      ${A.error ? `<div class="err">${esc(A.error)}</div>` : ''}
      <label class="lbl">Your name</label>
      <input id="name" class="inp" maxlength="20" autocomplete="nickname" placeholder="e.g. Sam" value="${esc(A.name)}">
      <button class="btn primary wide" data-a="join">Join game</button>
      <button class="btn ghost wide" data-a="join-tv">&#128250; Show this game on this screen as the TV</button>
      <button class="btn ghost wide" data-a="home">Start my own game instead</button>
    </div>`;
  }

  function connectingHTML() {
    return `<div class="welcome">${logoHTML()}<div id="connmsg" class="connmsg"></div>
      <button class="btn ghost wide" data-a="home">Cancel</button></div>`;
  }

  function connMsg() {
    if (A.status === 'no-host')
      return `<div class="spin"></div><p>Can't find game <b>${esc(A.code)}</b> yet.</p><p class="fine">Check the code, and make sure the host still has the game open. Retrying…</p>`;
    return `<div class="spin"></div><p>Connecting to game <b>${esc(A.code)}</b>…</p>`;
  }

  // ----- in-game -----
  function topHTML() {
    const v = A.view;
    const me = v.me;
    return `<div class="brand">${GAME_NAME}</div>
      <div class="room">Room <b>${esc(A.code)}</b></div>
      <div class="spacer"></div>
      ${me ? `<div class="mine"><span class="nm">${esc(me.name)}</span><span class="pts">${me.score} pt${me.score === 1 ? '' : 's'}</span></div>` : ''}
      <button class="btn small scoresbtn" data-a="sheet" data-s="scores">Scores</button>
      <button class="btn small" data-a="sheet" data-s="menu" aria-label="Menu">&#9776;</button>`;
  }

  function bannerHTML() {
    if (A.mode === 'host') {
      if (A.status === 'online') return '';
      if (A.status === 'reclaiming' || A.status === 'connecting')
        return `<div class="banner">Opening the room so players can connect…</div>`;
      if (A.status === 'reconnecting' || A.status === 'error')
        return `<div class="banner warn">Lost connection to the internet matchmaker — retrying. Players already connected can keep playing.</div>`;
      return '';
    }
    if (A.status === 'online') return '';
    if (A.status === 'no-host')
      return `<div class="banner warn">Can't reach the host. Make sure the host's game screen is still open. Retrying…</div>`;
    return `<div class="banner warn">Reconnecting…</div>`;
  }

  function stageHTML() {
    const v = A.view;
    if (v.phase === 'lobby') return lobbyStageHTML();
    if (v.phase === 'gameover') {
      return `<div class="trophy"><div class="big">&#127942;</div><h1>${v.winner ? esc(v.winner) + ' wins!' : 'Game over'}</h1>
        <p class="fine">First to ${v.settings.pointsToWin} point${v.settings.pointsToWin > 1 ? 's' : ''}.</p></div>
        ${v.result ? `<div class="center">${blackCardHTML(v.result.black, winningCards(v.result))}</div>` : ''}`;
    }
    if (v.phase === 'reveal') {
      const r = v.result;
      return `<div class="status win">&#127942; <b>${esc(r.winnerName)}</b> wins the round!</div>
        <div class="center">${blackCardHTML(r.black, winningCards(r))}</div>`;
    }
    // playing / judging
    let fills = null;
    if (v.phase === 'playing' && v.me && !v.me.isCzar) {
      if (v.me.played) fills = v.me.played;
      else if (A.selected.length) fills = A.selected.map((id) => v.me.hand.find((c) => c.id === id).text);
    }
    if (v.phase === 'judging') fills = judgeFills(v, A.judgeSel);
    return `<div class="status">${statusText()}</div><div class="center">${blackCardHTML(v.black, fills)}</div>`;
  }

  // Which answer to show in the black card while judging: the selected one, else the newest revealed.
  function judgeFills(v, sel) {
    if (sel != null && v.answers[sel]) return v.answers[sel];
    if (v.revealed > 0 && v.answers[v.revealed - 1]) return v.answers[v.revealed - 1];
    return null;
  }

  function winningCards(r) {
    const e = r.entries.find((x) => x.winner);
    return e ? e.cards : null;
  }

  function statusText() {
    const v = A.view;
    const me = v.me || {};
    const cz = czar();
    const prog = `${v.submittedCount}/${v.eligibleCount}`;
    if (v.phase === 'playing') {
      if (me.isCzar) return `<b>You're the Card Czar.</b> Read the card out loud. Waiting for answers (${prog}).`;
      if (me.played) return `Your answer is in. Waiting for others (${prog}).`;
      const n = v.black.pick;
      return `<b>${esc(cz ? cz.name : '?')}</b> is the Card Czar. Pick ${n} card${n > 1 ? 's' : ''}${
        n > 1 ? ' in order' : ''
      }.`;
    }
    if (v.phase === 'judging') {
      const n = v.answers.length;
      const allOut = v.revealed >= n;
      if (me.isCzar)
        return allOut
          ? `<b>Tap your favorite answer</b> to pick the winner.`
          : `<b>Tap Reveal</b> to show each answer, then read it out loud. (${v.revealed}/${n})`;
      return allOut
        ? `<b>${esc(cz ? cz.name : '?')}</b> is choosing the winner…`
        : `<b>${esc(cz ? cz.name : '?')}</b> is revealing the answers… (${v.revealed}/${n})`;
    }
    return '';
  }

  function settingsHTML(v) {
    const st = v.settings;
    const opts = [];
    for (let i = 1; i <= 20; i++) opts.push(`<option${i === st.pointsToWin ? ' selected' : ''}>${i}</option>`);
    return `<div class="panel">
        <h3>Game settings</h3>
        <label class="setting">Points to win
          <select data-setting="pointsToWin">${opts.join('')}</select></label>
        <label class="setting">Players' names on cards
          <select data-setting="personal">${[
            ['off', 'Off'],
            ['some', 'A sprinkle'],
            ['lots', 'Lots'],
          ]
            .map(([k, l]) => `<option value="${k}"${st.personal === k ? ' selected' : ''}>${l}</option>`)
            .join('')}</select></label>
        <label class="setting chk"><input type="checkbox" data-setting="reboot"${st.reboot ? ' checked' : ''}>
          <span><b>Rebooting the Universe</b> — players may trade in 1 point to swap their whole hand.</span></label>
        <label class="setting chk"><input type="checkbox" data-setting="revealOneByOne"${st.revealOneByOne ? ' checked' : ''}>
          <span><b>Reveal answers one at a time</b> — the Card Czar taps to flip each answer so it can be read out.</span></label>
        <details class="custom"><summary>Add your own cards (${v.deck.white} white &middot; ${v.deck.black} black in the deck)</summary>
          <p class="fine">One card per line. For black cards, use _ for each blank. Write {name} to drop in a random player's name.</p>
          <textarea id="cw" rows="4" placeholder="White cards, one per line"></textarea>
          <textarea id="cb" rows="3" placeholder="Black cards, one per line (use _ for blanks)"></textarea>
          <button class="btn small" data-a="addcards">Add cards</button>
        </details>
      </div>`;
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

  function lobbyStageHTML() {
    const v = A.view;
    const url = shareUrl();
    let qr = '';
    try {
      const q = qrcode(0, 'M');
      q.addData(url);
      q.make();
      qr = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    } catch (e) {}
    const hostTools = v.me && v.me.isHost ? settingsHTML(v) : '';
    return `<div class="lobby">
      <div class="invite">
        <div class="qr">${qr}</div>
        <div class="invite-text">
          <div class="codebig">Room <b>${esc(A.code)}</b></div>
          <p>Scan the code or send this link. People can join any time — even mid-game.</p>
          <div class="row"><input class="inp link" readonly value="${esc(url)}" onclick="this.select()">
          <button class="btn small" data-a="copy">Copy</button>${
            navigator.share ? '<button class="btn small" data-a="share">Share</button>' : ''
          }</div>
        </div>
      </div>
      ${hostTools}
    </div>`;
  }

  function playHTML() {
    const v = A.view;
    const me = v.me;
    if (!me) return `<p class="fine center">You're not in this game.</p>`;
    const isHost = me.isHost;

    if (v.phase === 'lobby') {
      const n = v.players.length;
      const list = v.players
        .map(
          (p) =>
            `<li class="${p.connected ? '' : 'off'}">${esc(p.name)}${p.isHost ? ' <i class="tag">host</i>' : ''}${
              p.id === me.id ? ' <i class="tag you">you</i>' : ''
            }${isHost && !p.isHost ? `<button class="x" data-a="kick" data-id="${p.id}" aria-label="Remove">&times;</button>` : ''}</li>`
        )
        .join('');
      const action = isHost
        ? `<button class="btn primary wide" data-a="start"${n < 3 ? ' disabled' : ''}>Start game (${n} player${n === 1 ? '' : 's'})</button>
           ${n < 3 ? '<p class="fine center">You need at least 3 players.</p>' : ''}`
        : `<p class="waiting">Waiting for <b>${esc(host() ? host().name : 'the host')}</b> to start the game…</p>`;
      return `<h2>Players (${n})</h2><ul class="plist">${list}</ul>${action}`;
    }

    if (v.phase === 'playing') {
      let html = '';
      const hostBar = [];
      if (isHost && v.submittedCount > 0 && v.submittedCount < v.eligibleCount)
        hostBar.push(`<button class="btn small" data-a="force">Stop waiting — judge now</button>`);
      if (isHost) hostBar.push(`<button class="btn small ghost" data-a="skip">Skip round</button>`);
      if (me.isCzar) {
        html += `<div class="czarnote">You don't play this round. When everyone's in, you'll pick the funniest answer.</div>`;
        if (v.submittedCount === 0)
          hostBar.unshift(`<button class="btn small ghost" data-a="redraw">Draw a different black card</button>`);
        html += hostBar.length ? `<div class="bar">${hostBar.join('')}</div>` : '';
        html += `<h3 class="sub">Your hand</h3><div class="hand">${me.hand
          .map((c) => whiteCardHTML(c, { dim: true }))
          .join('')}</div>`;
        return html;
      }
      if (me.played) {
        html += `<div class="played"><h3 class="sub">You played</h3><div class="hand">${me.played
          .map((t, i) => whiteCardHTML({ text: t }, { order: me.played.length > 1 ? i + 1 : 0 }))
          .join('')}</div><button class="btn small ghost" data-a="retract">Take it back</button></div>`;
        html += hostBar.length ? `<div class="bar">${hostBar.join('')}</div>` : '';
        html += `<h3 class="sub">Your hand</h3><div class="hand">${me.hand
          .map((c) => whiteCardHTML(c, { dim: true }))
          .join('')}</div>`;
        return html;
      }
      const pick = v.black.pick;
      const ready = A.selected.length === pick;
      html += `<div class="hand">${me.hand
        .map((c) => {
          const i = A.selected.indexOf(c.id);
          return whiteCardHTML(c, { button: true, order: i >= 0 ? (pick > 1 ? i + 1 : '&#10003;') : 0 });
        })
        .join('')}</div>`;
      html += `<div class="dock"><button class="btn primary wide" data-a="submit"${ready ? '' : ' disabled'}>${
        ready ? `Play ${pick > 1 ? 'these ' + pick + ' cards' : 'this card'}` : `Select ${pick - A.selected.length} more`
      }</button></div>`;
      if (v.settings.reboot && me.score > 0)
        html += `<p class="center"><button class="link" data-a="reboot">Hate your hand? Trade 1 point for a new one.</button></p>`;
      html += hostBar.length ? `<div class="bar">${hostBar.join('')}</div>` : '';
      return html;
    }

    if (v.phase === 'judging') {
      const canPick = me.canJudge;
      const n = v.answers.length;
      const allOut = v.revealed >= n;
      let html = `<div class="answers">${v.answers
        .map((cards, i) => {
          if (!cards) return `<div class="answer down"><span>${i + 1}</span></div>`;
          const tag = canPick && allOut ? `button data-a="answer" data-slot="${i}"` : 'div';
          return `<${tag} class="answer${A.judgeSel === i ? ' sel' : ''}${i === v.revealed - 1 && !allOut ? ' fresh' : ''}">${cards
            .map((t, j) => `<span class="atext">${cards.length > 1 ? `<i>${j + 1}</i>` : ''}${esc(t)}</span>`)
            .join('')}</${tag.split(' ')[0]}>`;
        })
        .join('')}</div>`;
      if (canPick) {
        if (!me.isCzar) html = `<p class="fine center">The Card Czar is offline — as host, you can judge for them.</p>` + html;
        html += allOut
          ? `<div class="dock"><button class="btn primary wide" data-a="pick"${A.judgeSel == null ? ' disabled' : ''}>${
              A.judgeSel == null ? 'Tap your favorite answer' : 'Pick this as the winner'
            }</button></div>`
          : `<div class="dock"><button class="btn primary wide" data-a="reveal">Reveal answer ${v.revealed + 1} of ${n}</button></div>`;
      }
      if (isHost) html += `<div class="bar"><button class="btn small ghost" data-a="skip">Skip round</button></div>`;
      return html;
    }

    if (v.phase === 'reveal') {
      const r = v.result;
      const cz = czar();
      const canNext = me.isCzar || isHost;
      let html = `<h3 class="sub">Everyone's answers</h3><div class="results">${r.entries
        .map(
          (e) =>
            `<div class="result${e.winner ? ' won' : ''}"><div class="who">${esc(e.name)}${
              e.winner ? ' &#127942;' : ''
            }</div><div class="what">${e.cards.map(esc).join(' <span class="sep">/</span> ')}</div></div>`
        )
        .join('')}</div>`;
      html += canNext
        ? `<div class="dock"><button class="btn primary wide" data-a="next">Next round</button></div>`
        : `<p class="waiting">Waiting for <b>${esc(cz ? cz.name : 'the Card Czar')}</b> to start the next round…</p>`;
      html += `<h3 class="sub">Scores</h3>` + scoreListHTML(false);
      return html;
    }

    if (v.phase === 'gameover') {
      let html = `<h3 class="sub">Final scores</h3>` + scoreListHTML(false);
      html += isHost
        ? `<div class="dock"><button class="btn primary wide" data-a="start"${
            v.players.length < 3 ? ' disabled' : ''
          }>Play again</button></div><p class="fine center">Same players, scores reset. New people can still join with the link.</p>`
        : `<p class="waiting">Waiting for the host to start a new game…</p>`;
      return html;
    }
    return '';
  }


  // ---------------- TV / big-screen display ----------------
  function tvMainHTML() {
    const v = A.view;
    const cz = czar();
    const czName = esc(cz ? cz.name : '?');
    const url = shareUrl();
    if (v.phase === 'lobby') {
      const chips = v.players.map((p) => `<span class="chip${p.connected ? '' : ' off'}">${esc(p.name)}</span>`).join('');
      return `<div class="tv-lobby">
        <div class="tv-title">${GAME_NAME}<span>A party game for horrible people</span></div>
        <div class="tv-invite"><div class="qr">${qrSVG(url)}</div>
          <div><p class="tv-big">Scan to join on your phone</p>
          <p class="fine">or open <b class="tv-url">${esc(url.replace(/^https?:\/\//, ''))}</b></p>
          <p class="tv-roomline">Room code <b class="tv-code">${esc(A.code)}</b></p></div></div>
        <h2>Players (${v.players.length})</h2>
        <div class="tv-players">${chips || '<span class="fine">Nobody here yet…</span>'}</div>
        ${A.mode === 'host' ? '' : '<p class="tv-wait">Waiting for the host to start the game…</p>'}
      </div>`;
    }
    if (v.phase === 'playing') {
      const chips = v.players
        .filter((p) => !p.isCzar)
        .map(
          (p) =>
            `<span class="chip${p.submitted ? ' done' : ''}${p.connected ? '' : ' off'}">${p.submitted ? '&#10003; ' : ''}${esc(
              p.name
            )}</span>`
        )
        .join('');
      return `<div class="tv-status">Round ${v.round} &middot; <b>${czName}</b> is the Card Czar</div>
        <div class="tv-card">${blackCardHTML(v.black, null)}</div>
        <div class="tv-progress">Answers in: <b>${v.submittedCount} / ${v.eligibleCount}</b></div>
        <div class="tv-players">${chips}</div>`;
    }
    if (v.phase === 'judging') {
      const n = v.answers.length;
      const allOut = v.revealed >= n;
      const status = allOut
        ? `<b>${czName}</b> is picking the winner…`
        : v.revealed === 0
        ? `<b>${czName}</b>, tap <b>Reveal</b> on your phone to show the first answer`
        : `Answer <b>${v.revealed}</b> of ${n}`;
      const row = v.answers
        .map((cards, i) =>
          cards
            ? `<div class="tv-ans${i === v.revealed - 1 ? ' cur' : ''}">${cards.map(esc).join(' <span class="sep">/</span> ')}</div>`
            : `<div class="tv-ans down">${i + 1}</div>`
        )
        .join('');
      return `<div class="tv-status">${status}</div>
        <div class="tv-card">${blackCardHTML(v.black, judgeFills(v, null))}</div>
        <div class="tv-answers">${row}</div>`;
    }
    if (v.phase === 'reveal') {
      const r = v.result;
      const list = r.entries
        .map(
          (e) =>
            `<div class="result${e.winner ? ' won' : ''}"><div class="who">${esc(e.name)}${e.winner ? ' &#127942;' : ''}</div><div class="what">${e.cards
              .map(esc)
              .join(' <span class="sep">/</span> ')}</div></div>`
        )
        .join('');
      return `<div class="tv-status win">&#127942; <b>${esc(r.winnerName)}</b> wins the round!</div>
        <div class="tv-card">${blackCardHTML(r.black, winningCards(r))}</div>
        <div class="results tv-results">${list}</div>
        ${A.mode === 'host' ? '' : `<p class="tv-wait">Waiting for <b>${czName}</b> to start the next round…</p>`}`;
    }
    if (v.phase === 'gameover') {
      return `<div class="trophy"><div class="big">&#127942;</div><h1 class="tv-winner">${v.winner ? esc(v.winner) + ' wins!' : 'Game over'}</h1></div>
        ${v.result ? `<div class="tv-card">${blackCardHTML(v.result.black, winningCards(v.result))}</div>` : ''}
        ${A.mode === 'host' ? '' : '<p class="tv-wait">Waiting for the host to start a new game…</p>'}`;
    }
    return '';
  }

  // Buttons for the screen that is running the game (e.g. a laptop hooked up to the TV).
  function tvCtlHTML() {
    const v = A.view;
    if (A.mode !== 'host') return '';
    const n = v.players.length;
    if (v.phase === 'lobby')
      return `<div class="tv-controls"><button class="btn primary" data-a="start"${n < 3 ? ' disabled' : ''}>Start game (${n} player${
        n === 1 ? '' : 's'
      })</button>${n < 3 ? '<span class="fine">Need at least 3 players.</span>' : ''}</div>${settingsHTML(v)}`;
    if (v.phase === 'playing') {
      const b = [];
      if (v.submittedCount > 0 && v.submittedCount < v.eligibleCount)
        b.push('<button class="btn small" data-a="force">Stop waiting — judge now</button>');
      b.push('<button class="btn small ghost" data-a="skip">Skip round</button>');
      return `<div class="tv-controls">${b.join('')}</div>`;
    }
    if (v.phase === 'judging') return `<div class="tv-controls"><button class="btn small ghost" data-a="skip">Skip round</button></div>`;
    if (v.phase === 'reveal') return `<div class="tv-controls"><button class="btn primary" data-a="next">Next round</button></div>`;
    if (v.phase === 'gameover')
      return `<div class="tv-controls"><button class="btn primary" data-a="start"${n < 3 ? ' disabled' : ''}>Play again</button></div>`;
    return '';
  }

  function tvSideHTML() {
    const v = A.view;
    const url = shareUrl();
    const join =
      v.phase === 'lobby'
        ? ''
        : `<div class="tv-join"><div class="qr">${qrSVG(url)}</div><div><div class="fine">Join any time</div><div class="tv-code">${esc(
            A.code
          )}</div></div></div>`;
    const menu = `<button class="btn small ghost tv-menu" data-a="sheet" data-s="menu">&#9776; Menu</button>`;
    return `<h2>Scoreboard</h2><p class="fine">First to ${v.settings.pointsToWin}${v.round ? ` &middot; Round ${v.round}` : ''}</p>${scoreListHTML(
      A.mode === 'host'
    )}${join}${menu}`;
  }

  function scoreListHTML(withControls) {
    const v = A.view;
    const me = v.me || {};
    const rows = v.players
      .map((p, i) => ({ p, i }))
      .sort((a, b) => b.p.score - a.p.score || a.i - b.i)
      .map(({ p }) => {
        let st = '';
        if (!p.connected) st = '<span class="st off">offline</span>';
        else if (v.phase === 'playing') st = p.isCzar ? '' : p.submitted ? '<span class="st ok">played</span>' : '<span class="st">thinking…</span>';
        const tags =
          (p.isCzar && v.phase !== 'lobby' && v.phase !== 'gameover' ? ' <i class="tag czar">czar</i>' : '') +
          (p.isHost ? ' <i class="tag">host</i>' : '');
        const kick =
          withControls && (me.isHost || A.display) && (A.display || !p.isHost)
            ? `<button class="x" data-a="kick" data-id="${p.id}" aria-label="Remove ${esc(p.name)}">&times;</button>`
            : '';
        return `<li class="${p.id === me.id ? 'me' : ''}${p.connected ? '' : ' off'}${
          v.winner && p.score === Math.max(...v.players.map((x) => x.score)) && v.phase === 'gameover' ? ' lead' : ''
        }"><span class="nm">${esc(p.name)}${tags}</span>${st}<b class="pts">${p.score}</b>${kick}</li>`;
      })
      .join('');
    return `<ul class="scores">${rows}</ul>`;
  }

  function scoresHTML() {
    const v = A.view;
    return `<h2>Scoreboard</h2><p class="fine">First to ${v.settings.pointsToWin} wins${
      v.round ? ` &middot; Round ${v.round}` : ''
    }</p>${scoreListHTML(true)}`;
  }

  function sheetHTML() {
    if (!A.sheet) return '';
    const v = A.view;
    const me = v.me || {};
    let body = '';
    if (A.sheet === 'scores') body = scoresHTML();
    else {
      const url = shareUrl();
      let qr = '';
      try {
        const q = qrcode(0, 'M');
        q.addData(url);
        q.make();
        qr = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
      } catch (e) {}
      const running = v.phase !== 'lobby' && v.phase !== 'gameover';
      body = `<h2>Invite more players</h2><div class="invite small"><div class="qr">${qr}</div>
        <div class="invite-text"><div class="codebig">Room <b>${esc(A.code)}</b></div>
        <div class="row"><input class="inp link" readonly value="${esc(url)}" onclick="this.select()"><button class="btn small" data-a="copy">Copy</button></div></div></div>
        <h2>Put it on a TV</h2>
        <p class="fine">Open this link on a laptop or smart TV (then cast or plug it into the TV). It shows the black card, answers and scores — no hand.</p>
        <div class="row"><input class="inp link" readonly value="${esc(tvUrl())}" onclick="this.select()"><button class="btn small" data-a="copy-tv">Copy</button></div>
        <h2>Game</h2><div class="menu">
        ${v.settings.reboot && me.score > 0 && running && v.phase !== 'judging' ? '<button class="btn wide" data-a="reboot">Reboot the Universe (trade 1 point for a new hand)</button>' : ''}
        ${me.isHost && running ? '<button class="btn wide" data-a="skip">Skip this round</button><button class="btn wide" data-a="end">End game now</button>' : ''}
        ${
          A.mode === 'host'
            ? `${A.display && running ? '<button class="btn wide" data-a="end">End game now</button>' : ''}<button class="btn wide danger" data-a="close-room">Close the room for everyone</button>`
            : A.display
            ? '<button class="btn wide danger" data-a="home">Stop showing this game</button>'
            : '<button class="btn wide danger" data-a="leave">Leave game</button>'
        }
        </div>`;
    }
    return `<div class="sheet-bg" data-a="sheet-close"></div><div class="sheet"><button class="x sheet-x" data-a="sheet-close" aria-label="Close">&times;</button>${body}</div>`;
  }

  // ---------------- events ----------------
  function readName() {
    const n = ($('#name') ? $('#name').value : '').replace(/\s+/g, ' ').trim().slice(0, 20);
    if (!n) {
      toast('Enter your name first', 'err');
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
      case 'join-code': {
        const n = readName();
        const code = ($('#code').value || '').toUpperCase().replace(/[^A-Z]/g, '');
        if (!n) break;
        if (code.length < 4) return toast('Enter the 4-letter room code', 'err');
        A.code = code;
        setUrl(code);
        startClient();
        break;
      }
      case 'join': {
        const n = readName();
        if (n) startClient();
        break;
      }
      case 'create-tv':
        createHost(null, true);
        break;
      case 'join-tv': {
        A.display = true;
        const u = new URL(location.href);
        u.searchParams.set('tv', '1');
        history.replaceState(null, '', u.toString());
        startClient();
        break;
      }
      case 'reveal':
        act('reveal');
        break;
      case 'copy-tv':
        (navigator.clipboard ? navigator.clipboard.writeText(tvUrl()) : Promise.reject())
          .then(() => toast('TV link copied!'))
          .catch(() => toast(tvUrl()));
        break;
      case 'home':
        resetToHome();
        break;
      case 'card': {
        const id = Number(b.dataset.id);
        const pick = v.black.pick;
        const i = A.selected.indexOf(id);
        if (i >= 0) A.selected.splice(i, 1);
        else if (A.selected.length < pick) A.selected.push(id);
        else if (pick === 1) A.selected = [id];
        else return toast(`You've already picked ${pick}. Tap one to unselect it.`);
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
      case 'answer':
        A.judgeSel = Number(b.dataset.slot);
        refresh();
        break;
      case 'pick':
        if (A.judgeSel != null) act('pick', { slot: A.judgeSel });
        break;
      case 'reboot':
        if (confirm('Trade in 1 point to throw away your whole hand and draw a fresh one?')) {
          act('reboot');
          A.sheet = null;
          refresh();
        }
        break;
      case 'skip':
        if (confirm('Skip this round? Played cards go back to their owners and the next person becomes Card Czar.')) {
          act('skip');
          A.sheet = null;
          refresh();
        }
        break;
      case 'end':
        if (confirm('End the game now? The current leader wins.')) {
          act('end');
          A.sheet = null;
          refresh();
        }
        break;
      case 'kick': {
        const p = v.players.find((x) => x.id === b.dataset.id);
        if (p && confirm(`Remove ${p.name} from the game?`)) act('kick', { id: p.id });
        break;
      }
      case 'leave':
        if (confirm('Leave the game? Your points will be lost.')) {
          act('leave');
          LS.del('aa-token-' + A.code);
          setTimeout(() => resetToHome('You left the game.'), 200);
        }
        break;
      case 'close-room':
        if (confirm('Close the room? Everyone will be disconnected and the game will be deleted.')) closeRoom();
        break;
      case 'addcards': {
        const w = ($('#cw').value || '').split('\n');
        const bl = ($('#cb').value || '').split('\n');
        act('addcards', { white: w, black: bl });
        break;
      }
      case 'copy': {
        const url = shareUrl();
        (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject())
          .then(() => toast('Link copied!'))
          .catch(() => {
            const i = b.parentElement.querySelector('input');
            if (i) { i.select(); document.execCommand('copy'); toast('Link copied!'); }
          });
        break;
      }
      case 'share':
        navigator.share({ title: GAME_NAME, text: `Join my ${GAME_NAME} game!`, url: shareUrl() }).catch(() => {});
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
        if (['start', 'next', 'retract', 'force', 'redraw'].includes(a)) act(a);
    }
  });

  document.addEventListener('change', (e) => {
    const s = e.target.closest('[data-setting]');
    if (!s) return;
    const k = s.dataset.setting;
    act('settings', { [k]: s.type === 'checkbox' ? s.checked : s.value });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    if (e.target.id === 'name') {
      const btn = $('[data-a="join"]') || $('[data-a="create"]');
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
      if (hs && hs.game) return resumeHost(hs);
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
