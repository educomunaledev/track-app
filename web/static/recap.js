// Track · retrospectiva do mês e do ano: telas cheias que passam sozinhas (barrinhas em cima, número grande,
// uma ideia por tela) e um cartão de resumo no fim. Abre pelo Progresso, pela busca e sozinha no último
// dia útil do mês (`/api/recap/due`). Da equipe só entra o que é bom: totais, melhor dia e quem mais pontuou.
import { S, $, api, h, icon, toast, todayISO, parseISO, myPet, dogPack, petAnim, confetti } from "./core.js";
import { isLite } from "./mascot.js";
import { recapTune } from "./recapsound.js";

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const SHOW_MS = 6500; // igual à animação rw-bar (styles.css) e a 3 compassos da música (recapsound.js)
const WEEK = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
// fundo, cor das formas, cor do destaque
const TONE = { roxo: ["#2b1166", "#7c4dff", "#ffd84d"], rosa: ["#c81e5b", "#ff6f9f", "#ffe25a"], verde: ["#0b3d2e", "#14803f", "#c8ff5a"], sol: ["#ffcf33", "#ff9a4d", "#7a1230"],
  azul: ["#1233c9", "#3f6df0", "#ffe25a"], coral: ["#b3261e", "#e0552f", "#ffe08a"], noite: ["#14121f", "#3b2a78", "#ff7ab8"] };
const DARK_TEXT = new Set(["sol"]);
let open = null;
let again = 0;
let tune = null; // a música continua ao trocar de mês ou ano

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const still = () => !petAnim() || isLite() || matchMedia("(prefers-reduced-motion: reduce)").matches;
const day = (iso) => parseISO(iso).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
const cap = (t) => t[0].toUpperCase() + t.slice(1);
const monthOf = (r) => MONTHS[Number(r.month.slice(5)) - 1];

// "o seu estilo": uma leitura simpática dos números, nunca uma cobrança
function style(r) {
  if (r.on_time_pct >= 90 && r.with_due >= 5) return ["Relógio suíço", "Prazo com você é compromisso.", "⏰"];
  if (r.best_run >= 10) return ["Maratona", `${r.best_run} dias úteis seguidos com entrega.`, "🏃"];
  if (r.area && r.area * 2 >= r.done) return ["Time em primeiro lugar", "Boa parte do que você fez foi para a área.", "🤝"];
  if (r.hour && r.hour.h < 10) return ["Quem madruga…", "As suas entregas saem cedo.", "🌅"];
  if (r.hour && r.hour.h >= 17) return ["Fim de tarde é seu", "Você fecha o dia com tudo.", "🌇"];
  return ["Passo firme", "Um pouco por dia, e chegou longe.", "🐾"];
}

