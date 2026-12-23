// Track · música da retrospectiva: composta e tocada aqui mesmo (Web Audio), sem arquivo de som nem música de ninguém.
// Duas músicas (`SONGS`): a do mês, leve, e a do ano, mais festiva. Três trilhas de 8 compassos são calculadas uma vez (OfflineAudioContext) e depois só se repetem: tocar quase não gasta
// processador. Cada tela tem 3 compassos (6,5 s), então a troca cai no tempo. `mood` sobe ou tira as trilhas.
export const BEAT = 6.5 / 12; // segundos por tempo (~111 por minuto)
const RATE = 32000, BARS = 8, LOOP = BARS * 4 * BEAT, TAIL = 2, VOLUME = 0.55;
const hz = (n) => 440 * 2 ** ((n - 69) / 12); // nota MIDI → frequência
// dois compassos por acorde (ré maior no mês, fá maior no ano); `tune` = [tempo, nota, duração em tempos]
const MONTH = { key: 62, chords: [[62, 66, 69, 73], [59, 62, 66, 69], [55, 59, 62, 66], [57, 61, 64, 71]], root: [38, 35, 31, 33], tune: [[0, 81, .5], [.75, 78, .5], [1.5, 81, .5], [2, 83, 1], [3.5, 81, .5], [4, 78, 1], [5.5, 76, .5], [6, 74, 1.5],
  [8, 78, .5], [8.75, 74, .5], [9.5, 78, .5], [10, 81, 1], [11.5, 78, .5], [12, 76, 1], [13.5, 74, .5], [14, 71, 1.5],
  [16, 74, .5], [16.75, 76, .5], [17.5, 78, .5], [18, 83, 1], [19.5, 81, .5], [20, 78, 1], [21.5, 81, .5], [22, 83, 1.5],
  [24, 85, .75], [25, 83, .75], [26, 81, .75], [27, 78, .75], [28, 76, 1], [29, 78, 1], [30, 81, 1.75]] };
const YEAR = { key: 65, party: true, chords: [[58, 62, 65, 69], [60, 64, 67, 74], [57, 60, 64, 67], [62, 65, 69, 76]], root: [34, 36, 33, 38], tune: [[0, 77, .75], [.75, 79, .75], [1.5, 81, 1], [3, 77, .5], [3.5, 79, .5], [4, 81, 1.5], [5.5, 84, .5], [6, 82, 1.5],
  [8, 79, .75], [8.75, 81, .75], [9.5, 82, 1], [11, 79, .5], [11.5, 81, .5], [12, 82, 1.5], [13.5, 86, .5], [14, 84, 1.5],
  [16, 84, .75], [16.75, 81, .75], [17.5, 79, 1], [19, 76, .5], [19.5, 79, .5], [20, 81, 1.5], [21.5, 79, .5], [22, 76, 1.5],
  [24, 77, .75], [24.75, 81, .75], [25.5, 84, 1], [27, 81, .5], [27.5, 84, .5], [28, 86, 2], [30, 84, .5], [30.5, 81, .5], [31, 79, .75]] };
const SONGS = { month: MONTH, year: YEAR };

function voice(ac, out, type, f, at, len, vol, { attack = .005, cut = 0, cents = 0 } = {}) {
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.value = f; o.detune.value = cents;
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(vol, at + attack);
  g.gain.exponentialRampToValueAtTime(.0008, at + len);
  let to = g;
  if (cut) { to = ac.createBiquadFilter(); to.type = "lowpass"; to.frequency.setValueAtTime(cut, at); to.frequency.exponentialRampToValueAtTime(cut / 4, at + len); g.connect(to); }
  o.connect(g); to.connect(out);
  o.start(at); o.stop(at + len + .02);
}

function hiss(ac, out, at, len, vol, cut) {
  const n = Math.ceil(len * RATE), b = ac.createBuffer(1, n, RATE), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3;
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = b; f.type = "highpass"; f.frequency.value = cut; g.gain.value = vol;
  s.connect(f); f.connect(g); g.connect(out); s.start(at);
}

