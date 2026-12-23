// Ranking da equipe (team.py): cada Track grava o seu arquivo na pasta da área e lê o dos outros.
// A tela pergunta a cada 5 s enquanto está aberta; nada aqui grava na pasta direto.
import { reviewClean, askClean } from "./cleanup.js";
import { S, api, h, icon, toast, fmtFull, fmtDate, dueBadge, todayISO, parseISO, iso, addDays, seg, confirmBox, modal, STATUS, statusDot, sinceTxt, dogPack, petList } from "./core.js";
import { BARE, isLite, mascot } from "./mascot.js";
import { petVisit } from "./petvisit.js";
import { openPark } from "./petpark.js";
import { suggestSheet, ANS, onTheWay } from "./suggest.js";
import { noticeBox } from "./notices.js";
import { openDemands } from "./demands.js";
import { funBar, funFeed, playNew, stageBusy, cheerBtn, sendFun, podiumSlots, drawMarks, markBadges } from "./podiumfun.js";
import { lastWeek } from "./lastweek.js";

const R = { slow: 0, period: localStorage.getItem("track.rankper") || "week", ref: null, timer: 0, last: "",
  person: null, pview: "board", week: 0, near: false,
  metric: localStorage.getItem("track.rkmetric") || "xp", names: localStorage.getItem("track.rkname") || "person",
  tab: "rank", who: null, board: null,
  data: null, pdata: {} };  // data/pdata = última resposta: a tela abre na hora com ela e confere em seguida
const PERIODS = [["day", "Dia"], ["week", "Semana"], ["month", "Mês"], ["year", "Ano"]];
const METRIC = { xp: ["XP", "XP"], coins: ["🦴 Ossinhos", "🦴"], done: ["✅ Tarefas", "tarefas"] };
const MEDAL = ["🥇", "🥈", "🥉"];
const MONTHS_LONG = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const rankUrl = () => `/api/team/ranking?period=${R.period}&metric=${R.metric}${R.ref ? `&ref=${R.ref}` : ""}`;

/** Volta ao começo do Ranking: pódio do período atual, sem pessoa aberta. Período e contagem ficam. */
export function resetRanking() { Object.assign(R, { person: null, pview: "board", week: 0, near: false, tab: "rank", who: null, ref: null, sentAll: null }); }

// O que decide se a tela mudou. "Visto agora" e a hora da gravação mudam a cada consulta e não aparecem
// para quem está com o Track aberto: contando com eles, o Ranking se refazia inteiro a cada 4 s (e um
// clique no meio se perdia). `min` = os "há 5 min" do pódio andam.
const calm = (p) => (p.online ? { ...p, seen_at: "" } : p);
function keyOf(r) {
  if (R.person) return "p" + R.pview + R.week + (localStorage.getItem("track.rkdone7") || "") + (localStorage.getItem("track.rkweeks") || "") + JSON.stringify(R.pview === "game" ? { ...r, seen_at: "" } : calm(r));
  if (R.tab === "status") return "s" + R.names + R.who + JSON.stringify({ ...r, last_ok: "" });
  const min = r.fun?.length ? Math.floor(Date.now() / 60000) : "";
  return R.names + min + JSON.stringify({ ...r, last_ok: "", people: r.people.map(calm) });
}

export async function renderRanking(root) {
  clearInterval(R.timer);
  const box = h("div", { class: "rk" });
  root.replaceChildren(box);
  R.last = "";
  let joined = null;
  const tick = async () => {
    if (!box.isConnected || S.view !== "ranking") { clearInterval(R.timer); return; }
    let r;
    const redo = () => { R.last = ""; paint(); tick(); };
    if (R.person) {  // quadro/calendário de alguém (pode ser você)
      try { r = await api("GET", `/api/team/person/${encodeURIComponent(R.person)}`); }
      catch (e) { R.person = null; toast("Não deu para abrir", String(e.message || e)); redo(); return; }
      R.pdata[R.person] = r;
      if (!box.isConnected || !R.person) return;
      const key = keyOf(r);
      if (key === R.last) return;
      R.last = key;
      personView(box, r, redo);
      return;
    }
    if (R.tab === "status") {  // demandas de todos, por status
      try { r = await api("GET", "/api/team/status"); } catch (e) {
        if (!box.childElementCount) box.replaceChildren(h("div", { class: "empty" }, "Não deu para ler os status.", h("br"), String(e.message || e)));
        return;
      }
      if (R.tab !== "status" || R.person) return;
      if (!r.enabled) { if (joined !== false) { joined = false; box.replaceChildren(joinCard(r, () => renderRanking(root))); } return; }
      joined = true;
      R.board = r;
      const key = keyOf(r);
      if (key === R.last || !box.isConnected) return;
      R.last = key;
      drawStatus(box, r, redo);
      return;
    }
    const url = rankUrl();
    try { r = await api("GET", url); } catch (e) {
      if (!box.childElementCount) box.replaceChildren(h("div", { class: "empty" }, "Não deu para ler o ranking.", h("br"), String(e.message || e)));
      return;
    }
    if (url !== rankUrl() || R.person || R.tab !== "rank") return;  // mudou de filtro enquanto esperava
    if (!r.enabled) {
      if (joined !== false) { joined = false; box.replaceChildren(joinCard(r, () => renderRanking(root))); }
      return;
    }
    joined = true;
    R.data = r;
    const key = keyOf(r);
    if (key === R.last || !box.isConnected) return;  // nada mudou: não redesenha (sem piscar)
    if (R.last && stageBusy()) return;  // tem cachorro aprontando no pódio: espera acabar
    R.last = key;
    draw(box, r, redo);
  };
  // desenha na hora com o que já tem (troca de período/filtro também), e confere com o programa
  const paint = () => {
    const again = () => { R.last = ""; paint(); tick(); };
    if (R.person && R.pdata[R.person]) { R.last = keyOf(R.pdata[R.person]); personView(box, R.pdata[R.person], again); return; }
    if (!R.person && R.tab === "status") {
      if (R.board?.enabled) { R.last = keyOf(R.board); drawStatus(box, R.board, again); }
      return;
    }
    if (!R.person && R.data && R.data.enabled) {
      const d = R.data;
      const same = d.period === R.period && d.metric === R.metric && !R.ref;
      if (same) { R.last = keyOf(d); draw(box, d, again); }  // a conferência só refaz se algo mudou
    }
  };
  // trocou algo na casinha: muda aqui na hora e só relê do programa depois que ele gravou
  R.repet = (pet, saved) => {
    const { name, look, outfit, breed, color, extra, gender, house } = pet, others = (pet.dogs || []).filter((d) => d.id !== pet.dog);
    const dress = (p) => (p?.me && p.pet ? { ...p, pet: { ...p.pet, name, look, outfit, breed, color, extra, gender, house, ...(p.pet.others || others.length ? { others } : {}) } } : p);
    if (R.data?.people) R.data = { ...R.data, people: R.data.people.map(dress) };
    if (R.person && R.pdata[R.person]) R.pdata[R.person] = dress(R.pdata[R.person]);
    R.last = "";
    if (saved) tick(); else paint();
  };
  if (!R.escOn) {
    R.escOn = true;
    document.addEventListener("track:pet", (e) => { if (S.view === "ranking") R.repet?.(e.detail, e.cancelable); });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && R.person && S.view === "ranking" && document.querySelector("#modal")?.hidden !== false && !document.querySelector(".set-wrap, .tour-card:not([hidden])")) {
        R.person = null; R.last = ""; renderRanking(document.querySelector("#view"));
      }
    });
  }
  paint();
  await tick();
  // com as Configurações por cima não há o que atualizar: a janela fica com o PC só para ela
  R.timer = setInterval(() => { if (!document.querySelector(".set-wrap") && !(isLite() && ++R.slow % 4)) tick(); }, 4000); // modo leve: a cada 16 s
}

