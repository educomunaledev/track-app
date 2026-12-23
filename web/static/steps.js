// Track · Primeiros passos (steps.py): só para quem abriu o Track pela primeira vez. Um cartão fino no Quadro e a lista em
// Configurações › Primeiros passos. Cada passo se marca sozinho. O dono do Track vê ali "Equipe: o que falta".
import { S, api, h, icon, toast } from "./core.js";

// id -> [ícone, título, explicação, seção de Configurações, texto do botão]
const STEP = {
  lead: ["🧭", "Você acompanha o trabalho de outras pessoas?", "Só para o Track saber o que sugerir. Dá para mudar quando quiser."],
  team: ["👥", "Entrar na equipe", "Escolha a pasta, o seu apelido e o que a equipe vê do seu Quadro.", "team", "Entrar"],
  strip: ["👀", "Equipe no topo do Quadro", "Abre o quadro de cada pessoa com um clique. Só aparece o que ela compartilha.", "team", "Ligar"],
  tickets: ["🎫", "Receber os chamados da lista", "Entram sozinhos quando o admin define o seu nome. Confira se o nome está certo.", "tickets", "Conferir"],
  autostart: ["🖥️", "Abrir junto com o Windows", "Os lembretes só chegam com o Track aberto.", "notify", "Ligar"],
  alerts: ["🔔", "Escolher os avisos", "O que aparece na tela e o que fica só na caixa do sino.", "alerts", "Escolher"],
  outlook: ["📅", "Ver as reuniões do Outlook", "Só no Outlook clássico. O Track lê e nunca altera.", "outlook", "Ver"],
};
const left = () => (S.steps?.items || []).filter((i) => !i.done);
const okList = () => S.settings.steps_ok || [];

async function save(values) {
  try { await api("PATCH", "/api/settings", values); await S.actions.refresh(); return true; }
  catch (e) { toast("Não deu", String(e.message || e)); return false; }
}
const mark = (id) => save({ steps_ok: [...okList(), id] });
const unmark = (id) => save({ steps_ok: okList().filter((x) => x !== id) });

/** Vai para a seção do passo. Avisos não têm certo ou errado: abrir já conta como conferido. */
async function openStep(id) {
  const sec = STEP[id][3] || "steps";
  if (id === "alerts") await mark(id);
  const nav = document.querySelector(`.set-nav [data-k="${sec}"]`);
  if (nav) nav.click(); else S.actions.openSettings(sec);
}

/** Cartão fino no Quadro. null = nada a mostrar (é o caso de todo mundo que já usava o Track). */
export function stepsCard() {
  const todo = left();
  if (!S.steps?.card || !todo.length) return null;
  const all = S.steps.items.length, [ic, name, , , go] = STEP[todo[0].id];
  return h("section", { class: "steps-card", "aria-label": "Primeiros passos" },
    h("b", {}, "🚩 Primeiros passos"), h("small", {}, `${all - todo.length} de ${all}`),
    h("span", { class: "steps-next" }, `${ic} ${name}`),
    todo[0].id === "lead" ? leadButtons() : h("button", { type: "button", class: "btn small primary", onclick: () => openStep(todo[0].id) }, go),
    h("button", { type: "button", class: "btn small ghost", onclick: () => S.actions.openSettings("steps") }, "Ver todos"),
    h("button", { type: "button", class: "icon-btn", title: "Tirar do Quadro", "aria-label": "Tirar do Quadro", onclick: async () => {
      if (await save({ steps: "list" })) toast("Tirei do Quadro", "A lista continua em Configurações › Primeiros passos.", { ms: 4500 });
    } }, icon("x", 14)));
}

function leadButtons(redraw) {
  const cur = S.steps.lead;
  return h("span", { class: "steps-yn", role: "group", "aria-label": STEP.lead[1] }, [[true, "Sim"], [false, "Não"]].map(([v, text]) =>
    h("button", { type: "button", class: "btn small" + (cur === v ? " primary" : ""), "aria-pressed": String(cur === v),
      onclick: async () => { if (await save({ steps_lead: v })) redraw?.(); } }, text)));
}

/** Configurações › Primeiros passos. */
export async function stepsPane(redraw) {
  await S.actions.refresh();
  const st = S.steps, out = [];
  if (!st) return [h("div", { class: "set-empty" }, "Nada por aqui.")];
  if (st.items.length) {
    const n = left().length;
    out.push(h("p", { class: "muted steps-sum" }, n ? `${st.items.length - n} de ${st.items.length} prontos. Eles se marcam sozinhos conforme você configura.` : "🎉 Tudo pronto. Bom trabalho!"),
      h("div", { class: "set-group" }, st.items.map((i) => {
        const [ic, name, text, , go] = STEP[i.id];
        const act = async (fn) => { if (await fn(i.id)) redraw(); };
        return h("div", { class: "set-row steps-row" + (i.done ? " done" : "") },
          h("span", { class: "steps-ok", role: "img", "aria-label": i.done ? "Pronto" : "Falta" }, i.done ? "✅" : ic),
          h("div", { class: "set-txt" }, h("b", {}, name), h("small", {}, i.skipped && i.id !== "alerts" ? "Você disse que não precisa." : text)),
          i.id === "lead" ? leadButtons(redraw)
            : i.skipped && i.id !== "alerts" ? h("button", { type: "button", class: "btn small ghost", onclick: () => act(unmark) }, "Desfazer")
            : i.done ? h("button", { type: "button", class: "btn small ghost", onclick: () => openStep(i.id) }, "Abrir")
            : h("span", { class: "steps-yn" }, h("button", { type: "button", class: "btn small ghost", onclick: () => act(mark) }, "Não preciso"),
              h("button", { type: "button", class: "btn small primary", onclick: () => openStep(i.id) }, go)));
      })));
  }
  if (st.owner) out.push(...await ownerPart(redraw));
  return out;
}

const NEED = { name: "Falta definir o nome na lista de chamados.", on: "Tem o nome definido, mas os chamados estão desligados no Track da pessoa." };
async function ownerPart(redraw) {
  const { people } = await api("GET", "/api/steps/people");
  return [
    h("h3", { class: "set-sub" }, "Equipe: o que falta"),
    h("div", { class: "set-group" }, people.length ? people.map((p) => h("div", { class: "set-row" },
      h("div", { class: "set-txt" }, h("b", {}, p.nick), h("small", {}, NEED[p.need])),
      h("span", { class: "steps-yn" }, h("button", { type: "button", class: "btn small ghost", title: "Essa pessoa não recebe chamados",
        onclick: async () => { if (await mark(`p:${p.id}`)) redraw(); } }, "Não precisa"),
      p.need === "name" ? h("button", { type: "button", class: "btn small primary", onclick: () => document.querySelector('.set-nav [data-k="tkteam"]').click() }, "Definir") : null)))
      : h("div", { class: "set-row" }, h("div", { class: "set-txt" }, h("b", {}, "✅ Ninguém com pendência"), h("small", {}, "Quem entrar na equipe aparece aqui se faltar algo.")))),
    h("div", { class: "set-note" }, "👑 Só você vê esta parte. Pessoa nova: ela entra pela pasta da equipe e você define o nome dela na lista de chamados; o resto o Track mostra para ela."),
  ];
}
