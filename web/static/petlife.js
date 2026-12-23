// Track · emoções e vida própria dos cachorros: cara (sobrancelha, gota, brilho), o que eles fazem quando ninguém
// mexe, as piadas com o dono e o modo leve. Só visual: nunca tira XP ou ossinhos, nem dá bronca.
import { h } from "./core.js";
import { onClock, petPose, petReact, petSpots, petUp, toyMini } from "./mascot.js";

const pick = (a) => a[Math.floor(Math.random() * a.length)];
export const petStill = () => document.documentElement.classList.contains("pet-still") || matchMedia("(prefers-reduced-motion: reduce)").matches;

// ------------------------------------------------------------ cara
// no espaço da cabeça: olhos em (79, 72) e (121, 72), boca perto de y 112. `data-face` leva para cada raça.
// sobrancelha de cachorro: pelo um pouco mais escuro, afinando nas pontas (nada de risco de caneta)
const tuft = (d, c) => `<path d="${d}" fill="${c}" opacity=".5"/>`;
const star = (x, y, r) => `<path d="M${x} ${y - r}Q${x + r * 0.2} ${y - r * 0.2} ${x + r} ${y}Q${x + r * 0.2} ${y + r * 0.2} ${x} ${y + r}Q${x - r * 0.2} ${y + r * 0.2} ${x - r} ${y}Q${x - r * 0.2} ${y - r * 0.2} ${x} ${y - r}Z" fill="#ffe25a" stroke="#c98a10" stroke-width="1.2"/>`;
const heart = (x, y, k) => `<path transform="translate(${x} ${y}) scale(${k})" d="M0 0c-4-6-13-2-8 5l8 8l8-8c5-7-4-11-8-5z" fill="#ff5d7a" stroke="#fff" stroke-width="1.600"/>`;
// símbolo ao lado da cabeça, longe da orelha e grande o bastante para ver no Parque
const aside = (svg) => `<g transform="translate(-61 -26) scale(1.500)">${svg}</g>`;
const worry = (c) => tuft("M66 60Q76 50.500 91 51.500Q79 54.500 66 60ZM134 60Q124 50.500 109 51.500Q121 54.500 134 60Z", c);
const FACE = {
  sad: (c) => `${worry(c)}${aside('<path d="M146 44c-6 0-7-8-1-9c1-7 11-8 13-2c7-1 9 10 2 11z" fill="#b9c4d8" stroke="#71809d" stroke-width="1.800" stroke-linejoin="round"/>')}`,
  "m-anx": (c) => `${worry(c)}${aside('<path d="M150 42q5-5 0-10M158 48q7-7 0-15" fill="none" stroke="#6f88b8" stroke-width="2.800" stroke-linecap="round"/>')}`,
  "m-miss": (c) => worry(c) + aside(heart(150, 34, 1)),
  "m-curious": (c) => tuft("M65 53Q77 42 91 49.500Q78 47 65 53ZM135 60Q124 54 110 57.500Q123 57 135 60Z", c),
  // o que ele quer aparece ao lado da cabeça
  "m-hungry": () => aside(`<path transform="translate(154 38) rotate(-24)" d="M-9 -3.500C-12 -9 -19 -6 -16 -1C-20 3 -14 9 -9 4H9C14 9 20 3 16 -1C19 -6 12 -9 9 -3.500Z" fill="#fffaf0" stroke="#8a6a4a" stroke-width="1.800"/>`),
  "m-play": (c) => `${tuft("M65 53Q77 43 91 50Q78 47 65 53ZM135 53Q123 43 109 50Q122 47 135 53Z", c)}${aside('<g transform="translate(154 38)"><circle r="9.500" fill="#d6ef4a" stroke="#7d9420" stroke-width="1.600"/><path d="M-7.500 -5.500Q-1 0 -7.500 5.500M7.500 -5.500Q1 0 7.500 5.500" fill="none" stroke="#fff" stroke-width="1.800"/></g>')}`,
  "m-cuddle": () => aside(heart(152, 34, 1) + heart(166, 50, 0.6)),
  glad: (c) => `${tuft("M65 54Q77 44 91 50Q78 48 65 54ZM135 54Q123 44 109 50Q122 48 135 54Z", c)}${aside('<path d="M146 40L152 30M153 48L163 42M155 58L166 57" fill="none" stroke="#f5a11c" stroke-width="3.600" stroke-linecap="round"/>')}`,
  "m-sleepy": () => aside(`<path d="M146 46h9l-9 10h9M160 30h7l-7 8h7" fill="none" stroke="#5f78cc" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`),
  "m-fire": () => star(46, 46, 11) + star(156, 40, 13) + star(168, 66, 7),
  "m-pride": () => star(150, 42, 12) + star(52, 52, 8),
  // olho branco cortado na diagonal, pupila pequena e sobrancelha grossa descendo até o nariz
  wild: (brow) => [[79, 1], [121, -1]].map(([x, o]) => `<g transform="translate(${x} 74) scale(${o} 1)"><path d="M-14.5 -7.5L13 4.5C13 12 7 15.5 0 15.5C-9 15.5 -15.5 9 -15.5 0Z" fill="#fff" stroke="#24130c" stroke-width="2.4" stroke-linejoin="round"/><ellipse cx="4.500" cy="7" rx="3.700" ry="4.200" fill="#17100c"/><circle cx="5.600" cy="5.600" r="1.200" fill="#fff"/><path d="M-18 -10C-8 -12 6 -6.500 15 2.500C15.500 5 13.500 6.200 11 5.400C3 0 -7 -5.500 -18 -10Z" fill="${brow}"/></g>`).join(""),
};
const SVG = "http://www.w3.org/2000/svg";