/** Quadro de alguém dentro da aba Quadro (teamstrip.js). Devolve a função que confere se algo mudou. */
export function peekBoard(box, id, back) {
  // Quadro, Status ou Calendário: continua na mesma aba ao passar de uma pessoa para outra
  if (R.pview === "game") R.pview = "board";
  Object.assign(R, { person: id, week: 0, near: false, next: null, sentAll: null, embed: back, last: "" });
  const mine = () => box.isConnected && R.embed === back && R.person === id;
  const draw = (r) => {
    const q = (S.search || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(), key = q + keyOf(r);
    if (key === R.last) return;
    R.last = key;
    const has = (t) => t.title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().includes(q);
    personView(box, q ? { ...r, tasks: r.tasks.filter(has) } : r, () => { R.last = ""; draw(R.pdata[id]); tick(); });
  };
  const tick = async () => {
    let r;
    try { r = await api("GET", `/api/team/person/${encodeURIComponent(id)}`); } catch { if (mine()) back(); return; } // o api() já avisou
    R.pdata[id] = r;
    if (mine()) draw(r);
  };
  if (R.pdata[id]) draw(R.pdata[id]);
  tick();
  return tick;
}
export function endPeek() { if (R.embed) { R.embed = null; resetRanking(); } }

// onde está o problema com a pasta: cada passo (achar, ler, gravar) com o motivo
const checkBtn = () => h("button", { class: "btn small", onclick: checkFolder }, "Testar conexão");
export async function checkFolder() {
  const body = h("div", { class: "rk-check" }, h("p", { class: "muted" }, "Testando a pasta da equipe…"));
  modal("🔌 Conexão com a pasta da equipe", body, [["Fechar", () => {}, "primary"]]);
  let r;
  try { r = await api("POST", "/api/team/check"); } catch { body.replaceChildren("Não deu para testar."); return; }
  body.replaceChildren(
    h("ul", {}, r.steps.map(([name, ok, text]) => h("li", { class: ok ? "ok" : "bad" }, h("b", {}, `${ok ? "✅" : "❌"} ${name}`), h("small", {}, text)))),
    h("p", {}, r.ok ? "Tudo certo: a pasta abre e aceita gravação." : "O primeiro ❌ é onde está o problema. Se for a pasta não encontrada, confira a rede ou a VPN; se for permissão, peça acesso de gravação na pasta."),
    r.dir ? h("small", { class: "muted" }, r.dir) : "");
}

function label(r) {
  const s = parseISO(r.start), today = todayISO();
  if (r.period === "day") return r.start === today ? "Hoje" : fmtFull(r.start);
  if (r.period === "week") return `${fmtFull(r.start).slice(0, 5)} a ${fmtFull(r.end).slice(0, 5)}` + (today >= r.start && today <= r.end ? " · esta semana" : "");
  if (r.period === "month") return `${MONTHS_LONG[s.getMonth()]} de ${s.getFullYear()}`;
  return String(s.getFullYear());
}

function shift(r, dir) {
  const s = parseISO(r.start);
  if (r.period === "day") return iso(addDays(s, dir));
  if (r.period === "week") return iso(addDays(s, 7 * dir));
  if (r.period === "month") return iso(new Date(s.getFullYear(), s.getMonth() + dir, 1));
  return iso(new Date(s.getFullYear() + dir, 0, 1));
}

// todos os cachorros da pessoa, do mesmo tamanho (no pódio, com mais largura)
export const pup = (p, size) => dogPack(p.pet || {}, p.pet?.level || 1, size, { cls: "rk-pup", wide: size >= 56 });

// nome no ranking: "Edu (Olivia)" ou "Olivia (Edu)", conforme a chave Pessoa/Cachorro. Com dois cachorros ou mais,
// vão todos: "Edu (Olivia e Mel)" (0.8.3)
function names(p) {
  const l = petList(p.pet).map((d) => (d.name || "").trim()).filter(Boolean);
  const dog = l.length < 2 ? l[0] || "" : `${l.slice(0, -1).join(", ")} e ${l[l.length - 1]}`;
  const [main, sub] = R.names === "dog" && dog ? [dog, p.nick] : [p.nick, dog];
  return [main, sub];
}
const fmtScore = (p, metric) => metric === "xp" ? `${p.score} XP` : metric === "coins" ? `${p.score} 🦴` : `${p.score} ${p.score === 1 ? "tarefa" : "tarefas"}`;

export function teamLogo(logo, size = 28) {
  if (logo?.img) return h("img", { class: "rk-logo", src: logo.img, alt: "Logotipo da equipe", style: { width: size + "px", height: size + "px" } });
  return h("span", { class: "rk-logo em", "aria-hidden": "true", style: { fontSize: Math.round(size * 0.8) + "px" } }, logo?.emoji || "👥");
}

// topo: logotipo + nome da equipe (gravados na pasta, todos veem) + quantas pessoas + Ranking | Status
// grava o meu cartão e lê o de todos agora (sozinho, o Ranking já atualiza a cada poucos segundos)
function refreshBtn(redo) {
  return h("button", { class: "btn small rk-refresh" + (R.syncing ? " busy" : ""), disabled: !!R.syncing, title: "Buscar agora os dados de todos na pasta da equipe", onclick: async (e) => {
    const b = e.currentTarget;
    R.syncing = true; b.disabled = true; b.classList.add("busy");
    try {
      const x = await api("POST", "/api/team/refresh");
      if (x.ok) toast("🔄 Ranking atualizado", `Às ${x.at.slice(11, 16)}`, { kind: "ok", ms: 2200 });
      else toast("Não deu para atualizar", `${x.error}. Mostrando a última leitura.`, { kind: "bad", ms: 5000, actions: [["Testar conexão", checkFolder]] });
    } catch { /* o api() já avisou */ } finally { R.syncing = false; if (S.view === "ranking") redo(); }
  } }, icon("refresh", 14), "Atualizar");
}

function teamHead(r, redo) {
  const people = r.people;
  return h("div", { class: "rk-head" },
    h("div", { class: "rk-name" },
      h("button", { class: "rk-logo-btn", title: "Trocar o logotipo da equipe", "aria-label": "Trocar o logotipo da equipe", onclick: () => logoDialog(r.team_logo, redo) }, teamLogo(r.team_logo, 30)),
      r.team_name ? h("b", {}, r.team_name) : h("b", { class: "muted" }, "Equipe sem nome"),
      h("small", { class: "muted" }, `${people.length} ${people.length === 1 ? "pessoa" : "pessoas"}`),
      h("button", { class: "btn small ghost", title: "O nome aparece para todos da equipe e para quem for entrar",
        onclick: () => nameDialog(r.team_name, redo) }, icon("edit", 13), r.team_name ? "Renomear" : "Dar um nome")),
    h("div", { class: "rk-head-r" },
      h("button", { class: "btn small rk-park", title: "Os cachorros da equipe juntos, no Parque ou no Escritório", onclick: () => openPark() }, "☕ Tomar um café?"),
      refreshBtn(redo),
      seg([["rank", "🏅 Ranking"], ["status", "🚦 Status"]], R.tab, (v) => { R.tab = v; redo(); }, "Ver"),
      seg([["person", "👤 Pessoa"], ["dog", "🐶 Cachorro"]], R.names, (v) => { R.names = v; localStorage.setItem("track.rkname", v); redo(); }, "Mostrar primeiro o nome da"),
      people.length > 1 ? null : h("button", { class: "btn small", onclick: () => invite(r) }, "✉️ Convidar colegas")));
}

// ============================================================ status: as demandas de todos, por situação
function drawStatus(box, r, redo) {
  const people = r.people;
  if (R.who && !people.some((p) => p.id === R.who)) R.who = null;
  const byId = Object.fromEntries(people.map((p) => [p.id, p]));
  const shown = r.tasks.filter((t) => !R.who || t.who === R.who);
  const when = (t) => (t.plan && t.due ? (t.plan < t.due ? t.plan : t.due) : t.plan || t.due || "9999");
  const pick = (id) => { R.who = R.who === id ? null : id; redo(); };
  const bar = h("div", { class: "rk-bar rk-pick", role: "group", "aria-label": "Mostrar só uma pessoa" },
    h("button", { type: "button", class: "rk-pchip" + (R.who ? "" : " on"), "aria-pressed": String(!R.who), onclick: () => { R.who = null; redo(); } }, "Todos", h("small", {}, String(r.tasks.length))),
    people.map((p) => h("button", { type: "button", class: "rk-pchip" + (R.who === p.id ? " on" : ""), "aria-pressed": String(R.who === p.id),
      title: p.share === "rank" ? `${p.nick} compartilha só o ranking` : `Só as de ${p.nick}`, onclick: () => pick(p.id) },
      pup(p, 22), names(p)[0], h("small", {}, p.share === "rank" ? "🔒" : String(p.count)))));
  const warn = r.error ? h("div", { class: "rk-warn", role: "status" }, "⚠️ ", h("b", {}, "Sem conexão com a pasta da equipe: "), r.error, ". Mostrando a última leitura.", checkBtn()) : null;
  const cols = h("div", { class: "rk-board rk-sboard" }, Object.entries(STATUS).map(([s, title]) => {
    const list = shown.filter((t) => t.status === s);
    // parado há mais tempo em cima; em "A fazer", a data mais perto
    list.sort((a, b) => (s === "todo" ? 0 : String(a.since || "9").localeCompare(String(b.since || "9"))) || when(a).localeCompare(when(b)) || b.prio - a.prio);
    return h("section", { class: `rk-col st-${s}`, "aria-label": title },
      h("header", {}, h("b", {}, statusDot(s), " ", title), h("small", { class: "muted" }, String(list.length))),
      h("div", { class: "rk-cards", "data-s": s }, list.length ? list.map((t) => statusCard(t, byId[t.who], redo)) : h("div", { class: "rk-empty" }, "Nada aqui")));
  }));
  const tops = Object.fromEntries([...box.querySelectorAll(".rk-sboard .rk-cards")].map((c) => [c.dataset.s, c.scrollTop]));
  box.replaceChildren(teamHead(r, redo), bar, warn || "", cols,
    h("p", { class: "rk-rules muted" }, "Cada um muda o próprio status na etiqueta do cartão, no Quadro. Aparece só o que a pessoa compartilha. ",
      h("button", { class: "rk-link", onclick: () => S.actions.openSettings("team") }, "O que eu compartilho")));
  box.querySelectorAll(".rk-sboard .rk-cards").forEach((c) => { c.scrollTop = tops[c.dataset.s] || 0; });
}
function statusCard(t, p, redo) {
  if (!p) return null;
  const open = () => (p.me ? S.actions.openTask(t.id) : openPerson(p.id, redo));
  const info = t.status === "todo" ? "" : [t.status === "waiting" ? t.waiting : "", sinceTxt(t.since)].filter(Boolean).join(", ");
  return h("div", { class: "rk-tcard rk-scard" + (t.prio === 2 ? " hi" : "") + (t.tk ? " tk" : ""), tabindex: "0", role: "button",
    title: p.me ? "Abrir a sua tarefa" : `Ver o quadro de ${p.nick}`, onclick: open,
    onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } } },
    h("div", { class: "rk-tt" }, t.prio === 2 ? h("span", { title: "Prioridade alta" }, "🚩 ") : null, t.title),
    h("div", { class: "rk-swho" }, pup(p, 22), h("span", {}, h("b", {}, names(p)[0]), info ? ` · ${info}` : null)),
    t.due || t.check ? h("div", { class: "rk-tmeta" }, dueBadge({ due_date: t.due, due_time: t.time }),
      t.check ? h("span", { class: "rk-chk", title: "Checklist" }, `☑ ${t.check[0]}/${t.check[1]}`) : null) : null);
}

