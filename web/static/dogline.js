// Track · raças em pé (0.8.0): monta o cachorro com o traço de dogtrace.js no quadro de 200 x 200.
// Cada raça tem corpo, rabo e cabeça separados (para mexer), as cores por papel (para trocar) e a própria
// silhueta, que recorta a roupa: por isso ela veste certo em todas.
import { TRACE } from "./dogtrace.js";
import { measure, posed } from "./dogpose.js";
import { isRear, isView, napeOf, viewed } from "./dogview.js";

const INK = "#54291a";
const r2 = (n) => Math.round(n * 1000) / 1000;
// o Lhasa usa o corpo de pelo comprido do Yorkshire nas cores dele, com a cabeça própria (dogart.js)
TRACE.lhasa = { ...TRACE.yorkshire, way: -1, own: 0.33 };
// Vira-lata e Shih Tzu: a cabeça continua a desenhada à mão; o corpo, com quatro patas, é de traço
TRACE.vira = { ...TRACE.pitbull, way: 1, own: 0.4 };
TRACE.shihtzu = { ...TRACE.yorkshire, way: 1, own: 0.29 };
// dois riscos soltos ao lado do pescoço do Spitz (sobra do traço)
TRACE.spitz.head = TRACE.spitz.head.map(([v, e, d]) => [v, e, d.replace(/M(-?\d+) ?(-?\d+)[^M]*/g, (s, x, y) => (+x < 470 && +y > 350 ? "" : s))]).filter(([, , d]) => d);
// altura de cada raça no quadro de 200 (chão ao topo da cabeça). Segue a ordem da altura real na cernelha (Rottweiler 65 cm,
// Dálmata 58, Husky 56, Beagle 37, Pug 30, Yorkshire 22…), só que comprimida: no tamanho real o Yorkshire sumiria ao lado dos grandes
const TALL = { rottweiler: 170, dalmata: 167, husky: 165, vira: 152, pitbull: 150, poodle: 142, beagle: 135, pug: 121, pinscher: 121, lhasa: 121, shihtzu: 119, spitz: 116, salsicha: 114, yorkshire: 111 };
export const traced = (breed) => !!TRACE[breed];

// Macho e fêmea têm o mesmo tamanho: a diferença fica no rosto (focinho, sobrancelha no macho, cílios e bochecha na fêmea).
// Quanto o focinho muda em cada raça:
const DIMORPH = { rottweiler: 1, pitbull: 0.9, husky: 0.9, pug: 0.7, dalmata: 0.65, beagle: 0.6, spitz: 0.6, salsicha: 0.5, poodle: 0.5, pinscher: 0.5, yorkshire: 0.45 };
const jawFor = (breed, gender) => (gender === "m" ? 0.1 : gender === "f" ? -0.1 : 0) * (DIMORPH[breed] ?? 0);

// focinho e queixo mais largos (macho) ou mais finos (fêmea): puxa os pontos dos olhos para baixo, sem mexer nos olhos
const WARPED = new Map();
function jawOf(breed, T, jaw) {
  if (!jaw) return T;
  const key = `${breed}${jaw}`;
  if (WARPED.has(key)) return WARPED.get(key);
  const [a, b] = T.eyes, cx = (a[0] + b[0] + T.nose[0]) / 3, y0 = (a[1] + b[1]) / 2 + 10, y1 = T.neck[4] - 60, half = T.top[2] / 2;
  const move = (x, y) => { const t = Math.max(0, Math.min(1, (y - y0) / (y1 - y0))), far = Math.max(0, Math.abs(x - cx) / half - 0.75); return Math.round(x + (x - cx) * jaw * t * Math.max(0, 1 - far * 2)); };
  const warp = (d) => d.replace(/M(-?\d+) ?(-?\d+)c([^z]*)/g, (_, mx, my, rest) => {
    const n = rest.match(/-?\d+/g).map(Number); let x = +mx, y = +my, X = move(x, y); const out = [`M${X} ${y}c`];
    for (let i = 0; i < n.length; i += 6) { const p = []; for (let j = 0; j < 6; j += 2) p.push(move(x + n[i + j], y + n[i + j + 1]) - X, n[i + j + 1]); out.push(p.join(" ")); x += n[i + 4]; y += n[i + 5]; X += p[4]; }
    return out[0] + out.slice(1).join(" ");
  });
  const W = { ...T, head: T.head.map(([v, e, d]) => [v, e, warp(d)]), mouth: T.mouth.map((d) => (typeof d === "string" ? d.replace(/(-?\d+) (-?\d+)/g, (_, x, y) => `${move(+x, +y)} ${y}`) : d)) };
  WARPED.set(key, W);
  return W;
}

