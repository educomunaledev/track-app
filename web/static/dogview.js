// Track · os cachorros de frente e de costas (0.8.0), sentados ou em pé. A cabeça, as patas, o pé e o rabo são os da
// própria raça; o tronco é novo, porque o traço original só existe de lado. Roupa: cor, estampa, capa, asa e saia seguem junto.
import { FUR, curve, measure, outline, thin } from "./dogpose.js";
const r1 = (n) => Math.round(n * 10) / 10;

// cores de cada raça, pelo número do traço: frente, peito, costas, quadril e nuca
const TONE = {
  beagle: [7, 12, 3, 7, 7], husky: [3, 10, 3, 3, 3], rottweiler: [4, 0, 4, 4, 4], pinscher: [3, 0, 3, 3, 3], dalmata: [9, 0, 9, 9, 9], poodle: [7, 0, 7, 7, 7], pitbull: [5, 11, 5, 5, 5],
  vira: [5, 11, 5, 5, 5], pug: [9, 0, 9, 9, 9], salsicha: [4, 0, 4, 4, 4], spitz: [9, 13, 9, 9, 9], yorkshire: [9, 11, 9, 9, 8], shihtzu: [9, 11, 9, 9, 9], lhasa: [9, 11, 9, 9, 9],
};
export const isView = (kind) => /^(front|rear)/.test(kind);
export const isRear = (kind) => /^rear/.test(kind);

