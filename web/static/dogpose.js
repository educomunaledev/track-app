// Track · poses desenhadas (0.8.0): sentado, deitado, dormindo, coçando e de barriga para cima. Cada uma remonta o traço da
// própria raça (tronco, patas e cabeça de dogtrace.js) na posição de um cachorro de verdade; coxa, pé e braço são novos.
// Pose estudada em fotos e obras livres (lista em docs/referencias-cachorros.md): nenhuma imagem foi copiada para cá.
const r1 = (n) => Math.round(n * 10) / 10;
const rad = Math.PI / 180;
// pelo no contorno da coxa e do braço: liso, em mechas ou encaracolado
export const FUR = { poodle: "curl", spitz: "tuft", yorkshire: "tuft", shihtzu: "tuft", lhasa: "tuft", husky: "soft" };

// ---------------------------------------------------------------- medidas tiradas do traço
function boxOf(d) { // caixa de um traço (só os pontos por onde passa)
  let x = 0, y = 0, x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  const see = () => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); };
  for (const [, mx, my, rest] of d.matchAll(/M(-?\d+) ?(-?\d+)c([^z]*)/g)) {
    x = +mx; y = +my; see();
    const n = rest.match(/-?\d+/g)?.map(Number) || [];
    for (let i = 0; i + 5 < n.length; i += 6) { x += n[i + 4]; y += n[i + 5]; see(); }
  }
  return [x0, y0, x1, y1];
}
// contornos fechados de um traço, só com os pontos por onde ele passa
const polyOf = (d) => [...d.matchAll(/M(-?\d+) ?(-?\d+)c([^z]*)/g)].map(([, mx, my, rest]) => { let x = +mx, y = +my; const out = [[x, y]], n = rest.match(/-?\d+/g)?.map(Number) || []; for (let i = 0; i + 5 < n.length; i += 6) { x += n[i + 4]; y += n[i + 5]; out.push([x, y]); } return out; });
const inside = (polys, x, y) => polys.reduce((on, p) => { for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > y !== p[j][1] > y && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) on = !on; return on; }, false);
const join = (l) => l.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);
const CACHE = new WeakMap();
export function measure(T) {
  if (CACHE.has(T)) return CACHE.get(T);
  const legs = T.legs.map(([p, L]) => {
    const parts = L.map(([v, e, d]) => [v, boxOf(d)]), box = join(parts.map(([, b]) => b));
    // a cor que mais aparece na pata, sem contar o contorno
    const main = parts.filter(([v]) => T.roles[v - 1].toUpperCase() !== "K").sort(([, a], [, b]) => (b[2] - b[0]) * (b[3] - b[1]) - (a[2] - a[0]) * (a[3] - a[1]))[0] || parts[0];
    const own = T.roles.indexOf(T.roles[main[0] - 1].toLowerCase()) + 1; // a cor principal, não a sombra dela
    // em cima (braço ou canela), na ponta (a "meia" branca de muita raça) e o contorno que o desenho dela usa
    const role = (v) => T.roles[v - 1].toUpperCase(), tone = (v) => T.roles.indexOf(T.roles[v - 1].toLowerCase()) + 1 || v;
    // olha pontinhos do próprio desenho numa faixa da perna e fica com a cor que mais aparece (o último traço é o que fica por cima)
    const polys = L.map(([v, , d]) => [v, polyOf(d)]), seen = (a, b) => {
      const n = {};
      for (let i = 0; i < 6; i++) for (let k = 1; k < 12; k++) {
        const x = box[0] + (box[2] - box[0]) * k / 12, y = box[1] + (box[3] - box[1]) * (a + (b - a) * i / 5);
        let hit = 0; for (const [v, q] of polys) if (inside(q, x, y)) hit = v;
        if (hit && role(hit) !== "K") n[tone(hit)] = (n[tone(hit)] || 0) + 1;
      }
      return +(Object.entries(n).sort((p1, p2) => p2[1] - p1[1])[0]?.[0] || 0);
    };
    const tip = seen(0.8, 0.95), up = seen(0.2, 0.5);
    const rim = parts.filter(([v]) => role(v) === "K").sort(([, a], [, b]) => (b[2] - b[0]) * (b[3] - b[1]) - (a[2] - a[0]) * (a[3] - a[1]))[0];
    return { x: p[0], y: p[1], L, box, color: own || main[0], up: up || tip || main[0], tip: tip || up || main[0], rim: rim ? rim[0] : 1 };
  });
  const near = (i, j) => (legs[i].box[3] >= legs[j].box[3] ? [i, j] : [j, i]);
  const M = { legs, hind: near(0, 1), fore: near(2, 3), chin: T.own ? T.neck[4] - 6 : join(T.head.map(([, , d]) => boxOf(d)))[3], ground: T.box[3] };
  M.back = (x) => { const b = T.back; if (x <= b[0][0]) return b[0][1]; for (let i = 1; i < b.length; i++) if (b[i][0] >= x) return b[i - 1][1] + (b[i][1] - b[i - 1][1]) * ((x - b[i - 1][0]) / (b[i][0] - b[i - 1][0])); return b[b.length - 1][1]; };
  M.u = Math.max(0.82, Math.min(1.12, (T.waist[2] - M.back(T.waist[0])) / 218)); // corpo grosso ou fino
  CACHE.set(T, M);
  return M;
}

