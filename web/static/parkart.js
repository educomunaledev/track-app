// Track · o desenho do Parque e do Escritório da equipe (petpark.js cuida do que acontece neles).
// Cena de 1200 x 620. As duas se adaptam ao tamanho da equipe: uma casinha (a de verdade de cada um) ou uma mesa por
// pessoa. Cada peça solta traz a base (y), para o cachorro passar na frente ou atrás. Só texto SVG, parado.

export const W = 1200, H = 620;
const INK = "#54291a";
const K = (w = 3) => `stroke="${INK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`;
const r0 = Math.round;
const esc = (t) => String(t).replace(/[&<>"]/g, "");
const ell = (c, l, o = 1) => `<g fill="${c}"${o < 1 ? ` opacity="${o}"` : ""}>${l.map(([x, y, a, b]) => `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}"/>`).join("")}</g>`;

// ================================================================ Parque
// Lugares das casinhas, na ordem em que enchem: [x do centro, y da base, largura]. JSON puro: um teste confere que
// nenhuma tampa a porta da outra, com qualquer número de pessoas.
export const HOMES = JSON.parse(`[
  [395, 486, 146], [205, 232, 122], [505, 252, 108], [1066, 392, 134], [838, 174, 106], [78, 392, 120],
  [925, 474, 120], [1098, 258, 108], [700, 236, 96], [655, 604, 136], [1126, 560, 126], [372, 226, 98]
]`);
const TRAIL = [[-30, 566], [110, 520], [270, 556], [430, 540], [520, 478], [462, 404], [290, 384], [150, 338], [190, 270], [350, 268], [470, 306], [556, 346], [660, 350], [706, 428], [764, 526], [880, 566], [1010, 534], [1046, 462], [966, 400], [880, 372], [812, 318], [752, 262], [800, 206], [940, 196], [1080, 186], [1230, 150]];
const POND = [818, 424, 92, 48]; // x, y, meia largura, meia altura
// céu x chão
const hill = (x) => 206 - 74 * Math.exp(-(((x - 930) / 250) ** 2)) - 14 * Math.exp(-(((x - 210) / 170) ** 2)) + 8 * Math.sin(x / 120);

// curva suave pelos pontos
function smooth(pts, n = 14) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p = [pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(pts.length - 1, i + 2)]];
    for (let j = 0; j < n; j++) {
      const t = j / n, c = [0, 1].map((k) => 0.5 * (2 * p[1][k] + (p[2][k] - p[0][k]) * t + (2 * p[0][k] - 5 * p[1][k] + 4 * p[2][k] - p[3][k]) * t * t + (3 * p[1][k] - p[0][k] - 3 * p[2][k] + p[3][k]) * t ** 3));
      out.push(c);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}
const wide = (y) => 15 + (y - 150) * 0.026; // a trilha afina ao longe
function ribbon(pts, grow = 0) {
  const side = [[], []];
  pts.forEach(([x, y], i) => {
    const [ax, ay] = pts[Math.max(0, i - 1)], [bx, by] = pts[Math.min(pts.length - 1, i + 1)], d = Math.hypot(bx - ax, by - ay) || 1, w = wide(y) + grow;
    const nx = (-(by - ay) / d) * w, ny = ((bx - ax) / d) * w * 0.82;
    side[0].push([x + nx, y + ny]); side[1].push([x - nx, y - ny]);
  });
  return `M${[...side[0], ...side[1].reverse()].map(([x, y]) => `${r0(x)} ${r0(y)}`).join("L")}Z`;
}
const trail = smooth(TRAIL);

const bush = (k, c, d, fl = "") => `<g transform="scale(${k})"><ellipse cx="0" cy="2" rx="40" ry="5" fill="#000" opacity=".16"/><path d="M-40 0C-52 -16 -38 -32 -24 -28C-22 -46 4 -50 10 -36C26 -44 44 -30 36 -16C48 -12 46 0 38 0Z" fill="${c}" ${K(2.6)}/><path d="M38 0H-18C10 -2 30 -10 36 -16C48 -12 46 0 38 0Z" fill="${d}"/><path d="M-32 -14q4-8 11-8M-12 -32q5-6 13-4M16 -30q8-4 13 2" stroke="#d6f5b0" stroke-width="3" fill="none" stroke-linecap="round" opacity=".75"/>${fl}</g>`;
const dots = (l) => l.map(([x, y, c]) => `<g transform="translate(${x} ${y})"><g fill="${c}">${[0, 72, 144, 216, 288].map((a) => `<circle cy="-3.2" r="2.6" transform="rotate(${a})"/>`).join("")}</g><circle r="1.9" fill="#ffb300"/></g>`).join("");
const tree = (k, c = "#5cb85a", d = "#37893f") => `<g transform="scale(${k})"><ellipse cx="0" cy="3" rx="40" ry="6" fill="#000" opacity=".16"/><path d="M-12 4C-7 -12 -8 -32 -9 -50H11C9 -30 9 -12 16 4Q2 8 -12 4Z" fill="#95602f" ${K(2.6)}/><path d="M4 -48H11C9 -30 9 -12 16 4L6 5C3 -12 3 -30 4 -48Z" fill="#6b3f1c"/><path d="M-3 -44L-16 -58M4 -48L16 -62" stroke="#6b3f1c" stroke-width="4" stroke-linecap="round"/>
  <path d="M-46 -60C-66 -74 -54 -102 -34 -100C-32 -128 8 -138 20 -116C44 -124 64 -100 52 -82C66 -68 50 -46 32 -52C16 -38 -8 -40 -16 -50C-30 -42 -46 -48 -46 -60Z" fill="${c}" ${K(3)}/><path d="M52 -82C66 -68 50 -46 32 -52C16 -38 -8 -40 -16 -50C10 -50 42 -62 52 -82Z" fill="${d}"/><path d="M-42 -80q0-10 11-13M-22 -106q7-13 22-12M20 -104q10-2 15 5M-16 -78q7-8 17-6" stroke="#a5e08d" stroke-width="4" fill="none" stroke-linecap="round"/></g>`;