function slides(r) {
  const year = !!r.year, name = year ? String(r.year) : monthOf(r);
  // o último filho pode ser { float, party, mood }: emojis subindo, confete e quanto da música toca
  const list = [], add = (tone, ...kids) => { const o = kids.at(-1), fx = o && !o.nodeType && o.fx ? kids.pop() : {}; list.push([tone, kids, fx]); };
  const fx = (float, mood = 2, party = false) => ({ fx: true, float, mood, party });
  const bars = (vals, labels, name) => { const max = Math.max(...vals, 1), top = vals.indexOf(max);
    return h("div", { class: "rw-bars" + (vals.length > 9 ? " slim" : ""), role: "img", "aria-label": name }, vals.map((n, i) => h("span", { class: i === top ? "top" : "" },
      h("i", { style: { height: `${Math.max(3, (n / max) * 100)}%`, animationDelay: `${i * 60}ms` } }), h("small", {}, labels[i])))); };
  const kick = (t) => h("p", { class: "rw-k" }, t), say = (t) => h("p", { class: "rw-say" }, t);
  const num = (n, unit = "") => h("b", { class: "rw-num", "data-n": String(n) }, String(n), unit ? h("small", {}, unit) : null);
  const word = (t) => h("b", { class: "rw-word", "aria-label": t }, String(t).split(" ").flatMap((w, i) => [i ? " " : null, h("span", { class: "rw-w", "aria-hidden": "true", style: { animationDelay: `${0.15 + i * 0.09}s` } }, w)]));
  const pet = S.progress?.pet || {}, level = S.progress?.level?.level || 1;

  add("roxo", kick(r.partial ? "Até agora" : "Chegou a sua"), word("Retrospectiva"), h("div", { class: "rw-dog" }, dogPack(pet, level, 190, { wide: true, live: true })),
    say(year ? `O seu ${name} inteiro, do começo ao fim.` : `O seu ${name}, do começo ao fim.`), fx("✨🎉", 0));
  if (!r.done) {
    add("azul", word("Sem entregas"), say(`Nada concluído em ${name}. O próximo capítulo é seu. 🐾`));
    return list;
  }
  const diff = r.done - r.prev_done;
  add("rosa", kick("Você entregou"), num(r.done), h("p", { class: "rw-unit" }, r.done === 1 ? "demanda" : "demandas"),
    say(!r.prev_done ? "Cada uma saiu da sua lista para sempre." : diff > 0 ? `${diff} a mais que ${year ? "no ano" : "no mês"} anterior. 🚀`
      : diff < 0 ? (r.partial ? "E ainda não acabou. 🌱" : "Um ritmo mais leve, e tudo bem. 🌱") : `Igual ${year ? "ao ano" : "ao mês"} anterior. Constância! 💪`), fx("✅", 1, true));
  if (year) {
    const max = Math.max(...r.months), top = r.months.indexOf(max);
    add("azul", kick("O seu melhor mês foi"), word(cap(MONTHS[top])), bars(r.months, MONTHS.map((m) => m[0].toUpperCase()), `Entregas por mês; ${MONTHS[top]} teve ${max}`),
      say(plural(max, "entrega", "entregas")), fx("📈"));
  }
  const wMax = Math.max(...r.week), wTop = WEEK[r.week.indexOf(wMax)], wSay = `${/o$/.test(wTop) ? "O seu dia da semana é" : "O seu dia da semana é a"} ${wTop}.`;
  if (year) add("verde", kick("Na semana, você brilha"), word(cap(wTop)), bars(r.week, WEEK.map((w) => w.slice(0, 3)), `Entregas por dia da semana; ${wTop} teve ${wMax}`), say(plural(wMax, "entrega", "entregas")), fx("📅"));
  else add("azul", kick("Os seus dias com entrega"), calendar(r), say(r.best_run > 2 ? `${r.best_run} dias úteis seguidos. ${wSay}` : wSay), fx("📅"));
  if (r.best_day) add("sol", kick("O dia em que você voou"), word(cap(day(r.best_day.d))), num(r.best_day.n), h("p", { class: "rw-unit" }, r.best_day.n === 1 ? "entrega nesse dia" : "entregas nesse dia"), fx("🚀", 2, r.best_day.n > 2));
  if (r.hour) {
    const on = r.hours.flatMap((n, i) => (n ? [i] : [])), lo = Math.max(0, Math.min(8, ...on)), hi = Math.max(18, ...on);
    add("noite", kick("O seu horário forte"), word(`${r.hour.h}h`), bars(r.hours.slice(lo, hi + 1), r.hours.slice(lo, hi + 1).map((_, i) => String(lo + i)), `Entregas por hora; ${r.hour.h}h teve ${r.hour.n}`),
      say(r.hour.h < 12 ? "A manhã rende com você. ☕" : r.hour.h < 17 ? "A tarde é o seu palco. ☀️" : "Você fecha o dia com estilo. 🌙"), fx(r.hour.h < 12 ? "☕" : r.hour.h < 17 ? "☀️" : "🌙"));
  }
  const [sName, sText, sIcon] = style(r);
  add("verde", kick("O seu estilo"), h("span", { class: "rw-em", "aria-hidden": "true" }, sIcon), word(sName), say(sText),
    r.early > 1 ? h("p", { class: "rw-chip" }, `${r.early} entregues antes do prazo`) : null, fx(sIcon));
  if (r.tags.length) {
    add("coral", kick("As suas mais tocadas"), h("ol", { class: "rw-top" }, r.tags.map((t, i) => h("li", { style: { animationDelay: `${0.25 + i * 0.16}s` } },
      h("b", {}, String(i + 1)), h("span", {}, h("strong", {}, t.name), h("small", {}, plural(t.n, "entrega", "entregas")))))));
  } else if (r.top_task) add("coral", kick("A que mais rendeu"), word(r.top_task.title), say(`+${r.top_task.xp} XP de uma vez.`));
  if (r.first && r.last) {
    const trip = (t, x, i) => h("div", { style: { animationDelay: `${0.2 + i * 0.9}s` } }, h("small", {}, `${t}, ${parseISO(x.d).toLocaleDateString("pt-BR", { day: "numeric", month: "long" })}`), h("strong", {}, x.title));
    add("rosa", kick("A sua jornada"), h("div", { class: "rw-trip" }, trip("Começou com", r.first, 0), trip(r.partial ? "A mais recente" : "Terminou com", r.last, 1)),
      say(`E ${plural(Math.max(0, r.done - 2), "outra", "outras")} no caminho.`), fx("🐾"));
  }
  const hours = Math.round(r.worked / 3600), also = [[r.checks, r.checks === 1 ? "item de checklist" : "itens de checklist"], [r.high, r.high === 1 ? "prioridade alta resolvida" : "prioridades altas resolvidas"], [r.pages, r.pages === 1 ? "página de anotações" : "páginas de anotações"],
    [hours, hours === 1 ? "hora no cronômetro" : "horas no cronômetro"], [r.missions, r.missions === 1 ? "missão do dia" : "missões do dia"], [r.challenges, r.challenges === 1 ? "desafio vencido" : "desafios vencidos"], [r.area, "para a área"]].filter(([n]) => n > 0).slice(0, 6);
  if (also.length > 1) add("azul", kick("E teve mais"), h("div", { class: "rw-grid" }, also.map(([n, l], i) => h("div", { style: { animationDelay: `${0.2 + i * 0.14}s` } }, h("b", { "data-n": String(n) }, String(n)), h("span", {}, l)))), fx("⭐"));
  if (r.xp > 0) {
    add("noite", kick("E no jogo"), num(r.xp, "XP"), h("p", { class: "rw-unit" }, `+${r.coins} 🦴`),
      r.achievements.length ? h("p", { class: "rw-ach" }, r.achievements.slice(0, 4).map((a) => h("span", {}, `${a.icon} ${a.name}`))) : say(`Nível ${level}, e contando.`), fx("🦴"));
  }
  if (r.bought.length) add("coral", kick(pet.name ? `${pet.name} ganhou` : "O seu cachorro ganhou"), h("div", { class: "rw-dog" }, dogPack(pet, level, 170, { wide: true, live: true })), word(plural(r.bought.length, "presente", "presentes")),
    say(r.bought.slice(-3).join(", ") + (r.bought.length > 3 ? " e mais." : ".")), fx("🎁"));
  const t = r.team;
  if (t) {
    add("azul", kick(t.name ? `Juntos, ${t.name}` : "Juntos, a equipe"), num(t.done), h("p", { class: "rw-unit" }, t.done === 1 ? "entrega" : "entregas"),
      say(`${t.people} pessoas, um time só.`), t.best_day ? h("p", { class: "rw-chip" }, `O dia mais forte: ${day(t.best_day.d)}, com ${t.best_day.n}`) : null, fx("🤝"));
    if (t.stars.length) {
      const one = t.stars.length === 1 ? t.stars[0] : null;
      add("sol", kick(one ? `Destaque ${year ? "do ano" : "do mês"}` : "Empate no topo"),
        h("div", { class: "rw-dog" }, t.stars.map((p) => dogPack(p.pet, p.pet?.level || 1, one ? 190 : 130, { wide: !!one }))),
        word(one ? (one.me ? "Foi você!" : one.pet?.name ? `${one.pet.name} e ${one.nick}` : one.nick) : t.stars.map((p) => (p.me ? "você" : p.nick)).join(" e ")),
        say(`${t.stars[0].xp} XP. Palmas! 👏`), fx("👏", 2, true));
    }
  }
  return list;
}

