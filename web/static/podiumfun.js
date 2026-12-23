// Track · brincadeiras no pódio (Ranking): reações e travessuras do cachorro com quem está no
// pódio, de qualquer posição. Vão no arquivo de quem manda (team.py, `fun`); todos veem. Não mexem em pontos.
import { gen, api, h, modal, petList, toast } from "./core.js";
import { MARK, clearMark, playScene, putMark, still } from "./pranks.js";

const REACT = { clap: ["👏", "Aplaudir", "aplaudiu"], fire: ["🔥", "Está pegando fogo", "mandou 🔥 para"], wow: ["😱", "De queixo caído", "mandou 😱 para"],
  party: ["🎉", "Mandou bem", "mandou 🎉 para"], strong: ["💪", "Força", "mandou força para"], thanks: ["🙏", "Valeu pela ajuda", "agradeceu"],
  coffee: ["☕", "Pausa pro café?", "chamou para um café"] };
const PRANK = {
  bark: ["🐶", "Latir", "É só o susto.", "latiu para"],
  ball: ["🎾", "Jogar bolinha", "A bolinha fica no degrau por 2 h.", "jogou uma bolinha em"],
  steal: ["🦴", "Roubar o osso", "Pode dar certo ou não. Se der, fica com ele por 4 h.", "tentou roubar o osso de"],
  water: ["💦", "Mangueira", "Deixa pingando por 2 h.", "molhou"],
  sock: ["🧦", "Roubar a meia", "O seu cachorro exibe a meia por 8 h.", "roubou a meia de"],
  dig: ["🕳️", "Cavar buraco", "O buraco fica no degrau por 6 h.", "cavou um buraco perto de"],
  balloon: ["🎈", "Amarrar balão", "Fica amarrado por 8 h.", "amarrou um balão em"],
  snowball: ["❄️", "Bola de neve", "Só no Natal. A neve fica 4 h.", "jogou uma bola de neve em", true],
  confetti: ["🎊", "Confete", "Só no Carnaval. O confete fica 4 h.", "jogou confete em", true],
};
const MOMENT_ICON = { level: "🎉", ach: "🏅", missions: "🎯", chest: "🎁", streak: "🔥" };
const BACK_MS = 24 * 3600e3; // dá para revidar por 24 h
const SEEN = "track.rkplayed";
const ago = (at) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(at)) / 60000));
  if (m < 1) return "agora";
  if (m < 60) return `há ${m} min`;
  if (m < 1440) return `há ${Math.round(m / 60)} h`;
  const d = Math.round(m / 1440);
  return `há ${d} ${d === 1 ? "dia" : "dias"}`;
};

let stage = null; // travessura em andamento
export const stageBusy = () => !!stage?.isConnected;

// manda reação, travessura, palmas (`ref`), visita ou revide (`back`). Usado também no quadro do colega e na visita.
export async function sendFun(to, kind, extra = {}, r = null) {
  try { return await api("POST", "/api/team/fun", { to, kind, period: r?.period || "week", metric: r?.metric || "xp", ...extra }); }
  catch (e) { toast("Não deu", String(e.message || e), { ms: 3500 }); return null; }
}
async function send(c, p, kind, extra = {}) {
  const res = await sendFun(p.id, kind, extra, c.r);
  if (!res) return;
  const group = PRANK[kind] ? "prank" : REACT[kind] ? "react" : "cheer";
  const left = res.left[group];
  const what = { prank: ["travessura", "travessuras"], react: ["reação", "reações"], cheer: ["palma", "palmas"] }[group][left === 1 ? 0 : 1];
  const title = PRANK[kind] ? `🐾 Lá vai ${c.names(c.me)[0]}!` : `${(REACT[kind] || ["👏"])[0]} Enviado para ${p.nick}`;
  toast(title, res.old ? `${p.nick} só vai ver quando atualizar o Track.` : extra.back ? "Revide não gasta as travessuras do dia."
    : left ? `Você ainda tem ${left} ${what} hoje.` : `Era a última das ${what} de hoje.`, { ms: 2600, kind: "ok" });
  c.redo();
}

