// Track · brinquedos do Parque e do Escritório: a barrinha embaixo da cena escolhe, e os cachorros também brincam
// sozinhos. Cada brincadeira é um `run` de petpark.js, então para sozinha se alguém clicar num deles. Só visual.
import { h } from "./core.js";
import { petReact, toyMini } from "./mascot.js";
import { petStill } from "./petlife.js";
import { line } from "./petsay.js";
import { isXmas } from "./parkart.js";

const K = 'stroke="#54291a" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"';
const svg = (box, s) => `<svg viewBox="${box}" aria-hidden="true">${s}</svg>`;
const ART = {
  stick: svg("0 0 44 30", `<path d="M4 22L36 8L40 12L8 27Z" fill="#a5672f" ${K}/><path d="M22 15L20 5L24 4L27 13" fill="#a5672f" ${K}/><path d="M10 22L32 12" stroke="#d9a066" stroke-width="2" stroke-linecap="round"/>`),
  rope: svg("0 0 60 24", `<path d="M10 12H50" stroke="#54291a" stroke-width="10" stroke-linecap="round"/><path d="M10 12H50" stroke="#f4f1e8" stroke-width="6" stroke-linecap="round"/><path d="M16 9l4 6M25 9l4 6M34 9l4 6M43 9l4 6" stroke="#3d7be0" stroke-width="2.6"/><circle cx="9" cy="12" r="7" fill="#ff8a4c" ${K}/><circle cx="51" cy="12" r="7" fill="#ff8a4c" ${K}/>`),
  soccer: svg("0 0 40 40", `<circle cx="20" cy="20" r="17" fill="#fff" ${K}/><path d="M20 12L27 17L24.500 25H15.500L13 17Z" fill="#2b2e38"/><path d="M20 12V4M27 17L35 14M24.500 25L29 33M15.500 25L11 33M13 17L5 14" stroke="#2b2e38" stroke-width="2.400"/><path d="M15 4L20 7L25 4M3 22L6 18M37 22L34 18" stroke="#2b2e38" stroke-width="3"/>`),
  paper: svg("0 0 32 32", `<path d="M6 12L12 5L20 7L27 12L26 21L20 27L10 26L4 19Z" fill="#fff" ${K}/><path d="M12 5L14 13L6 12M14 13L22 14L20 7M22 14L26 21M14 13L12 20L4 19M12 20L20 27M12 20L22 14" stroke="#9aa4b8" stroke-width="1.600" fill="none"/>`),
  box: svg("0 0 120 80", `<path d="M14 26H106V76H14Z" fill="#d9a35c" ${K}/><path d="M14 26H106V36H14Z" fill="#b87f3e"/><path d="M52 26H68V50H52Z" fill="#f0cf95" ${K}/><path d="M14 26L2 40L10 44L20 34M106 26L118 40L110 44L100 34" fill="#e4b674" ${K}/><path d="M80 62h16M84 68h12" stroke="#8a5428" stroke-width="2.400"/>`),
  boxBack: svg("0 0 120 80", `<path d="M14 26L26 14H94L106 26Z" fill="#8f5f2c" ${K}/>`),
  bubble: svg("0 0 30 30", `<circle cx="15" cy="15" r="13" fill="#bfe8ff" fill-opacity=".35" stroke="#eafaff" stroke-width="1.800"/><path d="M7 12q2-6 8-6" stroke="#fff" stroke-width="2.400" fill="none" stroke-linecap="round"/><circle cx="21" cy="20" r="1.800" fill="#fff"/>`),
  bubbles: svg("0 0 30 30", `<circle cx="11" cy="18" r="9" fill="#9bdcff" fill-opacity=".6" stroke="#4aa6dc" stroke-width="2"/><circle cx="22" cy="9" r="6" fill="#9bdcff" fill-opacity=".6" stroke="#4aa6dc" stroke-width="2"/>`),
  snow: svg("0 0 32 32", `<circle cx="16" cy="16" r="13" fill="#f7fbff" stroke="#4f7199" stroke-width="2.600"/><path d="M8 19q4 7 12 6" stroke="#cfe0f2" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="12" cy="11" r="2" fill="#dbe8f6"/>`),
  laser: svg("0 0 30 30", `<circle cx="15" cy="15" r="11" fill="#ff3b3b" opacity=".25"/><circle cx="15" cy="15" r="5" fill="#ff2a2a"/><circle cx="13.500" cy="13.500" r="1.600" fill="#fff"/>`),
};
const art = (id) => ART[id] || toyMini(id);
const TOYS = {
  park: [["ball", "Bolinha"], ["frisbee", "Frisbee"], ["stick", "Graveto"], ["rope", "Cabo de guerra"], ["soccer", "Futebol"], ["bubbles", "Bolhas de sabão"]],
  office: [["ball", "Bolinha"], ["paper", "Bola de papel"], ["laser", "Luzinha"], ["box", "Caixa de papelão"], ["rope", "Cabo de guerra"], ["bubbles", "Bolhas de sabão"]],
};
const toysOf = (place) => (place === "park" && isXmas() ? [...TOYS.park, ["snow", "Guerra de neve"]] : TOYS[place]); // só com neve no chão
const rnd = (a, b) => a + Math.random() * (b - a);

