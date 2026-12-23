// Sons do site, feitos na hora pelo navegador (Web Audio): nenhum arquivo para baixar. No latido, cão pequeno late mais fino e mais curto.
const PITCH = { rottweiler: 1, dalmata: 1.08, husky: 1.05, vira: 1.18, pitbull: 1.12, poodle: 1.35, beagle: 1.3, pug: 1.6, pinscher: 1.95, lhasa: 1.75, shihtzu: 1.8, spitz: 2, salsicha: 1.65, yorkshire: 2.1 };
let ctx = null, noise = null;
export const sound = { on: localStorage.getItem("track.som") !== "0", set(v) { this.on = v; localStorage.setItem("track.som", v ? "1" : "0"); } };

// O navegador só libera som depois de um toque ou clique na página
const wake = () => { ctx ||= new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state !== "running") ctx.resume().catch(() => {}); };
if (window.AudioContext || window.webkitAudioContext) ["click", "touchend", "keydown"].forEach((e) => addEventListener(e, wake, { passive: true, capture: true }));

// Os mesmos toques do programa (chime em web/static/core.js): done = concluiu, level = subiu de nível, ach = conquista
export function chime(kind = "done", to = ctx, at = 0) {
  if (!to || (to === ctx && (!sound.on || document.hidden))) return;
  if (to === ctx && ctx.state !== "running") { const t0 = Date.now(); ctx.resume().then(() => { if (ctx.state === "running" && Date.now() - t0 < 600) chime(kind); }).catch(() => {}); return; } // primeiro toque na página
  (kind === "level" ? [523, 659, 784, 1047] : kind === "ach" ? [784, 988, 1175] : [659, 988]).forEach((f, i) => {
    const o = to.createOscillator(), g = to.createGain(), t = (at || to.currentTime) + i * .09; o.type = "triangle"; o.frequency.value = f;
    g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.18, t + .02); g.gain.exponentialRampToValueAtTime(.0001, t + .35); o.connect(g).connect(to.destination); o.start(t); o.stop(t + .4); });
}

export function woof(breed, n = 0, to = ctx, at = 0) { // to e at: usados para gravar e conferir o som
  if (!to || (to === ctx && (!sound.on || document.hidden || ctx.state !== "running"))) return false;
  const k = (PITCH[breed] || 1.3) * (n % 2 ? .94 : 1), t = (at || to.currentTime) + .01, d = .36 / Math.sqrt(k), f = 215 * k, q = Math.sqrt(k);
  if (!noise || noise.sampleRate !== to.sampleRate) { noise = to.createBuffer(1, to.sampleRate / 2, to.sampleRate); const a = noise.getChannelData(0); for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1; }
  const out = to.createGain(), mix = to.createGain(), clip = to.createWaveShaper(); clip.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh((i / 128 - 1) * 2.2));
  out.gain.setValueAtTime(.0001, t); out.gain.exponentialRampToValueAtTime(.3, t + .014); out.gain.setValueAtTime(.3, t + d * .4); out.gain.exponentialRampToValueAtTime(.0008, t + d);
  // boca: abre e fecha, "au"
  [[620, 1050, 480, 3, 1.5], [1250, 1750, 900, 4, .8], [2900, 3100, 2500, 5, .28]].forEach(([a, b, c, Q, g]) => { const b1 = to.createBiquadFilter(), v = to.createGain(); b1.type = "bandpass"; b1.Q.value = Q; v.gain.value = g;
    b1.frequency.setValueAtTime(a * q, t); b1.frequency.linearRampToValueAtTime(b * q, t + d * .28); b1.frequency.linearRampToValueAtTime(c * q, t + d); mix.connect(b1).connect(v).connect(clip); });
  const low = to.createBiquadFilter(); low.type = "lowpass"; low.frequency.value = 420 * q; mix.connect(low).connect(clip); clip.connect(out).connect(to.destination);
  // garganta: duas vozes quase iguais, que sobem e descem, mais o sopro
  [1, 1.013].forEach((m) => { const o = to.createOscillator(), v = to.createGain(); o.type = "sawtooth"; v.gain.value = .4; o.frequency.setValueAtTime(f * .8 * m, t); o.frequency.exponentialRampToValueAtTime(f * 1.75 * m, t + d * .24); o.frequency.exponentialRampToValueAtTime(f * .72 * m, t + d); o.connect(v).connect(mix); o.start(t); o.stop(t + d + .02); });
  const s = to.createBufferSource(), v = to.createGain(); s.buffer = noise; v.gain.setValueAtTime(.38, t); v.gain.exponentialRampToValueAtTime(.09, t + d * .8); s.connect(v).connect(mix); s.start(t, Math.random() * .1); s.stop(t + d + .02);
  return true;
}
