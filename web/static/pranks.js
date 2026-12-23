// Track · travessuras: o que cada uma deixa à vista por algumas horas (marcas) e a cena de cada uma.
// Desenhos próprios em SVG. Quem decide quais marcas valem é o programa (team.py, `_marks`).
import { api, h, toast } from "./core.js";
import { mascot, mascotBackSVG, petReact, petSpots } from "./mascot.js";

export const still = () => document.documentElement.classList.contains("pet-still") || matchMedia("(prefers-reduced-motion: reduce)").matches;

// ============================================================ marcas
// [emoji, como está, botão curto, dica do botão, palavra ao tirar]
export const MARK = {
  balloon: ["🎈", "com um balão amarrado", "estourar", "Estourar o balão", "POP!"],
  water: ["💦", "ainda pingando", "secar", "Se secar", "Sequinho!"],
  dig: ["🕳️", "com um buraco no degrau", "tapar", "Tapar o buraco", "Pronto!"],
  ball: ["🎾", "com a bolinha no degrau", "guardar", "Guardar a bolinha", "Minha!"],
  snowball: ["❄️", "com neve na cabeça", "limpar", "Limpar a neve", "Brrr!"],
  confetti: ["🎊", "com confete por todo lado", "varrer", "Varrer o confete", "Limpinho!"],
  sock: ["🧦", "exibindo uma meia", "pegar de volta", "Pegar a meia de volta", "É minha!"],
  steal: ["🦴", "com um osso que não é seu", "pegar de volta", "Pegar o osso de volta", "É meu!"],
};

const INK = "#2b1a10";
const BALLOON = `<path d="M0 34C-4 46 4 52 -1 64" fill="none" stroke="#e9e2d6" stroke-width="2"/><path d="M-5 36L5 36L0 28Z" fill="#b3202f" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
  <ellipse cx="0" cy="2" rx="23" ry="28" fill="#e5384a" stroke="${INK}" stroke-width="2.4"/><path d="M-13 -4C-13 -13 -8 -18 -2 -19" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".75"/>`;
const SOCK = `<path d="M-10 -20H10V8C10 12 14 14 20 16C28 19 27 31 17 31H-1C-8 31 -10 26 -10 20Z" fill="#f4f1ea" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
  <path d="M-10 -20H10V-12H-10Z" fill="#3f7fd0" stroke="${INK}" stroke-width="2.4"/><path d="M-9 -5H9M-9 3H9" stroke="#3f7fd0" stroke-width="4"/><path d="M17 31C27 31 28 20 21 16.500C15 19 13 26 17 31Z" fill="#3f7fd0"/>`;
const BONE = `<path d="M-22 -5C-22 -14 -35 -14 -34 -5C-42 -3 -40 9 -32 7C-30 14 -20 12 -21 5H21C20 12 30 14 32 7C40 9 42 -3 34 -5C35 -14 22 -14 22 -5Z" fill="#fffaf0" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"/>`;
const BALL = `<circle r="10" fill="#cfe23a" stroke="${INK}" stroke-width="1.8"/><path d="M-8.500 -4C-3 -2 -3 5 -7 7M8.500 -4C3 -2 3 5 7 7" fill="none" stroke="#fff" stroke-width="1.8"/>`;
const SNOW = `<circle r="11" fill="#f7fbff" stroke="#9db6d3" stroke-width="1.8"/><path d="M-5 4C-2 7 4 7 6 3" fill="none" stroke="#c7d8ec" stroke-width="2" stroke-linecap="round"/>`;
const COLORS = ["#e5384a", "#f5c542", "#3f7fd0", "#4caf50", "#b465d8", "#ff8a3d"];
const drop = (x, y, k = 1) => `<path transform="translate(${x} ${y}) scale(${k})" d="M0 -8C5 -1 6 2 6 4A6 6 0 0 1 -6 4C-6 2 -5 -1 0 -8Z" fill="#5db8f5" stroke="#2c86c8" stroke-width="1.4"/>`;
// papeizinhos sempre no mesmo lugar (a tela se refaz e eles não podem pular)
const bits = (n, x0, y0, w, hh, s) => Array.from({ length: n }, (_, i) => {
  const a = ((i * 73 + 17) % 101) / 101, b = ((i * 37 + 5) % 97) / 97;
  return `<rect x="${(x0 + a * w).toFixed(1)}" y="${(y0 + b * hh).toFixed(1)}" width="${s}" height="${s * 0.6}" rx="1" fill="${COLORS[i % 6]}" transform="rotate(${(i * 47) % 180} ${(x0 + a * w).toFixed(1)} ${(y0 + b * hh).toFixed(1)})"/>`;
}).join("");