const fence = (n, k = 1, tilt = 0) => `<g transform="scale(${k}) skewY(${tilt})">${[-30, -14].map((y) => `<path d="M-6 ${y}H${n * 26 + 2}v8H-6z" fill="#b87a42" ${K(2)}/>`).join("")}${Array.from({ length: n + 1 }, (_, i) => `<path d="M${i * 26 - 5} 4V-36l5-6 5 6V4z" fill="#a5672f" ${K(2.2)}/><path d="M${i * 26 + 1.500} 3v-38" stroke="#7a4a20" stroke-width="2"/>`).join("")}</g>`;
const bench = `<ellipse cx="0" cy="2" rx="44" ry="5" fill="#000" opacity=".16"/><path d="M-32 0v-22M32 0v-22M-30 -20v-24M30 -20v-24" ${K(5)}/><path d="M-40 -26h80l5 8h-90z" fill="#c98a4b" ${K(2.4)}/><path d="M-38 -48h76v8h-76zM-38 -37h76v7h-76z" fill="#b87a42" ${K(2.2)}/>`;
const rock = (k) => `<g transform="scale(${k})"><ellipse cx="0" cy="1" rx="20" ry="3.500" fill="#000" opacity=".16"/><path d="M-18 0C-20 -9 -10 -16 0 -15C12 -16 20 -8 17 0Z" fill="#a9aeb8" ${K(2.2)}/><path d="M17 0H-2C8 -3 12 -8 11 -13C18 -10 20 -5 17 0Z" fill="#7f8592"/><path d="M-12 -7q4-5 10-5" stroke="#e4e7ee" stroke-width="2.400" fill="none" stroke-linecap="round"/></g>`;
const reeds = (k) => `<g transform="scale(${k})"><path d="M-12 2C-14 -14 -16 -28 -22 -38C-12 -32 -7 -18 -6 0M0 2C-1 -18 0 -36 -4 -50C5 -38 6 -18 6 2M10 2C12 -12 18 -24 26 -32C24 -18 20 -8 16 2" fill="#4f9c4a" ${K(1.8)}/><path d="M-8 -4V-46M12 -2V-36" stroke="#4a7a2c" stroke-width="2.4"/><rect x="-11" y="-62" width="6.500" height="19" rx="3.200" fill="#8a5a2b" ${K(1.8)}/><rect x="9" y="-52" width="6.500" height="18" rx="3.200" fill="#8a5a2b" ${K(1.8)}/></g>`;
const lamp = (night) => `<ellipse cx="0" cy="1" rx="10" ry="3" fill="#000" opacity=".16"/>${night ? '<circle cx="0" cy="-56" r="30" fill="#ffe9a0" opacity=".28"/>' : ""}<path d="M0 0V-42" ${K(5)}/><path d="M-9 -44H9L12 -66H-12Z" fill="${night ? "#ffe27a" : "#fff7d8"}" ${K(2.6)}/><path d="M-14 -66H14L0 -78Z" fill="#4a4f5c" ${K(2.4)}/>`;
const flag = `<ellipse cx="0" cy="1" rx="9" ry="3" fill="#000" opacity=".16"/><path d="M0 0V-62" ${K(4)}/><path d="M2 -60Q16 -66 28 -58T50 -56L44 -44L50 -34Q36 -32 26 -38T2 -36Z" fill="#ff8a4c" ${K(2.2)}/><path d="M14 -50a4 4 0 1 1 4 4h8a4 4 0 1 1 4-4 4 4 0 1 1-4 4h-8a4 4 0 1 1-4-4z" fill="#fff"/>`;
const sign = `<ellipse cx="0" cy="1" rx="10" ry="3" fill="#000" opacity=".16"/><path d="M0 0V-40" ${K(6)}/><path d="M-22 -60L20 -64L22 -38L-20 -34Z" fill="#d9a066" ${K(2.4)}/><path d="M-11 -50a4 4 0 1 1 5-3l10-1a4 4 0 1 1 6 2 4 4 0 1 1-5 4l-10 1a4 4 0 1 1-6-3z" fill="#fff" ${K(1.2)}/>`;
const flowers = `<path d="M-14 2q0-14 -4-22M0 2V-28M14 2q0-12 5-18M-14 -4q-8-4-10-10M0 -6q8-4 10-10" stroke="#3f8f3a" stroke-width="2.600" fill="none" stroke-linecap="round"/><g transform="translate(-18 -22) scale(2)">${dots([[0, 0, "#b48cf2"]])}</g><g transform="translate(0 -32) scale(2.200)">${dots([[0, 0, "#ff8fb1"]])}</g><g transform="translate(19 -18) scale(1.900)">${dots([[0, 0, "#ffb347"]])}</g>`;
// ---- Épocas do Parque: ligam e desligam sozinhas pela data do computador, nas mesmas datas dos itens de época da loja
// (pet.seasons; um teste compara dia a dia). [época, início, fim]: "mês-dia" ou dias contados a partir da Páscoa.
export const SEASONS = JSON.parse(`[
  ["natal", "12-01", "12-31"], ["natal", "01-01", "01-06"], ["carnaval", -57, -37], ["pascoa", -14, 1],
  ["junina", "06-01", "07-31"], ["halloween", "10-15", "11-02"]
]`);
export function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - (b >> 2) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * (c >> 2) - h - (c % 4)) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  return new Date(y, Math.floor(n / 31) - 1, (n % 31) + 1);
}
/** A época de hoje ("" = Parque normal). */
export function parkSeason(d = new Date()) {
  const two = (v) => String(v).padStart(2, "0"), md = `${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  const off = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - easter(d.getFullYear())) / 864e5);
  return SEASONS.find(([, a, b]) => (typeof a === "string" ? md >= a && md <= b : off >= a && off <= b))?.[0] || "";
}
export const isXmas = (d) => parkSeason(d) === "natal";
const SNOW = "#fbfdff";
// neve em cima da copa das árvores (o desenho da copa vai até y -138)
const cap = (k) => `<g transform="scale(${k})"><path d="M-46 -64C-60 -78 -50 -102 -34 -99C-31 -126 6 -136 20 -115C42 -123 62 -101 51 -84C42 -92 31 -86 24 -93C14 -84 0 -94 -9 -87C-19 -94 -31 -84 -46 -64Z" fill="${SNOW}" ${K(2.4)}/><path d="M-20 -116q12-9 26-6" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/></g>`;
const snowman = `<ellipse cx="0" cy="2" rx="32" ry="5" fill="#000" opacity=".14"/><path d="M-18 -38l-24-16M-38 -51l-6-8M-38 -51l-9 1M18 -38l24-16M38 -51l3-9M38 -51l9-2" ${K(3)}/><circle cy="-22" r="25" fill="${SNOW}" ${K(2.8)}/><path d="M-21 -10q21 10 42 0" stroke="#d3e2ee" stroke-width="5" fill="none" stroke-linecap="round"/><circle cy="-61" r="18" fill="${SNOW}" ${K(2.8)}/>
  <g fill="${INK}"><circle cx="-6" cy="-65" r="2.600"/><circle cx="6" cy="-65" r="2.600"/><circle cy="-34" r="2.600"/><circle cy="-24" r="2.600"/><circle cy="-14" r="2.600"/></g><path d="M-1 -61l16 3-16 4z" fill="#ff8a2a" ${K(1.4)}/><path d="M-7 -54q7 4 14 0" stroke="${INK}" stroke-width="2" fill="none" stroke-linecap="round"/>
  <path d="M-17 -47q17 8 34 0v7q-17 8-34 0z" fill="#e2433b" ${K(2)}/><path d="M7 -42l5 17h8l-5-17z" fill="#e2433b" ${K(2)}/><path d="M-16 -77h32v5h-32zM-10 -77v-18h20v18z" fill="#2b2e38" ${K(2.2)}/><path d="M-10 -81h20" stroke="#e2433b" stroke-width="3.400"/>`;
const xtree = (k) => `<g transform="scale(${k})"><ellipse cx="0" cy="3" rx="50" ry="7" fill="#000" opacity=".16"/><path d="M-9 3v-19h18v19z" fill="#8a5428" ${K(2.4)}/><path d="M0 -152L-30 -104H-17L-47 -60H-29L-62 -16H62L29 -60H47L17 -104H30Z" fill="#2f8f4e" ${K(3)}/><path d="M0 -152L30 -104H17L47 -60H29L62 -16H24L4 -60H16L2 -104Z" fill="#23733e"/>
  <path d="M-24 -96Q0 -84 26 -98M-40 -52Q0 -36 42 -54M-54 -22Q0 -6 56 -24" stroke="#ffd54a" stroke-width="3.200" fill="none" stroke-linecap="round"/>
  ${[[-14, -92, "#ff5d5d"], [14, -94, "#4fc3ff"], [-30, -48, "#ffd54a"], [0, -44, "#ff5d5d"], [30, -50, "#b48cf2"], [-44, -18, "#4fc3ff"], [-14, -12, "#ffd54a"], [16, -14, "#ff5d5d"], [44, -20, "#5ee08a"], [0, -122, "#ffd54a"]].map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="4.600" fill="${c}" ${K(1.4)}/>`).join("")}
  <path d="M0 -172l5 10 11 1-8 8 2 11-10-5-10 5 2-11-8-8 11-1z" fill="#ffd54a" ${K(2)}/></g>`;
const gift = (c, b, k = 1) => `<g transform="scale(${k})"><ellipse cx="0" cy="1" rx="20" ry="3.600" fill="#000" opacity=".16"/><path d="M-16 0v-24h32v24z" fill="${c}" ${K(2.4)}/><path d="M-18 -24v-8h36v8z" fill="${c}" ${K(2.4)}/><path d="M-3 0v-32h6v32z" fill="${b}"/><path d="M0 -32c-6-10-16-8-12-2 2 3 8 3 12 2zM0 -32c6-10 16-8 12-2-2 3-8 3-12 2z" fill="${b}" ${K(1.8)}/></g>`;
const gifts = `${gift("#e2433b", "#ffd54a")}<g transform="translate(26 2)">${gift("#4fa3ff", "#fff", 0.8)}</g><g transform="translate(-22 4)">${gift("#5ccf7e", "#e2433b", 0.66)}</g>`;
const cane = `<ellipse cx="0" cy="1" rx="9" ry="3" fill="#000" opacity=".16"/><path d="M0 0V-50a12 12 0 0 1 24 0v6" fill="none" ${K(11)}/><path d="M0 0V-50a12 12 0 0 1 24 0v6" fill="none" stroke="#fff" stroke-width="6.400"/><path d="M0 0V-50a12 12 0 0 1 24 0v6" fill="none" stroke="#e2433b" stroke-width="6.400" stroke-dasharray="6 6"/>`;

// ---- as outras épocas: cores, o que fica no céu e no chão (`over`, `floor`) e as peças. Tudo parado, como o resto da cena.
const shade = (w = 20) => `<ellipse cx="0" cy="1" rx="${w}" ry="${w * 0.18}" fill="#000" opacity=".16"/>`;
const at = (x, y, k, svg) => `<g transform="translate(${x} ${y}) scale(${k})">${svg}</g>`;
const PARTY = ["#ff5d5d", "#ffd54a", "#4fa3ff", "#5ccf7e", "#b48cf2", "#ff9d3c"];
// varal de bandeirinhas de (x, y) a (a, b), com barriga
const bunting = (x, y, a, b, n, dip = 34) => {
  const p = (t) => [x + (a - x) * t, y + (b - y) * t + dip * 4 * t * (1 - t)];
  return `<path d="M${x} ${y}Q${(x + a) / 2} ${(y + b) / 2 + dip * 2} ${a} ${b}" fill="none" ${K(2)}/>${Array.from({ length: n }, (_, i) => { const [u, v] = p((i + 0.5) / n); return `<path d="M${r0(u - 11)} ${r0(v)}h22v26l-11-9-11 9z" fill="${PARTY[i % 6]}" ${K(1.8)}/>`; }).join("")}`;
};
const pumpkin = `${shade(24)}<path d="M-3 -30c-1-6 1-10 6-12l4 4c-3 2-4 4-3 8z" fill="#4f8a3c" ${K(2)}/><path d="M0 -30C22 -36 32 -4 14 0H-14C-32 -4 -22 -36 0 -30Z" fill="#ff8f2e" ${K(2.6)}/><path d="M-10 -29C-18 -18 -16 -6 -10 -1M10 -29C18 -18 16 -6 10 -1" stroke="#d96a16" stroke-width="2.4" fill="none"/><path d="M-13 -15l5-8 5 8zM3 -15l5-8 5 8zM-14 -10q14 5 28 0-3 8-8 7l-3-3-3 3-3-3-3 3q-6 0-8-7z" fill="#ffe27a" ${K(1.4)}/>`;
const pumpkins = `${at(22, 3, 0.66, pumpkin)}${pumpkin}`;
const grave = `${shade(24)}<path d="M-18 2V-32Q-18 -50 0 -50T18 -32V2Z" fill="#a9aeb8" ${K(2.6)}/><path d="M18 2H8V-34Q8 -46 2 -50Q18 -48 18 -32Z" fill="#868c99"/><path d="M-8 -20a4 4 0 1 1 4-3h8a4 4 0 1 1 4 3 4 4 0 1 1-4 4h-8a4 4 0 1 1-4-4z" fill="#f2f3f6"/><path d="M-24 3q3-10 8 0M14 3q4-11 9 0" fill="#7d9440" ${K(1.8)}/>`;
const ghost = `${shade(18)}<path d="M-18 -8C-22 -44 -14 -64 0 -64S22 -44 18 -8q-5 7-9 0-5 7-9 0-5 7-9 0-5 7-9 0z" fill="#fbfaff" ${K(2.6)}/><g fill="${INK}"><ellipse cx="-6" cy="-43" rx="3" ry="4.400"/><ellipse cx="7" cy="-43" rx="3" ry="4.400"/><ellipse cx="0" cy="-31" rx="4" ry="5"/></g><g fill="#ffb3c4"><circle cx="-12" cy="-35" r="2.600"/><circle cx="13" cy="-35" r="2.600"/></g>`;
const bat = `<path d="M0 -4L4 -9V-3C12 -14 24 -13 32 -4C25 -5 22 -1 21 4C16 0 11 2 9 8L0 12L-9 8C-11 2 -16 0 -21 4C-22 -1 -25 -5 -32 -4C-24 -13 -12 -14 -4 -3V-9Z" fill="#4b3670" stroke="#8a72b8" stroke-width="1.4" stroke-linejoin="round"/>`;
const lantern = `${shade(10)}<path d="M0 0V-58H20" fill="none" ${K(5)}/><g transform="translate(20 -22) scale(.72)">${pumpkin.slice(pumpkin.indexOf("<path"))}</g><path d="M20 -58V-50" ${K(2)}/>`;
const haunted = `${shade(46)}<path d="M-10 4C-6 -20 -14 -44 -8 -70L-34 -96L-28 -100L-8 -84L-12 -118L-5 -119L2 -88L26 -112L32 -107L10 -78L40 -86L42 -79L10 -62C8 -40 6 -18 14 4Z" fill="#6b4a5e" ${K(3)}/><path d="M-6 -44q6-8 12 0-6 7-12 0z" fill="#ffe27a" ${K(1.6)}/><path d="M36 -84V-68" ${K(1.8)}/>${at(36, -34, 0.72, ghost.slice(ghost.indexOf("<path")))}${at(-30, 4, 0.9, pumpkin)}`;
const bonfire = `${shade(48)}<path d="M-36 0L22 -22L27 -12L-28 9Z" fill="#a5672f" ${K(2.6)}/><path d="M36 0L-22 -22L-27 -12L28 9Z" fill="#8a5428" ${K(2.6)}/><path d="M0 -100C10 -78 34 -66 30 -36C28 -14 12 -8 0 -8S-30 -14 -30 -38C-30 -54 -18 -58 -18 -76C-10 -72 -6 -66 -6 -60C2 -68 4 -84 0 -100Z" fill="#ff7a2a" ${K(2.8)}/><path d="M2 -66C8 -52 20 -46 17 -28C15 -14 8 -11 0 -11S-17 -16 -16 -30C-15 -40 -8 -42 -8 -50C-3 -48 0 -44 0 -42C4 -48 4 -58 2 -66Z" fill="#ffd54a"/><path d="M-42 4L38 -4L40 6L-40 13Z" fill="#b87a42" ${K(2.6)}/>`;
const hay = `${shade(34)}<path d="M-30 0V-30H30V0Z" fill="#e8bd4e" ${K(2.6)}/><path d="M-30 -20H30M-30 -9H30M-20 -26l8 3M4 -25l10 2M-8 -14l9 2M14 -5l8-2M-24 -4l8-2" stroke="#b98a28" stroke-width="2"/><path d="M-14 0V-30M14 0V-30" stroke="#c2412f" stroke-width="3"/>`;
const corn = `${shade(16)}<path d="M-12 2C-12 -24 -10 -42 -14 -58M10 2C10 -20 8 -34 12 -50" stroke="#4f9c4a" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M-12 -20q-14-4-18-18 14 2 18 12M10 -16q14-4 18-18-14 2-18 12" fill="#5cb85a" ${K(1.8)}/><rect x="-20" y="-72" width="13" height="30" rx="6.500" fill="#ffd54a" ${K(2)}/><rect x="6" y="-64" width="13" height="28" rx="6.500" fill="#ffd54a" ${K(2)}/><path d="M-20 -52q6 14 14 10M19 -46q-6 14-13 9" stroke="#5cb85a" stroke-width="4" fill="none"/>`;
const pole = (c) => `${shade(10)}<path d="M0 0V-60" ${K(5)}/><path d="M0 -60L26 -52L0 -42Z" fill="${c}" ${K(2.2)}/><circle cy="-62" r="5" fill="#ffd54a" ${K(2)}/>`;
const balloon = (c, d) => `<path d="M0 -34L22 -10L0 20L-22 -10Z" fill="${c}" ${K(2.4)}/><path d="M0 -34L8 -10L0 20L-8 -10Z" fill="${d}"/><path d="M-5 17h10v7H-5z" fill="#ffb347" ${K(1.8)}/>`;
const drum = `${shade(24)}<path d="M-22 -4V-32H22V-4Q0 8 -22 -4Z" fill="#e2433b" ${K(2.6)}/><path d="M-22 -8L-11 -28L0 -4L11 -28L22 -8" stroke="#ffd54a" stroke-width="3" fill="none"/><ellipse cy="-32" rx="22" ry="7" fill="#fff6e2" ${K(2.4)}/><path d="M-6 -36L-26 -54M8 -36L26 -56" ${K(3.4)}/>`;
const mask = (c) => `${shade(10)}<path d="M0 0V-38" ${K(4.4)}/><path d="M-16 -58q-6-16-14-20 14-2 20 14M16 -58q6-16 14-20-14-2-20 14M0 -60q-7-14 0-24 7 10 0 24" fill="#5ccf7e" ${K(1.8)}/><path d="M-26 -56C-14 -66 14 -66 26 -56C28 -38 12 -32 0 -42C-12 -32 -28 -38 -26 -56Z" fill="${c}" ${K(2.4)}/><g fill="#fff" ${K(1.6)}><ellipse cx="-11" cy="-49" rx="6.500" ry="4"/><ellipse cx="11" cy="-49" rx="6.500" ry="4"/></g>`;
const float = `${shade(56)}<path d="M-54 -8L-46 -44H46L54 -8Z" fill="#b48cf2" ${K(3)}/><path d="M-50 -26Q-38 -14 -25 -26T0 -26T25 -26T50 -26" stroke="#ffd54a" stroke-width="5" fill="none"/><path d="M-34 -44V-62H34V-44Z" fill="#ff8fb1" ${K(2.8)}/><path d="M0 -114l8 16 18 3-13 12 3 18-16-8-16 8 3-18-13-12 18-3z" fill="#ffd54a" ${K(2.6)}/><g fill="#2b2e38" ${K(2)}><circle cx="-30" cy="-5" r="9"/><circle cx="30" cy="-5" r="9"/></g>`;
const egg = (c, d) => `<path d="M0 -34C12 -34 18 -16 16 -9C14 2 -14 2 -16 -9C-18 -16 -12 -34 0 -34Z" fill="${c}" ${K(2.4)}/><path d="M-15 -15l6 5 6-5 6 5 6-5 6 5" stroke="${d}" stroke-width="3" fill="none"/><path d="M-6 -27q4-3 8-1" stroke="#fff" stroke-width="2.600" fill="none" stroke-linecap="round"/>`;
const eggs = `${shade(26)}${at(-15, 1, 0.8, egg("#ff9fc0", "#fff"))}${at(15, 1, 0.84, egg("#8fd0ff", "#ffd54a"))}${at(0, 5, 0.9, egg("#ffe27a", "#b48cf2"))}`;
const basket = `${shade(28)}<path d="M-20 -22C-20 -62 20 -62 20 -22" fill="none" ${K(5.500)}/><path d="M-20 -22C-20 -62 20 -62 20 -22" fill="none" stroke="#c98a4b" stroke-width="2.600"/>${at(-10, -14, 0.66, egg("#ff9fc0", "#fff"))}${at(10, -14, 0.66, egg("#a5e08d", "#fff"))}${at(0, -12, 0.7, egg("#8fd0ff", "#ffd54a"))}<path d="M-26 -22H26L20 2H-20Z" fill="#d9a066" ${K(2.6)}/><path d="M-24 -14H24M-22 -6H22M-12 -22l3 24M12 -22l-3 24M0 -22V2" stroke="#a5672f" stroke-width="1.800"/>`;
const bunny = `${shade(40)}<path d="M-16 -74C-30 -106 -26 -128 -16 -126C-6 -124 -4 -100 -4 -80M16 -74C30 -106 26 -128 16 -126C6 -124 4 -100 4 -80" fill="#fff" ${K(2.8)}/><path d="M-15 -84C-21 -104 -19 -116 -15 -116M15 -84C21 -104 19 -116 15 -116" stroke="#ffb3c4" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M-30 0C-38 -30 -20 -44 0 -44S38 -30 30 0Q0 8 -30 0Z" fill="#fff" ${K(2.8)}/><ellipse cy="-60" rx="25" ry="22" fill="#fff" ${K(2.8)}/><g fill="${INK}"><circle cx="-9" cy="-63" r="3"/><circle cx="9" cy="-63" r="3"/></g><path d="M-3 -55h6l-3 4z" fill="#ff8fb1" ${K(1.200)}/><path d="M0 -51q-4 5-8 2M0 -51q4 5 8 2" stroke="${INK}" stroke-width="2" fill="none"/>${at(0, 4, 0.94, egg("#b48cf2", "#ffd54a"))}<g fill="#fff" ${K(2.2)}><circle cx="-15" cy="-14" r="7"/><circle cx="15" cy="-14" r="7"/></g>`;
const confetti = (n, y0, y1) => Array.from({ length: n }, (_, i) => { const x = (i * 197 + 31) % 1200, y = y0 + ((i * 89) % (y1 - y0)); return `<rect x="${x}" y="${y}" width="9" height="5" rx="1.500" fill="${PARTY[i % 6]}" transform="rotate(${(i * 47) % 180} ${x} ${y})"/>`; }).join("");
const THEMES = {
  halloween: { sky: ["#7a5aa8", "#ffb978"], dark: ["#1d1038", "#5a3470"], land: ["#cdb75c", "#96893c"], landDark: ["#8d8448", "#5d5a34"], far: ["#a583b4", "#8f7a6a"], edge: "#ecd98a", tree: [["#f08a34", "#c25f1c"], ["#d9a02c", "#a87418"]], bush: ["#c98a34", "#99611e"], tuft: "#7f7a2e",
    big: haunted, small: pumpkins, stones: [grave, ghost], side: (n) => [lantern, pumpkin, ghost, lamp(n)], over: [[150, 120, 1], [330, 60, 1.3], [560, 110, 0.9], [800, 50, 1.2], [930, 120, 0.8]].map(([x, y, k]) => at(x, y, k, bat)).join("") },
  junina: { sky: ["#69bdf2", "#ffe9c4"], dark: ["#141a4a", "#5a4a8c"], land: ["#c4d670", "#86b04c"], big: bonfire, small: corn, stones: [hay, hay], side: () => [pole("#ff5d5d"), corn, pole("#4fa3ff"), pole("#ffd54a")],
    over: `${bunting(-10, 24, 420, 20, 14)}${bunting(420, 20, 830, 20, 14)}${bunting(830, 20, 1210, 24, 13)}${at(250, 122, 0.9, balloon("#ff5d5d", "#ffd54a"))}${at(610, 128, 1.05, balloon("#4fa3ff", "#fff"))}` },
  carnaval: { sky: ["#6ac4f7", "#ffe3f0"], dark: ["#2a1458", "#7a3f94"], big: float, small: drum, stones: [drum, mask("#4fa3ff")], side: () => [mask("#b48cf2"), pole("#ff5d5d"), mask("#ff9d3c"), pole("#5ccf7e")],
    over: `${bunting(-10, 20, 600, 16, 20, 40)}${bunting(600, 16, 1210, 20, 20, 40)}`, floor: confetti(150, 260, 612) },
  pascoa: { sky: ["#8fd0ff", "#fff0f6"], dark: ["#1d2560", "#6a5aa8"], land: ["#b6e68a", "#74c465"], tree: [["#ffb0cb", "#e5809f"], ["#8bd077", "#58a855"]], big: bunny, small: eggs, stones: [basket, eggs], side: (n) => [eggs, basket, flowers, lamp(n)] },
};

// Ponte em arco, desenhada em cima da própria trilha: quem anda por ela sobe, passa entre os dois corrimãos e desce.
const DECK = [542, 674], ARCH = 24;
const trailY = (x) => { for (let i = 1; i < trail.length; i++) { const [a, b] = [trail[i - 1], trail[i]]; if (Math.min(a[0], b[0]) <= x && Math.max(a[0], b[0]) > x && a[1] > 270 && a[1] < 440) return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]); } return 340; };
const arch = (x) => (x <= DECK[0] || x >= DECK[1] ? 0 : ARCH * Math.sin((Math.PI * (x - DECK[0])) / (DECK[1] - DECK[0])));
const bridge = (() => {
  const xs = Array.from({ length: 23 }, (_, i) => DECK[0] + ((DECK[1] - DECK[0]) * i) / 22), row = (dy) => xs.map((x) => [x - dy * 0.22, trailY(x) + dy - arch(x)]), path = (l) => l.map(([x, y], i) => `${i ? "L" : "M"}${r0(x)} ${r0(y)}`).join("");
  const [a, b] = [row(-19), row(19)], low = b.map(([x, y]) => [x, y + 9]), post = ([x, y]) => `<path d="M${r0(x - 4)} ${r0(y + 8)}V${r0(y - 25)}h8V${r0(y + 8)}z" fill="#a5672f" ${K(2.2)}/><circle cx="${r0(x)}" cy="${r0(y - 26)}" r="5" fill="#c98a4b" ${K(2)}/>`;
  const rail = (l) => { const q = path(l.map(([x, y]) => [x, y - 18])); return `<path d="${q}" fill="none" ${K(8.5)}/><path d="${q}" fill="none" stroke="#c98a4b" stroke-width="4.600"/>${[0, 5, 11, 17, 22].map((i) => post(l[i])).join("")}`; };
  const planks = xs.map((_, i) => (i && i < 22 ? `M${r0(a[i][0])} ${r0(a[i][1])}L${r0(b[i][0])} ${r0(b[i][1])}` : "")).join("");
  return { back: `<path d="${path(b)}L${path(low.slice().reverse()).slice(1)}Z" fill="#8a5428" ${K(2.6)}/><path d="${path(a)}L${path(b.slice().reverse()).slice(1)}Z" fill="#c68a50" ${K(2.8)}/><path d="${planks}" stroke="#8a5428" stroke-width="2.200" opacity=".8"/>${rail(a)}`, front: rail(b) };
})();