function draw(box, r, redo) {
  const people = r.people;
  const metric = r.metric || "xp";
  const current = todayISO() >= r.start && todayISO() <= r.end;
  const bar = h("div", { class: "rk-bar" },
    seg(PERIODS, r.period, (v) => { R.period = v; R.ref = null; localStorage.setItem("track.rankper", v); redo(); }, "Período"),
    seg(Object.entries(METRIC).map(([v, [t]]) => [v, t]), metric, (v) => { R.metric = v; localStorage.setItem("track.rkmetric", v); redo(); }, "Contar por"),
    h("div", { class: "rk-nav" },
      h("button", { class: "icon-btn", title: "Anterior", "aria-label": "Período anterior", onclick: () => { R.ref = shift(r, -1); redo(); } }, icon("left", 16)),
      h("b", { class: "rk-when" }, label(r)),
      h("button", { class: "icon-btn", title: "Próximo", "aria-label": "Próximo período", disabled: current, onclick: () => { R.ref = shift(r, 1); redo(); } }, icon("right", 16)),
      !current ? h("button", { class: "btn small ghost", onclick: () => { R.ref = null; redo(); } }, "Voltar para agora") : null),
    h("span", { class: "rk-team", title: "Soma de todos no período" },
      `👥 Equipe: ${r.team_done} ${r.team_done === 1 ? "tarefa" : "tarefas"} · ${r.team_xp} XP · ${r.team_coins} 🦴`));

  const warn = r.error ? h("div", { class: "rk-warn", role: "status" }, "⚠️ ", h("b", {}, "Sem conexão com a pasta da equipe: "), r.error,
    ". O resto do Track funciona normal; volta sozinho quando a pasta abrir.", checkBtn()) : null;

  const head = teamHead(r, redo);

  // só você: o ranking aparece igual (você em 1º) + convite e comparação com o período anterior
  const me0 = people.find((p) => p.me);
  const unit = METRIC[metric][1];
  const alone = r.loading ? h("div", { class: "rk-invite", role: "status" }, h("div", {}, h("b", {}, "⏳ Lendo a pasta da equipe… "), "Os colegas aparecem em instantes."))
    : people.length <= 1 ? h("div", { class: "rk-invite" },
    h("div", {}, h("b", {}, "Por enquanto só você está na equipe. "),
      "Quando um colega entrar na mesma pasta, ele aparece aqui em poucos segundos."),
    me0 ? h("div", { class: "rk-vs" }, `Você no período anterior: ${me0.prev} ${unit}`,
      me0.score || me0.prev ? h("b", { class: me0.score >= me0.prev ? "up" : "down" }, me0.score >= me0.prev ? ` ▲ +${me0.score - me0.prev}` : ` ▼ ${me0.prev - me0.score}`) : null,
      " · bata a sua marca!") : null) : null;

  const nameEl = (p, cls) => { const [m, sub] = names(p); return h("b", { class: cls }, m, sub ? h("small", { class: "rk-sub" }, ` (${sub})`) : null); };
  // pódio: posições 1 a 3; com empate pode ter mais de 3 pessoas (até 5 degraus, o resto vira "+N"). Sozinho: você no pódio
  const onPodium = people.length === 1 ? people : people.filter((p) => p.score > 0 && p.pos <= 3);
  const top = onPodium.slice(0, 5);
  const hidden = onPodium.slice(5);
  const mine = hidden.findIndex((p) => p.me);
  if (mine >= 0) [top[4], hidden[mine]] = [hidden[mine], top[4]];  // eu nunca fico no "+N"
  const tied = (p) => p.score > 0 && people.filter((q) => q.pos === p.pos).length > 1;
  // pódio sempre com os três degraus (2º, 1º, 3º); sem gente com pontos, o lugar fica livre
  const free = (n) => h("div", { class: `rk-step free s${n}` },
    mascot(1, n === 1 ? 96 : 76, "rk-pup", { look: BARE, breed: "vira", color: "" }),
    h("b", { class: "rk-nick" }, "Lugar livre"),
    h("span", { class: "rk-xp" }, current ? "pode ser seu" : "ninguém"),
    h("div", { class: "rk-block" }, String(n)));
  const podium = h("div", {}, h("div", { class: "rk-podium" + (top.length > 3 ? " many" : "") },
    podiumSlots(top).map(([p, n]) => !p ? free(n) : h("button", { type: "button", "data-id": p.id, class: `rk-step s${p.pos}` + (p.me ? " me" : ""),
      title: `Ver o quadro e o calendário de ${p.me ? "você (como a equipe vê)" : p.nick}`, onclick: () => openPerson(p.id, redo) },
      h("span", { class: "rk-medal", "aria-hidden": "true" }, MEDAL[p.pos - 1] || ""),
      h("span", { class: "pf-spot" }, dogBtn(p, (p.pos === 1 ? 96 : 76) - (top.length > 3 ? 16 : 0), redo)),
      nameEl(p, "rk-nick"),
      h("span", { class: "rk-xp" }, fmtScore(p, metric)),
      h("div", { class: "rk-block" }, h("span", {}, String(p.pos), tied(p) ? h("small", {}, "empate") : null))))),
    hidden.length ? h("div", { class: "rk-none" }, `+${hidden.length} ${hidden.length === 1 ? "pessoa empatada" : "pessoas empatadas"} em ${hidden[0].pos}º: ${hidden.map((p) => names(p)[0]).join(", ")}`) : null,
    top.length ? null : h("div", { class: "rk-none" }, current ? "Ninguém pontuou ainda neste período. Conclua uma tarefa e assuma a liderança! 🚀" : "Ninguém pontuou neste período."));

  // reagir e aprontar: só no período de agora; uma coluna embaixo de cada degrau
  const fun = { r, top, me: me0, names, dog: pup, redo };
  const bars = current && top.length ? funBar(fun) : null;
  if (current) drawMarks(fun, podium);

  const list = h("ol", { class: "rk-list", "aria-label": "Classificação" }, people.map((p) => {
    const moved = current && r.period !== "year" && p.prev > 0 && p.score > 0 ? p.prev_pos - p.pos : 0;
    const others = [metric !== "xp" ? `${p.xp} XP` : null, metric !== "coins" ? `${p.coins} 🦴` : null, metric !== "done" ? `✅ ${p.done}` : null].filter(Boolean).join(" · ");
    return h("li", { class: "rk-row" + (p.me ? " me" : ""), tabindex: "0", role: "button",
      title: `Ver o quadro e o calendário de ${p.me ? "você (como a equipe vê)" : p.nick}`,
      onclick: () => openPerson(p.id, redo), onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openPerson(p.id, redo); } } },
      h("span", { class: "rk-pos", title: p.score ? `${p.pos}º lugar${tied(p) ? " (empate)" : ""}` : "Ainda sem pontos no período" }, !p.score ? "—" : p.pos <= 3 ? MEDAL[p.pos - 1] : `${p.pos}º`),
      dogBtn(p, 34, redo),
      h("div", { class: "rk-who" },
        h("div", { class: "rk-who-t" }, nameEl(p), p.me ? h("small", { class: "rk-you" }, "você") : null, current && !top.includes(p) ? markBadges(r, p) : null,
          h("i", { class: "rk-dot" + (p.online ? " on" : ""), title: p.online ? "Com o Track aberto agora" : `Visto por último ${seen(p.seen_at)}` })),
        h("small", { class: "muted" }, [p.pet?.title, p.streak ? `🔥 ${p.streak} ${p.streak === 1 ? "dia" : "dias"}` : "",
          p.pending ? "falta atualizar o Track" : "", p.newer ? "usa uma versão mais nova do Track" : ""].filter(Boolean).join(" · ") || " ")),
      moved ? h("span", { class: "rk-move " + (moved > 0 ? "up" : "down"), title: "Em relação ao período anterior" }, moved > 0 ? `▲${moved}` : `▼${-moved}`) : h("span"),
      h("span", { class: "rk-done", title: "Os outros números do período" }, others),
      h("b", { class: "rk-pts" }, fmtScore(p, metric)));
  }));

  const me = people.find((p) => p.me);
  const lead = people[0];
  const tip = me && lead && me.pos > 1 && lead.score > me.score
    ? h("div", { class: "rk-tip" }, `Faltam ${lead.score - me.score + 1} ${unit} para você passar ${names(lead)[0]}.`) : null;
  const rule = { xp: "Conta o XP das tarefas concluídas (até 300 por dia; tarefa criada e concluída em menos de 2 min não conta). ",
    coins: "Conta os ossinhos ganhos no período (tarefas, conquistas, desafios, baú); gastar na loja não tira pontos. ",
    done: "Conta as tarefas concluídas no período. " }[metric];

  box.replaceChildren(head, bar, warn || "", alone || "", h("div", { class: "rk-grid" },
    h("section", { class: "rk-card" }, podium, bars, tip, current ? funFeed(fun) : null),
    h("section", { class: "rk-card" }, list)),
  current ? lastWeek(fun, { name: nameEl, dog: (p, size) => dogBtn(p, size, redo) }) || "" : "",
  h("p", { class: "rk-rules muted" }, rule, "Atualiza sozinho a cada poucos segundos. ",
    h("button", { class: "rk-link", onclick: () => S.actions.openSettings("team") }, "Configurações da equipe")));
  if (current) playNew(fun);
}

