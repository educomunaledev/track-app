// Track · por onde dá para andar no Parque e no Escritório: casinha, mesa, árvore, lago e riacho (fora da ponte) são
// parede; trilha é o caminho preferido e a grama custa mais. O caminho é achado numa grade (Dijkstra com mira no destino).
import { H, W } from "./parkart.js";

const C = 15, NX = Math.ceil(W / C), NY = Math.ceil(H / C), WALL = 1e6;
const seg = ([x, y], l) => l.reduce((m, p) => Math.min(m, Math.hypot(p[0] - x, (p[1] - y) * 1.25)), 1e9);

export function parkMap(scene) {
  const trails = scene.trails || [], cost = new Float64Array(NX * NY);
  const D = scene.deck, along = (x, y) => D && x > D.x0 - 8 && x < D.x1 + 8 && Math.abs(y - D.y(x)) < 48;
  const onBridge = (x, y) => along(x, y) && Math.abs(y - D.y(x)) < 12; // só pelo meio: dos lados há corrimão
  const wet = (x, y) => (scene.pond && ((x - scene.pond.x) / (scene.pond.rx + 16)) ** 2 + ((y - scene.pond.y) / (scene.pond.ry + 12)) ** 2 < 1) || (scene.stream && seg([x, y], scene.stream) < 30 && !onBridge(x, y));
  const solid = (x, y) => (along(x, y) && !onBridge(x, y)) || scene.solids.some(([x0, y0, x1, y1]) => x > x0 && x < x1 && y > y0 && y < y1);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const x = (i + 0.5) * C, y = (j + 0.5) * C;
    const out = x < 44 || x > W - 44 || y < scene.top(x) + 12 || y > H - 16;
    cost[j * NX + i] = out || wet(x, y) || solid(x, y) ? WALL : !trails.length ? 1 : trails.some((t) => seg([x, y], t) < 24) ? 1 : 1.7;
  }
  const cell = (x, y) => Math.max(0, Math.min(NY - 1, Math.floor(y / C))) * NX + Math.max(0, Math.min(NX - 1, Math.floor(x / C)));
  const mid = (c) => [((c % NX) + 0.5) * C, (Math.floor(c / NX) + 0.5) * C];
  const ok = (x, y) => cost[cell(x, y)] < WALL;
  function open(x, y) { // a célula livre mais perto
    let best = cell(x, y), far = 1e9;
    if (cost[best] < WALL) return best;
    for (let c = 0; c < cost.length; c++) if (cost[c] < WALL) { const [a, b] = mid(c), d = Math.hypot(a - x, b - y); if (d < far) { far = d; best = c; } }
    return best;
  }
  const line = (a, b) => { // custo médio em linha reta (ou parede)
    const n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 7));
    let s = 0;
    for (let i = 0; i <= n; i++) { const c = cost[cell(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n)]; if (c >= WALL) return WALL; s += c; }
    return s / (n + 1);
  };
  /** Pontos de `a` até `b` sem atravessar nada (o último é `b`, ou o lugar livre mais perto dele). [] = não há caminho. */
  function path(a, b) {
    const from = open(...a), to = open(...b), end = ok(...b) ? b : mid(to), [ex, ey] = mid(to);
    if (from === to) return [end];
    const dist = new Float64Array(NX * NY).fill(Infinity), prev = new Int32Array(NX * NY).fill(-1), heap = [[0, from]];
    const push = (v) => { let i = heap.push(v) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= v[0]) break; heap[i] = heap[p]; i = p; } heap[i] = v; };
    const pop = () => {
      const top = heap[0], v = heap.pop();
      if (heap.length) { let i = 0; for (;;) { let k = 2 * i + 1; if (k >= heap.length) break; if (k + 1 < heap.length && heap[k + 1][0] < heap[k][0]) k++; if (heap[k][0] >= v[0]) break; heap[i] = heap[k]; i = k; } heap[i] = v; }
      return top;
    };
    dist[from] = 0;
    while (heap.length) {
      const [, c] = pop();
      if (c === to) break;
      const x = c % NX, y = (c - x) / NX;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy, n = Y * NX + X;
        if ((!dx && !dy) || X < 0 || Y < 0 || X >= NX || Y >= NY || cost[n] >= WALL) continue;
        if (dx && dy && (cost[y * NX + X] >= WALL || cost[Y * NX + x] >= WALL)) continue; // não corta quina
        const d = dist[c] + cost[n] * Math.hypot(dx, dy * 1.4);
        if (d < dist[n]) { dist[n] = d; prev[n] = c; const [mx, my] = mid(n); push([d + Math.hypot(mx - ex, (my - ey) * 1.4) / C, n]); }
      }
    }
    if (prev[to] < 0) return [];
    const cells = [];
    for (let c = to; c !== from; c = prev[c]) cells.push(mid(c));
    const way = [a, ...cells.reverse().slice(0, -1), end], out = [];
    for (let i = 0; i < way.length - 1;) { // estica a corda: tira os pontos que sobram
      let k = i + 1;
      for (let j = Math.min(way.length - 1, i + 26); j > i + 1; j--) {
        let s = 0;
        for (let n = i; n <= j; n++) s += Math.min(2, cost[cell(...way[n])]);
        if (line(way[i], way[j]) <= (s / (j - i + 1)) * 1.06) { k = j; break; }
      }
      out.push(way[k]); i = k;
    }
    return out;
  }
  // parar é mais exigente que passar: o corpo inteiro cabe, fora da ponte e sem sumir atrás de uma casinha
  const back = trails.length ? 1.15 : 0.8, behind = (x, y) => (scene.homes || []).some((b) => Math.abs(x - b.x) < b.w * 0.5 + 24 && y < b.y && y > b.y - b.w * back);
  const stop = (x, y) => [0, -36, 36].every((d) => ok(x + d, y)) && !onBridge(x, y) && !behind(x, y);
  return { ok, path, stop };
}
