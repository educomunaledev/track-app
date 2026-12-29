// Track · tela Progresso e janela de Configurações (engrenagem no canto de cima).
import { openRecap } from "./recap.js";
import { S, api, h, $, seg, parseISO, toast, confirmBox, confirmTyped, icon, fmtFull, timeField, todayISO, modal, fmtDate, myPet, renderLevel, petState, petNames,
  gameToasts, confetti, MONTHS } from "./core.js";
import { setLite, setPetAnim } from "./mascot.js";
import { templatesPane } from "./templates.js";
import { manualParts, needsParts } from "./manual.js";
import { keysPane } from "./keys.js";
import { errorsPane } from "./errors.js";
import { newer } from "./news.js";
import { syncTickets } from "./tickets.js";
import { frameTheme } from "./frame.js";
import { mascot, LEVELS, decoMini } from "./mascot.js";

// ============================================================ PROGRESSO
export async function renderProgress(root) {
  const p = await api("GET", "/api/progress");
  gameToasts(p.reward);
  const L = p.level;
  const pct = Math.round((L.into / L.needed) * 100);
  const unlocked = p.achievements.filter((a) => a.unlocked_at).length;
  const maxW = Math.max(1, ...p.weeks.map((w) => w.done));
  const weekTotal = p.weeks.reduce((n, w) => n + w.done, 0);

  // mapa de calor: semanas em colunas, começando no domingo
  const heat = h("div", { class: "heat" });
  const first = parseISO(p.days[0].date);
  for (let i = 0; i < first.getDay(); i++) heat.append(h("i", { class: "pad" }));
  p.days.forEach((d) => heat.append(h("i", { class: d.done >= 5 ? "l3" : d.done >= 3 ? "l2" : d.done >= 1 ? "l1" : "",
    title: `${fmtFull(d.date)}: ${d.done} concluída(s)` })));

  // últimos 7 dias (bolinhas da sequência)
  // dia entregue antes do recomeço do ranking não conta na sequência: fica apagado
  const restart = String(S.settings.game_reset_at || "").slice(0, 10);
  const last7 = p.days.slice(-7).map((d) => {
    const old = d.done && d.date < restart;
    const wd = parseISO(d.date).toLocaleDateString("pt-BR", { weekday: "narrow" });
    return h("span", { class: "dot" + (d.done ? " on" : "") + (d.date === todayISO() ? " now" : "") + (old ? " old" : ""), title: `${fmtFull(d.date)}: ${d.done}${old ? " (antes do recomeço do ranking, não conta na sequência)" : ""}` },
      h("i", {}, d.done ? "✓" : ""), h("small", {}, wd));
  });

  // cartões de número: ícone + nome em cima, número grande, detalhe embaixo
  const stat = (emoji, n, label, sub, color, extra = {}) => h(extra.onclick ? "button" : "div",
    { class: "stat", style: { "--c": color }, type: extra.onclick ? "button" : null, ...extra },
    h("div", { class: "stat-top" }, h("span", { class: "stat-ic", "aria-hidden": "true" }, emoji), h("span", { class: "stat-lb" }, label)),
    h("b", { class: "stat-n" }, ...(Array.isArray(n) ? [String(n[0]), h("small", {}, `/${n[1]}`)] : [String(n)])),
    sub ? h("small", { class: "stat-sub" }, sub) : null,
    extra.pct != null ? h("div", { class: "bar stat-bar" }, h("i", { style: { width: extra.pct + "%" } })) : null);

  root.replaceChildren(h("div", { class: "prog" },
    recapHero(p.recap),
    h("section", { class: "box hero" },
      h("div", { class: "lvl-badge", style: { "--p": pct }, title: `${pct}% do nível ${L.level}` },
        h("button", { type: "button", class: "lvl-pet", title: "Abrir a casinha", "aria-label": "Abrir a casinha do mascote",
          onclick: () => S.actions.openPet() }, myPet(96)), h("b", { class: "lvl-num" }, `Nível ${L.level}`)),
      h("div", { class: "hero-txt" },
        h("button", { type: "button", class: "hero-pet" + (S.progress?.pet?.name ? "" : " empty"), onclick: () => S.actions.openPet(),
          title: S.progress?.pet?.name ? "Abrir a casinha (dá para trocar o nome lá)" : "Dar um nome na casinha" },
          petNames(S.progress?.pet) || "Dar um nome ao mascote"),
        h("small", { class: "kicker" }, "Seu título"),
        h("div", { class: "hero-title" }, L.title),
        h("div", { class: "bar big" }, h("i", { style: { width: pct + "%" } })),
        h("div", { class: "hero-sub" }, h("span", {}, `${L.into} / ${L.needed} XP`), h("span", {}, `faltam ${L.needed - L.into} XP para o nível ${L.level + 1}`)),
        h("small", { class: "muted" }, `${L.xp} XP no total`),
        h("div", { class: "pups", "aria-label": "Mascotes de cada nível" }, LEVELS.map(([name, desc], i) => {
          const n = i + 1, got = n <= L.level;
          return h("button", { type: "button", class: "pup-slot" + (got ? " got" : "") + (n === L.level ? " now" : ""),
            title: got ? `Nível ${n} · ${name}: ${desc} (clique para ver)` : `Nível ${n} · ${name} (ainda bloqueado)`,
            "aria-label": got ? `Ver mascote do nível ${n}, ${name}` : `Mascote do nível ${n} bloqueado`,
            onclick: () => showPup(n, L) }, mascot(n, 34));
        })),
        h("div", { class: "hero-acts" },
          h("button", { class: "btn small primary", type: "button", onclick: () => S.actions.openPet() },
            `🏠 Casinha${S.progress?.pet?.name ? ` · ${S.progress.pet.name}` : ""}`),
          h("button", { class: "btn small", type: "button", title: "Os cachorros da equipe juntos", onclick: async () => (await import("./petpark.js")).openPark() }, "☕ Tomar um café?"),
          h("button", { class: "btn small", type: "button", onclick: weeklyReport }, "📝 Relatório da semana"),
          h("button", { class: "btn small ghost", type: "button", onclick: () => openSettings("export") }, "📤 Exportar Excel / Word")))),
    h("section", { class: "box streak-box" + (p.streak >= 3 ? " hot" : "") },
      h("h3", {}, "Sequência"),
      h("div", { class: "streak-num" }, h("span", { class: "em" }, "🔥"), h("b", {}, p.streak), h("span", {}, p.streak === 1 ? "dia seguido" : "dias seguidos")),
      h("div", { class: "dots" }, last7),
      h("small", { class: "muted" }, `Recorde: ${p.best_streak} ${p.best_streak === 1 ? "dia" : "dias"}${S.settings.weekend_streak ? "" : " · fim de semana não quebra"}`)),
    h("section", { class: "box stats" },
      stat("✅", p.stats.done_total, "Concluídas", p.stats.done_today ? `${p.stats.done_today} hoje` : "nenhuma hoje ainda", "#26de81"),
      stat("🦴", p.wallet, "Ossinhos", "abrir a loja →", "#f5b041",
        { onclick: () => S.actions.openPet("shop"), title: "Abrir a casinha (loja)" }),
      stat("⏰", p.stats.on_time, "No prazo", "entregas a tempo", "#45aaf2"),
      stat("🏆", [unlocked, p.achievements.length], "Conquistas", `faltam ${p.achievements.length - unlocked}`, "#a78bfa",
        { pct: Math.round((unlocked / p.achievements.length) * 100) })),
    missionsBox(p.missions),
    chestBox(p.chest, root),
    h("section", { class: "box weeks" },
      h("div", { class: "box-head" }, h("h3", {}, "Concluídas por semana"), h("small", { class: "muted" }, `${weekTotal} nas últimas ${p.weeks.length} semanas`)),
      h("div", { class: "bars" }, p.weeks.map((w) => h("div", { title: `Semana de ${fmtFull(w.week)}: ${w.done}` },
        h("span", { class: "v" }, w.done || ""), h("i", { style: { height: `${Math.max(3, (w.done / maxW) * 100)}%` }, class: w.done ? "" : "zero" }),
        h("span", {}, fmtFull(w.week).slice(0, 5)))))),
    h("section", { class: "box heat-box" },
      h("div", { class: "box-head" }, h("h3", {}, "Dias com entrega"), h("small", { class: "muted" }, "12 semanas")),
      heat,
      h("div", { class: "heat-legend" }, h("small", {}, "menos"), h("i", {}), h("i", { class: "l1" }), h("i", { class: "l2" }), h("i", { class: "l3" }), h("small", {}, "mais"))),
    h("section", { class: "box ch-box" },
      h("div", { class: "box-head" }, h("h3", {}, "Desafios"),
        h("small", { class: "muted" }, "Voltam toda segunda (semana) e todo dia 1º (mês). Cada um paga ossinhos de novo.")),
      h("div", { class: "ch-grid" }, p.challenges.map((c) => {
        const pctc = Math.round((c.value / c.goal) * 100);
        return h("div", { class: "ch" + (c.done_at ? " done" : ""), title: c.done_at ? `Completo! Volta em ${fmtFull(c.resets)}` : `Volta em ${fmtFull(c.resets)}` },
          h("div", { class: "ch-top" }, h("span", { class: "em", "aria-hidden": "true" }, c.icon),
            h("div", {}, h("b", {}, c.name), h("small", {}, c.desc)),
            h("span", { class: "ch-kind" }, c.kind === "week" ? "semana" : "mês")),
          h("div", { class: "bar" }, h("i", { style: { width: pctc + "%" } })),
          h("div", { class: "ch-foot" },
            h("span", {}, c.done_at ? "✓ completo" : `${c.value} / ${c.goal}`),
            h("span", {}, `🦴 ${c.coins}${c.times ? ` · ${c.times}x` : ""}`)));
      }))),
    h("section", { class: "box ach-box" },
      h("div", { class: "box-head" }, h("h3", {}, "Conquistas"), h("small", { class: "muted" }, `${unlocked} de ${p.achievements.length}`)),
      h("div", { class: "ach" }, p.achievements.map((a) => h("div", { class: a.unlocked_at ? "got" : "locked",
        title: a.unlocked_at ? `Desbloqueada em ${fmtFull(a.unlocked_at)}` : "Ainda bloqueada" },
        h("span", { class: "em" }, a.icon || "🏆"), h("div", {}, h("b", {}, a.name), h("small", {}, `${a.desc} · 🦴 ${a.coins}`)))))),
    h("section", { class: "box xp-box" },
      h("div", { class: "box-head" }, h("h3", {}, "XP recente")),
      p.recent_xp.length
        ? h("div", { class: "xp-list" }, p.recent_xp.slice(0, 10).map((x) => h("div", { class: "xp-row" },
          h("span", {}, x.title || x.reason),
          h("b", { class: x.xp >= 0 ? "up" : "down" }, `${x.xp > 0 ? "+" : ""}${x.xp}`))))
        : h("div", { class: "xp-empty" }, h("span", { class: "em" }, "🌱"), "Conclua uma tarefa para ganhar os primeiros XP."))));
}