// ---------------------------------------------------------------- pelo no contorno
// pontos de uma curva fechada -> traço, com mechas ou cachos para fora nos trechos `hairy`
export function outline(pts, kind, hairy = () => true) {
  const n = pts.length, cx = pts.reduce((s, p) => s + p[0], 0) / n, cy = pts.reduce((s, p) => s + p[1], 0) / n;
  let d = `M${r1(pts[0][0])} ${r1(pts[0][1])}`;
  for (let i = 0; i < n; i++) {
    const [x, y] = pts[i], [X, Y] = pts[(i + 1) % n], mx = (x + X) / 2, my = (y + Y) / 2, l = Math.hypot(mx - cx, my - cy) || 1, ox = (mx - cx) / l, oy = (my - cy) / l, on = kind && hairy(mx, my);
    if (!on) d += `L${r1(X)} ${r1(Y)}`;
    else if (kind === "curl") d += `Q${r1(mx + ox * 22)} ${r1(my + oy * 22)} ${r1(X)} ${r1(Y)}`;
    else { const t = kind === "soft" ? 7 : 13; d += `Q${r1(mx + ox * t * 0.4)} ${r1(my + oy * t * 0.4)} ${r1(X + ox * t)} ${r1(Y + oy * t)}L${r1(X)} ${r1(Y)}`; }
  }
  return d + "Z";
}
// curva suave (Catmull) por poucos pontos de controle
export function curve(c, n = 7) {
  const out = [], m = c.length, p = (i) => c[(i + m) % m];
  for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) {
    const t = j / n, [a, b, e, g] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
    out.push([0, 1].map((k) => 0.5 * (2 * b[k] + (e[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * e[k] - g[k]) * t * t + (3 * b[k] - a[k] - 3 * e[k] + g[k]) * t ** 3)));
  }
  return out;
}
// só cada `k`-ésimo ponto, para a mecha ter tamanho de mecha
export const thin = (pts, k) => pts.filter((_, i) => i % k === 0);

let uid = 0;
/** Peças do corpo na pose. `col(v)` = cor do traço; `draw(L)` = desenha; `wear` = roupas prontas (no quadro de 200).
    Devolve { under, over, head: matriz da cabeça, shift: [dx, dy] no quadro de 200 }. */