/** Corpo de frente ou de costas. kind = front | rear (sentado) | front-up | rear-up (em pé). Devolve o mesmo que `posed`. */
export function viewed(f, kind, { breed, col, draw, wear }) {
  const T = f.T, M = measure(T), G = M.ground, u = M.u, rear = isRear(kind), up = kind.endsWith("-up"), INK = "#" + T.cor[0], fur = FUR[breed] || "";
  const [base, bib, back, hip] = TONE[breed] || TONE.vira, c = (T.neck[0] + T.neck[2]) / 2, D = T.waist[2] - M.back(T.waist[0]), id = `vw${r1(Math.random() * 1e6)}`;
  const A = M.legs[M.fore[0]], H = M.legs[M.hind[0]], d = up ? 0 : 30, dx = 100 - f.at(c, 0)[0], dir = f.sx > 0 ? 1 : -1;
  const art = (s) => `<g transform="matrix(${f.m.slice(7, -1).split(" ").map((v, i) => (i === 4 ? r1(+v + dx) : v)).join(" ")})">${s}</g>`;
  const P = (x, y) => [f.at(c + x, y)[0] + dx, f.at(c + x, y)[1]], org = (x, y) => P(x, y).map((v) => `${r1(v / 2)}%`).join(" ");
  const line = (q, w = 9, k = INK, o = 1) => `<path d="${q}" fill="none" stroke="${k}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${o}"` : ""}/>`;
  const shape = (q, k, w = 11) => `<path d="${q}" fill="${k}" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round"/>`;
  const dark = /^#[0-4]/.test(col(rear ? back : base));
  // metade direita espelhada -> contorno fechado, com mecha ou cacho se a raça tem
  const round = (half, hairy) => {
    const pts = curve([...half.map(([x, y]) => [c + x, y]), ...half.slice().reverse().filter(([x]) => x > 1).map(([x, y]) => [c - x, y])], 7);
    return outline(fur && fur !== "soft" ? thin(pts, 3) : pts, fur === "soft" ? "" : fur, hairy || ((x, y) => y < G - 30));
  };
  const top = T.neck[4] - (rear ? 62 : 128) + d, nw = Math.min(D * 0.4, T.top[2] * 0.34), sw = D * 0.48, hw = D * (up ? 0.52 : 0.68), mid = (top + G) / 2;
  const foot = (leg, x, w = 1, h = 1, y = G, a = 0) => { // o pé da raça
    const [x0, , x1, y1] = leg.box, high = Math.min(74, (y1 - leg.y) * 0.46), k = `${id}f${Math.round(x)}`;
    return `<clipPath id="${k}"><path d="M${x0 - 20} ${y1 - high}Q${(x0 + x1) / 2} ${y1 - high - 16} ${x1 + 20} ${y1 - high}V${y1 + 20}H${x0 - 20}Z"/></clipPath><g transform="translate(${r1(c + x)} ${y}) rotate(${a}) scale(${x < 0 ? -w : w} ${h}) translate(${-(x0 + x1) / 2} ${-y1})"><g clip-path="url(#${k})">${draw(leg.L)}</g></g>`;
  };
  const limb = (leg, x, k, cls, s = 1) => `<g class="p-leg ${cls}" style="transform-origin:${org(x, leg.y + d)}">${art(`<g transform="translate(${r1(c + x)} ${G}) scale(${x < 0 ? -s : s} ${r1(k * 100) / 100}) translate(${-(leg.box[0] + leg.box[2]) / 2} ${-leg.box[3]})">${draw(leg.L)}</g>`)}</g>`;
  const spots = (l) => (T.spots ? l.map(([x, y, a, b]) => `<ellipse cx="${r1(c + x)}" cy="${r1(y)}" rx="${a}" ry="${b}" fill="${col(1)}"/>`).join("") : "");

  // tronco
  const belly = up ? T.waist[2] + 6 : G - 6;
  const torso = round(up ? [[0, top], [nw, top + 14], [sw, top + (rear ? 74 : 110)], [hw, (top + belly) / 2 + 36], [hw * 0.94, belly - 20], [hw * 0.5, belly + 16], [0, belly - 4]]
    : rear ? [[0, top], [nw, top + 14], [sw * 0.98, top + 90], [sw * 1.08, mid + 10], [hw, G - 92], [hw * 0.92, G - 22], [0, G - 4]]
      : [[0, top], [nw, top + 14], [sw, top + 84], [sw * 1.06, mid - 6], [sw * 0.96, G - 130], [sw * 0.74, G - 84], [0, G - 76]]);
  const clip = `<clipPath id="${id}t"><path d="${torso}"/></clipPath>`, within = (s) => `<g clip-path="url(#${id}t)">${s}</g>`;
  const skin = col(rear ? back : base), tan = /rottweiler|pinscher/.test(breed) ? col(9) : "";
  let marks = "";
  if (rear) {
    if (hip !== back) marks += `<path d="M${c - hw * 1.3} ${mid + 34}Q${c} ${mid + 96} ${c + hw * 1.3} ${mid + 34}V${G + 20}H${c - hw * 1.3}Z" fill="${col(hip)}"/>`;
    if (tan) marks += `<ellipse cx="${c}" cy="${up ? belly - 44 : G - 34}" rx="${hw * 0.36}" ry="34" fill="${tan}"/>`;
    marks += spots([[-sw * 0.5, top + 96, 22, 16], [sw * 0.44, top + 130, 17, 20], [-sw * 0.2, mid + 30, 16, 14], [hw * 0.6, belly - 96, 21, 15], [-hw * 0.64, belly - 80, 18, 20], [hw * 0.12, belly - 54, 13, 11]]);
    marks += line(`M${c} ${top + 66}V${r1(belly - 92)}`, 7, dark ? "#fff" : "#3a1408", 0.16); // a linha da coluna
  } else {
    if (bib) marks += `<path d="M${c - nw * 0.7} ${top - 10}C${c - sw * 0.66} ${top + 120} ${c - sw * 0.9} ${mid + 10} ${c - sw * 0.34} ${belly - (up ? 14 : 96)}Q${c} ${belly - (up ? -10 : 60)} ${c + sw * 0.34} ${belly - (up ? 14 : 96)}C${c + sw * 0.9} ${mid + 10} ${c + sw * 0.66} ${top + 120} ${c + nw * 0.7} ${top - 10}Z" fill="${col(bib)}"/>`;
    if (tan) marks += [-1, 1].map((s) => `<path d="M${c + s * 14} ${top + 176}q${s * 44} -34 ${s * 62} 4q${-s * 18} 32 ${-s * 62} -4z" fill="${tan}"/>`).join("");
    marks += spots([[-sw * 0.5, top + 170, 18, 14], [sw * 0.52, top + 196, 15, 18], [-sw * 0.06, mid + 44, 12, 10], [sw * 0.1, top + 140, 10, 9], [-sw * 0.6, mid + 60, 11, 13]]);
  }
  marks += `<path d="M${c - hw * 1.4} ${belly - 46}Q${c} ${belly - 12} ${c + hw * 1.4} ${belly - 46}V${belly + 30}H${c - hw * 1.4}Z" fill="#3a1408" opacity="${up ? 0.05 : 0.12}"/>`;

  // roupa: a mesma cor e estampa, recortada no tronco de frente ou de costas
  const g = f.garb, hem = up ? belly - 66 : G - (rear ? 112 : 122), lowHem = `M${c - hw * 1.4} ${hem - 18}Q${c} ${hem + 26} ${c + hw * 1.4} ${hem - 18}`;
  let cloth = "", under = "", over = "";
  if (g) {
    const k = 2.5, wide = /-(56|60)\b/.test(g.inner || ""), prints = (s) => (s ? `<g transform="matrix(${dir * k} 0 0 ${k * 1.1} ${r1(c - dir * 100 * k)} ${r1(top + (rear ? 118 : 176) - 150 * k * 1.1)})">${s}</g>` : "");
    cloth = `<g clip-path="url(#${id}t)"><clipPath id="${id}g"><path d="${lowHem}V0H${c - hw * 1.4}Z"/></clipPath><g clip-path="url(#${id}g)"><path d="M${c - 600} 0h1200v${G}h-1200z" fill="${g.color}"/>${!rear || wide ? prints(g.inner) : line(`M${c} ${top + 30}V${hem + 10}`, 6, "#000", 0.18)}
      <path d="M${c + sw * 0.55} ${top}Q${c + sw * 0.8} ${mid} ${c + sw * 0.5} ${hem + 20}H${c + hw * 2}V${top}Z" fill="#1a0a20" opacity=".16"/></g>${line(lowHem, 12)}</g>` + (rear ? "" : prints(g.over));
  }
  if (f.sk) over += f.sk.layers.map(([k, len]) => { // saia em camadas, aberta em volta
    const w = hw + len * 0.42, y = hem - 24, b = Math.min(G - 4, y + len * (0.5 + f.sk.fall * 0.3)), n = 8; let q = `M${c - hw * 0.8} ${y}L${r1(c - w)} ${r1(b - 14)}`;
    for (let i = 0; i < n; i++) q += `Q${r1(c - w + ((i + 0.5) * 2 * w) / n)} ${r1(b + 20)} ${r1(c - w + ((i + 1) * 2 * w) / n)} ${r1(b - (i + 1 === n ? 14 : 2))}`;
    return shape(`${q}L${c + hw * 0.8} ${y}Z`, k, 9);
  }).join("");
  if (f.cp) {
    const { color, edge, trim } = f.cp, b = up ? belly + 30 : G - 18, w = hw * 1.16;
    const q = `M${c - nw} ${top + 8}C${c - sw * 1.2} ${top + 60} ${c - w} ${mid} ${c - w} ${b}Q${c - w * 0.5} ${b - 26} ${c} ${b}Q${c + w * 0.5} ${b - 26} ${c + w} ${b}C${c + w} ${mid} ${c + sw * 1.2} ${top + 60} ${c + nw} ${top + 8}Q${c} ${top + 44} ${c - nw} ${top + 8}Z`;
    const s = shape(q, color, 12) + line(`M${c - w * 0.4} ${mid - 20}Q${c - w * 0.5} ${b - 60} ${c - w * 0.5} ${b - 34}M${c + w * 0.4} ${mid - 20}Q${c + w * 0.5} ${b - 60} ${c + w * 0.5} ${b - 34}M${c} ${mid - 50}V${b - 20}`, 8, edge, 0.75) + (trim ? line(`M${c - w} ${b}Q${c - w * 0.5} ${b - 26} ${c} ${b}Q${c + w * 0.5} ${b - 26} ${c + w} ${b}`, 16, trim) : "");
    if (rear) over += s; else { under += s; over += line(`M${c - nw} ${top + 20}Q${c} ${top + 92} ${c + nw} ${top + 20}`, 30) + line(`M${c - nw} ${top + 20}Q${c} ${top + 92} ${c + nw} ${top + 20}`, 18, color); }
  }
  if (f.wing) { const s = [1, -1].map((o) => `<g transform="translate(${c - o * sw * 0.5} ${top + 96}) scale(${o * 3 * f.wing.k} ${3 * f.wing.k}) rotate(14) translate(-70 -140)">${f.wing.side}</g>`).join(""); if (rear) over += s; else under += s; }
  if (f.spikes && rear) over += [0, 1, 2, 3].map((i) => shape(`M${c - 24} ${top + 80 + i * 62}L${c} ${top + 24 + i * 62}L${c + 24} ${top + 80 + i * 62}Z`, "#ff9f43")).join("");

  // rabo
  const [px, py] = T.pivot, ty = up ? T.waist[1] + 46 : G - (rear ? 58 : 70), tx = rear ? 0 : -hw * 0.7, turn = up ? (breed === "rottweiler" ? 84 : /pug|spitz|husky/.test(breed) ? 10 : -62) : { pug: -20, spitz: -14, rottweiler: 66 }[breed] ?? -34;
  const tail = `<g class="p-tail" style="transform-origin:${org(tx, ty)}">${art(`<g transform="translate(${r1(c + tx)} ${r1(ty)}) rotate(${turn}) translate(${-px} ${-py})">${draw(T.tail)}</g>`)}</g>`;
  const haunch = (s) => { // coxa de frente: redonda, dos dois lados
    const x = s * hw * 0.82, w = 58 * u, t = G - 168 * u, q = curve([[c + x - w, G - 60], [c + x - w * 0.8, t + 34], [c + x, t], [c + x + w * 0.86, t + 36], [c + x + w, G - 56], [c + x + w * 0.5, G - 10], [c + x - w * 0.5, G - 10]], 6);
    return shape(outline(fur && fur !== "soft" ? thin(q, 3) : q, fur === "soft" ? "" : fur), col(hip));
  };
  const collar = wear.neck.match(/fill="(#[0-9a-f]{3,8})"/i)?.[1];
  const nape = collar && rear ? line(`M${c - nw * 0.9} ${top + 22}Q${c} ${top + 54} ${c + nw * 0.9} ${top + 22}`, 32) + line(`M${c - nw * 0.9} ${top + 22}Q${c} ${top + 54} ${c + nw * 0.9} ${top + 22}`, 20, collar) : "";
  // o contorno só desce até onde começam as patas: dali para baixo o pelo emenda, sem risco atravessado
  const cut = rear && !up ? G + 30 : up ? belly - 22 : G - 118, part = `<clipPath id="${id}o"><path d="M${c - 700} ${top - 200}H${c + 700}V${cut}H${c - 700}Z"/></clipPath>`;
  const edge = (w, k = INK, o = 1) => `<g clip-path="url(#${id}o)">${line(torso, w, k, o)}</g>`, gap = rear && !up ? "" : line(`M${c - sw * 0.2} ${up ? belly + 2 : G - 80}Q${c} ${up ? belly - 8 : G - 88} ${c + sw * 0.2} ${up ? belly + 2 : G - 80}`, 8);
  const trunk = art(`${clip}${part}<path d="${torso}" fill="${skin}"/>${within(marks)}${edge(11)}${cloth}${edge(9)}${dark ? edge(3, "#fff", 0.1) : ""}${gap}`);
  const sink = d * f.s, m = (n) => Math.round(n * 1000) / 1000, head = `matrix(1 0 0 1 ${m(dx)} ${m(sink + (rear ? 4 * f.s : 0))})`, neck = `<g transform="matrix(1 0 0 1 ${m(dx)} ${m(sink)})">${wear.neckArt}</g>`;
  if (rear) {
    const legs = up ? limb(A, -sw * 0.42, 1, "rv b far", 0.86) + limb(A, sw * 0.42, 1, "rv a far", 0.86) + limb(H, -hw * 0.62, 1, "rv a") + limb(H, hw * 0.62, 1, "rv b")
      : art(foot(H, -hw * 0.86, 1.1, 0.8, G + 2) + foot(H, hw * 0.86, 1.1, 0.8, G + 2));
    const cheeks = up ? "" : art(line(`M${c - hw * 0.26} ${G - 8}C${c - hw * 0.3} ${G - 70} ${c - hw * 0.62} ${G - 138} ${c - hw * 0.9} ${G - 128}M${c + hw * 0.26} ${G - 8}C${c + hw * 0.3} ${G - 70} ${c + hw * 0.62} ${G - 138} ${c + hw * 0.9} ${G - 128}`, 8, dark ? "#000" : INK, 0.55));
    // a nuca emenda no corpo: cobre o contorno entre os dois
    const join = art(`<path d="M${c - nw * 0.82} ${top + 40}Q${c - nw * 0.86} ${top - 60} ${c} ${top - 84}Q${c + nw * 0.86} ${top - 60} ${c + nw * 0.82} ${top + 40}Z" fill="${skin}"/>`);
    return { first: up ? legs : "", under: "", head, shift: [dx, sink], over: `${art(under)}${up ? "" : legs}${g ? join + trunk : trunk + join}${cheeks}${art(over + nape)}${tail}` };
  }
  const fk = (G - A.y - d) / (G - A.y), fore = limb(A, -sw * 0.5, fk, "rv a") + limb(A, sw * 0.5, fk, "rv b");
  const hind = up ? limb(H, -hw * 0.7, 1, "rv b far", 0.8) + limb(H, hw * 0.7, 1, "rv a far", 0.8) : art(haunch(-1) + haunch(1) + foot(H, -hw * 1.02, 1.1, 0.84, G + 3) + foot(H, hw * 1.02, 1.1, 0.84, G + 3));
  return { under: `${tail}${art(under)}${hind}${fore}${trunk}${art(over)}${neck}`, head, shift: [dx, sink] };
}