// Boca de bravo: fechada, com o beiço puxado de um lado mostrando os dentes cerrados e uma presa do outro.
// Origem = o nariz; 42 = distância entre os olhos (`data-snout` leva para cada raça).
const SNARL = (() => {
  const lip = "M-3 11C5 11 13 8 22 1C26 3 27 9 24 14.500C17 20 6 20.500 -1 17C-4.500 15.500 -5 12 -3 11Z", ink = "#24130c";
  return `<clipPath id="pl-snarl"><path d="${lip}"/></clipPath><path d="${lip}" fill="#fff" stroke="${ink}" stroke-width="4.200" stroke-linejoin="round"/>
    <g clip-path="url(#pl-snarl)"><path d="M-5 9C4 11 13 7 24 -1V2.500C14 10 5 13 -5 12Z" fill="#cf6a74"/><path d="M-4 17.500C5 21.500 17 20.500 26 13V19L-4 23Z" fill="#cf6a74"/><path d="M-4 14.400L3 14.600L8 13L13.500 12.200L18 9.500L26 7" fill="none" stroke="${ink}" stroke-width="1.300"/><path d="M3 11V19M8 10V19.500M13.500 7V19M18.600 3.500V18" stroke="${ink}" stroke-width=".900" opacity=".75"/></g>
    <path d="M10.500 9.600L16 6.400L14.800 15.600Z" fill="#fff" stroke="${ink}" stroke-width="1" stroke-linejoin="round"/>
    <path d="M-3 11.500C-8 14.500 -15 13.500 -20 8.500" fill="none" stroke="${ink}" stroke-width="2.600" stroke-linecap="round"/><path d="M-14.500 13.400L-11.600 6.500L-8.600 13.900Z" fill="#fff" stroke="${ink}" stroke-width="1.200" stroke-linejoin="round"/>
    <path d="M24 -2Q28 2 27 8M-10 -6Q-7.500 -9 -6 -12.500M10 -6Q7.500 -9 6 -12.500" fill="none" stroke="${ink}" stroke-width="1.600" stroke-linecap="round" opacity=".6"/>`;
})();
/** Põe a emoção no cachorro: classe (postura, orelha e rabo no CSS) + a cara. `kind` = "" | sad | glad | m-… | wild | sleep. */
export function setMood(el, kind) {
  if (!el || !kind) return el;
  if (kind !== "wild") el.classList.add(kind);
  if (kind === "sleep") petPose(el, "sleep", true);
  const draw = FACE[kind], head = el.querySelector(".p-head");
  if (!draw || !head || el.querySelector(".p-mood")) return el;
  const { face: at, snout } = el.querySelector(".pup")?.dataset || {};
  const g = document.createElementNS(SVG, "g");
  g.setAttribute("class", "p-mood");
  g.innerHTML = `<g transform="${at || ""}">${draw(el.querySelector(".pup")?.dataset.brow || "#5a3522")}</g>${kind === "wild" ? `<g transform="${snout || ""}">${SNARL}</g>` : ""}`;
  if (kind === "wild") el.classList.add("wild");
  if (head.localName === "span") { // cachorro em camadas: entra como mais uma
    const s = document.createElementNS(SVG, "svg");
    s.setAttribute("viewBox", "0 0 200 200");
    s.append(g);
    head.append(s);
  } else head.append(g);
  return el;
}