export function posed(f, kind, { breed, col, draw, wear, neck, shade }) {
  const T = f.T, M = measure(T), G = M.ground, u = M.u, id = `ps${++uid}`, fur = FUR[breed] || "", INK = "#" + T.cor[0];
  const art = (s) => `<g transform="${f.m}">${s}</g>`;
  // giro e deslocamento pensados no traço (cabeça à direita), aplicados no quadro de 200 (que pode estar espelhado)
  const dir = f.sx > 0 ? 1 : -1;
  const move = (dx, dy, a = 0, at = [0, 0], s = 1) => {
    const [x, y] = f.at(...at), q = a * rad * dir, c = Math.cos(q) * s, n = Math.sin(q) * s, tx = dx * f.sx, ty = dy * f.s;
    return `matrix(${[c, n, -n, c, x - c * x + n * y + tx, y - n * x - c * y + ty].map((v) => Math.round(v * 1000) / 1000).join(" ")})`;
  };
  const g = (m, s) => `<g transform="${m}">${s}</g>`;
  const line = (d, w = 11, c = INK, o = 1) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${o}"` : ""}/>`;
  const shape = (d, c, w = 9, k = INK) => `<path d="${d}" fill="${c}" stroke="${k}" stroke-width="${w}" stroke-linejoin="round"/>`;
  const edge = { shihtzu: "#a87545", lhasa: "#a87545", poodle: "#a8744a", spitz: "#b0652c" }[breed] || INK; // pelo claro: contorno da cor do desenho delas
  const dark = /^#[0-4]/.test(col(thighOf(T, breed, M.legs[M.hind[0]]))) ? 0.3 : 0; // pelo escuro: luz na borda, senão a coxa some no corpo
  const dusk = (d, o = 0.14) => `<path d="${d}" fill="#3a1408" opacity="${o}"/>`;
  const H = M.legs[M.hind[0]], H2 = M.legs[M.hind[1]], A = M.legs[M.fore[0]], B = M.legs[M.fore[1]];
  // a patinha: inteira, com os dedos, na cor da ponta da pata da raça. Sai do punho em (x, y) para o lado `way`; `l` e `h` = comprimento e altura
  const rimOf = (leg) => (edge === INK ? col(leg.rim) : edge);
  const mitt = (leg, x, y, way, { l = 66, h = 50, flip = 1 } = {}) => {
    const L = l * u, q = h * u, at = `translate(${r1(x)} ${r1(y)}) rotate(${r1(way)}) scale(1 ${flip})`, k = rimOf(leg);
    const d = `M0 ${r1(q * 0.5)}C${r1(-q * 0.62)} ${r1(q * 0.5)} ${r1(-q * 0.62)} ${r1(-q * 0.46)} 0 ${r1(-q * 0.48)}C${r1(L * 0.24)} ${r1(-q * 0.5)} ${r1(L * 0.42)} ${r1(-q * 0.68)} ${r1(L * 0.68)} ${r1(-q * 0.56)}C${r1(L * 0.98)} ${r1(-q * 0.42)} ${r1(L * 1.1)} ${r1(q * 0.02)} ${r1(L)} ${r1(q * 0.34)}Q${r1(L * 0.92)} ${r1(q * 0.52)} ${r1(L * 0.76)} ${r1(q * 0.5)}Z`;
    const toe = (a, b) => `M${r1(L * a)} ${r1(q * 0.46)}Q${r1(L * (a - 0.07))} ${r1(q * 0.12)} ${r1(L * b)} ${r1(-q * 0.1)}`, front = Math.min(0.24, 17 / l);
    return { ink: `<g transform="${at}">${line(d, 18, k)}</g>`, art: `<g transform="${at}"><path d="${d}" fill="${col(leg.tip)}"/>${dusk(`M0 ${r1(q * 0.5)}L${r1(L * 0.76)} ${r1(q * 0.5)}Q${r1(L * 0.92)} ${r1(q * 0.52)} ${r1(L)} ${r1(q * 0.34)}Q${r1(L * 0.5)} ${r1(q * 0.3)} 0 ${r1(q * 0.24)}Z`, 0.12)}${line(toe(0.94 - front, 0.97 - front), 7, k, 0.85)}${line(toe(0.94 - front * 2, 0.97 - front * 2), 7, k, 0.85)}</g>` };
  };
  // pé inteiro no chão, com a ponta dos dedos em `end`
  const sole = (leg, end, l = 112, h = 48, y = G + 2) => { const m = mitt(leg, end - l * u, y - h * u * 0.5, 0, { l, h }); return m.ink + m.art; };
  // osso do braço ou da canela: a cor de cima e, perto do punho, a da ponta
  const shaft = (leg, a, b, ra, rb, up = col(leg.up)) => { const t = 0.42, m = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; return `<path d="${hull(a, b, ra, rb)}" fill="${up}"/>${col(leg.tip) === up ? "" : `<path d="${hull(m, b, ra + (rb - ra) * t + 0.4, rb + 0.4)}" fill="${col(leg.tip)}"/>`}`; };
  const cloth = (wear.cloth || "").replace(/<!--cp-->[^]*?<!--\/cp-->/g, ""), body = art(draw(T.body)) + cloth, sleeve = f.garb && cloth ? f.garb.color : "";
  // a capa é pano: em cada pose ela cai de um jeito, nunca é a do cachorro em pé girada
  const drape = (d, folds, hem = "") => art(shape(d, f.cp.color, 12, f.cp.ink) + line(folds, 9, f.cp.edge, 0.75) + (hem && f.cp.trim ? line(hem, 17, f.cp.trim) : ""));
  const strap = (dy) => { const [nx, ny, nx2, ny2, nb] = T.neck, s = `M${nx + 14} ${ny - 10 + dy}Q${(nx + nx2) / 2} ${nb + 26 + dy} ${nx2 - 6} ${ny2 - 8 + dy}`; return art(line(s, 30, f.cp.ink) + line(s, 18, f.cp.color)); };
  // osso com a carne em volta: grosso numa ponta e fino na outra
  const hull = ([x, y], [X, Y], a, b) => { const l = Math.hypot(X - x, Y - y), q = Math.atan2(Y - y, X - x), w = Math.acos(Math.max(-1, Math.min(1, (a - b) / l))), at = (cx, cy, r, v) => `${r1(cx + Math.cos(v) * r)} ${r1(cy + Math.sin(v) * r)}`; return `M${at(x, y, a, q + w)}A${r1(a)} ${r1(a)} 0 ${w < Math.PI / 2 ? 1 : 0} 1 ${at(x, y, a, q - w)}L${at(X, Y, b, q - w)}A${r1(b)} ${r1(b)} 0 ${w > Math.PI / 2 ? 1 : 0} 1 ${at(X, Y, b, q + w)}Z`; };
  // tronco sem o pescoço (a cabeça foi para o chão): termina numa curva no ombro, e reto na barriga
  const [n0, , n1] = T.neck, nape = M.back(n0 - 40), cut = `M${n0 - 40} ${r1(nape + 2)}C${n0 + 24} ${r1(nape + 6)} ${n1 - 24} ${r1(nape + 46)} ${n1 + 26} ${r1(T.chest[1] + 6)}`;
  const trunk = `<clipPath id="${id}n"><path transform="${f.m}" d="M-200 -200H${n0 - 40}V${r1(nape + 2)}${cut.slice(cut.indexOf("C"))}L1300 ${T.chest[1] + 6}${kind === "back" ? `V${T.waist[2] - 26}H${T.chest[0] + 30}Q${r1((T.chest[0] + H.x) / 2)} ${T.waist[2] + 34} ${H.x - 40} ${T.waist[2] - 16}H-200Z` : `V${T.waist[2] + 3}H-200Z`}"/></clipPath><g clip-path="url(#${id}n)">${body}</g>${art(line(cut, 9) + (kind === "back" ? line(`M${H.x - 40} ${T.waist[2] - 18}Q${r1((T.chest[0] + H.x) / 2)} ${T.waist[2] + 32} ${T.chest[0] + 30} ${T.waist[2] - 28}`, 9, edge) : ""))}`;
  const spots = (l) => (T.spots ? `<g fill="${col(1)}">${l.map(([x, y, a, b, r]) => `<ellipse cx="${r1(x)}" cy="${r1(y)}" rx="${a}" ry="${b}" transform="rotate(${r} ${r1(x)} ${r1(y)})"/>`).join("")}</g>` : "");
  const thighColor = col(thighOf(T, breed, H)), armColor = col(A.color);
  const tail = (x, y, a) => { const [px, py] = T.pivot, [ox, oy] = f.at(px, py); return g(move(x - px, y - py, a, [px, py]), `<g class="p-tail" style="transform-origin:${r1(ox / 2)}% ${r1(oy / 2)}%">${art(draw(T.tail))}</g>`); };
  const back = wear.behind || "";

  if (kind === "lie" || kind === "sleep") {
    const D = G - 6 - T.waist[2], sleep = kind === "sleep", cx = H.x - 22 * u + (H2.x < H.x ? -14 : 30), m = move(0, D);
    const belly = `<clipPath id="${id}l"><path transform="${f.m}" d="M-200 -200H1300V${T.waist[2] + 3}H-200Z"/></clipPath>`, floor = art(line(`M${cx} ${G - 7}H${A.x + 60}`, 8));
    const ex = A.x - 40, len = (sleep ? 168 : 178) * u;
    // braço no chão: o cotovelo sai de dentro do peito (sem contorno atrás), com a manga da roupa até a metade
    const paw = (leg, x, y, l, k, near) => {
      const c = col(leg.up), k2 = rimOf(leg), p = [x, y], q = [x + l, G - 25 * u * k], r = 35 * u * k, s = 25 * u * k, d = hull(p, q, r, s), hand = mitt(leg, q[0], q[1] + (near ? 1 : -8), 0, { l: 64, h: 50 }), mid = [x + l * 0.46, y + (q[1] - y) * 0.46], rm = r + (s - r) * 0.46 + 3, open = near && (sleeve || c === thighColor);
      // aberto: o contorno sai de dentro do corpo em cima e fecha a curva do cotovelo atrás
      const round = `M${r1(q[0])} ${r1(q[1] - s)}L${r1(x + r * 0.9)} ${r1(y - r * 0.94)}M${r1(q[0])} ${r1(q[1] + s)}L${r1(x)} ${r1(y + r)}A${r1(r)} ${r1(r)} 0 0 1 ${r1(x - r * 0.8)} ${r1(y - r * 0.6)}`;
      return `${line(open ? round : d, 18, sleeve ? edge : k2)}${hand.ink}${shaft(leg, p, q, r, s)}${hand.art}`
        + (sleeve ? `<path d="${hull(p, mid, r + 1, rm)}" fill="${sleeve}"/>${line(`M${r1(mid[0] + rm * 0.7)} ${r1(mid[1] - rm * 0.82)}Q${r1(mid[0] + rm * 1.25)} ${r1(mid[1])} ${r1(mid[0] + rm * 0.7)} ${r1(mid[1] + rm * 0.82)}`, 10, edge)}` : "")
        + dusk(`M${r1(x)} ${r1(y + r * 0.45)}L${r1(q[0])} ${r1(q[1] + s * 0.35)}V${r1(q[1] + s)}L${r1(x)} ${r1(y + r)}Z`, 0.12);
    };
    // quadril: continua a linha das costas; por dentro só o risco do joelho, e o pé comprido no chão
    const rx = 128 * u, back0 = M.back(cx - rx * 0.1) + D, top = Math.max(back0 + 6, G - 172 * u), hh = G - top, kx = cx + rx * 0.86;
    const pts = curve([[cx - rx * 0.1, top], [cx - rx * 0.72, top + hh * 0.2], [cx - rx * 1.02, G - hh * 0.4], [cx - rx * 0.9, G - 16], [cx - rx * 0.4, G - 3], [kx - 30, G - 3], [kx, G - hh * 0.26], [kx - rx * 0.12, G - hh * 0.58], [cx + rx * 0.44, top + hh * 0.12]], 6);
    const hip = outline(fur && fur !== "soft" ? thin(pts, 3) : pts, fur === "soft" ? "" : fur, (x, y) => y < G - 24 && x < cx - rx * 0.3);
    const knee = `M${r1(cx + rx * 0.02)} ${r1(top + hh * 0.3)}Q${r1(cx + rx * 0.5)} ${r1(top + hh * 0.06)} ${r1(kx - rx * 0.1)} ${r1(G - hh * 0.55)}Q${r1(kx + rx * 0.08)} ${r1(G - hh * 0.3)} ${r1(kx - rx * 0.16)} ${r1(G - 38 * u)}`;
    const thighs = `<path d="${hip}" fill="${thighColor}"/>${dusk(`M${r1(cx - rx)} ${r1(G - hh * 0.3)}Q${r1(cx)} ${r1(G - hh * 0.04)} ${r1(kx)} ${r1(G - hh * 0.24)}L${r1(kx - 30)} ${G - 6}H${r1(cx - rx * 0.6)}Z`, 0.1)}${dark ? line(knee, 7, "#fff", 0.34) : line(knee, 9, edge, 0.88)}${spots([[cx - rx * 0.4, G - hh * 0.6, 22, 16, 20], [cx + rx * 0.3, G - hh * 0.5, 17, 21, 0], [cx - rx * 0.1, G - hh * 0.3, 14, 11, 0]])}`;
    const n = T.neck, capeOn = !f.cp ? "" : (() => {
      const y0 = n[1] + D - 34, bx = cx - rx * 0.5, by = M.back(bx) + D, d = `M${n[0] + 20} ${y0}Q${n[0] - 40} ${r1(M.back(n[0] - 40) + D - 14)} ${r1((n[0] + bx) / 2)} ${r1(M.back((n[0] + bx) / 2) + D - 14)}Q${r1(bx + 40)} ${r1(by - 18)} ${r1(bx - 26)} ${r1(by + 26)}Q${r1(cx - rx * 0.95)} ${r1(G - hh * 0.6)} ${r1(cx - rx * 0.98)} ${r1(G - hh * 0.34)}`;
      const hem = `Q${r1(cx - rx * 0.6)} ${r1(G - hh * 0.5)} ${r1(cx - rx * 0.24)} ${r1(G - hh * 0.26)}Q${r1(cx + rx * 0.2)} ${r1(G - hh * 0.46)} ${r1(cx + rx * 0.62)} ${r1(G - hh * 0.3)}`;
      return drape(`${d}${hem}Q${r1((kx + n[0]) / 2 + 20)} ${r1(G - hh * 0.7)} ${n[0] + 60} ${n[4] - 4 + D}Z`, `M${n[0] - 6} ${n[1] + 46 + D}Q${r1(cx + rx * 0.7)} ${r1(G - hh * 0.95)} ${r1(cx + rx * 0.2)} ${r1(G - hh * 0.46)}M${n[0] - 50} ${r1(M.back(n[0] - 50) + D + 24)}Q${r1(cx + rx * 0.2)} ${r1(by + 40)} ${r1(cx - rx * 0.5)} ${r1(G - hh * 0.58)}`, `M${r1(cx - rx * 0.96)} ${r1(G - hh * 0.36)}${hem}`) + (sleep ? "" : strap(D));
    })();
    const under = tail(T.pivot[0] - 4, Math.min(G - 70 * u, T.pivot[1] + D), -34) + g(m, back) + art(paw(B, ex + 40, G - 44 * u, len, 0.92, false)) + belly + art(line(hip, edge === INK ? 21 : 15, edge)) + g(m, `${sleep ? trunk : `<g clip-path="url(#${id}l)">${body}</g>`}`)
      + floor + art(thighs + sole(H, kx + 74 * u, 122, 46)) + capeOn + (sleep ? "" : g(m, neck)) + art(paw(A, ex, G - 37 * u, len, 1, true));
    const hy = sleep ? G - 34 - M.chin : D * 0.985, hx = sleep ? 46 * u : 6;
    return { under, head: move(hx, hy), shift: [hx * f.sx, hy * f.s], paw: f.at(ex + len + 50 * u, G), rump: f.at(cx, Math.min(G - 156 * u, M.back(cx) + D)) };
  }
  if (kind === "back") { // de barriga para cima: as costas no chão, as patas dobradas no ar
    const top = M.back(T.waist[0]), flip = (s) => { const [, y] = f.at(0, top), [, yg] = f.at(0, G - 4); return `<g transform="matrix(1 0 0 -1 0 ${r1(y + yg)})">${s}</g>`; };
    const belly = G - 4 - (T.waist[2] - top), pt = ([x, y]) => `${r1(x)} ${r1(y)}`;
    // pata relaxada: `p` = quadril ou ombro, joelho ou cotovelo, calcanhar ou punho; `r` = raio em cada ponta dos dois ossos; `way` = para onde a patinha cai.
    // O contorno para um pouco abaixo da barriga: a pata nasce do corpo, não fica colada nele
    const limb = (leg, p, r, way, { up = col(leg.up), deep = 22, cuff = "", flip = 1 } = {}) => {
      const a = hull(p[0], p[1], r[0] * u, r[1] * u), b = hull(p[1], p[2], r[2] * u, r[3] * u), org = f.at(...p[0]).map((v) => `${r1(v / 2)}%`).join(" "), cid = `${id}k${Math.round(p[0][0])}`, k = rimOf(leg);
      const hand = mitt(leg, p[2][0], p[2][1], way, { l: leg === H || leg === H2 ? 70 : 58, h: 47, flip }), top = cuff || up;
      const g2 = (s) => `<g class="p-leg" style="transform-origin:${org}">${art(s)}</g>`;
      return { ink: g2(`${line(a, 20, edge)}<path d="${a}" fill="${up}"/>`), all: g2(`<clipPath id="${cid}"><path d="M-400 -400H1400V${r1(belly + deep * u)}H-400Z"/></clipPath><g clip-path="url(#${cid})">${line(a, 20, edge)}</g>${line(b, 18, k)}${hand.ink}${shaft(leg, p[1], p[2], r[2] * u, r[3] * u, up)}${hand.art}${cuff ? `<path d="${hull(p[1], [(p[1][0] * 2 + p[2][0]) / 3, (p[1][1] * 2 + p[2][1]) / 3], r[2] * u + 5, r[2] * u + 3)}" fill="${cuff}" stroke="${edge}" stroke-width="9"/>` : ""}<g${cuff ? ` clip-path="url(#${cid})"` : ""}><path d="${a}" fill="${top}"/></g>`) };
    };
    const tint = (s) => `<g style="filter:brightness(.86)">${s}</g>`; // as patas do outro lado, na sombra
    const arm2 = (x, k) => [[x, belly + 34 * u], [x - 34 * u, belly - 46 * u * k], [x + 34 * u, belly - 74 * u * k]], leg2 = (x, k, o = 0) => [[x, belly + 74 * u], [x + 62 * u, belly - 40 * u * k], [x - (22 - o) * u, belly - 104 * u * k]];
    const hipX = Math.min(H.box[0], H2.box[0]) + 74 * u, sh = A.x - 30 * u, R = [62, 38, 34, 22], S = [32, 27, 26, 20];
    const mat = f.cp ? drape(`M${H.x - 150 * u} ${G - 2}Q${H.x - 130 * u} ${G - 44} ${H.x - 40} ${G - 46}H${A.x + 40}Q${A.x + 120 * u} ${G - 40} ${A.x + 150 * u} ${G - 2}Q${A.x + 60} ${G + 14} ${A.x - 40} ${G + 2}Q${(A.x + H.x) / 2} ${G + 16} ${H.x + 30} ${G + 2}Q${H.x - 60} ${G + 14} ${H.x - 150 * u} ${G - 2}Z`, `M${H.x - 110 * u} ${G - 8}Q${H.x - 80 * u} ${G - 26} ${H.x - 40 * u} ${G - 28}`) : ""; // a capa fica estendida no chão, embaixo dele
    const near = limb(H, leg2(hipX, 1), R, -78, { up: thighColor });
    const under = mat + tint(limb(H2, leg2(hipX + 52 * u, 1.1, 14), R, -70, { up: thighColor, deep: 400 }).all + limb(B, arm2(sh + 58 * u, 1.16), S, 48, { deep: 400, cuff: sleeve }).all) + tail(T.pivot[0] - 6, G - 64, breed === "rottweiler" ? 60 : -46) + near.ink
      + `<clipPath id="${id}g"><path d="M-60 -60H260V${r1(f.at(0, G + 3)[1])}H-60Z"/></clipPath><g clip-path="url(#${id}g)">${flip(trunk)}</g>` + near.all + limb(A, arm2(sh, 1), S, 52, { cuff: sleeve }).all;
    const hy = G - 46 - M.chin;
    return { under, head: move(42, hy + 8, 62, [(T.neck[0] + T.neck[2]) / 2, T.neck[4] - 90]), shift: [40 * f.sx, hy * f.s], paw: f.at(sh + 60 * u, belly - 84 * u) };
  }
  // sentado (e coçando): o tronco gira na altura do pescoço até o quadril encostar no chão
  const scratch = kind === "scratch", px = T.neck[0] - 48, py = M.back(px), bx = Math.min(H.box[0], H2.box[0]) + 14, depth = T.waist[2] - M.back(T.waist[0]);
  const fall = (a) => Math.sin(a * rad) * (px - bx) + Math.cos(a * rad) * depth;
  let a = 50;
  while (a > 12 && py + fall(a) > G - 8) a--;
  const d = Math.max(0, Math.min(40, G - 60 - (py + fall(a)))); // o peito desce um pouco junto
  const lean = scratch ? 7 : 0;
  const rx = 124 * u, cx = px - Math.cos(a * rad) * (px - bx) + rx * 0.78, ry = Math.min(106 * u, (G - py) * 0.32);
  // o quadril é a continuação das costas (como nas fotos: não é uma bola ao lado do corpo). Sai do ponto `q` da linha das costas,
  // desce até o chão e volta pelo joelho; por dentro do corpo só aparece um risco leve no joelho
  const xb = bx + (px - bx) * (breed === "rottweiler" ? 0.62 : 0.36), xc = xb - 16, sa = Math.sin(a * rad), ca = Math.cos(a * rad), yb = M.back(xb) - py;
  const q0 = [px + (xb - px) * ca + yb * sa, py + d - (xb - px) * sa + yb * ca], hh = G - q0[1], kx = cx + rx * 0.7, kh = Math.min(hh * 0.8, ry * 1.7), rump = Math.min(hh * 0.4 * (0.55 + ca * 0.7), 120 * u);
  const haunch = curve([[q0[0] + 3, q0[1] + 5], [q0[0] - rump * 0.56, q0[1] + hh * 0.3], [q0[0] - rump, q0[1] + hh * 0.66], [q0[0] - rump * 0.8, G - 14], [q0[0] - rump * 0.2, G - 3], [kx - rx * 0.4, G - 3], [kx - 4, G - 16], [kx, G - kh * 0.5], [kx - rx * 0.3, G - kh * 0.92], [(kx - rx * 0.3 + q0[0]) / 2 + 12, Math.min(G - kh * 0.98, q0[1] + hh * 0.1)]], 6);
  const hip = outline(fur && fur !== "soft" ? thin(haunch, 3) : haunch, fur === "soft" ? "" : fur, (x, y) => y < G - 20 && x < q0[0] - 4);
  const knee = `M${r1(kx - rx * 1.02)} ${r1(G - kh * 0.7)}Q${r1(kx - rx * 0.82)} ${r1(G - kh)} ${r1(kx - rx * 0.44)} ${r1(G - kh * 0.98)}Q${r1(kx - rx * 0.02)} ${r1(G - kh * 0.92)} ${r1(kx)} ${r1(G - kh * 0.52)}Q${r1(kx + 2)} ${r1(G - kh * 0.32)} ${r1(kx - rx * 0.1)} ${r1(G - 40 * u)}`; // sobe perto das costas, faz a curva do joelho e desce até o pé
  const hipBack = art(`<path d="${hip}" fill="${thighColor}" stroke="${edge}" stroke-width="${edge === INK ? 21 : 15}" stroke-linejoin="round"/>`);
  const hipFront = art(`<path d="${hip}" fill="${thighColor}"/>${dusk(`M${r1(q0[0] - rump * 0.92)} ${r1(G - hh * 0.2)}Q${r1(q0[0])} ${r1(G - 6)} ${r1(kx - 6)} ${r1(G - kh * 0.3)}L${r1(kx - 8)} ${G - 12}Q${r1(q0[0])} ${G + 2} ${r1(q0[0] - rump * 0.74)} ${G - 14}Z`, 0.1)}${scratch ? "" : dark ? line(knee, 7, "#fff", 0.34) : line(knee, edge === INK ? 9 : 8, edge, 0.88)}`
    + spots([[q0[0] - rump * 0.3, G - hh * 0.62, 20, 15, 20], [q0[0] + rump * 0.3, G - hh * 0.4, 16, 20, 0], [q0[0] - rump * 0.5, G - hh * 0.28, 14, 11, 0], [kx - rx * 0.36, G - kh * 0.6, 13, 16, 10]]));
  const clip = `<clipPath id="${id}a"><path transform="${f.m}" d="M${r1(xc)} -200H${px - 30}L${px + 8} ${r1(py - 14)}L${px - 84} ${T.waist[2] + 8}H${r1(xc)}Z"/></clipPath><clipPath id="${id}b"><path transform="${f.m}" d="M${px - 4} -200V${r1(py + 4)}Q${px + 2} ${py + depth * 0.6} ${sleeve ? Math.min(A.box[0], A.x - 40) - 12 : Math.min(A.x, B.x) - 34} ${T.waist[2] + 10}V1300H1400V-200Z"/></clipPath>`;
  const k = (G - A.y - d) / (G - A.y);
  const fore = (leg, cls) => { // a pata da frente em pé, um pouco mais curta
    const [x, y] = f.at(leg.x, leg.y), [, yg] = f.at(0, G);
    return `<g transform="matrix(1 0 0 ${r1(k * 100) / 100} 0 ${r1(yg * (1 - k))})"><g class="p-leg fore ${cls}" style="transform-origin:${r1(x / 2)}% ${r1(y / 2)}%">${art(draw(leg.L))}</g></g>`;
  };
  const rear = g(move(0, d, -a, [px, py]), `${back}<g clip-path="url(#${id}a)">${body}</g>`), front = g(move(0, d), `<g clip-path="url(#${id}b)">${body}</g>`);
  // entre as patas da frente aparece o outro quadril, na sombra: sem ele o fundo passava pelo meio do cachorro
  const [bk0, fr0] = A.box[0] <= B.box[0] ? [A, B] : [B, A], gap = Math.max(20, fr0.box[0] - bk0.box[2]), toe = Math.min(kx + rx * 0.66, bk0.box[0] + 10);
  const fx0 = bk0.x, fx1 = bk0.box[2] + Math.min(34 * u, gap * 0.5), fy = T.waist[2] + d - 24, bend = `${r1(bk0.box[2] - 34)} ${r1(fy)}C${r1(fx1 - 6)} ${r1(fy + (G - fy) * 0.12)} ${r1(fx1 + 16)} ${r1(fy + (G - fy) * 0.5)} ${r1(fx1 - 8)} ${r1(G - 40 * u)}`;
  const tight = gap < 84 * u, farHip = art(`<g style="filter:brightness(.82)"><path d="M${r1(fx0)} ${G - 8}V${r1(fy)}L${bend}L${r1(fx1 - 30)} ${G - 8}Z" fill="${thighColor}"/>${tight ? `<path d="M${r1(fx0)} ${r1(fy)}H${r1(fr0.box[0] + 26)}L${r1(fr0.box[0] + 14)} ${G - 30}H${r1(fx0)}Z" fill="${thighColor}"/>` : line(`M${bend}`, 9, edge)}${sole(H2, fx1 + 22 * u, 100, 40, G - 6)}</g>`);
  // barriga entre a coxa e a pata da frente (nas raças compridas ou magras o fundo aparecia ali, num recorte)
  const bw = bk0.box[0] + 34 - kx, flank = bw < 6 ? "" : (() => {
    const e = `M${r1(kx - 14)} ${r1(G - kh * 0.16)}Q${r1(kx + bw * 0.42)} ${r1(Math.min(G - 34 * u, T.waist[2] + d + 74 * u))} ${r1(bk0.x)} ${r1(T.waist[2] + d + 26)}`;
    return art(`<path d="${e}V${r1(fy - 22)}L${r1(kx - rx * 0.4)} ${r1(Math.min(fy - 22, G - kh * 0.9))}Z" fill="${thighColor}"/>${line(e, 11, edge)}`);
  })();
  // a roupa segue pelas costas até a cintura e termina numa barra curva, por cima do quadril
  const shirt = !sleeve || f.sk ? "" : (() => {
    const on = (t) => { const x = px - (px - xb) * t, y = M.back(x) - py; return `${r1(px + (x - px) * ca + y * sa)} ${r1(py + d - (x - px) * sa + y * ca)}`; }, [hx, hy] = on(0.74).split(" ").map(Number), ex = Math.min(A.box[0], A.x - 40) + 8, ey = T.waist[2] + d + 22;
    const hem = `Q${r1((hx + ex) / 2 - 34)} ${r1((hy + ey) / 2 + 46)} ${r1(ex)} ${r1(ey)}`, d0 = `M${on(0)}L${on(0.2)}L${on(0.4)}L${on(0.58)}L${on(0.74)}${hem}L${r1(ex + 40)} ${r1(ey)}L${px + 40} ${r1(py + d + 40)}Z`;
    return art(`${shape(d0, sleeve, 15, edge)}${line(`M${r1(hx)} ${r1(hy)}${hem}`, 13, edge)}<path d="M${r1(hx + 16)} ${r1(hy - 6)}${`Q${r1((hx + ex) / 2 - 16)} ${r1((hy + ey) / 2 + 34)} ${r1(ex + 6)} ${r1(ey - 14)}`}" fill="none" stroke="#fff" stroke-width="5" opacity=".3" stroke-dasharray="16 11"/>`);
  })();
  const n = T.neck, capeOn = !f.cp ? "" : (() => {
    const o = [q0[0] - rump * 0.7, q0[1] + hh * 0.3], e = [q0[0] - rump * 1.12, G - hh * 0.26], bk = (x) => r1(M.back(x) + d - 14), hem = `Q${r1(q0[0] - rump * 0.6)} ${r1(G - hh * 0.4)} ${r1(q0[0] - rump * 0.2)} ${r1(G - hh * 0.2)}Q${r1(q0[0] + (kx - q0[0]) * 0.24)} ${r1(G - hh * 0.36)} ${r1(q0[0] + (kx - q0[0]) * 0.46)} ${r1(G - hh * 0.26)}`;
    return drape(`M${n[0] + 20} ${n[1] - 34 + d}Q${n[0] - 10} ${bk(n[0] - 20)} ${px} ${r1(py + d - 14)}Q${r1((px + q0[0]) / 2 - 12)} ${r1((py + d + q0[1]) / 2 - 16)} ${r1(q0[0] - 12)} ${r1(q0[1] - 8)}Q${r1(o[0] - 10)} ${r1(o[1] - hh * 0.12)} ${r1(e[0])} ${r1(e[1])}${hem}Q${r1(kx - rx * 0.1)} ${r1(q0[1] + hh * 0.06)} ${n[0] + 60} ${n[4] - 4 + d}Z`, `M${n[0] - 4} ${n[1] + 60 + d}Q${r1(kx - rx * 0.5)} ${r1(q0[1])} ${r1(q0[0] + (kx - q0[0]) * 0.2)} ${r1(G - hh * 0.4)}M${px + 6} ${r1(py + d + 34)}Q${r1(q0[0] + 30)} ${r1(q0[1] + 10)} ${r1(q0[0] - rump * 0.5)} ${r1(G - hh * 0.46)}`, `M${r1(e[0] + 4)} ${r1(e[1] - 4)}${hem}`) + strap(d);
  })();
  const under = clip + tail(q0[0] - rump * 0.82, G - hh * 0.2, { pug: -24, spitz: -24, rottweiler: 62 }[breed] ?? -40) + hipBack + rear + farHip + flank + fore(B, "b")
    + hipFront + (scratch ? "" : art(sole(H, toe, 108, 46))) + shirt + fore(A, "a") + front + capeOn + g(move(0, d), neck);
  const pivot = [(T.neck[0] + T.neck[2]) / 2, T.neck[4] - 50];
  const out = { under, head: move(scratch ? HEAD[0] : -4, d + (scratch ? HEAD[1] : 2), scratch ? TILT : 0, pivot), shift: [-4 * f.sx, d * f.s], lean, paw: f.at(A.box[2], G) };
  if (scratch) { // a coxa fica dobrada junto do corpo e só a canela sobe, curta como é de verdade; quem chega perto é a cabeça
    const jx = cx + rx * 0.42, jy = G - ry * 1.28; // de onde a canela sai da coxa
    const ey = (T.eyes[0][1] + T.eyes[1][1]) / 2, gap = Math.abs(T.eyes[1][0] - T.eyes[0][0]), cs = Math.cos(TILT * rad), sn = Math.sin(TILT * rad);
    const ux = (T.eyes[0][0] + T.eyes[1][0]) / 2 - gap * 1.25 - pivot[0], uy = ey + (M.chin - ey) * 0.7 - pivot[1]; // lado do queixo
    const gx = pivot[0] + ux * cs - uy * sn + HEAD[0], gy = pivot[1] + ux * sn + uy * cs + d + HEAD[1], q = Math.atan2(gy - jy, gx - jx);
    const most = (G - py) * 0.4, l = Math.max(44 * u, Math.min(most, Math.hypot(gx - jx, gy - jy) - 30 * u)), tx = jx + Math.cos(q) * l, ty = jy + Math.sin(q) * l; // nunca maior que a canela em pé
    const wa = 31 * u, wb = 21 * u, nx = -Math.sin(q), ny = Math.cos(q), ux0 = Math.cos(q), uy0 = Math.sin(q);
    const c = curve([[jx - ux0 * wa, jy - uy0 * wa], [jx + nx * wa, jy + ny * wa], [(jx + tx) / 2 + nx * (wa + wb) * 0.48, (jy + ty) / 2 + ny * (wa + wb) * 0.48], [tx + nx * wb, ty + ny * wb], [tx + ux0 * wb, ty + uy0 * wb], [tx - nx * wb, ty - ny * wb], [(jx + tx) / 2 - nx * (wa + wb) * 0.48, (jy + ty) / 2 - ny * (wa + wb) * 0.48], [jx - nx * wa, jy - ny * wa]], 6);
    const claw = mitt(H, tx, ty, q / rad, { l: 50, h: 42, flip: -1 }), shin = outline(fur && fur !== "soft" ? thin(c, 3) : c, fur === "soft" ? "" : fur), ang = q / rad, [ox, oy] = f.at(jx, jy), base = `<ellipse cx="${r1(jx - ux0 * wa * 0.5)}" cy="${r1(jy - uy0 * wa * 0.5)}" rx="${r1(wa * 1.35)}" ry="${r1(wa * 1.02)}" transform="rotate(${r1(ang)} ${r1(jx)} ${r1(jy)})" fill="${thighColor}"/>`; // emenda com a coxa, sem contorno no meio
    out.over = `<g class="p-claw" style="transform-origin:${r1(ox / 2)}% ${r1(oy / 2)}%">${art(shape(shin, thighColor, 9, edge) + (dark ? line(shin, 4, "#fff", 0.16) : "") + base + claw.ink + claw.art)}</g>`;
  }
  return out;
}
const TILT = -17, HEAD = [-4, 30]; // coçando: a cabeça inclina e abaixa para o lado da pata
// cor da coxa: a da parte de trás do corpo, que nem sempre é a da pata
function thighOf(T, breed, H) {
  const at = (r) => T.roles.indexOf(r) + 1;
  return { rottweiler: 4, pinscher: 3, yorkshire: 9, shihtzu: 9, lhasa: 9, husky: at("f") }[breed] || at("f") || at("w") || H.color;
}