// convite da retrospectiva: só nos últimos dias do mês e nos primeiros do seguinte (`store.recap_window`)
function recapHero(month) {
  if (!month) return null;
  const [year, m] = month.split("-").map(Number), name = MONTHS[m - 1].toLowerCase();
  return h("section", { class: "box rc-hero" }, h("span", { class: "em", "aria-hidden": "true" }, "✨"),
    h("div", {}, h("b", {}, `Sua retrospectiva de ${name}`), h("small", {}, "Suas entregas, o seu melhor dia, a sua jornada e a equipe.")),
    h("button", { type: "button", class: "main", onclick: () => openRecap(month) }, `Ver ${name}`),
    h("button", { type: "button", onclick: () => openRecap("", { year }) }, `Ver ${year}`));
}

// ------------------------------------------------------------ missões do dia
function missionsBox(m) {
  if (!m?.items?.length) return null;
  const done = m.items.filter((i) => i.done_at).length;
  return h("section", { class: "box ms-box" + (m.all_done ? " done" : "") },
    h("div", { class: "box-head" }, h("h3", {}, "🎯 Missões do dia"),
      h("small", { class: "muted" }, m.all_done ? `Todas feitas! +${m.bonus} 🦴 de bônus` : `${done} de ${m.items.length} · as 3 juntas dão +${m.bonus} 🦴`)),
    h("div", { class: "ms-list" }, m.items.map((i) => h("div", { class: "ms" + (i.done_at ? " done" : "") },
      h("span", { class: "em", "aria-hidden": "true" }, i.done_at ? "✅" : i.icon),
      h("div", { class: "ms-txt" }, h("b", {}, i.name), h("small", {}, i.desc)),
      h("span", { class: "ms-val" }, i.done_at ? `+${i.coins} 🦴` : `${i.value}/${i.goal}`),
      h("div", { class: "bar" }, h("i", { style: { width: Math.round((i.value / i.goal) * 100) + "%" } }))))),
    h("small", { class: "muted ms-foot" }, "Novas missões amanhã. Elas mudam conforme o que você tem no Quadro."));
}

// ------------------------------------------------------------ baú semanal
const CHEST_SVG = (open) => `<svg viewBox="0 0 80 64" aria-hidden="true">
  <rect x="8" y="28" width="64" height="32" rx="4" fill="#b9772f" stroke="#5a3311" stroke-width="2.5"/>
  <path d="M8 40h64" stroke="#5a3311" stroke-width="2"/>
  ${open ? `<path d="M10 28L16 6H64L70 28Z" fill="#d18d3e" stroke="#5a3311" stroke-width="2.5"/><circle cx="40" cy="26" r="10" fill="#ffe680" opacity=".7"/>`
    : `<path d="M8 28C8 14 18 8 40 8S72 14 72 28Z" fill="#d18d3e" stroke="#5a3311" stroke-width="2.5"/>`}
  <rect x="34" y="${open ? 30 : 24}" width="12" height="12" rx="2" fill="#ffd54a" stroke="#a87a12" stroke-width="2"/></svg>`;

function chestBox(c, root) {
  if (!c) return null;
  const range = `${fmtFull(c.week).slice(0, 5)} a ${fmtFull(c.week_end).slice(0, 5)}`;
  let body;
  if (c.ready) {
    body = [h("p", {}, `Semana de ${range}: entregas em ${c.days} dias úteis. Você ganhou o baú!`),
      h("button", { class: "btn primary", type: "button", onclick: (e) => openChest(e.currentTarget, root) }, "🎁 Abrir o baú")];
  } else if (c.opened_at) {
    const pr = c.last;
    body = [h("p", {}, pr ? (pr.kind === "item" ? `Saiu: ${pr.name} (já está no Armário).` : `Saiu: +${pr.coins} 🦴.`) : "Baú desta semana já aberto."),
      h("small", { class: "muted" }, `Esta semana: ${c.this_week} de ${c.goal} dias úteis com entrega. Próximo baú em ${fmtFull(c.next)}.`)];
  } else {
    body = [h("p", {}, `Entregue algo em ${c.goal} dias úteis da semana (domingo a sábado) e ganhe um baú com ossinhos ou um item que não se compra na loja.`),
      h("div", { class: "bar" }, h("i", { style: { width: Math.min(100, Math.round((c.this_week / c.goal) * 100)) + "%" } })),
      h("small", { class: "muted" }, `Esta semana: ${c.this_week} de ${c.goal}. A semana passada teve ${c.days}.`)];
  }
  return h("section", { class: "box chest-box" + (c.ready ? " ready" : "") },
    h("div", { class: "box-head" }, h("h3", {}, "🎁 Baú semanal")),
    h("div", { class: "chest-row" }, h("div", { class: "chest-ic", html: CHEST_SVG(!!c.opened_at) }), h("div", { class: "chest-txt" }, body)));
}

async function openChest(btn, root) {
  btn.disabled = true;
  try {
    const r = await api("POST", "/api/chest/open");
    const b = btn.getBoundingClientRect();
    confetti(b.left + b.width / 2, b.top, 140);
    const pr = r.prize;
    modal("🎁 Baú aberto!", [
      h("div", { class: "chest-prize" },
        pr.kind === "item"
          ? [pr.slot === "deco" ? h("div", { class: "chest-deco", html: decoMini(pr.item) })
            : h("div", {}, mascot(S.progress?.level?.level || 1, 150, "", { outfit: { [pr.slot]: pr.item }, live: true })),
            h("p", {}, h("b", {}, pr.name), " · item raro, só sai no baú. Já está no Armário da casinha.")]
          : [h("div", { class: "chest-coins" }, `+${pr.coins} 🦴`), h("p", {}, "Ossinhos para gastar na loja da casinha.")]),
    ], pr.kind === "item"
      ? [["Vestir agora", async () => { const pet = await api("GET", "/api/pet"); await api("PATCH", "/api/pet", { outfit: { ...pet.outfit, [pr.slot]: pr.item } }); refreshPet(); }, "primary"], ["Fechar"]]
      : [["Fechar", null, "primary"]]);
    gameToasts(r.reward);
    refreshPet();
    renderProgress(root);
  } catch (e) { btn.disabled = false; toast("Não deu para abrir", e.message, { kind: "err" }); }
}
async function refreshPet() {
  const pet = await api("GET", "/api/pet").catch(() => null);
  if (!pet) return;
  S.progress = { ...(S.progress || {}), wallet: pet.wallet,
    pet: petState(pet) };
  renderLevel();
}

// mascote grande (os já desbloqueados; os outros aparecem como sombra)
function showPup(n, L) {
  const [name, desc] = LEVELS[n - 1];
  const got = n <= L.level;
  const xpAt = (lv) => 50 * (lv - 1) * lv; // mesmo cálculo de gamification.xp_for_level
  modal(`${got ? "🐶" : "🔒"} Nível ${n} · ${name}`, [
    h("div", { class: "pup-big" + (got ? "" : " locked") }, mascot(n, 220)),
    h("p", { class: "pup-desc" }, got ? desc : `Desbloqueia no nível ${n}: faltam ${Math.max(0, xpAt(n) - L.xp)} XP. Continue concluindo tarefas!`),
    h("div", { class: "pup-nav" },
      h("button", { class: "icon-btn", disabled: n <= 1, "aria-label": "Mascote anterior", onclick: () => showPup(n - 1, L) }, icon("left", 16)),
      h("span", { class: "muted" }, `${n} de ${LEVELS.length}${n === L.level ? " · você está aqui" : ""}`),
      h("button", { class: "icon-btn", disabled: n >= LEVELS.length, "aria-label": "Próximo mascote", onclick: () => showPup(n + 1, L) }, icon("right", 16))),
  ], [["Fechar", null, "primary"]]);
}