// ---------------------------------------------------------------- encaixe no quadro
const BOX_W = 192, FEET = 195;
export function frame(breed, { gender = "", way, hat: tall = false, solo = false } = {}) {
  const T = TRACE[breed].own ? TRACE[breed] : jawOf(breed, TRACE[breed], jawFor(breed, gender)), [x0, y0, x1, y1] = T.box;
  // sozinho no retrato redondo não há com quem comparar: os pequenos aparecem maiores
  const high = Math.min(solo ? Math.max(150, TALL[breed]) : TALL[breed], tall ? 160 : 170);
  const s = Math.min(BOX_W / (x1 - x0), high / (y1 - y0)), sx = s * ((way || T.way) > 0 ? -1 : 1);
  const tx = 100 - sx * (x0 + x1) / 2, ty = FEET - s * y1;
  const at = (x, y) => [sx * x + tx, s * y + ty];
  return { T, s, sx, tx, ty, at, hat: at, m: `matrix(${r2(sx)} 0 0 ${r2(s)} ${r2(tx)} ${r2(ty)})`, breed };
}
/** Largura da raça dentro do quadro (0 a 1): para pôr vários lado a lado sem um tampar o outro. */
export const spanOf = (breed) => { const { T, s } = frame(TRACE[breed] ? breed : "vira"); return (s * (T.box[2] - T.box[0])) / 200; };
/** Altura da raça dentro do quadro e o espaço que sobra embaixo do pé (0 a 1). */
export const riseOf = (breed) => { const { T, s } = frame(TRACE[breed] ? breed : "vira"); return (s * (T.box[3] - T.box[1])) / 200; };
export const UNDER_FEET = 1 - FEET / 200;
// matriz que leva dois pontos do desenho antigo (frente, 200 x 200) a dois pontos do novo, com altura própria
const pin = (a, b, A, B, ky) => {
  const kx = (B[0] - A[0]) / (b[0] - a[0]), sh = (B[1] - A[1]) / (b[0] - a[0]), k = ky ?? Math.abs(kx);
  return `matrix(${r2(kx)} ${r2(sh)} 0 ${r2(k)} ${r2(A[0] - kx * a[0])} ${r2(A[1] - sh * a[0] - k * a[1])})`;
};
const order = (a, b) => (a[0] <= b[0] ? [a, b] : [b, a]);
// rosto antigo (olhos em 79 e 121, y 72) no rosto novo: óculos, bigode, cara de bravo
export function faceAt(f, y = 79) {
  const [A, B] = order(...f.T.eyes.map(([x, yy]) => f.hat(x, yy)));
  return pin([79, y], [121, y], A, B);
}
// focinho e distância entre os olhos (bravo: a boca aberta nasce embaixo do nariz). `own` = altura do nariz da cabeça feita à mão
export function snoutAt(f) {
  const [a, b] = order(...f.T.eyes.map(([x, y]) => f.at(x, y))), e = b[0] - a[0], tilt = (b[1] - a[1]) / e;
  const [x, y] = f.T.own ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + e * f.T.own] : f.at(...f.T.nose);
  return `matrix(${r2(e / 42)} ${r2((e / 42) * tilt)} 0 ${r2(e / 42)} ${r2(x)} ${r2(y)})`;
}
// boca e topo da cabeça no quadro de 200 (brinquedo na boca, carinho, travessuras)
export const spots = (f) => { const p = spotsAt(f).split(" ").map(Number), [dx, dy] = f.shift || [0, 0]; return p.map((v, i) => Math.round(v + (i % 2 ? dy : dx))).join(" "); };
const spotsAt = (f) => { const [x, y] = f.T.nose, [tx, ty] = f.T.top; if (f.T.own) { const [, , , , mx, my] = snoutAt(f).match(/-?[\d.]+/g).map(Number); return [mx, my + 14 * f.s * 4, ...f.hat(tx, ty)].map(Math.round).join(" "); } return [...f.hat(x, (y + f.T.neck[4] - 60) / 2), ...f.hat(tx, ty)].map(Math.round).join(" "); };
export function hatAt(f) {
  const [x, y, w] = f.T.top, [e1, e2] = order(...f.T.eyes.map(([a, b]) => f.hat(a, b))), tilt = (e2[1] - e1[1]) / (e2[0] - e1[0]) * 0.8;
  const [cx, cy] = f.hat(x, y), k = (w * f.s) / 78;
  return `matrix(${r2(k)} ${r2(k * tilt)} 0 ${r2(k * 0.94)} ${r2(cx - 100 * k)} ${r2(cy + 7 * k - 52 * k * 0.94 - 100 * k * tilt)})`;
}
function neckAt(f) {
  const [x1, y1, x2, y2, b] = f.T.neck, [A, B] = order(f.at(x1, y1), f.at(x2, y2));
  return pin([67, 121], [133, 121], A, B, ((b - (y1 + y2) / 2) * f.s) / 20);
}
function chestAt(f) {
  const [x, y] = f.T.chest, [cx, cy] = f.at(x, y), k = f.s * 2.5;
  return `matrix(${r2(k)} 0 0 ${r2(k * 1.15)} ${r2(cx - 100 * k)} ${r2(cy - 150 * k * 1.15)})`;
}