// no cachorro: mesmo espaço do desenho dele (200x200)
const ON_DOG = {
  balloon: `<g class="pm-sway"><path d="M126 150C150 136 166 116 175 102" fill="none" stroke="#e9e2d6" stroke-width="2"/><g transform="translate(176 26) scale(1.2)">${BALLOON}</g></g>`,
  water: `<path d="M62 52C70 44 78 60 84 50C92 42 100 58 108 49C116 42 124 58 136 50" fill="none" stroke="#7cc8fa" stroke-width="5" stroke-linecap="round" opacity=".85"/>
    <g class="pm-drip">${drop(58, 88)}</g><g class="pm-drip d2">${drop(143, 96)}</g><g class="pm-drip d3">${drop(76, 140, 0.9)}</g><g class="pm-drip d4">${drop(124, 134, 0.9)}</g>`,
  snowball: `<path d="M60 52C58 36 76 22 100 22C124 22 142 36 140 52C134 60 128 50 120 55C113 61 108 51 100 55C92 61 86 51 79 55C71 60 66 58 60 52Z" fill="#f7fbff" stroke="#9db6d3" stroke-width="2.2" stroke-linejoin="round"/><circle cx="62" cy="150" r="7" fill="#f7fbff"/><circle cx="136" cy="144" r="8" fill="#f7fbff"/>`,
  confetti: bits(18, 40, 24, 116, 130, 11),
  sock: `<g class="pm-hang"><g transform="translate(98 128) scale(1.05)">${SOCK}</g></g>`,
  steal: `<g transform="translate(100 106) rotate(-5)">${BONE}</g>`,
};
// no degrau: 120x40, com a borda de cima do degrau em y = 12
const ON_STEP = {
  water: `<path d="M2 12C12 6 34 9 60 8S110 6 118 12C118 16 112 15 110 16V25A3.500 3.500 0 0 1 103 25V17H78V21A3 3 0 0 1 72 21V17H30V30A3.500 3.500 0 0 1 23 30V17C12 17 2 17 2 12Z" fill="#6cc0f7" stroke="#2c86c8" stroke-width="1.4" stroke-linejoin="round"/><path d="M14 11.500C24 9.500 38 11 48 10.500" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity=".8"/>`,
  dig: `<path d="M30 17L26 26L31 31L28 38M42 17L46 25L43 30" fill="none" stroke="#3b2416" stroke-width="1.6" opacity=".55"/><ellipse cx="32" cy="13" rx="25" ry="6.500" fill="#2a170c"/><path d="M7 13A25 6.500 0 0 1 57 13" fill="none" stroke="#7a4a24" stroke-width="3"/>
    <path d="M78 13C82 -2 92 -7 98 -2C106 -2 112 6 116 13Z" fill="#8a5a2b" stroke="#54310f" stroke-width="1.6" stroke-linejoin="round"/><g fill="#54310f"><circle cx="93" cy="5" r="1.800"/><circle cx="103" cy="7" r="1.600"/><circle cx="70" cy="11" r="2.500"/><circle cx="63" cy="12" r="1.800"/></g>`,
  ball: `<g transform="translate(106 2)">${BALL}</g>`,
  snowball: `<path d="M-1 14C2 2 18 5 26 4C38 -1 46 5 60 4S86 0 96 4C108 3 120 4 121 14C118 22 112 15 106 18C100 24 94 16 86 18C78 26 70 17 60 18C50 22 46 16 38 18C30 27 22 17 14 19C6 22 0 20 -1 14Z" fill="#f7fbff" stroke="#9db6d3" stroke-width="1.400"/>`,
  confetti: bits(22, 2, 5, 114, 9, 6),
};
const svg = (cls, box, inner) => h("span", { class: "pm " + cls, "aria-hidden": "true", html: `<svg viewBox="${box}">${inner}</svg>` });

/** Desenha a marca: `dog` = quadro do tamanho do cachorro; `step` = o degrau (no pódio) ou `null` (casinha: vai no chão). */
export function putMark(kind, dog, step, { id = "", onClick, title } = {}) {
  const els = [];
  dog = dog.querySelector(".mascot.lead") || dog; // mais de um cachorro: no principal
  const pup = dog.querySelector(".pup")?.dataset || {}, at = { water: pup.hat, snowball: pup.hat, steal: pup.face, sock: pup.face }[kind]; // raça de lado: a cabeça não fica no meio
  if (ON_DOG[kind]) els.push(dog.appendChild(svg(`pm-dog pm-${kind}`, "0 0 200 200", at ? `<g transform="${at}">${ON_DOG[kind]}</g>` : ON_DOG[kind])));
  if (ON_STEP[kind]) els.push(step ? step.querySelector(".rk-block").appendChild(svg("pm-step", "0 0 120 40", ON_STEP[kind]))
    : dog.appendChild(svg("pm-floor", "0 -8 120 24", ON_STEP[kind])));
  for (const el of els) {
    el.dataset.mark = id;
    if (onClick) {
      el.classList.add("mine");
      el.title = title;
      el.addEventListener("pointerdown", (e) => e.stopPropagation());
      el.addEventListener("click", (e) => { e.stopPropagation(); e.preventDefault(); onClick(els); });
    }
  }
  if (kind === "dig" && step) step.classList.add("sunk");
  return { els, remove: () => { els.forEach((e) => e.remove()); if (kind === "dig" && step) step.classList.remove("sunk"); } };
}