// texto pronto para colar (e Word) com a semana
async function weeklyReport() {
  const rep = await api("GET", "/api/report?days=7");
  const g = Object.fromEntries(rep.groups.map((x) => [x.key, x.tasks]));
  const d = (s) => fmtDate(s.slice(0, 10)).toLowerCase();
  const lines = [`Relatório da semana (${fmtFull(rep.since)} a ${fmtFull(rep.today)})`, ""];
  lines.push(`✅ Entregues: ${g.done.length}${g.done.length ? ` (${rep.stats.on_time} no prazo)` : ""}`);
  g.done.forEach((t) => lines.push(`  • ${t.title} (${d(t.completed_at)})`));
  const doing = [...g.today, ...g.pending];
  lines.push("", `📌 Em aberto: ${doing.length}${rep.stats.late ? ` (${rep.stats.late} atrasada${rep.stats.late > 1 ? "s" : ""})` : ""}`);
  doing.slice(0, 15).forEach((t) => lines.push(`  • ${t.title}${t.due_date ? ` (prazo ${d(t.due_date)})` : ""}`));
  if (doing.length > 15) lines.push(`  • +${doing.length - 15}`);
  if (g.waiting.length) {
    lines.push("", `⏳ Aguardando terceiros: ${g.waiting.length}`);
    g.waiting.forEach((t) => lines.push(`  • ${t.title} (${t.waiting_for || "alguém"}, desde ${d(t.waiting_since)})`));
  }
  if (g.radar.length) lines.push("", `📡 No radar: ${g.radar.length}`);
  const text = lines.join("\n");
  const area = h("textarea", { class: "report-text", readonly: true, rows: 14, "aria-label": "Texto do relatório" });
  area.value = text;
  modal("📝 Relatório da semana", [
    h("p", { class: "muted" }, "Pronto para colar no Teams, e-mail ou na sua 1:1."), area,
  ], [
    ["Abrir no Word", () => { exportFile("docx", 7, true); }, "ghost"],
    ["Copiar texto", async () => {
      try { await navigator.clipboard.writeText(text); } catch { area.select(); document.execCommand("copy"); }
      toast("📋 Copiado", null, { ms: 1500, kind: "ok" });
    }, "primary"],
  ]);
}

// ============================================================ CONFIGURAÇÕES (janela)
// seções agrupadas por categoria (o título da categoria aparece na lateral)
const CATS = [
  ["Ajuda", [["steps", "🚩", "Primeiros passos"], ["manual", "📖", "Manual"], ["needs", "🧩", "Dependências"], ["errors", "🛟", "Erros"]]],
  ["Tarefas", [["tags", "🏷️", "Etiquetas"], ["templates", "📋", "Modelos"], ["alerts", "🔔", "Notificações"], ["notify", "⏰", "Lembretes"], ["outlook", "📅", "Outlook"]]],
  ["", [["tickets", "🎫", "Chamados"], ["tkteam", "👑", "Nomes e reserva"]]],  // o título é o nome da pasta da planilha (tkCat)
  ["Aparência e diversão", [["look", "🎨", "Aparência"], ["fun", "🎮", "Diversão"]]],
  ["Equipe", [["team", "👥", "Equipe"]]],
  ["Dados", [["export", "📤", "Exportar"], ["backup", "💾", "Backup"], ["trash", "🗑️", "Removidas"]]],
  ["Programa", [["update", "⬆️", "Atualizações"], ["keys", "⌨️", "Atalhos"]]],
];
const tkCat = () => S.ticketTab || "Chamados";
const SECTIONS = CATS.flatMap(([, list]) => list);
let settingsEl = null;
let lastSection = "alerts";
let lastUp = null;  // última leitura da pasta de versões

export function settingsOpen() { return !!settingsEl; }
const loadingBox = (text = "Carregando…") => h("div", { class: "set-loading", role: "status" }, h("i"), text);
/** Conteúdo que pode demorar (rede, OneDrive): se não veio em 120 ms, entra um "carregando" e troca depois. */
async function soon(promise, text) {
  const late = Symbol("late");
  const got = await Promise.race([promise, new Promise((ok) => setTimeout(() => ok(late), 120))]);
  if (got !== late) return got;
  const box = loadingBox(text);
  promise.then((parts) => box.replaceWith(...parts.filter(Boolean)));
  return [box];
}

// Só uma janela por vez: dois cliques rápidos na engrenagem abriam duas, e a de baixo ficava presa
// na tela sem conseguir fechar (o "travou" da 0.3.3).
export async function openSettings(section) {
  if (settingsEl) return;
  // a janela abre no clique; cada seção espera só o que é dela
  const ctx = { st: null };
  const ready = api("GET", "/api/settings").then((st) => { ctx.st = st; });
  const pane = h("div", { class: "set-pane" });
  const nav = h("nav", { class: "set-nav", "aria-label": "Seções" });
  let turn = 0;
  const show = async (key, keepScroll) => {
    lastSection = key;
    nav.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.k === key));
    const [, em, label] = SECTIONS.find((x) => x[0] === key);
    nav.querySelector(".set-cat.tk").textContent = tkCat();
    const top = pane.scrollTop, my = ++turn;
    const title = () => h("h2", {}, h("span", { class: "em" }, em), label);
    const slow = keepScroll ? 0 : setTimeout(() => pane.replaceChildren(title(), loadingBox()), 120);
    let parts;
    try { if (!ctx.st) await ready; parts = await BUILD[key](ctx, () => show(key, true)); }
    catch { parts = [h("div", { class: "set-empty" }, "Não deu para abrir esta seção.", h("button", { class: "btn", onclick: () => show(key) }, "Tentar de novo"))]; }
    finally { clearTimeout(slow); }
    if (my !== turn || !pane.isConnected) return; // trocou de seção (ou fechou) enquanto carregava
    pane.replaceChildren(title(), ...parts.filter(Boolean));
    pane.scrollTop = keepScroll ? top : 0;
  };
  CATS.forEach(([cat, list]) => {
    nav.append(h("div", { class: "set-cat" + (cat ? "" : " tk"), "aria-hidden": "true" }, cat || tkCat()));
    list.forEach(([k, em, label]) => (k !== "steps" || S.steps) && nav.append(h("button", { type: "button", "data-k": k, onclick: () => show(k) }, h("span", { class: "em" }, em), label)));
  });
  let me = null;
  const close = () => {
    me?.remove();
    if (settingsEl === me) settingsEl = null;
    document.documentElement.classList.remove("set-open");
    document.removeEventListener("keydown", esc);
    $("#gear").classList.remove("on");
    $("#gear").focus();
    if (S.steps?.card) S.actions.refresh(); // o que configurou aqui marca o passo no Quadro
  };
  const esc = (e) => { if (e.key === "Escape" && $("#modal").hidden) { e.preventDefault(); close(); } };
  const box = h("div", { class: "set-dlg", role: "dialog", "aria-modal": "true", "aria-label": "Configurações" },
    h("aside", { class: "set-side" },
      h("div", { class: "set-head" }, "⚙️ Configurações"),
      nav,
      h("small", { class: "set-ver", title: "Programa e tela precisam ter o mesmo número" },
        `Track ${S.version}`, S.uiVersion && S.uiVersion !== S.version ? ` · tela ${S.uiVersion}` : " · tela atualizada")),
    h("div", { class: "set-main" },
      h("button", { class: "icon-btn set-x", title: "Fechar (Esc)", "aria-label": "Fechar", onclick: close }, icon("x", 16)),
      pane));
  settingsEl = me = h("div", { class: "modal set-wrap", onclick: (e) => { if (e.target === me) close(); } }, box);
  document.body.append(settingsEl);
  document.documentElement.classList.add("set-open");  // o que anima atrás da janela para (styles.css)
  document.addEventListener("keydown", esc);
  $("#gear").classList.add("on");
  show(section || lastSection);
  setTimeout(() => nav.querySelector("button.on")?.focus(), 30);
}

async function save(values) {
  const res = await api("PATCH", "/api/settings", values);
  S.settings = res;
  document.documentElement.dataset.theme = res.theme;
  frameTheme(res.theme);
  toast("Salvo", null, { ms: 1100, kind: "ok" });
  return res;
}

// diagnóstico da leitura do Outlook (para quando "deu certo" mas não aparece nada)
function diagLine(o) {
  const d = o.diag || {};
  if (o.status !== "ok" || d.seen == null) return null;
  const bits = [`${d.total ?? "?"} itens no calendário do Outlook`, `${d.seen} conferidos`];
  if (d.skipped) bits.push(`${d.skipped} com erro (${d.error || "?"})`);
  if (d.fallback) bits.push("filtro de data não funcionou, conferiu tudo");
  return h("small", { class: "ol-diag" }, "Diagnóstico: " + bits.join(" · "));
}

// linha: título + ajuda à esquerda, controle à direita
const row = (label, help, control) => h("div", { class: "set-row" },
  h("div", { class: "set-txt" }, h("b", {}, label), help ? h("small", {}, help) : null), control);
const sw = (st, key, label, help) => row(label, help,
  h("label", { class: "switch" }, h("input", { type: "checkbox", checked: !!st[key], "aria-label": label,
    onchange: async (e) => { st[key] = e.target.checked; await save({ [key]: e.target.checked }); } })));
const num = (st, key, label, help, min, max, unit) => {
  const i = h("input", { type: "number", min, max, value: String(st[key]), "aria-label": label,
    onchange: () => { const v = Math.max(min, Math.min(max, Number(i.value) || min)); i.value = String(v); st[key] = v; save({ [key]: v }); } });
  return row(label, help, h("div", { class: "num-in" }, i, unit ? h("span", {}, unit) : null));
};
// admin: nome da pessoa na lista de chamados. Salva no botão (ou Enter) e não refaz a tela: refazer
// apagava o que já estava sendo escrito na linha de baixo.
function personName(p, people) {
  const tell = (text) => { note.textContent = text; note.hidden = !text; };
  // p.on: os chamados estão ligados no Track dela? (null = versão antiga, não informa)
  const on = p.on ? "chamados ligados" : p.on === false ? "chamados ainda desligados no Track da pessoa" : "falta atualizar o Track para a 0.7.22";
  const check = () => tell(p.name && people.length && !people.includes(p.name) ? "⚠️ Salvo, mas esse nome ainda não apareceu na lista. Confira a escrita." : p.name ? `${p.on ? "✅" : "⏳"} Salvo · ${on}` : "");
  const inp = h("input", { type: "text", class: "rk-in tk-name", value: p.name, maxlength: "120", list: "tk-people", spellcheck: "false", placeholder: "Sobrenome, Nome", "aria-label": `Nome de ${p.nick} na lista`,
    oninput: () => { btn.disabled = inp.value.trim() === p.name; if (!btn.disabled) tell("Ainda não salvo"); else check(); },
    onkeydown: (e) => { if (e.key === "Enter" && !btn.disabled) { e.preventDefault(); go(); } } });
  const go = async () => {
    const want = inp.value.replace(/\s+/g, " ").trim();
    btn.disabled = true; tell("Salvando…");
    try {
      await api("POST", "/api/team/admin", { action: "ticket", id: p.id, nick: want });
      const now = (await api("GET", "/api/tickets")).team.find((x) => x.id === p.id); // confere o que ficou gravado
      if (now?.name !== want) throw new Error("O nome não ficou gravado na pasta da equipe. Tente de novo.");
      p.name = want;
      if (inp.value.trim() === want || inp.value.replace(/\s+/g, " ").trim() === want) check(); else { btn.disabled = false; tell("Ainda não salvo"); }
    } catch (e) { btn.disabled = false; tell(`⚠️ Não salvou: ${e.message}`); }
  };
  const btn = h("button", { type: "button", class: "btn small", disabled: true, onclick: go }, "Salvar");
  const note = h("small", { "aria-live": "polite" });
  check();
  return h("div", { class: "set-row" }, h("div", { class: "set-txt" }, h("b", {}, p.nick), note), h("div", { class: "rk-inline" }, inp, btn));
}
const sub = (text) => h("h3", { class: "set-sub" }, text);
const group = (...rows) => h("div", { class: "set-group" }, rows.filter(Boolean));