/** Troca a emoção de um cachorro que já está na tela, sem redesenhar. */
export function changeMood(el, kind) {
  if (!el) return el;
  const marks = new Set([...el.querySelectorAll(".p-mood"), ...(el.mood ? [el.mood] : [])]);
  marks.forEach((m) => (m.parentNode?.localName === "svg" && m.parentNode.childElementCount === 1 ? m.parentNode : m).remove());
  el.mood = null;
  el.classList.remove("wild", ...[...el.classList].filter((c) => /^(sad|glad|m-\w+)$/.test(c)));
  return setMood(el, kind);
}

// ------------------------------------------------------------ vida própria
// Como um cachorro de verdade: fica quieto a maior parte do tempo, senta, deita, anda um pouco, se coça, vai atrás
// de um mosquito. Uma coisa de cada vez e com calma; ms de cada ação:
const DIG = 11200; // duração do buraco inteiro
const ACTS = { sit: [9000, 18000], front: [9000, 18000], rear: [8000, 15000], lie: [16000, 32000], lick: [5200, 5200], scratch: [5600, 6600], fly: [6200, 6200], roll: [5200, 5200], dig: DIG, stretch: 2200, sniff: 1300, ball: 4200 };
const DAILY = ["sit", "sit", "front", "rear", "lie", "lie", "lie", "walk", "walk", "walk", "scratch", "scratch", "fly", "ball", "dig", "lick", "sniff", "stretch", "roll"];
// o humor puxa o que ele faz sozinho: metade das vezes sai daqui
const BY_MOOD = { "m-play": ["ball", "ball", "walk", "fly"], "m-hungry": ["sniff", "sniff", "lick", "walk"], "m-calm": ["lie", "sit", "front"], "m-cuddle": ["roll", "front", "roll"], "m-sleepy": ["lie"], sad: ["lie", "sit"],
  "m-anx": ["walk", "walk", "scratch"], "m-fire": ["ball", "walk"], "m-pride": ["sit", "front", "stretch"], "m-miss": ["front", "sniff"], glad: ["ball", "walk", "roll"], wild: ["walk", "sniff", "sit"] };
/** Sorteia uma ação do humor dele, ou "" (faz o de sempre). */
export const moodAct = (el) => { const k = Object.keys(BY_MOOD).find((c) => el?.classList.contains(c)); return k && Math.random() < 0.5 ? pick(BY_MOOD[k]) : ""; };

