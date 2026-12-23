// Track · Parque e Escritório: os cachorros de toda a equipe juntos. Abre pelo Ranking e pelo Progresso.
// Usa só o que o Ranking já tem na memória (/api/team/ranking): nenhuma leitura nova na rede. Quem está com o Track
// aberto passeia e brinca; quem fechou dorme em frente à casinha (ou ao lado da mesa). Cada computador sorteia os
// movimentos, então dois colegas não veem a mesma cena. Só visual: não vale pontos. O cenário é de parkart.js.
import { $, S, api, h, petAsleep, petList, seg } from "./core.js";
import { BREEDS, houseItem, mascot, onClock, petPose, petReact, petSpots, petUp, toyMini } from "./mascot.js";
import { houseSVG } from "./pethouse.js";
import { H, W, isXmas, officeScene, parkScene, parkSeason } from "./parkart.js";
import { changeMood, moodAct, petAct, petJoke, petLight, petStill, setMood } from "./petlife.js";
import { parkMap } from "./parkmap.js";
import { parkToys } from "./parktoys.js";
import { line } from "./petsay.js";
import { befriend, keyOf, moodOf, moodText, myMood, please, pleaseMine, reply, want } from "./petmood.js";
import { sendFun } from "./podiumfun.js";

const DOG = 104; // a cena é desenhada em 1200 x 620 e reduzida para caber
const MOVING = 12; // os outros ficam deitados: não pesa
const AT_ONCE = 2; // andando ou brincando ao mesmo tempo (cada um custa processador)
const MAX_DOGS = 24;
const PACE = 0.6; // passo de passeio: devagar
const REST = 2.2; // e muito mais tempo parado do que andando
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const SEATS = ["lie", "lie", "lie", "sit", "sit", "front", "rear"]; // como eles ficam parados
const STOP = Symbol("parou"); // alguém interrompeu (clique, janela fechada)
let open = null;