const PARTS = {
  // cama de acordes e o dedilhado: toca sempre
  base(ac, out, { chords, party }) {
    for (let bar = 0; bar < BARS; bar++) {
      const ch = chords[bar >> 1], t = bar * 4 * BEAT;
      if (bar % 2 === 0) ch.forEach((n) => [-6, 6].forEach((c) => voice(ac, out, "sawtooth", hz(n), t, 8.2 * BEAT, .045, { attack: .25, cut: 1500, cents: c })));
      if (party) { // ano: acordes em golpes, no contratempo
        [0, .75, 1.5, 2.5, 3.25].forEach((p) => ch.forEach((n) => voice(ac, out, "sawtooth", hz(n + 12), t + p * BEAT, .3, .05, { cut: 2600 })));
        continue;
      }
      for (let i = 0; i < 8; i++) voice(ac, out, "triangle", hz(ch[[0, 2, 1, 3, 2, 1, 3, 2][i]] + 12), t + i * BEAT / 2, .42, i % 2 ? .09 : .13);
    }
  },
  // bumbo, palma, chimbal e baixo
  beat(ac, out, { root, party }) {
    for (let k = 0; k < BARS * 4; k++) {
      const t = k * BEAT, o = ac.createOscillator(), g = ac.createGain();
      o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(46, t + .11);
      g.gain.setValueAtTime(.3, t); g.gain.exponentialRampToValueAtTime(.001, t + .3);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + .32);
      if (k % 2) { hiss(ac, out, t, .16, .12, 1300); hiss(ac, out, t + .012, .12, .07, 1800); }
      hiss(ac, out, t + BEAT / 2, .06, .05, 7000);
      const r = root[k >> 3];
      if (party) { // baixo em oitavas, chimbal aberto e uma virada no último compasso
        [0, .5].forEach((p) => voice(ac, out, "sawtooth", hz(r + (p ? 12 : 0)), t + p * BEAT, .24, .13, { cut: 700 }));
        hiss(ac, out, t + BEAT / 2, .16, .05, 6000);
        if (k >= BARS * 4 - 2) for (let j = 0; j < 4; j++) hiss(ac, out, t + j * BEAT / 4, .09, .05 + j * .02, 1500);
        voice(ac, out, "sine", hz(r), t, .3, .1);
        continue;
      }
      [[.5, .4], [.75, .22]].forEach(([p, len]) => voice(ac, out, "sawtooth", hz(r), t + p * BEAT, len, .11, { cut: 520 }));
      voice(ac, out, "sine", hz(r), t, .3, .1);
    }
  },
  // a melodia, com um eco curto
  lead(ac, out, { tune }) {
    const echo = ac.createDelay(1), back = ac.createGain(), wet = ac.createGain();
    echo.delayTime.value = BEAT * .75; back.gain.value = .32; wet.gain.value = .3;
    out.connect(echo); echo.connect(back); back.connect(echo); echo.connect(wet); wet.connect(ac.destination);
    tune.forEach(([b, n, len]) => {
      voice(ac, out, "square", hz(n), b * BEAT, len * BEAT + .18, .085, { cut: 3600 });
      voice(ac, out, "triangle", hz(n + 12), b * BEAT, len * BEAT + .1, .08);
    });
  },
};

const ready = {};
// a sobra depois do fim volta para o começo: a emenda da repetição não se ouve
async function render(part, song) {
  const ac = new OfflineAudioContext(1, Math.ceil((LOOP + TAIL) * RATE), RATE), out = ac.createGain();
  out.connect(ac.destination);
  part(ac, out, song);
  const raw = (await ac.startRendering()).getChannelData(0), n = Math.round(LOOP * RATE), buf = new AudioBuffer({ length: n, sampleRate: RATE, numberOfChannels: 1 }), d = buf.getChannelData(0);
  d.set(raw.subarray(0, n));
  for (let i = n; i < raw.length; i++) d[i - n] += raw[i];
  return buf;
}
const stems = (k) => (ready[k] ||= Promise.all(Object.values(PARTS).map((p) => render(p, SONGS[k]))).catch((e) => { delete ready[k]; throw e; }));

/** Música de uma retrospectiva aberta (`kind` = month | year). `start` devolve false se o navegador não deixou tocar. */
export function recapTune(kind = "month") {
  let ac = null, out = null, gains = [], level = [1, 0, 0], on = false;
  const apply = (s = .8) => gains.forEach((g, i) => g.gain.setTargetAtTime(level[i], ac.currentTime, s / 3));
  return {
    kind,
    get on() { return on; },
    async start() {
      on = true;
      try {
        if (!ac) {
          ac = new AudioContext();
          const bufs = await stems(kind);
          if (!on || !ac) return false;
          const squash = ac.createDynamicsCompressor();
          out = ac.createGain(); out.gain.value = 0;
          out.connect(squash); squash.connect(ac.destination);
          const t = ac.currentTime + .05;
          gains = bufs.map((b, i) => {
            const s = ac.createBufferSource(), g = ac.createGain();
            s.buffer = b; s.loop = true; g.gain.value = level[i];
            s.connect(g); g.connect(out); s.start(t);
            return g;
          });
        }
        await Promise.race([ac.resume(), new Promise((r) => setTimeout(r, 400))]);
        if (ac?.state !== "running") throw new Error("sem permissão para tocar");
        out.gain.setTargetAtTime(VOLUME, ac.currentTime, .15);
        return true;
      } catch { on = false; return false; }
    },
    stop() { on = false; if (ac && out) out.gain.setTargetAtTime(0, ac.currentTime, .08); setTimeout(() => { if (!on) ac?.suspend(); }, 350); },
    hold(wait) { if (on && ac) { if (wait) ac.suspend(); else ac.resume(); } },
    /** 0 = só a base, 1 = com a batida, 2 = tudo */
    mood(n) { level = [1, n > 0 ? 1 : 0, n > 1 ? 1 : 0]; if (gains.length) apply(); },
    /** brilho curto na troca de tela */
    ding(n) {
      if (!on || !out || ac.state !== "running") return;
      [0, 4, 7].forEach((k, i) => voice(ac, out, "sine", hz(SONGS[kind].key + 24 + [0, 2, 4, 7, 9][n % 5] + k), ac.currentTime + i * .07, .5, .07));
    },
    end() { on = false; const a = ac, o = out; ac = out = null; gains = []; if (!a) return; if (o) o.gain.setTargetAtTime(0, a.currentTime, .12); setTimeout(() => a.close().catch(() => {}), 600); },
  };
}