function prankMenu(c, p, back = "") {
  const left = back ? 1 : c.r.fun_left.prank;
  const season = new Set(c.r.fun_season || []);
  const close = modal(back ? `↩ Revidar com ${c.names(p)[0]}` : `🐾 Aprontar com ${c.names(p)[0]}`, h("div", { class: "pf-menu" },
    h("small", { class: "muted" }, back ? "Revidar não gasta as travessuras de hoje. Todos da equipe veem."
      : left ? `Você tem ${left} ${left === 1 ? "travessura" : "travessuras"} hoje. Todos da equipe veem.` : "Você já usou as travessuras de hoje. Amanhã tem mais."),
    Object.entries(PRANK).filter(([k, x]) => !x[4] || season.has(k)).map(([k, [ic, name, txt]]) => h("button", { type: "button", class: "pf-opt", disabled: !left,
      onclick: () => { close(); send(c, p, k, back ? { back } : {}); } },
      h("span", { "aria-hidden": "true" }, ic), h("span", {}, h("b", {}, name), h("small", {}, txt))))),
  [["Fechar", () => {}, "ghost"]]);
}

// escolher a reação: uma fileira pequena embaixo do botão (Esc ou clicar fora fecha)
let pick = null;
function closePick() { pick?.remove(); pick = null; document.removeEventListener("pointerdown", outside, true); }
function outside(e) { if (pick && !pick.contains(e.target)) closePick(); }
function reactPick(btn, c, p, sentToday) {
  if (pick) { closePick(); return; }
  const r = btn.getBoundingClientRect();
  pick = h("div", { class: "pf-pick", role: "menu", "aria-label": `Reagir para ${c.names(p)[0]}`,
    onkeydown: (e) => { if (e.key === "Escape") { e.stopPropagation(); closePick(); btn.focus(); } } },
  Object.entries(REACT).map(([k, [ic, name]]) => h("button", { type: "button", role: "menuitem", disabled: sentToday.has(k),
    title: sentToday.has(k) ? `${name} · você já mandou hoje` : name, "aria-label": name, onclick: () => { closePick(); send(c, p, k); } }, ic)));
  document.body.append(pick);
  pick.style.left = `${Math.max(8, Math.min(innerWidth - pick.offsetWidth - 8, r.left + r.width / 2 - pick.offsetWidth / 2))}px`;
  pick.style.top = `${r.bottom + 6}px`;
  pick.querySelector("button:not(:disabled)")?.focus();
  setTimeout(() => document.addEventListener("pointerdown", outside, true));
}

// uma coluna por degrau (2º, 1º, 3º), alinhada com o pódio
// ordem dos degraus, da esquerda para a direita: 2º, 1º, 3º e, com empate, os outros nas pontas (4º, 5º da lista)
export function podiumSlots(top) {
  return [3, 1, 0, 2, 4].filter((i) => i < Math.max(3, top.length)).map((i) => [top[i], i + 1]);
}

export function funBar(c) {
  const { r, top, me, names } = c;
  if (!r.play || r.people.length < 2) return null;
  const nick = Object.fromEntries(r.people.map((p) => [p.id, p.nick]));
  const today = new Date().toDateString();
  return h("div", { class: "pf-bars" + (top.length > 3 ? " many" : "") }, podiumSlots(top).map(([p]) => {
    if (!p) return h("div", { class: "pf-bar" });
    const got = r.fun.filter((e) => e.to === p.id);
    const sentToday = new Set(got.filter((e) => e.from === me?.id && new Date(e.at).toDateString() === today).map((e) => e.kind));
    // só aparecem as reações que a pessoa recebeu (com o número); o "+" escolhe uma nova
    const btns = Object.entries(REACT).map(([k, [ic, name]]) => {
      const list = got.filter((e) => e.kind === k);
      if (!list.length) return null;
      const mine = sentToday.has(k);
      const who = [...new Set(list.map((e) => nick[e.from]))].join(", ");
      return h("button", { type: "button", class: "pf-btn" + (mine ? " on" : ""), disabled: p.me || !p.play || mine,
        title: [p.me ? "" : mine ? "Você já mandou hoje" : `${name} (${names(p)[0]})`, who ? `De ${who} (7 dias)` : ""].filter(Boolean).join(" · "),
        "aria-label": `${name}: ${names(p)[0]}, ${list.length}`, onclick: () => send(c, p, k) }, ic, h("i", {}, String(list.length)));
    });
    const more = !p.me && Object.keys(REACT).some((k) => !sentToday.has(k)) ? h("button", { type: "button", class: "pf-btn add", title: `Reagir para ${names(p)[0]}`,
      "aria-label": `Reagir para ${names(p)[0]}`, "aria-haspopup": "menu", onclick: (e) => reactPick(e.currentTarget, c, p, sentToday) }, "☺", h("i", {}, "+")) : null;
    return h("div", { class: "pf-bar" }, !p.play ? h("small", { class: "muted", title: `${p.nick} desligou as brincadeiras` }, "🔕 sem brincadeiras") : [...btns, more,
      !p.me && me ? h("button", { type: "button", class: "pf-btn paw", title: `Aprontar com ${names(p)[0]}`, "aria-label": `Aprontar com ${names(p)[0]}`, onclick: () => prankMenu(c, p) }, "🐾") : null]);
  }));
}

