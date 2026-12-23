// Track · brincar com o mascote na casinha: jogar o ossinho (ele come), jogar os brinquedos
// comprados (ele busca e traz de volta), arrastar e arremessar o brinquedo com o mouse e fazer
// carinho (arrastar o mouse em cima dele com o botão apertado, ou o botão "Carinho").
// Só visual: não dá XP nem ossinhos (para não virar fazenda de pontos).
import { gen, h } from "./core.js";
import { mascot, petReact, petUp, toyMini, petSpots } from "./mascot.js";

const SIZE = 34; // tamanho do brinquedo solto (px)
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const done = (a) => a.finished.catch(() => {}); // janela fechada no meio: a animação é cancelada

// como cada brinquedo voa e o que ele faz quando chega
const TOYS = {
  treat: { name: "Ossinho", eat: true, lines: ["Nham! 😋", "Crec crec, que delícia! 🦴", "Mais um? 🥺", "Pegou no ar! 🦴✨"] },
  ball: { bounce: 3, spin: 720, lines: ["Peguei! De novo, de novo! 🎾", "Joga mais longe! 💨", "Bolinha é vida! 🎾"] },
  bone: { spin: 540, lines: ["Meu osso! 🦴", "Achei! Vou esconder na casinha 😏", "Esse osso é meu! 😤🦴"] },
  bottle: { bounce: 1, spin: 900, shake: true, sound: "crec crec!", lines: ["Crec crec crec! 🍾", "O barulho mais legal do mundo! 🍾", "Não devolvo! 😆🍾"] },
  frisbee: { high: 1.6, spin: 1080, lines: ["Pegou no ar! 🥏", "Voou longe, hein! 🥏", "Mais uma! 🥏"] },
  coffee: { sniff: true, lines: ["Café? Isso é pra você, não pra mim ☕😅", "Cheirinho bom… mas prefiro ossinho ☕"] },
  thor_hammer: { spin: 1440, high: 1.5, boom: true, lines: ["Eu sou digno! ⚡🔨", "Pelo poder do trovão! ⚡", "Martelo de volta para o dono! 🔨", "Trovejou aqui! 🌩️"] },
  pumpkin: { roll: true, lines: ["Abóbora rolando! 🎃", "Bu! 🎃"] },
};

const MEALS = {
  food: { sound: ["nham!", "crec crec", "nham nham!"], lines: ["Barriga cheia! 😋", "Raspei o pote! 🥣", "Que ração boa! Tem mais? 🥺", "Nada como um lanchinho 😋"] },
  water: { sound: ["glub!", "glub glub", "slurp!"], lines: ["Que água fresquinha! 💧", "Matei a sede! 💧", "Beba água você também! 💧", "Molhei o focinho todo 😅💧"] },
};

