// Track · casinha do mascote: nome, loja (ossinhos), armário e extrato.
// Abre ao clicar no cachorro do cartão lateral. Overlay próprio (abaixo do #modal).
// Abas: Guarda-Roupa (o cachorro), Loja (só o que não é seu), Casinha; o saldo 🦴 abre o extrato.
import { gen, icon, S, api, h, $, toast, gameToasts, renderLevel, petState, dogMascot, confirmBox, todayISO, petAsleep, fmtDate, petMood, myPet } from "./core.js";
import { MARK, clearMark, putMark } from "./pranks.js";
import { BARE, mascot, onClock, petPose, petReact, petUp, LEVELS, COLORS, MARKS, EYE_COLORS, COLLARS, decoMini, coat, BREEDS } from "./mascot.js";
import { dogHead } from "./dogart.js";
import { houseBase } from "./petground.js";
import { petPlay } from "./petplay.js";
import { petScene, SEATS } from "./petscene.js";
import { petAlone, petBubble, petJoke, petLight, petStill as still, setMood } from "./petlife.js";
import { moodOf, moodText, myMood, pleaseMine, reply, want } from "./petmood.js";

let wrap = null;
const isCollar = (id) => /^collar_/.test(id || "");
let loading = false;
let tab = "closet";
let slotFilter = "all";
let progTimer = 0;

// casinha: modelo, telhado, parede e placa (ids iguais aos de pet.py; um teste confere)
const ROOFS = { vermelho: ["#e24b4a", "#ff7a6e"], azul: ["#3e7be0", "#7aa8ff"], verde: ["#2f9e5b", "#6fd39a"],
  roxo: ["#7c5cff", "#a993ff"], laranja: ["#f08a24", "#ffb46b"], grafite: ["#4a4f5c", "#7d8494"] };
const WALLS = { madeira: ["#d9a066", "#b97f45"], branca: ["#f4efe6", "#d3c9b8"], azul: ["#a9c8ec", "#82a5d0"],
  rosa: ["#f3b6c4", "#d68e9e"], verde: ["#b9dfb0", "#90bf86"], cinza: ["#c3c7cf", "#9da2ad"] };
const STYLES = { classica: "Clássica", chale: "Chalé", castelo: "Castelinho", iglu: "Iglu", arvore: "Casa na árvore", mansao: "Mansão", foguete: "Foguete" };
// lá dentro: deitado na porta, cabeça apoiada nas patas, nas cores dele (raça/cor/marcas/orelhas).
// Acordado pisca de vez em quando; dormindo (fechou o dia) fica de olho fechado e solta um "z".
function lyingDog(pet) {
  const breed = BREEDS[pet?.breed] ? pet.breed : "vira", id = `lie${++lieN}`;
  const { head, c } = dogHead(breed, coat(breed, pet?.color, pet?.extra || {}), id);
  const sleep = pet?.asleep ?? petAsleep(), ln = `stroke="${c.ink}" stroke-width="1.6"`;
  const paw = (x) => `<ellipse cx="${x}" cy="140.5" rx="7" ry="3.8" fill="${breed === "salsicha" || breed === "pug" ? c.fur : c.white}" ${ln}/><path d="M${x - 2} 139.5v3M${x + 2} 139.500v3" stroke="${c.ink}" stroke-width="1"/>`;
  return `<g class="ph-peek${sleep ? " zz" : ""}">
    <path d="M52 143C50 130 60 124 80 124C100 124 110 130 108 143Z" fill="${c.body}" ${ln}/><path d="M102 138q10-2 9-11" fill="none" stroke="${c.ink}" stroke-width="7" stroke-linecap="round"/><path d="M102 138q10-2 9-11" fill="none" stroke="${c.fur}" stroke-width="4" stroke-linecap="round"/>
    <g transform="translate(43 88) scale(.37)">${head}</g>${paw(66)}${paw(94)}
    ${sleep ? `<text x="102" y="106" font-size="10" font-weight="800" font-family="Segoe UI, sans-serif" fill="#cfd6ff" class="ph-z">z</text>` : ""}
  </g>`;
}
let lieN = 0;
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
// peças da casinha: tábuas, telhado de telhas, janela acesa e sombra embaixo do telhado
const HK = "#54291a";
const hs = (w = 2.6) => `stroke="${HK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`;
const planks = (x, y, w, hh, wall, line, step = 14) => `<rect x="${x}" y="${y}" width="${w}" height="${hh}" rx="3" fill="${wall}" ${hs(2.8)}/><path d="${Array.from({ length: Math.floor((hh - 4) / step) }, (_, i) => `M${x + 2} ${y + (i + 1) * step}h${w - 4}`).join("")}" stroke="${line}" stroke-width="2.2"/>
    <path d="${Array.from({ length: Math.floor(hh / step) }, (_, i) => `M${x + (i % 2 ? w * 0.8 : w * 0.12)} ${y + i * step + 2}v${step - 3}`).join("")}" stroke="${line}" stroke-width="1.8"/><path d="M${x + w - 12} ${y + 2}h10.5v${hh - 4}h-10.5z" fill="#000" opacity=".13"/><path d="M${x + 4} ${y + 6}v${hh - 14}" stroke="#fff" stroke-width="2.4" opacity=".4" stroke-linecap="round"/>`;
const gable = (d, shadeD, id, roof, roofHi, rows) => `<clipPath id="${id}"><path d="${d}"/></clipPath><path d="${d}" fill="${roof}" ${hs(3)}/><g clip-path="url(#${id})"><path d="${rows.map((y, r) => Array.from({ length: 16 }, (_, i) => `M${-8 + i * 12 + (r % 2) * 6} ${y}a6 5 0 0 0 12 0`).join("")).join("")}" fill="none" stroke="#000" stroke-opacity=".24" stroke-width="1.8"/><path d="${shadeD}" fill="#000" opacity=".17"/></g><path d="${d}" fill="none" ${hs(3)}/>`;
const lit = (x, y, w, hh) => `<rect x="${x}" y="${y}" width="${w}" height="${hh}" rx="2" fill="#ffe08a" ${hs(2.2)}/><path d="M${x + 2} ${y + 2}h${w * 0.5}l-${w * 0.4} ${hh * 0.6}z" fill="#fff" opacity=".6"/><path d="M${x + w / 2} ${y}v${hh}M${x} ${y + hh / 2}h${w}" stroke="${HK}" stroke-width="1.6"/><rect x="${x - 2.5}" y="${y + hh - 1}" width="${w + 5}" height="4" rx="1.5" fill="#fff" ${hs(1.6)}/>`;
const bush = (x, k = 1) => `<g transform="translate(${x} 146) scale(${k})"><path d="M-16 0C-22 -8 -12 -14 -8 -11C-6 -19 6 -19 8 -11C14 -14 21 -7 16 0Z" fill="#5cb85a" ${hs(1.8)}/><path d="M16 0H-8C4 -2 10 -6 8 -11C14 -14 21 -7 16 0Z" fill="#37893f"/><circle cx="-6" cy="-7" r="1.8" fill="#ff8fb1"/><circle cx="5" cy="-5" r="1.8" fill="#fff"/></g>`;
let houseN = 0;
// `base` = o pé da casinha conforme o chão (petground.js); "grass" = os arbustos de sempre
export function houseSVG(house = {}, name = "", pet = null, base = "grass") {
  const [roof, roofHi] = ROOFS[house.roof] || ROOFS.vermelho;
  const [wall, line] = WALLS[house.wall] || WALLS.madeira;
  const st = STYLES[house.style] ? house.style : "classica", id = `hs${++houseN}`;
  const plateTxt = name ? `<text x="80" y="54.5" text-anchor="middle" font-size="${name.length > 8 ? 7 : 9}" font-weight="800" font-family="Segoe UI, sans-serif" fill="${HK}">${esc(name.slice(0, 12))}</text>` : "";
  const plate = house.plate !== false ? `<path d="M66 46v-6M94 46v-6" ${hs(1.8)}/><rect x="56" y="44" width="48" height="14" rx="4" fill="#e9c79a" ${hs(2)}/><path d="M60 46.5h38" stroke="#fff" stroke-width="1.6" opacity=".7" stroke-linecap="round"/>${plateTxt}` : "";
  const door = `<path d="M46 145V104a34 34 0 0 1 68 0V145Z" fill="${roofHi}" ${hs(2.4)}/><path d="M51 145V104a29 29 0 0 1 58 0V145Z" fill="#3a2418" ${hs(2)}/><path d="M51 145V104a29 29 0 0 1 58 0c-8-16-40-18-50 2v39z" fill="#1f120b" opacity=".6"/>
    ${pet === false ? "" : lyingDog(pet)}<path d="M44 144.5H116" ${hs(3.4)}/>`;
  const build = SPECIAL[st]({ roof, roofHi, wall, line, id });
  return `<svg viewBox="0 -12 160 162" class="ph-house" aria-hidden="true">
  <ellipse cx="80" cy="145" rx="78" ry="5.5" fill="#000" opacity=".18"/>${build}${door}${plate}${base === "grass" ? bush(14, 0.8) + bush(149, 0.62) : houseBase(base)}
</svg>`;
}