// palmas: botão pequeno com o número; usado no "Aconteceu na equipe" e no Concluído do colega
export function cheerBtn({ count, who, mine, can, label, onClap }) {
  if (!count && !can) return null;
  return h("button", { type: "button", class: "pf-clap" + (mine ? " on" : ""), disabled: !can || mine,
    title: [mine ? "Você aplaudiu" : can ? `Aplaudir: ${label}` : "", who?.length ? `Palmas de ${who.join(", ")}` : ""].filter(Boolean).join(" · "),
    "aria-label": `Aplaudir ${label}${count ? `, ${count} ${count === 1 ? "palma" : "palmas"}` : ""}`, onclick: (e) => { e.stopPropagation(); onClap(); } }, "👏", count ? h("i", {}, String(count)) : null);
}

// "Aconteceu na equipe" + as últimas do pódio, numa lista só (mais nova em cima). Travessura dá para rever e revidar.
export function funFeed(c) {
  const { r, names, me } = c;
  const by = Object.fromEntries(r.people.map((p) => [p.id, p]));
  const fun = r.play ? r.fun.filter((e) => e.kind !== "cheer" && by[e.from] && by[e.to]) : [];
  const moms = (r.moments || []).filter((m) => by[m.from]).map((m) => ({ ...m, moment: true }));
  const items = [...fun, ...moms].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 5);
  if (!items.length) return null;
  const cheers = r.play ? r.fun.filter((e) => e.kind === "cheer") : [];
  return h("ul", { class: "pf-feed", "aria-label": "Aconteceu na equipe" }, items.map((e) => {
    if (e.moment) {
      const a = by[e.from];
      const got = cheers.filter((x) => x.to === a.id && x.ref === "m" + e.id);
      return h("li", { class: "pf-mom" }, h("span", {}, MOMENT_ICON[e.kind] || "✨", " ", h("b", {}, a.me ? "Você" : names(a)[0]), ` ${e.text}`),
        h("small", { class: "muted" }, ago(e.at)),
        cheerBtn({ count: got.length, who: got.map((x) => by[x.from]?.nick || "?"), mine: got.some((x) => x.from === me?.id),
          can: r.play && !a.me && a.play, label: `${a.nick} ${e.text}`, onClap: () => send(c, a, "cheer", { ref: "m" + e.id }) }));
    }
    const a = by[e.from], b = by[e.to];
    const prank = PRANK[e.kind];
    // na visita, quem foi (e.dogs), não o escolhido de agora
    const went = e.kind === "visit" && e.dogs ? petList(a.pet).filter((d) => e.dogs.includes(d.id)) : [], pack = went.length > 1;
    const dog = pack ? went.map((d) => d.name || "Sem nome").join(" e ").replace(/ e (?=.* e )/g, ", ") : (went[0] || a.pet)?.name || `${gen(a.pet, "O cachorro", "A cachorrinha")} de ${a.nick}`;
    const end = e.kind !== "steal" ? "" : e.ok ? " e conseguiu!" : gen(a.pet, " e foi pego!", " e foi pega!");
    const canPlay = prank && !still() && c.top.includes(b);
    const canBack = prank && b.me && Date.now() - new Date(e.at) < BACK_MS && a.play
      && !r.fun.some((x) => x.from === me?.id && x.back === e.id);
    const mark = prank && b.me ? (r.marks || []).find((m) => m.id === e.id && MARK[m.kind]) : null;
    const verb = e.kind === "visit" ? `${pack ? "visitaram" : "visitou"} a casinha de` : prank ? prank[3] : REACT[e.kind]?.[2] || "";
    return h("li", {}, h("span", {}, e.kind === "visit" ? "🐾" : (prank || REACT[e.kind] || ["✨"])[0], " ", h("b", {}, prank || e.kind === "visit" ? dog : a.nick),
      e.back ? " revidou e" : "", ...(e.kind === "visit" && b.me ? [` ${pack ? "visitaram" : "visitou"} a sua casinha`] : [` ${verb} `, h("b", {}, b.me ? "você" : names(b)[0])]), end), h("small", { class: "muted" }, ago(e.at)),
    canPlay ? h("button", { type: "button", class: "rk-link", onclick: () => { if (!stageBusy()) run(c, [e]); } }, "rever") : null,
    canBack ? h("button", { type: "button", class: "rk-link", title: "Devolver a travessura (não gasta as do dia)", onclick: () => prankMenu(c, a, e.id) }, "↩ revidar") : null,
    mark ? h("button", { type: "button", class: "rk-link", title: `${MARK[mark.kind][3]} (some sozinho às ${mark.until.slice(11, 16)})`,
      onclick: () => dropMark(c, mark, [...document.querySelectorAll(`.pm[data-mark="${CSS.escape(mark.id)}"]`)]) }, `${MARK[mark.kind][0]} ${MARK[mark.kind][2]}`) : null);
  }));
}