/** Tirar a marca (só quem levou). `done` refaz a tela; devolve se deu certo. */
export async function clearMark(m, els, done) {
  const anims = still() ? [] : els.map((el) => el.animate(m.kind === "balloon" ? [{ transform: "none" }, { transform: "scale(1.15)", offset: 0.5 }, { transform: "scale(1.3)", opacity: 0 }]
    : [{ opacity: 1 }, { opacity: 0, transform: "translateY(8px)" }], { duration: 320, fill: "forwards" }));
  try {
    await api("DELETE", `/api/team/marks/${encodeURIComponent(m.id)}`);
    toast(`${MARK[m.kind][0]} ${MARK[m.kind][4]}`, "", { ms: 1600, kind: "ok" });
    await Promise.all(anims.map((a) => a.finished.catch(() => {})));
    done?.();
    return true;
  } catch { anims.forEach((a) => a.cancel()); return false; }  // o api() já avisou
}

// ============================================================ cenas
const SIZE = 72;
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const rnd = (a, b) => a + Math.random() * (b - a);

function makeStage(box, podium) {
  const W = podium.offsetWidth, H = podium.offsetHeight;
  const rel = (el) => { const a = el.getBoundingClientRect(), p = podium.getBoundingClientRect(); return { x: a.left - p.left, y: a.top - p.top, w: a.width, h: a.height }; };
  // peça solta (SVG centrado em 0,0) numa posição
  const sprite = (inner, size, x, y) => {
    const el = h("span", { class: "pf-sprite", style: { width: `${size}px`, height: `${size}px` }, html: `<svg viewBox="-50 -50 100 100">${inner}</svg>` });
    el.at = (px, py, rot = 0, k = 1) => `translate(${px - size / 2}px, ${py - size / 2}px) rotate(${rot}deg) scale(${k})`;
    el.style.transform = el.at(x, y);
    box.append(el);
    return el;
  };
  // [x, y, giro, escala] em sequência; `t` = momento de cada ponto (0 a 1)
  const move = async (el, pts, ms, easing = "linear", t = null) => {
    el.animate(pts.map((p, i) => ({ transform: el.at(...p), ...(t ? { offset: t[i] } : {}) })), { duration: ms, easing, fill: "forwards" });
    await wait(ms);
  };
  const word = (text, x, y, big = 1) => {
    const el = h("span", { class: "pf-word", style: { left: `${Math.max(34, Math.min(W - 34, x))}px`, top: `${Math.max(0, y)}px` } }, text);
    box.append(el);
    el.animate([{ opacity: 0, transform: "translateX(-50%) scale(.4) rotate(-6deg)" }, { opacity: 1, transform: `translateX(-50%) scale(${1.15 * big}) rotate(3deg)`, offset: 0.18 }, { opacity: 1, transform: `translateX(-50%) scale(${big})`, offset: 0.7 },
      { opacity: 0, transform: `translate(-50%, -16px) scale(${big})` }], { duration: 1250, fill: "forwards" }).onfinish = () => el.remove();
  };
  // pedacinhos com gravidade (terra, gotas, neve, confete): todos numa tela só, desenhada pelo processador. Eram dezenas
  // de elementos animados, uma camada na placa de vídeo para cada um, e no PC da empresa isso derrubava a placa (0.8.12)
  const EDGE = 16, cv = h("canvas", { class: "pf-bits", width: W + EDGE * 2, height: H + EDGE * 2, style: { left: `${-EDGE}px`, top: `${-EDGE}px` } });
  const ctx = cv.getContext("2d", { willReadFrequently: true });
  let live = [];
  const paint = (now) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    live = live.filter((b) => now - b.t0 < b.d);
    for (const b of live) {
      const sec = Math.max(0, now - b.t0) / 1000, t = (sec * 1000) / b.d;
      ctx.setTransform(1, 0, 0, 1, EDGE + b.x + b.vx * sec, EDGE + b.y - b.vy * sec + (b.g * sec * sec) / 2);
      ctx.rotate((b.r * t * Math.PI) / 180);
      ctx.globalAlpha = t > 0.8 ? (1 - t) * 5 : 1;
      ctx.fillStyle = b.color;
      if (b.round) { ctx.beginPath(); ctx.arc(0, 0, b.s / 2, 0, 7); ctx.fill(); } else ctx.fillRect(-b.s / 2, -b.s * 0.275, b.s, b.s * 0.55);
    }
    if (live.length && box.isConnected) requestAnimationFrame(paint); else cv.remove();
  };
  const burst = (x, y, n, { ang = [0, 360], v = [40, 110], g = 260, ms = 800, size = [4, 8], color = ["#5db8f5"], round = true, spin = 0 } = {}) => {
    const t0 = performance.now(), idle = !live.length;
    for (let i = 0; i < n; i++) {
      const a = (rnd(...ang) * Math.PI) / 180, sp = rnd(...v);
      live.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g, t0, d: ms * rnd(0.75, 1.15), s: rnd(...size), r: rnd(-spin, spin), color: color[i % color.length], round });
    }
    if (idle) { box.append(cv); requestAnimationFrame(paint); }
  };
  // camada de linhas (jato d'água, ondas de som)
  const lines = h("span", { class: "pf-lines", html: `<svg width="${W}" height="${H}"></svg>` });
  box.append(lines);
  const line = (attrs) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", attrs.r == null ? "path" : "circle");
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    lines.firstElementChild.append(el);
    return el;
  };
  return { box, W, H, rel, sprite, move, word, burst, line };
}