// cada modelo: mesma porta (46-114, até y 145) e placa (y 44-58)
const FRONT = "M20 70L80 16L140 70Z", ROOF = "M2 72L80 4L158 72L148 82L80 24L12 82Z";
const cottage = ({ roof, roofHi, wall, line, id }, rows = [30, 42, 54, 66, 78]) => `${planks(20, 62, 120, 82, wall, line)}<path d="${FRONT}" fill="${wall}"/><path d="M44 50h72M30 62h100" stroke="${line}" stroke-width="2.2"/><path d="M22 70L80 20L138 70v9L80 32L22 79Z" fill="#000" opacity=".16"/>
    ${gable(ROOF, "M80 4L158 72L148 82L80 24Z", id + "r", roof, roofHi, rows)}<path d="M12 69L78 11" stroke="${roofHi}" stroke-width="3.4" stroke-linecap="round"/>`;
const SPECIAL = {
  classica: (c) => cottage(c),
  chale: (c) => `<path d="M112 42V14h17v44z" fill="#c9785a" ${hs(2.6)}/><path d="M112 24h8M120 33h9M112 33h4" stroke="#8a4126" stroke-width="1.8"/><rect x="108" y="9" width="25" height="8" rx="2" fill="#e0987a" ${hs(2.2)}/>
      <g class="ph-smoke" fill="#e3e6ec" opacity=".85"><circle cx="120" cy="3" r="4.5"/><circle cx="127" cy="-5" r="3.4"/></g>${cottage(c)}${lit(121, 92, 13, 20)}${lit(26, 92, 13, 20)}<path d="M20 86L80 36L140 86" fill="none" stroke="#fff" stroke-width="3" stroke-dasharray="1 7" stroke-linecap="round" opacity=".7"/>`,
  castelo: ({ roof, roofHi, wall, line }) => `<path d="M16 145V62h128v83z" fill="${wall}" ${hs(2.8)}/><path d="M36 76h14M60 70h12M92 72h14M36 92h10M114 92h12M38 118h8M116 116h10" stroke="${line}" stroke-width="5" stroke-linecap="round"/><path d="M30 62v-12h12v7h12v-7h12v7h28v-7h12v7h12v-7h12v12z" fill="${wall}" ${hs(2.6)}/>
      ${[[2, 30], [128, 158]].map(([a, b]) => `<path d="M${a} 145V48h${b - a}v97z" fill="${wall}" ${hs(2.8)}/><path d="M${b - 9} 50h7.5v94h-7.5z" fill="#000" opacity=".14"/><path d="M${a + 8} 92h8M${a + 12} 118h9M${a + 5} 72h7" stroke="${line}" stroke-width="4.4" stroke-linecap="round"/><path d="M${a - 3} 49L${(a + b) / 2} 10L${b + 3} 49Z" fill="${roof}" ${hs(2.8)}/><path d="M${(a + b) / 2} 10L${b + 3} 49H${(a + b) / 2 + 5}Z" fill="#000" opacity=".18"/><path d="M${a + 4} 44L${(a + b) / 2 - 2} 19" stroke="${roofHi}" stroke-width="3" stroke-linecap="round"/><path d="M${(a + b) / 2} 11V-5" ${hs(2.2)}/><path d="M${(a + b) / 2 + 1} -5l11 4-11 4z" fill="#ffd54a" ${hs(1.6)}/><path d="M${(a + b) / 2 - 5} 68v-7a5 5 0 0 1 10 0v7z" fill="#ffe08a" ${hs(1.8)}/>`).join("")}`,
  iglu: ({ roof, id }) => `<clipPath id="${id}i"><path d="M4 145C2 30 158 30 156 145Z"/></clipPath><path d="M4 145C2 30 158 30 156 145Z" fill="#f2f8ff" ${hs(2.8)}/><g clip-path="url(#${id}i)"><path d="M122 40C170 70 164 130 158 150H128C140 110 138 70 122 40Z" fill="#b9d0ea" opacity=".75"/><path d="M0 122q80 10 160 0M6 100q74 9 148 0M18 80q62 8 124 0M34 64q46 6 92 0M28 122v24M134 122v24M46 100v24M112 101v22M20 101v21M140 100v22M64 82v18M96 83v18M38 82v19M124 81v19M80 64v18M54 64v16M106 64v16" stroke="#9fbcdc" stroke-width="2.2" fill="none"/></g>
      <path d="M26 106C33 92 45 81 60 75" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M80 59V24" ${hs(2.4)}/><path d="M81 24l20 7-20 7z" fill="${roof}" ${hs(2)}/><path d="M36 145V110a44 40 0 0 1 88 0V145" fill="#dceafa" ${hs(2.6)}/>`,
  arvore: ({ roof, roofHi, wall, line, id }) => `<path d="M58 146C66 130 66 110 62 92H98C94 110 94 130 104 146Z" fill="#8a5a2b" ${hs(2.6)}/><path d="M90 92h8c-4 18-4 38 6 54h-12c-4-18-4-36-2-54z" fill="#5c3716"/>
      <path d="M2 46C-8 26 10 8 26 12C32 -12 66 -16 80 -4C96 -16 128 -10 134 12C152 8 168 28 158 46C164 62 146 72 132 66H28C14 72 -4 62 2 46Z" fill="#57b356" ${hs(2.6)}/><path d="M134 12C152 8 168 28 158 46C164 62 146 72 132 66H96C130 62 142 40 134 12Z" fill="#37893f"/><path d="M14 34C14 24 20 19 28 18M42 2C50 -5 60 -6 68 -3" stroke="#a5e08d" stroke-width="4" fill="none" stroke-linecap="round"/>
      ${planks(20, 50, 120, 94, wall, line)}${gable("M6 60L80 8L154 60L146 70L80 27L14 70Z", "M80 8L154 60L146 70L80 27Z", id + "r", roof, roofHi, [26, 38, 50, 62])}<path d="M16 58L78 14" stroke="${roofHi}" stroke-width="3" stroke-linecap="round"/>${lit(25, 88, 15, 18)}${lit(120, 88, 15, 18)}<path d="M28 136h8M124 136h8" stroke="${line}" stroke-width="2"/>
      <circle cx="24" cy="20" r="3" fill="#ff6b6b"/><circle cx="138" cy="30" r="3" fill="#ff6b6b"/><circle cx="110" cy="2" r="3" fill="#ff6b6b"/>`,
  mansao: ({ roof, roofHi, wall, line, id }) => `${planks(3, 72, 154, 73, wall, line, 18)}${gable("M-2 76L24 40H136L162 76Z", "M120 40H136L162 76H134Z", id + "a", roof, roofHi, [52, 64, 76])}<path d="M28 45h60" stroke="${roofHi}" stroke-width="3" stroke-linecap="round"/><path d="M8 79h144v4H8z" fill="#000" opacity=".16"/>
      <path d="M40 74L80 24L120 74Z" fill="${wall}" ${hs(2.8)}/>${gable("M32 76L80 14L128 76H116L80 32L44 76Z", "M80 14L128 76H116L80 32Z", id + "b", roof, roofHi, [32, 44, 56, 68])}${lit(10, 90, 19, 26)}${lit(131, 90, 19, 26)}
      ${[35, 117].map((x) => `<path d="M${x} 78h8v67h-8z" fill="#fff" ${hs(2)}/><path d="M${x + 5} 79h2.5v65h-2.5z" fill="#cfd3dc"/><rect x="${x - 2.5}" y="73" width="13" height="6" rx="1.5" fill="#fff" ${hs(1.8)}/>`).join("")}`,
  foguete: ({ roof, roofHi, wall }) => `<path d="M30 96C10 108 2 126 4 145H32Z" fill="${roof}" ${hs(2.8)}/><path d="M130 96C150 108 158 126 156 145H128Z" fill="${roof}" ${hs(2.8)}/><path d="M140 106C152 118 157 132 156 145H142Z" fill="#000" opacity=".2"/><path d="M12 136C13 126 17 118 24 111" stroke="${roofHi}" stroke-width="3.4" fill="none" stroke-linecap="round"/>
      <path d="M28 145C18 90 34 20 80 -10C126 20 142 90 132 145Z" fill="${wall}" ${hs(2.8)}/><path d="M104 14C126 44 138 94 131 143H112C122 96 120 46 104 14Z" fill="#000" opacity=".13"/><path d="M36 100C34 74 40 50 52 30" stroke="#fff" stroke-width="4" opacity=".5" fill="none" stroke-linecap="round"/>
      <path d="M46 22C56 8 66 -2 80 -10C94 -2 104 8 114 22C94 32 66 32 46 22Z" fill="${roof}" ${hs(2.8)}/><path d="M94 0C102 6 108 13 113 21C106 25 99 27 92 28C98 18 98 8 94 0Z" fill="#000" opacity=".2"/><path d="M58 17C64 10 69 5 76 1" stroke="${roofHi}" stroke-width="3" fill="none" stroke-linecap="round"/>
      ${[38, 122].map((x) => `<circle cx="${x}" cy="82" r="7.5" fill="#9fd8ff" ${hs(2.4)}/><circle cx="${x - 2}" cy="79.5" r="2" fill="#fff"/>`).join("")}<path d="M27 134h106" ${hs(2)}/>`,
};