// `dogs()` = quem está solto na cena agora ({ el, pet }); `owner()` = nível e brinquedos (de todos).
// Cada jogada escolhe um: o mais perto de onde o brinquedo cai, ou um de cada vez.
export function petPlay({ scene, dogs, owner, say, asleep, still, toShop, guard, after, more }) {
  let dog = null, cur = null, turn = 0; // com quem é a brincadeira agora
  const pet = () => (cur ? { ...cur.pet, level: owner().level } : owner());
  const use = (st) => { cur = st; dog = st.el; };
  let toy = null; // { id, el } brinquedo solto na cena
  let busy = false;
  const who = () => pet().name || gen(pet(), "Ele", "Ela");
  const others = (kind) => dogs().filter((st) => st !== cur).forEach((st, i) => setTimeout(() => petReact(kind, st.el), 200 + i * 160));
  const line = (conf) => { const t = pick(conf.lines || ["Au au! 🐶"]); return gen(pet(), t, t.replace("sou digno", "sou digna")); };

  // ---------------------------------------------------------- posições (relativas à cena)
  const box = () => scene.getBoundingClientRect();
  const dogBox = () => { const s = box(), d = dog.getBoundingClientRect(); return { x: d.left - s.left, y: d.top - s.top, w: d.width, h: d.height }; };
  const floor = () => scene.clientHeight - SIZE - 2;
  const clampX = (x) => Math.max(2, Math.min(scene.clientWidth - SIZE - 2, x));
  const at = (el, x, y) => { el.style.left = `${x}px`; el.style.top = `${y}px`; };
  const pos = (el) => ({ x: parseFloat(el.style.left) || 0, y: parseFloat(el.style.top) || 0 });

  function fx(text, x, y, word) {
    const el = h("span", { class: "ph-fx" + (word ? " word" : "") }, text);
    at(el, x, y);
    scene.append(el);
    const a = el.animate([{ opacity: 0, transform: "translateY(4px) scale(.6)" }, { opacity: 1, transform: "translateY(-6px) scale(1.1)", offset: 0.25 },
      { opacity: 0, transform: "translateY(-34px) scale(.9)" }], { duration: 1300, easing: "ease-out" });
    a.onfinish = () => el.remove();
    return el;
  }
  function hearts(n = 4) {
    const d = dogBox();
    for (let i = 0; i < n; i++) setTimeout(() => fx(pick(["💗", "💕", "💖", "❤️"]), d.x + d.w * (0.3 + Math.random() * 0.4), d.y + d.h * 0.18), i * 180);
  }

  function setToy(id) {
    if (toy?.id !== id) {
      toy?.el.remove();
      const el = h("button", { type: "button", class: "ph-toy", html: toyMini(id),
        title: "Arraste e solte, ou arremesse", "aria-label": `${TOYS[id]?.name || "Brinquedo"}: jogar de novo` });
      el.addEventListener("pointerdown", (e) => grab(e, el));
      el.addEventListener("click", (e) => { e.stopPropagation(); if (!el.dataset.moved) throwToy(id); delete el.dataset.moved; });
      scene.append(el);
      toy = { id, el };
    }
    return toy;
  }
  const clearToy = () => { toy?.el.remove(); toy = null; };

  // voo em parábola de (x0,y0) até (x1, chão), com quiques e giro
  async function fly(el, x0, y0, x1, conf, lift = 70) {
    const y1 = floor(), N = 14, H = lift * (conf.high || 1), frames = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const y = y0 + (y1 - y0) * t - 4 * H * t * (1 - t);
      frames.push({ left: `${x0 + (x1 - x0) * t}px`, top: `${Math.max(-10, y)}px`, transform: `rotate(${(conf.spin || 360) * t}deg)` });
    }
    let a = el.animate(frames, { duration: 650 + Math.abs(x1 - x0) * 1.2, easing: "linear" });
    await done(a);
    at(el, x1, y1);
    el.style.transform = `rotate(${(conf.spin || 360) % 360}deg)`;
    if (conf.boom) { // martelo: cai com trovão e a cena treme
      fx("⚡ KABUM!", Math.max(4, Math.min(scene.clientWidth - 96, x1 - 24)), y1 - 30, true);
      scene.append(Object.assign(h("i", { class: "ph-flash" }), { onanimationend() { this.remove(); } }));
      scene.animate([{ transform: "none" }, { transform: "translate(-4px, 2px)" }, { transform: "translate(4px, -2px)" }, { transform: "translate(-2px, 1px)" }, { transform: "none" }], { duration: 320 });
    }
    let hgt = 22, dx = x1 > x0 ? 10 : -10, x = x1;
    for (let b = 0; b < (conf.bounce || 0); b++) {
      const nx = clampX(x + dx);
      a = el.animate([{ left: `${x}px`, top: `${y1}px` }, { left: `${(x + nx) / 2}px`, top: `${y1 - hgt}px` }, { left: `${nx}px`, top: `${y1}px` }],
        { duration: 160 + hgt * 6, easing: "ease-in-out" });
      await done(a);
      at(el, nx, y1); x = nx; hgt *= 0.5; dx *= 0.6;
    }
    if (conf.roll) {
      const nx = clampX(x - 30);
      a = el.animate([{ left: `${x}px`, transform: "rotate(0)" }, { left: `${nx}px`, transform: "rotate(-200deg)" }], { duration: 700, easing: "ease-out" });
      await done(a);
      at(el, nx, y1); el.style.transform = "rotate(-200deg)";
    }
  }

  // ---------------------------------------------------------- ele corre até o brinquedo e volta
  // O cachorro "de verdade" fica parado com o cenário (classe away esconde só ele); quem corre é
  // uma cópia sem cenário, como na entrada da casinha.
  function runner(way) {
    const p = pet();
    const el = mascot(p.level, 190, "pup-walk", { outfit: { ...p.outfit, bg: "none", toy: "none" }, look: p.look,
      breed: p.breed, color: p.color, extra: p.extra, gender: p.gender, way });
    dog.querySelector(".mascot.live")?.classList.add("away");
    dog.append(el);
    el.querySelector(".p-tail")?.animate([{ transform: "rotate(-16deg)" }, { transform: "rotate(12deg)" }], { duration: 340, iterations: Infinity, direction: "alternate" });
    return el;
  }
  // volta virado para o lugar dele
  function turnBack(run) {
    const p = pet(), own = dog.querySelector(".mascot.away");
    if (own && run.querySelector(".pup")?.dataset.at !== own.querySelector(".pup")?.dataset.at) run.innerHTML = mascot(p.level, 190, "pup-walk", { outfit: { ...p.outfit, bg: "none", toy: "none" }, look: p.look, breed: p.breed, color: p.color, extra: p.extra, gender: p.gender }).innerHTML;
  }
  const hop = (el, dx0, dx1, ms) => el.animate([
    { transform: `translate(${dx0}px, 0)` }, { transform: `translate(${dx0 + (dx1 - dx0) * 0.25}px, -10px)`, offset: 0.2 },
    { transform: `translate(${dx0 + (dx1 - dx0) * 0.5}px, 0)`, offset: 0.45 }, { transform: `translate(${dx0 + (dx1 - dx0) * 0.75}px, -10px)`, offset: 0.7 },
    { transform: `translate(${dx1}px, 0)` }], { duration: ms, easing: "ease-in-out", fill: "forwards" });

  async function fetchToy() {
    const { id, el } = toy, conf = TOYS[id] || {};
    const d = dogBox(), p = pos(el);
    const mouth = (dx, el = run) => { const [mx, my] = petSpots(el).mouth; return { x: d.x + dx + d.w * mx - SIZE / 2, y: d.y + d.h * (my + 0.01) - SIZE / 2 }; };
    // até onde ele vai: o focinho em cima do brinquedo, sem sair demais da cena
    let run, dx = p.x + SIZE / 2 - (d.x + d.w / 2);
    dx = Math.max(-d.x - d.w * 0.3, Math.min(scene.clientWidth - d.x - d.w * 0.7, dx));
    run = runner(dx < 0 ? 1 : -1); // olha para onde corre
    const ms = Math.max(900, Math.abs(dx) * 6);
    await done(hop(run, 0, dx, ms));
    run.classList.add("halt"); // parou: as patas param junto
    if (conf.sniff) { // café: cheira e deixa lá
      run.classList.add("live", "sniff");
      fx("snif snif", mouth(dx).x - 10, mouth(dx).y - 18, true);
      await wait(1200);
      run.classList.remove("halt");
      await done(hop(run, dx, 0, ms));
      run.remove(); dog.querySelector(".mascot.live")?.classList.remove("away");
      petReact("tilt", dog);
      return conf;
    }
    const m = mouth(dx);
    let a = el.animate([{ left: `${p.x}px`, top: `${p.y}px` }, { left: `${m.x}px`, top: `${m.y}px` }], { duration: 220, easing: "ease-out", fill: "forwards" });
    await done(a);
    at(el, m.x, m.y); a.cancel(); el.style.transform = "rotate(0)";
    if (conf.eat) { // ossinho: come na hora
      fx("nham!", m.x - 6, m.y - 20, true);
      a = el.animate([{ transform: "scale(1)" }, { transform: "scale(.6) rotate(20deg)", offset: 0.4 }, { transform: "scale(0)" }], { duration: 500, fill: "forwards" });
      await done(a);
      clearToy();
    }
    // volta trazendo (o brinquedo acompanha o focinho)
    turnBack(run);
    if (toy) { const t = mouth(dx); m.x = t.x; m.y = t.y; }
    run.classList.remove("halt");
    const back = hop(run, dx, 0, ms);
    if (toy) {
      const m0 = mouth(0);
      a = el.animate([{ left: `${m.x}px`, top: `${m.y}px` }, { left: `${m0.x}px`, top: `${m0.y}px` }], { duration: ms, easing: "ease-in-out", fill: "forwards" });
    }
    await done(back);
    run.remove();
    dog.querySelector(".mascot.live")?.classList.remove("away");
    if (toy) {
      const m0 = mouth(0);
      at(el, m0.x, m0.y); a.cancel();
      if (conf.shake) { // garrafa: chacoalha fazendo barulho
        petReact("shake", dog);
        fx(conf.sound, m0.x - 10, m0.y - 22, true);
        await done(el.animate([{ transform: "rotate(-25deg)" }, { transform: "rotate(25deg)" }], { duration: 180, iterations: 6, direction: "alternate" }));
      }
      // solta no chão, na frente dele
      const fx0 = clampX(d.x + d.w * 0.18);
      a = el.animate([{ left: `${m0.x}px`, top: `${m0.y}px` }, { left: `${fx0}px`, top: `${floor()}px` }], { duration: 300, easing: "ease-in" });
      await done(a);
      at(el, fx0, floor());
    }
    petReact(conf.shake ? "proud" : "happy", dog);
    return conf;
  }

  // ---------------------------------------------------------- ações
  function cant() {
    if (busy) return true;
    if (!dogs().length) { say("Na casinha não dá para brincar. Clique nela para chamar de volta. 🏠"); return true; }
    return false;
  }

  async function throwToy(id, from) {
    if (cant()) return;
    const conf = TOYS[id] || {}, free = dogs(), many = free.length > 1;
    const far = (st) => { const b = st.el.getBoundingClientRect(); return Math.abs(b.left + b.width / 2 - box().left - from.land); };
    use(from ? free.reduce((a, b) => (far(b) < far(a) ? b : a)) : free[turn++ % free.length]);
    if (guard?.(id, cur)) return; // visita: o cachorro bravo não deixa
    if (asleep()) { say(`Shh… está dormindo. Conclua uma tarefa e ${gen(pet(), "ele", "ela")} acorda para brincar. 💤`); return; }
    if (still()) { say(line(conf)); petReact("happy", dog); after?.(id, cur); return; }
    busy = true;
    const z = dog.style.zIndex;
    try {
      dog.style.zIndex = 8; // quem corre passa na frente
      others("tilt");
      petUp(dog.querySelector(".mascot.live"));
      const { el } = setToy(id);
      const d = dogBox();
      // sai do lado direito, perto dele, e cai à esquerda (onde tem espaço)
      const start = from || { x: clampX(d.x + d.w * 0.75), y: d.y + d.h * 0.35 };
      at(el, start.x, start.y);
      const space = many ? scene.clientWidth - SIZE : Math.max(10, d.x + d.w * 0.15);
      const x1 = clampX(from?.land ?? (6 + Math.random() * Math.max(10, space - 10)));
      await fly(el, start.x, start.y, x1, conf, from?.lift);
      await wait(150);
      await fetchToy();
      say(line(conf));
      others("happy");
      after?.(id, cur);
    } finally { busy = false; if (dog) dog.style.zIndex = z; }
  }

  // quanto a cabeça desce para a boca chegar em `want` (frações do quadro, cabeça à esquerda). Mesmos giros de
  // `.dine` no CSS: cabeça -24° no pescoço e corpo -9° no pé de trás. Cada raça tem a boca numa altura.
  function bow(mx, my, want) {
    const turn = (x, y, cx, cy, deg) => { const a = (deg * Math.PI) / 180, X = x - cx, Y = y - cy; return [cx + X * Math.cos(a) - Y * Math.sin(a), cy + X * Math.sin(a) + Y * Math.cos(a)]; };
    const [hx, hy] = turn(mx, my, 0.5, 0.575, -24), low = turn(hx - 0.04, hy, 0.8, 0.92, -9)[1];
    const dip = Math.max(0, Math.min(0.42, (want - low) / Math.cos((9 * Math.PI) / 180)));
    return { dip, x: turn(hx - 0.04, hy + dip, 0.8, 0.92, -9)[0] };
  }

  // clicou no pote: ele vai até lá, abaixa a cabeça, come (ou bebe) e volta
  async function dine(kind, pot) {
    if (cant()) return;
    const free = dogs(), conf = MEALS[kind];
    use(free[turn++ % free.length]);
    if (guard?.(kind, cur)) return;
    if (asleep()) { say(`Shh… está dormindo. Quando acordar, ${gen(pet(), "ele", "ela")} come. 💤`); return; }
    if (still()) { say(line(conf)); petReact("happy", dog); after?.(kind, cur); return; }
    busy = true;
    const z = dog.style.zIndex;
    let run;
    try {
      dog.style.zIndex = 8; // na frente dos outros, atrás do pote
      petUp(dog.querySelector(".mascot.live"));
      const d = dogBox();
      // chega de frente para o pote: o focinho fica em cima dele
      const dy = Math.max(-4, pot.bottom - (d.y + d.h) - 2), want = (pot.top - d.y - dy) / d.h;
      const reach = (way) => {
        run?.remove();
        run = runner(way);
        const [mx, my] = petSpots(run).mouth, b = bow(way < 0 ? 1 - mx : mx, my, want);
        run.style.setProperty("--dip", `${b.dip * 100}%`);
        run.classList.toggle("other", way < 0);
        return pot.x - (d.x + d.w * (way < 0 ? 1 - b.x : b.x));
      };
      let dx = reach(1);
      if (dx > 0) { const left = dx; dx = reach(-1); if (dx < 0 && left < -dx) dx = reach(1); }
      const ms = Math.max(700, Math.hypot(dx, dy) * 7);
      const go = (from, to) => done(run.animate([{ translate: `${dx * from}px ${dy * from}px` }, { translate: `${dx * to}px ${dy * to}px` }], { duration: ms, easing: "ease-in-out", fill: "forwards" }));
      await go(0, 1);
      run.classList.add("halt", "dine");
      await wait(450);
      for (let i = 0; i < 3; i++) { fx(conf.sound[i % conf.sound.length], Math.max(4, pot.x - 26 + (i - 1) * 18), pot.top - d.h * 0.5, true).style.zIndex = 12; await wait(850); }
      run.classList.remove("dine");
      await wait(300);
      turnBack(run);
      run.classList.remove("halt");
      await go(1, 0);
      say(line(conf));
    } finally {
      run?.remove();
      dog.querySelector(".mascot.live")?.classList.remove("away");
      dog.style.zIndex = z;
      busy = false;
    }
    petReact("happy", dog);
    after?.(kind, cur);
  }

  // arrastar o brinquedo solto e soltar/arremessar
  function grab(e, el) {
    if (busy || !dogs().length || e.button) return;
    e.preventDefault(); e.stopPropagation();
    try { el.setPointerCapture(e.pointerId); } catch { /* sem captura: segue o mouse enquanto estiver em cima */ }
    el.classList.add("held");
    const s = box(), p0 = pos(el);
    const off = { x: e.clientX - s.left - p0.x, y: e.clientY - s.top - p0.y };
    const trail = [];
    let moved = false;
    const move = (ev) => {
      const x = clampX(ev.clientX - s.left - off.x), y = Math.max(-6, Math.min(floor(), ev.clientY - s.top - off.y));
      if (!moved && Math.hypot(x - p0.x, y - p0.y) > 4) moved = true;
      at(el, x, y);
      el.style.transform = "rotate(0)";
      trail.push({ x, y, t: performance.now() });
      if (trail.length > 6) trail.shift();
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.classList.remove("held");
      if (!moved) return; // clique simples: o click joga de novo
      el.dataset.moved = "1";
      const a = trail[0], b = trail[trail.length - 1];
      const dt = Math.max(16, (b?.t || 0) - (a?.t || 0));
      const vx = a ? (b.x - a.x) / dt : 0, vy = a ? (b.y - a.y) / dt : 0; // px/ms
      const p = pos(el);
      throwToy(toy.id, { x: p.x, y: p.y, land: p.x + vx * 260, lift: Math.max(10, -vy * 90) });
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  }

  // carinho: botão (a mãozinha passa na cabeça) ou esfregar o mouse em cima dele
  let lastLove = 0;
  function love(byHand, st) {
    if (cant()) return;
    const free = dogs();
    use(st || free[turn++ % free.length]);
    const now = performance.now();
    if (now - lastLove < 900) return;
    lastLove = now;
    if (guard?.("love", cur)) return;
    if (asleep()) { hearts(2); say(`${who()} sorri dormindo… 💤💕`); return; }
    petReact("love", dog);
    if (byHand) others("happy"); // os outros também querem
    hearts();
    after?.("love", cur);
    say(pick([`${who()} adorou o carinho! 🥰`, "Mais, mais! Atrás da orelha! 😍", "Que mão boa! 💕", "Isso que é chefe! 🐾💕"]));
    if (byHand && !still()) {
      const d = dogBox();
      const hand = h("span", { class: "ph-hand" }, "🤚");
      const [hx, hy] = petSpots(dog).top;
      at(hand, d.x + d.w * (hx - 0.14), d.y + d.h * (hy - 0.15));
      scene.append(hand);
      const a = hand.animate([{ transform: "translateX(-14px) rotate(-12deg)" }, { transform: "translateX(18px) rotate(10deg)" }],
        { duration: 300, iterations: 5, direction: "alternate", easing: "ease-in-out" });
      a.onfinish = () => hand.remove();
    }
  }
  function bind(st) {
    if (st.rubs) return;
    st.rubs = true;
    const el = st.el;
    let rub = null;
    el.addEventListener("pointerdown", (e) => { if (!e.button) rub = { x: e.clientX, dist: 0, used: false }; });
    el.addEventListener("pointermove", (e) => {
      if (!rub || !(e.buttons & 1)) return;
      rub.dist += Math.abs(e.clientX - rub.x); rub.x = e.clientX;
      if (rub.dist > 14) el.classList.add("rubbing");
      if (rub.dist > 110) { rub.dist = 0; rub.used = true; love(false, st); }
    });
    const end = () => { const was = rub; el.classList.remove("rubbing"); setTimeout(() => { if (rub === was) rub = null; }, 0); };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointerleave", end);
    // esfregou = não conta como clique (o clique faz ele reagir/falar)
    el.addEventListener("click", (e) => { if (rub?.used || el.classList.contains("rubbing")) e.stopImmediatePropagation(); }, true);
  }

  // ---------------------------------------------------------- barra "Brincar"
  const bar = h("div", { class: "ph-play", role: "group", "aria-label": "Brincar" });
  const tip = h("p", { class: "ph-play-tip" });
  function drawBar() {
    tip.textContent = "Dica: arraste o mouse em cima do cachorro para fazer carinho; o brinquedo no chão dá para pegar e arremessar. Clique no pote e ele vai comer.";
    const owned = owner().items.filter((i) => i.slot === "toy" && i.owned && TOYS[i.id]);
    const btn = (id, label, title, fn) => h("button", { type: "button", title, onclick: fn },
      id ? h("span", { class: "ic-toy", html: toyMini(id) }) : null, label);
    bar.replaceChildren(...[
      more ? null : h("span", { class: "lbl" }, "Brincar"), // na casinha o espaço é do botão Pose
      btn("treat", "Ossinho", "Jogar um ossinho", () => throwToy("treat")),
      h("button", { type: "button", title: "Fazer carinho (ou arraste o mouse em cima com o botão apertado)", onclick: () => love(true) }, "🤚 Carinho"),
      ...(more ? [more] : []),
      ...owned.map((i) => btn(i.id, i.name.replace(/ de (brinquedo|plástico)$/, ""), `Jogar: ${i.name}`, () => throwToy(i.id))),
      ...(owned.length || !toShop ? [] : [h("button", { type: "button", class: "ph-play-shop", title: "Bolinha, garrafa, frisbee…", onclick: toShop }, "+ brinquedos na loja")])].filter(Boolean));
  }
  drawBar();
  return { bind, dine, el: h("div", { class: "ph-play-wrap" }, bar, tip), redraw: drawBar, busy: () => busy };
}
