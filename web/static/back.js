// Track · boas-vindas do cachorro: no ano novo e na volta de 7 dias ou mais sem abrir (`store.welcome_back`).
// Só visual e só neste computador. Quem ficou fora pode ter ficado por doença ou luto: na volta (`AWAY`) a graça é
// sempre com o cachorro, nunca com a ausência, com o trabalho parado ou com a pessoa (teste cobra).
import { S, api, confetti, dogMascot, gen, h, petList, petNames, todayISO } from "./core.js";
import { petReact, petSpots, toyMini, wideScene } from "./mascot.js";
import { spanOf } from "./dogline.js";
import { petBubble, petStill, setMood } from "./petlife.js";

const YEAR = [
  ["Fiquei de guarda esses dias todos. Só dormi umas 19 horas por dia.", "Pensei em adiantar as suas tarefas. Cheirei algumas e achei melhor esperar você.", "Senti sua falta de verdade. Agora, sobre o meu ossinho…"],
  ["Minha meta deste ano é ousada: comer, dormir e ficar perto de você.", "Cogitei fazer academia. Deitei um pouco e a vontade passou.", "Que o seu ano tenha saúde, risada e muito cafuné. O cafuné pode ser em mim."],
  ["Cuidei de tudo na sua ausência. Por \"tudo\", entenda: do sofá.", "Os fogos fizeram barulho, mas fui muito valente. Embaixo da cama.", "Que bom que você está aqui. O ano só começa agora, com você."],
];
const AWAY = [
  ["Guardei o seu lugar! Está quentinho, porque eu dormi nele.", "Enterrei uma meia e não lembro onde. Se um pé seu ficar com frio, não fui eu.", "Pode ir com calma. Eu fico aqui do lado."],
  ["Reconheci você pelo cheiro! Bom, pelo clique. Mas foi emocionante igual.", "Treinei um truque novo: ficar deitado. Já estou quase profissional.", "O meu dia ficou melhor agora."],
  ["Meu rabo não para. Já derrubei um vaso, mas foi de alegria.", "Fiz amizade com o aspirador. Mentira, ele continua me assustando.", "Tem um abraço peludo guardado para você."],
  ["Você chegou! Eu ia fazer uma festa surpresa, mas comi o bolo.", "Também comi os balões. Não recomendo.", "Mas o carinho está inteirinho aqui."],
];
const HELLO = ["Você! Você! Você!", "É você mesmo? Au!", "Au au au! Oi!"];
const NHAM = ["Nham! Agora sim.", "Mais um? Só por educação.", "Eu te amo. O osso também."];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let wrap = null, day = "", asking = false;
export const backOpen = () => !!wrap;
// última abertura conhecida por versões até a 0.8.23: lida aqui porque a tela troca pela data de hoje ao desenhar o menu
let last = localStorage.getItem("track.pet.woke") || "";

/** Na abertura: a página carrega com a janela ainda escondida (ou na bandeja). Espera ela aparecer e só então decide:
 * o cachorro ou, se não é dia dele, o que vier depois (`next`, as novidades). */
export async function backAtStart(next) {
  for (let i = 0; ; i++) {
    const shown = await backTime();
    if (shown || wrap) return; // com ele na tela, as novidades ficam para a próxima abertura
    if (day && !asking) break; // o servidor respondeu com a janela à vista
    await wait(i < 20 ? 500 : 3000);
  }
  next();
}

/** Chamada quando a janela está à vista. Uma consulta por dia; devolve true se mostrou. */
export async function backTime() {
  const now = todayISO();
  if (document.hidden || wrap || day === now || S.settings.onboard) return false;
  // outra janela aberta ou escrevendo: fica para o próximo clique
  const el = document.activeElement, typing = el?.isContentEditable || (el?.matches?.("input, textarea") && el.value);
  const busy = [...document.querySelectorAll('[aria-modal="true"], .set-wrap, .rw')].some((x) => x.getClientRects().length && !x.querySelector(".nw"));
  if (typing || busy) return false; // por cima das novidades pode
  day = now; // já aqui: dois cliques seguidos não perguntam duas vezes
  asking = true;
  const r = await api("POST", "/api/back", { last }).catch(() => ({ hidden: true }));
  asking = false;
  if (r.hidden) { day = ""; return false; }
  last = "";
  if (!r.kind) return false;
  openBack(r.kind, r.year);
  return true;
}