const LOGO_EMOJIS = ["👥", "🦉", "🚀", "📊", "📈", "🧠", "⚡", "🔥", "🏆", "🎯", "💡", "🛰️", "🐺", "🦊", "🐝", "🦁", "🐧", "🌟", "💎", "🧩", "🛡️", "⚙️", "🌱", "🍀"];
function logoDialog(cur, after) {
  const save = async (logo, msg) => {
    try { await api("POST", "/api/team/logo", { logo }); toast(msg || "🎨 Logotipo salvo", "Todos da equipe já veem.", { ms: 2000, kind: "ok" }); close(); after?.(); }
    catch (e) { toast("Não deu", String(e.message || e)); }
  };
  const file = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp", hidden: true, onchange: async () => {
    const f = file.files?.[0];
    if (!f) return;
    try { await save({ img: await shrink(f, 96) }); } catch { toast("Não deu para ler a imagem", "Use PNG ou JPG."); }
  } });
  const grid = h("div", { class: "rk-emojis" }, LOGO_EMOJIS.map((e) => h("button", { type: "button", class: cur?.emoji === e ? "on" : "", onclick: () => save({ emoji: e }) }, e)));
  const close = modal("🎨 Logotipo da equipe", h("div", { class: "rk-lbl" },
    h("small", { class: "muted" }, "Escolha um emoji ou uma imagem (o Track reduz para 96 px). Aparece no Ranking de todos."),
    grid, file,
    h("div", { class: "rk-logo-act" },
      h("button", { class: "btn", type: "button", onclick: () => file.click() }, "🖼️ Escolher imagem…"),
      cur ? h("button", { class: "btn ghost", type: "button", onclick: () => save(null, "Logotipo tirado") }, "Tirar o logotipo") : null)),
  [["Fechar", () => {}, "ghost"]]);
}
// reduz a imagem no canvas (arquivo pequeno na pasta da rede)
function shrink(f, size) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = c.height = size;
      const g = c.getContext("2d");
      const k = Math.max(size / img.width, size / img.height);
      const w = img.width * k, hh = img.height * k;
      g.drawImage(img, (size - w) / 2, (size - hh) / 2, w, hh);
      URL.revokeObjectURL(img.src);
      res(c.toDataURL("image/png"));
    };
    img.onerror = rej;
    img.src = URL.createObjectURL(f);
  });
}

// ============================================================ quadro e calendário de alguém da equipe
const SHARE_TXT = { rank: "só o ranking", area: "as demandas da área", all: "todas as demandas" };
function openPerson(id, redo) { R.person = id; R.week = 0; R.near = false; R.pview = R.next || "board"; R.next = null; document.querySelector("#view").scrollTop = 0; redo(); }

// clicar no cachorro abre direto o cachorro e as conquistas; no resto do cartão, a última aba usada
/** Abre direto a casinha de alguém da equipe (vem do Parque). */
export function visitPerson(id) {
  if (S.view !== "ranking") S.actions.go("ranking");
  Object.assign(R, { person: id, pview: "game", near: true, week: 0, next: null });
  S.actions.render();
}
const toGame = (p, redo) => (e) => { e.stopPropagation(); R.next = "game"; openPerson(p.id, redo); };
function dogBtn(p, size, redo) {
  const el = pup(p, size);
  el.classList.add("rk-dogbtn");
  el.title = p.me ? "Ver o seu cachorro e as suas conquistas" : `Ver o cachorro e as conquistas de ${p.nick}`;
  el.addEventListener("click", toGame(p, redo));
  return el;
}

// Cachorro e conquistas numa página só. Clicar no cartão do cachorro abre a visita (casinha e brincar) no
// lugar dele; `R.visit` guarda o mesmo elemento enquanto o cachorro não muda (não corta a brincadeira).
function gameView(p, redo) {
  const rest = gameParts(p);
  if (!R.near) {
    R.visit = null;
    return h("div", { class: "rk-game" }, h("button", { type: "button", class: "rk-card rk-ghero", title: "Ver de perto, com a casinha, e brincar", onclick: () => { R.near = true; redo(); } },
      pup(p, 120), h("span", { class: "rk-ght" }, h("b", {}, p.pet?.name || "Mascote sem nome"), h("span", {}, [`Nível ${p.pet?.level || 1}`, p.pet?.title].filter(Boolean).join(" · ")),
        p.game?.since ? h("small", { class: "muted" }, `Usa o Track desde ${fmtFull(p.game.since)}`) : null, h("span", { class: "rk-gsee" }, "🏠 Ver de perto e brincar"))), rest);
  }
  const key = p.id + JSON.stringify(p.pet);
  if (R.visit?.key === key && R.visit.grid.isConnected) {
    while (R.visit.el.nextSibling) R.visit.el.nextSibling.remove();
    R.visit.grid.append(...rest);
    return R.visit.grid;
  }
  const el = h("div", { class: "rk-near" }, petVisit(p),
    h("button", { type: "button", class: "btn small ghost", onclick: () => { R.near = false; redo(); } }, "Ver menor"));
  R.visit = { key, el, grid: h("div", { class: "rk-game near" }, el, rest) };
  return R.visit.grid;
}

function gameParts(p) {
  const g = p.game;
  if (!g) return [h("section", { class: "rk-card" }, h("h3", {}, `${p.nick} ainda usa uma versão antiga do Track`), h("p", { class: "muted" }, "As conquistas aparecem quando essa pessoa atualizar para a 0.7.11."))];
  const got = g.achievements.filter((a) => a.unlocked_at);
  const nums = [["⭐", g.xp, "XP no total"], ["✅", g.done, "tarefas concluídas"], ["🎯", g.on_time == null ? "—" : `${g.on_time}%`, "entregues no prazo"], ["🔥", g.streak, "dias seguidos"],
    ["🌋", g.best_streak, "recorde de dias seguidos"], ["📆", g.active_days, "dias com entrega"], ["📋", g.missions, "missões do dia"], ["🚩", g.challenges, "desafios completos"],
    ["🎁", g.chests, "baús abertos"], ["👕", g.items, "itens da loja"], ["🦴", g.wallet, "ossinhos no saldo"]];
  const list = [...got.sort((a, b) => b.unlocked_at.localeCompare(a.unlocked_at)), ...g.achievements.filter((a) => !a.unlocked_at)];
  return [
    h("section", { class: "rk-card" }, h("h3", {}, "Números do jogo"),
      h("div", { class: "rk-nums" }, nums.map(([i, n, t]) => h("div", {}, h("span", { "aria-hidden": "true" }, i), h("b", {}, String(n ?? 0)), h("small", {}, t))))),
    h("section", { class: "rk-card rk-gach" }, h("h3", {}, `Conquistas · ${got.length} de ${g.achievements.length}`),
      h("div", { class: "ach" }, list.map((a) => h("div", { class: a.unlocked_at ? "got" : "locked" },
        h("span", { class: "em" }, a.icon || "🏆"), h("div", {}, h("b", {}, a.name), h("small", {}, a.unlocked_at ? `${a.desc} · ${fmtFull(a.unlocked_at)}` : a.desc))))))];
}