/** p = o que petpark.js empresta: { world, W, H, DOG, size, run, near, say, fx, face, pose, settle, clear, free, somewhere, hold, pull, hop, chase, kick, place() } */
export function parkToys(p) {
  const bar = h("div", { class: "pk-toys", role: "group", "aria-label": "Brinquedos" });
  let busy = "";
  const thing = (id, x, y, w, cls = "") => { const el = h("span", { class: `pk-play ${cls}`, html: art(id), style: { width: `${w}px`, left: `${x - w / 2}px`, top: `${y}px`, zIndex: Math.round(y) } }); p.world.append(el); return el; };
  // voa de (x, y) até (a, b) em arco; a base do brinquedo fica no ponto
  const fly = (el, x, y, a, b, high, ms, spin = 540) => {
    Object.assign(el.style, { left: `${a - el.offsetWidth / 2}px`, zIndex: Math.round(b) + 2 });
    el.style.top = `${b - el.offsetHeight}px`;
    const n = 12, f = Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return { transform: `translate(${(x - a) * (1 - t)}px, ${(y - b) * (1 - t) - Math.sin(Math.PI * t) * high}px) rotate(${spin * t}deg)` }; });
    return el.animate(f, { duration: ms }).finished.catch(() => {});
  };
  const spot = (x, y, r = 220) => { for (let i = 0; i < 30; i++) { const a = x + rnd(-r, r), b = y + rnd(-70, 70); if (p.clear(a, b) && p.free(a, b)) return [a, b]; } return p.somewhere(null); };
  const front = () => { for (let i = 0; i < 30; i++) { const a = rnd(380, 820), b = rnd(520, 590); if (p.clear(a, b)) return [a, b]; } return p.somewhere(null); };
  const two = (x, y) => { const a = p.near(x, y), b = a && p.near(a.x, a.y, a); return b ? [a, b] : null; };

  const head = (d) => [d.x, d.y - 52 * p.size(d.y)];
  // a bola sai de (x, y), acerta a cabeça e se desfaz
  async function splat(d, x, y, high, ms, w = 24) {
    const [a, b] = head(d), el = thing("snow", x, y, w);
    el.style.zIndex = 890;
    try { await fly(el, x, y, a, b + w / 2, high, ms, 400); } finally { el.remove(); }
    p.fx("❄️", d.x - 8, d.y - 92 * p.size(d.y), 4);
    d.turn.animate([{ translate: "-2px 0" }, { translate: "2px 0" }], { duration: 70, iterations: 9, direction: "alternate" });
  }
  // a pessoa joga num cachorro (ficha dele). Só visual, como o carinho e o ossinho
  const snowAt = (d) => !petStill() && p.run([d], async (go) => {
    await splat(d, p.W / 2, p.H, 130, 750, 32);
    p.say(d, line(["snow"]), 2400);
    await go.wait(700);
    if (d.awake) petReact("happy", d.turn);
    await go.wait(1600);
  });

  const PLAY = {
    async snow() { // dois jogam um no outro, um de cada vez; o último ganha
      const pair = two(...spot(600, 480, 260));
      if (!pair) return;
      const [a, b] = pair[0].x < pair[1].x ? pair : pair.slice().reverse();
      let [x, y] = [600, 560];
      for (let i = 0; i < 60; i++) { const [u, v] = p.somewhere(null); if ([-120, 0, 120].every((s) => p.clear(u + s, v))) { [x, y] = [u, v]; break; } }
      await p.run([a, b], async (go) => {
        await Promise.all([go.walk(a, x - 120, y, 120), go.walk(b, x + 120, y, 120)]);
        p.face(a, true); p.face(b, false);
        const n = 4 + Math.floor(rnd(0, 3));
        for (let i = 0; i < n; i++) {
          const d = i % 2 ? b : a, o = i % 2 ? a : b;
          petReact("sniff", d.turn); // junta a neve
          await go.wait(620);
          p.hop(d, 16);
          await Promise.all([splat(o, ...head(d), 60, 620), go.wait(640)]);
          if (i % 2) p.say(o, line(["snow"]), 1700);
          await go.wait(rnd(500, 900));
        }
        petReact("happy", a.turn); petReact("happy", b.turn);
        await go.wait(1400);
        await Promise.all([p.settle(go, a, "sit"), p.settle(go, b, "lie")]);
      });
    },
    // ele corre por baixo, pula, pega no ar e traz de volta
    async frisbee() {
      const from = front(), to = spot(600, 420, 420), d = p.near(...to);
      if (!d) return;
      await p.run([d], async (go) => {
        const el = thing("frisbee", ...from, 42);
        let off = null;
        try {
          if (d.pose) { p.pose(d, ""); await go.wait(380); }
          const gap = Math.hypot(to[0] - d.x, to[1] - d.y), ms = Math.max(1100, (gap / 190) * 1000);
          fly(el, p.W / 2, p.H, ...to, 170, ms, 1080);
          await go.walk(d, to[0] - Math.sign(to[0] - d.x) * 20, to[1], 190);
          p.hop(d, 46);
          await go.wait(240);
          el.remove();
          off = p.hold(d, art("frisbee"), 40);
          await go.wait(500);
          p.say(d, line(["ball"]), 1800);
          await go.walk(d, ...from, 120);
        } finally { el.remove(); off?.(); }
        const drop = thing("frisbee", d.x + (d.right ? 46 : -46), d.y - 14, 42);
        setTimeout(() => drop.remove(), 9000);
        petReact("happy", d.turn);
        await go.wait(1200);
        await p.settle(go, d, "lie");
      });
    },
    async stick() { // busca, traz e fica roendo deitado
      const to = spot(600, 420, 420), d = p.near(...to);
      if (!d) return;
      await p.run([d], async (go) => {
        const el = thing("stick", ...to, 44);
        let off = null;
        try {
          if (d.pose) { p.pose(d, ""); await go.wait(380); }
          fly(el, p.W / 2, p.H, ...to, 150, 900);
          await go.wait(300);
          const way = to[0] > d.x ? 1 : -1;
          await go.walk(d, to[0] - way * 34, to[1], 170);
          p.face(d, way > 0);
          petReact("sniff", d.turn);
          await go.wait(650);
          el.remove();
          off = p.hold(d, art("stick"), 46);
          await go.walk(d, ...p.somewhere(d), 90);
          p.pose(d, "lie");
          await go.wait(800);
          for (let i = 0; i < 4; i++) { petReact("sniff", d.turn); await go.wait(1500); }
        } finally { el.remove(); off?.(); }
      });
    },
    async rope() { // dois puxam: vai para lá, vem para cá, até alguém ganhar
      const pair = two(...spot(600, 480, 260));
      if (!pair) return;
      const [a, b] = pair[0].x < pair[1].x ? pair : pair.slice().reverse();
      let [x, y] = [(a.x + b.x) / 2, Math.max(a.y, b.y)];
      for (let i = 0; i < 40 && !(p.clear(x - 70, y) && p.clear(x + 70, y) && p.clear(x, y)); i++) [x, y] = p.somewhere(null);
      await p.run([a, b], async (go) => {
        let el = null;
        try {
          await Promise.all([go.walk(a, x - 62, y, 110), go.walk(b, x + 62, y, 110)]);
          p.face(a, true); p.face(b, false);
          el = thing("rope", x, y - 52 * p.size(y), 64);
          el.style.zIndex = Math.round(y) + 3;
          const k = [0, 13, -10, 16, -14, 20, -8, 24], win = Math.random() < 0.5 ? 1 : -1, move = k.map((v, i) => ({ transform: `translateX(${v * win}px) rotate(${i % 2 ? 2 : -2}deg)` }));
          const opt = { duration: 3800, easing: "ease-in-out" }, anims = [el.animate(move, opt), a.el.firstElementChild.animate(p.pull(a, k, win), opt), b.el.firstElementChild.animate(p.pull(b, k, win), opt)];
          try { await go.wait(3700); } finally { anims.forEach((o) => o.cancel()); }
          const w = win > 0 ? b : a, l = win > 0 ? a : b;
          el.remove(); el = null;
          const off = p.hold(w, art("rope"), 46);
          try {
            p.say(w, line(["win"]), 2200);
            petReact("happy", w.turn);
            await go.wait(1500);
            await Promise.all([go.walk(w, ...p.somewhere(w, 200), 130), (async () => { await go.wait(500); await p.settle(go, l, "sit"); })()]);
            await p.settle(go, w, "lie");
          } finally { off(); }
        } finally { el?.remove(); }
      });
    },
    async soccer() { // passes de um para o outro, com o focinho
      const pair = two(...spot(600, 480, 260));
      if (!pair) return;
      const [a, b] = pair[0].x < pair[1].x ? pair : pair.slice().reverse();
      let [x, y] = [600, 560];
      for (let i = 0; i < 60; i++) { const [u, v] = p.somewhere(null); if ([-130, -65, 0, 65, 130].every((s) => p.clear(u + s, v))) { [x, y] = [u, v]; break; } }
      await p.run([a, b], async (go) => {
        const el = thing("soccer", x, y, 30);
        try {
          el.style.left = `${x - 105}px`; el.style.top = `${y - 28}px`;
          await Promise.all([go.walk(a, x - 128, y, 120), go.walk(b, x + 128, y, 120)]);
          p.face(a, true); p.face(b, false);
          const n = 4 + Math.floor(rnd(0, 3));
          for (let i = 0; i < n; i++) {
            const d = i % 2 ? b : a, o = i % 2 ? a : b, from = i % 2 ? x + 90 : x - 90, to = i % 2 ? x - 90 : x + 90, high = Math.random() < 0.4;
            petReact("sniff", d.turn);
            await go.wait(260);
            if (i === n - 1) { // chuta longe e os dois correm
              const goal = spot(x, y, 320);
              fly(el, from, y, ...goal, 70, 900, 900);
              p.say(d, line(["ball"]), 1800);
              await Promise.all([go.walk(d, goal[0] - 34, goal[1], 170), (async () => { await go.wait(250); await go.walk(o, goal[0] + 46, goal[1] + 3, 165); })()]);
              break;
            }
            await Promise.all([fly(el, from, y, to, y, high ? 70 : 6, high ? 800 : 620, i % 2 ? -540 : 540), high ? go.wait(420).then(() => p.hop(o, 26)) : go.wait(600)]);
            await go.wait(rnd(150, 500));
          }
          petReact("happy", a.turn); petReact("happy", b.turn);
          await go.wait(1300);
          await Promise.all([p.settle(go, a, "lie"), p.settle(go, b, "sit")]);
        } finally { el.remove(); }
      });
    },
    async bubbles() { // sobem bolhas; ele acompanha, pula e estoura
      const [x, y] = spot(600, 480, 360), d = p.near(x, y);
      if (!d) return;
      await p.run([d], async (go) => {
        const list = [];
        try {
          await go.walk(d, x, y, 130);
          for (let i = 0; i < 9; i++) {
            const s = rnd(16, 34), bx = x + rnd(-120, 120), el = thing("bubble", bx, y - 24, s, "float");
            el.style.zIndex = 880; list.push(el);
            const up = rnd(120, 210);
            el.animate([{ transform: "scale(.2)", opacity: 0 }, { transform: `translate(${rnd(-14, 14)}px, ${-up * 0.3}px)`, opacity: 1, offset: 0.2 }, { transform: `translate(${rnd(-30, 30)}px, ${-up}px)`, opacity: 1, offset: 0.94 }, { transform: `translate(${rnd(-30, 30)}px, ${-up - 6}px) scale(1.5)`, opacity: 0 }], { duration: rnd(2600, 4200), easing: "ease-out", fill: "forwards" }).finished.catch(() => {}).then(() => el.remove());
            await go.wait(380);
            if (i % 3 === 2) { p.face(d, bx > d.x); p.hop(d, 34); p.fx("✨", d.x - 8, d.y - 110); }
          }
          p.say(d, line(["any"]), 2000);
          await go.wait(1200);
          await p.settle(go, d, "sit");
        } finally { list.forEach((e) => e.remove()); }
      });
    },
    async paper() { // pega, sacode e pica tudo
      const to = spot(600, 500, 260), d = p.near(...to);
      if (!d) return;
      await p.run([d], async (go) => {
        const el = thing("paper", ...to, 24);
        try {
          fly(el, p.W / 2, p.H, ...to, 110, 700);
          await go.wait(250);
          const way = to[0] > d.x ? 1 : -1;
          await go.walk(d, to[0] - way * 34, to[1], 165);
          p.face(d, way > 0);
          p.pose(d, "lie");
          await go.wait(800);
          for (let i = 0; i < 3; i++) { petReact("sniff", d.turn); p.fx("▫️", to[0] - 6, to[1] - 20, 3); await go.wait(900); }
          el.remove();
          p.say(d, "Reciclei!", 2200);
          await go.wait(2500);
        } finally { el.remove(); }
      });
    },
    async laser() { // a luzinha foge, ele caça; some, e ele procura
      const start = spot(600, 500, 200), d = p.near(...start);
      if (!d) return;
      await p.run([d], async (go) => {
        const el = thing("laser", ...start, 26);
        el.style.zIndex = 4;
        let [x, y] = start;
        try {
          for (let i = 0; i < 4; i++) {
            const to = spot(x, y, 240);
            el.style.left = `${to[0] - 13}px`; el.style.top = `${to[1] - 13}px`;
            el.animate([{ transform: `translate(${x - to[0]}px, ${y - to[1]}px)` }, { transform: "none" }], { duration: 420, easing: "ease-in-out" });
            [x, y] = to;
            await go.walk(d, x - (x > d.x ? 26 : -26), y, 190);
            p.hop(d, 18);
            await go.wait(330);
          }
          el.remove();
          petReact("tilt", d.turn);
          p.say(d, "Ué, sumiu!", 2200);
          await go.wait(1600);
          p.face(d, !d.right);
          await go.wait(1300);
          await p.settle(go, d, "sit");
        } finally { el.remove(); }
      });
    },
    async box() { // se cabe, eu sento: entra na caixa e fica olhando
      const [x, y] = spot(600, 510, 220), d = p.near(x, y);
      if (!d) return;
      await p.run([d], async (go) => {
        const k = p.size(y), back = thing("boxBack", x, y, 116 * k), lid = thing("box", x, y, 116 * k);
        for (const e of [back, lid]) e.style.top = `${y - 60 * k}px`;
        back.style.zIndex = Math.round(y) - 2; lid.style.zIndex = Math.round(y) + 12;
        try {
          const way = x > d.x ? 1 : -1;
          await go.walk(d, x - way * 92, y - 2, 110);
          p.face(d, way > 0);
          petReact("sniff", d.turn);
          await go.wait(1000);
          p.hop(d, 44, x, y - 1);
          await go.wait(480);
          p.pose(d, "sit");
          await go.wait(1600);
          p.say(d, "Coube!", 2200);
          await go.wait(rnd(6000, 10000));
          p.pose(d, "");
          await go.wait(420);
          const out = [x + way * 96, y + 4];
          p.hop(d, 44, ...(p.clear(...out) ? out : [x - way * 96, y + 4]));
          await go.wait(600);
          petReact("happy", d.turn);
          await go.wait(1000);
        } finally { [back, lid].forEach((e) => { e.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300 }); setTimeout(() => e.remove(), 280); }); }
      });
    },
  };
  async function play(id) {
    if (petStill() || busy) return;
    if (id === "ball") { p.kick(); return; }
    busy = id;
    try { await PLAY[id](); } finally { busy = ""; }
  }
  function draw() {
    bar.replaceChildren(...toysOf(p.place()).map(([id, name]) => h("button", { type: "button", title: name, "aria-label": name, html: art(id), onclick: (e) => { e.stopPropagation(); play(id); } })));
  }
  return { bar, draw, play, snowAt, busy: () => busy, any: () => { const l = toysOf(p.place()).slice(1); return l[Math.floor(Math.random() * l.length)][0]; } };
}
