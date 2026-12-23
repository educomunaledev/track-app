// Track · visita aos cachorros do colega (Ranking › pessoa › 🐶 Cachorro e conquistas › cartão do cachorro): a casinha
// dele com todos os cachorros juntos (petscene.js), e brincar com qualquer um.
// Só visual, só neste PC: nada é gravado nem enviado ao dono, e não dá XP nem ossinhos.
// Humor: o dono escolhe (pet_temper: nice | wild | surprise). Bravo rosna e tenta morder quem faz
// carinho; dois ossinhos e ele vira amigo (até sair da tela). De vez em quando sai uma piada com o dono (dá para desligar).
import { S, dogMascot, gen, h, modal, petList, toast } from "./core.js";
import { sendFun } from "./podiumfun.js";
import { onClock, petReact, BREEDS } from "./mascot.js";
import { petScene } from "./petscene.js";
import { petAlone, petBubble, petJoke, petLight, petStill, setMood } from "./petlife.js";
import { petPlay } from "./petplay.js";
import { befriend, keyOf, moodOf, moodText, please, reply, want } from "./petmood.js";

const pick = (a) => a[Math.floor(Math.random() * a.length)];
// os meus, com id (a casinha guarda cada um); arquivo antigo ou sem dados: só o escolhido
const myDogs = () => { const pet = S.progress?.pet || {}; return (pet.dogs || []).length ? pet.dogs : [{ ...pet, id: pet.dog || "1" }]; };
function chooseDogs(p, dogs, done) {
  const on = new Set(dogs.map((d) => d.id)), level = S.progress?.level?.level || 1;
  const list = h("div", { class: "pf-menu" }, h("small", { class: "muted" }, "Contam como uma visita só."), dogs.map((d) => h("button", { type: "button", class: "pf-opt pv-pick", "aria-pressed": "true", onclick: (e) => {
    const b = e.currentTarget, yes = !on.has(d.id);
    on[yes ? "add" : "delete"](d.id);
    b.setAttribute("aria-pressed", String(yes));
  } }, dogMascot(d, level, 48), h("b", {}, d.name || "Sem nome"), h("span", { class: "pv-ok", "aria-hidden": "true" }))));
  modal(`🐾 Quem vai visitar ${p.nick}?`, list, [["Cancelar", null, "ghost"], ["Levar", () => {
    if (!on.size) { toast("Escolha pelo menos um", "", { ms: 1800 }); return false; }
    done(dogs.filter((d) => on.has(d.id)));
  }, "primary"]]);
}
const CALM = 2; // ossinhos para o bravo virar amigo
export function petVisit(p) {
  const main = p.pet || {}, level = main.level || 1;
  // arquivo de versão antiga não traz `others`: fica só o principal
  const list = petList(main).map((d, n) => ({ ...d, id: String(d.id || n), name: String(d.name || ""), outfit: d.outfit || {}, n }));
  const many = list.length > 1;
  const moods = new Map(list.map((d) => [d.id, moodOf(p, d, d.n)])), wild = { get: (id) => moods.get(id) === "wild" };
  const treats = new Map();
  const name = (d) => d.name || gen(d, "O cachorro", "A cachorrinha");
  let lunging = false;

  const bubble = h("p", { class: "ph-bubble", role: "status" });
  const say = (t) => { bubble.textContent = t; };
  const moodEl = h("span", { class: "pv-mood" });
  const scene = petScene({ onDog: poke, onBowl: (kind, pot) => play.dine(kind, pot), onHouse: () => !play.busy() && !lunging,
    onMove: (st, way) => say(way === "in" ? `${name(st.pet)} entrou na casinha. Clique nela para chamar de volta.` : wild.get(st.id) ? "Saiu… ainda de cara feia. 😠" : "Voltei! 🐾") });

  function draw() {
    scene.draw({ level, dogs: list, outfit: main.outfit || {}, look: many && main.look < 0 ? 0 : main.look || 0, house: main.house || {},
      dressKey: [...moods.values()].join(), dress: (el, st) => { setMood(el, moods.get(st.id)); st.el.classList.toggle("wild", !!wild.get(st.id)); } });
    const angry = list.filter((d) => wild.get(d.id));
    moodEl.className = "pv-mood" + (angry.length ? " wild" : "");
    moodEl.textContent = list.map((d) => `${many ? `${name(d)}: ` : ""}${moodText(moods.get(d.id), d.gender)}`).join(" · ");
  }

  function pop(st, text, cls = "") {
    const el = h("span", { class: "ph-fx word " + cls }, text), dog = st.el;
    el.style.left = `${dog.offsetLeft + dog.offsetWidth * 0.32}px`;
    el.style.top = `${dog.offsetTop + dog.offsetHeight * 0.1}px`;
    scene.el.append(el);
    const a = el.animate([{ opacity: 0, transform: "scale(.5)" }, { opacity: 1, transform: "scale(1.25)", offset: 0.25 }, { opacity: 0, transform: "translateY(-24px)" }], { duration: 1200, easing: "ease-out" });
    a.onfinish = () => el.remove();
  }
  // avança na direção de quem mexeu
  function bite(st) {
    if (lunging) return;
    const who = name(st.pet);
    say(pick([`GRRR! ${who} tentou te morder! 😱`, `Nhac! Por pouco! ${who} não te conhece ainda. 😬`, "Au! AU AU! Tira a mão daí! 😠", `${who} rosnou. Que tal oferecer um ossinho? 🦴`]));
    pop(st, pick(["NHAC!", "GRRR!", "AU AU!"]), "bite");
    if (petStill()) return;
    lunging = true;
    const a = st.el.querySelector(".mascot").animate([{ transform: "none" }, { transform: "translateX(6px) scale(.94)", offset: 0.2 },
      { transform: "translate(-16px, 10px) scale(1.22)", offset: 0.42 }, { transform: "translate(-12px, 8px) scale(1.14) rotate(-3deg)", offset: 0.6 }, { transform: "none" }], { duration: 750, easing: "ease-in-out" });
    scene.el.animate([{ transform: "none" }, { transform: "translateX(-5px)" }, { transform: "translateX(5px)" }, { transform: "translateX(-3px)" }, { transform: "none" }], { duration: 260, delay: 300 });
    const end = () => { lunging = false; };
    a.onfinish = end; a.oncancel = end;
  }
  function poke(st) {
    if (st.inside || st.walking) return;
    if (wild.get(st.id)) { bite(st); return; }
    petReact(pick(["happy", "tilt", "proud"]), st.el);
    say(pick(["Au au! 🐶", "Visita! Adoro visita! 🎉", "Trouxe ossinho? 🦴", "Pode fazer carinho, eu deixo 😊"]));
    petBubble(scene.el, st.el, reply(moods.get(st.id)), 3000);
  }
  // ganhou o que queria: muda de humor na hora (vale no Parque também)
  function pleased(st, what) {
    if (!please(keyOf(p, st.pet, st.pet.n), moods.get(st.id), what)) return;
    moods.set(st.id, "glad");
    draw();
    petBubble(scene.el, st.el, "Era isso que eu queria!", 3200);
  }
  function fed(st) {
    if (!wild.get(st.id)) { pleased(st, "treat"); return; }
    const who = name(st.pet), n = (treats.get(st.id) || 0) + 1;
    treats.set(st.id, n);
    if (n < CALM) { say(`Hmm… ${who} gostou. Mais um ossinho e vocês fazem as pazes. 🦴`); return; }
    moods.set(st.id, "glad");
    befriend(p, st.pet, st.pet.n);
    draw();
    petReact("love", st.el);
    pop(st, "💗");
    say(`${who} agora é ${gen(st.pet, "seu amigo", "sua amiga")}! Pode fazer carinho. 🥰`);
  }

  const toys = (Array.isArray(main.toys) ? main.toys : []).map((t) => ({ id: t.id, name: String(t.name || ""), slot: "toy", owned: true }));
  const play = petPlay({ scene: scene.el, dogs: scene.out, owner: () => ({ level, items: toys }), say, asleep: () => false, still: petStill,
    guard: (kind, st) => { if (lunging) return true; if (kind === "treat" || !wild.get(st.id)) return false; bite(st); return true; },
    after: (id, st) => { if (id === "treat") fed(st); else pleased(st, id); } });
  draw();
  scene.list().forEach(play.bind);
  const free = () => scene.out().filter((st) => !wild.get(st.id)).map((st) => st.el);
  petAlone(scene.el, free, play.busy, scene.stroll);
  petLight(scene.el);
  // piada com o dono (se ele deixa) ou o que o humor dele pede
  onClock(scene.el, () => {
    const st = pick(scene.out().filter((x) => !wild.get(x.id)));
    if (st && !play.busy() && !lunging) petBubble(scene.el, st.el, p.jokes && Math.random() < 0.75 ? petJoke(p.nick) : want(moods.get(st.id)));
    return 11000 + Math.random() * 9000;
  }, 3500);

  const angry = list.filter((d) => wild.get(d.id));
  say(angry.length ? `${angry.map(name).join(" e ")} ${angry.length > 1 ? "estão rosnando" : "está rosnando"}… Vá com calma. Um ossinho ajuda. 😠`
    : many ? "Eles ficaram felizes com a visita! 🐾" : `${name(list[0])} ficou feliz com a visita! 🐾`);
  // levar os meus cachorros: aparecem na casinha da pessoa por 1 hora (e ela recebe um aviso). Quem já está lá não vai de novo
  const visitBtn = !p.me && p.cheers?.can ? h("button", { type: "button", class: "btn small ghost pv-go", onclick: () => {
    const mine = myDogs().filter((d) => !p.cheers.there.includes(d.id));
    if (myDogs().length < 2) take(mine); else chooseDogs(p, mine, take);
  } }) : null;
  const go = () => {
    if (!visitBtn) return;
    const all = myDogs(), left = all.filter((d) => !p.cheers.there.includes(d.id)).length;
    visitBtn.disabled = !left;
    visitBtn.textContent = !left ? "🐾 Visita enviada" : all.length < 2 ? "🐾 Levar o seu cachorro" : left < all.length ? "🐾 Levar mais um" : "🐾 Levar os seus cachorros";
    visitBtn.title = left ? `Fica 1 hora na casinha de ${p.nick}, que recebe um aviso. Até 6 visitas por dia.` : `Fica 1 hora na casinha de ${p.nick}.`;
  };
  async function take(dogs) {
    visitBtn.disabled = true;
    const ids = dogs.map((d) => d.id), res = await sendFun(p.id, "visit", { dogs: ids });
    if (res) {
      p.cheers.there = [...p.cheers.there, ...ids];
      say(ids.length > 1 ? "Oba, visitas! 🐶" : "Oba, visita! 🐶");
      petReact("happy", scene.el);
      const many = ids.length > 1, who = many ? "Lá vão os seus cachorros!" : `Lá vai ${dogs[0].name || "o seu cachorro"}!`;
      toast(`🐾 ${who}`, res.old ? `${p.nick} só vai ver quando atualizar o Track.` : res.only_one ? `${p.nick} só vê um deles até atualizar o Track.`
        : `${many ? "Ficam" : "Fica"} 1 hora na casinha de ${p.nick}.`, { ms: 2600, kind: "ok" });
    }
    go();
  }
  go();
  const breed = (d) => BREEDS[d.breed]?.name || "Vira-lata";
  const about = many ? list.map((d) => `${d.name || "Sem nome"} (${breed(d)})`).join(", ")
    : `${breed(main)}${gen(main, main.gender ? " · ♂ Macho" : "", " · ♀ Fêmea")}`;
  return h("section", { class: "pv", "aria-label": `${many ? "Cachorros" : gen(main, "Cachorro", "Cachorrinha")} de ${p.nick}` },
    h("div", { class: "pv-head" },
      h("h3", {}, many ? list.map((d) => d.name || "Sem nome").join(" e ").replace(/ e (?=.* e )/g, ", ") : main.name || "Ainda sem nome"), moodEl, visitBtn,
      h("small", { class: "muted" }, `${about} · Nível ${level}${main.title ? ` · ${main.title}` : ""}`)),
    scene.el, bubble, play.el,
    h("small", { class: "muted pv-note" }, p.me ? "É assim que os colegas visitam a sua casinha. O jeito de cada cachorro com visitas você escolhe na Casinha." : `Brincar aqui não avisa ${p.nick} nem muda nada por lá.`));
}