function personView(box, p, redo) {
  const back = R.embed || (() => { R.person = null; redo(); }); // embed = aberto no topo do Quadro (teamstrip.js)
  const who = p.me ? "Você" : p.nick;
  const stale = p.seen_at && !p.online ? ` · atualizado ${seen(p.seen_at)}` : "";
  const head = h("div", { class: "rk-phead" },
    h("button", { class: "btn small ghost", onclick: back, title: R.embed ? "Voltar para o seu quadro (Esc)" : "Voltar para o Ranking (Esc)" }, icon("left", 14), R.embed ? "Meu quadro" : R.tab === "status" ? "Status" : "Ranking"),
    dogBtn(p, 44, redo),
    h("div", { class: "rk-pwho" },
      h("b", {}, p.nick, p.pet?.name ? h("small", { class: "rk-sub" }, ` (${p.pet.name})`) : null, p.me ? h("small", { class: "rk-you" }, "você") : null, h("i", { class: "rk-dot" + (p.online ? " on" : ""), title: p.online ? "Com o Track aberto agora" : "" })),
      h("small", { class: "muted" }, `Compartilha ${SHARE_TXT[p.share] || "só o ranking"}${stale}`,
        p.me ? " · é assim que a equipe vê o seu quadro" : "")),
    seg([["board", "📋 Quadro"], ["status", "🚦 Status"], ["calendar", "📅 Calendário"], ["game", "🐶 Cachorro e conquistas"]], R.pview,
      (v) => { R.pview = v; redo(); }, "Ver"),
    h("button", { class: "btn small primary", title: p.me ? "Teste: a sugestão chega no seu próprio Quadro" : `Sugerir uma tarefa para ${p.nick} (aparece no Quadro dela, tracejada, para aceitar ou recusar)`,
      onclick: () => suggestSheet(p, null, redo) }, "＋ Sugerir tarefa"),
    p.me ? h("button", { class: "btn small ghost", onclick: () => S.actions.openSettings("team"), title: "Escolher o que a equipe vê" }, "O que compartilho") : null);
  let body;
  if (R.pview === "game") {  // cachorro, conquistas e números do jogo: aparece mesmo com "só o ranking"
    body = gameView(p, redo);
    const cur = box.querySelector(".rk-phead");
    if (body.parentNode === box && cur) { cur.replaceWith(head); return; }
  } else if (p.share === "rank") {
    body = h("div", { class: "rk-alone" }, pup(p, 80), h("b", {}, `${who} compartilha só o ranking`),
      h("p", {}, p.me ? "Para a equipe ver o seu quadro, escolha em Configurações › Equipe › O que a equipe vê." : "O quadro desta pessoa não aparece para a equipe."));
  } else body = ({ calendar: weekCal, status: miniStatus }[R.pview] || miniBoard)(p, redo);
  box.replaceChildren(head, ...(R.pview === "board" && p.sent?.length ? [sentBox(p, redo)] : []), body);
}

// o que eu sugeri para esta pessoa: se aceitou ou não, e clicar abre para editar
function sentBox(p, redo) {
  const open = p.sent.filter((r) => r.status === "pending" || r.status === "later").length;
  const ok = p.sent.filter((r) => r.status === "accepted").length;
  const all = R.sentAll === p.id, list = all ? p.sent : p.sent.slice(0, 6);
  return h("section", { class: "rk-sent", "aria-label": "Tarefas que você sugeriu" },
    h("header", {}, h("b", {}, p.me ? "📨 Você sugeriu para você mesmo" : `📨 Você sugeriu para ${p.nick}`),
      h("small", { class: "muted" }, [open ? `${open} sem resposta` : "", ok ? `${ok} ${ok === 1 ? "aceita" : "aceitas"}` : ""].filter(Boolean).join(" · ")),
      p.sent.length > 6 ? h("button", { class: "btn small ghost", onclick: () => { R.sentAll = all ? null : p.id; redo(); } }, all ? "Ver menos" : `Ver todas (${p.sent.length})`) : null),
    h("div", { class: "rk-sent-list" }, list.map((r) => {
      const [ic, text] = r.edit_state === "done" ? ["🏁", "Já concluída"] : r.edit_state === "removed" ? ["🗑️", "Removida do quadro"] : ANS[r.status];
      return h("button", { type: "button", class: "rk-scard " + r.status, title: r.share_id ? "Demanda compartilhada: abrir a sua tarefa" : "Abrir para ver e editar",
        onclick: () => (r.share_id ? S.actions.openTask(r.task_id) : suggestSheet(p, r, redo)) },
        h("span", { class: "rk-tt" }, r.priority === 2 ? h("span", { title: "Prioridade alta" }, "🚩 ") : null, r.title),
        h("span", { class: "rk-tmeta" }, h("span", { class: "sg-st " + r.status }, `${ic} ${text}`), r.share_id ? h("span", {}, "👥 compartilhada") : null,
          r.due_date ? dueBadge({ due_date: r.due_date, due_time: r.due_time }) : null,
          r.checklist.length ? h("span", { class: "rk-chk", title: "Itens no checklist" }, `☑ ${r.checklist.length}`) : null,
          onTheWay(r) ? h("span", { class: "muted", title: `Chega quando o Track de ${p.nick} abrir (precisa da versão 0.7.10 ou mais nova)` }, "✎ edição a caminho") : null,
          r.edit_state === "done" && r.done_note ? h("span", { class: "muted cm-said", title: r.done_note }, `💬 ${r.done_note}`) : null,
          r.status === "declined" && r.reason ? h("span", { class: "muted" }, `"${r.reason}"`) : null),
        h("span", { class: "rk-sedit" }, icon("edit", 13), "Editar"));
    })));
}

const COLS = [["today", "☀️ Hoje"], ["normal", "📌 Pendente"], ["radar", "📡 Radar"], ["done", "✅ Concluído"]];
// o que eu sugeri e a pessoa aceitou: pelo id do pedido (0.7.16+) ou, de versão antiga, pelo título
function mySuggestion(p) {
  const ok = (p.sent || []).filter((r) => r.status === "accepted" && !r.share_id);
  const ids = new Set(ok.map((r) => r.id));
  const norm = (s) => String(s || "").trim().toLowerCase();
  const titles = new Set(ok.map((r) => norm(r.title)));
  return (t) => (t.req ? ids.has(t.req) : titles.has(norm(t.title)));
}
// Concluído: por padrão só o de hoje; a chavinha ao lado do título mostra os 7 dias (fica lembrada)
const doneWeek = () => localStorage.getItem("track.rkdone7") === "1";
function doneToggle(redo) {
  const set = (v) => { if (v) localStorage.setItem("track.rkdone7", "1"); else localStorage.removeItem("track.rkdone7"); redo(); };
  return h("span", { class: "rk-dsw", role: "group", "aria-label": "Período do Concluído" },
    [[false, "Hoje"], [true, "7 dias"]].map(([v, l]) => h("button", { type: "button", class: doneWeek() === v ? "on" : "",
      "aria-pressed": String(doneWeek() === v), onclick: () => set(v) }, l)));
}
const askMini = (r) => h("div", { class: "rk-tcard ask", title: "Sua sugestão, esperando a resposta" },
  h("div", { class: "rk-tt" }, r.priority === 2 ? "🚩 " : "", r.title),
  h("div", { class: "rk-tmeta" }, dueBadge(r), h("span", {}, r.status === "later" ? "⏰ adiada" : "⏳ sem resposta")));
const dayOf = (t) => (t.plan && t.due ? (t.plan < t.due ? t.plan : t.due) : t.plan || t.due || "9999");
const statusOf = (t) => t.status || (t.waiting ? "waiting" : "todo");  // versão antiga não manda status

/** O farol da pessoa: as abertas por status, com as mesmas regras do meu Quadro e da aba Status. */
function miniStatus(p) {
  const mine = mySuggestion(p);
  const open = p.tasks.filter((t) => t.col !== "done");
  return h("div", { class: "rk-board rk-sboard" }, Object.entries(STATUS).map(([s, title]) => {
    // parado há mais tempo em cima; em "A fazer", a data mais perto
    const list = open.filter((t) => statusOf(t) === s)
      .sort((a, b) => (s === "todo" ? 0 : String(a.since || "9").localeCompare(String(b.since || "9"))) || dayOf(a).localeCompare(dayOf(b)) || b.prio - a.prio);
    const asks = s === "todo" ? (p.sent || []).filter((r) => ["pending", "later"].includes(r.status)) : [];
    return h("section", { class: `rk-col st-${s}`, "aria-label": title },
      h("header", {}, h("b", {}, statusDot(s), " ", title), h("small", { class: "muted" }, String(list.length))),
      h("div", { class: "rk-cards" }, asks.map(askMini), list.length || asks.length ? list.map((t) => miniCard(t, mine(t), null, true)) : h("div", { class: "rk-empty" }, "Nada aqui")));
  }));
}
function miniBoard(p, redo) {
  const mine = mySuggestion(p);
  const by = (c) => p.tasks.filter((t) => t.col === c);
  return h("div", { class: "rk-board" }, COLS.map(([c, title]) => {
    let list = by(c);
    if (c === "done" && !doneWeek()) list = list.filter((t) => String(t.done_at || "").slice(0, 10) === todayISO());
    list = c === "done" ? list.sort((a, b) => String(b.done_at).localeCompare(String(a.done_at)))
      : list.sort((a, b) => dayOf(a).localeCompare(dayOf(b)) || b.prio - a.prio);
    // o que eu sugeri e ainda não teve resposta: no quadro da pessoa já aparece tracejado
    const asks = (p.sent || []).filter((r) => ["pending", "later"].includes(r.status)
      && c === (!r.due_date ? "radar" : r.due_date <= todayISO() ? "today" : "normal"));
    const asked = asks.map(askMini);
    return h("section", { class: "rk-col", "aria-label": title },
      h("header", {}, h("b", {}, title), c === "done" && redo ? doneToggle(redo) : null, h("small", { class: "muted" }, String(list.length))),
      h("div", { class: "rk-cards" }, asked, list.length || asks.length ? list.map((t) => miniCard(t, mine(t), c === "done" ? clap(p, t, redo) : null))
        : h("div", { class: "rk-empty" }, c === "done" && !doneWeek() ? "Nada concluído hoje" : "Nada aqui")));
  }));
}
// palmas na tarefa concluída do colega (só o id vai no arquivo; o título quem tem é a pessoa)
function clap(p, t, redo) {
  const c = p.cheers;
  if (!c || !t.id) return null;  // versão antiga do programa não manda
  const ref = "t" + t.id, who = c.got[ref] || [];
  return cheerBtn({ count: who.length, who, mine: c.mine.includes(ref), can: c.can, label: `“${t.title}”`,
    onClap: async () => {
      const res = await sendFun(p.id, "cheer", { ref });
      if (!res) return;
      c.got[ref] = [...who, "você"]; c.mine.push(ref);
      toast(`👏 Palmas para ${p.nick}`, res.old ? `${p.nick} só vai ver quando atualizar o Track.` : `${p.nick} recebe um aviso com o nome da tarefa.`, { ms: 2400, kind: "ok" });
      redo?.();
    } });
}
function miniCard(t, mine = false, clapEl = null, farol = false) {
  const done = t.col === "done";
  const st = statusOf(t);
  // no farol a coluna já diz o status: sobra quem está esperando e há quanto tempo
  const say = !farol ? (st === "waiting" && t.waiting ? `Aguardando ${t.waiting}` : STATUS[st]) : [st === "waiting" ? t.waiting : "", sinceTxt(t.since)].filter(Boolean).join(", ");
  return h("div", { class: "rk-tcard" + (done ? " done" : "") + (t.prio === 2 ? " hi" : "") + (t.tk ? " tk" : "") + (mine ? " mine" : ""),
    title: mine ? (done ? "Você sugeriu esta tarefa, e ela foi concluída" : "Você sugeriu esta tarefa") : null },
  mine ? h("span", { class: "rk-mine", "aria-label": "Sugerida por você" }, "📨 sua") : null,
  h("div", { class: "rk-tt" }, t.prio === 2 && !done ? h("span", { title: "Prioridade alta" }, "🚩 ") : null, t.title),
    h("div", { class: "rk-tmeta" },
      done ? h("span", { class: "due" }, "✓ ", fmtDate(t.done_at.slice(0, 10))) : dueBadge({ due_date: t.due, due_time: t.time }),
      !done && t.plan && t.plan !== t.due ? h("span", { class: "rk-plan", title: `Planejada para ${fmtFull(t.plan)}` }, "📅 ", fmtDate(t.plan)) : null,
      t.check ? h("span", { class: "rk-chk", title: "Checklist" }, `☑ ${t.check[0]}/${t.check[1]}`) : null,
      !done && st !== "todo" && say ? h("span", { class: `pill st ${st}`, title: t.since ? `${STATUS[st]} ${sinceTxt(t.since)}` : STATUS[st] },
        farol ? null : statusDot(st), say) : null,
      h("span", { class: "rk-ag " + t.agenda }, t.agenda === "area" ? "área" : t.agenda === "both" ? "minha + área" : "minha")),
    clapEl);
}