function bits(box, x, y, way = 1, n = 7, gap = 300, live = () => true) { // terra voando para trás dele (`way`)
  for (let i = 0; i < n; i++) setTimeout(() => {
    if (!live() || !box.isConnected) return;
    const b = h("i", { class: "pl-dirt", style: { left: `${x + (Math.random() - 0.5) * 14}px`, top: `${y}px`, scale: 0.7 + Math.random() * 0.9 } });
    box.append(b);
    const dx = way * (24 + Math.random() * 62), up = 20 + Math.random() * 40;
    b.animate([{ transform: "none", opacity: 1 }, { transform: `translate(${dx * 0.55}px, ${-up}px)`, opacity: 1, offset: 0.42 }, { transform: `translate(${dx}px, 4px)`, opacity: 1, offset: 0.85 }, { transform: `translate(${dx}px, 4px)`, opacity: 0 }],
      { duration: 780, easing: "ease-out" }).finished.catch(() => {}).then(() => b.remove());
  }, i * gap);
}
// Cavar: fareja, cava com o traseiro para cima e a terra voando, entra no buraco, põe a cabeça para fora, olha e sai.
// O que está abaixo do chão é cortado; o fundo do buraco fica atrás dele e a borda de terra, na frente.
const HOLE = '<svg viewBox="0 0 200 60"><ellipse cx="100" cy="30" rx="92" ry="24" fill="#8a5a30"/><ellipse cx="100" cy="30" rx="82" ry="19" fill="#4a2a14"/><ellipse cx="100" cy="35" rx="70" ry="12" fill="#2c170a"/></svg>';
const RIM = '<svg viewBox="0 0 200 60"><path d="M8 30C16 42 50 45 100 45S184 42 192 30C198 40 190 54 168 56C150 62 130 58 112 60C90 62 72 57 50 59C24 58 2 46 8 30Z" fill="#9b6738"/><path d="M24 48q10 6 22 5M74 55q14 3 26 0M138 54q16 0 28-7" stroke="#6f4522" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="40" cy="45" r="4" fill="#b98048"/><circle cx="122" cy="53" r="3.600" fill="#b98048"/><circle cx="172" cy="43" r="4" fill="#6f4522"/></svg>';
function dig(el, box, live, later) {
  const { x, y, w, tall } = spotOf(el, box), out = (el.querySelector(".pup").dataset.dir === "-1") !== flipped(el) ? -1 : 1, own = +el.querySelector(".pup").dataset.dir; // out = lado na tela; own = lado no desenho
  const holder = el.parentNode, host = el.closest(".pk-dog, .ph-dog") || el, z = +getComputedStyle(host).zIndex || 5, base = y + tall * 0.965, hx = x + w * (0.5 + out * 0.36);
  const made = [HOLE, RIM].map((html, i) => h("span", { class: "pl-hole", html, style: { width: `${w * 0.8}px`, left: `${hx - w * 0.4}px`, top: `${base - w * 0.168}px`, zIndex: z + (i ? 1 : -1) } }));
  later(600, () => {
    box.append(...made);
    made.forEach((m) => m.animate([{ transform: "scale(.12, .2)", opacity: 0 }, { transform: "scale(.3, .4)", opacity: 1, offset: 0.12 }, { transform: "scale(1)" }], { duration: 2900, easing: "ease-out" }));
    el.classList.add("do-dig");
    bits(box, hx, base - 4, -out, 13, 250, live);
  });
  el.classList.add("in-hole");
  holder.style.clipPath = "inset(-100% -100% 2.5% -100%)";
  el.style.transformOrigin = `${50 - own * 24}% 96%`;
  const f = (t, dx, dy, r) => ({ offset: t / DIG, transform: `translate(${own * dx}%, ${dy}%) rotate(${own * r}deg)`, easing: "ease-in-out" });
  const a = el.animate([f(0, 0, 0, 0), f(500, 0, 1, 7), f(1000, 0, 2, 16), f(2600, 3, 5, 22), f(3500, 7, 10, 33), f(4700, 9, 14, 38), f(5500, 30, 62, 30), f(5900, 36, 104, 0), f(6900, 36, 104, 0), f(7400, 36, 44, 0), f(9300, 36, 44, 0), f(9800, 24, 10, -14), f(10300, 4, 0, 0), f(DIG, 0, 0, 0)], { duration: DIG });
  later(5600, () => bits(box, hx, base - 8, out, 6, 170, live));
  later(5900, () => el.classList.remove("do-dig"));
  later(7900, () => { el.classList.add("look"); setTimeout(() => el.classList.remove("look"), 1700); });
  later(10400, () => petReact("shake", holder));
  const clean = () => { el.classList.remove("in-hole", "do-dig"); holder.style.clipPath = ""; el.style.transformOrigin = ""; el.petStop = null; made.forEach((m) => { m.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 1200, delay: 5000 }).finished.catch(() => {}).then(() => m.remove()); }); };
  el.petStop = () => a.cancel();
  a.finished.then(clean, clean);
}
// espelhado: na casinha (.turn) ou no Parque (.pk-turn.right)
const flipped = (el) => el.classList.contains("turn") || !!el.closest(".pk-turn.right");
// onde o cachorro está dentro da cena (que pode estar em escala, no Parque)
function spotOf(el, box) {
  const s = box.getBoundingClientRect(), b = el.getBoundingClientRect(), k = s.width / box.offsetWidth || 1;
  return { x: (b.left - s.left) / k, y: (b.top - s.top) / k, w: b.width / k, tall: b.height / k };
}
function mosquito(el, box, ms) {
  const { x, y, w, tall } = spotOf(el, box), top = petSpots(el).top, turned = flipped(el);
  const cx = x + w * (turned ? 1 - top[0] : top[0]), cy = y + tall * top[1], r = w * 0.2;
  const fly = h("span", { class: "pl-fly", style: { left: `${cx}px`, top: `${cy}px`, "--s": `${Math.max(0.7, w / 170)}` }, html: '<svg viewBox="0 0 20 16"><g class="pl-wing"><ellipse cx="7" cy="5" rx="5" ry="3" transform="rotate(30 7 5)"/><ellipse cx="13" cy="5" rx="5" ry="3" transform="rotate(-30 13 5)"/></g><ellipse cx="10" cy="10" rx="4" ry="3.2" fill="#2b2b33"/></svg>' });
  box.append(fly);
  const path = [[-1.6, -0.6], [-0.8, 0.5], [0.2, -0.3], [1, 0.4], [0.3, 0.1], [-0.5, -0.4], [0.6, -0.6], [2.4, -1.6]];
  fly.animate(path.map(([a, b], i) => ({ transform: `translate(${a * r}px, ${b * r}px)`, opacity: i && i < 7 ? 1 : 0 })), { duration: ms, easing: "ease-in-out" }).finished.catch(() => {}).then(() => fly.remove());
}
/** Uma ação num cachorro. `box` = a cena (para a bolinha, a terra e o mosquito). Devolve quanto dura. */
export function petAct(act, el, box) {
  if (!el || petStill() || /\b(sleep|away)\b/.test(el.className)) return 0;
  const time = ACTS[act] || 1300, ms = Array.isArray(time) ? time[0] + Math.random() * (time[1] - time[0]) : time;
  if (act === "stretch" || act === "sniff") { petReact(act, el.parentNode); return ms; }
  petUp(el);
  const run = Symbol("ação"), later = (t, fn) => setTimeout(() => { if (el.petRun === run) fn(); }, t);
  el.petRun = run;
  const pose = { lick: "sit", scratch: "sit", roll: "lie", fly: Math.random() < 0.5 ? "sit" : "" }[act] ?? (/^(sit|lie|front|rear)$/.test(act) ? act : "");
  if (pose) petPose(el, pose);
  if (act === "lie" && Math.random() < 0.6) later(4500, () => { petPose(el, "sleep"); el.classList.add("nap"); }); // um cochilo
  if (act === "roll") { later(800, () => { petPose(el, "back"); el.classList.add("do-roll"); }); later(ms - 1300, () => { el.classList.remove("do-roll"); petPose(el, "lie"); }); }
  else if (act === "scratch") { // senta, leva a pata até a orelha, coça em duas vezes e volta
    later(900, () => { petPose(el, "scratch"); el.classList.add("do-scratch"); });
    later(2300, () => el.classList.remove("do-scratch"));
    later(2800, () => el.classList.add("do-scratch"));
    later(ms - 900, () => { el.classList.remove("do-scratch"); petPose(el, "sit"); });
  }
  else if (pose !== act && act !== "dig") later(pose ? 700 : 0, () => el.classList.add(`do-${act}`));
  if (act === "lick") later(ms - 1100, () => el.classList.remove(`do-${act}`));
  if (act === "fly") mosquito(el, box, ms);
  if (act === "dig") dig(el, box, () => el.petRun === run, later);
  if (act === "ball") {
    const { x, y, w, tall } = spotOf(el, box);
    {
      const size = Math.max(18, w * 0.2), run2 = w * 0.62, toy = h("span", { class: "pl-ball", html: toyMini("ball"), style: { width: `${size}px`, height: `${size}px`, left: `${x + w * 0.1}px`, top: `${y + tall * 0.97 - size}px` } });
      box.append(toy);
      toy.animate([0, 1, 0.2, 0.9, 0.5].map((k, i) => ({ transform: `translateX(${run2 * k}px) rotate(${k * 500}deg)`, opacity: i ? 1 : 0.2 })), { duration: ms, easing: "ease-in-out" })
        .finished.catch(() => {}).then(() => toy.remove());
    }
  }
  later(ms, () => petUp(el));
  return ms;
}
/** A vida na casinha e na visita: um por vez, com pausas longas. `dogs()` = os soltos; `busy()` = brincadeira em andamento;
    `walk(botão)` = dá uma volta e devolve quantos ms leva. */