export function openBack(kind, year) {
  const p = S.progress, pet = p?.pet || {}, level = p?.level?.level || 1;
  const list = petList(pet), one = list.length < 2;
  const from = document.activeElement, still = petStill();
  const happy = (el) => { setMood(el, "glad"); return el; };

  const size = one ? 210 : list.length === 2 ? 185 : 140;
  const stage = h("div", { class: "bk-stage" });
  stage.innerHTML = wideScene(level, { outfit: pet.outfit || {}, look: pet.look });
  const row = h("div", { class: "bk-dogs" });
  const dogs = list.map((d) => {
    const w = spanOf(d.breed) * size, side = Math.round((w - size) / 2 + 5); // o desenho tem sobra dos lados
    return { d, el: h("span", { class: "bk-dog", style: { width: `${size}px`, height: `${size}px`, margin: `0 ${side}px` } }) };
  });
  row.append(...dogs.map((x) => x.el));
  stage.append(row);
  const stand = (x) => x.el.replaceChildren(happy(dogMascot(x.d, level, size, "live", { live: true })));
  const say = (text, ms) => { if (wrap) petBubble(stage, dogs[0].el, text, ms); };

  // entra correndo, para, pula e fala
  async function arrive(x, i) {
    if (still) { stand(x); return; }
    const run = dogMascot(x.d, level, size, "pup-walk", { way: -1 });
    x.el.classList.add("run");
    x.el.append(run);
    const far = -(stage.clientWidth / 2 + size), hops = 5;
    const a = x.el.animate(Array.from({ length: hops * 2 + 1 }, (_, k) => ({ transform: `translate(${far * (1 - k / (hops * 2))}px, ${k % 2 ? -12 : 0}px)` })),
      { duration: 1150, delay: 250 + i * 260, fill: "backwards", easing: "linear" });
    await Promise.race([a.finished.catch(() => {}), wait(2600 + i * 260)]); // janela sem foco segura a animação
    x.el.classList.remove("run");
    stand(x);
    petReact("happy", x.el);
  }

  let bones = 0, eating = false;
  async function bone() {
    if (eating) return;
    eating = true;
    const x = dogs[bones % dogs.length], n = bones++;
    if (!still) {
      const s = stage.getBoundingClientRect(), b = x.el.getBoundingClientRect(), [mx, my] = petSpots(x.el.querySelector(".mascot")).mouth;
      const tx = b.left - s.left + b.width * mx - 23, ty = b.top - s.top + b.height * my - 23, fx = s.width - 60;
      const toy = h("span", { class: "bk-bone", html: toyMini("bone") });
      stage.append(toy);
      const at = (k) => `translate(${fx + (tx - fx) * k}px, ${s.height - 50 + (ty - s.height + 50) * k - 260 * k * (1 - k)}px) rotate(${-540 * k}deg)`;
      const a = toy.animate(Array.from({ length: 13 }, (_, k) => ({ transform: at(k / 12) })), { duration: 700, easing: "linear", fill: "forwards" });
      await Promise.race([a.finished.catch(() => {}), wait(1200)]);
      toy.remove();
      petReact("love", x.el);
    }
    if (!wrap) return;
    say(NHAM[n], 3600);
    give.textContent = "🦴 Mais um";
    if (bones >= NHAM.length) { give.disabled = true; give.textContent = "🦴 Barriga cheia"; go.focus(); }
    eating = false;
  }

  const name = petNames(pet);
  const give = h("button", { type: "button", class: "btn", onclick: bone }, "🦴 Dar um ossinho");
  const go = h("button", { type: "button", class: "btn primary", onclick: () => close() }, "Começar o dia");
  const box = h("div", { class: "bk", role: "dialog", "aria-modal": "true", "aria-labelledby": "bk-h" }, stage,
    h("div", { class: "bk-text" },
      h("h2", { id: "bk-h" }, kind === "year" ? `Feliz ${year}!` : "Que bom que você voltou!"),
      pick(kind === "year" ? YEAR : AWAY).map((t) => h("p", {}, t)),
      h("p", { class: "bk-sign" }, one ? `${name || gen(pet, "Seu cachorro", "Sua cachorrinha")} 🐾` : `${name || "Seus cachorros"} 🐾`)),
    h("footer", {}, give, go));
  function close() {
    if (!wrap) return;
    document.removeEventListener("keydown", keys, true);
    wrap.remove(); wrap = null;
    from?.isConnected && from.focus?.();
  }
  const keys = (e) => { // nada passa para a tela de trás
    if (e.key === "Escape") { e.preventDefault(); close(); } else if (e.key === "Tab") {
      e.preventDefault();
      (document.activeElement === go && !give.disabled ? give : go).focus();
    } else if (e.key === "Enter" || e.key === " ") {
      if (box.contains(document.activeElement)) { e.stopPropagation(); return; }
      e.preventDefault();
    } else if (e.ctrlKey) e.preventDefault();
    e.stopPropagation();
  };
  wrap = h("div", { class: "bk-wrap", onclick: (e) => { if (e.target === wrap) close(); } }, box);
  document.addEventListener("keydown", keys, true);
  document.body.append(wrap);
  go.focus();
  S.quietUntil = Date.now() + 20 * 60e3; // a retrospectiva não abre em seguida: uma surpresa por vez
  dogs.map(arrive)[0].then(() => {
    say(pick(HELLO), 5200);
    if (kind === "year" && wrap) { const s = stage.getBoundingClientRect(); confetti(s.left + s.width / 2, s.top + s.height / 2, 120); }
  });
}