function weekCal(p, redo) {
  const mine = mySuggestion(p);
  const base = parseISO(todayISO());
  const sun = addDays(base, -base.getDay() + 7 * R.week);
  const two = localStorage.getItem("track.rkweeks") === "2";  // Semana | 2 semanas (fica lembrado)
  const days = Array.from({ length: two ? 14 : 7 }, (_, i) => iso(addDays(sun, i)));
  const items = (d) => [
    ...p.events.filter((e) => e.day === d).map((e) => ({ ev: e, time: e.time || "", title: e.title })),
    ...p.tasks.filter((t) => (t.plan || t.due) === d || (t.col === "done" && t.done_at?.slice(0, 10) === d && !t.plan && !t.due))
      .map((t) => ({ t, time: t.time || "", title: t.title })),
    // o que eu sugeri e a pessoa ainda não respondeu (só eu vejo aqui)
    ...(p.sent || []).filter((r) => r.due_date === d && (r.status === "pending" || r.status === "later"))
      .map((r) => ({ ask: r, time: r.due_time || "", title: r.title })),
  ].sort((a, b) => (a.time || "99").localeCompare(b.time || "99"));
  const EV = { appt: "🗓️", event: "🎉", bday: "🎂", date: "⭐" };
  const range = `${fmtFull(days[0]).slice(0, 5)} a ${fmtFull(days[days.length - 1]).slice(0, 5)}`;
  const span = (v) => { if (v === "2") localStorage.setItem("track.rkweeks", "2"); else localStorage.removeItem("track.rkweeks"); redo(); };
  return h("div", { class: "rk-week" + (two ? " two" : "") },
    h("div", { class: "rk-nav" },
      seg([["1", "Semana"], ["2", "2 semanas"]], two ? "2" : "1", span, "Quantos dias"),
      h("button", { class: "icon-btn", "aria-label": "Semana anterior", disabled: R.week <= -1, onclick: () => { R.week--; redo(); } }, icon("left", 16)),
      h("b", { class: "rk-when" }, range + (two ? (R.week === 0 ? " · esta e a próxima" : R.week < 0 ? " · passada e esta" : "")
        : R.week === 0 ? " · esta semana" : R.week === 1 ? " · próxima" : R.week < 0 ? " · passada" : "")),
      h("button", { class: "icon-btn", "aria-label": "Próxima semana", disabled: R.week >= (two ? 2 : 3), onclick: () => { R.week++; redo(); } }, icon("right", 16))),
    h("div", { class: "rk-days" }, days.map((d) => {
      const list = items(d);
      const dt = parseISO(d);
      return h("div", { class: "rk-day" + (d === todayISO() ? " now" : "") + (dt.getDay() % 6 === 0 ? " wkd" : "") },
        h("div", { class: "rk-dh" }, h("span", {}, DOW_SHORT[dt.getDay()]), h("b", {}, String(dt.getDate()))),
        list.length ? list.map((x) => x.ask ? h("div", { class: "rk-ci ask", title: `${x.title} (sua sugestão, aguardando o aceite)` }, "⏳ ", x.time ? h("b", {}, x.time + " ") : null, x.title) : x.ev
          ? h("div", { class: "rk-ci ev", title: x.title }, `${EV[x.ev.kind] || "🗓️"} `, x.time ? h("b", {}, x.time + " ") : null, x.title)
          : h("div", { class: "rk-ci" + (x.t.col === "done" ? " done" : "") + (x.t.prio === 2 ? " hi" : "") + (x.t.tk ? " tk" : "") + (mine(x.t) ? " mine" : ""),
            title: mine(x.t) ? `${x.title} (você sugeriu)` : x.title },
          x.time ? h("b", {}, x.time + " ") : null, x.t.col === "done" ? "✓ " : "", mine(x.t) ? "📨 " : "", x.title))
          : h("div", { class: "rk-empty" }, "—"));
    })));
}
const DOW_SHORT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

// ============================================================ 🔔 avisos (as demandas têm a janela delas: demands.js)
export async function openNotices() {
  let close = () => {};
  const avisos = await noticeBox(() => close()).catch(() => null);
  if (!avisos) { toast("Não deu para abrir as notificações"); return; }
  updateBell(0); // abriu: os avisos já foram vistos
  const n = (S.asks || []).filter((r) => r.status === "pending").length;
  close = modal("🔔 Notificações", h("div", { class: "rq" },
    n ? h("button", { type: "button", class: "btn small rq-go", onclick: () => { close(); openDemands("received"); } },
      `📨 ${n} ${n === 1 ? "demanda espera" : "demandas esperam"} a sua resposta`) : null, avisos), [["Fechar", () => {}, "ghost"]]);
}

// sino do topo: avisos ainda não vistos
export function updateBell(n) {
  const b = document.querySelector("#bell-btn");
  if (!b) return;
  const badge = b.querySelector(".bell-n");
  badge.textContent = n > 9 ? "9+" : String(n || "");
  badge.hidden = !n;
  b.title = n ? `${n} ${n === 1 ? "novidade" : "novidades"} para você ver` : "Notificações";
}

function nameDialog(cur, after) {
  const inp = h("input", { type: "text", class: "rk-in", value: cur || "", maxlength: "40", placeholder: "Ex.: Time de BI", "aria-label": "Nome da equipe" });
  const save = async () => {
    try { await api("POST", "/api/team/name", { name: inp.value }); close(); toast("👥 Nome da equipe salvo", "Todos da equipe já veem.", { ms: 2200, kind: "ok" }); after?.(); }
    catch (e) { toast("Não deu", String(e.message || e)); return false; }
  };
  inp.addEventListener("keydown", (e) => { if (e.key === "Enter") save(); });
  const close = modal("Nome da equipe", h("div", { class: "rk-lbl" }, inp,
    h("small", { class: "muted" }, "Aparece no Ranking de todos e para quem for entrar na equipe. Qualquer pessoa da equipe pode mudar.")),
  [["Cancelar", () => {}, "ghost"], ["Salvar", save, "primary"]]);
  setTimeout(() => { inp.focus(); inp.select(); }, 30);
}