export function petAlone(box, dogs, busy = () => false, walk = null) {
  const until = new WeakMap(); // quem está no meio de alguma coisa
  onClock(box, () => {
    const now = performance.now(), list = petStill() || busy() ? [] : dogs().filter((d) => !(until.get(d) > now));
    if (!list.length) return 4000;
    const dog = pick(list), el = dog.querySelector(".mascot:not(.pup-walk)");
    const act = moodAct(el) || pick(box.dataset.soil ? DAILY : DAILY.filter((a) => a !== "dig")), mate = list.find((d) => d !== dog);
    let ms = 0;
    if (mate && Math.random() < 0.15) { // se cheiram: os dois ao mesmo tempo
      petAct("sniff", el, box); petAct("sniff", mate.querySelector(".mascot:not(.pup-walk)"), box);
      ms = 1500;
    } else if (act === "walk") {
      petUp(el);
      ms = walk?.(dog) || petAct("sit", el, box);
      if (walk && Math.random() < 0.5) setTimeout(() => { if (box.isConnected && !busy()) until.set(dog, performance.now() + petAct("lie", el, box)); }, ms + 150); // anda e deita
    } else ms = petAct(act, el, box);
    until.set(dog, now + ms + 2500);
    return 7000 + Math.random() * 8000;
  }, 5000);
}