// ---- chamados: o que as duas seções usam
function tkForm(redraw) {
  const set = async (body, ok, quiet) => {
    try {
      const r = await api("PATCH", "/api/tickets", body);
      if (!r.taken) toast(ok || "Salvo", null, { ms: 1600, kind: "ok" });
      await S.actions.refresh(true); if (!quiet) redraw(); return r;
    } catch { if (!quiet) redraw(); } // o api() já mostrou o erro
  };
  const check = (key, on, label, help) => row(label, help, h("label", { class: "switch" }, h("input", { type: "checkbox", checked: on, "aria-label": label,
    onchange: (e) => { e.target.disabled = true; set({ [key]: e.target.checked }); } })));
  return { set, check };
}
function tkState(t) {
  if (!t.enabled) return null;
  const when = t.at ? `${t.at.slice(8, 10)}/${t.at.slice(5, 7)} às ${t.at.slice(11, 16)}` : "";
  const [em, title, sub, cls] = t.error ? ["⚠️", t.error, when ? `Última atualização em ${when}.` : "", " warn"]
    : !t.path ? ["👉", "Informe a pasta dos chamados", "Se o admin da equipe já definiu o seu nome, ela entra sozinha.", ""]
    : !when ? ["⏳", "Ainda não há chamados na pasta", "Alguém precisa clicar em Entrar na lista, em Chamados.", ""]
    : t.stale ? ["⚠️", "Os chamados pararam de atualizar", `Última atualização em ${when}, por ${t.by}. Alguém conectado à lista precisa estar com o Track aberto.`, " warn"]
    : ["✅", `${t.open} ${t.open === 1 ? "chamado aberto" : "chamados abertos"} na lista, ${t.mine} no seu nome`, `Atualizado em ${when}, por ${t.by}${t.src === "list" ? "" : ", pelo Excel"}.`, " ok"];
  return h("div", { class: "ol-state" + cls }, h("span", { class: "em", "aria-hidden": "true" }, em), h("div", {}, h("b", {}, title), sub ? h("small", {}, sub) : null));
}
// a ligação deste Track com a lista: lê os chamados para todos e, se a pessoa quiser, encerra os dela
function tkLink(t, set, redraw) {
  const w = t.write, c = t.conn;
  const enter = async () => {
    try { await api("POST", "/api/tickets/login"); } catch { return; }
    redraw();
  };
  if (c.state === "busy") setTimeout(async () => { // a janela da lista está aberta: acompanha até ela terminar
    let now = c;
    while (now.state === "busy" && document.querySelector(".tk-link")) {
      await new Promise((ok) => setTimeout(ok, 1500));
      now = (await api("GET", "/api/tickets").catch(() => null))?.conn || now;
    }
    if (document.querySelector(".tk-link")) redraw();
  });
  const wait = c.waiting ? ` ${c.waiting} ${c.waiting === 1 ? "chamado espera" : "chamados esperam"} para mudar na lista.` : "";
  const [em, title, note, cls] = {
    no: ["👉", "Só funciona na janela do Track", "", ""],
    busy: ["⏳", "Falando com a lista…", "Se abrir uma janela pedindo a sua conta, entre por ela. O Track não vê nem guarda a sua senha.", ""],
    address: ["🔗", "Falta o endereço da lista", "Cole o link aqui embaixo: basta uma pessoa da área fazer isso.", ""],
    error: ["⚠️", c.error, `O Track tenta de novo sozinho.${wait}`, " warn"],
    ok: ["✅", "Conectado à lista", (c.mine ? "Este Track está trazendo os chamados para todos." : c.live ? "Outro computador está trazendo os chamados. Se ele parar, este assume." : "Pronto para trazer os chamados.") + wait, " ok"],
    new: ["👉", "Entre na lista uma vez", "Conectado, este Track ajuda a trazer os chamados para todos. É opcional: sem conectar, os seus chegam do mesmo jeito.", ""],
  }[c.state];
  const link = h("input", { type: "url", class: "rk-in", value: t.list, spellcheck: "false", "aria-label": "Endereço da lista de chamados", placeholder: "https://….sharepoint.com/…/Lists/…",
    onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); keep(); } } });
  const keep = async () => { // guarda na pasta (vale para todos) e já abre a lista para entrar
    const now = await set({ list: link.value }, null, true);
    if (!now) { link.focus(); return; } // link que não serve: fica escrito para corrigir
    if (now.write.ready && w.can) await enter(); else redraw();
  };
  return [
    sub("Ligação com a lista"),
    h("div", { class: "ol-state tk-link" + cls }, h("span", { class: "em", "aria-hidden": "true" }, em), h("div", {}, h("b", {}, title), note ? h("small", {}, note) : null,
      ["ok", "new", "error"].includes(c.state) ? h("button", { type: "button", class: "btn small", onclick: enter }, c.state === "ok" ? "Testar de novo" : "Entrar na lista") : null)),
    group(
      h("div", { class: "set-row col" },
        h("div", { class: "set-txt" }, h("b", {}, "Endereço da lista"), h("small", {}, "Abra a lista de chamados no navegador e copie o endereço da barra de cima. Vale para toda a área.")),
        h("div", { class: "rk-inline tk-path" }, link, h("button", { type: "button", class: "btn small", onclick: keep }, "Salvar"))),
      row("Concluir no Track também encerra na lista", "Muda o Status e leva o seu comentário para os comentários do chamado, com a sua conta, 20 segundos depois (dá tempo de desfazer). Reabriu no Track, reabre na lista.",
        h("label", { class: "switch" }, h("input", { type: "checkbox", checked: w.on, disabled: !w.can && !w.on, "aria-label": "Concluir no Track também encerra na lista",
          onchange: async (e) => { const on = e.target.checked; e.target.disabled = true; const ok = await set({ tickets_write: on }, null, true); if (ok && on && c.state === "new") await enter(); else redraw(); } })))),
  ];
}
const tkSync = (t, redraw) => t.enabled && t.path ? h("div", { class: "set-actions" }, h("button", { class: "btn", onclick: async (e) => {
  const b = e.currentTarget; b.disabled = true;
  await syncTickets((text) => { b.textContent = text; });
  if (b.isConnected) redraw();
} }, "🔄 Atualizar agora")) : null;
// Atualizações: a versão de cada pessoa da equipe (só o admin recebe a lista)
async function teamVersions() {
  const st = await api("GET", "/api/team").catch(() => null);
  const list = st?.admin?.members || [];
  if (!list.length) return [];
  const late = list.filter((p) => !p.app || newer(S.version, p.app)).length;
  return [group(
    row("👥 Versão de cada um", late ? `${late} de ${list.length} ${late === 1 ? "precisa" : "precisam"} atualizar para a ${S.version}.` : "A equipe toda está em dia."),
    list.map((p) => row(p.nick, null, h("span", { class: "ver-who" + (!p.app || newer(S.version, p.app) ? " late" : "") }, !p.app || newer(S.version, p.app) ? "⬆️ " : "✅ ", p.app || "versão antiga"))))];
}