// ---------------------------------------------------------------- cores
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (v) => "#" + v.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0")).join("");
const lum = (h) => { const [r, g, b] = rgb(h); return 0.3 * r + 0.59 * g + 0.11 * b; };
// mesma diferença de tom que o original tinha em relação à cor principal, agora na cor escolhida
function retone(src, main, to) {
  const r = lum(src) / Math.max(1, lum(main));
  return r <= 1 ? hex(rgb(to).map((x) => x * Math.max(0.3, r))) : hex(rgb(to).map((x) => x + (255 - x) * Math.min(0.7, (r - 1) * 0.55)));
}
// k = coat() de mascot.js; devolve cor(índice, é orelha)
function painter(T, k) {
  const src = T.cor.map((c) => "#" + c), main = {};
  [...T.roles].forEach((r, i) => { if (r !== "K" && r === r.toLowerCase()) main[r.toUpperCase()] = src[i]; });
  const to = { F: k.typical ? null : T.roles.includes("b") || T.roles.includes("B") ? null : k.fur[1], B: k.typical ? null : k.body[0], W: k.marked ? k.white[0] : null };
  if (T.spots && !k.typical) to.K = k.spot;
  if (T.own) Object.assign(to, { F: k.fur[1], B: k.body[0], W: k.white[0] });
  return (v, ear) => {
    const r = T.roles[v - 1].toUpperCase(), c = src[v - 1];
    if (ear && k.earPicked) return retone(c, main.F || c, k.ear[0]);
    if (r === "K" && to.K) return v < 3 ? to.K : c;
    return to[r] ? retone(c, main[r] || c, to[r]) : c;
  };
}