// texto pronto para mandar no Teams/e-mail (o caminho da pasta vem da configuração, nunca do código)
function invite(r) {
  const text = `Entra na nossa equipe no Track${r.team_name ? ` ("${r.team_name}")` : ""}! 🏅\n\n`
    + "1. Atualize o Track (Configurações › Atualizações › Procurar e atualizar agora).\n"
    + "2. Abra a aba Ranking › Entrar na equipe.\n"
    + `3. Na pasta da equipe, use:\n${r.dir}\n`
    + "4. Escolha um apelido e clique em Entrar na equipe.\n\n"
    + "É opcional. Vão para a pasta o apelido, o mascote, o XP e quantas tarefas você concluiu. Os títulos das demandas \"da área\" e dos chamados também aparecem para a equipe; "
    + "dá para compartilhar só o ranking, se preferir. Suas anotações só vão se você compartilhar, e as tarefas com #privado nunca vão.";
  const area = h("textarea", { class: "rk-in rk-invite-txt", rows: "10", readonly: true }, text);
  modal("✉️ Convidar colegas", h("div", { class: "rk-lbl" }, h("small", { class: "muted" }, "Copie e mande no Teams ou por e-mail:"), area), [
    ["Fechar", () => {}, "ghost"],
    ["Copiar texto", async () => {
      try { await navigator.clipboard.writeText(text); } catch { area.select(); document.execCommand("copy"); }
      toast("📋 Convite copiado", null, { ms: 1500, kind: "ok" });
    }, "primary"]]);
}

function seen(at) {
  if (!at) return "há muito tempo";
  const d = at.slice(0, 10);
  return d === todayISO() ? `hoje às ${at.slice(11, 16)}` : `em ${fmtFull(d)} às ${at.slice(11, 16)}`;
}

// ------------------------------------------------------------ entrar na equipe
export function joinCard(st, after) {
  const dir = h("input", { type: "text", class: "rk-in", value: st.dir || st.suggested || "", placeholder: "\\\\servidor\\Area\\Track\\equipe",
    "aria-label": "Pasta da equipe", spellcheck: "false" });
  const nick = h("input", { type: "text", class: "rk-in", value: st.nick || "", maxlength: "24", placeholder: "Como a equipe vai te ver", "aria-label": "Apelido" });
  const tname = h("input", { type: "text", class: "rk-in", maxlength: "40", placeholder: "Ex.: Time de BI", "aria-label": "Nome da equipe" });
  const nameRow = h("label", { class: "rk-lbl", hidden: true }, "Nome da equipe (você está criando)", tname,
    h("small", { class: "muted" }, "Opcional; dá para mudar depois. Todos da equipe veem."));
  const found = h("div", { class: "rk-found", role: "status" });
  let seq = 0, tmr = 0;
  const look = async () => {
    const my = ++seq;
    let p;
    try { p = await api("GET", `/api/team/peek?dir=${encodeURIComponent(dir.value)}`); } catch { return; }
    if (my !== seq) return;
    const fresh = p.ok && (!p.exists || !p.people) && !p.name;
    nameRow.hidden = !fresh;
    found.replaceChildren(...(!p.ok ? (p.error ? ["⚠️ ", p.error] : [])
      : p.name || p.people ? ["👥 Você vai entrar na equipe ", h("b", {}, p.name || "sem nome"), ` · ${p.people} ${p.people === 1 ? "pessoa" : "pessoas"}`]
      : ["✨ Pasta nova: você vai criar a equipe."]));
  };
  dir.addEventListener("input", () => { clearTimeout(tmr); tmr = setTimeout(look, 400); });
  look();
  let pick = st.share || "area";
  const go = async () => {
    try {
      await api("POST", "/api/team", { dir: dir.value, nick: nick.value, team_name: nameRow.hidden ? "" : tname.value });
      if (pick !== (st.share || "area")) await api("POST", "/api/team/share", { share: pick });
      toast("👥 Você entrou na equipe", "Seu ranking já está na pasta.", { ms: 2600, kind: "ok" });
      after?.();
    } catch (e) { toast("Não deu para entrar", String(e.message || e), { ms: 5000 }); }
  };
  [dir, nick].forEach((i) => i.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); }));
  setTimeout(() => (st.nick ? dir : nick).focus(), 30);
  return h("div", { class: "rk-join" },
    h("div", { class: "rk-join-ic", "aria-hidden": "true" }, "🏅"),
    h("h2", {}, "Ranking da equipe"),
    h("p", {}, "Uma mini competição com quem também usa o Track: XP por dia, semana, mês e ano, com pódio e o mascote de cada um."),
    h("ul", { class: "rk-facts" },
      h("li", {}, "✅ Participar é opcional; sair apaga o seu arquivo da pasta."),
      h("li", {}, "📁 Tudo fica na pasta da área, dentro da rede da empresa. Nada vai para a internet."),
      h("li", {}, "🔒 Vai para a pasta: apelido, mascote, XP por dia e, se você deixar, o seu Quadro (título, coluna, status e datas) e os eventos da área. Notas e checklist só quando você sugere ou compartilha uma tarefa; Anotações, só a pasta ou o caderno que você compartilhar. Outlook e tarefa com #privado, nunca.")),
    h("label", { class: "rk-lbl" }, "Pasta da equipe", dir,
      h("small", { class: "muted" }, st.suggested ? "Sugestão: a pasta \"equipe\" ao lado da pasta de versões. Todos precisam usar a mesma." : "Todos precisam usar a mesma pasta.")),
    found,
    nameRow,
    h("div", { class: "rk-lbl" }, "O que a equipe vê do seu Quadro", shareSeg(st.share || "area", (v) => { pick = v; }),
      h("small", { class: "muted" }, "Dá para mudar quando quiser em Configurações › Equipe.")),
    h("label", { class: "rk-lbl" }, "Seu apelido", nick),
    h("div", { class: "rk-join-go" }, h("button", { class: "btn primary", onclick: go }, "Entrar na equipe")));
}

function shareSeg(cur, onPick) {
  return seg([["rank", "Só o ranking"], ["area", "Demandas da área"], ["all", "Tudo"]], cur, onPick, "O que a equipe vê");
}

// ------------------------------------------------------------ Configurações › Equipe
function resetDialog(redraw) {
  const inp = h("input", { type: "text", class: "rk-in", maxlength: "10", autocomplete: "off", placeholder: "ZERAR", "aria-label": "Escreva ZERAR para confirmar" });
  const go = async () => {
    if (inp.value.trim().toUpperCase() !== "ZERAR") { toast("Escreva ZERAR para confirmar", null, { ms: 2000 }); inp.focus(); return false; }
    try { await api("POST", "/api/team/reset", { confirm: "ZERAR" }); } catch (e) { toast("Não deu para zerar", String(e.message || e), { kind: "err" }); return false; }
    R.data = null; R.last = "";
    toast("🏁 Ranking zerado", "Cada colega zera sozinho em segundos, ou quando abrir o Track atualizado.", { kind: "ok", ms: 5000 });
    await S.actions.refresh();
    redraw();
  };
  inp.addEventListener("keydown", async (e) => { if (e.key === "Enter") { e.preventDefault(); if ((await go()) !== false) close(); } });
  const close = modal("🏁 Zerar o ranking de todos?", h("div", { class: "rk-lbl rk-reset" },
    h("p", {}, h("b", {}, "Volta ao começo para toda a equipe: "), "nível, XP, ossinhos, sequência e os pontos do ranking (todos os períodos)."),
    h("p", {}, h("b", {}, "Continua igual: "), "tarefas, Anotações, cachorro, itens comprados e conquistas."),
    h("p", { class: "muted" }, "Não tem botão de desfazer. Cada Track guarda uma cópia dos dados antes de zerar. Só o admin pode zerar (se a equipe ainda não tem um, passa a ser você)."),
    h("label", {}, "Escreva ZERAR para confirmar"), inp),
  [["Cancelar", () => {}, "ghost"], ["Zerar todos", go, "danger"]]);
}