// o cachorro de quem aprontou, no chão em frente ao pódio
function makeActor(s, p, x) {
  const pet = p.pet || {};
  const opts = { breed: pet.breed || "vira", color: pet.color || "", extra: pet.extra || {}, gender: pet.gender || "", look: pet.look || 0 };
  const dog = mascot(pet.level || 1, SIZE, "live", { ...opts, outfit: { ...pet.outfit, bg: "none", toy: null } });
  // raça de lado vira para onde anda
  let way = 0;
  const face = (dir) => {
    if (dir === way || !dog.querySelector("[data-at]")) return;
    way = dir;
    dog.innerHTML = mascot(pet.level || 1, SIZE, "", { ...opts, outfit: { ...pet.outfit, bg: "none", toy: null }, way: -dir }).innerHTML;
  };
  const back = h("span", { class: "mascot live pf-back", hidden: true, style: { width: `${SIZE}px`, height: `${SIZE}px` }, html: mascotBackSVG(pet.look || pet.level || 1, { ...opts, outfit: pet.outfit }) });
  const body = h("span", { class: "pf-body" }, dog, back);
  const el = h("div", { class: "pf-dog", style: { transform: `translateX(${x}px)` } }, body);
  s.box.append(el);
  const a = {
    el, body, dog, x,
    mouth: () => { const [mx, my] = petSpots(dog).mouth; return [a.x + SIZE * mx, s.H + 4 - SIZE * (1 - my)]; },
    // anda dando pulinhos; `sneak` = na ponta da pata, com paradas
    async go(to, ms, { hop = 8, sneak = false, dust = false } = {}) {
      const dir = Math.sign(to - a.x) || 1, n = Math.max(2, Math.round(ms / (sneak ? 420 : 230)));
      body.animate(sneak ? [{ transform: "none" }, { transform: `translateY(-3px) rotate(${5 * dir}deg) scale(.96, 1.06)`, offset: 0.4 }, { transform: "scale(1.06, .9)", offset: 0.75 }, { transform: "none" }]
        : [{ transform: `rotate(${3 * dir}deg)` }, { transform: `translateY(-${hop}px) rotate(${6 * dir}deg)` }, { transform: `rotate(${3 * dir}deg)` }], { duration: ms / n, iterations: n });
      face(dir);
      const from = a.x;
      el.animate([{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }], { duration: ms, fill: "forwards", easing: sneak ? `steps(${n * 3})` : "linear" });
      if (dust) for (let i = 0; i < 5; i++) setTimeout(() => s.burst(from + (to - from) * (i / 5) + SIZE / 2, s.H, 3, { ang: [60, 120], v: [10, 40], g: 20, ms: 500, size: [6, 11], color: ["#cbbfae", "#ddd3c4"] }), (ms * i) / 5);
      await wait(ms);
      a.x = to;
    },
    act: (frames, ms, n = 1) => { body.animate(frames, { duration: ms, iterations: n }); return wait(ms * n); },
    jump: (hh = 16, ms = 380, n = 1) => a.act([{ transform: "scale(1.08, .88)" }, { transform: `translateY(-${hh}px) scale(.95, 1.08)`, offset: 0.45 }, { transform: "scale(1.06, .92)", offset: 0.9 }, { transform: "none" }], ms, n),
    laugh: () => a.act([{ transform: "none" }, { transform: "translateY(-4px) rotate(-5deg)" }, { transform: "none" }, { transform: "translateY(-4px) rotate(5deg)" }, { transform: "none" }], 420, 2),
    turn: (on) => { dog.hidden = on; back.hidden = !on; },
    hold: (kind) => putMark(kind, body, null),
  };
  return a;
}

