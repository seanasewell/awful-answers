/*
 * Networking. The host's browser is the game server; everyone else connects to it
 * peer-to-peer (WebRTC via PeerJS). No backend needed — works from GitHub Pages.
 *
 * Two transports with the same interface:
 *  - "peer"  (default): real internet play via PeerJS' free public broker.
 *  - "local" (?transport=local): BroadcastChannel between tabs of one browser. For testing.
 */
(function () {
  'use strict';
  const PREFIX = 'awful-answers-v1-';
  const params = new URLSearchParams(location.search);

  // Optional: ?peerserver=host:port to use your own PeerJS server instead of the free public one.
  function peerOpts() {
    const o = { debug: 1 };
    const ps = params.get('peerserver');
    if (ps) {
      const [host, port] = ps.split(':');
      o.host = host;
      o.port = Number(port) || (location.protocol === 'https:' ? 443 : 80);
      o.path = '/';
      o.secure = location.protocol === 'https:' && host !== 'localhost';
    }
    return o;
  }

  // ---------------- PeerJS ----------------
  function peerHost(code, h) {
    let peer = null;
    let dead = false;
    const conns = new Map(); // connId -> DataConnection
    let n = 0;

    function open() {
      if (dead) return;
      peer = new Peer(PREFIX + code, peerOpts());
      peer.on('open', () => h.onStatus('online'));
      peer.on('connection', (conn) => {
        const id = 'c' + ++n;
        conns.set(id, conn);
        conn.on('open', () => h.onOpen(id));
        conn.on('data', (d) => h.onMessage(id, d));
        conn.on('close', () => {
          conns.delete(id);
          h.onClose(id);
        });
        conn.on('error', () => {});
      });
      peer.on('disconnected', () => {
        h.onStatus('reconnecting');
        if (!dead && !peer.destroyed) setTimeout(() => { try { peer.reconnect(); } catch (e) {} }, 1000);
      });
      peer.on('error', (err) => {
        if (err.type === 'unavailable-id') {
          h.onStatus('id-taken');
          return;
        }
        if (err.type === 'peer-unavailable') return; // irrelevant for host
        h.onStatus('error', err.type);
        if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(err.type)) {
          try { peer.destroy(); } catch (e) {}
          setTimeout(open, 3000);
        }
      });
    }
    open();
    return {
      send(id, msg) {
        const c = conns.get(id);
        if (c && c.open) {
          try { c.send(msg); } catch (e) {}
        }
      },
      drop(id) {
        const c = conns.get(id);
        if (c) setTimeout(() => { try { c.close(); } catch (e) {} }, 300);
      },
      retry() {
        try { peer && peer.destroy(); } catch (e) {}
        setTimeout(open, 2500);
      },
      close() {
        dead = true;
        try { peer && peer.destroy(); } catch (e) {}
      },
    };
  }

  function peerClient(code, h) {
    let peer = null;
    let conn = null;
    let closed = false;
    let failTimer = null;

    function teardown() {
      clearTimeout(failTimer);
      try { conn && conn.close(); } catch (e) {}
      try { peer && peer.destroy(); } catch (e) {}
      conn = null;
      peer = null;
    }
    function connect() {
      if (closed) return;
      teardown();
      h.onStatus('connecting');
      peer = new Peer(peerOpts());
      const myPeer = peer;
      // If nothing happens in 15s, give up this attempt.
      failTimer = setTimeout(() => {
        if (myPeer === peer && !(conn && conn.open)) {
          teardown();
          h.onDown('timeout');
        }
      }, 15000);
      peer.on('open', () => {
        conn = peer.connect(PREFIX + code, { reliable: true });
        const myConn = conn;
        conn.on('open', () => {
          clearTimeout(failTimer);
          h.onUp();
        });
        conn.on('data', (d) => h.onMessage(d));
        conn.on('close', () => {
          if (myConn === conn) {
            teardown();
            h.onDown('closed');
          }
        });
        conn.on('error', () => {});
      });
      peer.on('error', (err) => {
        if (myPeer !== peer) return;
        teardown();
        h.onDown(err.type === 'peer-unavailable' ? 'no-host' : err.type);
      });
    }
    connect();
    return {
      send(msg) {
        if (conn && conn.open) {
          try { conn.send(msg); return true; } catch (e) {}
        }
        return false;
      },
      reconnect: connect,
      isUp: () => !!(conn && conn.open),
      close() {
        closed = true;
        teardown();
      },
    };
  }

  // ---------------- BroadcastChannel (testing) ----------------
  function localHost(code, h) {
    const bc = new BroadcastChannel(PREFIX + code);
    bc.onmessage = (e) => {
      const m = e.data;
      if (m.to !== 'host') return;
      if (m.kind === 'open') h.onOpen(m.from);
      else if (m.kind === 'close') h.onClose(m.from);
      else if (m.kind === 'msg') h.onMessage(m.from, m.data);
    };
    setTimeout(() => h.onStatus('online'), 50);
    return {
      send(id, msg) { bc.postMessage({ to: id, kind: 'msg', data: msg }); },
      drop(id) { bc.postMessage({ to: id, kind: 'drop' }); },
      retry() {},
      close() { bc.close(); },
    };
  }

  function localClient(code, h) {
    const me = 'L' + Math.random().toString(36).slice(2, 8);
    const bc = new BroadcastChannel(PREFIX + code);
    let up = false;
    bc.onmessage = (e) => {
      const m = e.data;
      if (m.to !== me) return;
      if (m.kind === 'msg') h.onMessage(m.data);
      if (m.kind === 'drop') { up = false; h.onDown('closed'); }
    };
    function connect() {
      h.onStatus('connecting');
      setTimeout(() => {
        bc.postMessage({ to: 'host', from: me, kind: 'open' });
        up = true;
        h.onUp();
      }, 50);
    }
    window.addEventListener('beforeunload', () => bc.postMessage({ to: 'host', from: me, kind: 'close' }));
    connect();
    return {
      send(msg) { bc.postMessage({ to: 'host', from: me, kind: 'msg', data: msg }); return up; },
      reconnect: connect,
      isUp: () => up,
      close() { bc.postMessage({ to: 'host', from: me, kind: 'close' }); bc.close(); },
    };
  }

  const useLocal = params.get('transport') === 'local';
  window.Net = {
    host: useLocal ? localHost : peerHost,
    client: useLocal ? localClient : peerClient,
    isLocal: useLocal,
  };
})();
