/*
 * Sound effects, synthesized live with the Web Audio API (no audio files to download).
 * When an answer is revealed, the first keyword match below picks the sound.
 * Add your own: put a word (or regex) on the list next to the sound you want.
 */
(function () {
  'use strict';

  // Checked top to bottom; the first match wins. English + Spanish words.
  const KEYWORDS = [
    ['fart', /fart|flatulen|\btoots?\b|silent but deadly|cut(ting)? the cheese|whoopee|queef|\bpedos?\b|gases/i],
    ['burp', /burp|belch|eruct/i],
    ['flush', /poop|shit|diarrh|toilet|turd|\bcrap|flush|potty|urinal|\bcaca\b|diarrea|inodoro|\bbaño/i],
    ['kiss', /kiss|making out|make out|smooch|\bbes[oa]|besar/i],
    ['wolf', /sexy|naked|nude|shirtless|speedo|stripper|strip club|thong|lap dance|hot mailman|hot friend|desnud|sexi|tanga/i],
    ['explosion', /explo|on fire|wildfire|\bbomb|combust|volcano|lava|nuclear|fuego|volc[aá]n/i],
    ['siren', /police|\bcops?\b|arrest|\bfbi\b|jail|prison|mugshot|fraud|witness protection|hitman|polic[ií]a|c[aá]rcel/i],
    ['cash', /money|\$|\brich\b|lottery|\bbank|401\(k\)|\bcash|venmo|dinero|\bric[oa]s?\b|loter[ií]a|quincena/i],
    ['bark', /\bdogs?\b|pupp|\bbark|golden retriever|perr[oa]/i],
    ['buzz', /\bbees?\b|bees\?|wasps?|abeja|avispa|mosquito/i],
    ['honk', /goose|clown|honk|\bducks?\b|ganso|payaso|\bpato/i],
    ['snore', /\bnaps?\b|sleep|snor|asleep|siesta|dormi/i],
    ['boing', /bounc|trampoline|boob|jiggl|brinc|rebot/i],
    ['rimshot', /\bjokes?\b|\bpuns?\b|chiste/i],
    ['sad', /\bdeath|\bdie\b|dying|funeral|\bdead\b|\bsad\b|crying|\bcry\b|tears|lonely|alone|disappoint|regret|divorc|muert|morir|triste|llor/i],
  ];

  let ctx = null;
  let master = null;

  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.7;
    master.connect(ctx.destination);
    return ctx;
  }

  function unlock() {
    const c = ensure();
    if (c && c.state !== 'running') c.resume().catch(() => {});
  }
  function locked() {
    return !ctx || ctx.state !== 'running';
  }

  // ---------- building blocks ----------
  let noiseBuf = null;
  function noise() {
    if (!noiseBuf) {
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf;
    s.loop = true;
    return s;
  }
  function osc(type, f) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    return o;
  }
  function gain(v) {
    const g = ctx.createGain();
    g.gain.value = v;
    return g;
  }
  function filter(type, f, q) {
    const b = ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    if (q != null) b.Q.value = q;
    return b;
  }
  // attack/decay envelope on a gain node
  function env(g, t0, a, peak, hold, rel) {
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + a);
    g.gain.setValueAtTime(peak, t0 + a + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + hold + rel);
    return t0 + a + hold + rel;
  }
  function chain(...nodes) {
    for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
    return nodes[nodes.length - 1];
  }
  function run(src, t0, t1) {
    src.start(t0);
    src.stop(t1 + 0.05);
  }
  // a short tone with a pitch glide
  function tone(type, f0, f1, t0, dur, vol, out) {
    const o = osc(type, f0);
    o.frequency.setValueAtTime(f0, t0);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    const g = gain(0);
    chain(o, g, out || master);
    const end = env(g, t0, 0.01, vol, dur * 0.3, dur * 0.7);
    run(o, t0, end);
  }
  function hiss(t0, dur, vol, ftype, f, q, out) {
    const n = noise();
    const f1 = filter(ftype, f, q);
    const g = gain(0);
    chain(n, f1, g, out || master);
    const end = env(g, t0, 0.005, vol, 0, dur);
    run(n, t0, end);
    return f1;
  }

  // ---------- the sounds ----------
  const S = {
    fart(t) {
      const dur = 0.7 + Math.random() * 0.5;
      const o = osc('sawtooth', 90);
      o.frequency.setValueAtTime(110 + Math.random() * 30, t);
      o.frequency.linearRampToValueAtTime(65, t + dur);
      const lfo = osc('sine', 9 + Math.random() * 6);
      const lg = gain(25);
      chain(lfo, lg, o.frequency);
      const lp = filter('lowpass', 420, 4);
      const flutter = gain(0.5);
      const fl = osc('square', 22 + Math.random() * 10);
      const flg = gain(0.5);
      chain(fl, flg, flutter.gain);
      const g = gain(0);
      chain(o, lp, flutter, g, master);
      const end = env(g, t, 0.03, 0.9, dur * 0.6, dur * 0.4);
      hiss(t, dur, 0.15, 'bandpass', 300, 1);
      [o, lfo, fl].forEach((x) => run(x, t, end));
    },
    burp(t) {
      const o = osc('sawtooth', 95);
      o.frequency.setValueAtTime(100, t);
      o.frequency.linearRampToValueAtTime(70, t + 0.7);
      const bp = filter('bandpass', 520, 3);
      const trem = gain(0.6);
      const lfo = osc('square', 32);
      const lg = gain(0.4);
      chain(lfo, lg, trem.gain);
      const g = gain(0);
      chain(o, bp, trem, g, master);
      const end = env(g, t, 0.04, 1, 0.4, 0.3);
      [o, lfo].forEach((x) => run(x, t, end));
    },
    flush(t) {
      const f = hiss(t, 1.8, 0.6, 'bandpass', 900, 0.8);
      f.frequency.setValueAtTime(1400, t);
      f.frequency.exponentialRampToValueAtTime(250, t + 1.8);
      tone('sine', 300, 120, t + 0.2, 0.6, 0.2);
    },
    kiss(t) {
      tone('sine', 1400, 500, t, 0.08, 0.6);
      hiss(t, 0.06, 0.4, 'highpass', 3000, 0.7);
      tone('sine', 1500, 550, t + 0.25, 0.08, 0.5);
      hiss(t + 0.25, 0.06, 0.3, 'highpass', 3000, 0.7);
    },
    wolf(t) {
      const o = osc('sine', 900);
      o.frequency.setValueAtTime(800, t);
      o.frequency.exponentialRampToValueAtTime(2300, t + 0.32);
      o.frequency.setValueAtTime(900, t + 0.5);
      o.frequency.exponentialRampToValueAtTime(2100, t + 0.75);
      o.frequency.exponentialRampToValueAtTime(700, t + 1.15);
      const g = gain(0);
      chain(o, g, master);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.5, t + 0.05);
      g.gain.setValueAtTime(0.5, t + 0.32);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
      g.gain.exponentialRampToValueAtTime(0.5, t + 0.55);
      g.gain.setValueAtTime(0.5, t + 1.05);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
      run(o, t, t + 1.2);
    },
    cash(t) {
      hiss(t, 0.05, 0.5, 'highpass', 2000, 0.7);
      hiss(t + 0.08, 0.05, 0.5, 'highpass', 2000, 0.7);
      [2093, 2637, 3136].forEach((f, i) => tone('sine', f, f, t + 0.18 + i * 0.02, 0.9, 0.25));
    },
    siren(t) {
      const o = osc('triangle', 800);
      const lfo = osc('sine', 1.8);
      const lg = gain(220);
      chain(lfo, lg, o.frequency);
      const g = gain(0);
      chain(o, g, master);
      const end = env(g, t, 0.05, 0.45, 1.6, 0.3);
      [o, lfo].forEach((x) => run(x, t, end));
    },
    sad(t) {
      const notes = [196, 185, 175, 165];
      notes.forEach((f, i) => {
        const st = t + i * 0.42;
        const d = i === 3 ? 1.2 : 0.38;
        const o = osc('sawtooth', f);
        const vib = osc('sine', i === 3 ? 6 : 0.1);
        const vg = gain(i === 3 ? 4 : 0);
        chain(vib, vg, o.frequency);
        const lp = filter('lowpass', 900, 1);
        const g = gain(0);
        chain(o, lp, g, master);
        const end = env(g, st, 0.04, 0.45, d * 0.6, d * 0.4);
        [o, vib].forEach((x) => run(x, st, end));
      });
    },
    boing(t) {
      const o = osc('sine', 200);
      o.frequency.setValueAtTime(140, t);
      o.frequency.exponentialRampToValueAtTime(520, t + 0.12);
      const lfo = osc('sine', 14);
      const lg = gain(80);
      lg.gain.setValueAtTime(90, t);
      lg.gain.exponentialRampToValueAtTime(1, t + 0.8);
      chain(lfo, lg, o.frequency);
      const g = gain(0);
      chain(o, g, master);
      const end = env(g, t, 0.01, 0.6, 0.1, 0.7);
      [o, lfo].forEach((x) => run(x, t, end));
    },
    explosion(t) {
      const f = hiss(t, 2.0, 1, 'lowpass', 900, 0.5);
      f.frequency.setValueAtTime(1200, t);
      f.frequency.exponentialRampToValueAtTime(80, t + 2);
      tone('sine', 90, 30, t, 1.0, 0.9);
    },
    bark(t) {
      [0, 0.28].forEach((d) => {
        const o = osc('sawtooth', 420);
        o.frequency.setValueAtTime(480, t + d);
        o.frequency.exponentialRampToValueAtTime(260, t + d + 0.12);
        const bp = filter('bandpass', 900, 1.5);
        const g = gain(0);
        chain(o, bp, g, master);
        const end = env(g, t + d, 0.01, 0.8, 0.04, 0.1);
        run(o, t + d, end);
        hiss(t + d, 0.1, 0.25, 'bandpass', 1500, 1);
      });
    },
    buzz(t) {
      [220, 224].forEach((f) => {
        const o = osc('sawtooth', f);
        const lfo = osc('sine', 7);
        const lg = gain(15);
        chain(lfo, lg, o.frequency);
        const lp = filter('lowpass', 1400, 1);
        const g = gain(0);
        chain(o, lp, g, master);
        const end = env(g, t, 0.1, 0.25, 1.1, 0.3);
        [o, lfo].forEach((x) => run(x, t, end));
      });
    },
    honk(t) {
      [0, 0.32].forEach((d) => {
        [310, 316].forEach((f) => {
          const o = osc('square', f);
          const bp = filter('bandpass', 1100, 2);
          const g = gain(0);
          chain(o, bp, g, master);
          const end = env(g, t + d, 0.02, 0.35, 0.18, 0.06);
          run(o, t + d, end);
        });
      });
    },
    snore(t) {
      const f = hiss(t, 1.4, 0.0001, 'lowpass', 350, 3);
      const n = noise();
      const lp = filter('lowpass', 300, 4);
      const trem = gain(0.5);
      const lfo = osc('square', 26);
      const lg = gain(0.5);
      chain(lfo, lg, trem.gain);
      const g = gain(0);
      chain(n, lp, trem, g, master);
      const end = env(g, t, 0.5, 0.9, 0.3, 0.6);
      [n, lfo].forEach((x) => run(x, t, end));
      void f;
    },
    rimshot(t) {
      tone('sine', 220, 120, t, 0.18, 0.8);
      tone('sine', 170, 95, t + 0.16, 0.2, 0.8);
      hiss(t + 0.38, 0.9, 0.35, 'highpass', 6000, 0.7);
    },
    ding(t) {
      tone('sine', 1318, 1318, t, 1.0, 0.35);
      tone('sine', 2637, 2637, t, 0.6, 0.12);
    },
    applause(t) {
      for (let i = 0; i < 90; i++) {
        const st = t + Math.random() * 2.2;
        const v = 0.25 * (1 - (st - t) / 2.6);
        hiss(st, 0.03 + Math.random() * 0.03, Math.max(0.02, v), 'bandpass', 1500 + Math.random() * 1500, 1.2);
      }
    },
    fanfare(t) {
      const seq = [
        [523, 0, 0.15],
        [659, 0.15, 0.15],
        [784, 0.3, 0.15],
        [1047, 0.45, 0.8],
      ];
      seq.forEach(([f, d, len]) => {
        [f, f * 1.005].forEach((ff) => {
          const o = osc('sawtooth', ff);
          const lp = filter('lowpass', 2500, 1);
          const g = gain(0);
          chain(o, lp, g, master);
          const end = env(g, t + d, 0.02, 0.2, len * 0.7, len * 0.3);
          run(o, t + d, end);
        });
      });
    },
    drumroll(t) {
      for (let i = 0; i < 30; i++) hiss(t + i * 0.04, 0.035, 0.08 + (i / 30) * 0.3, 'bandpass', 2500, 0.8);
      hiss(t + 1.25, 1.0, 0.4, 'highpass', 5000, 0.7);
    },
  };

  function play(name) {
    const c = ensure();
    if (!c || !S[name]) return;
    if (c.state !== 'running') c.resume().catch(() => {});
    (window.__sounds = window.__sounds || []).push(name);
    try {
      S[name](c.currentTime + 0.03);
    } catch (e) {}
  }

  function match(text) {
    for (const [name, re] of KEYWORDS) if (re.test(text)) return name;
    return null;
  }

  function forText(text) {
    const name = match(text || '');
    if (name) play(name);
    return name;
  }

  window.Sounds = { play, forText, match, unlock, locked, names: Object.keys(S), KEYWORDS };
})();
