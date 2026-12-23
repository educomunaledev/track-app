// Track · primeiro acesso: "Crie o seu cachorro" (nome, raça e cores).
// Só abre com a configuração `onboard` ligada, e quem liga é o db._seed(), quando o banco é criado.
// Atualizar o Track usa o banco que já existe, então esta tela nunca volta para quem já usa.
import { gen, S, api, h, toast, gameToasts } from "./core.js";
import { mascot, petReact, COLORS, MARKS, EYE_COLORS } from "./mascot.js";
import { openTour } from "./tour.js";

let wrap = null;
export const welcomeOpen = () => !!wrap;
const rnd = (list) => list[Math.floor(Math.random() * list.length)];

// resolve quando a pessoa termina (criou ou pulou)
export async function openWelcome() {
  let pet;
  try { pet = await api("GET", "/api/pet"); } catch { return; }  // tenta de novo na próxima abertura
  const me = { breed: pet.breed || "vira", color: pet.color || "", gender: pet.gender || "", extra: { marks: "", ears: "", eyes: "", ...(pet.extra || {}) } };
  const back = document.activeElement;
  return new Promise((resolve) => {
    const dog = h("div", { class: "wel-dog" });
    const tag = h("b", { class: "wel-tag" });
    const name = h("input", { type: "text", class: "wel-name", maxlength: "24", placeholder: "Ex.: Paçoca", autocomplete: "off", "aria-label": "Nome do cachorro" });
    name.value = pet.name || "";
    const breeds = h("div", { class: "ph-breeds", role: "group", "aria-label": "Raça" });
    const colors = h("div", { class: "ph-cgrid" });
    const look = () => ({ breed: me.breed, color: me.color, extra: me.extra, gender: me.gender });
    const gender = h("div", { class: "ph-sub", role: "group", "aria-label": "Gênero" });
    const drawGender = () => gender.replaceChildren(...[["m", "♂ Macho"], ["f", "♀ Fêmea"]].map(([k, n]) => h("button", { type: "button", "data-g": k,
      class: me.gender === k ? "on" : "", "aria-pressed": String(me.gender === k),
      onclick: () => set(() => { me.gender = me.gender === k ? "" : k; }, `[data-g="${k}"]`) }, n)));
    const drawDog = (how) => {
      dog.replaceChildren(mascot(1, 210, "", { ...look(), look: 1 }));
      if (how) petReact(how, dog);
    };
    const drawName = () => { tag.textContent = name.value.trim() || gen(me, "Seu cachorro", "Sua cachorrinha"); };
    const drawBreeds = () => breeds.replaceChildren(...pet.breeds.map((b) => h("button", { type: "button", class: "ph-breed" + (me.breed === b.key ? " on" : ""),
      "data-k": b.key, "aria-pressed": String(me.breed === b.key), onclick: () => set(() => { me.breed = b.key; }, `.ph-breed[data-k="${b.key}"]`) },
      mascot(1, 56, "", { ...look(), breed: b.key, outfit: { bg: "none" } }), h("small", {}, b.name))));
    const row = (id, label, cur, list, sw, put) => h("div", { class: "ph-crow" }, h("span", { class: "ph-crow-l" }, label),
      h("div", { class: "ph-colors", role: "group", "aria-label": label },
        [{ key: "", name: "Da raça" }, ...list].map((c) => h("button", { type: "button", "data-k": `${id}-${c.key}`,
          class: "ph-color" + (c.key ? "" : " auto") + (cur === c.key ? " on" : ""), "aria-pressed": String(cur === c.key), title: c.name,
          "aria-label": `${label}: ${c.name}`, style: c.key ? { "--sw": sw(c.key) } : null,
          onclick: () => set(() => put(c.key), `.ph-color[data-k="${id}-${c.key}"]`) }, c.key ? null : "Da raça"))));
    const drawColors = () => colors.replaceChildren(
      row("fur", "Pelo", me.color, pet.colors, (k) => COLORS[k]?.sw || "#999", (k) => { me.color = k; }),
      row("marks", "Marcas", me.extra.marks, pet.extra_opts?.marks || [], (k) => MARKS[k]?.c[0] || "#999", (k) => { me.extra.marks = k; }),
      row("ears", "Orelhas", me.extra.ears, pet.colors, (k) => COLORS[k]?.ear[0] || "#999", (k) => { me.extra.ears = k; }),
      row("eyes", "Olhos", me.extra.eyes, pet.extra_opts?.eyes || [], (k) => EYE_COLORS[k]?.c[0] || "#999", (k) => { me.extra.eyes = k; }));
    function set(fn, sel) {
      fn(); drawDog("happy"); drawBreeds(); drawColors(); drawGender(); drawName();
      if (sel) wrap.querySelector(sel)?.focus();
    }
    const shuffle = () => set(() => {
      me.breed = rnd(pet.breeds).key;
      me.color = rnd(["", ...pet.colors.map((c) => c.key)]);
      me.extra = { marks: "", ears: "", eyes: rnd(["", ...(pet.extra_opts?.eyes || []).map((c) => c.key)]) };
    });
    const err = h("small", { class: "wel-err", role: "alert" });
    let busy = false;
    async function finish(create) {
      if (busy) return;
      const n = name.value.trim();
      if (create && !n) { err.textContent = `Dê um nome para ${gen(me, "ele", "ela")}.`; name.focus(); return; }
      busy = true;
      let reward = null;
      try {
        if (create) reward = (await api("PATCH", "/api/pet", { name: n, ...look() })).reward;
        await api("PATCH", "/api/settings", { onboard: false });
      } catch (e) { busy = false; err.textContent = `Não deu para salvar: ${e.message || e}`; return; }
      wrap.remove(); wrap = null;
      back?.focus?.();
      await S.actions.refresh();
      resolve();
      toast(create ? `🐶 ${n} já está no menu ao lado` : "Bem-vindo ao Track",
        create ? `Clique ${gen(me, "nele", "nela")} quando quiser para brincar, trocar a roupa ou a casinha. Agora escreva sua primeira tarefa no campo do topo.`
          : "Para criar o cachorro depois, clique nele no menu ao lado. Escreva sua primeira tarefa no campo do topo.",
        { ms: 14000, actions: S.view === "board" ? [["Conhecer a tela", () => openTour(), true]] : [] });
      gameToasts(reward, 900);
    }
    name.addEventListener("input", () => { err.textContent = ""; drawName(); });
    name.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); finish(true); } });
    const box = h("div", { class: "wel", role: "dialog", "aria-modal": "true", "aria-labelledby": "wel-h" },
      h("aside", { class: "wel-side" }, dog, tag, h("button", { type: "button", class: "btn small", onclick: shuffle }, "🎲 Sortear")),
      h("div", { class: "wel-main" },
        h("header", {}, h("h2", { id: "wel-h" }, "Crie o seu cachorro"),
          h("p", {}, "Ele te acompanha no Track e muda de visual conforme você conclui tarefas e sobe de nível. Dá para trocar tudo depois.")),
        h("div", { class: "wel-body" },
          h("label", { class: "wel-l" }, "Nome", name),
          h("h4", { class: "ph-sec" }, "Gênero"), gender,
          h("h4", { class: "ph-sec" }, "Raça"), breeds,
          h("h4", { class: "ph-sec" }, "Cores"), colors),
        h("footer", {}, err, h("button", { type: "button", class: "btn ghost", onclick: () => finish(false) }, "Pular por enquanto"),
          h("button", { type: "button", class: "btn primary", onclick: () => finish(true) }, "Criar meu cachorro"))));
    wrap = h("div", { class: "wel-wrap" }, box);
    box.addEventListener("keydown", (e) => {  // Tab não sai da janela
      if (e.key !== "Tab") return;
      const f = [...box.querySelectorAll("button, input")];
      const edge = e.shiftKey ? f[0] : f[f.length - 1];
      if (document.activeElement === edge) { e.preventDefault(); (e.shiftKey ? f[f.length - 1] : f[0]).focus(); }
    });
    drawDog(); drawName(); drawGender(); drawBreeds(); drawColors();
    document.body.append(wrap);
    setTimeout(() => name.focus(), 60);
  });
}