function mood(pet) {
  if (petAsleep()) return "Zzz… fechamos o dia. Até amanhã! 💤";
  const today = todayISO();
  const done = S.tasks.filter((t) => t.completed_at?.startsWith(today)).length;
  const late = S.tasks.filter((t) => !t.completed_at && t.due_date && t.due_date < today).length;
  const hour = new Date().getHours(), now = petMood(), many = (pet.dogs || []).length > 1;
  if (now.kind === "m-miss") return many ? "Que saudade! A gente contou os dias. 🥹" : "Que saudade! Contei os dias. 🥹";
  if (now.kind === "m-anx") return `${now.due === 1 ? "Aquele prazo de hoje ainda está aberto" : `Ainda tem ${now.due} prazos para hoje`}. Vamos juntos? 🐾`;
  if (now.kind === "m-pride") return "Tudo de hoje pronto. Que orgulho! 🏅";
  if (now.kind === "m-sleepy") return "Uáááh… já é noite. Bora descansar? 🌙";
  if (now.kind === "sad") return `${pet.name || gen(pet, "Ele", "Ela")} está meio ${gen(pet, "cabisbaixo", "cabisbaixa")} com ${late} atrasadas. Uma já anima! 🥺`;
  if (done >= 5) return "Que dia! Você está voando hoje. 🚀";
  if (done >= 3) return "Hoje a gente arrasou! 🎉";
  if (late) return `Bora tirar ${late === 1 ? "aquela atrasada" : "uma das atrasadas"}? Eu ajudo! 🐾`;
  if (!done && hour < 12) return "Bom dia! Por qual tarefa a gente começa?";
  if (done) return "Boa! Mais uma e eu ganho um petisco. 🦴";
  const own = { "m-hungry": "Bateu uma fome… tem um ossinho? 🦴", "m-play": "Bora brincar? Joga alguma coisa! 🎾", "m-cuddle": "Hoje eu quero carinho. 🥰", "m-calm": "Que dia tranquilo… 😌" }[myMood(pet.dog)];
  if (own) return own;
  return pet.name ? `${pet.name} está aqui torcendo por você!` : "Tô aqui torcendo por você!";
}

const REASON = { tarefa: "Tarefa concluída", reaberta: "Tarefa reaberta", conquista: "Conquista", desafio: "Desafio",
  compra: "Compra", "missão": "Missão do dia", "baú": "Baú semanal", "boas-vindas": "Boas-vindas (o que você já tinha feito)", teste: "Ajuste", recuperado: "Recuperados de antes de zerar", presente: "Presente de Natal 🎁" };