// admin: muda apelido, tira da equipe e passa o cargo (a ordem vai em equipe.json; cada Track aplica em si)
function adminGroup(st, redraw) {
  const a = st.admin;
  const act = async (body, msg, sub) => {
    try { await api("POST", "/api/team/admin", body); } catch { return false; } // o api() já avisou
    R.data = null; R.last = ""; toast(msg, sub || null, { kind: "ok", ms: 3500 }); redraw();
  };
  const row = (title, sub, ...right) => h("div", { class: "set-row" }, h("div", { class: "set-txt" }, h("b", {}, title), h("small", {}, sub)), right);
  if (!a.id) return h("div", { class: "set-group" }, row("👑 Admin da equipe", "Ninguém é o admin ainda. Ele muda apelidos, tira pessoas da equipe e zera o ranking. Depois dá para incluir outros admins.",
    h("button", { class: "btn small primary", onclick: async () => {
      if (await confirmBox("Virar o admin da equipe?", "Você vai poder mudar o apelido dos outros, tirar pessoas, zerar o ranking e incluir outros admins.", "Virar admin")) act({ action: "claim" }, "👑 Você é o admin da equipe");
    } }, "Virar admin")));
  if (!a.me) return h("div", { class: "set-group" }, row("👑 Admin da equipe", `${a.nick || "Alguém que não está no ranking agora"} ${a.nick.includes(" e ") ? "cuidam" : "cuida"} da equipe: apelidos, quem participa e zerar o ranking. Para ser admin também, peça para abrir esta tela e clicar em "Tornar admin" no seu nome.`));
  const rename = (p) => {
    const inp = h("input", { type: "text", class: "rk-in", value: p.nick, maxlength: "24", "aria-label": "Novo apelido" });
    const save = () => act({ action: "rename", id: p.id, nick: inp.value }, "✏️ Apelido trocado", "Todos já veem. A pessoa é avisada e pode trocar depois.");
    inp.addEventListener("keydown", async (e) => { if (e.key === "Enter") { e.preventDefault(); if ((await save()) !== false) close(); } });
    const close = modal(`✏️ Apelido de ${p.nick}`, h("div", { class: "rk-lbl" }, inp), [["Cancelar", () => {}, "ghost"], ["Salvar", save, "primary"]]);
    setTimeout(() => inp.select(), 40);
  };
  return h("div", { class: "set-group" },
    row("👑 Você é admin da equipe", "Admins mudam o apelido dos outros, tiram pessoas, zeram o ranking e incluem outros admins."),
    a.members.length ? a.members.map((p) => h("div", { class: "set-row rk-adm" },
      h("div", { class: "set-txt" }, h("b", {}, p.admin ? "👑 " : "", p.nick, p.pet ? h("small", { class: "rk-sub" }, ` (${p.pet})`) : null), h("small", {}, `${p.owner ? "Desenvolve o Track · " : ""}${p.seen_at ? `Visto ${seen(p.seen_at)}` : ""}`)),
      h("div", { class: "rk-inline" },
        h("button", { class: "btn small", onclick: () => rename(p) }, "Mudar apelido"),
        p.first ? null : h("button", { class: "btn small ghost", onclick: async () => {
          if (p.admin) { if (await confirmBox(`Tirar o cargo de ${p.nick}?`, `${p.nick} continua na equipe, mas deixa de ser admin.`, "Tirar o cargo")) act({ action: "revoke", id: p.id }, `${p.nick} não é mais admin`); return; }
          if (await confirmBox(`Tornar ${p.nick} admin também?`, `Você continua admin. ${p.nick} vai poder mudar apelidos, tirar pessoas, zerar o ranking e incluir outros admins.`, "Tornar admin")) act({ action: "grant", id: p.id }, `👑 ${p.nick} agora também é admin`);
        } }, p.admin ? "Tirar admin" : "Tornar admin"),
        p.first ? null : h("button", { class: "btn small danger", onclick: async () => {
          if (await confirmBox(`Tirar ${p.nick} da equipe?`, `${p.nick} some do ranking de todos e recebe um aviso. As tarefas, o XP e o cachorro continuam no PC da pessoa, e ela pode entrar de novo.`, "Tirar da equipe", true)) act({ action: "remove", id: p.id }, `${p.nick} saiu da equipe`);
        } }, "Tirar"))))
      : row("Ninguém mais na equipe ainda", "Quando alguém entrar, aparece aqui para você editar ou tirar."));
}

export async function teamPane(redraw) {
  const st = await api("GET", "/api/team");
  if (!st.enabled) return [joinCard(st, redraw)];
  const nick = h("input", { type: "text", class: "rk-in", value: st.nick, maxlength: "24", "aria-label": "Apelido" });
  return [
    h("div", { class: "set-group" },
      h("div", { class: "set-row" }, h("div", { class: "set-txt" }, h("b", {}, "Pasta da equipe"),
        h("small", {}, st.dir), st.error ? h("small", { class: "rk-err" }, "⚠️ ", st.error) : h("small", {}, st.last_ok ? `✅ Gravado em ${st.last_ok.slice(11, 19)}` : "⏳ Gravando…")),
        h("button", { class: "btn small", onclick: checkFolder }, "Testar conexão")),
      h("div", { class: "set-row" }, h("div", { class: "set-txt" }, h("b", {}, "O que a equipe vê do seu Quadro"),
        h("small", {}, "Ao clicar em você no Ranking, a equipe vê o Quadro e o Calendário da semana (título, coluna, status, datas, prioridade). Os seus chamados entram em Demandas da área. "
          + "Nunca vão notas, checklist (só a contagem), Anotações, Outlook ou tarefa com #privado.")),
        shareSeg(st.share, async (v) => {
          try { await api("POST", "/api/team/share", { share: v }); toast("Salvo", { rank: "A equipe vê só o seu ranking.", area: "A equipe vê as demandas da área e os chamados.", all: "A equipe vê todas as suas demandas." }[v], { ms: 2200, kind: "ok" }); }
          catch (e) { toast("Não deu", String(e.message || e)); }
        })),
      h("div", { class: "set-row" }, h("div", { class: "set-txt" }, h("b", {}, "Equipe no topo do Quadro"),
        h("small", {}, "Bom para quem lidera: os nomes ficam ao lado do título, e um clique mostra o quadro da pessoa, sem passar pelo Ranking. Só aparece o que ela compartilha.")),
        seg([["on", "Ligada"], ["off", "Desligada"]], st.strip ? "on" : "off", async (v) => {
          try { await api("PATCH", "/api/settings", { team_strip: v === "on" }); toast("Salvo", null, { ms: 1400, kind: "ok" }); await S.actions.refresh(); }
          catch (e) { toast("Não deu", String(e.message || e)); }
        }, "Equipe no topo do Quadro")),
      h("div", { class: "set-row" }, h("div", { class: "set-txt" }, h("b", {}, "Brincadeiras no pódio"),
        h("small", {}, "Reações (👏 🔥 😱) e travessuras dos cachorros no Ranking. Desligado, você não recebe nem manda.")),
        seg([["on", "Ligadas"], ["off", "Desligadas"]], st.play ? "on" : "off", async (v) => {
          try { await api("PATCH", "/api/settings", { team_play: v === "on" }); R.data = null; toast("Salvo", null, { ms: 1400, kind: "ok" }); redraw(); }
          catch (e) { toast("Não deu", String(e.message || e)); }
        }, "Brincadeiras no pódio")),
      h("div", { class: "set-row" }, h("div", { class: "set-txt" }, h("b", {}, "Piadas do seu cachorro"),
        h("small", {}, "Para quem visita a sua casinha, no Parque e no Escritório, ele solta frases como “Foi almoçar e não me chamou”. São sorteadas: não dizem o que você está fazendo.")),
        seg([["on", "Ligadas"], ["off", "Desligadas"]], st.jokes ? "on" : "off", async (v) => {
          try { await api("PATCH", "/api/settings", { team_jokes: v === "on" }); R.data = null; toast("Salvo", null, { ms: 1400, kind: "ok" }); redraw(); }
          catch (e) { toast("Não deu", String(e.message || e)); }
        }, "Piadas do seu cachorro")),
      h("div", { class: "set-row" }, h("div", { class: "set-txt" }, h("b", {}, "Logotipo da equipe"),
        h("small", {}, "Emoji ou imagem. Aparece no Ranking de todos.")),
        h("button", { class: "btn small rk-logo-set", onclick: () => logoDialog(st.team_logo, redraw) }, teamLogo(st.team_logo, 20), "Trocar")),
      h("div", { class: "set-row" }, h("div", { class: "set-txt" }, h("b", {}, "Nome da equipe"),
        h("small", {}, st.team_name || "Ainda sem nome. Aparece para todos e para quem for entrar.")),
        h("button", { class: "btn small", onclick: () => nameDialog(st.team_name, redraw) }, st.team_name ? "Renomear" : "Dar um nome")),
      h("div", { class: "set-row" }, h("div", { class: "set-txt" }, h("b", {}, "Apelido"), h("small", {}, "Como a equipe te vê no ranking.")),
        h("div", { class: "rk-inline" }, nick, h("button", { class: "btn small", onclick: async () => {
          try { await api("POST", "/api/team", { nick: nick.value }); toast("Apelido salvo", null, { ms: 1400, kind: "ok" }); redraw(); }
          catch (e) { toast("Não deu", String(e.message || e)); }
        } }, "Salvar")))),
    adminGroup(st, redraw),
    h("div", { class: "set-group" },
      h("div", { class: "set-row" }, h("div", { class: "set-txt" }, h("b", {}, "Zerar o ranking de todos"),
        h("small", {}, st.can_reset ? "Todo mundo volta ao nível 1, com 0 XP e 0 🦴, você também. Tarefas e cachorro ficam."
          : "Só um admin da equipe pode zerar."),
        st.reset?.at ? h("small", {}, `Último recomeço: ${fmtFull(st.reset.at.slice(0, 10))}${st.reset.by ? `, por ${st.reset.by}` : ""}`) : null),
        h("button", { class: "btn small danger", disabled: !st.can_reset, onclick: () => resetDialog(redraw) }, "Zerar…"))),
    h("div", { class: "set-group" },
      h("div", { class: "set-row" }, h("div", { class: "set-txt" }, h("b", {}, "🧹 Limpar demandas repetidas"),
        h("small", {}, "Acha no Quadro as demandas que sobraram de um calendário antigo da equipe. Você confere a lista e escolhe o que sai.")),
        h("div", { class: "rk-inline" }, h("button", { class: "btn small", onclick: () => reviewClean() }, "Ver no meu Quadro"),
          st.admin?.me ? h("button", { class: "btn small", onclick: () => askClean() }, "Pedir para a equipe") : null))),
    h("div", { class: "set-actions" },
      h("button", { class: "btn danger", onclick: async () => {
        const ok = await confirmBox("Sair da equipe?",
          "Seu arquivo é apagado da pasta e você some do ranking dos colegas. Suas tarefas e seu XP continuam iguais.", "Sair da equipe", true);
        if (!ok) return;
        await api("DELETE", "/api/team"); toast("Você saiu da equipe", null, { ms: 2000 }); redraw();
      } }, "Sair da equipe")),
  ];
}