// ---------------------------------------------------------------- roupa
// `garment` e `onCloth` (dogart.js) chamam estas quando a raça é de traço
export function wearGarment(f, id, color, inner, over) {
  f.garb = { color, inner, over }; // de frente e de costas a roupa é refeita (dogview.js)
  const T = f.T, [xb, yl] = T.wear, g = `${id}gm`, w = T.waist[1];
  const region = `M${xb + 46} ${w - 60}C${xb - 6} ${w + 90} ${xb - 14} ${w + 190} ${xb + 18} ${yl - 70}L${xb + 10} ${yl}Q${xb + 180} ${yl + 26} 1000 ${yl - 14}V0H${xb + 46}Z`;
  const hem = `M${xb + 46} ${w - 60}C${xb - 6} ${w + 90} ${xb - 14} ${w + 190} ${xb + 18} ${yl - 70}L${xb + 10} ${yl}Q${xb + 180} ${yl + 26} 1000 ${yl - 14}`;
  return `<clipPath id="${g}r"><path transform="${f.m}" d="${region}"/></clipPath><clipPath id="${g}" clip-path="url(#${g}r)"><path transform="${f.m}" d="${T.sil}"/></clipPath>
    <g clip-path="url(#${g})"><g transform="${f.m}"><path d="M0 0H1024V1024H0Z" fill="${color}"/></g>${inner ? `<g transform="${chestAt(f)}">${inner}</g>` : ""}
    <g transform="${f.m}"><path d="${T.shade}" fill="#1a0a20" opacity=".2"/><path d="${T.crease}" fill="${INK}" opacity=".85"/>
    <path d="${hem}" transform="translate(16 -12)" fill="none" stroke="#fff" stroke-width="5" opacity=".3" stroke-dasharray="16 11"/><path d="${hem}" fill="none" stroke="${INK}" stroke-width="13"/></g></g>${over ? `<g transform="${chestAt(f)}">${over}</g>` : ""}`;
}
// saia em volta da cintura: cada camada = [cor, comprimento, barra]; fall = quanto ela cai em vez de abrir
export function skirt(f, layers, { fall = 0, n = 9, dots = "" } = {}) {
  f.sk = { layers, fall };
  const [x, t, b] = f.T.waist, h = b - t, out = [];
  const P = (u) => [x + 34 - Math.sin(Math.PI * u) * 30, t - 4 + (h + 8) * u];
  const Q = (u, len) => { const [px, py] = P(u), a = Math.PI * (0.64 + u * (0.72 - fall * 0.18)); return [px + Math.cos(a) * len * (1 + fall * u * 0.25), py - Math.sin(a) * len * 0.62 + fall * len * 0.45 * u]; };
  const p = ([a, c]) => `${Math.round(a)} ${Math.round(c)}`;
  for (const [color, len, edge] of layers) {
    let d = `M${p(P(0))}L${p(Q(0, len))}`;
    for (let i = 0; i < n; i++) d += `Q${p(Q((i + 0.5) / n, len * 1.2))} ${p(Q((i + 1) / n, len))}`;
    const folds = Array.from({ length: n - 1 }, (_, i) => `M${p(Q((i + 1) / n, len))}L${p(Q((i + 1) / n, len * 0.35))}`).join("");
    out.push(`<path d="${d}L${p(P(1))}Q${p([x - 10, (t + b) / 2])} ${p(P(0))}Z" fill="${color}" stroke="${INK}" stroke-width="9" stroke-linejoin="round"/><path d="${folds}" stroke="${edge || INK}" stroke-width="6" opacity="${edge ? 1 : 0.3}" stroke-linecap="round"/>`);
    if (dots) out.push(...[0.18, 0.4, 0.62, 0.84].map((u) => { const [a, c] = Q(u, len * 0.72); return `<circle cx="${Math.round(a)}" cy="${Math.round(c)}" r="13" fill="${dots}"/><circle cx="${Math.round(a)}" cy="${Math.round(c)}" r="5" fill="#ffb300"/>`; }));
  }
  return `<g transform="${f.m}">${out.join("")}</g>`;
}
export const belt = (f, color, edge) => { const [x, t, b] = f.T.waist; return `<g transform="${f.m}"><path d="M${x + 34} ${t + 2}Q${x + 4} ${(t + b) / 2} ${x + 34} ${b - 2}" fill="none" stroke="${edge}" stroke-width="26"/><path d="M${x + 34} ${t + 5}Q${x + 4} ${(t + b) / 2} ${x + 34} ${b - 5}" fill="none" stroke="${color}" stroke-width="15"/></g>`; };
// capa: presa no pescoço, deitada nas costas e caindo para o lado
export function cape(f, color, edge, trim = "") {
  f.cp = { color, edge, trim, ink: INK };
  const T = f.T, B = T.back.filter(([x]) => x < T.neck[0] - 5), [x0, y0] = B[0], [nx, ny, nx2, ny2, nb] = T.neck, h = T.waist[2] - T.waist[1];
  const top = B.slice().reverse().filter((_, i) => i % 3 === 0).map(([x, y]) => `L${x} ${y - 12}`).join("");
  const low = y0 + h * 0.98;
  const d = `M${nx + 20} ${ny - 40}${top}C${x0 - 60} ${y0 - 22} ${x0 - 96} ${y0 + 10} ${x0 - 120} ${y0 + 50}C${x0 - 104} ${y0 + 110} ${x0 - 110} ${low - 40} ${x0 - 84} ${low}Q${x0 - 40} ${low - 34} ${x0 + 6} ${low + 10}Q${x0 + 60} ${low - 30} ${x0 + 96} ${low - 14}C${nx - 10} ${low - 70} ${nx + 20} ${nb + 40} ${nx + 60} ${nb - 4}Z`;
  const strap = `M${nx + 14} ${ny - 10}Q${(nx + nx2) / 2} ${nb + 26} ${nx2 - 6} ${ny2 - 8}`;
  return `<!--cp--><g transform="${f.m}"><path d="${d}" fill="${color}" stroke="${INK}" stroke-width="12" stroke-linejoin="round"/>
    <path d="M${nx - 6} ${ny + 46}C${nx - 60} ${y0 + 90} ${x0 + 40} ${low - 60} ${x0 + 10} ${low - 10}M${nx - 40} ${ny + 10}C${nx - 110} ${y0 + 60} ${x0 - 20} ${y0 + 90} ${x0 - 50} ${low - 40}" stroke="${edge}" stroke-width="9" fill="none" stroke-linecap="round" opacity=".75"/>
    ${trim ? `<path d="M${x0 - 84} ${low - 4}Q${x0 - 40} ${low - 38} ${x0 + 6} ${low + 6}Q${x0 + 60} ${low - 34} ${x0 + 96} ${low - 18}" stroke="${trim}" stroke-width="17" fill="none" stroke-linecap="round"/>` : ""}
    <path d="${strap}" stroke="${INK}" stroke-width="30" fill="none"/><path d="${strap}" stroke="${color}" stroke-width="18" fill="none"/></g><!--/cp-->`; // sentado, deitado e de barriga para cima ela cai de outro jeito (dogpose.js)
}
// asas e outras peças das costas: `side` = desenho antigo da asa esquerda (presa em 70,140)
export function wings(f, side, k = 1) {
  f.wing = { side, k };
  const T = f.T, mid = T.back[Math.floor(T.back.length * 0.62)], [x, y] = f.at(mid[0], mid[1] + 34), q = f.s * 3 * k, dir = f.sx > 0 ? 1 : -1;
  const one = (dx, dy, r, o) => `<g transform="matrix(${r2(q * dir)} 0 0 ${r2(q)} ${r2(x + dx * dir)} ${r2(y + dy)}) rotate(${r}) translate(-70 -140)"${o}>${side}</g>`;
  return { far: one(9, -4, 46, ' opacity=".9"'), near: one(0, 0, 26, "") };
}