const BUILD = {
  steps: async (_ctx, redraw) => (await import("./steps.js")).stepsPane(redraw),
  manual: () => manualParts(),
  needs: () => needsParts(),
  errors: (ctx, redraw) => errorsPane(redraw),
  team: async (_ctx, redraw) => (await import("./ranking.js")).teamPane(redraw),
  export: async (_ctx, redraw) => [...exportPane(redraw), ...(await soon(historyBox(redraw), "Lendo a pasta do histórico…"))],
  trash: (_ctx, redraw) => trashPane(redraw),
  templates: (_ctx, redraw) => templatesPane(redraw),
  // quanto o Track chama a sua atenção: tudo opcional, e o que fica em silêncio vai para o 🔔
  alerts({ st }, redraw) {
    const mode = st.notify_off ? "off" : st.notifications ? "now" : "open";
    const help = {
      now: "Cartão no canto da tela, mesmo com o Track fechado na bandeja.",
      open: "Nada no canto da tela. Os avisos esperam você abrir o Track.",
      off: "Nada aparece, nem lembrete ou entrega com hora. Tudo fica guardado no 🔔.",
    };
    const kinds = group(
      sw(st, "notify_tasks", "Lembretes e entregas", "Lembrete da tarefa, entrega com hora e evento do Calendário."),
      sw(st, "notify_team", "Demandas da equipe", "Sugestões, respostas, mudanças e conclusões dos colegas."),
      sw(st, "notify_fun", "Reações e travessuras", "Também palmas e visitas. Elas continuam aparecendo no Ranking."),
      sw(st, "notify_game", "Conquistas, missões e baú", "Desligado, você vê só no Progresso."),
      sw(st, "recap_popup", "Retrospectiva do mês", "Avisa e abre sozinha no último dia útil do mês (ou no começo do seguinte). Fica no alto do Progresso dos 2 últimos dias do mês aos 2 primeiros do outro."),
      sw(st, "back_popup", "Boas-vindas do cachorro", "Um recado dele no ano novo e quando você volta depois de 7 dias ou mais sem abrir o Track."),
      sw(st, "notify_update", "Versão nova do Track", "Desligado, o botão de atualizar continua no topo."));
    if (mode === "off") { kinds.classList.add("off"); kinds.inert = true; }
    return [
      group(
        row("Quando avisar", help[mode], seg([["now", "Na hora"], ["open", "Ao abrir o Track"], ["off", "Nunca"]], mode, async (v) => {
          Object.assign(st, { notify_off: v === "off", notifications: v === "now" });
          await save({ notify_off: st.notify_off, notifications: st.notifications }); redraw();
        }, "Quando avisar")),
        row("Testar aviso", "Mostra agora um aviso de exemplo no canto da tela.",
          h("button", { class: "btn small", onclick: () => api("POST", "/api/notices/test") }, "🔔 Testar"))),
      sub("O que pode aparecer"),
      kinds,
      h("p", { class: "muted" }, "O que você desligar fica em silêncio no 🔔. Os resumos da manhã e do fim do dia se desligam em Lembretes."),
      sub("Demandas que chegam"),
      group(sw(st, "team_auto", "Colocar direto no Quadro, sem perguntar",
        "O que um colega mandar vira tarefa na hora: com prazo no Quadro, sem prazo no Radar. Só um aviso silencioso no 🔔, e quem mandou vê como aceita.")),
    ];
  },
  notify({ st }, redraw) {
    const auto = st.autostart, last = st.autostart_last;
    const lastTx = last ? `Última vez: ${last.slice(8, 10)}/${last.slice(5, 7)} às ${last.slice(11, 16)}.` : "";
    return [
      group(
        row("Abrir junto com o Windows",
          auto.available ? `O Windows abre uns 30 segundos depois de você entrar. ${lastTx}` : "Só no Track.exe (não no modo de desenvolvimento).",
          h("label", { class: "switch" }, h("input", { type: "checkbox", checked: auto.enabled, disabled: !auto.available, "aria-label": "Abrir junto com o Windows",
            onchange: async (e) => {
              const r = await api("POST", "/api/autostart", { enabled: e.target.checked });
              e.target.checked = r.enabled; auto.enabled = r.enabled;
              toast(r.enabled ? "Vai abrir com o Windows" : "Não abre mais com o Windows", null, { ms: 2000 }); redraw();
            } }))),
        auto.enabled ? sw(st, "autostart_show", "Mostrar a janela ao ligar o PC", "Desligado, ele abre escondido na bandeja, perto do relógio, e os lembretes funcionam igual.") : null),
      sub("Começo do dia"),
      group(
        sw(st, "summary_enabled", "Resumo do dia", "O que tem para hoje, atrasadas e o que vence amanhã."),
        row("Horário do resumo", "Se o PC ligar depois, o resumo sai quando abrir.",
          timeField({ value: st.summary_time, label: "Horário do resumo", onChange: (v) => { if (v) { st.summary_time = v; save({ summary_time: v }); } } })),
        sw(st, "due_day_before", "Incluir o que vence amanhã", null)),
      sub("Fim do dia"),
      group(
        sw(st, "evening_enabled", "Resumo do fim do dia", "O que você fez e o que ficou, com um botão para jogar o resto para o próximo dia útil."),
        row("Horário do fim do dia", "Também dá para fechar o dia a qualquer hora pelo botão 🌙 no Quadro.",
          timeField({ value: st.evening_time, label: "Horário do fim do dia", onChange: (v) => { if (v) { st.evening_time = v; save({ evening_time: v }); } } }))),
      sub("Prazos e cobranças"),
      group(
        num(st, "due_lead_minutes", "Avisar antes da hora de entrega", "Para tarefas com hora marcada. 0 desliga.", 0, 600, "min"),
        num(st, "waiting_nudge_days", "Cobrar \"aguardando\" depois de", "O cartão fica destacado quando passa disso.", 1, 60, "dias")),
    ];
  },
  async outlook({ st }, redraw) {
    const o = await api("GET", "/api/outlook");
    const when = o.synced_at ? `${o.synced_at.slice(8, 10)}/${o.synced_at.slice(5, 7)} às ${o.synced_at.slice(11, 16)}` : null;
    const state = !st.outlook_enabled ? null
      : o.busy ? ["…", "Lendo o Outlook…", ""]
      : o.status === "ok" ? ["✅", `Tudo certo: ${o.count} ${o.count === 1 ? "reunião" : "reuniões"} lidas`, when ? `Última leitura em ${when}.` : ""]
      : o.status === "never" ? ["⏳", "Ainda não leu", "Abra o Calendário ou clique em Ler agora."]
      : ["⚠️", o.message || "Não deu para ler o Outlook", when ? `Mostrando a última leitura boa (${when}).` : ""];
    let busy = false;
    return [
      group(row("Mostrar reuniões do Outlook no Calendário",
        "Lê a agenda do Outlook clássico aberto neste PC. Só leitura: o Track nunca cria, muda ou apaga nada no Outlook.",
        h("label", { class: "switch" }, h("input", { type: "checkbox", checked: !!st.outlook_enabled, "aria-label": "Mostrar reuniões do Outlook no Calendário",
          onchange: async (e) => {
            st.outlook_enabled = e.target.checked; await save({ outlook_enabled: e.target.checked });
            if (e.target.checked) { try { await api("POST", "/api/outlook/sync"); } catch { /* o estado aparece abaixo */ } }
            redraw(); if (S.view === "calendar") S.actions.render();
          } })))),
      state ? h("div", { class: "ol-state" + (o.status === "ok" ? " ok" : o.status === "never" ? "" : " warn") },
        h("span", { class: "em", "aria-hidden": "true" }, state[0]),
        h("div", {}, h("b", {}, state[1]), state[2] ? h("small", {}, state[2]) : null,
          diagLine(o))) : null,
      st.outlook_enabled ? h("div", { class: "set-actions" }, h("button", { class: "btn", onclick: async (e) => {
        if (busy) return; busy = true; e.currentTarget.disabled = true; e.currentTarget.textContent = "Lendo…";
        try {
          const r = await api("POST", "/api/outlook/sync");
          toast(r.status === "ok" ? `📅 ${r.count} reuniões lidas` : "⚠️ Outlook", r.status === "ok" ? null : r.message, { ms: 2500, kind: r.status === "ok" ? "ok" : null });
        } finally { busy = false; redraw(); if (S.view === "calendar") S.actions.render(); }
      } }, "🔄 Ler agora"),
      h("button", { class: "btn ghost", title: "Copia um resumo técnico (sem nomes de reuniões) para mandar ao suporte", onclick: async () => {
        const cal = await api("GET", `/api/calendar?start=${todayISO()}&end=${todayISO()}`).catch((e) => ({ erro: String(e) }));
        const text = JSON.stringify({ track: S.version, ...(await api("GET", "/api/outlook")), hoje_no_calendario: cal.outlook ? cal.outlook.length : "sem campo outlook" }, null, 1);
        try { await navigator.clipboard.writeText(text); toast("📋 Diagnóstico copiado", "Cole na conversa para eu analisar.", { ms: 2500, kind: "ok" }); }
        catch { modal("Diagnóstico do Outlook", [h("textarea", { readonly: true, rows: 12, style: { width: "100%" } }, text)], [["Fechar", null, "ghost"]]); }
      } }, "📋 Copiar diagnóstico")) : null,
      h("div", { class: "set-note" }, "📌 O Outlook precisa estar aberto. O Track lê de novo a cada 10 minutos enquanto o Calendário é usado e guarda uma cópia só neste PC (some ao desligar aqui). Lê assunto, horário e local; não lê o texto, os participantes nem e-mails. Reuniões recusadas ou canceladas não aparecem. Não funciona com o \"Novo Outlook\"."),
    ].filter(Boolean);
  },
  // chamados do Microsoft Lists (tickets.py): o que é só da pessoa
  tickets: (ctx, redraw) => soon((async () => {
    const t = await api("GET", "/api/tickets"), { set, check } = tkForm(redraw);
    const path = h("input", { type: "text", class: "rk-in", value: t.path, spellcheck: "false", "aria-label": "Pasta dos chamados", placeholder: "\\\\servidor\\Area\\Chamados" });
    const names = [...new Set([...(t.name ? [t.name] : []), ...t.people])];
    ctx.st.notify_tickets ??= ctx.st.notify_team;
    return [
      group(check("tickets_enabled", t.enabled, "Trazer meus chamados para o Quadro", "Chamado no seu nome na lista do Microsoft Lists vira tarefa sozinho.")),
      tkState(t),
      t.enabled ? group(
        h("div", { class: "set-row col" }, h("div", { class: "set-txt" }, h("b", {}, "Pasta dos chamados"), h("small", {}, "A pasta da área onde o Track deixa os chamados para todos.")),
          h("div", { class: "rk-inline tk-path" }, path, h("button", { class: "btn small", onclick: () => set({ tickets_path: path.value }) }, "Salvar"))),
        row("Seu nome na lista", t.locked ? `Definido por ${t.locked}. Para mudar, peça ao admin da equipe.` : names.length ? "Como aparece na coluna Responsável." : "Aparece aqui depois da primeira atualização.",
          h("select", { class: "rk-in tk-name", disabled: !names.length || !!t.locked, "aria-label": "Seu nome na lista", onchange: (e) => set({ tickets_name: e.target.value }) },
            h("option", { value: "", selected: !t.name }, "Escolher…"), names.map((n) => h("option", { value: n, selected: n === t.name }, n)))),
        sw(ctx.st, "notify_tickets", "Avisar sobre chamados", "Novo, concluído, excluído ou passado para outra pessoa. Desligado, fica só no 🔔.")) : null,
      ...(t.enabled && t.path ? tkLink(t, set, redraw) : []),
      tkSync(t, redraw),
    ].filter(Boolean);
  })(), "Lendo os chamados…"),
  // o que vale para todos: o nome de cada pessoa e o Excel de reserva
  tkteam: (_ctx, redraw) => soon((async () => {
    const t = await api("GET", "/api/tickets"), { set } = tkForm(redraw);
    if (!t.enabled) return [h("div", { class: "set-empty" }, "Ligue primeiro \"Trazer meus chamados para o Quadro\", em Chamados.")];
    const turn = async (e) => {
      const on = e.target.checked; e.target.disabled = true;
      const r = await set({ tickets_refresh: on }, null, true);
      if (r?.taken) {
        const go = await confirmBox(`${r.taken.by} já atualiza os chamados`, (r.taken.active ? "Está funcionando agora, e basta um computador. " : "Esse computador está parado há um tempo, talvez desligado. ")
          + "Se você passar para este, o outro para sozinho. Este precisa ficar ligado, com Excel e acesso à lista.", "Passar para este");
        if (go) await set({ tickets_refresh: true, force: true });
      }
      redraw();
    };
    return [
      tkState(t),
      t.team?.length ? group(
        h("div", { class: "set-row" }, h("div", { class: "set-txt" }, h("b", {}, "👑 Nome de cada pessoa na lista"),
          h("small", {}, "Igual à coluna Responsável. Ao salvar, o Track da pessoa liga os chamados sozinho, na mesma pasta. O que ela já escolheu à mão não muda."))),
        t.team.map((p) => personName(p, t.people)),
        h("datalist", { id: "tk-people" }, t.people.map((n) => h("option", { value: n })))) : null,
      sub("Se a ligação com a lista parar"),
      group(row("Excel de reserva neste computador", (t.conn.live ? (t.refresh ? "De prontidão: agora o Track lê direto da lista. " : "Opcional: agora o Track lê direto da lista. ") : t.other && !t.refresh ? `Não precisa ligar: ${t.other} já faz isso. ` : "") + "Só entra se ninguém conectado à lista estiver com o Track aberto. Precisa do Excel, de acesso à lista e da planilha .xlsx na pasta (não apague). Só um computador, que precisa ficar ligado com o Track aberto.",
        h("label", { class: "switch" }, h("input", { type: "checkbox", checked: t.refresh, "aria-label": "Excel de reserva neste computador", onchange: turn })))),
      tkSync(t, redraw),
      h("div", { class: "set-note" }, "📌 Na pasta fica um arquivo com os chamados: quem abre a pasta consegue ler."),
    ].filter(Boolean);
  })(), "Lendo os chamados…"),
  fun({ st }) {
    return [
      group(
        sw(st, "confetti", "Confete ao concluir", "Uma chuvinha de confete a cada tarefa feita."),
        sw(st, "sound", "Som ao concluir", "Um toque curto e baixo."),
        sw(st, "weekend_streak", "Fim de semana conta na sequência", "Desligado: sábado e domingo não quebram a sequência."),
        row("Mascote animado", "Respira, pisca, abana o rabo e reage ao que você faz. Desligado: fica parado.",
          h("label", { class: "switch" }, h("input", { type: "checkbox", checked: st.pet_anim !== false, "aria-label": "Mascote animado",
            onchange: async (e) => {
              st.pet_anim = e.target.checked; await save({ pet_anim: e.target.checked });
              setPetAnim(e.target.checked);
              S.progress = { ...(S.progress || {}), pet: { ...(S.progress?.pet || {}), anim: e.target.checked } }; renderLevel();
            } })))),
      h("div", { class: "set-note" }, "🎯 O XP é calculado pelo Track: base 15, + prioridade, + 10 se entregar no prazo, + itens da checklist e + 5 se a tarefa aguardou alguém."),
    ];
  },
  look({ st }, redraw) {
    const theme = (v, label) => h("button", { type: "button", class: "theme-tile t-" + v + (st.theme === v ? " on" : ""), "aria-pressed": String(st.theme === v),
      onclick: async () => { st.theme = v; await save({ theme: v }); redraw(); } },
      h("span", { class: "mini" }, h("i"), h("i"), h("i")), h("b", {}, label));
    return [
      group(row("⚡ Modo leve", "Para quando o computador precisar de força para outra coisa: nada se mexe, os cachorros ficam em desenho simples e não há música nem confete. Suas tarefas e pontos continuam iguais.",
        h("label", { class: "switch" }, h("input", { type: "checkbox", checked: !!st.lite_mode, "aria-label": "Modo leve",
          onchange: async (e) => { st.lite_mode = e.target.checked; await save({ lite_mode: e.target.checked }); S.settings.lite_mode = e.target.checked; setLite(e.target.checked); renderLevel(); } })))),
      group(row("🖥️ Desenhar sem a placa de vídeo", "Se a tela do Track pisca ou fica vazia por alguns segundos, ligue. Liga sozinho quando o Track percebe isso. Vale da próxima vez que abrir o Track.",
        h("label", { class: "switch" }, h("input", { type: "checkbox", checked: !!st.gpu_off, "aria-label": "Desenhar sem a placa de vídeo",
          onchange: async (e) => { st.gpu_off = e.target.checked; await save({ gpu_off: e.target.checked }); toast(e.target.checked ? "Sem a placa de vídeo" : "Com a placa de vídeo", "Vale da próxima vez que abrir o Track (Sair pela bandeja e abrir de novo).", { ms: 5000 }); } })))),
      h("div", { class: "themes" }, theme("dark", "🌙 Escuro"), theme("light", "☀️ Claro")),
      group(num(st, "archive_done_after_days", "Arquivar concluídas depois de", "Somem do quadro, mas continuam contando no Progresso.", 1, 365, "dias")),
      h("div", { class: "set-note" }, "↔️ No quadro, arraste a divisória entre as colunas para mudar a largura (dois cliques ajusta a coluna da esquerda aos cartões; \"↺ Ordem das colunas\", no Quadro, volta ao padrão). O canto de cada cartão muda o tamanho dele."),
    ];
  },
  // etiquetas: criar, renomear, trocar a cor, ver as tarefas e apagar
  tags(ctx, redraw) {
    const PAL = ["#ff6b6b", "#ff9f43", "#feca57", "#26de81", "#2bcbba", "#45aaf2", "#7c8cff", "#a55eea", "#fd79a8", "#8b93a7"];
    const after = async (msg) => { await S.actions.refresh(true); if (msg) toast(msg, null, { ms: 1500, kind: "ok" }); redraw(); };
    const fail = (e) => toast("Não deu", String(e.message || e), { kind: "bad" });
    let newColor = PAL[(S.tags.length + 5) % PAL.length];
    const colorPick = (cur, set, label) => {
      const box = h("div", { class: "tag-pal", role: "group", "aria-label": label });
      const paint = (c) => box.replaceChildren(...PAL.map((x) => h("button", { type: "button", class: "tag-sw" + (x === c ? " on" : ""), title: x, "aria-label": `Cor ${x}`,
        style: { "--sw": x }, onclick: () => { paint(x); set(x); } })),
      h("label", { class: "tag-sw more", title: "Outra cor…", style: { "--sw": PAL.includes(c) ? "transparent" : c } }, "…",
        h("input", { type: "color", value: c, "aria-label": "Outra cor", onchange: (e) => { paint(e.target.value); set(e.target.value); } })));
      paint(cur);
      return box;
    };
    const name = h("input", { type: "text", class: "tag-new-in", maxlength: "40", placeholder: "Nova etiqueta (ex.: financeiro)", "aria-label": "Nome da nova etiqueta" });
    const add = async () => {
      if (!name.value.trim()) { name.focus(); return; }
      try { await api("POST", "/api/tags", { name: name.value, color: newColor }); ctx.tagQ = ""; await after("🏷️ Etiqueta criada"); }
      catch (e) { fail(e); }
    };
    name.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); add(); } });
    const creator = h("div", { class: "set-group tag-new" },
      h("div", { class: "tag-new-row" }, h("span", { class: "tag-dot", style: { "--sw": newColor } }), name,
        h("button", { class: "btn primary", type: "button", onclick: add }, icon("plus", 14), "Criar")),
      colorPick(newColor, (c) => { newColor = c; creator.querySelector(".tag-dot").style.setProperty("--sw", c); }, "Cor da nova etiqueta"));
    const help = h("p", { class: "set-note" }, "Dica: ao criar uma tarefa, escreva #nome para usar (ou criar) uma etiqueta. Etiquetas #privado e #pessoal nunca vão para a equipe.");
    if (!S.tags.length) return [creator, h("div", { class: "set-empty" }, h("span", { class: "em" }, "🏷️"), "Nenhuma etiqueta ainda."), help];
    const q = (ctx.tagQ || "").toLowerCase();
    const list = S.tags.filter((g) => !q || g.name.toLowerCase().includes(q));
    const filter = S.tags.length > 6 ? h("input", { type: "search", class: "tag-filter", placeholder: "Procurar etiqueta", value: ctx.tagQ || "", "aria-label": "Procurar etiqueta",
      oninput: (e) => { ctx.tagQ = e.target.value; const pos = e.target.selectionStart; redraw(); setTimeout(() => { const f = document.querySelector(".tag-filter"); f?.focus(); f?.setSelectionRange(pos, pos); }, 0); } }) : null;
    let open = ctx.tagOpen || null;  // etiqueta com a paleta aberta
    const rows = list.map((g) => {
      const nm = h("input", { type: "text", value: g.name, maxlength: "40", "aria-label": `Nome da etiqueta ${g.name}`,
        onkeydown: (e) => { if (e.key === "Enter") e.target.blur(); if (e.key === "Escape") { e.stopPropagation(); e.target.value = g.name; e.target.blur(); } },
        onchange: async () => { if (nm.value.trim() === g.name) return; try { await api("PATCH", `/api/tags/${g.id}`, { name: nm.value }); await after("Etiqueta renomeada"); } catch (e) { nm.value = g.name; fail(e); } } });
      const row = h("div", { class: "tag-row" },
        h("button", { type: "button", class: "tag-dot btn-dot", title: "Trocar a cor", "aria-label": `Trocar a cor de ${g.name}`, "aria-expanded": String(open === g.id),
          style: { "--sw": g.color }, onclick: () => { ctx.tagOpen = open === g.id ? null : g.id; redraw(); } }),
        nm,
        h("button", { type: "button", class: "btn small ghost", disabled: !g.uses, title: "Ver as tarefas com esta etiqueta no Quadro",
          onclick: () => { S.tagFilter = g.name; document.querySelector(".set-wrap .set-x")?.click(); S.actions.go("board"); } },
          `${g.uses} ${g.uses === 1 ? "tarefa" : "tarefas"}`),
        h("button", { class: "icon-btn", title: "Apagar etiqueta", "aria-label": `Apagar etiqueta ${g.name}`,
          onclick: async () => {
            const ok = !g.uses || await confirmBox("Apagar etiqueta", `Apagar #${g.name}? Ela sai de ${g.uses} ${g.uses === 1 ? "tarefa" : "tarefas"} (as tarefas continuam).`, "Apagar", true);
            if (!ok) return;
            try { await api("DELETE", `/api/tags/${g.id}`); await after("Etiqueta apagada"); } catch (e) { fail(e); }
          } }, icon("trash", 14)));
      return open === g.id ? h("div", { class: "tag-item open" }, row,
        colorPick(g.color, async (c) => { try { await api("PATCH", `/api/tags/${g.id}`, { color: c }); ctx.tagOpen = g.id; await after(); } catch (e) { fail(e); } }, `Cor de ${g.name}`)) : h("div", { class: "tag-item" }, row);
    });
    return [creator, filter, h("div", { class: "set-group tag-list" }, rows.length ? rows : h("p", { class: "muted" }, "Nenhuma etiqueta com esse nome.")), help];
  },
  backup() {
    const fileIn = h("input", { type: "file", accept: ".json,application/json", hidden: true, onchange: async () => {
      const f = fileIn.files[0]; if (!f) return;
      let data;
      try { data = JSON.parse(await f.text()); } catch { toast("Arquivo inválido", "Não é um JSON.", { kind: "bad" }); return; }
      if (!(await confirmBox("Importar backup", "Isto SUBSTITUI tudo o que está neste Track (tarefas, Anotações, nível, cachorro e configurações) pelo que está no arquivo. Uma cópia do que está aqui é guardada antes. Continuar?", "Substituir", true))) return;
      await api("POST", "/api/import", data);
      toast("Backup importado", "Abrindo o Track com os dados do arquivo…", { kind: "ok" });
      setTimeout(() => location.reload(), 1200);  // tema, cachorro e equipe também vieram do arquivo
    } });
    return [
      h("div", { class: "set-note" }, "💾 Tudo fica neste computador (%LOCALAPPDATA%\\Track), com uma cópia automática por dia (últimos 7 dias). Exporte de vez em quando para guardar em outro lugar. Os arquivos anexados nas tarefas não entram na cópia nem no backup."),
      h("div", { class: "cards2" },
        h("button", { class: "big-act", type: "button", onclick: () => exportFile("json") }, h("span", { class: "em" }, "📤"), h("b", {}, "Exportar backup"), h("small", {}, "Salva um .json com tudo na pasta Downloads")),
        h("button", { class: "big-act", type: "button", onclick: () => fileIn.click() }, h("span", { class: "em" }, "📥"), h("b", {}, "Importar"), h("small", {}, "Traz tudo de um backup e substitui o que está aqui")),
        fileIn),
      h("h3", { class: "set-sub" }, "🖥️ Trocar de computador"),
      h("div", { class: "set-group bk-move" },
        h("p", {}, "O backup também serve para levar o seu perfil para outro computador, se um dia for preciso."),
        h("ol", {},
          h("li", {}, "No computador antigo: ", h("b", {}, "Exportar backup"), ". O arquivo fica na pasta Downloads."),
          h("li", {}, "Leve o arquivo para o novo, pelo OneDrive ou pen drive."),
          h("li", {}, "No novo: abra o Track, volte nesta tela e clique em ", h("b", {}, "Importar"), ".")),
        h("dl", {},
          h("dt", {}, "Vai junto"), h("dd", {}, "Tarefas, Calendário, Anotações, lembretes, modelos, nível, ossinhos, cachorro, lugar na equipe e configurações."),
          h("dt", {}, "Não vai"), h("dd", {}, "Ajustes da tela (ordem e largura das colunas, ordem das abas), as versões anteriores das páginas e os arquivos anexados nas tarefas. Para levar os anexos, copie também a pasta %LOCALAPPDATA%\\Track\\anexos."),
          h("dt", {}, "Cuidado"), h("dd", {}, "Importar substitui tudo o que estiver no Track do computador novo. Depois, use só um dos dois: com os dois abertos, um atrapalha o outro no Ranking. O arquivo tem as suas anotações, então não passe para outras pessoas."))),
    ];
  },
  // a pasta de versões fica na rede: mostra a última leitura na hora e troca quando a nova chegar
  async update(ctx, redraw) {
    const team = soon(teamVersions(), "Lendo a equipe…");
    if (!ctx.upAsked) {
      ctx.upAsked = true;
      const fresh = api("GET", "/api/update").then((up) => { const was = JSON.stringify(lastUp); lastUp = up; return was !== JSON.stringify(up); }, () => false);
      if (!lastUp) return [...await soon(fresh.then(() => lastUp ? updateBox(lastUp) : [h("div", { class: "set-empty" }, "Não consegui ler as informações de atualização.")]), "Conferindo a pasta de versões…"), ...await team];
      fresh.then((changed) => { if (changed && lastSection === "update" && !document.activeElement?.closest(".folder-in")) redraw(); });
    }
    return [...(lastUp ? updateBox(lastUp) : [h("div", { class: "set-empty" }, "Não consegui ler as informações de atualização.")]), ...await team];
  },
  keys: () => keysPane(),

};