// o mês como numa folhinha: domingo primeiro, dia com entrega aceso
function calendar(r) {
  const [y, m] = r.month.split("-").map(Number), first = new Date(y, m - 1, 1).getDay(), n = new Date(y, m, 0).getDate();
  return h("div", { class: "rw-cal", role: "img", "aria-label": plural(r.active_days, "dia com entrega", "dias com entrega") }, WEEK.map((w) => h("small", {}, w[0].toUpperCase())),
    Array.from({ length: first }, () => h("span")), Array.from({ length: n }, (_, i) => {
      const d = `${r.month}-${String(i + 1).padStart(2, "0")}`, k = r.days[d] || 0, wd = (first + i) % 7;
      return h("i", { class: k ? "on" + (r.best_day?.d === d ? " top" : "") : d > r.end ? "later" : wd % 6 === 0 ? "off" : "", style: { animationDelay: `${0.2 + i * 0.035}s` } }, String(i + 1));
    }));
}

// cartão final: tudo junto, e para onde ir depois
function summary(r, act) {
  const year = !!r.year, line = (v, l) => h("div", {}, h("b", {}, String(v)), h("small", {}, l));
  const title = year ? String(r.year) : `${cap(monthOf(r))} de ${r.month.slice(0, 4)}`;
  const btn = (text, fn, cls = "rw-b") => h("button", { type: "button", class: cls, onclick: fn }, text);
  return ["noite", [
    h("div", { class: "rw-card" },
      h("div", { class: "rw-card-t" }, myPet(64, "", false), h("div", {}, h("small", {}, "Retrospectiva"), h("b", {}, title))),
      r.done ? h("div", { class: "rw-card-g" }, line(r.done, r.done === 1 ? "entrega" : "entregas"), line(r.on_time_pct == null ? "—" : `${r.on_time_pct}%`, "no prazo"),
        line(r.xp, "XP"), line(r.active_days, r.active_days === 1 ? "dia com entrega" : "dias com entrega"),
        line(r.best_run, "dias úteis seguidos"), line(r.hour ? `${r.hour.h}h` : "—", "horário forte")) : null,
      r.done ? h("p", {}, `Estilo: ${style(r)[0]}`) : null),
    h("div", { class: "rw-go" },
      h("div", { class: "rw-nav" },
        h("button", { type: "button", "aria-label": year ? "Ano anterior" : "Mês anterior", onclick: () => act.shift(-1) }, icon("left", 18)), h("span", {}, title),
        h("button", { type: "button", "aria-label": year ? "Próximo ano" : "Próximo mês", disabled: act.last, onclick: () => act.shift(1) }, icon("right", 18))),
      btn(year ? "Ver por mês" : `Ver ${r.month.slice(0, 4)} inteiro`, act.swap), btn("Ver de novo", act.again), btn("Fechar", act.close, "rw-b main"),
      act.auto ? btn("Não mostrar mais sozinha", act.mute, "rw-quiet") : null)]];
}