export async function openPetHouse(startTab) {
  if (wrap || loading) return;
  loading = true;
  let pet;
  try { pet = await api("GET", "/api/pet"); } finally { loading = false; }
  if (wrap || !pet) return;
  if (startTab) tab = startTab;
  pet.house ||= {};
  pet.extra ||= {};

  // brincar: clicar nele reage; clicar na casinha faz ele entrar ou sair
  const say = (t) => { const b = head.querySelector(".ph-bubble"); if (b) b.textContent = t; };
  const who = () => pet.name || gen(pet, "Ele", "Ela");
  const LINES = [() => "Au au! 🐶", () => "Cócegas não! 😆", () => "Tô de olho nas suas pendências 👀",
    () => "Mais uma tarefa e a gente comemora! 🎉", () => `${who()} quer um ossinho… 🦴`, () => "Bora que hoje rende! 💪"];
  function poke(st) {
    if (st.guest) { petReact("happy", st.el); say(`${st.pet.name} veio brincar! 🐾`); petBubble(scene.el, st.el, reply(kindOf(st.pet)), 3000); return; }
    if (st.inside || st.walking) return;
    if (petAsleep()) say(`Shh… está dormindo. Conclua uma tarefa e ${gen(st.pet, "ele", "ela")} acorda. 💤`);
    else {
      petReact(["happy", "tilt", "proud"][Math.floor(Math.random() * 3)], st.el);
      scene.out().filter((x) => x !== st).forEach((x, i) => setTimeout(() => petReact("tilt", x.el), 240 + i * 120));
      say(LINES[Math.floor(Math.random() * LINES.length)]());
      petBubble(scene.el, st.el, reply(kindOf(st.pet)), 3000);
    }
    if (st.id !== pet.dog) useDog(st.id); // a direita passa a mostrar as roupas deste
  }
  const scene = petScene({ onDog: poke, onBowl: (kind, pot) => play.dine(kind, pot), onHouse: () => !play.busy(),
    onMove: (st, way) => say(way === "in" ? `${st.pet.name || gen(st.pet, "Ele", "Ela")} entrou na casinha. Clique nela para chamar de volta.` : petAsleep() ? "Saiu, mas continua com sono… 💤" : "Voltei! 🐾") });
  // ---- posição escolhida pela pessoa, uma por cachorro; "" = livre (ele faz o que quiser)
  const poseKey = (id) => `track.pet.pose.${id || "1"}`;
  const poseOf = (id) => { try { return JSON.parse(localStorage.getItem(poseKey(id))) || {}; } catch { return {}; } };
  function hold(st, el = st.el.querySelector(".mascot.live"), quick = false) { // deixa na posição pedida
    const { pose, right } = poseOf(st.id);
    if (!el || st.pet.guest || petAsleep() || st.inside || st.walking) return;
    if (pose) { const p = /stand|walk/.test(pose) ? "" : pose; if ((el.pose || "") !== p) { el.petStop?.(); petPose(el, p, quick); } }
    if (right != null && pose !== "walk") el.classList.toggle("turn", (el.querySelector(".pup").dataset.dir === "1") !== right);
  }
  const POSES = [["stand", "Em pé", ""], ["walk", "Andando", ""], ["sit", "Sentado", "sit"], ["front", "Sentado de frente", "front"], ["rear", "De costas", "rear"], ["lie", "Deitado", "lie"], ["back", "Barriga para cima", "back"]];
  // botão ao lado do Carinho; a lista abre embaixo da barra, sem tampar o cachorro
  const poseMenu = h("div", { class: "ph-poses", role: "group", "aria-label": "Posição do cachorro", hidden: true });
  const poseBtn = h("button", { type: "button", class: "ph-pose-btn", title: "Posição do cachorro", "aria-label": "Posição do cachorro", "aria-expanded": "false", onclick: () => openPoses(poseMenu.hidden) }, "Pose", icon("down", 14));
  const playBox = () => h("div", { class: "ph-stage" }, play.el, poseMenu);
  const away = (e) => { if (!poseBtn.isConnected || !e.target.closest?.(".ph-poses, .ph-pose-btn")) openPoses(false, false); };
  function openPoses(on, focus = true) {
    if (on) drawPoses();
    poseMenu.hidden = !on;
    poseBtn.setAttribute("aria-expanded", String(on));
    document[on ? "addEventListener" : "removeEventListener"]("pointerdown", away, true);
    if (focus) (on ? poseMenu.querySelector("button.on") || poseMenu.querySelector("button") : poseBtn).focus();
  }
  function drawPoses() {
    const now = poseOf(pet.dog), dir = now.right ?? (scene.get(pet.dog)?.el.querySelector(".pup")?.dataset.dir === "1");
    const set = (patch) => {
      const next = { ...poseOf(pet.dog), ...patch };
      localStorage.setItem(poseKey(pet.dog), JSON.stringify(next));
      const st = scene.get(pet.dog), el = st?.el.querySelector(".mascot.live");
      if (petAsleep()) say("Está dormindo. Quando acordar, fica nessa posição. 💤");
      else if (el && !play.busy()) { if (!next.pose) petUp(el); else { el.petRun = null; el.classList.remove(...[...el.classList].filter((c) => /^(nap|do-\w+)$/.test(c))); } hold(st, el); }
      const at = [...poseMenu.querySelectorAll("button")].indexOf(document.activeElement);
      drawPoses();
      if (at >= 0) poseMenu.querySelectorAll("button")[at]?.focus();
    };
    const b = (on, title, fn, ...kids) => h("button", { type: "button", class: on ? "on" : "", "aria-pressed": String(on), "aria-label": title, onclick: fn }, ...kids);
    const side = /front|rear/.test(now.pose || "");
    const pick = (patch) => () => { set(patch); openPoses(false); };
    poseMenu.replaceChildren(h("b", {}, pet.name ? `Posição · ${pet.name}` : "Posição"),
      b(!now.pose, "Livre: ele senta, deita e anda sozinho", pick({ pose: "", right: null }), h("span", { class: "ph-pose-i" }, "🐾"), "Livre"),
      ...POSES.map(([id, title, p]) => b(now.pose === id, title, pick({ pose: id }), h("span", { class: "ph-pose-i" }, mascot(1, 30, "", { look: BARE, outfit: { bg: "none" }, breed: pet.breed || "vira", color: pet.color || "", extra: pet.extra || {}, gender: pet.gender || "", pose: p })), title)),
      h("div", { class: "ph-side" }, ...[["◀ Esquerda", "Virado para a esquerda", false], ["Direita ▶", "Virado para a direita", true]].map(([t, title, r]) => b(!side && now.pose !== "walk" && dir === r, title, () => set({ right: r, ...(now.pose && !side && now.pose !== "walk" ? {} : { pose: "stand" }) }), t))));
  }
  let dlg = null;
  let play = null; // barra "Brincar" (petplay.js)
  let guests = []; // cachorros dos colegas em visita
  let host = { nick: "", jokes: false }; // como a equipe me vê, para as piadas com as visitas
  const kindOf = (d) => (d.guest ? d.mood : myMood(d.id, guests.length > 0));
  const moodChip = h("span", { class: "pv-mood" });
  const mine = () => scene.get(pet.dog)?.el || scene.el; // o botão do escolhido
  // todos os cachorros, com o escolhido como está agora na tela (trocas ainda não confirmadas)
  const all = () => ((pet.dogs || []).length ? pet.dogs : [{ id: pet.dog || "1" }]).map((d) => d.id === (pet.dog || "1")
    ? { ...d, id: pet.dog || "1", name: pet.name, look: pet.look, outfit: pet.outfit, breed: pet.breed, color: pet.color, extra: pet.extra, gender: pet.gender } : d);
  const drawDog = (animate) => {
    const pv = tab === "shop" && !ledger ? picked : null; // experimentando na loja
    const dogs = all(), home = { ...pet.outfit };
    if (pv && !pv.home) {
      if (isHouse(pv.slot) || pv.slot === "bg") home[pv.slot] = pv.id;
      else dogs.forEach((d) => { if (d.id === pet.dog) d.outfit = { ...d.outfit, [pv.slot]: pv.id }; });
    }
    const look = dogs[0].look || 0;
    const seat = guests.slice(0, SEATS - dogs.length); // as visitas ficam ao lado deles
    scene.draw({ level: pet.level, dogs: [...dogs, ...seat], outfit: home, look: dogs.length > 1 && look < 0 ? 0 : look, active: pet.dog, asleep: petAsleep(),
      house: pv?.home ? { ...pet.house, style: pv.home } : pet.house, // experimentar casinha
      moods: Object.fromEntries([...dogs, ...seat].map((d) => [d.id, kindOf(d)])),
      dressKey: JSON.stringify([marks.map((m) => m.id), dogs[0].id]), dress: (el, st) => {
        setMood(el, kindOf(st.pet));
        hold(st, el, true);
        if (st.id === dogs[0].id) drawMarks(st.el);
      } });
    dlg?.classList.toggle("many", dogs.length + seat.length > 1);
    moodChip.textContent = moodText(myMood(pet.dog, guests.length > 0), pet.gender);
    if (animate) petReact(animate, mine());
    scene.list().filter((st) => !st.pet.guest).forEach((st) => play?.bind(st));
    if (!poseMenu.hidden) drawPoses();
    play?.redraw(); // brinquedo comprado aparece na hora para brincar
  };
  // o que as travessuras dos colegas deixaram (o mesmo que aparece no pódio): fica no primeiro cachorro
  let marks = [];
  function drawMarks(dog) {
    for (const m of marks) if (MARK[m.kind]) putMark(m.kind, dog, null, { id: m.id, title: MARK[m.kind][3], onClick: !m.mine ? null
      : (els) => clearMark(m, els, () => { marks = marks.filter((x) => x !== m); drawDog("happy"); }) });
  }
  // ---- vários cachorros: trocar, adotar e remover
  async function dogCall(method, url, after, react = "out") {
    if (scene.list().some((st) => st.walking) || play?.busy()) { say("Espera a brincadeira acabar! 🐾"); return; }
    if (document.activeElement === nameIn) nameIn.blur(); // nome digitado é do cachorro de antes
    await line;
    try {
      const p = await queue(() => api(method, url));
      picked = null;
      apply(p, react);
      nameIn.value = p.name;
      after?.(p);
    } catch { /* o api() já avisou */ }
  }
  const useDog = (id) => dogCall("POST", `/api/pet/dogs/${id}/use`, null, null);
  const addDog = () => dogCall("POST", "/api/pet/dogs", (p) => {
    ledger = false; tab = "closet"; vis = "breed"; later(draw);
    toast("🐶 Chegou mais um!", `Agora são ${p.dogs.length}. Dê um nome e escolha a raça e as cores.`, { kind: "gold", ms: 4000 });
    nameIn.focus();
  });
  async function removeDog() {
    const n = pet.name || "este cachorro";
    if (!await confirmBox(`Remover ${n}?`, `${pet.name ? pet.name : "Ele"} sai da casinha: nome, raça, cores e o que estava vestindo. Os itens comprados, os ossinhos e o nível continuam seus.`, "Remover", true)) return;
    dogCall("DELETE", `/api/pet/dogs/${pet.dog}`);
  }
  const dogBar = h("div", { class: "ph-dogs", role: "group", "aria-label": "Seus cachorros" });
  function drawDogs() {
    const list = pet.dogs || [];
    dogBar.replaceChildren(...(list.length > 1 ? list.map((d) => {
      const on = d.id === pet.dog, now = on ? { ...d, ...pet } : d;
      return h("button", { type: "button", class: "ph-dogchip" + (on ? " on" : ""), "aria-pressed": String(on), title: now.name || "Sem nome",
        onclick: () => { if (!on) useDog(d.id); } }, dogMascot(now, pet.level, 30), h("span", {}, now.name || "Sem nome"));
    }).concat(h("button", { type: "button", class: "ph-dogchip bye", title: `Tirar ${pet.name || "este cachorro"} da casinha`, onclick: removeDog }, `✕ Remover ${pet.name || "este"}`)) : []), ...(list.length < (pet.max_dogs || 4) ? [h("button", { type: "button", class: "ph-dogchip add", title: "Ter mais um cachorro (grátis; ossinhos, itens e nível são de todos)", onclick: addDog }, "＋ ", list.length > 1 ? "Outro" : "Mais um cachorro")] : []));
  }
  // O menu, o Progresso e o Ranking ficam atrás da casinha: só são refeitos ao fechar (0.8.3). Refazer tudo a cada
  // clique em raça ou cor ocupava o processador do PC da empresa e chegava a piscar a tela.
  let behind = false;
  const saveLocal = () => {
    S.progress = { ...(S.progress || {}), wallet: pet.wallet,
      pet: petState(pet) };
    behind = true;
  };
  const settled = () => { behind = true; };
  function flush() {
    if (!behind) return;
    behind = false;
    renderLevel();
    document.querySelector(".lvl-badge .lvl-pet")?.replaceChildren(myPet(96));
    document.dispatchEvent(new CustomEvent("track:pet", { detail: pet, cancelable: true }));
    if (S.view === "progress") { clearTimeout(progTimer); progTimer = setTimeout(() => S.actions.render(), 60); }
  }
  // o cachorro muda primeiro; a loja/armário (dezenas de desenhos) é refeita no quadro seguinte.
  // Antes refazia tudo e só depois o cachorro: num PC mais lento o cenário demorava a aparecer.
  const later = (fn) => requestAnimationFrame(() => setTimeout(fn, 0));
  const apply = (p, react) => {
    seq++;
    pet = confirmed = p;
    drawDog(react);
    saveLocal(); settled();
    gameToasts(p.reward);
    later(draw);
  };
  // troca na hora, confirma no servidor; se der erro, volta ao que era
  const look = (k) => JSON.stringify([k.outfit, k.look, k.breed, k.color, k.gender, k.house, k.extra]);
  // Cliques seguidos: os pedidos vão em fila e só a resposta do último vale (a de um clique anterior
  // desfazia a troca por um instante).
  let seq = 0, line = Promise.resolve(), confirmed = pet;
  const queue = (fn) => { const p = line.then(fn); line = p.catch(() => {}); return p; };
  async function change(patch, send, react) { // `send` = o que vai para o servidor (`body` é a lista da direita)
    const my = ++seq;
    pet = { ...pet, ...patch };
    drawDog(react);
    // só vestiu ou tirou: os desenhos da lista não mudam, basta a etiqueta (na hora)
    const onlyWear = Object.keys(patch).every((k) => k === "outfit");
    if (onlyWear && !isCollar(patch.outfit.neck) && !body.querySelector(".ph-collar")) markWorn();
    else if (patch.breed && body.querySelector(".ph-breeds")) markOn(".ph-breed", pet.breed); // os desenhos da lista não mudam
    else if (!("gender" in patch) && body.querySelector(".ph-colors")) markColors();
    else later(draw);
    saveLocal();
    try {
      const p = await queue(() => api("PATCH", "/api/pet", send));
      confirmed = p;
      gameToasts(p.reward);
      if (my !== seq) return;
      const same = look(p) === look(pet);
      pet = p;
      if (!same) { drawDog(); saveLocal(); later(draw); }
      settled();
    } catch (e) {
      toast("Não deu para trocar", e.message, { kind: "err" });
      if (my !== seq) return;
      pet = confirmed;
      drawDog(); saveLocal(); later(draw);
    }
  }

  const nameIn = h("input", { class: "ph-name", value: pet.name, maxlength: 24, placeholder: "Dê um nome ao seu filhote",
    "aria-label": "Nome do mascote" });
  const saveName = async () => {
    const v = nameIn.value.trim();
    if (v === pet.name) return;
    try {
      apply(await queue(() => api("PATCH", "/api/pet", { name: v })), "happy");
      if (v) toast(`🐶 Oi, ${v}!`, "Nome salvo.", { kind: "ok", ms: 2200 });
    } catch (e) { toast("Não deu para salvar o nome", e.message, { kind: "err" }); }
  };
  nameIn.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); nameIn.blur(); } });
  nameIn.addEventListener("blur", saveName);

  // ---------- lado direito (0.5.9): 3 abas + saldo; uma coisa por vez, no estilo de loja de jogo ----------
  // Loja = só o que ainda não é seu (clicar experimenta; a barra de baixo compra).
  // Visual = o cachorro (roupas que você tem, raça, cores). Casinha = modelo, cores e enfeites.
  // Ossinhos = clicar no saldo (extrato e como ganhar).
  let picked = null; // item da loja que ele está experimentando
  let ledger = false;
  if (!["shop", "closet", "house"].includes(tab)) tab = "closet";

  // ranking zerado pela equipe: o saldo que a pessoa tinha volta uma vez (não conta no ranking)
  let lost = 0;
  api("GET", "/api/pet/lost").then((r) => { lost = r.amount || 0; if (lost && wrap) draw(); }).catch(() => {});
  const lostBox = () => !lost ? null : h("div", { class: "ph-lost" },
    h("div", {}, h("b", {}, `Você tinha 🦴 ${lost} quando o ranking foi zerado`),
      h("small", {}, "É o que você ganhou menos o que já gastou. Volta só para a loja: não conta no ranking nem no XP.")),
    h("button", { type: "button", class: "btn primary", onclick: async (e) => {
      e.currentTarget.disabled = true;
      try {
        const p = await queue(() => api("POST", "/api/pet/recover"));
        lost = 0;
        toast(`🦴 +${p.recovered} de volta!`, `Saldo: 🦴 ${p.wallet}`, { kind: "gold", ms: 4000 });
        apply(p, "happy");
      } catch { draw(); }
    } }, "Recuperar"));

  const head = h("div", { class: "ph-info" });
  const top = h("div", { class: "ph-top" });
  const body = h("div", { class: "ph-body" });
  const buyBar = h("div", { class: "ph-buy", hidden: true });

  function drawInfo() {
    drawDogs();
    const title = LEVELS[Math.min(pet.level, LEVELS.length) - 1][0];
    head.replaceChildren(
      h("p", { class: "ph-bubble" }, mood(pet)), moodChip,
      h("p", { class: "ph-stats" }, pet.gender ? h("span", { class: `ph-g ${pet.gender}`, title: gen(pet, "Macho", "Fêmea") }, gen(pet, "♂ ", "♀ ")) : null, h("b", {}, `Nível ${pet.level}`), ` · ${title} · juntos há ${pet.days} ${pet.days === 1 ? "dia" : "dias"}`));
  }

  const isHouse = (k) => ["rug", "bowl", "deco"].includes(k);
  const shared = (k) => isHouse(k) || k === "bg"; // da casinha: vale para todos os cachorros
  const slotName = (k) => k === "home" ? "Casinha" : pet.slots.find((s) => s.key === k)?.name || k;
  const FAM = [["all", "Tudo"], ["wear", "Roupas"], ["toy", "Brinquedos"], ["bg", "Cenários"], ["home", "Casinha"]];
  const famOf = (slot) => (["head", "face", "neck", "body"].includes(slot) ? "wear" : isHouse(slot) || slot === "home" ? "home" : slot);
  if (!FAM.some(([k]) => k === slotFilter)) slotFilter = "all";

  // roupas femininas, masculinas ou unissex: só um filtro, qualquer cachorro usa qualquer uma
  let wearStyle = "all";
  const WEAR = [["all", "Todas"], ["f", "👗 Femininas"], ["m", "👔 Masculinas"], ["", "Unissex"]];
  const styleOk = (i) => wearStyle === "all" || (famOf(i.slot) === "wear" && (i.style || "") === wearStyle);
  const styleBar = () => {
    const b = sub(WEAR, wearStyle, (k) => { wearStyle = k; draw(); }, "Estilo da roupa");
    b.classList.add("mini");
    return b;
  };

  // a Loja tem ~90 cachorros: cada um só é desenhado quando aparece na rolagem (e some com o cartão)
  const seen = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    seen.unobserve(e.target);
    e.target.replaceWith(e.target.make());
  }), { rootMargin: "160px" });
  const whenSeen = (make, size) => {
    const el = h("span", { class: "ph-mini", style: { display: "inline-block", width: `${size}px`, height: `${size}px` } });
    el.make = make;
    seen.observe(el);
    return el;
  };
  const miniOf = (it, size = 64) => it.home
    ? h("span", { class: "ph-mini ph-mini-deco", html: houseSVG({ ...pet.house, style: it.home }, "", false).replace('class="ph-house"', 'class="house-mini"') })
    : it.house
    ? h("span", { class: "ph-mini ph-mini-deco", html: decoMini(it.id) })
    : whenSeen(() => mascot(pet.level, size, "ph-mini", { outfit: { bg: "none", [it.slot]: it.id }, look: isCollar(it.id) ? -1 : pet.look, breed: pet.breed, color: pet.color, extra: pet.extra, gender: pet.gender }), size);

  // cartão de item (loja, roupas e enfeites): desenho, nome e uma etiqueta embaixo
  function tile(it, { on = false, badge = null, onPick }) {
    const locked = !it.owned && pet.level < it.min_level;
    return h("button", { type: "button", class: "ph-tile" + (on ? " on" : "") + (locked ? " locked" : ""), "aria-pressed": String(on),
      title: it.name, onclick: onPick },
      it.season ? h("span", { class: "ph-tag season", title: `Só na época de ${it.season_name}` }, "✨") : it.chest ? h("span", { class: "ph-tag chest", title: "Veio do baú" }, "🎁") : null,
      miniOf(it), h("span", { class: "ph-tile-n" }, it.name), badge);
  }
  // item seu: clicar veste/tira; `sync` troca só a borda e a etiqueta
  function wearTile(it, onText) {
    const isOn = () => pet.outfit[it.slot] === it.id;
    const badge = h("span", { class: "ph-price" });
    const el = tile(it, { badge, onPick: () => wear(it.slot, isOn() ? null : it.id) });
    el.sync = () => {
      const on = isOn();
      el.classList.toggle("on", on);
      el.setAttribute("aria-pressed", String(on));
      badge.classList.toggle("on", on);
      badge.textContent = on ? onText : slotName(it.slot);
    };
    el.sync();
    return el;
  }
  const markWorn = () => body.querySelectorAll(".ph-tile").forEach((t) => t.sync?.());
  const empty = (txt, btn) => h("div", { class: "ph-empty" }, h("p", {}, txt), btn || null);
  const toShop = (fam) => h("button", { type: "button", class: "btn small", onclick: () => { ledger = false; tab = "shop"; slotFilter = fam; draw(); } }, "🛍️ Ver na loja");
  const sub = (list, cur, set, label) => h("div", { class: "ph-sub", role: "group", "aria-label": label }, list.map(([k, n]) =>
    h("button", { type: "button", class: cur === k ? "on" : "", "aria-pressed": String(cur === k), onclick: () => set(k) }, n)));

  async function buy(it) {
    try {
      const p = await queue(() => api("POST", "/api/pet/buy", { item: it.id, price: it.price }));
      picked = null;
      toast(`🛍️ ${it.name} é seu!`, `Já está usando. Saldo: 🦴 ${p.wallet}`, { kind: "gold", ms: 3500 });
      apply(p, "proud");
      if (isCollar(it.id)) firstName();
    } catch (e) {
      toast("Não deu para comprar", e.message, { kind: "err" });
      const p = await api("GET", "/api/pet").catch(() => null); // o preço pode ter mudado
      if (p) { pet = confirmed = p; draw(); }
    }
  }
  function wear(slot, item) {
    const outfit = { ...pet.outfit };
    if (item) outfit[slot] = item; else delete outfit[slot];
    const done = change({ outfit }, { outfit }, item ? "proud" : "tilt");
    if (isCollar(item)) firstName();
    return done;
  }
  // "Sem roupas" tira a fantasia do nível e tudo o que ele veste (os enfeites da casinha ficam). As roupas
  // ficam guardadas: ao escolher um nível de novo, ele volta vestido como estava.
  const onlyHouse = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => shared(k)));
  const worn = () => Object.keys(pet.outfit).some((k) => !shared(k));
  const clothesKey = () => "track.pet.clothes" + (pet.dog && pet.dog !== "1" ? `.${pet.dog}` : "");
  function setLook(n) {
    let outfit = pet.outfit;
    if (n === BARE) {
      if (worn()) localStorage.setItem(clothesKey(), JSON.stringify(pet.outfit));
      else if (pet.look !== BARE) localStorage.removeItem(clothesKey());
      outfit = onlyHouse(outfit);
    } else if (pet.look === BARE) {
      let saved = {};
      try { saved = JSON.parse(localStorage.getItem(clothesKey()) || "{}") || {}; } catch { /* volta sem as roupas */ }
      if (!worn()) outfit = { ...Object.fromEntries(Object.entries(saved).filter(([k]) => !shared(k))), ...outfit };
      localStorage.removeItem(clothesKey());
    }
    return change({ look: n, outfit }, { look: n, outfit }, n === BARE ? "happy" : "proud");
  }
  // cada raça guarda as próprias cores: voltar para ela traz as de antes (o servidor faz a mesma conta)
  const COAT = ["marks", "ears", "eyes"];
  const coatOf = (b) => {
    const c = b === pet.breed ? { color: pet.color, ...pet.extra } : pet.coats?.[b] || {};
    return { color: c.color || "", extra: { ...pet.extra, ...Object.fromEntries(COAT.map((k) => [k, c[k] || ""])) } };
  };
  const setBreed = (b) => b !== pet.breed && change({ breed: b, ...coatOf(b), coats: { ...pet.coats, [pet.breed]: { color: pet.color, ...Object.fromEntries(COAT.map((k) => [k, pet.extra?.[k] || ""])) } } }, { breed: b }, "happy");
  const setGender = (g) => change({ gender: g }, { gender: g }, "happy");
  const setColor = (c) => change({ color: c }, { color: c }, "proud");
  const setExtra = (patch) => change({ extra: { ...pet.extra, ...patch } }, { extra: patch }, "proud");
  // coleira com nome: cor, plaquinha e o que está escrito. A primeira vez já sai com o nome dele
  const firstName = () => { if (!pet.extra?.text && pet.name) setExtra({ text: pet.name.slice(0, 10) }); };
  function collarBox() {
    if (!isCollar(pet.outfit.neck)) return null;
    const x = pet.extra || {}, opts = pet.extra_opts || {};
    const txt = h("input", { class: "ph-tagname", value: x.text || "", maxlength: 10, placeholder: "sem nome", "aria-label": "Nome na coleira",
      onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); e.target.blur(); } }, onblur: (e) => { const v = e.target.value.trim(); if (v !== (pet.extra?.text || "")) setExtra({ text: v }); } });
    return h("div", { class: "ph-collar" }, h("h4", { class: "ph-sec" }, "Sua coleira"),
      h("div", { class: "ph-crow" }, h("span", { class: "ph-crow-l" }, "Nome"), txt),
      h("div", { class: "ph-crow" }, h("span", { class: "ph-crow-l" }, "Cor"), h("div", { class: "ph-colors", role: "group", "aria-label": "Cor da coleira" }, (opts.collar || []).map((c) => {
        const on = (x.collar || "vermelho") === c.key;
        return h("button", { type: "button", class: "ph-color" + (on ? " on" : ""), "aria-pressed": String(on), title: c.name, "aria-label": c.name, style: { "--sw": COLLARS[c.key]?.[0] || "#999" }, onclick: () => setExtra({ collar: c.key }) });
      }))),
      h("div", { class: "ph-crow" }, h("span", { class: "ph-crow-l" }, "Plaquinha"), sub((opts.tag || []).map((t) => [t.key, t.name]), x.tag || "osso", (k) => setExtra({ tag: k }), "Plaquinha")));
  }
  const setTemper = (t) => change({ temper: t }, { temper: t }, "tilt");
  const setHouse = (patch) => change({ house: { ...pet.house, ...patch } }, { house: patch }, "happy");

  // ---- Loja
  function shopTab() {
    const items = pet.items.filter((i) => !i.owned && i.in_season && !i.chest && (slotFilter === "all" || famOf(i.slot) === slotFilter) && (slotFilter !== "wear" || styleOk(i)))
      .sort((a, b) => (a.min_level - b.min_level) || (a.price - b.price));
    const season = pet.seasons?.length ? h("p", { class: "ph-season" }, `✨ Época de ${pet.seasons.join(" e ")}: itens especiais só nestes dias.`) : null;
    const price = (it) => pet.level < it.min_level
      ? h("span", { class: "ph-price lock" }, `🔒 Nível ${it.min_level}`)
      : h("span", { class: "ph-price" + (pet.wallet < it.price ? " short" : "") }, "🦴 ", it.full > it.price ? h("del", {}, String(it.full)) : null, String(it.price));
    const f = pet.fire || {}, more = f.next ? `${f.next.need === 1 ? "Falta 1 entrega" : `Faltam ${f.next.need} entregas`} hoje para ${f.next.pct}%` : "É o máximo. Aproveite!";
    const fire = h("p", { class: "ph-fire" + (f.pct ? "" : " off"), title: "Conta o que você concluiu hoje. Vale até meia-noite. Tarefa criada e concluída em menos de 2 min não conta." },
      f.pct ? h("b", {}, `🔥 ${f.pct}% de desconto hoje`) : null, h("span", {}, f.pct ? more : `🔥 ${more} de desconto na loja`));
    // com um tipo escolhido, o que já é seu aparece embaixo: comprado não some da loja sem explicação
    const own = !["wear", "toy", "bg"].includes(slotFilter) ? [] : pet.items.filter((i) => i.owned && famOf(i.slot) === slotFilter && (slotFilter !== "wear" || styleOk(i)));
    return [lostBox(), fire, sub(FAM, slotFilter, (k) => { slotFilter = k; draw(); }, "Tipo de item"), slotFilter === "wear" ? styleBar() : null, season,
      items.length
        ? h("div", { class: "ph-grid" }, items.map((it) => tile(it, { on: picked?.id === it.id, badge: price(it),
          onPick: () => { picked = picked?.id === it.id ? null : it; drawDog(picked ? "tilt" : null); draw(); } })))
        : empty(slotFilter === "all" ? "Você já tem tudo da loja. 🎉" : "Você já tem tudo deste tipo."),
      own.length ? h("h4", { class: "ph-sec" }, "Já são seus · clique para usar ou tirar") : null,
      own.length ? h("div", { class: "ph-grid" }, own.map((it) => wearTile(it, "✓ usando"))) : null];
  }
  function drawBuy() {
    const it = tab === "shop" && !ledger ? picked : null;
    buyBar.hidden = !it;
    if (!it) return buyBar.replaceChildren();
    const locked = pet.level < it.min_level, short = pet.wallet - it.price;
    buyBar.replaceChildren(miniOf(it, 46),
      h("div", { class: "ph-buy-txt" }, h("b", {}, it.name), h("small", {}, `${slotName(it.slot)} · experimentando`)),
      h("button", { type: "button", class: "icon-btn", title: "Parar de experimentar", "aria-label": "Parar de experimentar",
        onclick: () => { picked = null; drawDog(); draw(); } }, "✕"),
      h("button", { type: "button", class: "btn primary", disabled: locked || short < 0, onclick: () => buy(it) },
        locked ? `🔒 Libera no nível ${it.min_level}` : short < 0 ? `Faltam ${-short} 🦴` : `Comprar · 🦴 ${it.price}${it.full > it.price ? ` (era ${it.full})` : ""}`));
  }

  // ---- Guarda-Roupa (o cachorro)
  let vis = "wear";
  function closetTab() {
    const parts = [sub([["wear", "Roupas"], ["breed", "Raça e gênero"], ["color", "Cores"]], vis, (k) => { vis = k; draw(); body.scrollTop = 0; }, "Guarda-Roupa")];
    if (vis === "breed") {
      parts.push(h("div", { class: "ph-crow ph-gender" }, h("span", { class: "ph-crow-l" }, "Gênero"),
        h("div", { class: "ph-sub", role: "group", "aria-label": "Gênero" }, [["m", "♂ Macho"], ["f", "♀ Fêmea"]].map(([k, n]) =>
          h("button", { type: "button", class: pet.gender === k ? "on" : "", "aria-pressed": String(pet.gender === k),
            title: pet.gender === k ? "Clique de novo para desmarcar" : n.slice(2), onclick: () => setGender(pet.gender === k ? "" : k) }, n)))));
      parts.push(h("div", { class: "ph-breeds", role: "group", "aria-label": "Raça" }, pet.breeds.map((b) =>
        h("button", { type: "button", class: "ph-breed" + (pet.breed === b.key ? " on" : ""), "aria-pressed": String(pet.breed === b.key), "data-k": b.key,
          title: b.name, onclick: () => setBreed(b.key) },
          mascot(pet.level, 58, "", { breed: b.key, ...coatOf(b.key), gender: pet.gender, look: pet.look, outfit: { bg: "none" } }), h("small", {}, b.name)))));
      if ((pet.dogs || []).length > 1) parts.push(h("div", { class: "ph-bye" }, h("button", { type: "button", class: "btn small ghost danger", onclick: removeDog }, `Remover ${pet.name || "este cachorro"} da casinha`)));
    } else if (vis === "color") {
      const row = (label, cur, list, sw, set) => h("div", { class: "ph-crow" }, h("span", { class: "ph-crow-l" }, label),
        h("div", { class: "ph-colors", role: "group", "aria-label": label },
          h("button", { type: "button", class: "ph-color auto" + (!cur ? " on" : ""), "aria-pressed": String(!cur), title: "A da raça", "data-k": "", onclick: () => set("") }, "Da raça"),
          list.map((c) => h("button", { type: "button", class: "ph-color" + (cur === c.key ? " on" : ""), "aria-pressed": String(cur === c.key), title: c.name, "data-k": c.key,
            "aria-label": `${label}: ${c.name}`, style: { "--sw": sw(c.key) }, onclick: () => set(c.key) }))));
      parts.push(h("div", { class: "ph-cgrid" },
        row("Pelo", pet.color, pet.colors, (k) => COLORS[k]?.sw || "#999", setColor),
        row("Marcas", pet.extra?.marks, pet.extra_opts?.marks || [], (k) => MARKS[k]?.c[0] || "#999", (k) => setExtra({ marks: k })),
        row("Orelhas", pet.extra?.ears, pet.colors, (k) => COLORS[k]?.ear[0] || "#999", (k) => setExtra({ ears: k })),
        row("Olhos", pet.extra?.eyes, pet.extra_opts?.eyes || [], (k) => EYE_COLORS[k]?.c[0] || "#999", (k) => setExtra({ eyes: k }))),
      h("p", { class: "muted ph-tip" }, "Marcas = focinho, peito e patas."));
    } else {
      const bare = pet.look === BARE, topLook = Math.min(pet.level, LEVELS.length); // do nível 11 em diante, o visual é o do 10
      const looks = h("div", { class: "ph-looks" },
        h("button", { type: "button", class: "pup-slot got ph-bare" + (bare ? " now" : ""), "aria-pressed": String(bare),
          title: "Tira a fantasia do nível e as roupas", onclick: () => setLook(BARE) },
          mascot(1, 40, "", { look: BARE, breed: pet.breed, color: pet.color, extra: pet.extra, gender: pet.gender }), "Sem roupas"), Array.from({ length: topLook }, (_, i) => i + 1).map((n) =>
        h("button", { type: "button", class: "pup-slot got" + ((pet.look || topLook) === n ? " now" : ""),
          title: `Visual do nível ${n}: ${LEVELS[n - 1][0]}`, "aria-label": `Usar o visual do nível ${n}`,
          onclick: () => setLook(n === topLook ? 0 : n) }, mascot(n, 40, "", { breed: pet.breed, color: pet.color, extra: pet.extra, gender: pet.gender }))));
      const order = pet.slots.map((x) => x.key);
      const all = pet.items.filter((i) => i.owned && !isHouse(i.slot));
      const mine = all.filter((i) => famOf(i.slot) !== "wear" || styleOk(i)).sort((a, b) => order.indexOf(a.slot) - order.indexOf(b.slot));
      parts.push(collarBox(), h("h4", { class: "ph-sec" }, "Visual"), looks, h("h4", { class: "ph-sec" }, "Seus itens"), all.length ? styleBar() : null,
        all.length
          ? h("div", { class: "ph-grid" }, mine.map((it) => wearTile(it, "✓ usando")), h("button", { type: "button", class: "ph-tile more", onclick: () => { tab = "shop"; slotFilter = wearStyle === "all" ? "all" : "wear"; draw(); } },
            h("span", { class: "ph-more-ic" }, "+"), h("span", { class: "ph-tile-n" }, "Mais na loja")))
          : empty("Você ainda não comprou roupas nem brinquedos.", toShop("wear")));
    }
    return parts;
  }

  // ---- Casinha
  function houseTab() {
    const o = pet.house_opts || { style: [], roof: [], wall: [] };
    // modelo comprado na loja: sem ter, o botão leva para a loja
    const chips = (key, list) => h("div", { class: "ph-sub", role: "group" }, list.map((c) => {
      const on = pet.house[key] === c.key;
      if (c.owned === false) return h("button", { type: "button", class: "locked", title: "Compre na loja", onclick: () => { tab = "shop"; slotFilter = "home"; picked = pet.items.find((i) => i.id === c.item) || null; drawDog(); draw(); } }, `🔒 ${c.name}`);
      return h("button", { type: "button", class: on ? "on" : "", "aria-pressed": String(on), onclick: () => setHouse({ [key]: c.key }) }, c.name);
    }));
    const sw = (key, list, map) => h("div", { class: "ph-colors", role: "group" }, list.map((c) => {
      const on = pet.house[key] === c.key;
      return h("button", { type: "button", class: "ph-color" + (on ? " on" : ""), "aria-pressed": String(on), title: c.name, "aria-label": c.name,
        style: { "--sw": map[c.key]?.[0] || "#999" }, onclick: () => setHouse({ [key]: c.key }) });
    }));
    const plate = h("label", { class: "ph-check" }, h("input", { type: "checkbox", checked: pet.house.plate !== false,
      onchange: (e) => setHouse({ plate: e.target.checked }) }), pet.name ? `Com o nome (${pet.name})` : `Mostrar (dê um nome a ${gen(pet, "ele", "ela")})`);
    const mine = pet.items.filter((i) => i.owned && isHouse(i.slot));
    return [h("div", { class: "ph-cgrid" },
      h("div", { class: "ph-crow" }, h("span", { class: "ph-crow-l" }, "Modelo"), chips("style", o.style)),
      h("div", { class: "ph-crow" }, h("span", { class: "ph-crow-l" }, "Telhado"), sw("roof", o.roof, ROOFS)),
      h("div", { class: "ph-crow" }, h("span", { class: "ph-crow-l" }, "Parede"), sw("wall", o.wall, WALLS)),
      h("div", { class: "ph-crow" }, h("span", { class: "ph-crow-l" }, "Placa"), plate),
      // como ele recebe quem visita pelo Ranking (petvisit.js)
      h("div", { class: "ph-crow" }, h("span", { class: "ph-crow-l", title: "Quando um colega visita o seu cachorro pelo Ranking" }, "Com visitas"),
        h("div", { class: "ph-sub", role: "group", "aria-label": "Jeito com as visitas" }, [["surprise", "🎲 Surpresa"], ["nice", gen(pet, "😊 Simpático", "😊 Simpática")], ["wild", gen(pet, "😠 Bravo", "😠 Brava")]].map(([k, n]) =>
          h("button", { type: "button", class: pet.temper === k ? "on" : "", "aria-pressed": String(pet.temper === k), onclick: () => setTemper(k) }, n))))),
    h("h4", { class: "ph-sec" }, "Enfeites"),
    mine.length
      ? h("div", { class: "ph-grid" }, mine.map((it) => wearTile(it, "✓ na casinha")), h("button", { type: "button", class: "ph-tile more", onclick: () => { tab = "shop"; slotFilter = "home"; draw(); } }, h("span", { class: "ph-more-ic" }, "+"), h("span", { class: "ph-tile-n" }, "Mais na loja")))
      : empty("Tapete, comedouro e enfeites deixam a casinha mais bonita.", toShop("home"))];
  }

  // ---- Ossinhos (clicar no saldo)
  function coinsView() {
    const how = [["✅", "Concluir tarefa", "1 a 5"], ["🏆", "Conquista", "20 a 250"], ["🎯", "Desafios", "30 a 100"],
      ["📋", "Missões do dia", "10 a 20 + bônus"], ["🎁", "Baú semanal", "ossinhos ou item raro"], ["↩️", "Reabrir tarefa", "devolve"]];
    return [lostBox(), h("h4", { class: "ph-sec" }, "Como ganhar"),
      h("div", { class: "ph-how" }, how.map(([i, t, d]) => h("div", {}, h("span", { "aria-hidden": "true" }, i), h("b", {}, t), h("small", {}, d)))),
      h("h4", { class: "ph-sec" }, "Últimos movimentos"),
      pet.coin_log.length ? h("div", { class: "ph-log" }, pet.coin_log.map((c) => h("div", {},
        h("span", {}, h("b", {}, REASON[c.reason] || c.reason), h("small", {}, [c.label, fmtDate(c.at.slice(0, 10))].filter(Boolean).join(" · "))),
        h("b", { class: c.amount < 0 ? "neg" : "ok" }, `${c.amount > 0 ? "+" : ""}${c.amount}`))))
        : empty("Nenhum ainda. Conclua uma tarefa para ganhar os primeiros!")];
  }

  // só a marca de escolhido muda: nada de refazer a lista
  function markOn(sel, key, root = body) {
    root.querySelectorAll(sel).forEach((b) => { const on = b.dataset.k === key; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
  }
  function markColors() {
    const now = [pet.color, pet.extra?.marks, pet.extra?.ears, pet.extra?.eyes];
    body.querySelectorAll(".ph-colors").forEach((g, i) => markOn(".ph-color", now[i] || "", g));
  }
  function draw() {
    drawInfo();
    const tabs = h("div", { class: "seg ph-tabs", role: "tablist" }, [["closet", "👕 Guarda-Roupa"], ["shop", "🛍️ Loja"], ["house", "🏠 Casinha"]].map(([k, n]) =>
      h("button", { type: "button", role: "tab", class: !ledger && tab === k ? "on" : "", "aria-selected": String(!ledger && tab === k),
        onclick: () => { const was = tab; ledger = false; tab = k; draw(); if (was !== k) { body.scrollTop = 0; drawDog(); } } }, n)));
    const wallet = h("button", { type: "button", class: "ph-wallet" + (ledger ? " on" : ""), title: "Seus ossinhos: como ganhar e extrato",
      "aria-pressed": String(ledger), onclick: () => { ledger = !ledger; draw(); body.scrollTop = 0; drawDog(); } }, "🦴 ", h("b", {}, String(pet.wallet)));
    top.replaceChildren(tabs, wallet);
    const keep = body.scrollTop;
    body.replaceChildren(...(ledger ? coinsView() : tab === "shop" ? shopTab() : tab === "closet" ? closetTab() : houseTab()).filter(Boolean));
    body.scrollTop = keep;
    drawBuy();
  }

  const close = () => {
    wrap?.remove(); wrap = null; seen.disconnect();
    flush();
    document.removeEventListener("keydown", onEsc);
    document.removeEventListener("pointerdown", away, true);
    $("#player .pl-pup")?.focus();
  };
  const onEsc = (e) => {
    if (e.key !== "Escape" || !$("#modal").hidden) return;
    e.preventDefault();
    if (!poseMenu.hidden) { openPoses(false); return; }
    if (picked) { picked = null; drawDog(); draw(); } else close();
  };

  play = petPlay({ scene: scene.el, dogs: () => scene.out().filter((st) => !st.pet.guest), owner: () => pet, say, asleep: petAsleep, still,
    after: (id, st) => { if (pleaseMine(st.id, kindOf(st.pet), id)) { drawDog(); renderLevel(); petBubble(scene.el, st.el, "Era isso que eu queria!", 3200); } },
    more: poseBtn, toShop: () => { ledger = false; tab = "shop"; slotFilter = "toy"; draw(); } });
  const extra = h("div", { class: "ph-more", hidden: true }); // visitas que não couberam na cena
  const box = dlg = h("div", { class: "ph-dlg", role: "dialog", "aria-modal": "true", "aria-label": "Casinha do mascote" },
    h("button", { type: "button", class: "icon-btn set-x", "aria-label": "Fechar", title: "Fechar (Esc)", onclick: close }, "✕"),
    h("div", { class: "ph-left" }, scene.el, extra, playBox(), dogBar, nameIn, head),
    h("div", { class: "ph-right" }, top, body, buyBar));
  wrap = h("div", { class: "modal set-wrap ph-wrap", onclick: (e) => { if (e.target === wrap) close(); } }, box);
  document.body.append(wrap);
  document.addEventListener("keydown", onEsc);
  draw();
  drawDog("out");
  const held = (st) => !st.pet.guest && poseOf(st.id).pose;
  petAlone(scene.el, () => (petAsleep() ? [] : scene.out().filter((st) => !held(st)).map((st) => st.el)), () => play.busy(), scene.stroll);
  // quem está com a posição escolhida volta para ela depois de brincar; "andando" vai e vem
  onClock(scene.el, () => {
    if (!petAsleep() && !play.busy()) scene.out().filter(held).forEach((st) => {
      const el = st.el.querySelector(".mascot.live");
      if (!el || el.classList.contains("pup-walk") || /\b(happy|love|proud|out|shake|stretch|away)\b/.test(el.className)) return;
      if (poseOf(st.id).pose === "walk") { if (!(st.rest > performance.now())) st.rest = performance.now() + scene.stroll(st.el) + 1200 + Math.random() * 2500; } else hold(st, el);
    });
    return 900;
  }, 1200);
  petLight(scene.el);
  // com visita em casa, eles contam piadas dos donos um para o outro; sem visita, dizem o que o humor pede
  let turn = 0;
  onClock(scene.el, () => {
    const out = scene.out(), here = out.filter((st) => st.pet.guest), mine = petAsleep() ? [] : out.filter((st) => !st.pet.guest), party = guests.length > 0;
    const side = here.length && (turn++ % 2 || !mine.length) ? here : mine, st = side[Math.floor(Math.random() * side.length)];
    if (st && !play.busy()) {
      const [nick, ok] = st.pet.guest ? [st.pet.guest, st.pet.jokes] : [host.nick, host.jokes && party];
      petBubble(scene.el, st.el, ok && nick && Math.random() < 0.8 ? petJoke(nick) : want(kindOf(st.pet)));
    }
    return party ? 9000 + Math.random() * 8000 : 22000 + Math.random() * 20000;
  }, 6000);
  // visitas: cachorros dos colegas que vieram (Ranking › pessoa › 🐶 › Levar o seu cachorro), por 1 hora
  // Com a casinha aberta, quem chega ou vai embora aparece sozinho (pergunta só ao próprio Track)
  let first = true, known = "[]";
  const meet = (r) => {
    if (!wrap?.isConnected || !r) return;
    if (first) {
      first = false;
      marks = r.marks || [];
      if (marks.length) {
        drawDog();
        const m = marks[0], k = MARK[m.kind];
        if (k) say(m.mine ? `${k[0]} Obra de ${m.who}! Clique para ${k[3].replace(/^./, (x) => x.toLowerCase())}.` : `${k[0]} Olha o que peguei de ${m.who}!`);
      }
    }
    const visits = r.visits || [], keys = JSON.stringify(visits.map((v) => v.key));
    if (keys === known || play.busy()) return;
    const old = JSON.parse(known);
    known = keys;
    host = r.host || host;
    guests = visits.map((v) => {
      const g = v.pet || {};
      return { ...g, id: `visita ${v.key}`, key: v.key, guest: v.nick, jokes: v.jokes, mood: ((m) => (m === "wild" ? "glad" : m))(moodOf({ id: v.from, pet: g }, g, g.id)),
        name: g.name || `${gen(g, "O cachorro", "A cachorrinha")} de ${v.nick}`, until: v.until.slice(11, 16), outfit: g.outfit || {} };
    });
    drawDog();
    const rest = guests.slice(SEATS - all().length); // não couberam na cena
    extra.hidden = !rest.length;
    extra.replaceChildren(...rest.map((g) => h("span", { title: `Fica até ${g.until}` }, dogMascot(g, g.level || 1, 34), h("small", {}, `${g.name}, visita de ${g.guest}`))));
    const names = guests.filter((g) => !old.includes(g.key)).map((g) => g.name);
    if (names.length) say(names.length > 3 ? `🐾 ${names.length} visitas na casinha! Passe o mouse para ver de quem são.` : `🐾 ${names.join(" e ").replace(/ e (?=.* e )/g, ", ")} ${names.length > 1 ? "vieram" : "veio"} visitar!`);
  };
  const ask = () => api("GET", "/api/team/visits").then(meet).catch(() => {});
  ask();
  onClock(scene.el, () => { ask(); return 6000; }, 6000);
  setTimeout(() => (pet.name ? top.querySelector(".on") : nameIn)?.focus(), 40);
}