// ------------------------------------------------------------ exportar (Excel / Word / backup)
// A janela do Track não baixa arquivos: o servidor salva em Downloads e abre o arquivo.
export async function exportFile(format, days = null, weekly = false) {
  const close = toast("Gerando o arquivo…", null, { sticky: true });
  try {
    const r = await api("POST", "/api/export/file", { format, days, weekly });
    close();
    toast(format === "json" ? "💾 Backup salvo" : "📤 Arquivo pronto", `${r.name} · pasta ${r.folder}`, { kind: "ok", ms: 8000,
      actions: [["Mostrar na pasta", () => api("POST", "/api/export/reveal")]] });
  } catch { close(); }
}

const EXPORT_PERIODS = [[7, "7 dias"], [30, "30 dias"], [90, "90 dias"], [null, "Tudo"]];
let exportDays = 30;

function exportPane(redraw) {
  const big = (em, label, help, fn) => h("button", { class: "big-act", type: "button", onclick: fn },
    h("span", { class: "em" }, em), h("b", {}, label), h("small", {}, help));
  return [
    h("div", { class: "set-note" }, "📤 Gera um arquivo com Hoje, Pendente, Radar, Aguardando e Concluído (com prazos, etiquetas, agenda, notas e XP). Ele é salvo na sua pasta Downloads e abre sozinho."),
    h("div", { class: "set-group" },
      row("Concluídas de quando", "As tarefas em aberto vão sempre; aqui você escolhe o período das concluídas.",
        h("div", { class: "seg" }, EXPORT_PERIODS.map(([v, label]) => h("button", { type: "button", class: exportDays === v ? "on" : "",
          "aria-pressed": String(exportDays === v), onclick: () => { exportDays = v; redraw(); } }, label))))),
    h("div", { class: "cards2" },
      big("📊", "Excel", "Resumo, Por semana, Tudo (com filtro) e uma aba para cada coluna", () => exportFile("xlsx", exportDays)),
      big("📝", "Word", "Relatório com uma tabela por coluna (concluídas separadas por semana)", () => exportFile("docx", exportDays))),
  ];
}