/** Abre a retrospectiva. `month` = AAAA-MM (vazio = este mês) ou `year`; `auto` = abriu sozinha. */
export async function openRecap(month = "", { year = 0, auto = false } = {}) {
  let r;
  try { r = await api("GET", "/api/recap" + (year ? `?year=${year}` : month ? `?month=${month}` : "")); }
  catch (e) { toast("Não abriu", e.message, { kind: "err" }); return; }
  open?.(true);
  // mês e ano têm músicas diferentes: trocou de um para o outro tocando, continua tocando
  const kind = r.year ? "year" : "month", playing = !!tune?.on;
  if (tune?.kind !== kind) { tune?.end(); tune = recapTune(kind); }
  if (!auto && r.month) api("POST", "/api/recap/seen", { month: r.month, manual: true }).catch(() => {});
  const now = todayISO(), thisYear = Number(now.slice(0, 4)), list = slides(r);
  const before = document.activeElement;
  let i = -1, timer = 0, left = SHOW_MS, since = 0, paused = false;
  const close = (keep) => {
    clearTimeout(timer);
    if (keep !== true) { tune?.end(); tune = null; }
    document.removeEventListener("keydown", keys, true);
    document.removeEventListener("visibilitychange", vis);
    wrap.remove(); open = null;
    if (before?.isConnected) before.focus?.();
  };
  const go = (o) => openRecap(o.month || "", { year: o.year || 0, auto });
  list.push(summary(r, { auto, close, again: () => show(0), last: r.year ? r.year >= thisYear : r.month >= now.slice(0, 7),
    shift: (n) => {
      if (r.year) return go({ year: r.year + n });
      const [y, m] = r.month.split("-").map(Number), d = new Date(y, m - 1 + n, 1);
      return go({ month: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}` });
    },
    swap: () => go(r.year ? { month: r.year === thisYear ? now.slice(0, 7) : `${r.year}-12` } : { year: Number(r.month.slice(0, 4)) }),
    mute: async () => {
      try { await api("PATCH", "/api/settings", { recap_popup: false }); } catch { return; }
      S.settings.recap_popup = false;
      close();
      toast("Combinado", "No fim do mês ela fica no alto do Progresso. Para voltar: Configurações › Notificações.", { ms: 3500, kind: "ok" });
    } }));

  const bars = h("div", { class: "rw-prog", "aria-hidden": "true" }, list.map(() => h("i", {}, h("b"))));
  const stage = h("div", { class: "rw-stage", "aria-live": "polite" });
  const pause = h("button", { type: "button", class: "rw-ic", title: "Pausar (espaço)", "aria-label": "Pausar", onclick: () => hold(!paused) }, "⏸");
  const sound = h("button", { type: "button", class: "rw-ic", onclick: () => music(!tune.on) });
  // fala do botão: aberta sozinha começa muda (pode ter gente por perto) e ele convida a ligar
  function soundLook() {
    const on = !!tune?.on, ask = auto && !on && i <= 0;
    sound.textContent = on ? "🔊" : ask ? "🎵 Ligar música" : "🔇";
    sound.classList.toggle("txt", ask);
    sound.title = on ? "Desligar a música (M)" : "Ligar a música (M)";
    sound.setAttribute("aria-label", sound.title);
    wrap.classList.toggle("music", on && !paused);
  }
  async function music(on, save = true) {
    if (save) localStorage.setItem("track.recap.mute", on ? "" : "1");
    if (on) { tune.mood(list[Math.max(0, i)][2]?.mood ?? 0); const p = tune.start(); soundLook(); await p; if (paused) tune?.hold(true); } else tune.stop();
    if (wrap.isConnected) soundLook();
  }
  const wrap = h("div", { class: "rw" + (still() ? " calm" : ""), role: "dialog", "aria-modal": "true", "aria-label": "Retrospectiva", tabindex: "-1" },
    h("div", { class: "rw-shapes", "aria-hidden": "true" }, h("i"), h("i"), h("i")), bars,
    h("button", { type: "button", class: "rw-side l", "aria-label": "Tela anterior", onclick: () => show(i - 1) }),
    h("button", { type: "button", class: "rw-side r", "aria-label": "Próxima tela", onclick: () => show(i + 1) }),
    h("div", { class: "rw-float", "aria-hidden": "true" }), stage,
    h("div", { class: "rw-ctl" }, sound, pause, h("button", { type: "button", class: "rw-ic", title: "Fechar (Esc)", "aria-label": "Fechar", onclick: close }, "✕")));

  const run = (ms) => {
    clearTimeout(timer);
    since = performance.now(); left = ms;
    if (i < list.length - 1) timer = setTimeout(() => show(i + 1), ms);
  };
  function hold(on) {
    if (on === paused) return;
    paused = on;
    wrap.classList.toggle("paused", on);
    pause.textContent = on ? "▶" : "⏸";
    pause.setAttribute("aria-label", on ? "Continuar" : "Pausar");
    tune?.hold(on);
    soundLook();
    if (on) { clearTimeout(timer); left = Math.max(400, left - (performance.now() - since)); } else run(left);
  }
  function show(n) {
    if (n < 0 || n >= list.length || !wrap.isConnected) return;
    i = n;
    const [tone, kids, fx = {}] = list[n], [bg, shape, hi] = TONE[tone], end = n === list.length - 1;
    wrap.style.setProperty("--bg", bg); wrap.style.setProperty("--sh", shape); wrap.style.setProperty("--hi", hi);
    wrap.classList.toggle("dark", DARK_TEXT.has(tone));
    wrap.classList.toggle("end", end);
    wrap.dataset.n = String(n % 4);
    const page = h("div", { class: "rw-page" }, kids);
    stage.replaceChildren(page);
    [...bars.children].forEach((b, k) => { b.className = k < n || (k === n && end) ? "full" : ""; });
    if (!end) { void bars.offsetWidth; bars.children[n].className = "on"; }
    page.querySelectorAll("[data-n]").forEach(roll);
    pause.hidden = end;
    tune?.mood(end ? 1 : fx.mood ?? 2);
    if (n) tune?.ding(n);
    soundLook();
    floats(fx.float);
    if (fx.party && !still() && !document.hidden) setTimeout(() => { if (i === n && wrap.isConnected) confetti(innerWidth / 2, innerHeight * .45, 110); }, 900);
    if (paused) left = SHOW_MS; else run(SHOW_MS);
    if (end) page.querySelector(".rw-b.main")?.focus({ preventScroll: true });
  }
  // emojis da tela subindo devagar no fundo
  function floats(set) {
    const box = wrap.querySelector(".rw-float"), all = set ? [...new Intl.Segmenter("pt", { granularity: "grapheme" }).segment(set)].map((x) => x.segment) : [];
    box.replaceChildren(...(all.length && !still() ? Array.from({ length: 7 }, (_, k) => h("i", { style: { left: `${[6, 88, 20, 74, 95, 13, 81][k]}%`, "--s": `${26 + (k * 17) % 30}px`, "--t": `${8 + (k * 5) % 6}s`, "--w": `${k * 1.1}s` } }, all[k % all.length])) : []));
  }
  // o número sobe até o valor
  function roll(el) {
    const to = Number(el.dataset.n), t0 = performance.now();
    if (still() || to < 2) { el.firstChild.nodeValue = String(to); return; }
    const step = (t) => {
      const k = Math.max(0, Math.min(1, (t - t0) / 1100));
      el.firstChild.nodeValue = String(Math.round(to * (1 - (1 - k) ** 3)));
      if (k < 1 && el.isConnected) requestAnimationFrame(step); else el.classList.add("pop");
    };
    el.firstChild.nodeValue = "0";
    requestAnimationFrame(step);
  }
  function keys(e) {
    e.stopPropagation();
    if (e.key === "Tab") { // o foco não sai da retrospectiva
      const f = [...wrap.querySelectorAll("button:not([disabled]):not([hidden])")], k = f.indexOf(document.activeElement);
      if (e.shiftKey ? k <= 0 : k === f.length - 1) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); }
      return;
    }
    const on = document.activeElement?.closest?.(".rw button");
    const f = { Escape: close, ArrowRight: () => show(i + 1), ArrowLeft: () => show(i - 1), " ": on ? null : () => hold(!paused), m: () => music(!tune.on), M: () => music(!tune.on) }[e.key];
    if (f) { e.preventDefault(); f(); }
  }
  function vis() { if (document.hidden) hold(true); }
  document.addEventListener("keydown", keys, true);
  document.addEventListener("visibilitychange", vis);
  document.body.append(wrap);
  open = close;
  wrap.focus();
  show(0);
  // aberta pela pessoa: com música, a não ser que ela já tenha desligado
  if (tune.on) soundLook(); else if (playing || (!auto && !isLite() && !localStorage.getItem("track.recap.mute"))) music(true, false);
}

/** No último dia útil do mês (ou na abertura seguinte): abre uma vez, se não houver outra janela aberta. */
export async function recapTime() {
  if (document.hidden || open || Date.now() < (S.quietUntil || 0)) return;
  const { month } = await api("GET", "/api/recap/due").catch(() => ({}));
  if (!month || open) return;
  // escrevendo ou com outra janela aberta: não interrompe, tenta de novo em 10 s
  const el = document.activeElement, typing = el?.isContentEditable || (el?.matches?.("input, textarea") && el.value);
  if (typing || !$("#modal").hidden || document.querySelector(".set-wrap")) {
    clearTimeout(again);
    again = setTimeout(recapTime, 10e3);
    return;
  }
  await api("POST", "/api/recap/seen", { month }).catch(() => {});
  openRecap(month, { auto: true });
}