// ------------------------------------------------------------ modo leve: computador sofrendo = menos movimento
/** Mede os quadros por segundo de tempos em tempos enquanto `root` está na tela; abaixo de 40, liga `.light`. */
export function petLight(root) {
  let bad = 0;
  onClock(root, () => {
    if (petStill()) return 20000;
    const light = root.classList.contains("light");
    if (light) { root.classList.remove("light"); bad = 1; } // confere se já melhorou
    let n = 0;
    const t0 = performance.now();
    const step = () => {
      n++;
      const dt = performance.now() - t0;
      if (dt < 1500) return requestAnimationFrame(step);
      if (document.hidden || !root.isConnected) return undefined;
      bad = (n * 1000) / dt < 40 ? bad + 1 : 0;
      return root.classList.toggle("light", bad >= 2);
    };
    requestAnimationFrame(step);
    return light ? 60000 : bad ? 4000 : 15000;
  }, 3000);
}

// ------------------------------------------------------------ piadas com o dono
// Sorteadas e combinando com a hora: não dizem nada do que a pessoa está fazendo. Nada de desempenho, atraso ou falta.
const JOKES = [
  (n) => `${n} disse que é só mais 5 minutinhos. Faz 1 hora.`, (n) => `${n} abriu o Excel e sumiu.`, () => "Hoje quem manda aqui sou eu.",
  (n) => `${n} tá em reunião. Eu tô na soneca.`, (n) => `${n} conversa com a planilha. Eu respondo.`, () => "Se trouxe ossinho, pode entrar.",
  (n) => `O crachá é de ${n}. A chefia sou eu.`, () => "Eu também faço relatório: au, au, au.", (n) => `${n} joga a bolinha, eu busco. Trabalho em equipe.`,
  () => "Essa reunião podia ser um passeio.", (n) => `Já pedi aumento de petisco. ${n} ficou de ver.`, () => "Comi o post-it. Era importante?",
  (n) => `${n} me chama de bebê na frente de todo mundo.`, (n) => `${n} canta junto com a música. Eu uivo.`, () => "Sentei na cadeira boa. Perdeu.", (n) => `${n} disse “só uma olhadinha” e abriu 40 abas.`,
  (n) => `Finjo que não sei dar a pata. ${n} sempre me dá outro petisco.`, (n) => `A senha do wi-fi de ${n}? Só por dois ossinhos.`, (n) => `${n} tem 12 canecas e usa sempre a mesma.`, (n) => `Quando ${n} ri da tela, eu abano o rabo.`,
  (n) => `${n} fez a pose de quem entendeu tudo. Eu também.`, () => "Aqui o café é de quem latir primeiro.",
];
const BY_HOUR = [
  [5, 9, [(n) => `${n} tá dormindo… shhh.`, (n) => `${n} só funciona depois do café.`]],
  [11, 14, [(n) => `${n} foi almoçar e não me chamou.`, (n) => `Guardei um lugar no almoço. ${n} guardou a sobremesa.`]],
  [14, 17, [() => "Hora do cochilo. Quem marcou reunião agora?", (n) => `${n} foi buscar café. Eu fiquei de guarda.`]],
  [17, 24, [(n) => `${n} prometeu passeio hoje. Tô com a coleira na boca.`, () => "Já posso apagar a luz?"]],
];
const told = []; // as últimas contadas, para não repetir
export function petJoke(nick, hour = new Date().getHours()) {
  const now = BY_HOUR.filter(([a, b]) => hour >= a && hour < b).flatMap(([, , l]) => l);
  let t = "";
  for (let i = 0; i < 12 && (!t || told.includes(t)); i++) t = pick(now.length && Math.random() < 0.4 ? now : JOKES)(nick);
  told.push(t);
  if (told.length > 12) told.shift();
  return t;
}
/** Balão em cima de um cachorro, dentro da cena. Anda junto (0.8.3): se ele sai andando, correndo atrás do brinquedo
 * ou entrando na casinha, o balão segue a cabeça de quem está à vista (a cópia que anda, quando há uma). */