/** Cabeça de costas: a silhueta da raça na cor da nuca, com as orelhas por cima. `paths` = [traço, cor] das orelhas. */
export function napeOf(T, breed, col) {
  const INK = "#" + T.cor[0], tone = col((TONE[breed] || TONE.vira)[4]), flat = (L, c, o = 1) => `<g fill="${INK}" stroke="${INK}" stroke-width="17" stroke-linejoin="round">${L.map(([, , d]) => `<path d="${d}"/>`).join("")}</g><g fill="${c}" stroke="${c}" stroke-width="2" opacity="${o}">${L.map(([, , d]) => `<path d="${d}"/>`).join("")}</g>`;
  const both = T.ears.flatMap(([, L]) => L), ear = () => { if (breed === "pug") return col(2); const L = both; const k = L.filter(([v]) => !/[KPk]/.test(T.roles[v - 1])).sort((a, b) => b[2].length - a[2].length)[0]; return k ? col(k[0], k[1] === "E") : col(L[0][0], true); };
  const [x, y, w] = T.top, dots = T.spots ? `<g fill="${col(1)}"><ellipse cx="${x - w * 0.16}" cy="${y + 70}" rx="20" ry="15"/><ellipse cx="${x + w * 0.2}" cy="${y + 110}" rx="15" ry="19"/><ellipse cx="${x}" cy="${y + 170}" rx="17" ry="13"/></g>` : "";
  return { skull: flat(T.head, tone) + dots + `<path d="M${x - w * 0.2} ${y + 34}Q${x} ${y + 18} ${x + w * 0.2} ${y + 34}" stroke="#fff" stroke-width="9" fill="none" stroke-linecap="round" opacity=".2"/>`, ears: T.ears.map(([p, L]) => [p, flat(L, breed === "husky" || breed === "spitz" || breed === "yorkshire" || breed === "pinscher" ? tone : ear())]) };
}
