// Track · a cena da casinha e da visita: um lugar para cada coisa, para nada tampar nada.
// Os cachorros têm todos o mesmo tamanho e cada um tem a sua casinha; tapete, comedouro, enfeite e cenário são de todos.
import { h } from "./core.js";
import { mascot, mascotBackSVG, petReact, petUp, wideScene, houseItem } from "./mascot.js";
import { houseSVG } from "./pethouse.js";
import { groundOf } from "./petground.js";

// Mapa por quantidade de cachorros, em % da cena: [esquerda, de baixo, largura] (a altura segue o desenho).
// Quem está mais embaixo está mais na frente. `tests/test_pet_080.py` lê esta tabela e confere que rosto,
// comedouro e enfeite não se cobrem: é JSON puro, sem comentário dentro. De 5 em diante só com visitas (os da casa,
// no máximo 4, vêm primeiro na lista e são os únicos com casinha): fileiras alternadas, a da frente embaixo.
export const PLACES = JSON.parse(`{
  "1": {"dogs": [[46, 4, 54]], "houses": [[1, 25, 42]], "bowl": [29, 2, 15], "deco": [3, 1, 17], "tall": [86, 34, 14], "rug": [44, 0, 56]},
  "2": {"dogs": [[4, 7, 39], [46, 7, 39]], "houses": [[4, 43, 34], [46, 48, 30]], "bowl": [38, 1, 14], "deco": [84, 22, 16], "tall": [85, 36, 14], "rug": [1, 1, 90]},
  "3": {"dogs": [[0, 4, 35], [33, 13, 34], [65, 4, 35]], "houses": [[1, 46, 26], [29, 51, 24], [56, 47, 26]], "bowl": [43, 0, 14], "deco": [83, 46, 15], "tall": [85, 40, 13], "rug": [1, 0, 98]},
  "4": {"dogs": [[0, 3, 29], [23, 14, 28], [48, 3, 29], [72, 14, 28]], "houses": [[0, 46, 21], [23, 52, 19], [43, 47, 21], [65, 51, 20]], "bowl": [32, 0, 13], "deco": [86, 49, 13], "tall": [86, 42, 13], "rug": [1, 0, 98]},
  "5": {"dogs": [[0, 1, 29], [28, 1, 29], [57, 1, 29], [14, 22, 29], [43, 22, 29]], "houses": [[1, 60, 17], [21, 60, 17], [41, 60, 17], [61, 60, 17]], "bowl": [88, 0, 12], "deco": [85, 60, 12], "tall": [86, 50, 12], "rug": [1, 0, 98]},
  "6": {"dogs": [[0, 1, 29], [28, 1, 29], [57, 1, 29], [14, 22, 29], [43, 22, 29], [71, 22, 29]], "houses": [[1, 60, 17], [21, 60, 17], [41, 60, 17], [61, 60, 17]], "bowl": [88, 0, 12], "deco": [85, 60, 12], "tall": [86, 50, 12], "rug": [1, 0, 98]},
  "7": {"dogs": [[0, 1, 26], [21, 1, 26], [42, 1, 26], [63, 1, 26], [11, 20, 26], [32, 20, 26], [53, 20, 26]], "houses": [[1, 60, 17], [21, 60, 17], [41, 60, 17], [61, 60, 17]], "bowl": [89, 0, 11], "deco": [85, 60, 12], "tall": [86, 50, 12], "rug": [1, 0, 98]},
  "8": {"dogs": [[0, 1, 26], [21, 1, 26], [42, 1, 26], [63, 1, 26], [11, 20, 26], [32, 20, 26], [53, 20, 26], [74, 20, 26]], "houses": [[1, 60, 17], [21, 60, 17], [41, 60, 17], [61, 60, 17]], "bowl": [89, 0, 11], "deco": [85, 60, 12], "tall": [86, 50, 12], "rug": [1, 0, 98]},
  "9": {"dogs": [[0, 1, 26], [21, 1, 26], [42, 1, 26], [63, 1, 26], [11, 20, 26], [32, 20, 26], [53, 20, 26], [21, 39, 26], [42, 39, 26]], "houses": [[1, 68, 17], [21, 68, 17], [41, 68, 17], [61, 68, 17]], "bowl": [89, 0, 11], "deco": [85, 68, 12], "tall": [86, 50, 12], "rug": [1, 0, 98]},
  "10": {"dogs": [[0, 1, 26], [21, 1, 26], [42, 1, 26], [63, 1, 26], [11, 20, 26], [32, 20, 26], [53, 20, 26], [74, 20, 26], [21, 39, 26], [42, 39, 26]], "houses": [[1, 68, 17], [21, 68, 17], [41, 68, 17], [61, 68, 17]], "bowl": [89, 0, 11], "deco": [85, 68, 12], "tall": [86, 50, 12], "rug": [1, 0, 98]},
  "11": {"dogs": [[0, 1, 26], [21, 1, 26], [42, 1, 26], [63, 1, 26], [11, 20, 26], [32, 20, 26], [53, 20, 26], [74, 20, 26], [0, 39, 26], [21, 39, 26], [42, 39, 26]], "houses": [[1, 68, 17], [21, 68, 17], [41, 68, 17], [61, 68, 17]], "bowl": [89, 0, 11], "deco": [85, 68, 12], "tall": [86, 50, 12], "rug": [1, 0, 98]},
  "12": {"dogs": [[0, 1, 26], [21, 1, 26], [42, 1, 26], [63, 1, 26], [11, 20, 26], [32, 20, 26], [53, 20, 26], [74, 20, 26], [0, 39, 26], [21, 39, 26], [42, 39, 26], [63, 39, 26]], "houses": [[1, 68, 17], [21, 68, 17], [41, 68, 17], [61, 68, 17]], "bowl": [89, 0, 11], "deco": [85, 68, 12], "tall": [86, 50, 12], "rug": [1, 0, 98]}
}`);
export const SEATS = 12; // cachorros que cabem na cena
export const SCENE_RATIO = 330 / 250; // largura ÷ altura da cena