const SCENES = {
  // late três vezes, cada vez mais alto: ondas de som e o colega pulando de susto
  async bark(s, a, t) {
    await a.go(a.stop, 1200);
    for (const [i, w] of ["Au!", "AU!", "AU AU AU!"].entries()) {
      await a.act([{ transform: "none" }, { transform: "scale(1.1, .86)" }], 240);
      const [x, y] = a.mouth();
      for (let k = 0; k < 2 + i; k++) {
        const c = s.line({ cx: x, cy: y, r: 10, fill: "none", stroke: "#f5c542", "stroke-width": 3 });
        c.animate([{ r: "10px", opacity: 1, strokeWidth: "4px" }, { r: `${60 + i * 26}px`, opacity: 0, strokeWidth: "1px" }], { duration: 620, delay: k * 110, fill: "both" }).onfinish = () => c.remove();
      }
      s.word(w, x + (i - 1) * 22, y - 44 - i * 20, 0.9 + i * 0.2);
      a.act([{ transform: "scale(.94, 1.12) translateY(-4px)" }, { transform: "none" }], 300);
      t.jump(8 + i * 8);
      if (i === 2) t.step.parentElement.animate([{ transform: "none" }, { transform: "translateX(-3px)" }, { transform: "translateX(3px)" }, { transform: "none" }], { duration: 110, iterations: 4 });
      await wait(620);
    }
    t.react("tilt");
    await wait(350);
  },
  // joga, a bolinha bate na cabeça, quica no degrau e fica lá
  async ball(s, a, t) {
    const b = s.sprite(`<g transform="scale(4)">${BALL}</g>`, 20, 0, 0);
    b.style.opacity = 0;
    await a.go(a.stop, 1200);
    const [x, y] = a.mouth(), k = t.block(), hit = t.head(), rest = [k.x + k.w * (106 / 120), k.y - 8];
    b.style.opacity = 1;
    await s.move(b, [[x, y], [x, y - 26], [x, y]], 520, "ease-in-out");  // brinca com ela antes
    a.jump(14, 380);
    await s.move(b, [[x, y], [(x + hit[0]) / 2, Math.min(y, hit[1]) - 40, 200], [...hit, 360]], 480);
    s.word("POC!", hit[0], hit[1] - 34);
    t.squash();
    t.react("shake");
    s.burst(hit[0], hit[1], 7, { v: [50, 90], g: 80, ms: 450, color: ["#f5c542", "#fff"] });
    await s.move(b, [[...hit, 360], [(hit[0] + rest[0]) / 2, hit[1] - 24, 480], [rest[0] - 22, rest[1], 620], [rest[0] - 10, rest[1] - 18, 700], [...rest, 800], [rest[0] + 2, rest[1] - 7, 830], [...rest, 860]], 1150, "linear", [0, 0.25, 0.5, 0.65, 0.8, 0.9, 1]);
    b.remove();
    t.mark("ball");
    await a.laugh();
  },
  // chega na ponta da pata, pula e puxa o osso. Dá certo ou não
  async steal(s, a, t, e) {
    await a.go(a.stop, 1900, { sneak: true });
    const m = a.mouth(), p = t.head(), feet = [p[0] + a.side * 14, p[1] + 26];
    const b = s.sprite(`<g transform="scale(1.1)">${BONE}</g>`, 44, ...feet);
    a.jump(26, 420);
    await wait(260);
    for (let i = 0; i < 3; i++) {  // cabo de guerra
      const d = a.side * (4 + i * 4);
      a.act([{ transform: "none" }, { transform: `translateX(${d}px) rotate(${a.side * 10}deg)` }, { transform: "none" }], 380);
      t.spot.animate([{ transform: "none" }, { transform: `translateX(${d / 2}px) rotate(${a.side * 4}deg)` }, { transform: "none" }], { duration: 380 });
      await s.move(b, [[...feet, 0], [feet[0] + d * 2, feet[1] + 8, a.side * 14], [...feet, 0]], 380);
    }
    if (e.ok) {
      await s.move(b, [[...feet, 0], [(feet[0] + m[0]) / 2, feet[1] - 30, 240], [...m, 360]], 420);
      b.remove();
      a.hold("steal");
      s.word("Peguei!", m[0], m[1] - 52);
      t.react("tilt");
      await a.jump(16, 360, 2);
      a.exit = { ms: 750, hop: 12, dust: true };
    } else {
      t.spot.animate([{ transform: "none" }, { transform: "scale(1.14)", offset: 0.3 }, { transform: "scale(1.14) rotate(-2deg)", offset: 0.8 }, { transform: "none" }], { duration: 1100 });
      s.word("GRRR!", p[0], p[1] - 40, 1.2);
      await wait(350);
      await a.act([{ transform: "none" }, { transform: "translateX(-2px)" }, { transform: "translateX(2px)" }, { transform: "none" }], 90, 6);  // treme de medo
      s.word("Foi mal!", m[0], m[1] - 48, 0.9);
      await a.jump(24, 340);
      b.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: "forwards" });
      a.exit = { ms: 600, hop: 5, dust: true };
    }
  },
  // puxa a mangueira, jato contínuo, o colega encharca e se sacode
  async water(s, a, t) {
    const back = -a.side;  // o lado do colega
    const hose = h("span", { class: "pf-hose", style: a.side > 0 ? { left: "50%" } : { right: "50%", transform: "scaleX(-1)" },
      html: `<svg viewBox="0 0 600 40"><path d="M2 14C20 22 30 36 60 34S110 30 140 34S220 36 260 33S400 36 600 34" fill="none" stroke="#1f7a3c" stroke-width="7" stroke-linecap="round"/><path d="M2 12C20 20 30 34 60 32S110 28 140 32S220 34 260 31S400 34 600 32" fill="none" stroke="#5fc47f" stroke-width="2"/></svg>` });
    a.el.append(hose);
    await a.go(a.stop, 1500, { hop: 5 });
    const m = a.mouth(), nose = [m[0] + back * 13, m[1] + 4];
    const noz = h("span", { class: "pf-nozzle", style: { transform: `translateX(${back * 12 - 5}px) rotate(${back * 35}deg)` } });
    a.el.append(noz);
    await a.act([{ transform: "none" }, { transform: "scale(1.06, .94)" }, { transform: "none" }], 260);
    const hit = t.head(), d = `M${nose[0]} ${nose[1]}Q${nose[0] + (hit[0] - nose[0]) * 0.35} ${Math.min(nose[1], hit[1]) - 26} ${hit[0]} ${hit[1]}`;
    const jets = [["#3f9fe8", 11], ["#8fd3ff", 7], ["#fff", 2.5]].map(([stroke, w]) => s.line({ d, fill: "none", stroke, "stroke-width": w, "stroke-linecap": "round" }));
    const len = jets[0].getTotalLength();
    jets.forEach((j) => { j.style.strokeDasharray = `${len} ${len}`; j.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: 260, fill: "forwards" }); });
    a.act([{ transform: `translateX(${a.side * 2}px)` }, { transform: `translateX(${a.side * 4}px)` }, { transform: `translateX(${a.side * 2}px)` }], 120, 15);
    await wait(250);
    jets[2].style.strokeDasharray = "14 12";
    jets[2].animate([{ strokeDashoffset: 0 }, { strokeDashoffset: -104 }], { duration: 380, iterations: Infinity });
    s.word("SPLASH!", hit[0], hit[1] - 46, 1.1);
    t.spot.animate([{ transform: "none" }, { transform: `translateX(${back * 5}px) rotate(${back * 5}deg)` }, { transform: `translateX(${back * 3}px) rotate(${back * 3}deg)` }], { duration: 170, iterations: 8, direction: "alternate" });
    for (let i = 0; i < 12; i++) { s.burst(hit[0], hit[1], 5, { ang: back > 0 ? [20, 170] : [10, 160], v: [50, 130], color: ["#5db8f5", "#bfe6ff", "#3f9fe8"] }); await wait(120); }
    t.mark("water");
    jets.forEach((j) => { j.getAnimations().forEach((x) => x.cancel()); j.style.strokeDasharray = `${len} ${len}`; j.animate([{ strokeDashoffset: 0 }, { strokeDashoffset: -len }], { duration: 240, fill: "forwards" }).onfinish = () => j.remove(); });
    noz.remove();
    await wait(380);
    t.react("shake");  // se sacode e molha todo mundo
    for (let i = 0; i < 4; i++) { s.burst(hit[0], hit[1] + 6, 8, { ang: [0, 180], v: [90, 170], ms: 700, color: ["#5db8f5", "#bfe6ff"] }); await wait(180); }
    await a.laugh();
  },
  // na ponta da pata, puxa a meia (que estica) e cai para trás com ela
  async sock(s, a, t) {
    await a.go(a.stop, 1900, { sneak: true });
    const m = a.mouth(), p = t.head(), foot = [p[0] + a.side * 12, p[1] + 30];
    const el = h("span", { class: "pf-sprite pf-stretch", html: `<svg viewBox="-14 -24 46 60" preserveAspectRatio="none">${SOCK}</svg>` });
    const dx = m[0] - foot[0], dy = m[1] - foot[1], dist = Math.hypot(dx, dy), ang = (Math.atan2(dy, dx) * 180) / Math.PI - 90;
    const at = (k) => `translate(${foot[0] - 11}px, ${foot[1]}px) rotate(${ang}deg) scaleY(${k})`;
    s.box.append(el);
    const L = dist / 30;
    el.animate([{ transform: at(0.4) }, { transform: at(L), offset: 0.25 }, { transform: at(L * 0.8), offset: 0.4 }, { transform: at(L * 1.05), offset: 0.6 }, { transform: at(L * 0.85), offset: 0.75 }, { transform: at(L * 1.12) }], { duration: 1500, fill: "forwards" });
    t.spot.animate([{ transform: "none" }, { transform: `translateX(${a.side * 7}px) rotate(${a.side * 8}deg)` }, { transform: `translateX(${a.side * 3}px)` }, { transform: `translateX(${a.side * 9}px) rotate(${a.side * 10}deg)` }], { duration: 1500 });
    await a.act([{ transform: "none" }, { transform: `translateX(${a.side * 7}px) rotate(${a.side * 12}deg)` }, { transform: `translateX(${a.side * 2}px)` }, { transform: `translateX(${a.side * 10}px) rotate(${a.side * 16}deg)` }], 1500);
    el.remove();
    a.hold("sock");
    s.word("BOING!", (m[0] + foot[0]) / 2, m[1] - 56, 1.1);
    t.squash();
    await a.act([{ transform: "none" }, { transform: `translate(${a.side * 16}px, -16px) rotate(${a.side * 200}deg)` }, { transform: `translateX(${a.side * 20}px) rotate(${a.side * 360}deg)` }, { transform: "none" }], 700);  // cambalhota
    s.word("Hehe!", m[0], m[1] - 48, 0.9);
    t.react("tilt");
    await a.laugh();
    a.exit = { ms: 900, hop: 14, dust: true };
  },
  // vira de costas e cava: voa terra, o monte cresce e o degrau afunda
  async dig(s, a, t) {
    await a.go(a.stop, 1200);
    await a.act([{ transform: "none" }, { transform: "translateY(4px) scale(1.05, .92)" }, { transform: "none" }], 260, 2);  // fareja
    a.turn(true);
    const k = t.block(), edge = [k.x + k.w * (a.side > 0 ? 0.75 : 0.25), k.y + k.h - 4];
    const mound = h("span", { class: "pf-mound", style: { left: `${a.x + SIZE / 2 + a.side * 34 - 24}px` }, html: `<svg viewBox="0 0 48 26"><path d="M1 26C6 10 14 3 22 4C34 0 44 14 47 26Z" fill="#8a5a2b" stroke="#54310f" stroke-width="1.800"/><g fill="#54310f"><circle cx="16" cy="15" r="2"/><circle cx="28" cy="11" r="2"/><circle cx="35" cy="20" r="2"/></g></svg>` });
    s.box.append(mound);
    mound.animate([{ transform: "scale(.1)" }, { transform: "scale(1)" }], { duration: 2000, fill: "both", easing: "ease-out" });
    a.act([{ transform: "rotate(-7deg) translateY(1px)" }, { transform: "rotate(7deg) translateY(-3px)" }, { transform: "rotate(-7deg) translateY(1px)" }], 190, 11);
    t.step.animate([{ transform: "none" }, { transform: "translateX(-1.500px) rotate(-.6deg)" }, { transform: "translateX(1.500px) rotate(.6deg)" }, { transform: "none" }], { duration: 160, iterations: 13 });
    s.word("Cava cava cava!", a.x + SIZE / 2, s.H - SIZE - 22, 0.9);
    for (let i = 0; i < 14; i++) {
      s.burst(edge[0], s.H - 8, 5, { ang: a.side > 0 ? [35, 85] : [95, 145], v: [110, 240], g: 420, ms: 850, size: [4, 10], color: ["#8a5a2b", "#6d4218", "#a8733d"] });
      await wait(145);
    }
    t.mark("dig");
    t.step.animate([{ transform: "translateY(-5px)" }, { transform: "translateY(4px)" }, { transform: "none" }], { duration: 420, easing: "ease-out" });
    t.jump(12);
    s.word("CRAC!", k.x + k.w / 2, k.y - 70);
    a.turn(false);
    s.burst(a.x + SIZE / 2, s.H - 20, 8, { v: [30, 80], ms: 500, color: ["#8a5a2b"] });
    await wait(250);
    await a.laugh();
    mound.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, fill: "forwards" });
  },
  // enche o balão a sopros, amarra e o colega sai do chão
  async balloon(s, a, t) {
    await a.go(a.stop, 1900, { sneak: true });
    const m = a.mouth(), spot = t.rel(), k = spot.w / 200, goal = [spot.x + 176 * k, spot.y + 26 * k];
    const size = 120 * k, b = s.sprite(BALLOON, size, 0, 0), up = [m[0], m[1] - size * 0.42];
    const steps = [0.15, 0.4, 0.68, 1];
    b.style.transform = b.at(m[0], m[1] - 6, 0, 0.1);
    for (const [i, z] of steps.entries()) {
      const was = i ? steps[i - 1] : 0.1, y = (q) => m[1] - size * 0.42 * q;
      a.act([{ transform: "none" }, { transform: "scale(1.1, .9)", offset: 0.4 }, { transform: "scale(.94, 1.08)" }, { transform: "none" }], 380);
      await s.move(b, [[m[0], y(was), 0, was], [m[0], y(was), 0, was], [m[0], y(z), 0, z * 1.1], [m[0], y(z), 0, z]], 380);
    }
    await s.move(b, [[...up], [(up[0] + goal[0]) / 2, Math.min(up[1], goal[1]) - 18, -12], [...goal]], 800, "ease-in-out");
    b.remove();
    t.mark("balloon");
    s.word("Upa!", spot.x + spot.w * 0.35, spot.y - 16);
    t.spot.animate([{ transform: "none" }, { transform: "translateY(-18px) rotate(5deg)", offset: 0.25 }, { transform: "translateY(-14px) rotate(-6deg)", offset: 0.45 }, { transform: "translateY(-20px) rotate(5deg)", offset: 0.65 },
      { transform: "translateY(-12px) rotate(-3deg)", offset: 0.82 }, { transform: "none" }], { duration: 2300, easing: "ease-in-out" });
    await wait(500);
    await a.laugh();
    await wait(900);
  },
  // empurra uma bola que cresce no caminho e arremessa
  async snowball(s, a, t) {
    const b = s.sprite(`<g transform="scale(4)">${SNOW}</g>`, 38, 0, 0), from = a.x, ahead = -a.side * 40;
    const y = s.H - 8;
    s.move(b, [[from + SIZE / 2 + ahead, y, 0, 0.25], [a.stop + SIZE / 2 + ahead * 0.6, y - 10, -a.side * 720, 1]], 1700);
    await a.go(a.stop, 1700, { hop: 4 });
    const m = a.mouth(), hit = t.head(), p0 = [a.stop + SIZE / 2 + ahead * 0.6, y - 10];
    await s.move(b, [[...p0, 0], [m[0], m[1] - 38, 90]], 380, "ease-out");
    a.jump(18, 400);
    await s.move(b, [[m[0], m[1] - 38, 90], [(m[0] + hit[0]) / 2, Math.min(m[1], hit[1]) - 62, 260], [...hit, 420]], 520);
    b.remove();
    t.mark("snowball");
    t.squash();
    s.word("PLOFT!", hit[0], hit[1] - 46, 1.15);
    s.burst(hit[0], hit[1], 26, { v: [60, 170], ms: 950, size: [5, 12], color: ["#fff", "#e3effb", "#cfe2f6"] });
    await wait(700);
    t.spot.animate([{ transform: "translateX(-1.500px)" }, { transform: "translateX(1.500px)" }], { duration: 70, iterations: 14, direction: "alternate" });
    s.word("Brrrr!", hit[0], hit[1] - 40, 0.9);
    await a.laugh();
    await wait(300);
  },
  // canhãozinho de papel: estoura para cima e chove no pódio inteiro
  async confetti(s, a, t) {
    const up = -a.side * 28;
    const gun = s.sprite(`<path d="M-16 44L-26 -30H26L16 44Z" fill="#b465d8" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/><path d="M-24 -14H24M-20 10H20" stroke="#f5c542" stroke-width="8"/>`, 30, -60, s.H);
    gun.style.opacity = 0;
    await a.go(a.stop, 1200, { hop: 12 });
    const g = [a.stop + SIZE / 2 - a.side * 22, s.H - 18];
    gun.style.opacity = 1;
    await s.move(gun, [[...g, 0, 0.2], [...g, up, 1.1], [...g, up, 1]], 320);
    for (const n of ["3", "2", "1"]) { s.word(n, g[0], g[1] - 60, 0.9); a.jump(6, 300); await wait(360); }
    s.move(gun, [[...g, up], [g[0] + a.side * 6, g[1] + 6, up], [...g, up]], 260);
    const hit = t.head();
    s.burst(g[0], g[1] - 18, 46, { ang: a.side > 0 ? [75, 150] : [30, 105], v: [170, 330], g: 330, ms: 2000, size: [5, 9], color: COLORS, round: false, spin: 900 });
    s.word("É FESTA!", hit[0], hit[1] - 46, 1.15);
    t.jump(16);
    await wait(500);
    for (let i = 0; i < 14; i++) s.burst(rnd(0, s.W), -6, 2, { ang: [240, 300], v: [10, 40], g: 90, ms: 2000, size: [5, 8], color: [COLORS[i % 6], COLORS[(i + 2) % 6]], round: false, spin: 700 });
    t.mark("confetti");
    t.react("happy");
    await a.jump(14, 380, 3);
    await wait(600);
    gun.remove();
  },
};