export function petBubble(box, dog, text, ms = 5200) {
  box.querySelector(".pl-say")?.remove();
  const el = h("p", { class: "pl-say", role: "status" }, text);
  box.append(el);
  let last = "";
  const place = () => {
    const who = [...dog.querySelectorAll(".mascot")].reverse().find((m) => !m.classList.contains("away") && !m.closest(".away")) || dog;
    const s = box.getBoundingClientRect(), b = who.getBoundingClientRect();
    if (!b.width) return;
    const k = s.width / box.offsetWidth || 1, [mx, hy] = petSpots(who).top, hx = flipped(who) ? 1 - mx : mx; // k: a cena pode estar em escala
    const x = (b.left - s.left + b.width * hx) / k, y = (b.top - s.top + b.height * Math.max(0, hy - 0.06)) / k;
    const w = el.offsetWidth, left = Math.max(4, Math.min(box.offsetWidth - w - 4, x - w / 2)), top = Math.max(4, y - el.offsetHeight - 8);
    const key = `${Math.round(left)} ${Math.round(top)}`;
    if (key === last) return false;
    last = key;
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    el.style.setProperty("--tip", `${Math.max(14, Math.min(w - 14, x - left))}px`);
    return true;
  };
  place();
  // parado: confere a cada 200 ms; mexeu = acompanha quadro a quadro por um tempinho (medir a cada quadro pesava)
  const end = performance.now() + ms;
  let fast = 0;
  const follow = () => {
    if (!el.isConnected) return;
    const now = performance.now();
    if (now > end) { el.remove(); return; }
    if (place()) fast = now + 400;
    if (now < fast) requestAnimationFrame(follow); else setTimeout(follow, 200);
  };
  setTimeout(follow, 200);
  setTimeout(() => el.remove(), ms + 200); // janela escondida: o quadro seguinte não vem
  return el;
}
