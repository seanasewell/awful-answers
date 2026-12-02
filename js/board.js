/*
 * The game board: a snake-shaped track from Mom's Basement to Peak Horrible.
 * Board.html() draws the squares; Board.sync() places the players' pieces
 * and walks them square by square when they move.
 */
(function () {
  'use strict';

  const t = (k, p) => I18N.t(k, p);
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Special squares: icon, name, what it does
  const SPACES = {
    start: { icon: '&#128715;', name: "Mom's Basement", what: 'Everyone starts here.' },
    finish: { icon: '&#128081;', name: 'Peak Horrible', what: 'First one here wins.' },
    boost: { icon: '&#128640;', name: 'Bad Influence', what: 'Jump ahead 2 spaces.' },
    slip: { icon: '&#127820;', name: 'Walk of Shame', what: 'Slide back 2 spaces.' },
    steal: { icon: '&#129437;', name: 'Petty Theft', what: 'Steal 1 space from the leader.' },
    swap: { icon: '&#128256;', name: 'Plot Twist', what: 'Swap places with the player just ahead of you.' },
    chaos: { icon: '&#128293;', name: 'Group Roast', what: 'Everyone ahead of you goes back 1.' },
    fresh: { icon: '&#128260;', name: 'Fresh Start', what: 'Get a brand-new hand of cards.' },
  };

  // 12 player colors that read well on black
  const COLORS = ['#ff5a5a', '#4dabf7', '#ffd43b', '#51cf66', '#cc5de8', '#ff922b', '#22b8cf', '#f06595', '#94d82d', '#845ef7', '#fab005', '#e8e8e8'];
  function colorOf(v, id) {
    const i = v.players.findIndex((p) => p.id === id);
    return COLORS[(i < 0 ? 0 : i) % COLORS.length];
  }
  function initials(name) {
    const parts = String(name).trim().split(/\s+/);
    return (parts.length > 1 ? parts[0][0] + parts[1][0] : String(name).slice(0, 2)).toUpperCase();
  }

  // Which grid cell a square sits in (snake: left→right, then right→left, ...)
  function cellOf(i, cols) {
    const row = Math.floor(i / cols);
    const k = i % cols;
    return { row, col: row % 2 === 0 ? k : cols - 1 - k };
  }

  function html(v, key, cols) {
    const b = v.board;
    if (!b) return '';
    const cells = b.spaces
      .map((type, i) => {
        const { row, col } = cellOf(i, cols);
        const sp = SPACES[type];
        const label = type === 'start' || type === 'finish' ? `<span class="b-name">${t(sp.name)}</span>` : '';
        return `<div class="b-cell b-${type}" style="grid-row:${row + 1};grid-column:${col + 1}" data-i="${i}" title="${sp ? esc(t(sp.name)) + ' — ' + esc(t(sp.what)) : ''}">
          <span class="b-num">${i}</span>${sp ? `<span class="b-icon">${sp.icon}</span>` : ''}${label}</div>`;
      })
      .join('');
    return `<div class="board" data-board="${key}" style="--cols:${cols}"><div class="b-grid">${cells}</div><div class="b-tokens"></div></div>`;
  }

  function legend(v) {
    if (!v.board) return '';
    const used = [...new Set(v.board.spaces)].filter((x) => x !== 'plain');
    return `<div class="b-legend">${used
      .map((k) => `<span><b>${SPACES[k].icon} ${t(SPACES[k].name)}</b> ${t(SPACES[k].what)}</span>`)
      .join('')}</div>`;
  }

  // Remember where each piece was last drawn, per board, so it can walk from there.
  const shown = {};
  const timers = {};

  function sync(v) {
    document.querySelectorAll('[data-board]').forEach((root) => place(root, v));
  }

  function place(root, v) {
    const key = root.dataset.board;
    const layer = root.querySelector('.b-tokens');
    if (!layer) return;
    shown[key] = shown[key] || {};
    const seen = new Set();
    v.players.forEach((p) => {
      seen.add(p.id);
      let el = layer.querySelector(`[data-tok="${p.id}"]`);
      if (!el) {
        el = document.createElement('div');
        el.className = 'b-tok';
        el.dataset.tok = p.id;
        layer.appendChild(el);
      }
      el.textContent = initials(p.name);
      el.title = p.name;
      el.style.background = colorOf(v, p.id);
      el.classList.toggle('me', !!(v.me && v.me.id === p.id));
      const target = Math.min(p.pos || 0, v.board.length);
      const from = shown[key][p.id] != null ? shown[key][p.id] : target;
      walk(root, key, el, p.id, from, target, v);
    });
    layer.querySelectorAll('[data-tok]').forEach((el) => {
      if (!seen.has(el.dataset.tok)) el.remove();
    });
  }

  // Pixel spot for a piece on square i; several pieces on one square fan out.
  function spot(root, i, id, v) {
    const cell = root.querySelector(`.b-cell[data-i="${i}"]`);
    if (!cell) return { x: 0, y: 0 };
    const here = v.players.filter((p) => Math.min(p.pos || 0, v.board.length) === i);
    const k = Math.max(0, here.findIndex((p) => p.id === id));
    const n = Math.max(1, here.length);
    const ang = (k / n) * Math.PI * 2 - Math.PI / 2;
    const r = n > 1 ? cell.offsetWidth * 0.22 : 0;
    return { x: cell.offsetLeft + cell.offsetWidth / 2 + Math.cos(ang) * r, y: cell.offsetTop + cell.offsetHeight / 2 + Math.sin(ang) * r };
  }

  function put(root, el, i, id, v) {
    const s = spot(root, i, id, v);
    el.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -50%)`;
  }

  function walk(root, key, el, id, from, to, v) {
    const tk = key + id;
    clearTimeout(timers[tk]);
    if (from === to) {
      shown[key][id] = to;
      put(root, el, to, id, v);
      return;
    }
    // Step one square at a time so you can watch it move
    let cur = from;
    put(root, el, cur, id, v);
    const dir = to > from ? 1 : -1;
    const step = () => {
      cur += dir;
      shown[key][id] = cur;
      put(root, el, cur, id, v);
      el.classList.remove('hop');
      void el.offsetWidth;
      el.classList.add('hop');
      if (cur !== to) timers[tk] = setTimeout(step, 260);
    };
    timers[tk] = setTimeout(step, 500);
  }

  // Keep pieces lined up when the window is resized
  window.addEventListener('resize', () => {
    if (window.__AA && window.__AA.view && window.__AA.view.board) {
      document.querySelectorAll('[data-board]').forEach((root) => {
        const v = window.__AA.view;
        root.querySelectorAll('[data-tok]').forEach((el) => {
          const key = root.dataset.board;
          const pos = shown[key] && shown[key][el.dataset.tok];
          if (pos != null) put(root, el, pos, el.dataset.tok, v);
        });
      });
    }
  });

  // One line describing what a special square did (for the round summary)
  function eventText(m) {
    const sp = SPACES[m.type];
    if (!sp || m.type === 'move') return '';
    const where = `${sp.icon} <b>${t(sp.name)}</b>`;
    const name = `<b>${esc(m.name)}</b>`;
    const other = m.other ? `<b>${esc(m.other)}</b>` : '';
    switch (m.type) {
      case 'boost':
        return t('{name} hit {space}: jumps ahead 2!', { name, space: where });
      case 'slip':
        return t('{name} hit {space}: slides back 2.', { name, space: where });
      case 'steal':
        return m.none ? t('{name} hit {space}, but nobody is ahead to steal from.', { name, space: where }) : t('{name} hit {space}: stole a space from {other}!', { name, space: where, other });
      case 'swap':
        return m.none ? t('{name} hit {space}, but nobody is ahead to swap with.', { name, space: where }) : t('{name} hit {space}: swapped places with {other}!', { name, space: where, other });
      case 'chaos':
        return m.hit && m.hit.length ? t('{name} hit {space}: everyone ahead goes back 1!', { name, space: where }) : t('{name} hit {space}, but nobody is ahead.', { name, space: where });
      case 'fresh':
        return t('{name} hit {space}: brand-new hand!', { name, space: where });
    }
    return '';
  }

  // Sound for the first special square hit this round
  const SOUND = { boost: 'boing', slip: 'sad', steal: 'cash', swap: 'rimshot', chaos: 'explosion', fresh: 'ding' };
  function eventSound(moves) {
    const m = (moves || []).find((x) => SOUND[x.type]);
    return m ? SOUND[m.type] : null;
  }

  window.Board = { html, legend, sync, eventText, eventSound, colorOf, initials, SPACES };
})();