const still = () => document.documentElement.classList.contains("pet-still") || matchMedia("(prefers-reduced-motion: reduce)").matches;
const put = (el, [x, y, w], z) => Object.assign(el.style, { left: `${x}%`, bottom: `${y}%`, width: `${w}%`, zIndex: z });
const look = (d) => ({ look: d.look || 0, breed: d.breed || "vira", color: d.color || "", extra: d.extra || {}, gender: d.gender || "" });

/**
 * onBowl("food" | "water", pote): clicou no pote; onDog(st): clicou no cachorro; onHouse(st) devolve false para não entrar; onMove(st, "in" | "out"): terminou de entrar/sair.
 * Cada cachorro é um `st`: { id, pet, el (botão), house, inside, walking }.
 */
export function petScene({ onDog, onHouse, onMove, onBowl, after } = {}) {
  const wide = h("div", { class: "ph-wide" }), things = h("div", { class: "ps-things" });
  const el = h("div", { class: "ph-scene" }, wide, things);
  const dogs = new Map();
  let now = { level: 1 };

  function make(id) {
    const st = { id, pet: {}, inside: false, walking: false, key: "", hkey: "" };
    st.el = h("button", { type: "button", class: "ph-dog", onclick: () => onDog?.(st) });
    st.house = h("button", { type: "button", class: "ph-house-btn", onclick: () => { if (onHouse?.(st) !== false) toggle(st); } });
    dogs.set(id, st);
    return st;
  }

  // o pote chama o cachorro para comer; no de dois, a metade da direita é a água (pelo teclado, um de cada vez)
  let sip = false;
  function bowlBtn(duo, it) {
    const text = duo ? "Potes: clique na ração para comer ou na água para beber" : "Pote de ração: clique para chamar para comer";
    return h("button", { type: "button", class: "ps-it ps-bowl", html: it.svg, title: text, "aria-label": text, onclick: (e) => {
      const r = e.currentTarget.getBoundingClientRect(), water = duo && (e.detail ? e.clientX > r.left + r.width / 2 : (sip = !sip, !sip));
      const s = el.getBoundingClientRect();
      onBowl(water ? "water" : "food", { x: r.left - s.left + r.width * (duo ? (water ? 0.72 : 0.3) : 0.5), top: r.top - s.top + r.height * 0.38, bottom: r.bottom - s.top });
    } });
  }

  /** state: { level, dogs: [{id, name, look, outfit, breed…}], outfit (da casinha), look (do cenário), house, active, moods: {id: classe}, dress(el, st) } */
  function draw(state) {
    now = state;
    const list = state.dogs, map = PLACES[list.length] || PLACES[SEATS], many = list.length > 1;
    el.classList.toggle("many", many);
    el.classList.toggle("crowd", list.length > 4);
    // sem cenário não há chão: fica a grama de sempre
    const bg = state.outfit?.bg || (state.look === -1 ? "" : state.look || Math.min(10, state.level)), ground = groundOf(bg), where = many ? null : ground.spot;
    const scene = wideScene(state.level, { outfit: state.outfit, look: state.look, top: many ? 92 : 124 });
    const sk = JSON.stringify([state.level, state.outfit?.bg || "", state.look, many]);
    if (wide.dataset.key !== sk) { wide.innerHTML = scene; wide.dataset.key = sk; }
    el.dataset.soil = /grass|sand|snow|dust/.test(ground.base) && !state.outfit?.rug ? "1" : ""; // dá para cavar aqui
    const dk = JSON.stringify([state.outfit?.rug, state.outfit?.bowl, state.outfit?.deco, list.length]);
    if (things.dataset.key !== dk) {
      things.dataset.key = dk;
      things.replaceChildren(...["rug", "bowl", "deco"].map((slot) => {
        const it = houseItem(state.outfit?.[slot], slot);
        if (!it) return null;
        const b = slot === "bowl" && onBowl ? bowlBtn(state.outfit.bowl === "bowl_duo", it) : h("span", { class: `ps-it ps-${slot} ps-${it.kind}`, html: it.svg });
        // bandeirinhas = faixa no alto; poste e chafariz = de pé, no fundo
        put(b, it.kind === "flags" ? [4, 80, many ? 92 : 44] : it.kind === "lamp" ? map.tall : map[slot], slot === "rug" ? 2 : it.kind === "flags" ? 1 : slot === "bowl" ? 9 : 3);
        return b;
      }).filter(Boolean));
    }
    const keep = new Set(list.map((d) => d.id));
    for (const [id, st] of dogs) if (!keep.has(id)) { st.el.remove(); st.house.remove(); dogs.delete(id); }
    list.forEach((d, i) => {
      const st = dogs.get(d.id) || make(d.id), name = d.name || "Sem nome";
      st.pet = d;
      st.guest = !!d.guest; // visita: sem casinha aqui
      st.house.hidden = st.guest;
      if (!st.guest) put(st.house, where || map.houses[i], 1);
      if (st.spot !== `${list.length}/${i}`) { st.spot = `${list.length}/${i}`; st.off = 0; st.el.style.translate = ""; }
      put(st.el, map.dogs[i], Math.max(map.dogs[i][1] > 30 ? 3 : 4, 8 - Math.round(map.dogs[i][1] / 4)));
      st.house.title = `${many ? `Casinha de ${name}: ` : ""}entrar ou sair`;
      st.house.setAttribute("aria-label", `Casinha de ${name}: entrar ou sair`);
      st.el.title = `${many ? `${name}${d.guest ? `, visita de ${d.guest}` : ""}. ` : ""}Clique para brincar. Arraste o mouse em cima = carinho`;
      st.el.setAttribute("aria-label", `Brincar com ${name}`);
      st.el.classList.toggle("on", many && state.active === d.id);
      const hk = JSON.stringify([state.house, d.name, d.breed, d.color, d.extra, state.asleep, ground.base]);
      if (st.hkey !== hk) { st.house.innerHTML = houseSVG(state.house || {}, d.name || "", { ...d, asleep: !!state.asleep }, ground.base); st.hkey = hk; }
      const mood = state.moods?.[d.id] || "";
      const k = JSON.stringify([state.level, d.look, d.outfit, d.breed, d.color, d.extra, d.gender, mood, list.length, d.guest, state.dressKey]);
      if (st.key !== k) {
        st.key = k;
        // com 3 ou mais, cada um se mexe de vez em quando (não sem parar); com 5 ou mais, sem uma camada por parte: pesa menos
        const m = mascot(d.level || state.level, list.length < 3 ? 190 : list.length < 5 ? 120 : 84, mood, { ...look(d), outfit: { ...d.outfit, bg: "none" }, live: true });
        if (st.inside || st.walking || st.el.querySelector(".pup-walk:not(.own)")) m.classList.add("away");
        st.el.replaceChildren(m, ...st.el.querySelectorAll(".pup-walk:not(.own)"));
        if (st.guest) st.el.append(h("small", { class: "ps-tag" }, `visita de ${d.guest}`));
        state.dress?.(m, st);
      }
      st.house.classList.toggle("home", st.inside);
      if (!st.house.isConnected || !st.el.isConnected) el.append(st.house, st.el);
    });
    after?.();
  }

  // uma volta pela cena, no passo: vai até outro ponto do chão e vira para onde anda. Devolve quantos ms leva
  function stroll(dogEl) {
    const st = [...dogs.values()].find((s) => s.el === dogEl), m = st?.el.querySelector(".mascot:not(.pup-walk)");
    if (!m || still() || st.inside || st.walking || !m.querySelector(".p-leg")) return 0;
    const W = el.clientWidth, w = st.el.offsetWidth, home = st.el.offsetLeft, many = dogs.size > 1, from = st.off || 0;
    const lo = Math.max(-home + 4, many ? -w * 0.42 : -W), hi = Math.min(W - home - w - 2, many ? w * 0.42 : W);
    let to = Math.abs(from) > w * 0.3 ? 0 : lo + Math.random() * (hi - lo); // depois de ir longe, volta para o lugar
    if (Math.abs(to - from) < w * 0.22) to = Math.max(lo, Math.min(hi, from + (from - lo > hi - from ? -1 : 1) * w * 0.4));
    const gap = to - from;
    if (Math.abs(gap) < 12) return 0;
    const ms = (Math.abs(gap) / (w * 0.2)) * 1000;
    petUp(m);
    m.classList.toggle("turn", (m.querySelector(".pup").dataset.dir === "1") !== gap > 0);
    m.classList.add("pup-walk", "own");
    st.off = to;
    const end = () => m.classList.remove("pup-walk", "own");
    const a = st.el.animate([{ translate: `${from}px 0` }, { translate: `${to}px 0` }], { duration: ms });
    st.el.style.translate = `${to}px 0`;
    a.onfinish = end; a.oncancel = end;
    return ms;
  }

  // entrar: vira e anda até a porta, diminuindo; sair: vem da porta até o lugar dele
  function toggle(st) {
    if (st.walking) return;
    const own = () => st.el.querySelector(".mascot.live");
    const end = () => {
      st.walking = false;
      st.el.querySelector(".pup-walk:not(.own)")?.remove();
      own()?.classList.toggle("away", st.inside);
      st.house.classList.toggle("home", st.inside);
      onMove?.(st, st.inside ? "in" : "out");
      if (!st.inside) petReact("happy", st.el);
    };
    st.inside = !st.inside;
    petUp(own());
    if (still()) return end();
    st.walking = true;
    own()?.classList.add("away");
    st.house.classList.remove("home");
    const door = st.house.getBoundingClientRect(), dog = st.el.getBoundingClientRect();
    const dx = door.left + door.width / 2 - (dog.left + dog.width / 2), dy = door.bottom - door.height * 0.06 - dog.bottom;
    const size = (door.width / dog.width) * 0.46; // do tamanho da porta
    const opts = { ...look(st.pet), outfit: { ...st.pet.outfit, bg: "none" } };
    const walker = st.inside ? h("span", { class: "mascot pup-walk", html: mascotBackSVG(st.pet.look || now.level, opts) }) : mascot(st.pet.level || now.level, 190, "pup-walk", { ...opts, pose: "front-up" });
    st.el.append(walker);
    const at = (k, o = {}) => ({ transform: `translate(${dx * k}px, ${dy * k}px) scale(${1 + (size - 1) * k})`, ...o });
    const steps = [at(0, { opacity: 1 }), at(0.3, { offset: 0.3 }), at(0.6, { offset: 0.58 }), at(0.9, { offset: 0.88, opacity: 1 }), at(1, { opacity: 0 })];
    const a = walker.animate(st.inside ? steps : steps.map((s) => ({ ...s, ...(s.offset ? { offset: 1 - s.offset } : {}) })).reverse(), { duration: 2700, easing: "ease-in-out", fill: "forwards" });
    walker.querySelector(".p-tail")?.animate([{ transform: "rotate(-14deg)" }, { transform: "rotate(14deg)" }], { duration: 420, iterations: 6, direction: "alternate" });
    a.onfinish = end; a.oncancel = end;
  }

  return { el, draw, toggle, stroll, get: (id) => dogs.get(id), list: () => [...dogs.values()], out: () => [...dogs.values()].filter((s) => !s.inside && !s.walking) };
}