/** Uma cena no pódio. `actor` = pessoa que aprontou; some com a marca real até o fim, para ela nascer na cena. */
export async function playScene(box, podium, e, actor) {
  const step = podium.querySelector(`.rk-step[data-id="${CSS.escape(e.to)}"]`);
  const spot = step?.querySelector(".pf-spot");
  if (!actor || !spot || !SCENES[e.kind]) return;
  const real = [...podium.querySelectorAll(`.pm[data-mark="${CSS.escape(e.id)}"]`)];
  real.forEach((m) => { m.style.visibility = "hidden"; });
  if (e.kind === "dig" && real.length) step.classList.remove("sunk");
  const s = makeStage(box, podium);
  const r = s.rel(step), cx = r.x + r.w / 2;
  const side = cx > s.W / 2 + 10 ? 1 : -1;  // vem (e vai embora) pelo lado mais perto
  const out = side > 0 ? s.W + 14 : -SIZE - 14;
  const a = makeActor(s, actor, out);
  a.side = side;
  a.stop = cx + (side > 0 ? 18 : -18 - SIZE);
  const ghosts = [];
  const t = {
    step, spot, rel: () => s.rel(spot), block: () => s.rel(step.querySelector(".rk-block")),
    head: () => {
      const q = s.rel(spot), pet = spot.querySelector(".mascot"), m = pet?.querySelector("[data-at]") && s.rel(pet); // raça de lado: a cabeça não fica no meio
      if (m) { const { top, mouth } = petSpots(pet); return [m.x + m.w * top[0], m.y + m.h * (top[1] + mouth[1]) / 2]; }
      return [q.x + q.w / 2, q.y + q.h * 0.42];
    },
    react: (k) => { spot.querySelector(".mascot")?.classList.add("live"); petReact(k, spot); },
    jump: (hh) => spot.animate([{ transform: "none" }, { transform: `translateY(-${hh}px) scale(.96, 1.06)`, offset: 0.4 }, { transform: "scale(1.06, .92)", offset: 0.85 }, { transform: "none" }], { duration: 420 }),
    squash: () => spot.animate([{ transform: "none" }, { transform: "translateY(5px) scale(1.14, .82)", offset: 0.25 }, { transform: "scale(.95, 1.07)", offset: 0.6 }, { transform: "none" }], { duration: 460 }),
    mark: (k) => ghosts.push(putMark(k, spot, step)),
  };
  try {
    await SCENES[e.kind](s, a, t, e);
    const x = { ms: 1100, hop: 8, ...a.exit };
    await a.go(out, x.ms, x);
  } finally {
    ghosts.forEach((g) => g.remove());
    real.forEach((m) => { m.style.visibility = ""; });
    if (e.kind === "dig" && real.length) step.classList.add("sunk");
    box.replaceChildren();
  }
}