// ---------------------------------------------------------------- o cachorro
// sobrancelha de cachorro é só o pelo mais escuro em cima do olho: curta, sumindo nas pontas, sem risco de caneta
export const browOf = (x, y, a, b, o) => `M${r2(x - o * a * 0.45)} ${r2(y - b * 1.34)}Q${r2(x + o * a * 0.2)} ${r2(y - b * 1.74)} ${r2(x + o * a * 0.82)} ${r2(y - b * 1.26)}Q${r2(x + o * a * 0.2)} ${r2(y - b * 1.48)} ${r2(x - o * a * 0.45)} ${r2(y - b * 1.34)}Z`;
const EYE_INK = "#2a1a14";
// descendo para sentar ou deitar: o desenho de pé se abaixa (variáveis de .to-sit e .to-lie) e aí entra o da pose (dogpose.js)
function posesOf(f) {
  if (f.poses) return f.poses;
  const T = f.T, L = T.legs.map(([p]) => f.at(...p)), dir = f.sx > 0 ? 1 : -1;
  const fx = (L[2][0] + L[3][0]) / 2, fy = (L[2][1] + L[3][1]) / 2, rx = (L[0][0] + L[1][0]) / 2, ry = (L[0][1] + L[1][1]) / 2;
  const len = FEET - fy, far = Math.abs(fx - rx), a = Math.min(24, Math.asin(Math.min(0.9, (len * 0.6) / far)) * 180 / Math.PI), sink = Math.sin(a * Math.PI / 180) * far;
  const low = Math.min(len * 0.86, FEET - f.at(0, T.waist[2])[1] - 5), P = (v) => `${r2(v / 2)}%`;
  f.poses = {
    origin: `${r2(fx / 2)}% ${r2(fy / 2)}%`,
    torso: `--d:${dir};--sit:rotate(${r2(-a * dir)}deg);--lie:translateY(${P(low)})`,
    head: `--sit:translate(${P(-dir * 2)},${P(6)}) rotate(${r2(a * 0.45 * dir)}deg);--lie:translateY(${P(len * 0.08)})`,
    legs: L.map(([x, y], i) => {
      const up = `--d:${dir}`;
      if (i > 1) return `${up};--sit:none;--lie:translate(${P(dir * 2)},${P(FEET - y - 7)}) rotate(${-78 * dir}deg) scale(.9,.8)`;
      const back = i ? -Math.abs(L[1][0] - L[0][0]) * 0.55 : sink * 0.32; // a pata de trás do outro lado some atrás desta
      return `${up};--sit:translate(${P(dir * back)},${P(sink)}) scale(1.12,${r2(Math.max(0.3, (FEET - y - sink) / (FEET - y)))});--lie:translate(${P(dir * 4)},${P(low)}) scale(1.1,${r2((FEET - y - low) / (FEET - y))})`;
    }),
  };
  return f.poses;
}
export function tracedDog(f, k, { wear = {}, lash = false, gender = "", head = null, back = "", pose: still = "" } = {}) {
  const T = f.T, col = painter(T, k), st = (s, c) => `<path d="${s}" fill="${c}" stroke="${c}" stroke-width="1.6"/>`;
  const draw = (L) => L.map(([v, ear, d]) => st(d, col(v, ear === "E"))).join("");
  const [px, py] = f.at(...T.pivot), [nx, , nx2, , nb] = T.neck, [hx, hy] = f.at((nx + nx2) / 2, nb - 50);
  const org = (x, y) => ` style="transform-origin:${r2(x / 2)}% ${r2(y / 2)}%"`;
  const ink = T.spots && !k.typical ? k.spot : "#" + T.cor[0];
  const E = T.eyes;
  // olho escolhido: meia-lua da cor embaixo; cílios na fêmea; sobrancelha grossa no macho
  const iris = k.eyePicked ? E.map(([x, y, a, b]) => `<path d="M${x - a * 0.62} ${y + b * 0.22}C${x - a * 0.5} ${y + b * 0.92} ${x + a * 0.5} ${y + b * 0.92} ${x + a * 0.62} ${y + b * 0.22}C${x + a * 0.3} ${y + b * 0.56} ${x - a * 0.3} ${y + b * 0.56} ${x - a * 0.62} ${y + b * 0.22}Z" fill="${k.iris[0]}"/>`).join("") : "";
  const lashes = lash ? E.map(([x, y, a, b], i) => { const o = i ? 1 : -1, l = (u, v, dx, dy) => `M${Math.round(x + o * a * u)} ${Math.round(y - b * v)}q${Math.round(o * dx * 0.3)} ${-Math.round(dy * 0.7)} ${Math.round(o * dx)} ${-dy}`;
    return `<path d="${l(0.45, 0.88, 11, 20)}${l(0.8, 0.6, 19, 14)}${l(0.98, 0.2, 21, 5)}" stroke="${EYE_INK}" stroke-width="8" fill="none" stroke-linecap="round"/><ellipse cx="${Math.round(x + o * a * 0.75)}" cy="${Math.round(y + b * 1.75)}" rx="17" ry="9" fill="#f2788a" opacity=".5"/>`; }).join("") : "";
  const brow = gender === "m" ? E.map(([x, y, a, b], i) => { const o = i ? 1 : -1; return `<path d="${browOf(x, y, a, b, o)}" fill="${EYE_INK}" opacity="${lum(col(T.lids[i])) < 90 ? 0 : 0.2}"/>`; }).join("") : "";
  const shut = E.map(([x, y, a, b], i) => `<ellipse cx="${x}" cy="${y}" rx="${a + 5}" ry="${b + 5}" fill="${col(T.lids[i])}"/><path d="M${x - a * 0.85} ${y + 4}Q${x} ${y + b * 0.75} ${x + a * 0.85} ${y + 2}" stroke="${EYE_INK}" stroke-width="8" fill="none" stroke-linecap="round"/>`).join("");
  const [mx, my] = T.nose, calm = `<path d="${T.mouth[0]}" fill="${col(T.mouth[1])}" stroke="${col(T.mouth[1])}" stroke-width="10" stroke-linejoin="round"/><path class="p-lip" d="${T.mouth[2]}" stroke="${col(T.mouth[3])}" stroke-width="9" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
  const [yx, yy] = f.hat(mx, (my + nb - 40) / 2), g = (s, t) => (s ? `<g transform="${t}">${s}</g>` : "");
  const inHead = (s) => `<g transform="${f.m}">${s}</g>`;
  // patas e orelhas soltas, cada uma com o ponto de onde gira (a = par que anda junto, em diagonal)
  // passo de verdade (Muybridge, 1887): traseira, dianteira do mesmo lado, outra traseira, outra dianteira
  const gait = measure(T), phase = (i) => (i > 1 ? (gait.fore[0] === i ? 0.25 : 0.75) : gait.hind[0] === i ? 0 : 0.5);
  const legs = (T.legs || []).map(([[x, y], L], i) => `<g class="p-leg ${i === 0 || i === 3 ? "a" : "b"}${i > 1 ? " fore" : ""}" style="transform-origin:${f.at(x, y).map((v) => `${r2(v / 2)}%`).join(" ")};--ph:${phase(i)};${posesOf(f).legs[i]}"><g transform="${f.m}">${draw(L)}</g></g>`).join("");
  const ears = (T.ears || []).map(([[x, y], L]) => [f.hat(x, y), L]).sort((a, b) => a[0][0] - b[0][0]).map(([o, L], i) => `<g class="p-ear ${i ? "p-ear-r" : "p-ear-l"}"${org(...o)}>${inHead(draw(L))}</g>`).join("");
  const face = `<g class="p-head"${org(hx, hy)}>${head || `<g class="p-skull">${inHead(draw(T.head))}</g>${ears}<g class="p-face">${inHead(iris + brow)}<g class="p-eyes">${lashes ? inHead(lashes) : ""}</g><g class="p-shut">${inHead(shut)}</g><g class="p-mouth"></g><g class="p-calm">${inHead(calm)}</g>
    <ellipse class="p-yawn" cx="${r2(yx)}" cy="${r2(yy)}" rx="${r2(26 * f.s)}" ry="${r2(32 * f.s)}" fill="#5a1d24" stroke="${EYE_INK}" stroke-width="1.4"/></g>`}${g(wear.face, faceAt(f))}${g(wear.head, hatAt(f))}</g>`;
  if (isView(still)) { // de frente ou de costas: outro tronco (dogview.js)
    const neckArt = g(wear.neck, neckAt(f)) + g(wear.mid, neckAt(f)), p = viewed(f, still, { breed: f.breed, col, draw, wear: { ...wear, neck: wear.neck || "", neckArt } });
    f.shift = p.shift;
    let front = face;
    if (isRear(still)) {
      const n = back ? null : napeOf(T, f.breed, col);
      front = `<g class="p-head"${org(hx, hy)}>${back || `<g class="p-skull">${inHead(n.skull)}</g>${n.ears.map(([[x, y], s]) => [f.hat(x, y), s]).sort((a, b) => a[0][0] - b[0][0]).map(([o, s], i) => `<g class="p-ear ${i ? "p-ear-r" : "p-ear-l"}"${org(...o)}>${inHead(s)}</g>`).join("")}`}${g(wear.head, hatAt(f))}</g>`;
    }
    return `${p.first || ""}${p.under}<g class="p-neck" transform="${p.head}">${front}</g>${p.over || ""}`;
  }
  if (still) { // pose desenhada: o corpo é outro, a cabeça é a mesma em outro lugar
    const p = posed(f, still, { breed: f.breed, col, draw, wear, neck: g(wear.neck, neckAt(f)) + g(wear.mid, neckAt(f)) });
    f.shift = p.shift; f.paw = p.paw; f.rump = p.rump;
    return `${p.under}<g class="p-neck" transform="${p.head}">${face}</g>${p.over || ""}`;
  }
  const pose = posesOf(f), torso = `class="p-torso" style="transform-origin:${pose.origin};${pose.torso}"`;
  return `<g ${torso}>${wear.behind || ""}<g class="p-tail"${org(px, py)}><g transform="${f.m}">${draw(T.tail)}</g></g></g>${legs}<g ${torso}><g class="p-body"><g transform="${f.m}">${draw(T.body)}</g></g>${wear.cloth || ""}${g(wear.neck, neckAt(f))}${g(wear.mid, neckAt(f))}
    <g class="p-neck" style="transform-origin:${r2(hx / 2)}% ${r2(hy / 2)}%;${pose.head}">${face}</g></g>`;
}
// só a cabeça, no lugar da antiga (olhos em 79 e 121, y 72)
export function tracedHead(breed, k) {
  const f = frame(breed), [A, B] = order(...f.T.eyes.map(([x, y]) => f.hat(x, y))), q = 42 / (B[0] - A[0]) * 0.86;
  const s = tracedDog(f, k).slice(0, -8), i = s.indexOf('<g class="p-head"'); // sem fechar pescoço e tronco
  return `<g transform="matrix(${r2(q)} 0 0 ${r2(q)} ${r2(100 - q * (A[0] + B[0]) / 2)} ${r2(74 - q * (A[1] + B[1]) / 2)})">${s.slice(i)}</g>`;
}
// paleta simples (o resto do corpo de quem está deitado na casinha)
export function tones(breed, k) {
  const T = TRACE[breed], col = painter(T, k), at = (r) => { const i = T.roles.indexOf(r); return i < 0 ? null : col(i + 1); };
  const fur = at("f") || at("w"), body = breed === "beagle" ? "#55504d" : at("b") || at("f") || at("w");
  if (T.own) return { fur: k.fur[1], body: k.body[0], white: k.white[0], ink: "#653220" };
  return { fur, body, white: at("w") || fur, ink: "#" + T.cor[T.spots ? 0 : 0] };
}
export function tracedShadow(f) { const [x0, , x1] = f.T.box; return { cx: 100, rx: Math.round((x1 - x0) * f.s * 0.42) }; }