// o que as travessuras deixaram: no cachorro e no degrau (pódio) ou um emoji ao lado do nome (lista)
const nickOf = (r, id) => r.people.find((p) => p.id === id)?.nick || "?";
const markTitle = (r, m) => `${MARK[m.kind][0]} ${nickOf(r, m.on)} ${MARK[m.kind][1]} até ${m.until.slice(11, 16)} (${nickOf(r, m.from)} aprontou)`;
function dropMark(c, m, els = []) { return clearMark(m, els, () => { c.r.marks = c.r.marks.filter((x) => x.id !== m.id); c.redo(); }); }
export function drawMarks(c, podium) {
  for (const m of c.r.marks || []) {
    const step = podium.querySelector(`.rk-step[data-id="${CSS.escape(m.on)}"]`);
    if (!step || !MARK[m.kind]) continue;
    const mine = m.to === c.me?.id;
    putMark(m.kind, step.querySelector(".pf-spot"), step, { id: m.id, title: MARK[m.kind][3], onClick: mine ? (els) => dropMark(c, m, els) : null });
  }
}
export const markBadges = (r, p) => (r.marks || []).filter((m) => m.on === p.id && MARK[m.kind])
  .map((m) => h("span", { class: "pf-badge", title: markTitle(r, m), "aria-label": markTitle(r, m) }, MARK[m.kind][0]));

// abre o Ranking: mostra as travessuras das últimas 24 h que esta tela ainda não mostrou (no máx. 3)
export function playNew(c) {
  if (!c.r.play || stageBusy() || document.hidden) return;
  let seen;
  try { seen = JSON.parse(localStorage.getItem(SEEN) || "[]"); } catch { seen = []; }
  const inTop = new Set(c.top.map((p) => p.id));
  const fresh = c.r.fun.filter((e) => PRANK[e.kind] && !seen.includes(e.id) && inTop.has(e.to) && Date.now() - new Date(e.at) < 864e5);
  if (!fresh.length) return;
  localStorage.setItem(SEEN, JSON.stringify([...fresh.map((e) => e.id), ...seen].slice(0, 200)));
  if (!still()) run(c, fresh.slice(0, 3).reverse());
}

async function run(c, events) {
  const podium = document.querySelector(".rk-podium");
  if (!podium) return;
  const box = h("div", { class: "pf-stage", "aria-hidden": "true" });
  stage = box;
  podium.append(box);
  try { for (const e of events) if (box.isConnected) await playScene(box, podium, e, c.r.people.find((p) => p.id === e.from)); }
  finally { box.remove(); if (stage === box) stage = null; }
}