// Histórico semanal: um Excel por semana fechada, salvo sozinho fora do programa (history.py)
async function historyBox(redraw) {
  let hs;
  try { hs = await api("GET", "/api/history"); } catch { return []; }
  const folder = h("input", { type: "text", value: hs.custom ? hs.dir : "", placeholder: hs.default_dir, "aria-label": "Pasta do histórico" });
  const post = async (path, body, okMsg) => {
    const close = toast("Salvando o histórico…", null, { sticky: true });
    try {
      const r = await api("POST", path, body);
      close();
      if (r.error) toast("⚠️ Histórico não salvo", r.error, { kind: "bad", ms: 8000 });
      else if (okMsg) toast("🗂️ " + okMsg, r.saved ? `${r.saved} semana(s) salva(s) · ${r.dir}` : r.dir, { kind: "ok", ms: 5000 });
    } catch { close(); }
    redraw();
  };
  let state;
  if (hs.error) state = "⚠️ " + hs.error;
  else if (!hs.enabled) state = "Desligado. O botão \"Salvar agora\" ainda funciona.";
  else if (hs.last_week) state = `Última semana salva: ${hs.last_week} · ${hs.files} arquivo(s) de semana na pasta.`;
  else state = "Salva no domingo (ou na primeira vez que o Track abrir na semana) a semana que fechou.";
  return [
    h("h3", { class: "set-sub" }, "🗂️ Histórico semanal"),
    h("div", { class: "set-note" }, "Guarda fora do programa tudo o que você concluiu: um Excel para cada semana (domingo a sábado), em pastas por ano, e o arquivo \"Track - tudo o que fiz\" com a aba Por semana. Nada é apagado dele, mesmo depois que a tarefa sai do Quadro."),
    h("div", { class: "set-group" },
      row("Salvar toda semana", "Na primeira vez salva todas as semanas que você já tem.",
        h("label", { class: "switch" }, h("input", { type: "checkbox", checked: hs.enabled, "aria-label": "Salvar o histórico toda semana",
          onchange: (e) => post("/api/history", { enabled: e.target.checked }, e.target.checked ? "Histórico ligado" : null) }))),
      h("div", { class: "set-row col" },
        h("div", { class: "set-txt" }, h("b", {}, "Pasta"), h("small", {}, "Vazio = Documentos\\Track - histórico. Uma pasta do OneDrive guarda uma cópia fora do PC. Cole o caminho completo.")),
        h("div", { class: "folder-in" }, folder,
          h("button", { class: "btn", onclick: () => post("/api/history", { dir: folder.value }, "Pasta do histórico salva") }, "Salvar")))),
    h("div", { class: "ver-card" + (hs.error ? " new" : "") },
      h("span", { class: "em" }, hs.error ? "⚠️" : "🗂️"),
      h("div", {}, h("b", {}, hs.dir), h("small", {}, state)),
      h("div", { class: "set-actions" },
        h("button", { class: "btn", onclick: () => post("/api/history/run", {}, "Histórico salvo") }, "💾 Salvar agora"),
        hs.exists ? h("button", { class: "btn ghost", onclick: () => api("POST", "/api/history/open") }, "📂 Abrir pasta") : null)),
  ];
}