function nearest([x, y]) {
  return trail.reduce((a, b) => (Math.hypot(b[0] - x, (b[1] - y) * 1.2) < Math.hypot(a[0] - x, (a[1] - y) * 1.2) ? b : a));
}
/** { back, things: [{x, y, svg, kind?}], homes: [{x, y, w}], walls } para `n` pessoas. `own[i]` = a pessoa tem enfeite próprio. */
export function parkScene(n, night, season = "") {
  const xmas = season === "natal", T = THEMES[season] || {};
  const homes = HOMES.slice(0, n).map(([x, y, w]) => ({ x, y, w }));
  const free = (x, y, gap = 96, tall = 60) => homes.every((b) => Math.abs(b.x - x) > gap * 0.5 + b.w * 0.5 || y < b.y - b.w * 1.02 - 8 || y > b.y + tall);
  const sky = night ? T.dark || ["#141a4a", "#3d4690"] : T.sky ? T.sky : xmas ? ["#8fb8dc", "#e8f2fa"] : ["#69bdf2", "#dff4ff"], g = xmas ? (night ? ["#dfe8f5", "#b8c8de"] : ["#fbfdff", "#dbe8f3"]) : night ? T.landDark || ["#86c46a", "#4f9c4f"] : T.land ? T.land : ["#a4dc78", "#62b454"];
  const top = Array.from({ length: 41 }, (_, i) => `${i ? "L" : "M"}${i * 30} ${r0(hill(i * 30))}`).join("");
  const far = (y, k, c) => `<path d="M0 ${y}${Array.from({ length: 13 }, (_, i) => `q${50} ${-(22 + ((i * 37) % 23)) * k} 100 ${((i * 53) % 17) - 8}`).join("")}V420H0Z" fill="${c}"/>`;
  const links = homes.map((b) => { const p = nearest([b.x, b.y + 10]); return smooth([[b.x, b.y - 6], [b.x + (p[0] - b.x) * 0.2, b.y + (p[1] - b.y) * 0.55], p], 8); });
  const [px, py, pw, ph] = POND;
  const pond = (g2) => `M${px - pw - g2} ${py - 6}C${px - pw - g2} ${py - ph - g2} ${px - 30} ${py - ph - g2 - 8} ${px + 6} ${py - ph - g2 * 0.9 + 4}C${px + 60} ${py - ph - g2 - 4} ${px + pw + g2} ${py - ph * 0.8} ${px + pw + g2} ${py}C${px + pw + g2} ${py + ph * 0.8} ${px + 50} ${py + ph + g2 + 4} ${px + 4} ${py + ph + g2}C${px - 40} ${py + ph + g2 + 6} ${px - pw - g2} ${py + ph * 0.7} ${px - pw - g2} ${py - 6}Z`;
  const stream = smooth([[650, 176], [622, 250], [606, 330], [600, 400], [584, 470], [556, 550], [538, 660]], 10);
  const stones = trail.filter((_, i) => i % 9 === 4).map(([x, y], i) => [r0(x + (i % 3 - 1) * 9), r0(y + (i % 2 ? 5 : -5)), 5 + (i % 3) * 2, 2.6 + (i % 2)]);
  const grass = [[60, 300], [300, 330], [250, 440], [330, 320], [500, 420], [650, 560], [700, 560], [880, 300], [960, 310], [1010, 240], [1150, 330], [700, 320], [440, 600], [210, 590], [60, 470], [1080, 600], [840, 600], [960, 250], [1180, 470], [660, 290], [430, 330]];
  const back = `<defs><linearGradient id="pkS" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient><linearGradient id="pkG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${g[0]}"/><stop offset="1" stop-color="${g[1]}"/></linearGradient>
    <linearGradient id="pkW" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${xmas ? "#e4f5fd" : "#8fdcf5"}"/><stop offset="1" stop-color="${xmas ? "#a9d8f0" : "#4aa6dc"}"/></linearGradient></defs><rect width="${W}" height="300" fill="url(#pkS)"/>
    ${night ? `<circle cx="1040" cy="70" r="60" fill="#fff3c4" opacity=".12"/><path d="M1052 34A40 40 0 1 0 1078 92A44 44 0 0 1 1052 34Z" fill="#fff1b8"/><g fill="#fff">${[[90, 50], [190, 96], [310, 40], [400, 92], [480, 30], [590, 74], [690, 36], [760, 100], [880, 40], [960, 96], [1130, 60], [1170, 120]].map(([x, y], i) => (i % 3 ? `<circle cx="${x}" cy="${y}" r="${1.4 + (i % 2)}"/>` : `<path d="M${x} ${y - 7}Q${x + 1} ${y - 1} ${x + 7} ${y}Q${x + 1} ${y + 1} ${x} ${y + 7}Q${x - 1} ${y + 1} ${x - 7} ${y}Q${x - 1} ${y - 1} ${x} ${y - 7}Z"/>`)).join("")}</g>`
    : `<circle cx="1050" cy="74" r="62" fill="#fff6c8" opacity=".55"/><circle cx="1050" cy="74" r="40" fill="#ffdc55"/>${[[170, 70, 1.5], [470, 46, 1.1], [690, 92, 1.3]].map(([x, y, k]) => `<g transform="translate(${x} ${y}) scale(${k})"><path d="M-34 10C-46 10 -46 -6 -32 -7C-30 -22 -10 -24 -3 -13C7 -22 25 -16 25 -5C40 -6 42 10 30 10Z" fill="#fff"/><path d="M-34 10C-42 10 -44 4 -42 0C-30 7 18 7 36 1C37 6 34 10 30 10Z" fill="#cfe6f5"/></g>`).join("")}`}
    ${far(196, 1.5, xmas ? (night ? "#56679e" : "#d3e3f1") : night ? "#2c3a78" : T.far?.[0] || "#a9dcc0")}${far(212, 1, xmas ? (night ? "#7488b8" : "#bcd3e7") : night ? "#2f5a78" : T.far?.[1] || "#82c9a0")}
    <path d="${top}V${H}H0Z" fill="url(#pkG)"/><path d="${top}" fill="none" stroke="${xmas ? "#fff" : night ? T.edge || "#b8e08f" : T.edge || "#d6f5ae"}" stroke-width="5" opacity=".7"/>
    <path d="M0 330Q200 250 420 330T820 300T1200 330V420Q900 360 700 400T300 390T0 420Z" fill="#fff" opacity=".06"/><path d="M0 560Q300 600 600 580T1200 590V620H0Z" fill="#2f7a3a" opacity=".16"/>
    <clipPath id="pkC"><path d="${top}V${H}H0Z"/></clipPath><g clip-path="url(#pkC)"><path d="${ribbon(stream, 3)}" fill="#c9a266"/><path d="${ribbon(stream, -3)}" fill="url(#pkW)"/></g>
    <path d="${pond(11)}" fill="#e6c98f" stroke="#c19a58" stroke-width="3"/><path d="${pond(0)}" fill="url(#pkW)" stroke="#3587bd" stroke-width="3"/><path d="${pond(-12)}" fill="none" stroke="#c9f0fb" stroke-width="2.600" opacity=".55"/>
    <path d="M${px - 50} ${py - 12}q16-5 32 0M${px + 10} ${py + 20}q18-5 36 0M${px + 4} ${py - 28}q12-4 24 0M${px - 40} ${py + 18}q10-3 20 0" stroke="#e8fbff" stroke-width="3.400" fill="none" stroke-linecap="round"/>
    ${xmas ? "" : [[px + 48, py - 8, 1], [px - 22, py + 30, 0.8]].map(([x, y, k]) => `<g transform="translate(${x} ${y}) scale(${k})"><path d="M-18 0A18 8 0 1 0 16 -4L2 -1Z" fill="#62b858" ${K(1.8)}/><g transform="translate(-4 -5) scale(1.300)">${dots([[0, 0, "#ffc4dc"]])}</g></g>`).join("")}
    ${[trail, ...links].map((l) => `<path d="${ribbon(l, 3.5)}" fill="${xmas ? "#b9c9da" : "#b98d50"}"/>`).join("")}${[trail, ...links].map((l) => `<path d="${ribbon(l)}" fill="${xmas ? "#e3ebf3" : "#edcf98"}"/>`).join("")}${ell(xmas ? "#c6d4e2" : "#d8b06e", stones, 0.8)}
    ${xmas ? ell("#fff", [[150, 420, 70, 12], [460, 370, 60, 10], [980, 560, 80, 12], [330, 580, 70, 11], [1100, 380, 50, 8]], 0.7) : `<path d="${grass.map(([x, y]) => `M${x - 6} ${y}l-4-9M${x} ${y}v-12M${x + 6} ${y}l4-9`).join("")}" stroke="${T.tuft || (night ? "#3b8344" : "#4a9c45")}" stroke-width="2.600" stroke-linecap="round"/>`}
    ${xmas ? "" : [[130, 450, "#fff"], [340, 300, "#fff"], [636, 452, "#ff8fb1"], [720, 372, "#fff"], [1150, 420, "#fff"], [980, 350, "#ffd54a"], [40, 340, "#ff8fb1"], [470, 350, "#ffd54a"], [900, 250, "#fff"], [250, 600, "#ffd54a"], [760, 600, "#fff"]].map(([x, y, c]) => `<g transform="translate(${x} ${y}) scale(1.500)">${dots([[0, 0, c]])}</g>`).join("")}${T.floor || ""}
    ${night ? `<path d="${top}V${H}H0Z" fill="#101a4a" opacity=".2"/>` : ""}${T.over || ""}`;
  // onde não se pisa: [x0, y0, x1, y1] da base de cada coisa (parkmap.js)
  const things = [], solids = homes.map((b) => [b.x - b.w * 0.5, b.y - b.w * 0.36, b.x + b.w * 0.5, b.y + 4]);
  const put = (x, y, svg, w = 70, o = {}) => { if (!free(x, y, w, w === 104 ? 150 : 60)) return false; things.push({ x, y, svg, ...o }); if (w !== 40) solids.push(w === 60 ? [x - 14, y - 22, x + 112, y + 10] : [x - w * 0.3, y - 16, x + w * 0.3, y + 8]); return true; };
  if (xmas) [[980, 330], [1080, 300], [300, 330], [880, 592], [1150, 470], [470, 206], [180, 600]].some(([x, y]) => put(x, y, xtree(0.8 + (y - 200) / 900), 104)); // a árvore de Natal: no primeiro lugar livre
  // a peça grande da época (fogueira, carro alegórico…): no primeiro lugar livre
  const big = T.big && [[864, 598], [980, 330], [300, 330], [1150, 470], [180, 600], [470, 206]].find(([x, y]) => put(x, y, `<g transform="scale(${(0.7 + (y - 200) / 900).toFixed(2)})">${T.big}</g>`, 100));
  // a ponte fica sempre; o resto entra onde não há casinha
  const deck = { x0: DECK[0], x1: DECK[1], z: Math.round(trailY(DECK[0])) + 12, y: trailY, up: (x, y) => (Math.abs(y - trailY(x)) < 24 ? arch(x) : 0) };
  things.push({ x: 0, y: deck.z - 34, svg: `<g transform="translate(0 ${34 - deck.z})">${bridge.back}</g>` }, { x: 0, y: deck.z + 1, svg: `<g transform="translate(0 ${-deck.z - 1})">${bridge.front}</g>` });
  const t = (k, c, d) => tree(k, ...(xmas ? ["#3f9a5e", "#2c7a48"] : T.tree ? T.tree[c ? 1 : 0] : [c, d].filter(Boolean))) + (xmas ? cap(k) : ""); // no Natal, com neve em cima
  put(62, 236, t(0.86), 104); put(330, 196, t(0.6), 104); put(470, 206, t(0.66), 104); put(720, 196, t(0.74), 104); put(1160, 208, t(0.7, "#4fae62", "#2f7f45"), 104);
  put(1166, 440, t(1.06), 104); put(30, 520, t(1.12), 104); put(1140, 600, t(1.15, "#4fae62", "#2f7f45"), 104); if (big?.[0] !== 980) put(980, 330, t(0.8), 104);
  put(6, 300, fence(4, 0.9, -8), 60); put(1010, 606, fence(4, 1, 6), 60); put(1080, 300, bench, 80); put(250, 470, xmas ? snowman : T.stones?.[0] || rock(1.3), 30); put(672, 500, xmas ? `<g transform="scale(.8)">${snowman}</g>` : T.stones?.[1] || rock(1.2), 30); put(108, 306, rock(1), 30);
  put(130, 470, xmas ? gifts : T.small || flowers, 40); put(700, 600, xmas ? gifts : T.small || flowers, 40); put(1120, 330, xmas ? gifts : T.small || flowers, 40);
  things.push({ x: 742, y: 402, svg: reeds(0.9) }, { x: 884, y: 404, svg: reeds(0.8) }, { x: 776, y: 482, svg: reeds(0.8) });
  // cada casinha ganha um enfeite diferente ao lado (bandeira, placa, flores, lampião)
  homes.forEach((b, i) => {
    const k = b.w / 130, s = i % 2 ? 1 : -1, kind = (xmas ? [cane, gifts, cane, lamp(night)] : T.side ? T.side(night) : [sign, flag, flowers, lamp(night)])[i % 4];
    things.push({ x: b.x + s * (b.w * 0.5 + 16 * k), y: b.y + 5, svg: `<g transform="scale(${k.toFixed(2)})">${kind}</g>`, side: i });
    solids.push([b.x + s * (b.w * 0.5 + 16 * k) - 18, b.y - 12, b.x + s * (b.w * 0.5 + 16 * k) + 18, b.y + 10]);
  });
  // moitas: dá para entrar
  const bushes = [[300, 330], [462, 604], [1010, 292], [150, 600]].filter(([x, y]) => free(x, y, 80)).slice(0, 3);
  bushes.forEach(([x, y], i) => things.push({ x, y, kind: "bush", svg: xmas ? bush(0.86 + (y - 250) / 900, "#3f9a5e", "#2c7a48", `<path d="M-40 -14C-42 -27 -29 -31 -23 -27C-20 -43 4 -47 10 -35C25 -42 41 -30 35 -18C22 -25 8 -23 -3 -26C-16 -21 -29 -24 -40 -14Z" fill="${SNOW}" ${K(2)}/>`)
    : bush(0.86 + (y - 250) / 900, T.bush?.[0] || ["#62bf5c", "#4fae62", "#74c455"][i], T.bush?.[1] || ["#3a8f43", "#2f7f45", "#458f36"][i], dots([[-18, -14, "#ff8fb1"], [8, -24, "#fff"], [22, -10, "#ffd54a"]])) }));
  return { back, things, homes, solids, stream, deck, trails: [trail, ...links], pond: { x: px, y: py, rx: pw + 12, ry: ph + 12 }, top: (x) => hill(x) + 26 };
}

// ================================================================ Escritório
const SCREENS = ["#7c5cff", "#2f9ee8", "#2fae66", "#f59a2d", "#ee5a52", "#16a5a5", "#d85bb0"];
const chair = `<path d="M0 -8V-30" ${K(6)}/><path d="M0 -10L-20 2M0 -10L20 2M0 -10L-8 6M0 -10L10 6" ${K(5)}/><g fill="#2b2e38">${[[-20, 4], [20, 4], [-8, 8], [10, 8]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.600"/>`).join("")}</g>`;
const plate = (x, y, sk, nick, w = 74) => `<g transform="translate(${x} ${y}) skewY(${sk})"><rect x="${-w / 2}" y="-11" width="${w}" height="22" rx="6" fill="#fff6e2" ${K(2.4)}/><text y="5.500" text-anchor="middle" font-size="${nick.length > 9 ? 12 : 15}" font-weight="800" font-family="Segoe UI, sans-serif" fill="${INK}">${esc(nick)}</text></g>`;
const screen = (c, a, i) => `<g transform="${a}"><path d="M-4 8h8v12h-8z" fill="#3a3f4c" ${K(2)}/><rect x="-33" y="-36" width="66" height="46" rx="5" fill="#2b2f3a" ${K(3)}/><rect x="-28" y="-31" width="56" height="36" rx="2.500" fill="${c}"/><path d="M-28 -31h30l-22 36h-8z" fill="#fff" opacity=".14"/><path d="${["M-20 -4l12-10 9 6 17-17", "M-20 -8l10-8 10 9 18-15", "M-20 -2l14-14 8 5 16-12"][i % 3]}" stroke="#fff" stroke-width="3.600" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>`;
const mug = (x, y) => `<g transform="translate(${x} ${y})"><path d="M-7 -14H7V0Q0 4 -7 0Z" fill="#fff" ${K(2)}/><path d="M7 -11c7 0 7 8 0 8" fill="none" ${K(2)}/><ellipse cy="-14" rx="7" ry="2" fill="#6b3f22"/></g>`;
// mesa de frente (meio) e na diagonal (lados); o chão da mesa fica em y 0
function desk(nick, i, side) {
  const c = SCREENS[i % SCREENS.length], name = String(nick).slice(0, 12);
  if (!side) {
    return `<ellipse cx="0" cy="2" rx="92" ry="9" fill="#000" opacity=".14"/><g transform="translate(0 -4)">${chair}</g><path d="M-76 0V-56h10V0zM66 0V-56h10V0z" fill="#a5672f" ${K(2.8)}/><path d="M-84 -64H84V-40H-84Z" fill="#c98a4b" ${K(2.8)}/><path d="M-92 -70L-78 -88H78L92 -70Z" fill="#e0a667" ${K(2.8)}/><path d="M-92 -70H92v8H-92z" fill="#b87a42" ${K(2.6)}/>
      <path d="M-26 -78h40l3 5h-46z" fill="#f4f6fa" ${K(1.6)}/>${screen(c, "translate(0 -100)", i)}${mug(56, -74)}${plate(0, -48, 0, name, 84)}`;
  }
  // desenhada para a esquerda (frente virada para o meio da sala); a da direita é o espelho, com o nome sem espelhar
  const art = `<ellipse cx="4" cy="0" rx="98" ry="14" fill="#000" opacity=".14"/><g transform="translate(-58 -18)">${chair}<path d="M-18 -34Q0 -42 20 -32L18 -24Q0 -32 -18 -26Z" fill="#3a3f4c" ${K(2.6)}/><path d="M-24 -40C-30 -74 -22 -88 -4 -86C10 -84 14 -72 12 -42Q-6 -48 -24 -40Z" fill="#4a5060" ${K(2.8)}/><path d="M-16 -46C-20 -70 -14 -80 -4 -79" stroke="#7d8494" stroke-width="3" fill="none" stroke-linecap="round"/></g>
    <path d="M-68 -36V-74h10v42zM74 -24V-70h10v40z" fill="#8a5428" ${K(2.6)}/><path d="M-84 -80L-10 -58V-32L-84 -54Z" fill="#b87a42" ${K(2.8)}/><path d="M-10 -58L92 -84V-60L-10 -32Z" fill="#c98a4b" ${K(2.8)}/><path d="M-84 -82L22 -108L92 -86L-10 -58Z" fill="#e0a667" ${K(2.8)}/>
    <path d="M-15 4V-36l5-1 5 1V4z" fill="#a5672f" ${K(2.6)}/><path d="M82 -20V-62l5-1 4 1V-20z" fill="#a5672f" ${K(2.6)}/><path d="M-84 -14V-56l9 3v38z" fill="#a5672f" ${K(2.6)}/>${mug(-44, -76)}`;
  return `${side > 0 ? `<g transform="scale(-1 1)">${art}</g>` : art}${screen(c, side > 0 ? "matrix(.86 .2 0 1 -22 -108)" : "matrix(.86 -.2 0 1 22 -108)", i)}${plate(side > 0 ? -42 : 42, -57, side > 0 ? 14 : -14, name)}`;
}
// lugares em arco, em volta do tapete; mais gente = mesas menores e, depois de 9, uma segunda fileira atrás
export function deskSpots(n) {
  const one = (m, rx, ry, cy, k) => Array.from({ length: m }, (_, i) => {
    const t = m === 1 ? 0.5 : m === 2 ? 0.28 + 0.44 * i : m === 3 ? 0.14 + 0.36 * i : i / (m - 1), a = Math.PI * t, x = 600 - Math.cos(a) * rx;
    return { x: r0(x), y: r0(cy - Math.sin(a) * ry), w: r0(190 * k), side: Math.abs(x - 600) < rx * 0.2 ? 0 : x < 600 ? -1 : 1 };
  });
  if (n <= 5) return one(n, 452, 142, 520, 0.94);
  if (n <= 9) return one(n, 486, 170, 530, [0.84, 0.74, 0.68, 0.62][n - 6]);
  const back = Math.min(9, Math.ceil(n / 2));
  return [...one(back, 400, 60, 392, 0.5), ...one(Math.min(9, n - back), 500, 74, 560, 0.56)];
}
export function officeScene(people, night) {
  const win = (x) => `<rect x="${x}" y="44" width="196" height="134" rx="12" fill="#9fb0c6" ${K(3)}/><rect x="${x + 11}" y="55" width="174" height="112" rx="5" fill="${night ? "#1d2c5e" : "#a9dcfb"}"/><path d="M${x + 11} 167v-34h24v-18h30v26h22v-44h34v36h20v-20h26v28h18v26z" fill="${night ? "#314a8a" : "#7fb4dc"}"/>
    ${night ? `<g fill="#ffd878">${[[42, 124], [52, 136], [96, 108], [106, 122], [96, 136], [150, 128], [160, 142]].map(([a, b]) => `<rect x="${x + a}" y="${b}" width="6" height="7"/>`).join("")}</g><g fill="#fff">${[[32, 74], [80, 68], [140, 78], [166, 66]].map(([a, b]) => `<circle cx="${x + a}" cy="${b}" r="1.800"/>`).join("")}</g>` : `<path d="M${x + 120} 84c-8 0-8-11 1-11 2-10 15-10 18-2 10-3 14 13 3 13z" fill="#fff"/>`}
    <path d="M${x + 11} 130L${x + 70} 55H${x + 96}L${x + 11} 162zM${x + 120} 167L${x + 185} 88V112L${x + 146} 167z" fill="#fff" opacity=".13"/><path d="M${x + 98} 55v112M${x + 11} 108h174" stroke="#9fb0c6" stroke-width="7"/><rect x="${x - 6}" y="174" width="208" height="10" rx="3" fill="#b6c4d6" ${K(2.4)}/>`;
  const floor = 318, plank = Array.from({ length: 13 }, (_, i) => { const x = i * 110 - 60; return `M${600 + (x - 600) * 0.82} ${floor}L${600 + (x - 600) * 1.55} ${H}`; }).join("");
  const back = `<defs><linearGradient id="ofW" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${night ? "#e9dfe0" : "#fff3e2"}"/><stop offset="1" stop-color="${night ? "#dccfd4" : "#fbe6d0"}"/></linearGradient><linearGradient id="ofF" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${night ? "#d9b27c" : "#f2cf98"}"/><stop offset="1" stop-color="${night ? "#c79b62" : "#e8ba7a"}"/></linearGradient></defs>
    <rect width="${W}" height="${floor}" fill="url(#ofW)"/><rect y="240" width="${W}" height="${floor - 240}" fill="${night ? "#bdb2d0" : "#dccfe8"}"/><rect y="236" width="${W}" height="7" fill="#fff" opacity=".75"/><rect y="${floor - 12}" width="${W}" height="12" fill="#b7a5cc"/><rect y="${floor}" width="${W}" height="${H - floor}" fill="url(#ofF)"/>
    <path d="M0 ${floor + 46}H${W}M0 ${floor + 112}H${W}M0 ${floor + 202}H${W}${plank}" stroke="#b5823f" stroke-width="2" opacity=".42" fill="none"/><path d="M0 ${floor}H${W}" stroke="#8f7aa8" stroke-width="3"/>
    ${night ? "" : `<path d="M130 ${floor}L50 ${H}H300L250 ${floor}ZM1010 ${floor}L1060 ${H}H1200V540L1120 ${floor}Z" fill="#fff" opacity=".16"/>`}${win(64)}${win(940)}
    <rect x="418" y="30" width="364" height="176" rx="14" fill="#b9c4d2" ${K(3.4)}/><rect x="430" y="42" width="340" height="152" rx="6" fill="#fff"/><path d="M470 166v-36h34v36zM518 166v-60h34v60zM566 166V82h34v84z" fill="#7c5cff"/><path d="M518 166v-60h34v60z" fill="#f59a2d"/><path d="M566 166V82h34v84z" fill="#2f9ee8"/><path d="M460 167H612" stroke="#8d97a8" stroke-width="3"/><path d="M468 108Q520 104 552 66" stroke="#ee5a52" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M632 78h112M632 102h88M632 126h104M632 150h70" stroke="#d5dbe4" stroke-width="8" stroke-linecap="round"/><path d="M560 206h80v7h-80z" fill="#8d97a8" ${K(2)}/>
    <ellipse cx="600" cy="520" rx="332" ry="82" fill="#2f5fb5"/><ellipse cx="600" cy="516" rx="326" ry="78" fill="#4a86dd"/><ellipse cx="600" cy="516" rx="286" ry="62" fill="#5c98ea"/><ellipse cx="600" cy="516" rx="262" ry="54" fill="none" stroke="#cfe2ff" stroke-width="4" stroke-dasharray="11 12" stroke-linecap="round"/>`;
  const sofa = `<ellipse cx="0" cy="2" rx="136" ry="9" fill="#000" opacity=".14"/><path d="M-104 -6V2M104 -6V2" ${K(8)}/><path d="M-112 -20V-74Q-112 -96 -90 -96H-6Q0 -96 0 -90Q0 -96 6 -96H90Q112 -96 112 -74V-20Z" fill="#43a27c" ${K(3.4)}/><path d="M0 -90V-44" ${K(2.6)}/><path d="M-104 -46H104V-10H-104Z" fill="#57b98f" ${K(3)}/><path d="M0 -46V-28M-104 -28H104" ${K(2.4)}/><path d="M-98 -84q4-6 12-6M14 -84q4-6 12-6" stroke="#a5e3c6" stroke-width="4" fill="none" stroke-linecap="round"/>
    ${[-1, 1].map((s) => `<g transform="scale(${s} 1)"><path d="M98 -6Q92 -58 112 -62Q136 -62 136 -42V-10Q136 -2 126 -2H106Q98 -2 98 -6Z" fill="#43a27c" ${K(3.2)}/><path d="M62 -76L90 -68L82 -42L54 -50Z" fill="#8fd9a8" ${K(2.4)}/></g>`).join("")}`;
  const coffee = `<ellipse cx="0" cy="2" rx="84" ry="7" fill="#000" opacity=".14"/><path d="M-76 0V-64H76V0Z" fill="#f3e6cf" ${K(3)}/><path d="M-26 -58V-4M26 -58V-4" ${K(2)}/><path d="M-34 -36v10M-18 -36v10M34 -36v10" ${K(3)}/><rect x="-84" y="-74" width="168" height="12" rx="4" fill="#c98a4b" ${K(2.8)}/>
    <g transform="translate(-42 -74)"><path d="M-30 0V-74H26V-52H-8V-12H28V0Z" fill="#4a5060" ${K(3)}/><path d="M-24 -68h44v10h-44z" fill="#6d7688"/><circle cx="12" cy="-63" r="3" fill="#5cf08a"/><circle cx="-20" cy="-30" r="4" fill="#ee5a52"/><path d="M0 -42H24L28 -16Q28 -12 24 -12H0Q-4 -12 -4 -16Z" fill="#dff2fb" ${K(2.4)}/><path d="M-2 -28H26L28 -16Q28 -12 24 -12H0Q-4 -12 -4 -16Z" fill="#5c3317"/><path d="M27 -38q12 0 9 16" fill="none" ${K(3)}/></g><path class="pk-steam" d="M-46 -156q-6-8 0-14t0-14M-32 -156q-6-8 0-14t0-14" stroke="#b9b0c0" stroke-width="3.400" fill="none" stroke-linecap="round"/>${mug(22, -75)}${mug(44, -75)}`;
  const shelf = `<path d="M-40 0H40v8H-40z" fill="#c98a4b" ${K(2.4)}/>${mug(-20, -1)}${mug(4, -1)}<path d="M16 -2l3-16h14l3 16z" fill="#eef6fb" ${K(1.8)}/>`;
  const plant = `<ellipse cx="0" cy="2" rx="32" ry="6" fill="#000" opacity=".16"/><g fill="#4caf50" ${K(2.4)}><path d="M0 -40C-34 -52 -52 -86 -44 -104C-20 -98 -4 -70 0 -40Z"/><path d="M0 -40C34 -52 54 -84 48 -104C24 -100 6 -72 0 -40Z"/><path d="M0 -40C-18 -70 -16 -116 0 -130C18 -114 18 -70 0 -40Z"/><path d="M-2 -38C-30 -36 -48 -48 -54 -62C-32 -66 -12 -54 -2 -38Z"/><path d="M2 -38C30 -36 48 -48 54 -62C32 -66 12 -54 2 -38Z"/></g><path d="M0 -42V-118M-2 -44L-36 -92M2 -44L38 -92" stroke="#2c7a38" stroke-width="2.400" fill="none"/><path d="M-30 -44H30V-32H24L18 0H-18L-24 -32H-30Z" fill="#e8743b" ${K(3)}/><path d="M8 -32H24L18 0H6Z" fill="#b9501f"/>`;
  const spots = deskSpots(people.length);
  const homes = spots.map((s) => ({ ...s })), many = people.length > 9;
  const things = [
    { x: many ? 600 : 600, y: 334, svg: sofa, kind: "sofa" }, { x: 862, y: 338, svg: coffee, kind: "coffee" }, { x: 890, y: 214, svg: shelf },
    { x: 1150, y: 372, svg: plant }, { x: 44, y: 372, svg: plant },
    ...spots.map((s, i) => ({ x: s.x, y: s.y, desk: i, svg: `<g transform="scale(${(s.w / 190).toFixed(3)})">${desk(people[i].nick, i, s.side)}</g>` })),
  ];
  const solids = [[452, 0, 748, 352], [772, 0, 952, 356], [1112, 340, 1190, 384], [8, 340, 84, 384], ...homes.map((b) => [b.x - b.w * 0.5 - 8, b.y - b.w * 0.62, b.x + b.w * 0.5 + 8, b.y + 22])]; // a mesa inteira: ninguém para encostado no pé
  return { back, things, homes, solids, top: () => 344 };
}
