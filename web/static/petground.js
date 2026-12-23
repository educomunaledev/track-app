// Track · o chão de cada cenário da casinha (0.8.0). Antes a casinha ficava sempre no mesmo ponto e, em vários
// cenários, parecia flutuar. Agora cada um tem chão de verdade (areia, neve, tábua, calçada…) até onde ela
// está, um lugar próprio para ela e a base combinando (tufos, neve, areia, tapete…).
// Chaves: item `bg` da loja ou o nível (1 a 10). Espaço do desenho: x de -90 a 200, y de 0 a 200.

const tuft = (c) => (l) => `<path d="${l.map(([x, y]) => `M${x - 4} ${y}l-3-6M${x} ${y}v-8M${x + 4} ${y}l3-6`).join("")}" stroke="${c}" stroke-width="2" stroke-linecap="round" fill="none"/>`;
const flower = (l) => l.map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="2.6" fill="${c}"/><circle cx="${x}" cy="${y}" r="1" fill="#ffb300"/>`).join("");
const spots = (c, l, o = 1) => `<g fill="${c}" opacity="${o}">${l.map(([x, y, a, b]) => `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}"/>`).join("")}</g>`;
// tábuas ou ladrilhos em perspectiva
const boards = (c, w = 1.4) => (y) => `<path d="${[0.16, 0.38, 0.66].map((k) => `M-90 ${y + (200 - y) * k}H200`).join("")}${[-3, -2, -1, 0, 1, 2, 3].map((i) => `M${55 + i * 34} ${y}L${55 + i * 66} 200`).join("")}" stroke="${c}" stroke-width="${w}" opacity=".5" fill="none"/>`;
const wave = (y) => `M-90 ${y + 3}Q-50 ${y - 4} -8 ${y + 1}T80 ${y}T150 ${y + 2}T200 ${y - 1}V200H-90Z`;
const flat = (y) => `M-90 ${y}H200V200H-90Z`;

// y0 = onde pisavam as coisas do desenho (ele sobe para o chão novo); spot = casinha quando há um cachorro [x, de baixo, largura] em %
const G = {
  park: { y0: 150, c: ["#8fd16e", "#5fae4c"], base: "grass", spot: [0, 28, 40], art: (y) => tuft("#3f8f3a")([[-70, y + 12], [-30, y + 26], [20, y + 8], [70, y + 30], [150, y + 14], [186, y + 34]]) + flower([[-52, y + 34, "#fff"], [8, y + 30, "#ff9dbb"], [112, y + 12, "#fff"], [172, y + 24, "#ffd54a"]]) },
  office: { y0: 149, c: ["#d8ab78", "#c08d58"], line: "#8a5a34", flat: true, base: "mat", spot: [2, 24, 38], art: boards("#8a5a34") },
  beach: { y0: 150, c: ["#ffe2a0", "#eec078"], base: "sand", spot: [0, 31, 38], art: (y) => spots("#d9a45c", [[-40, y + 16, 12, 1.6], [60, y + 12, 14, 1.6], [150, y + 30, 16, 1.8], [10, y + 40, 12, 1.6]], 0.6) + `<path d="M176 ${y + 22}l3 6 7 1-5 4 1 7-6-3-6 3 1-7-5-4 7-1z" fill="#ff8a5c" stroke="#b8502a" stroke-width="1.4" stroke-linejoin="round"/>` },
  space: { y0: 164, c: ["#8d7fd6", "#5b4ba8"], base: "dust", spot: [1, 26, 38], art: (y) => spots("#4a3b94", [[-60, y + 14, 13, 3], [26, y + 10, 10, 2.4], [120, y + 18, 17, 3.6], [178, y + 34, 13, 3.4], [-10, y + 40, 15, 3.6]]) + spots("#b3a7f0", [[-60, y + 11.5, 13, 1.2], [120, y + 15, 17, 1.3], [178, y + 31, 13, 1.2]], 0.8) },
  xmas_night: { y0: 154, c: ["#f4f8ff", "#c7d8f2"], base: "snow", spot: [0, 29, 40], art: (y) => spots("#b3c8ea", [[-30, y + 22, 22, 2.4], [70, y + 14, 20, 2], [150, y + 34, 24, 2.6]], 0.7) },
  rainbow: { y0: 152, c: ["#9ddb7c", "#69b957"], base: "grass", spot: [0, 30, 38], art: (y) => tuft("#4c9c45")([[-60, y + 14], [40, y + 10], [130, y + 16], [180, y + 34]]) + flower([[-30, y + 22, "#ff9dbb"], [16, y + 12, "#b39dff"], [96, y + 10, "#ffd54a"], [160, y + 24, "#fff"]]) },
  forest: { y0: 157, c: ["#7fbf7a", "#4d9455"], base: "grass", spot: [1, 27, 39], art: (y) => tuft("#33753c")([[-66, y + 18], [14, y + 9], [90, y + 12], [150, y + 30]]) + [[-40, y + 30], [184, y + 22]].map(([x, b]) => `<path d="M${x - 2.5} ${b}v7h5v-7z" fill="#fff" stroke="#8a5a4a" stroke-width="1"/><path d="M${x - 8} ${b + 1}Q${x} ${b - 11} ${x + 8} ${b + 1}Z" fill="#e24b4a" stroke="#7a1f1f" stroke-width="1.2"/><circle cx="${x - 2}" cy="${b - 3}" r="1.3" fill="#fff"/>`).join("") },
  city: { y0: 158, c: ["#a9abc0", "#84869e"], line: "#4d4f6b", flat: true, base: "none", spot: [0, 27, 40], // calçada e, na frente, a rua
    art: (y) => `<path d="${[0.2, 0.46].map((k) => `M-90 ${y + (178 - y) * k}H200`).join("")}${[-3, -2, -1, 0, 1, 2, 3].map((i) => `M${55 + i * 40} ${y}L${55 + i * 58} 178`).join("")}" stroke="#6c6e88" stroke-width="1.2" opacity=".6"/><path d="M-90 178H200V200H-90Z" fill="#43455c"/><path d="M-90 175H200V179H-90Z" fill="#d5d7e4"/><path d="M-80 190h22M-36 190h22M8 190h22M52 190h22M96 190h22M140 190h22M184 190h22" stroke="#ffd54a" stroke-width="3"/>` },
  thunder: { y0: 156, c: ["#4c5688", "#2c3460"], base: "rock", spot: [0, 27, 39], art: (y) => spots("#8fb0ea", [[-20, y + 24, 20, 2.6], [120, y + 14, 16, 2], [170, y + 36, 18, 2.4]], 0.45) },
  mountain: { y0: 158, c: ["#f7fbff", "#cfe0f4"], base: "snow", spot: [1, 29, 38], art: (y) => spots("#b5cde8", [[-40, y + 20, 20, 2.2], [60, y + 12, 22, 2], [160, y + 30, 22, 2.6]], 0.7) },
  aurora: { y0: 156, c: ["#e6f0ff", "#aac3ea"], base: "snow", spot: [0, 30, 38], art: (y) => spots("#8fb0dd", [[-30, y + 18, 18, 2], [90, y + 12, 20, 2], [168, y + 34, 20, 2.6]], 0.6) },
  castle_bg: { y0: 155, c: ["#a9dc86", "#79bf62"], base: "grass", spot: [0, 28, 39], art: (y) => `<path d="M140 ${y}C134 ${y + 20} 108 ${y + 34} 70 200H150C150 ${y + 44} 160 ${y + 20} 154 ${y}Z" fill="#f2ddb4" stroke="#cfae74" stroke-width="1.6"/>` + tuft("#5aa34c")([[-60, y + 16], [10, y + 10], [60, y + 12], [184, y + 30]]) + flower([[-30, y + 30, "#ff9dbb"], [30, y + 18, "#fff"], [176, y + 14, "#ff9dbb"]]) },
  1: { y0: 152, c: ["#a87a5a", "#84593c"], line: "#54341f", flat: true, base: "mat", spot: [1, 25, 39], art: boards("#54341f") },
  2: { y0: 178, c: ["#7fd3a8", "#55b485"], base: "grass", spot: [0, 27, 40], art: (y) => tuft("#34895f")([[-64, y + 14], [20, y + 10], [100, y + 14], [180, y + 28]]) },
  3: { y0: 150, c: ["#8ccb5f", "#58a03f"], base: "grass", spot: [0, 29, 39], art: (y) => tuft("#3b7d2b")([[-66, y + 16], [-20, y + 34], [26, y + 10], [104, y + 12], [180, y + 26]]) },
  4: { y0: 170, c: ["#f2c98a", "#d89d55"], line: "#8a4a1c", flat: true, base: "none", spot: [1, 26, 39], art: (y) => `${spots("#fff3cf", [[100, y + 34, 78, 12]], 0.55)}<path d="M-90 ${y}H200v5H-90z" fill="#ffd54a"/>` },
  5: { y0: 152, c: ["#a5714a", "#7d4f2e"], line: "#4f2e18", flat: true, base: "mat", spot: [1, 24, 38], art: boards("#4f2e18") },
  6: { y0: 158, c: ["#3b2a5c", "#22163c"], base: "rock", spot: [0, 27, 39], art: (y) => spots("#ff8a6e", [[110, y + 16, 34, 2], [100, y + 30, 46, 2.4]], 0.3) },
  7: { y0: 168, c: ["#b9bfca", "#8f96a5"], line: "#3c4250", flat: true, base: "none", spot: [1, 26, 39], art: (y) => `${boards("#6b7282", 1.2)(y)}<clipPath id="pgz"><path d="M-90 190H200V200H-90Z"/></clipPath><path d="M-90 190H200V200H-90Z" fill="#2c2c32"/><path clip-path="url(#pgz)" d="${Array.from({ length: 13 }, (_, i) => `M${-92 + i * 24} 200l10-10h12l-10 10z`).join("")}" fill="#ff9f2e"/>` },
  8: { y0: 154, c: ["#7a5aa8", "#4b3276"], line: "#2c1a4c", flat: true, base: "none", spot: [0, 27, 40], art: boards("#2c1a4c", 1.2) }, // terraço do prédio
  9: { y0: 168, c: ["#7a3fd0", "#4a2192"], base: "none", flat: true, line: "#7ff3ff", spot: [1, 26, 38], art: boards("#7ff3ff", 1.2) },
  10: { y0: 162, c: ["#ffffff", "#f6e3b8"], base: "cloud", spot: [0, 29, 39], art: (y) => `<g fill="#fff">${[[-70, 12], [-34, 9], [4, 13], [46, 9], [88, 13], [130, 9], [168, 13]].map(([x, r]) => `<circle cx="${x}" cy="${y + 3}" r="${r}"/>`).join("")}</g>${spots("#ecd29a", [[-30, y + 26, 24, 2.6], [70, y + 20, 22, 2], [160, y + 36, 24, 2.6]], 0.6)}` },
};
const any = { y0: 160, c: ["#8fd16e", "#5fae4c"], base: "grass", spot: [0, 28, 40] };
export const groundOf = (key) => G[key] || any;

/** Desenho do cenário com o chão até a altura `top` (y do horizonte). `art` = o desenho de 200 x 200. */
export function grounded(key, art, id, top) {
  const g = groundOf(key), up = Math.max(0, g.y0 - top);
  return { art: up ? `<g transform="translate(0 ${-up})">${art}</g>` : art, up,
    floor: `<defs><linearGradient id="${id}gr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${g.c[0]}"/><stop offset="1" stop-color="${g.c[1]}"/></linearGradient></defs>
    <path d="${(g.flat ? flat : wave)(top)}" fill="url(#${id}gr)"/>${g.line ? `<path d="M-90 ${top}H200" stroke="${g.line}" stroke-width="2.4"/>` : ""}${g.art ? g.art(top) : ""}` };
}

// o pé da casinha (espaço do houseSVG: chão em y 145, de x 2 a 158)
const heap = (c, d) => `<path d="M-2 150C-4 141 8 136 18 141C26 134 40 136 46 143L48 150M112 150L114 143C122 135 136 135 142 141C152 136 164 141 162 150" fill="${c}" stroke="${d}" stroke-width="2" stroke-linejoin="round"/>`;
export function houseBase(kind) {
  if (kind === "snow") return heap("#fff", "#a9c0e0");
  if (kind === "sand") return heap("#ffe2a0", "#cf9d55");
  if (kind === "dust") return heap("#9d90e0", "#4a3b94");
  if (kind === "cloud") return heap("#fff", "#e3c98e");
  if (kind === "rock") return `<path d="M2 150L6 139L18 136L28 141L32 150M132 150L136 138L148 135L157 141L160 150" fill="#7d88b8" stroke="#2c3460" stroke-width="2" stroke-linejoin="round"/><path d="M8 141l9-3M138 140l9-3" stroke="#aab4dc" stroke-width="2" stroke-linecap="round"/>`;
  return "";
}