async function trashPane(redraw) {
  const [list, pages] = await Promise.all([api("GET", "/api/removed"), api("GET", "/api/notebook?removed=true").catch(() => [])]);
  const pagesBox = pages.length ? [
    h("div", { class: "tr-head" }, h("h3", { class: "set-sub" }, `📝 Páginas das Anotações (${pages.length})`),
      h("button", { class: "btn small danger", type: "button", onclick: async () => {
        const n = pages.length, what = n === 1 ? "a página removida" : `as ${n} páginas removidas`;
        if (!(await confirmTyped("Excluir todas as anotações removidas", `Isto exclui ${what} das Anotações para sempre, com as versões anteriores. Não dá para desfazer. As páginas que estão nos cadernos não mudam.`, "EXCLUIR", "Excluir todas"))) return;
        const r = await api("POST", "/api/notebook/purge", { ids: pages.map((p) => p.id) });
        toast("🧹 Anotações removidas excluídas", `${r.deleted} ${r.deleted === 1 ? "página" : "páginas"}`, { ms: 2500 }); redraw();
      } }, "Excluir todas")),
    h("div", { class: "set-group trash-list" }, pages.map((p) => h("div", { class: "set-row" },
      h("div", { class: "set-txt" }, h("b", {}, `${p.icon || "📄"} ${p.title || "Sem título"}`),
        h("small", {}, `removida ${fmtDate(p.removed_at.slice(0, 10)).toLowerCase()}`)),
      h("div", { class: "set-actions" },
        h("button", { class: "btn small", onclick: async () => {
          await api("POST", `/api/notebook/${p.id}/restore`);
          toast("♻️ Página restaurada", p.title || "Sem título", { ms: 2000, kind: "ok" }); redraw();
        } }, "Restaurar"),
        h("button", { class: "icon-btn", title: "Excluir de vez", "aria-label": `Excluir de vez ${p.title || "página sem título"}`, onclick: async () => {
          if (!(await confirmBox("Excluir de vez", `Excluir a página "${p.title || "Sem título"}" para sempre? Não dá para desfazer.`, "Excluir", true))) return;
          await api("POST", "/api/notebook/purge", { ids: [p.id] }); redraw();
        } }, icon("trash", 14)))))),
  ] : [];
  if (!list.length && pagesBox.length) return [h("div", { class: "set-note" }, "Nenhuma tarefa removida."), ...pagesBox];
  if (!list.length) return [h("div", { class: "set-empty" }, h("span", { class: "em" }, "🧹"), "Nada removido. O que você remover no Quadro aparece aqui e pode voltar.")];
  return [
    h("div", { class: "set-note" }, `🗑️ ${list.length} tarefa${list.length === 1 ? "" : "s"} removida${list.length === 1 ? "" : "s"}. Restaure para voltar ao quadro ou exclua de vez.`),
    h("div", { class: "set-group trash-list" }, list.map((t) => h("div", { class: "set-row" },
      h("div", { class: "set-txt" }, h("b", {}, t.title),
        h("small", {}, [`removida ${fmtDate(t.removed_at.slice(0, 10)).toLowerCase()}`, t.due_date ? `prazo ${fmtDate(t.due_date).toLowerCase()}` : null,
          t.completed_at ? "concluída" : null].filter(Boolean).join(" · "))),
      h("div", { class: "set-actions" },
        h("button", { class: "btn small", onclick: async () => {
          await api("POST", `/api/tasks/${t.id}/restore`); await S.actions.refresh(true);
          toast("♻️ Tarefa restaurada", t.title, { ms: 2000, kind: "ok" }); redraw();
        } }, "Restaurar"),
        h("button", { class: "icon-btn", title: "Excluir de vez", "aria-label": `Excluir de vez ${t.title}`, onclick: async () => {
          if (!(await confirmBox("Excluir de vez", `Excluir "${t.title}" para sempre? Não dá para desfazer.`, "Excluir", true))) return;
          await api("POST", "/api/removed/purge", { ids: [t.id] }); redraw();
        } }, icon("trash", 14)))))),
    h("div", { class: "set-actions" }, h("button", { class: "btn danger", onclick: async () => {
      if (!(await confirmTyped("Excluir todas as tarefas removidas", `Isto exclui ${list.length === 1 ? "a tarefa removida" : `as ${list.length} tarefas removidas`} para sempre. Não dá para desfazer. As anotações removidas não mudam.`, "EXCLUIR", "Excluir todas"))) return;
      const r = await api("POST", "/api/removed/purge", { ids: list.map((t) => t.id) });
      toast("🧹 Removidas esvaziadas", `${r.deleted} excluída(s)`, { ms: 2500 }); redraw();
    } }, "🧹 Excluir todas as tarefas")),
    ...pagesBox,
  ];
}

const openReleases = () => api("POST", "/api/update/releases").catch((e) => toast("Não deu para abrir o navegador", e.message, { kind: "bad" }));
function forceBtn() {
  const btn = h("button", { class: "btn", type: "button" }, "🔄 Procurar e atualizar agora");
  btn.onclick = async () => (await import("./main.js")).updateNow();
  return btn;
}
function updateBox(up) {
  const folder = h("input", { type: "text", value: up.versions_dir, placeholder: "C:\\Users\\voce\\Documents\\Track\\versoes", "aria-label": "Pasta de versões" });
  const saveFolder = async () => {
    try {
      await api("POST", "/api/update/folder", { path: folder.value });
      toast("Pasta de versões salva", null, { ms: 1500, kind: "ok" });
      S.actions.refresh();
    } catch (e) { toast("Pasta inválida", e.message, { kind: "bad" }); }
  };
  let state;
  if (!up.frozen) state = "Modo de desenvolvimento: atualização só no Track.exe.";
  else if (up.newer) state = `Versão ${up.newer} disponível para instalar.`;
  else if (!up.versions_dir) state = "Escolha a pasta onde você vai copiar os .zip das versões novas.";
  else if (!up.versions_dir_exists) state = "A pasta não existe (ou está inacessível agora).";
  else state = up.available.length ? `Você está na versão mais nova (a pasta tem: ${up.available.join(", ")}).` : "Nenhum .zip na pasta ainda. Você está na versão mais nova.";
  return [
    h("div", { class: "ver-card" + (up.newer ? " new" : "") },
      h("span", { class: "em" }, up.newer ? "🎁" : "✅"),
      h("div", {}, h("b", {}, `Versão atual: ${up.current}`), h("small", {}, state)),
      up.newer && up.frozen ? h("button", { class: "btn primary", onclick: async () => (await import("./main.js")).updateNow() }, `Atualizar para ${up.newer}`)
        : h("button", { class: "btn small", onclick: async () => (await import("./news.js")).openNews() }, "🎁 Ver novidades")),
    h("div", { class: "set-group" },
      row("Atualizar sozinho", "Versão nova na pasta: instala ao abrir o Track, ou quando ele está parado na bandeja. Com a janela aberta, só avisa. Suas tarefas não mudam.",
        h("label", { class: "switch" }, h("input", { type: "checkbox", checked: up.auto, "aria-label": "Atualizar sozinho",
          onchange: async (e) => { up.auto = (await api("POST", "/api/update/auto", { on: e.target.checked })).auto; } }))),
      h("div", { class: "set-row" },
        h("div", { class: "set-txt" }, h("b", {}, "Forçar atualização"),
          h("small", {}, "Procura agora o Track-X.Y.Z.zip mais novo na pasta de versões e em Downloads e instala na hora. O Track fecha e abre de novo; suas tarefas não mudam. O zip precisa estar baixado: use \"Abrir as versões\" para baixar do GitHub.")),
        h("div", { class: "row-btns" }, h("button", { class: "btn ghost", type: "button", onclick: openReleases }, "🌐 Abrir as versões"), forceBtn()))),
    h("div", { class: "set-group" },
      h("div", { class: "set-row col" },
        h("div", { class: "set-txt" }, h("b", {}, "Pasta de versões"), h("small", {}, "Copie o Track-X.Y.Z.zip para esta pasta, sem descompactar. O Track também olha a pasta versoes da equipe.")),
        h("div", { class: "folder-in" }, folder, h("button", { class: "btn", onclick: saveFolder }, "Salvar")))),
    up.frozen ? h("small", { class: "muted" }, `Rodando de: ${up.running_from}${up.installed ? "" : " (ainda não instalado neste computador)"}`) : null,
  ].filter(Boolean);
}