// ------------------------------------------------------------ a janela
export async function openPark() {
  if (open) return;
  open = () => {};
  let people;
  try { people = await load(); } catch { open = null; return; } // o api() já avisou
  const alone = people.length === 1 && people[0].me;
  let map = null, toys = null;
  let place = "office", scene = null, night = false;
  const back = h("div", { class: "pk-back", "aria-hidden": "true" }), world = h("div", { class: "pk-world" }, back);
  const card = h("div", { class: "pk-card", role: "group", hidden: true });
  const view = h("div", { class: "pk-view" }, world);
  const tabs = h("div", { class: "pk-tabs" }), count = h("small", { class: "muted" });
  const box = h("div", { class: "pk-box", role: "dialog", "aria-modal": "true", "aria-label": "Parque da equipe", tabindex: "-1" },
    h("header", {}, h("h2", {}, "Parque da equipe"), count, tabs, h("button", { type: "button", class: "icon-btn", title: "Fechar (Esc)", "aria-label": "Fechar", onclick: () => close() }, "✕")), view, card);
  const wrap = h("div", { class: "modal set-wrap pk-wrap", onclick: (e) => { if (e.target === wrap) close(); } }, box);
  const dogs = new Map(); // "pessoa/cachorro" -> estado
  let props = [], ball = null, chosen = null, talk = performance.now() + 3500;
  const before = document.activeElement;

  const fit = new ResizeObserver(() => { world.style.transform = `scale(${view.clientWidth / W})`; });
  function close() {
    fit.disconnect();
    document.removeEventListener("keydown", esc);
    wrap.remove(); open = null;
    if (before?.isConnected) before.focus?.();
  }
  function esc(e) { if (e.key === "Escape" && $("#modal").hidden) { e.preventDefault(); if (card.hidden) close(); else hide(); } }
  function hide() {
    card.hidden = true;
    if (chosen) { chosen.el.classList.remove("on"); chosen.until = performance.now() + rnd(1500, 4000); }
    chosen = null;
  }

  // ---------------------------------------------------------- lugar
  const homeLook = (p) => JSON.stringify([p.nick, p.pet?.house, p.pet?.outfit?.deco, p.pet?.outfit?.bowl]);
  async function visit(p) {
    close();
    if (p.me) S.actions.openPet();
    else (await import("./ranking.js")).visitPerson(p.id);
  }
  // peça da cena: `zone` só nas que respondem ao clique
  function piece(t, zone, go) {
    const art = `<svg class="pk-art" aria-hidden="true">${t.svg}</svg>`, pos = { left: `${t.x}px`, top: `${t.y}px`, zIndex: Math.round(t.y) };
    if (!zone) return h("span", { class: "pk-prop", style: pos, html: art });
    return h("span", { class: "pk-prop", style: pos }, h("span", { html: art }),
      h("button", { type: "button", class: "pk-hit", title: zone.title, "aria-label": zone.title, style: { width: `${zone.w}px`, height: `${zone.h}px` }, onclick: (e) => { e.stopPropagation(); go(e.currentTarget.parentNode); } }));
  }
  function homeOf(p, b) {
    const deco = ["deco", "bowl"].map((s) => [s, houseItem(p.pet?.outfit?.[s], s)]).filter(([, x]) => x), label = p.me ? "Abrir a sua casinha" : `Visitar a casinha de ${p.nick}`;
    return h("button", { type: "button", class: "pk-home", title: label, "aria-label": label, style: { width: `${b.w}px`, left: `${b.x - b.w / 2}px`, top: `${b.y - b.w * 1.01 + 4}px`, zIndex: Math.round(b.y) }, onclick: (e) => { e.stopPropagation(); visit(p); } },
      h("span", { html: houseSVG(p.pet?.house || {}, p.nick, false) }), ...deco.map(([s, x]) => h("span", { class: `pk-own ${s}`, html: x.svg })));
  }
  // cada lugar é montado uma vez e guardado: trocar Escritório ↔ Parque só troca as peças (antes refazia a cena e
  // redesenhava todos os cachorros, e travava)
  let made = {};
  function drawPlace(fresh = false) {
    const hour = new Date().getHours(), park = place === "park", season = park ? parkSeason() : "";
    night = hour >= 18 || hour < 6;
    if (fresh) made = {};
    tabs.replaceChildren(seg([["office", "💼 Escritório"], ["park", "🌳 Parque"]], place, (v) => { place = v; hide(); drawPlace(); placeAll(); }, "Lugar"));
    box.querySelector("h2").textContent = park ? "Parque da equipe" : "Escritório da equipe";
    props.forEach((x) => x.remove());
    world.querySelectorAll(".pl-hole, .pl-dirt, .pk-fx, .pl-fly, .pl-ball").forEach((x) => x.remove()); // o buraco do Parque não vai para o Escritório
    const key = `${place}${night}${season}`, old = made[key];
    if (old) { ({ scene, map, props } = old); back.replaceChildren(...old.art); }
    else {
      scene = park ? parkScene(people.length, night, season) : officeScene(people, night);
      map = parkMap(scene);
      back.innerHTML = `<svg viewBox="0 0 ${W} ${H}">${scene.back}</svg>${season === "natal" ? '<i class="pk-snow"></i>' : ""}`; // neve caindo: só desliza uma camada
      props = makeProps(park);
      made[key] = { scene, map, props, art: [...back.childNodes] };
    }
    toys.draw();
    world.append(...props);
    setBall(park ? 640 : 600, park ? 500 : 516);
  }
  function makeProps(park) {
    const ZONES = { bush: [{ w: 84, h: 52, title: "Mexer na moita" }, rustle], coffee: [{ w: 168, h: 160, title: "Pegar um café" }, spill],
      sofa: [{ w: 264, h: 96, title: "Chamar um cachorro para o sofá" }, () => { const d = near(600, 360); if (d) run([d], (go) => nap(go, d)); }] };
    const list = scene.things.filter((t) => !(t.side != null && people[t.side]?.pet?.outfit?.deco)).map((t) => {
      if (t.desk != null) { const p = people[t.desk], w = scene.homes[t.desk].w; return piece(t, { w: w * 0.9, h: w * 0.66, title: p.me ? "Abrir a sua casinha" : `Visitar ${p.nick}` }, () => visit(p)); }
      const el = piece(t, ...(ZONES[t.kind] || []));
      if (t.kind) { t.el = el; el.classList.add(`pk-${t.kind}`); }
      return el;
    });
    if (park) list.push(...scene.homes.map((b, i) => homeOf(people[i], b)));
    ball ||= h("button", { type: "button", class: "pk-ball", title: "Jogar a bolinha", "aria-label": "Jogar a bolinha", html: toyMini("ball"), onclick: (e) => { e.stopPropagation(); kick(); } });
    list.push(ball);
    return list;
  }
  function setBall(x, y) { Object.assign(ball, { x, y }); Object.assign(ball.style, { left: `${x - 12}px`, top: `${y - 22}px`, zIndex: Math.round(y) }); }

  // ---------------------------------------------------------- onde dá para pisar
  const size = (y) => 0.84 + 0.26 * Math.max(0, Math.min(1, (y - 190) / 410));
  const inPond = (x, y, k = 1) => !!scene.pond && ((x - scene.pond.x) / (scene.pond.rx * k)) ** 2 + ((y - scene.pond.y) / (scene.pond.ry * k)) ** 2 < 1;
  const clear = (x, y) => x > 54 && x < W - 54 && y < H - 22 && !(x < 330 && y > 540) && map.stop(x, y); // no canto de baixo fica a barra de brinquedos
  const free = (x, y, me) => [...dogs.values()].every((d) => d === me || [d.goal || [d.x, d.y], [d.x, d.y]].every(([a, b]) => Math.abs(a - x) > 88 || Math.abs(b - y) > 54)); // conta também para onde ele está indo
  function somewhere(d, far = 420) {
    for (let i = 0; i < 40; i++) {
      const rug = place === "office" && i < 12, x = rug ? rnd(330, 870) : d?.x != null && i < 26 ? d.x + rnd(-far, far) : rnd(60, W - 60), y = rug ? rnd(462, 586) : rnd(210, H - 24);
      if (clear(x, y) && free(x, y, d)) return [x, y];
    }
    for (let i = 0; i < 60; i++) { const x = rnd(340, W - 60), y = rnd(300, H - 24); if (clear(x, y)) return [x, y]; }
    return [rnd(440, 760), rnd(520, 596)];
  }
  // ---------------------------------------------------------- cachorros
  // x e y = a base das patas; mais embaixo = mais perto = na frente. O balão e a ficha andam junto (`stuck`)
  const lift = (x, y) => scene.deck?.up(x, y) || 0; // em cima da ponte ele sobe com o arco
  const at = (x, y) => `translate(${x - DOG / 2}px, ${(y - DOG - lift(x, y)).toFixed(1)}px) scale(${size(y).toFixed(3)})`;
  const all = (d) => [d.el, ...d.stuck];
  function put(d, x, y) {
    Object.assign(d, { x, y });
    all(d).forEach((e) => { e.style.transform = at(x, y); });
    d.el.style.zIndex = Math.round(y);
  }
  function stick(d, node, cls) {
    const holder = h("span", { class: `pk-stick ${cls}` }, node), [x, y] = d.anim ? now(d) : [d.x, d.y];
    d.stuck.push(holder);
    holder.style.transform = at(x, y);
    world.append(holder);
    if (d.anim) { const { frames, opts, a } = d.anim, b = holder.animate(frames, opts); b.currentTime = a.currentTime; d.anim.more.push(b); }
    // em cima da cabeça; refeito quando ele vira para o outro lado ou começa a andar (a beira da cena muda)
    const aim = (gx = d.tx ?? x) => {
      const [mx, my] = petSpots(d.art).top, hx = (d.right ? 1 - mx : mx) * DOG, k = size(y), room = gx + (hx - DOG / 2) * k, half = (node.offsetWidth / 2) * k;
      const shift = (Math.max(0, half + 6 - room) - Math.max(0, room + half + 6 - W)) / k; // não sai da cena
      Object.assign(node.style, { left: `${hx + shift}px`, bottom: `${DOG * (1 - Math.max(0.02, my)) + 8}px` });
      node.style.setProperty("--tip", `calc(50% - ${shift}px)`);
    };
    aim(x);
    if (node.matches(".pk-say, .pk-tip")) (d.aims ||= []).push(aim);
    return () => { d.stuck = d.stuck.filter((o) => o !== holder); d.aims = d.aims?.filter((f) => f !== aim); holder.remove(); };
  }
  function say(d, text, ms = 3800) {
    d.hush?.();
    const off = stick(d, h("p", { class: "pk-say" }, text), "say"), t = setTimeout(() => d.hush?.(), ms);
    d.hush = () => { clearTimeout(t); off(); d.hush = null; };
  }
  const nameOf = (d) => d.d.name || `Cachorro de ${d.p.nick}`;
  function tip(d, on) {
    d.untip?.();
    if (!on || d === chosen) return;
    const off = stick(d, h("div", { class: "pk-tip" }, h("b", {}, nameOf(d)), h("span", {}, moodText(d.mood, d.d.gender)),
      h("small", {}, `${BREEDS[d.d.breed]?.name || "Vira-lata"} · Nível ${d.p.pet?.level || 1}`), h("small", {}, d.p.me ? "É seu" : `De ${d.p.nick}${d.p.online ? "" : " (Track fechado)"}`)), "tip");
    d.untip = () => { off(); d.untip = null; };
  }

  const mineId = (d, k) => (k ? d.id : S.progress?.pet?.dog);
  function feel(d, mood) { // mudou de humor: só a cara e a postura, sem parar o que está fazendo
    if (d.mood === mood) return;
    d.mood = mood;
    [d.flat, d.full].forEach((el) => changeMood(el, mood));
    d.el.setAttribute("aria-label", `${nameOf(d)}, ${d.p.me ? "seu" : `de ${d.p.nick}`}, ${moodText(mood, d.d.gender)}`);
    if (chosen === d) fill(d);
  }
  // ganhou o que queria: fica animado (vale na casinha e na visita também)
  const content = (d, what) => { if (d.p.me ? pleaseMine(mineId(d.d, d.n), d.mood, what) : please(keyOf(d.p, d.d, d.n), d.mood, what)) { feel(d, "glad"); return true; } return false; };
  // Lugar de cada um ao abrir e ao trocar de lugar: sempre o mesmo, junto da própria mesa (ou casinha), na frente dela,
  // sem encostar no pé nem ficar atrás de outra mesa que tampe o nome. Depois, quem está acordado passeia.
  function homeSpot(i, k, taken) {
    const b = scene.homes[i];
    if (!b) return somewhere();
    const park = place === "park", toward = b.x < W / 2 ? 1 : -1, ok = (x, y) => {
      const half = DOG * 0.44 * size(y);
      const D = scene.deck;
      if (D && x > D.x0 - 70 && x < D.x1 + 40 && Math.abs(y - D.y(Math.max(D.x0, Math.min(D.x1, x)))) < 80) return false; // longe da ponte
      return clear(x, y) && taken.every(([a, c]) => Math.abs(a - x) > 92 || Math.abs(c - y) > 56) && scene.homes.every((o) => {
        const x0 = o.x - o.w / 2 - 6, x1 = o.x + o.w / 2 + 6, y0 = o.y - o.w * (park ? 1.05 : 0.64), y1 = o.y + 14;
        if (x + half < x0 || x - half > x1) return true; // ao lado
        return o.y < y ? y > y1 + 6 : y + 24 < y0; // a de trás: bem na frente dela; a da frente não tampa nem o nome
      });
    };
    for (let ring = 0; ring < 3; ring++) {
      for (const dy of [44, 62, 80, 28, 100].map((v) => v + ring * 60)) {
        for (const f of [0.1 + k * 0.5, 0.45, -0.2, 0.8, -0.55, 1.15, -0.9]) { const x = b.x + toward * f * b.w, y = b.y + dy; if (ok(x, y)) return [x, y]; }
      }
    }
    for (let y = b.y + 30; y < H - 24; y += 15) for (let dx = 0; dx < 400; dx += 15) for (const x of [b.x + toward * dx, b.x - toward * dx]) if (ok(x, y)) return [x, y];
    return somewhere();
  }
  function placeAll() { // trocou de lugar: cada um volta para o lugar dele
    const taken = [];
    [...dogs.values()].sort((a, b) => a.i - b.i || a.n - b.n).forEach((d) => {
      halt(d); d.run = null; d.busy = false; d.goal = null; d.hush?.(); d.untip?.(); d.art.petStop?.();
      const p = homeSpot(d.i, d.n, taken);
      taken.push(p);
      put(d, ...p);
      d.until = performance.now() + rnd(3000, 30000);
    });
  }
  function drawDogs(fresh = false) {
    const list = [], taken = [...dogs.values()].map((d) => [d.x, d.y]);
    people.forEach((p, i) => petList(p.pet).forEach((d, k) => list.push({ id: `${p.id}/${d.id || k}`, p, d, i, k })));
    const shown = list.length > MAX_DOGS ? list.filter((x) => !x.k).slice(0, MAX_DOGS) : list, keep = new Set(shown.map((x) => x.id));
    dogs.forEach((d, id) => { if (!keep.has(id)) drop(d); });
    let moving = 0;
    for (const { id, p, d, i, k } of shown) {
      const awake = p.online && !(p.me && petAsleep()), moves = awake && moving < MOVING;
      if (moves) moving++;
      const mood = !awake ? "sleep" : p.me ? myMood(mineId(d, k)) : moodOf(p, d, k);
      const look = JSON.stringify([d, p.pet?.level, awake, moves]), old = dogs.get(id);
      if (old && old.look === look && !fresh) { old.p = p; feel(old, mood); continue; }
      if (old) drop(old);
      // `way: 1` = virado para a esquerda; para a direita, espelha
      const paint = (alive) => {
        const el = mascot(p.pet?.level || 1, DOG, awake ? "" : "sleep", { outfit: { ...(d.outfit || {}), bg: "none" }, look: d.look || 0, breed: d.breed || "vira", color: d.color || "", extra: d.extra || {}, gender: d.gender || "", live: alive, way: 1 });
        return awake ? setMood(el, dogs.get(id)?.mood || mood) : el; // a cara segue o humor de agora
      };
      const art = paint(false), turn = h("span", { class: "pk-turn" }, art);
      const el = h("button", { type: "button", class: "pk-dog" + (awake ? "" : " zz"), onclick: (e) => { e.stopPropagation(); show(st); }, onpointerenter: () => tip(st, true), onpointerleave: () => tip(st, false),
        onfocus: () => { if (el.matches(":focus-visible")) tip(st, true); }, onblur: () => tip(st, false) }, turn, h("small", {}, awake ? "" : "💤 ", d.name || `De ${p.nick}`));
      const st = { id, p, d, n: k, i, el, turn, art, flat: art, paint, look, awake, moves, mood, stuck: [], pose: "", right: false, busy: false, until: performance.now() + rnd(3000, 40000) };
      el.setAttribute("aria-label", `${nameOf(st)}, ${p.me ? "seu" : `de ${p.nick}`}, ${moodText(st.mood, d.gender)}`);
      dogs.set(id, st);
      world.append(el);
      face(st, Math.random() < 0.5);
      if (old && !fresh && old.awake === awake) put(st, old.x, old.y); // só trocou de roupa: fica onde estava
      else { const p = homeSpot(i, k, taken); taken.push(p); put(st, ...p); }
      if (awake && !moves) pose(st, "lie", true);
      else if (awake && !old && Math.random() < 0.7) pose(st, pick(SEATS), true); // já começam sentados ou deitados
    }
    const on = people.filter((p) => p.online).length;
    count.textContent = alone ? "Só os seus por enquanto" : `${on} de ${people.length} com o Track aberto`;
  }
  function drop(d) {
    d.hush?.(); d.untip?.();
    if (chosen === d) hide();
    d.run = null; d.el.remove(); dogs.delete(d.id);
  }

  // parado = um desenho só; em camadas (patas, cabeça, rabo) só enquanto se mexe: é o que mais pesa
  const swap = (d, to) => { if (d.art === to) return; d.art.replaceWith(to); d.art = to; d.el.classList.toggle("up", to !== d.flat); };
  function rise(d) {
    clearTimeout(d.rest);
    if (d.art !== d.flat) return;
    d.full ||= d.paint(true);
    d.full.classList.remove("nap");
    petPose(d.full, d.pose, true);
    swap(d, d.full);
    void d.full.offsetWidth; // começa na pose de agora, para levantar com movimento
  }
  function rest(d, ms = 0) {
    clearTimeout(d.rest);
    d.rest = setTimeout(() => {
      if (d.busy || d.art === d.flat || !d.el.isConnected) return;
      petPose(d.flat, d.pose, true);
      swap(d, d.flat);
    }, ms);
  }
  function pose(d, p, still = false) {
    if (!still) rise(d);
    d.pose = p;
    if (p) petPose(d.art, p, still); else petUp(d.art);
  }
  function face(d, right) { d.right = right; d.turn.classList.toggle("right", right); d.grip?.(); d.aims?.forEach((f) => f()); }

  // ---------------------------------------------------------- movimento
  const onDeck = (x, y) => { const k = scene.deck; return !!k && x >= k.x0 && x <= k.x1 && Math.abs(y - k.y(x)) < 24; };
  // separa do caminho o pedaço em cima da ponte: só ali ele passa entre os corrimãos
  function overBridge(from, way) {
    const k = scene.deck, out = [];
    if (!k) return way;
    for (const p of way) {
      const [ax, ay] = from, cuts = [k.x0, k.x1].map((x) => (x - ax) / (p[0] - ax)).filter((t) => t > 0.01 && t < 0.99).sort((a, b) => a - b);
      for (const t of cuts) { const q = [ax + (p[0] - ax) * t, ay + (p[1] - ay) * t]; if (Math.abs(q[1] - k.y(q[0])) < 40) out.push(q); }
      out.push(p); from = p;
    }
    return out;
  }
  const now = (d) => { const t = d.anim.a.effect.getComputedTiming().progress ?? 1, [fx0, fy0] = d.anim.start; return [fx0 + (d.anim.x - fx0) * t, fy0 + (d.anim.y - fy0) * t]; };
  function halt(d) {
    if (!d.anim) return;
    const p = now(d), a = d.anim;
    d.anim = null; d.tx = d.ty = undefined;
    [a.a, ...a.more].forEach((x) => x.cancel());
    d.art.classList.remove("pup-walk"); d.el.classList.remove("go");
    put(d, ...p);
  }
  /** Uma cena com um ou mais cachorros. `go` = { walk, wait, act } que param sozinhos se alguém interromper. */
  async function run(list, fn, calm = [7000, 20000]) {
    const id = {};
    list.forEach((d) => { halt(d); d.goal = null; d.run = id; d.busy = true; rise(d); });
    const check = () => { if (!wrap.isConnected || list.some((d) => d.run !== id)) throw STOP; };
    const go = {
      wait: async (ms) => { await wait(ms); check(); },
      walk: async (d, x, y, speed = 74) => {
        const fast = speed > 120;
        speed *= PACE;
        check();
        if (d.pose && Math.hypot(x - d.x, y - d.y) > 6) { pose(d, ""); await wait(480); check(); } // levanta primeiro
        const way = Math.hypot(x - d.x, y - d.y) < 6 ? [] : overBridge([d.x, d.y], map.path([d.x, d.y], [x, y]));
        d.art.classList.toggle("pup-walk", way.length > 0);
        d.el.classList.toggle("run", fast);
        d.goal = way[way.length - 1];
        try { for (const p of way) { await step(d, ...p, speed); check(); } } finally { if (d.run === id) { d.goal = null; d.art.classList.remove("pup-walk"); } }
      },
      act: async (d, a) => { const ms = petAct(a, d.art, world); await wait(ms); check(); d.pose = ""; },
    };
    try { await fn(go); } catch (e) { if (e !== STOP) throw e; }
    finally { list.forEach((d) => { if (d.run === id) { d.busy = false; d.until = performance.now() + rnd(...calm) * REST; rest(d, 900); } }); }
  }
  async function step(d, x, y, speed) {
    const dist = Math.hypot(x - d.x, (y - d.y) * 1.5);
    if (dist < 6) return;
    d.tx = x; d.ty = y;
    if (Math.abs(x - d.x) > 4) face(d, x > d.x);
    d.tx = x; d.aims?.forEach((f) => f());
    d.el.classList.add("go");
    const deck = onDeck((d.x + x) / 2, (d.y + y) / 2), n = deck ? 16 : 1, frames = Array.from({ length: n + 1 }, (_, i) => ({ transform: at(d.x + ((x - d.x) * i) / n, d.y + ((y - d.y) * i) / n) })), ms = (dist / speed) * 1000;
    d.el.style.zIndex = deck ? scene.deck.z : Math.round(Math.max(d.y, y));
    // 30 passos por segundo no passeio e 45 correndo: devagar assim não se nota, e a cena redesenha bem menos
    const opts = { duration: ms, easing: `steps(${Math.max(8, Math.round(ms / (speed > 72 ? 22 : 33)))})`, fill: "forwards" };
    const [a, ...more] = all(d).map((e) => e.animate(frames, opts)), me = { a, more, frames, opts, x, y, start: [d.x, d.y] };
    d.anim = me;
    try { await a.finished; } catch { throw STOP; }
    if (d.anim !== me) throw STOP;
    d.anim = null; d.tx = d.ty = undefined;
    put(d, x, y);
    [a, ...me.more].forEach((k) => k.cancel());
    d.el.classList.remove("go");
  }
  const near = (x, y, not = null) => [...dogs.values()].filter((d) => d.moves && d !== chosen && d !== not && (d.mood !== "wild" || !not) && !d.el.classList.contains("hid")).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
  function fx(text, x, y, n = 1) {
    if (petStill()) return;
    for (let i = 0; i < n; i++) {
      const el = h("span", { class: "pk-fx", "aria-hidden": "true", style: { left: `${x + rnd(-14, 14) * (n > 1)}px`, top: `${y}px` } }, text);
      world.append(el);
      el.animate([{ opacity: 0, transform: "scale(.5)" }, { opacity: 1, transform: "translateY(-10px)", offset: 0.25 }, { opacity: 0, transform: `translate(${rnd(-10, 10)}px, -46px)` }],
        { duration: 1700, delay: i * 260, easing: "ease-out", fill: "backwards" }).finished.catch(() => {}).then(() => el.remove());
    }
  }
  // brinquedo na boca: anda junto e troca de lado quando ele vira
  function hold(d, html, w) {
    const node = h("span", { class: "pk-grip", html, style: { width: `${w}px` } });
    d.grip = () => { const [mx, my] = petSpots(d.art).mouth; Object.assign(node.style, { left: `${(d.right ? 1 - mx : mx) * DOG}px`, top: `${my * DOG + 3}px` }); };
    const off = stick(d, node, "grip");
    d.grip();
    return () => { d.grip = null; off(); };
  }
  // pulo (no lugar, ou até outro ponto)
  function hop(d, high, x = d.x, y = d.y) {
    const m = d.right ? " scaleX(-1)" : "";
    d.turn.animate([{ transform: `none${m}`.replace("none ", "") }, { transform: `translateY(4px)${m}`, offset: 0.16 }, { transform: `translateY(${-high}px)${m}`, offset: 0.55 }, { transform: `translateY(0px)${m}` }], { duration: 560, easing: "ease-in-out" });
    if (x === d.x && y === d.y) return;
    const from = at(d.x, d.y);
    put(d, x, y);
    all(d).forEach((e) => e.animate([{ transform: from }, { transform: from, offset: 0.16 }, { transform: at(x, y) }], { duration: 560 })); // o balão vai junto
  }
  const pull = (d, k, win) => k.map((v, i) => ({ transform: `translateX(${v * win}px)${d.right ? " scaleX(-1)" : ""} rotate(${i % 2 ? -5 : 3}deg)` }));
  const love = (d, n = 3) => fx(pick(["💗", "💕", "❤️"]), d.x - 8, d.y - DOG * size(d.y) * 0.95, n);
  // a bolinha sai de (x, y) e quica até (nx, ny)
  function roll(x, y, nx, ny, lift = 46) {
    setBall(nx, ny);
    const dx = x - nx, dy = y - ny, turn = nx > x ? 1 : -1, ms = 500 + Math.hypot(dx, dy) * 2.2;
    const f = [0, 0.15, 0.3, 0.42, 0.54, 0.64, 0.74, 0.88, 1].map((t, i) => ({ offset: t, transform: `translate(${dx * (1 - t)}px, ${dy * (1 - t) - [0, 0.8, 1, 0.7, 0, 0.35, 0, 0.08, 0][i] * lift}px) rotate(${turn * 540 * t}deg)` }));
    return ball.animate(f, { duration: ms, easing: "cubic-bezier(.2, .6, .4, 1)" }).finished.catch(() => {});
  }
  const ballSpot = (x, way) => { for (let i = 0; i < 24; i++) { const nx = x + way * rnd(120, 300) * (i > 10 ? -1 : 1), ny = ball.y + rnd(-70, 70); if (clear(nx, ny)) return [nx, ny]; } return [600, 520]; };

  // ---------------------------------------------------------- o que eles fazem
  async function settle(go, d, p = pick(SEATS)) { // anda um passinho, senta ou deita
    const x = d.x + (d.right ? 1 : -1) * rnd(22, 46);
    const [nx, ny] = !free(d.x, d.y, d) ? somewhere(d, 220) : clear(x, d.y) && free(x, d.y, d) ? [x, d.y] : [d.x, d.y]; // ninguém deita em cima do outro
    await go.walk(d, nx, ny, 56);
    pose(d, p);
    await go.wait(900);
  }
  async function chase(go, d) { // corre, empurra a bolinha com o focinho, corre de novo e cansa
    const times = 1 + (Math.random() < 0.6);
    for (let n = 0; n <= times; n++) {
      const way = ball.x > d.x ? 1 : -1;
      await go.walk(d, ball.x - way * 40, ball.y + 2, 165);
      face(d, way > 0);
      if (n === times) break;
      const bx = ball.x, by = ball.y, to = ballSpot(bx, way);
      petReact("sniff", d.turn);
      await go.wait(260);
      roll(bx, by, ...to, 26);
      await go.wait(380);
    }
    petReact("happy", d.turn);
    await go.wait(1300);
    await settle(go, d, "lie");
  }
  async function meet(go, d, mate) {
    const left = d.x < mate.x;
    let x = (d.x + mate.x) / 2, y = (d.y + mate.y) / 2;
    if (!clear(x - 46, y) || !clear(x + 46, y)) [x, y] = somewhere(null);
    await Promise.all([go.walk(d, x + (left ? -46 : 46), y), go.walk(mate, x + (left ? 46 : -46), y)]);
    face(d, left); face(mate, !left);
    petReact("sniff", d.turn);
    await go.wait(900);
    petReact("sniff", mate.turn);
    await go.wait(1300);
    const r = Math.random();
    if (r < 0.4) { // gostaram um do outro
      love(d); love(mate);
      say(pick([d, mate]), line(["love"]), 2200);
      petReact("happy", d.turn); petReact("happy", mate.turn);
      await go.wait(1500);
      pose(d, "lie"); pose(mate, "lie");
      await go.wait(1000);
    } else if (r < 0.7) { // um rola no chão, o outro entra na brincadeira
      petReact("happy", mate.turn);
      await Promise.all([go.act(d, "roll"), (async () => { await go.wait(1600); await go.act(mate, "roll"); })()]);
    } else { // pega-pega
      const [tx, ty] = somewhere(d);
      await Promise.all([go.walk(d, tx, ty, 150), (async () => { await go.wait(350); await go.walk(mate, tx + (tx > mate.x ? -80 : 80), ty + 2, 150); })()]);
      petReact("happy", d.turn);
      await go.wait(1200);
      await Promise.all([settle(go, d, "sit"), settle(go, mate, "lie")]);
    }
  }
  const shake = (t) => t.el?.animate([{ transform: "none" }, { transform: "rotate(-3deg) scale(1.04, .97)" }, { transform: "rotate(3deg)" }, { transform: "rotate(-2deg)" }, { transform: "none" }], { duration: 460, iterations: 2 });
  async function hideIn(go, d, t) { // entra na moita e sai do outro lado
    const way = d.x < t.x ? 1 : -1;
    await go.walk(d, t.x - way * 62, t.y - 5);
    await go.walk(d, t.x, t.y - 5, 60);
    shake(t);
    d.el.style.zIndex = Math.round(t.y - 6);
    pose(d, "lie");
    d.el.classList.add("hid");
    try { await go.wait(1600); shake(t); await go.wait(rnd(1200, 3200)); shake(t); } finally { d.el.classList.remove("hid"); }
    const out = [t.x + way * 84, t.y + 16];
    await go.walk(d, ...(clear(...out) ? out : [t.x - way * 70, t.y + 10]), 150);
    fx("🍃", d.x - 8, d.y - 90, 3);
    petReact("happy", d.turn);
    await go.wait(1300);
  }
  async function nap(go, d) { // o sofá
    if ([...dogs.values()].some((o) => o !== d && Math.abs(o.x - 600) < 130 && o.y < 350)) { await settle(go, d); return; }
    const x = 600 + pick([-54, 54]);
    await go.walk(d, x, 376);
    const up = (a, b) => all(d).forEach((e) => e.animate([{ transform: at(x, a) }, { transform: at(x, Math.min(a, b) - 28), offset: 0.6 }, { transform: at(x, b) }], { duration: 420, easing: "ease-out" }));
    up(376, 318);
    put(d, x, 318);
    d.el.style.zIndex = 336;
    await go.wait(500);
    pose(d, "lie");
    await go.wait(rnd(9000, 18000));
    pose(d, "");
    await go.wait(700);
    up(318, 378);
    put(d, x, 378);
    await go.wait(500);
  }
  async function drink(go, d) {
    // o lugar livre mais perto na beira
    const { x, y, rx, ry } = scene.pond, edge = Array.from({ length: 24 }, (_, i) => [x + Math.cos((i * Math.PI) / 12) * (rx + 34), y + Math.sin((i * Math.PI) / 12) * (ry + 24)])
      .filter(([a, b]) => Math.abs(a - x) > 50 && clear(a, b) && free(a, b, d)).sort((a, b) => Math.hypot(a[0] - d.x, a[1] - d.y) - Math.hypot(b[0] - d.x, b[1] - d.y))[0];
    if (!edge) { await go.walk(d, ...somewhere(d)); return; }
    const way = edge[0] < x ? 1 : -1;
    await go.walk(d, ...edge);
    face(d, way > 0);
    for (let i = 0; i < 3; i++) { petReact("sniff", d.turn); fx("💧", edge[0] + way * 44, edge[1] - 18); await go.wait(1400); }
  }
  function rustle(el) {
    const t = scene.things.find((o) => o.el === el), inside = [...dogs.values()].find((d) => d.el.classList.contains("hid") && Math.abs(d.x - t.x) < 40);
    shake(t);
    if (inside) { say(inside, "Ei! Ocupado!", 2200); return; }
    const d = near(t.x, t.y);
    if (d) run([d], (go) => hideIn(go, d, t));
  }
  const MESS = '<svg class="pk-art" aria-hidden="true"><path d="M-40 0C-44 -10 -20 -13 -8 -10C6 -16 34 -12 38 -3C48 2 30 11 14 8C0 14 -34 11 -40 0Z" fill="#7a4a28"/><path d="M-26 -2q10-5 22-4" stroke="#b98a5f" stroke-width="3" fill="none" stroke-linecap="round"/><g transform="translate(20 -6) rotate(78)"><path d="M-8 -16H8V0Q0 4 -8 0Z" fill="#fff" stroke="#54291a" stroke-width="2.4"/><path d="M8 -12c8 0 8 9 0 9" fill="none" stroke="#54291a" stroke-width="2.4"/></g></svg>';
  function spill() { // o café cai: alguém vem ver
    let x = 0, y = 0;
    for (let i = 0; i < 30 && !(clear(x, y) && clear(x - 66, y + 14)); i++) { x = rnd(700, 1000); y = rnd(390, 470); }
    const s = h("span", { class: "pk-prop pk-spill", style: { left: `${x}px`, top: `${y}px`, zIndex: 5 }, html: MESS });
    world.querySelector(".pk-spill")?.remove();
    world.append(s);
    if (!petStill()) s.animate([{ opacity: 0, transform: "scale(.3)" }, { opacity: 1, transform: "scale(1)" }], { duration: 300, easing: "ease-out" });
    setTimeout(() => s.remove(), 16000);
    const d = near(x, y);
    if (d) run([d], async (go) => {
      await go.walk(d, x - 66, y + 14, 130);
      face(d, true);
      petReact("sniff", d.turn);
      await go.wait(1400);
      say(d, pick(["Não fui eu!", "Prefiro ossinho", "Eu limpo!", "Já tava assim", "Ops…"]));
      await go.wait(2600);
      await settle(go, d);
    });
  }
  function kick(x = null, y = null) { // clicar na bolinha ou no chão: ela voa e o mais perto corre
    if (petStill()) return;
    const from = [ball.x, ball.y], to = x == null ? ballSpot(ball.x, pick([-1, 1])) : [x, y];
    roll(...from, ...to, 70);
    const d = near(...to);
    if (d) run([d], async (go) => { await go.wait(350); await chase(go, d); });
  }

  function live(d, idle) {
    if (d.pose) { // estava sentado ou deitado: levanta, ou continua mais um pouco
      if (Math.random() < 0.55) { d.until = performance.now() + rnd(14000, 40000); return; }
      if (d.pose === "sit" && Math.random() < 0.35) { run([d], async (go) => { pose(d, "lie"); await go.wait(900); }, [12000, 30000]); return; }
    }
    const mates = idle.filter((o) => o !== d && o.mood !== "wild").sort((a, b) => Math.hypot(a.x - d.x, a.y - d.y) - Math.hypot(b.x - d.x, b.y - d.y));
    const park = place === "park", bushes = scene.things.filter((t) => t.kind === "bush"), lazy = /m-sleepy|calm|sad/.test(d.mood) ? 1.5 : 1, eager = /m-play|m-fire/.test(d.mood) ? 1.8 : 1;
    const many = [["walk", 12], ["pose", 34 * lazy], ["ball", 8 * eager], ["meet", mates.length && d.mood !== "wild" ? 9 : 0], ["act", 24], [park ? "bush" : "sofa", 4], ["toy", toys.busy() ? 0 : 9 * eager], ["drink", park ? 4 : 0]];
    let left = Math.random() * many.reduce((s, [, n]) => s + n, 0);
    const what = many.find(([, n]) => (left -= n) < 0)?.[0] || "walk";
    if (what === "meet") run([d, mates[0]], (go) => meet(go, d, mates[0]), [10000, 24000]);
    else if (what === "ball" && ![...dogs.values()].some((o) => o.ball)) { d.ball = true; run([d], (go) => chase(go, d), [12000, 28000]).finally(() => { d.ball = false; }); }
    else if (what === "bush" && bushes.length) { const t = pick(bushes); if (![...dogs.values()].some((o) => o.el.classList.contains("hid"))) run([d], (go) => hideIn(go, d, t)); }
    else if (what === "toy") toys.play(toys.any());
    else if (what === "sofa") run([d], (go) => nap(go, d));
    else if (what === "drink") run([d], (go) => drink(go, d));
    else if (what === "act") run([d], async (go) => { if (d.pose) { pose(d, ""); await go.wait(700); } const own = moodAct(d.art); await go.act(d, /^(lick|scratch|fly|roll|stretch|sniff)$/.test(own) ? own : pick(["scratch", "scratch", "lick", "fly", "fly", "roll", ...(park ? ["dig", "dig"] : []), "stretch", "sniff"])); });
    else if (what === "pose") run([d], (go) => settle(go, d), [12000, 32000]);
    else run([d], async (go) => { await go.walk(d, ...somewhere(d)); if (Math.random() < 0.85) await settle(go, d); }, [8000, 24000]);
  }

  // ---------------------------------------------------------- mexer com um cachorro: ele responde conforme o humor
  const feed = new Map(); // ossinhos que o bravo já ganhou
  const growl = (d) => run([d], async (go) => {
    if (d.pose) { pose(d, ""); await go.wait(600); }
    say(d, pick(["GRRR!", "AU! AU!", "Tira a mão!", "Só com ossinho", "Rrrrr…"]), 2600);
    if (!petStill()) d.art.animate([{ transform: "none" }, { transform: "translateY(3px) scale(.95)", offset: 0.25 }, { transform: "translateY(4px) scale(1.14)", offset: 0.5 }, { transform: "none" }], { duration: 620 });
    await go.wait(3200);
  }, [2500, 6000]);
  function caress(d) {
    if (!d.awake) { love(d, 2); say(d, "Zzz… ♥", 2400); return; }
    if (d.mood === "wild") { growl(d); return; }
    run([d], async (go) => {
      const s = size(d.y), [mx, my] = petSpots(d.art).top, x = d.x + ((d.right ? 1 - mx : mx) - 0.5) * DOG * s, y = d.y - DOG * s * (1 - my);
      if (!petStill()) {
        const hand = h("span", { class: "pk-fx pk-hand", "aria-hidden": "true", style: { left: `${x - 12}px`, top: `${y - 16}px` } }, "🤚");
        world.append(hand);
        hand.animate([{ transform: "translateX(-10px) rotate(-12deg)" }, { transform: "translateX(12px) rotate(10deg)" }], { duration: 320, iterations: 6, direction: "alternate", easing: "ease-in-out" }).finished.catch(() => {}).then(() => hand.remove());
      }
      petReact("love", d.turn);
      love(d, d.mood === "m-cuddle" ? 6 : 3);
      say(d, reply(d.mood), 3000);
      const was = d.mood;
      content(d, "love");
      await go.wait(2000);
      if (/sad|m-anx|m-sleepy|calm|cuddle/.test(was)) { pose(d, "lie"); await go.wait(900); } else if (was === "m-play") await chase(go, d);
      else { petReact("happy", d.turn); await go.wait(1400); }
    }, [5000, 12000]);
  }
  function toss(d, id) { // ossinho ou brinquedo, jogado da frente da cena
    if (!d.awake) { say(d, "Zzz…", 1800); return; }
    const treat = id === "treat";
    if (d.mood === "wild" && !treat) { growl(d); return; }
    let x = 0, y = 0;
    for (let i = 0; i < 20 && !clear(x, y); i++) { x = d.x + pick([-1, 1]) * rnd(90, 210); y = d.y + rnd(-30, 50); }
    if (!clear(x, y)) [x, y] = [d.x + 60, d.y + 4];
    const el = h("span", { class: "pk-toy", html: toyMini(id), style: { left: `${x - 14}px`, top: `${y - 26}px`, zIndex: Math.round(y) + 1 } });
    world.append(el);
    const sx = W / 2 - x, sy = H - y;
    if (!petStill()) el.animate([{ transform: `translate(${sx}px, ${sy}px) scale(1.8)` }, { transform: `translate(${sx / 2}px, ${sy / 2 - 120}px) scale(1.4) rotate(300deg)`, offset: 0.5 }, { transform: "translate(0px, 0px) rotate(640deg)", offset: 0.85 },
      { transform: "translate(0px, -8px) rotate(680deg)", offset: 0.92 }, { transform: "translate(0px, 0px) rotate(720deg)" }], { duration: 900, easing: "linear" });
    run([d], async (go) => {
      try {
        await go.wait(500);
        const way = x > d.x ? 1 : -1;
        await go.walk(d, x - way * 36, y, 170);
        face(d, way > 0);
        petReact("sniff", d.turn);
        await go.wait(700);
        if (treat) {
          el.remove();
          const n = (feed.get(d.id) || 0) + 1;
          feed.set(d.id, n);
          if (d.mood === "wild" && n < 2) { say(d, "Hmm… mais um?", 3000); await go.wait(1500); return; }
          if (d.mood === "wild") { // dois ossinhos e fazem as pazes (vale na visita também)
            befriend(d.p, d.d, d.n);
            feel(d, "glad"); love(d, 5); say(d, "Você é legal!", 3200);
          } else { love(d, 2); say(d, content(d, "treat") ? "Era isso que eu queria!" : pick(["Nham!", "Crec crec…", "Mais um?", "Delícia!"]), 2400); }
        } else { content(d, id); say(d, line(["ball"]), 2400); }
        petReact("happy", d.turn);
        await go.wait(1500);
        if (!treat) { el.style.opacity = 0; await settle(go, d, "lie"); }
      } finally { el.remove(); }
    }, [5000, 12000]);
  }
  async function call(d, btn) {
    const p = d.p;
    if (!p.online) { say(d, `${p.nick} já saiu`, 3600); return; }
    btn.disabled = true;
    const res = await sendFun(p.id, "call", { ref: place });
    if (!res) { btn.disabled = false; return; }
    if (d.awake) run([d], async (go) => { if (d.pose) { pose(d, ""); await go.wait(600); } petReact("happy", d.turn); await go.wait(2500); });
    say(d, res.old ? `${p.nick} vê quando atualizar` : `AU! ${p.nick}, vem!`, 4200);
  }
  function show(d) {
    if (chosen && chosen !== d) hide();
    d.untip?.();
    chosen = d;
    dogs.forEach((o) => o.el.classList.toggle("on", o === d));
    const resting = d.el.classList.contains("hid") || d.y < 340 && place === "office"; // na moita ou no sofá: não atrapalha
    if (d.moves && !resting) run([d], async (go) => { if (d.mood !== "wild") petReact(d.pose ? "tilt" : "happy", d.turn); await go.wait(1300); });
    card.hidden = false;
    fill(d);
  }
  function fill(d) {
    const own = (Array.isArray(d.p.pet?.toys) ? d.p.pet.toys : []).map((t) => t.id).filter((t) => toyMini(t));
    const b = (label, title, fn, cls = "") => h("button", { type: "button", class: `btn small ${cls}`, title, onclick: (e) => fn(e.currentTarget) }, label);
    card.setAttribute("aria-label", nameOf(d));
    card.classList.toggle("up", d.y > 430);
    card.replaceChildren(
      h("div", {}, h("b", {}, nameOf(d)), h("small", { class: "muted" }, `${d.p.me ? "É seu" : `De ${d.p.nick}`} · ${moodText(d.mood, d.d.gender)} · Nível ${d.p.pet?.level || 1}`)),
      h("span", { class: "pk-acts" },
        b("🤚 Carinho", "Fazer carinho", () => caress(d)), b("🦴 Ossinho", "Dar um ossinho (não gasta os seus)", () => toss(d, "treat")), b("🎾 Brinquedo", "Jogar um brinquedo", () => toss(d, pick(own.length ? own : ["ball"]))),
        place === "park" && isXmas() ? b("❄️ Neve", "Jogar uma bola de neve (é só brincadeira, ninguém recebe aviso)", () => toys.snowAt(d)) : null,
        d.p.me ? null : b("📣 Chamar", `Chamar ${d.p.nick} para cá (recebe um aviso)`, (e) => call(d, e)),
        b(d.p.me ? "🏠 Casinha" : `🏠 Visitar ${d.p.nick}`, d.p.me ? "Abrir a sua casinha" : `Abrir a casinha de ${d.p.nick}`, () => visit(d.p), "primary")),
      h("button", { type: "button", class: "icon-btn", "aria-label": "Fechar", onclick: hide }, "✕"));
  }

  // ---------------------------------------------------------- no ar
  toys = parkToys({ world, W, H, DOG, size, run, near, say, fx, face, pose, settle, clear, free, somewhere, hold, hop, pull, kick, place: () => place });
  view.append(toys.bar);
  document.body.append(wrap);
  open = close;
  document.addEventListener("keydown", esc);
  fit.observe(view);
  drawPlace();
  drawDogs();
  box.focus();
  if (alone) {
    card.replaceChildren(h("small", {}, "Quando você entrar em uma equipe (Ranking), os cachorros dos colegas aparecem aqui."), h("button", { type: "button", class: "icon-btn", "aria-label": "Fechar", onclick: hide }, "✕"));
    card.hidden = false;
  }
  // clicar no chão joga a bolinha ali; no lago, espirra água
  world.addEventListener("click", (e) => {
    if (chosen) { hide(); return; }
    const s = world.getBoundingClientRect(), k = s.width / W, x = (e.clientX - s.left) / k, y = (e.clientY - s.top) / k;
    if (inPond(x, y)) { fx("💦", x - 10, y - 16, 2); const d = near(x, y); if (d) run([d], (go) => drink(go, d)); } else if (clear(x, y)) kick(x, y);
  });
  petLight(world);
  onClock(world, () => {
    if (petStill()) return 4000;
    const t = performance.now(), list = [...dogs.values()], idle = list.filter((d) => d.moves && !d.busy && d !== chosen && d.until < t);
    if (idle.length && list.filter((d) => d.busy).length < AT_ONCE) live(pick(idle), idle);
    if (t > talk) {
      const can = list.filter((d) => d.awake && !d.hush && d !== chosen && !d.el.classList.contains("hid") && !d.el.matches(":hover"));
      talk = t + rnd(6000, 12000);
      if (can.length) {
        const d = pick(can), mate = list.find((o) => o !== d && o.awake && o.d.name && Math.hypot(o.x - d.x, o.y - d.y) < 170);
        const r = Math.random(), tell = d.p.jokes && d.mood !== "wild";
        if (tell && r < 0.5) say(d, petJoke(d.p.nick), 6000); // piada inteira com o dono
        else say(d, mate && r < 0.64 ? line(["mate"], mate.d.name) : tell && r < 0.72 ? line(["owner"], d.p.nick) : d.mood !== "wild" && r < 0.86 ? want(d.mood) : line(["any", place, ...(night ? ["night"] : [])]), 3400);
      }
    }
    return 700;
  }, 900);
  // alguém abriu ou fechou o Track, trocou de roupa ou mudou a casinha
  const same = () => JSON.stringify(people.map((p) => [p.id, p.online, p.pet, p.jokes])), homes = () => people.map((p) => p.id + homeLook(p)).join();
  let key = same(), homeKey = homes();
  onClock(world, () => {
    load().then((l) => {
      if (!wrap.isConnected) return;
      people = l;
      const k = same(), hk = homes();
      if (k === key) return;
      key = k;
      if (hk !== homeKey) { homeKey = hk; drawPlace(true); }
      drawDogs();
    }).catch(() => {});
    return 15000;
  }, 15000);
}

// a equipe pelo Ranking; fora dela, só os meus
async function load() {
  const r = await api("GET", "/api/team/ranking?period=week&metric=xp");
  const pet = S.progress?.pet || {};
  if (!r.people?.length) return [{ id: "eu", me: true, nick: pet.name || "Você", online: true, jokes: false, pet: { ...pet, level: S.progress?.level?.level || 1 } }];
  return r.people.map((p) => (p.me ? { ...p, online: true } : p)).sort((a, b) => a.nick.localeCompare(b.nick));
}
