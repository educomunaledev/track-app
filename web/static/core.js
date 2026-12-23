// Track · núcleo: chamadas à API, estado, utilidades, avisos e comemorações.
import { mascot, petReact, setPetAnim, setPetStyle, wideScene, petAnim, isLite } from "./mascot.js";
import { UNDER_FEET, riseOf, spanOf } from "./dogline.js";
import { setMood } from "./petlife.js";
import { myMood } from "./petmood.js";
export { petAnim };

export const S = {
  columns: [], tasks: [], tags: [], settings: {}, progress: null, today: "",
  view: "board", search: "", tagFilter: null, version: "",
  agendaFilter: localStorage.getItem("track.agenda") || "all", whenFilter: "all",
};

const cleanPath = (p) => p.split("?")[0].replace(/\/[0-9a-f]*\d[0-9a-f]*(?=\/|$)/gi, "/…"); // sem números nem o que foi digitado
export async function api(method, path, body) {
  const opt = { method, headers: {} };
  if (body !== undefined) {
    opt.headers["Content-Type"] = "application/json";
    opt.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(path, opt);
  } catch (e) {
    if (S.isDown?.()) toast("O Track está fora do ar", "Nada novo é salvo agora. Copie o que escreveu (TRK-701)", { kind: "bad", where: `${method} ${cleanPath(path)}` });
    else S.lost?.(`${method} ${cleanPath(path)}`); // confere e abre a janela "saiu do ar" (offline.js)
    e.told = true;
    throw e;
  }
  const isJson = (res.headers.get("content-type") || "").includes("json");
  const data = isJson ? await res.json() : await res.text();
  if (!res.ok) {
    const msg = (data && data.detail) || `Erro ${res.status}`;
    toast("Não deu certo", typeof msg === "string" ? msg : JSON.stringify(msg), { kind: "bad", where: data?.where || `${method} ${cleanPath(path)} · ${res.status}` });
    throw Object.assign(new Error(msg), { told: true, where: data?.where });
  }
  return data;
}

// ------------------------------------------------------------ DOM
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style" && typeof v === "object") {
      for (const [sk, sv] of Object.entries(v)) {
        if (sk.startsWith("--")) el.style.setProperty(sk, sv);
        else el.style[sk] = sv;
      }
    }
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "html") el.innerHTML = v;
    else if (k in el && typeof v !== "string") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export const $ = (sel, root = document) => root.querySelector(sel);

// ------------------------------------------------------------ datas
const DOW = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto",
  "setembro", "outubro", "novembro", "dezembro"];
export { DOW, MONTHS };

export function iso(d) {
  const z = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}
export function parseISO(s) {
  const [y, m, d] = s.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
}
export function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
export function todayISO() { return iso(new Date()); }

export function dayDiff(s) {
  return Math.round((parseISO(s) - parseISO(todayISO())) / 86400000);
}

export function fmtDate(s, withTime) {
  if (!s) return "";
  const diff = dayDiff(s);
  let label;
  if (diff === 0) label = "Hoje";
  else if (diff === 1) label = "Amanhã";
  else if (diff === -1) label = "Ontem";
  else if (diff > 1 && diff < 7) label = DOW[parseISO(s).getDay()];
  else {
    const d = parseISO(s);
    label = `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
    if (d.getFullYear() !== new Date().getFullYear()) label += `/${String(d.getFullYear()).slice(2)}`;
  }
  return withTime ? `${label} ${withTime}` : label;
}

export function dueBadge(t) {
  if (!t.due_date) return null;
  const diff = dayDiff(t.due_date);
  let cls = "due";
  if (!t.completed_at) {
    if (diff < 0) cls += " late";
    else if (diff === 0) cls += " today";
    else if (diff <= 2) cls += " soon";
  }
  return h("span", { class: cls, title: `Prazo: ${fmtFull(t.due_date)}${t.due_time ? " às " + t.due_time : ""}` },
    icon(!t.completed_at && diff < 0 ? "alert" : "clock", 12), fmtDate(t.due_date, t.due_time));
}

export const PRIO = ["Baixa", "Normal", "Alta"];
export const AGENDA = { me: "Minha", area: "Área" };

// quanto da demanda já foi feito (0 a 1): concluída = 1; aberta = parte do checklist marcada; sem checklist = 0
export function taskPart(t) {
  if (t.completed_at) return 1;
  const items = t.checklist || [];
  return items.length ? items.filter((i) => i.done).length / items.length : 0;
}

// XP: o programa decide (mesma conta do gamification.py; aqui só para mostrar)
export function xpFor(t) {
  let xp = 15 + [0, 10, 20][t.priority || 0];
  if (t.due_date && todayISO() <= t.due_date) xp += 10;
  xp += Math.min(15, 3 * (t.checklist?.length || 0));
  if (t.waiting_since) xp += 5;
  return xp;
}

export function colById(id) { return S.columns.find((c) => c.id === id); }
export function isDone(t) { return !!t.completed_at; }

export function tagChip(tag, onRemove) {
  return h("span", { class: "chip", style: { color: tag.color, background: tag.color + "22" } },
    "#" + tag.name,
    onRemove ? h("button", { class: "x", title: "Tirar", "aria-label": `Tirar ${tag.name}`, onclick: (e) => { e.stopPropagation(); onRemove(); } }, icon("x", 11)) : null);
}

// ------------------------------------------------------------ avisos na tela
// Erro com código (TRK-000, errors.py): o aviso fica mais tempo e ganha "Copiar erro".
const CODE = /TRK-\d{3}/;
export function errorText({ code, title, text, where, at, n, version }) {
  const d = at ? new Date(at) : new Date(), p = (x) => String(x).padStart(2, "0");
  return [`⚠️ Erro no Track: ${code}`, text || title, `Versão ${version || S.version || "?"} · ${at ? "" : `tela ${S.view || "?"} · `}${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}${n > 1 ? ` · ${n} vezes` : ""}`,
    where ? `Detalhe: ${where}` : ""].filter(Boolean).join("\n");
}
export async function copyText(text, title = "Copiado", body = "") {
  try { await navigator.clipboard.writeText(text); } catch {
    const a = h("textarea", { style: { position: "fixed", opacity: "0" } });
    a.value = text;
    document.body.append(a); a.select(); document.execCommand("copy"); a.remove();
  }
  toast(`📋 ${title}`, body, { ms: 2500, kind: "ok" });
}
// 2 ou mais avisos: "× Fechar todos" em cima deles (cada um continua com o seu ×); não troca de tela
function closeAllBtn() {
  const box = $("#toasts");
  if (!box) return;
  const many = box.querySelectorAll(".toast:not(.going)").length > 1;
  let b = box.querySelector(".toasts-all");
  if (!many) { b?.remove(); return; }
  if (!b) {
    b = h("button", { type: "button", class: "toasts-all", title: "Fechar todos os avisos",
      onclick: () => box.querySelectorAll(".toast .toast-x").forEach((x) => x.click()) }, "× Fechar todos");
    box.prepend(b);
  }
}

export function toast(title, body, opt = {}) {
  const code = String(body || "").match(CODE)?.[0];
  if (code) {
    // quem chamou às vezes avisa de novo o que o api() já mostrou
    if (document.querySelector(`#toasts [data-code="${code}"]`)) return () => {};
    const copy = ["📋 Copiar erro", () => copyText(errorText({ code, text: `${title}: ${body}`, where: opt.where }), "Erro copiado", "Cole na mensagem para quem cuida do Track.")];
    opt = { ...opt, ms: Math.max(opt.ms || 0, 15000), actions: [...(opt.actions || []), copy] };
  }
  const box = h("div", { class: "toast " + (opt.kind || ""), role: "status" },
    h("b", {}, title), body ? h("div", { class: "muted" }, code ? String(body).split(/(\(?TRK-\d{3}\)?)/).map((x) => (CODE.test(x) ? h("span", { style: { whiteSpace: "nowrap" } }, x) : x)) : body) : null);
  if (code) box.dataset.code = code;
  // a ação pode devolver outra lista de botões (ex.: Adiar → 5 min, 10 min…): troca no lugar e não fecha
  const draw = (list) => h("div", { class: "acts" }, list.map(([label, fn, primary]) =>
    h("button", { class: "btn small" + (primary ? " primary" : ""), onclick: (e) => {
      const next = fn();
      if (Array.isArray(next)) { const row = draw(next); e.currentTarget.parentElement.replaceWith(row); row.querySelector("button")?.focus(); } else close();
    } }, label)));
  if (opt.actions?.length) box.append(draw(opt.actions));
  const close = () => { box.style.opacity = "0"; setTimeout(() => { box.remove(); closeAllBtn(); }, 200); };
  box.addEventListener("dblclick", () => { close(); opt.onDismiss?.(); });
  // todo aviso fecha no ×, mesmo o que só tem um botão azul
  box.prepend(h("button", { type: "button", class: "toast-x", title: "Fechar", "aria-label": "Fechar o aviso",
    onclick: () => { box.classList.add("going"); close(); opt.onDismiss?.(); } }, "×"));
  $("#toasts").append(box);
  closeAllBtn();
  const wait = opt.sticky ? 0 : (opt.ms || (opt.actions ? 15000 : 4500));
  if (wait) setTimeout(close, wait);
  return close;
}

// opções de "Adiar" um lembrete (aviso, ficha); no canto da tela é a mesma lista em aviso.py
export const SNOOZE = [["5 minutos", 5], ["10 minutos", 10], ["1 hora", 60], ["Amanhã", "tomorrow"], ["Sem hora", "none"]];
export const snoozeText = (m) => m === "none" ? "Sem hora: não aviso mais. O cartão fica com 🔕 até você marcar outro lembrete."
  : m === "tomorrow" ? "Lembro amanhã, na hora do resumo do dia." : `Lembro em ${m >= 60 ? `${m / 60} h` : `${m} minutos`}.`;

// ------------------------------------------------------------ som (sem arquivos: WebAudio)
let audio;
export function chime(kind = "done") {
  if (!S.settings.sound) return;
  try {
    audio = audio || new AudioContext();
    const notes = kind === "level" ? [523, 659, 784, 1047] : kind === "ach" ? [784, 988, 1175] : [659, 988];
    notes.forEach((f, i) => {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = "triangle"; o.frequency.value = f;
      const t = audio.currentTime + i * 0.09;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.connect(g).connect(audio.destination);
      o.start(t); o.stop(t + 0.4);
    });
  } catch { /* sem som */ }
}

// ------------------------------------------------------------ confete (canvas próprio)
export function confetti(x = innerWidth / 2, y = innerHeight / 2, amount = 90) {
  if (!S.settings.confetti || isLite() || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const cv = $("#confetti"), ctx = cv.getContext("2d");
  // a tela de confete só existe enquanto ele cai: parada por cima de tudo, a janela piscava ao concluir
  cv.hidden = false;
  clearTimeout(confetti.off);
  confetti.off = setTimeout(() => { cv.hidden = true; }, 4000); // janela escondida para o desenho no meio: some igual
  if (cv.width !== innerWidth || cv.height !== innerHeight) { cv.width = innerWidth; cv.height = innerHeight; }
  const colors = ["#7c8cff", "#a55eea", "#26de81", "#feca57", "#ff6b6b", "#45aaf2", "#fd79a8"];
  const parts = Array.from({ length: amount }, () => ({
    x, y, vx: (Math.random() - 0.5) * 14, vy: -Math.random() * 13 - 4,
    s: Math.random() * 6 + 4, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
    c: colors[(Math.random() * colors.length) | 0], life: 0,
  }));
  let frame = 0;
  (function tick() {
    ctx.clearRect(0, 0, cv.width, cv.height);
    let alive = 0;
    for (const p of parts) {
      p.life++; p.vy += 0.38; p.vx *= 0.985; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      if (p.y < cv.height + 20) alive++;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
      ctx.globalAlpha = Math.max(0, 1 - p.life / 130);
      ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
      ctx.restore();
    }
    if (alive && ++frame < 160) requestAnimationFrame(tick);
    else { ctx.clearRect(0, 0, cv.width, cv.height); cv.hidden = true; }
  })();
}

let lastPointer = { x: innerWidth / 2, y: innerHeight / 2 };
addEventListener("pointerdown", (e) => { lastPointer = { x: e.clientX, y: e.clientY }; }, true);

export function celebrate(reward) {
  if (!reward) return;
  const { x, y } = lastPointer;
  confetti(x, y, reward.level_up ? 160 : 70);
  chime(reward.level_up ? "level" : "done");
  const f = h("div", { class: "xp-float", style: { left: x - 20 + "px", top: y - 30 + "px" } },
    `+${reward.xp} XP`, reward.coins ? h("small", {}, ` +${reward.coins} 🦴`) : null);
  document.body.append(f); setTimeout(() => f.remove(), 1300);
  if (reward.on_time && gameTells()) toast("⏰ Entregue no prazo", `+${reward.xp} XP, com bônus de pontualidade`, { kind: "ok", ms: 3000 });
  if (reward.level_up) {
    localStorage.setItem("track.pet.lvlday", todayISO());
    setTimeout(() => { confetti(innerWidth / 2, innerHeight / 3, 200); }, 300);
    if (gameTells()) toast(`🎉 Nível ${reward.level.level}!`, h("div", { class: "lvl-up" }, mascot(reward.level.level, 72),
      h("span", {}, `Agora você é "${reward.level.title}". Seu mascote evoluiu!`)), { kind: "gold", ms: 9000 });
  }
  gameToasts(reward, 600);
  if (petAsleep()) localStorage.removeItem("track.pet.sleep"); // voltou a trabalhar: ele acorda
  if (reward.level) S.progress = { ...(S.progress || {}), level: reward.level, streak: reward.streak };
  renderLevel();
  petReact(reward.level_up ? "proud" : "happy");
}

// conquistas e desafios novos (de concluir, comprar, exportar, fechar o dia…)
export const gameTells = () => S.settings.notify_game !== false && !S.settings.notify_off;
export function gameToasts(reward, delay = 0) {
  if (!reward) return;
  const list = !gameTells() ? [] : [
    ...(reward.gifts || []).map((g) => [`${g.icon} ${g.name}`, `${g.desc} · +${g.coins} 🦴`]),
    ...(reward.achievements || []).map((a) => [`${a.icon || "🏆"} Conquista: ${a.name}`, `${a.desc}${a.coins ? ` · +${a.coins} 🦴` : ""}`]),
    ...(reward.missions || []).map((m) => [`${m.icon} Missão do dia: ${m.name}`, `${m.desc} · +${m.coins} 🦴`]),
    ...(reward.challenges || []).map((c) => [`${c.icon} Desafio ${c.kind === "week" ? "da semana" : "do mês"}: ${c.name}`,
      `${c.desc} · +${c.coins} 🦴${c.times > 1 ? ` · ${c.times}ª vez` : ""}`]),
  ];
  list.forEach(([t, d], i) => setTimeout(() => { chime("ach"); toast(t, d, { kind: "gold", ms: 8000 }); }, delay + i * 700));
  if (typeof reward.wallet === "number") { S.progress = { ...(S.progress || {}), wallet: reward.wallet }; renderLevel(); }
}

// ele/ela conforme o gênero do cachorro ("" = não disse: fica no masculino, como sempre foi)
export const gen = (pet, m, f) => (pet?.gender === "f" ? f : m);

// humor do cachorro, pelo dia de trabalho (sem castigo). `kind` é a classe do desenho (petlife.js e styles.css):
// sad = 3+ atrasadas e nada feito · m-fire = 3+ entregas hoje · m-pride = subiu de nível ou fechou tudo de hoje
// m-anx = prazo de hoje aberto à tarde · m-miss = voltou depois de dias fora · glad = em dia · m-sleepy = noite
export function petMood(now = new Date()) {
  const today = todayISO(), hour = now.getHours();
  const tasks = S.tasks || [], pet = S.progress?.pet, many = otherDogs(pet).length > 0;
  const g = (m, f, p) => (many ? p : gen(pet, m, f));
  const open = tasks.filter((t) => !t.completed_at);
  const done = tasks.filter((t) => t.completed_at?.startsWith(today)).length;
  const late = open.filter((t) => t.due_date && t.due_date < today).length;
  const due = open.filter((t) => t.due_date === today).length;
  const left = open.filter((t) => (t.plan_date && t.plan_date <= today) || (t.due_date && t.due_date <= today)).length;
  const is = (kind, text) => ({ kind, late, done, due, text });
  if (late >= 3 && !done) return is("sad", `Tem ${late} atrasadas… ${g("ele fica cabisbaixo", "ela fica cabisbaixa", "eles ficam cabisbaixos")}, mas uma já anima.`);
  if (done >= 3) return is("m-fire", `${done} entregas hoje: ${g("ele está pegando fogo", "ela está pegando fogo", "eles estão pegando fogo")}! 🔥`);
  if (localStorage.getItem("track.pet.lvlday") === today || (done && !left)) return is("m-pride", `Tudo de hoje pronto: ${g("ele está orgulhoso", "ela está orgulhosa", "eles estão orgulhosos")} de você.`);
  if (due && hour >= 14) return is("m-anx", `${due === 1 ? "Um prazo de hoje ainda aberto" : `${due} prazos de hoje ainda abertos`}: ${g("ele está ansioso", "ela está ansiosa", "eles estão ansiosos")}.`);
  if (!done && localStorage.getItem("track.pet.missed") === today) return is("m-miss", `${g("Ele estava", "Ela estava", "Eles estavam")} com saudade de você!`);
  if (done && !late) return is("glad", `Em dia: ${g("ele está animado", "ela está animada", "eles estão animados")}!`);
  if (hour >= 19) return is("m-sleepy", `Já é noite: ${g("ele está", "ela está", "eles estão")} com sono.`);
  return is("", "");
}

// vários cachorros: pet.dogs traz todos; o escolhido é o dos campos de sempre (pet.name, pet.breed…)
export const petState = (p) => Object.fromEntries(["name", "look", "outfit", "anim", "breed", "color", "extra", "gender", "dog", "dogs"].map((k) => [k, p[k]]));
export const otherDogs = (pet) => (pet?.dogs || []).filter((d) => d.id !== pet.dog);
export const petNames = (pet) => {
  const l = [pet, ...otherDogs(pet)].map((d) => d?.name).filter(Boolean);
  return l.length < 2 ? l[0] || "" : `${l.slice(0, -1).join(", ")} e ${l[l.length - 1]}`;
};
// um cachorro qualquer (não o escolhido), sem cenário
export const dogMascot = (d, level, size, cls = "", opts = {}) => mascot(level, size, cls, { outfit: { ...d.outfit, bg: "none" }, look: d.look,
  breed: d.breed || "vira", color: d.color || "", extra: d.extra || {}, gender: d.gender || "", ...opts });

// todos os cachorros juntos, sem um tampar o outro: lado a lado; sem cenário, 3 e 4 vão em duas fileiras (a de trás mais no alto). A escala
// é a mesma para todos (a raça grande continua maior) e sai da largura de verdade de cada um (`spanOf`).
// `wide` = mais largo, com o cenário, quando há espaço. Com um só, é o mascote de sempre, no cenário dele.
export const petList = (pet) => [pet || {}, ...(Array.isArray(pet?.others) ? pet.others : otherDogs(pet))].filter((d) => d && typeof d === "object").slice(0, 4);
export function dogPack(pet, level, size, { wide = false, cls = "", live = false } = {}) {
  const list = petList(pet);
  if (list.length < 2) return mascot(level, size, cls, { outfit: pet?.outfit || {}, look: pet?.look || 0, breed: pet?.breed || "vira", color: pet?.color || "", extra: pet?.extra || {}, gender: pet?.gender || "", live });
  const n = list.length, w = Math.round(size * (wide ? 1.3 : 1)), side = size * (wide ? 0.07 : 0.05), gap = 0.04;
  const rows = wide || n === 2 ? [list] : n === 3 ? [list.slice(1), [list[0]]] : [list.slice(2), list.slice(0, 2)]; // a última fileira fica na frente
  const long = (row) => row.reduce((m, d) => m + spanOf(d.breed) + gap, -gap);
  // sem cenário não há chão: o grupo fica no meio do retrato e cresce até caber 
  const high = Math.max(...list.map((d) => riseOf(d.breed))), deck = high * (1 + (rows.length - 1) * 0.9);
  const s = Math.floor(Math.min(wide ? size * 0.94 : (size * 0.9) / deck, ...rows.map((r) => (w - side * 2) / long(r))));
  const el = h("span", { class: `dog-pack ${cls}${wide ? " scene" : ""}`, style: { width: `${w}px`, height: `${size}px` } });
  if (wide) el.innerHTML = wideScene(level, { outfit: pet.outfit, look: pet.look });
  rows.forEach((row, i) => {
    const back = rows.length > 1 && !i, free = w - side * 2 - long(row) * s, space = row.length > 1 ? Math.min(free / (row.length + 1), s * 0.2) : 0;
    let x = side + (free - space * (row.length - 1)) / 2;
    for (const d of row) {
      const m = dogMascot(d, level, s, "", { live }), wd = spanOf(d.breed) * s;
      m.dataset.dog = d.id || d.dog || "";
      if (d === list[0]) m.classList.add("lead"); // marca de travessura vai neste
      m.style.left = `${Math.round(x - (s - wd) / 2)}px`;
      m.style.bottom = `${Math.round(wide ? (size - s) * 0.2 + size * 0.04 : (size - deck * s) / 2 + (back ? high * 0.9 * s : 0) - UNDER_FEET * s)}px`;
      el.append(m);
      x += wd + gap * s + space;
    }
  });
  return el;
}

// o mascote da pessoa (com nome, visual e roupas); dorme depois do "Fechar o dia" até amanhã
export const petAsleep = () => localStorage.getItem("track.pet.sleep") === todayISO();
export function myPet(size = 54, cls = "", live = true) {
  const p = S.progress || {}, pet = p.pet || {};
  setPetAnim(pet.anim !== false);
  setPetStyle(pet); // raça e cor valem para todo mascote da tela (Progresso, aviso de nível)
  const el = dogPack(pet, p.level?.level || 1, size, { cls, live });
  if (live) (el.matches(".mascot") ? [el] : el.querySelectorAll(".mascot")).forEach((m) => setMood(m, myMood(m.dataset.dog || pet.dog)));
  return el;
}

export function renderLevel() {
  const p = S.progress;
  const card = $("#player");
  if (!p || !card) return;
  // primeira vez no dia: acorda e se espreguiça
  if (localStorage.getItem("track.pet.woke") !== todayISO() && !petAsleep()) {
    const was = localStorage.getItem("track.pet.woke"); // 4 dias ou mais sem abrir (fim de semana não conta): saudade
    if (was && parseISO(todayISO()) - parseISO(was) >= 4 * 864e5) localStorage.setItem("track.pet.missed", todayISO());
    localStorage.setItem("track.pet.woke", todayISO());
    setTimeout(() => petReact("stretch", card), 900);
  }
  const L = p.level;
  const pct = Math.round((L.into / L.needed) * 100);
  card.title = `${L.title} · ${L.xp} XP no total · faltam ${L.needed - L.into} XP para o nível ${L.level + 1}. Clique para ver o Progresso.`;
  card.setAttribute("role", "button");
  card.tabIndex = 0;
  card.onclick = () => S.actions?.go?.("progress");
  card.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); card.onclick(); } };
  // mesmo cachorro (sem redesenhar) se nada mudou nele: não corta a animação no meio
  const mood = petMood();
  const petKey = JSON.stringify([isLite(), L.level, p.pet, petAsleep(), mood.kind, petList(p.pet).map((d) => myMood(d.id || d.dog))]);
  const oldPup = card.dataset.petKey === petKey ? card.querySelector(".pl-pup > .mascot, .pl-pup > .dog-pack") : null;
  card.dataset.petKey = petKey;
  card.replaceChildren(
    h("div", { class: "pl-top" },
      h("button", { type: "button", class: "pl-pup", title: `${p.pet?.name || "Seu mascote"}: clique para abrir a casinha (loja e armário)${mood.text ? `\n${mood.text}` : ""}`,
        "aria-label": "Abrir a casinha do mascote",
        onclick: (e) => { e.stopPropagation(); petReact("tilt"); setTimeout(() => S.actions?.openPet?.(), 380); },
        onkeydown: (e) => e.stopPropagation() },
        oldPup || myPet(54),
        h("b", { class: "pl-lvl", title: `Nível ${L.level}` }, String(L.level))),
      // com nome: "Olivia" em destaque e o título embaixo ("Domador de Prazos")
      petNames(p.pet)
        ? h("div", { class: "pl-txt" }, h("b", { class: "pl-name", title: petNames(p.pet) }, petNames(p.pet)), h("span", { class: "pl-title" }, L.title), h("small", {}, `Nível ${L.level} · ${L.xp} XP`))
        : h("div", { class: "pl-txt" }, h("b", {}, L.title), h("small", {}, `Nível ${L.level} · ${L.xp} XP`))),
    h("div", { class: "bar" }, h("i", { style: { width: pct + "%" } })),
    h("div", { class: "pl-foot" },
      h("span", {}, `faltam ${L.needed - L.into} XP`),
      h("span", { class: "pl-coins", title: "Ossinhos: a moeda da loja do mascote" }, `🦴 ${p.wallet ?? 0}`),
      h("span", { class: "pl-streak" + (p.streak >= 3 ? " hot" : ""), title: "Dias seguidos concluindo tarefas" },
        `🔥 ${p.streak} ${p.streak === 1 ? "dia" : "dias"}`)));
}

// ------------------------------------------------------------ modal
// status da tarefa (a coluna diz QUANDO, o status diz COMO ESTÁ). Ids iguais aos de store.STATUSES.
// ------------------------------------------------------------ links escritos no texto
const URL_RE = /(?:https?:\/\/|www\.)[^\s<>"“”]+/gi;
/** Endereços de um texto: [{ i, text, url }]. Ponto, vírgula ou parêntese do fim ficam de fora. */
export function findLinks(text) {
  return [...String(text || "").matchAll(URL_RE)].map((m) => {
    let s = m[0].replace(/[.,;:!?'’*\]}]+$/, "");
    while (s.endsWith(")") && s.split("(").length < s.split(")").length) s = s.slice(0, -1).replace(/[.,;:!?]+$/, "");
    return { i: m.index, text: s, url: /^www\./i.test(s) ? `https://${s}` : s };
  }).filter((x) => /^https?:\/\/[^\s/]+\.?[^\s]*$/i.test(x.url) && x.url.length > 10);
}
export const openLink = (url) => api("POST", "/api/open-link", { url }).catch(() => {}); // o api() já avisou
/** Para campo de texto puro (ficha, lembrete): os links dele, clicáveis. Chame fill(texto) ao mudar. */
export function linkBar() {
  const el = h("div", { class: "link-bar", hidden: true });
  let last = null;
  el.fill = (text) => {
    const urls = [...new Map(findLinks(text).map((x) => [x.url, x])).values()].slice(0, 6);
    const key = urls.map((x) => x.url).join(" ");
    if (key === last) return;
    last = key;
    el.hidden = !urls.length;
    el.replaceChildren(...urls.map((x) => h("button", { type: "button", class: "link-b", title: `Abrir ${x.url}`, onclick: (e) => { e.stopPropagation(); openLink(x.url); } },
      "🔗 ", h("span", {}, x.text.replace(/^https?:\/\/(www\.)?/i, "")))));
  };
  return el;
}

export const STATUS = { todo: "A fazer", doing: "Em andamento", waiting: "Aguardando", finishing: "Finalizando" };
export const statusDot = (s) => h("i", { class: `st-dot ${s}`, "aria-hidden": "true" });
// "hoje", "há 1 dia", "há 4 dias"
export function sinceTxt(d) {
  if (!d) return "";  // colega com versão antiga não manda a data
  const n = Math.max(0, -dayDiff(d));
  return n === 0 ? "desde hoje" : `há ${n} ${n === 1 ? "dia" : "dias"}`;
}

// onCancel = fechou por Esc ou clicando fora (ex.: voltar para a ficha que estava embaixo)
export function modal(title, body, buttons = [], onCancel = null) {
  const m = $("#modal");
  const close = () => { m.hidden = true; m.replaceChildren(); document.removeEventListener("keydown", esc); };
  const esc = (e) => { if (e.key === "Escape") { close(); onCancel?.(); } };
  document.addEventListener("keydown", esc);
  const foot = h("div", { class: "modal-foot" }, buttons.map(([label, fn, cls]) =>
    h("button", { class: "btn " + (cls || ""), onclick: async (e) => {
      const b = e.currentTarget, res = fn?.();
      const slow = setTimeout(() => { b.disabled = true; b.classList.add("wait"); }, 150);  // gravando na rede: mostra que está indo
      let ok;
      try { ok = await res; } finally { clearTimeout(slow); b.disabled = false; b.classList.remove("wait"); }
      if (ok !== false) close();
    } }, label)));
  const box = h("div", { class: "modal-box", role: "dialog", "aria-modal": "true" },
    h("h2", {}, title), h("div", { class: "modal-body" }, body), foot);
  m.replaceChildren(box);
  m.hidden = false;
  m.onclick = (e) => { if (e.target === m) { close(); onCancel?.(); } };
  setTimeout(() => box.querySelector("input, select, textarea, button")?.focus(), 30);
  return close;
}

export function confirmBox(title, text, okLabel = "Confirmar", danger = false) {
  return new Promise((resolve) => {
    let answered = false;
    modal(title, h("p", { style: { margin: 0 } }, text), [
      ["Cancelar", () => { answered = true; resolve(false); }, "ghost"],
      [okLabel, () => { answered = true; resolve(true); }, danger ? "danger" : "primary"],
    ]);
    const obs = new MutationObserver(() => { if ($("#modal").hidden) { obs.disconnect(); if (!answered) resolve(false); } });
    obs.observe($("#modal"), { attributes: true });
  });
}

// exclusão sem volta: o botão só liga depois de escrever a palavra
export function confirmTyped(title, text, word, okLabel) {
  return new Promise((resolve) => {
    const same = () => inp.value.trim().toUpperCase() === word;
    const inp = h("input", { type: "text", autocomplete: "off", spellcheck: "false", "aria-label": `Escreva ${word} para confirmar`,
      oninput: () => { ok.disabled = !same(); },
      onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); if (same()) ok.click(); } } });
    const m = $("#modal");
    let answer = false;
    modal(title, h("div", { class: "cf-typed" }, h("p", {}, text), h("label", {}, h("span", {}, "Para confirmar, escreva ", h("b", {}, word), ":"), inp)), [
      ["Cancelar", () => {}, "ghost"],
      [okLabel, () => (same() ? void (answer = true) : false), "danger"],
    ]);
    const ok = m.querySelector(".modal-foot .btn.danger");
    ok.disabled = true;
    const obs = new MutationObserver(() => { if (m.hidden) { obs.disconnect(); resolve(answer); } });
    obs.observe(m, { attributes: true });
  });
}

export const PALETTE = ["#ff6b6b", "#ff9f43", "#feca57", "#26de81", "#2bcbba", "#45aaf2", "#7c8cff", "#a55eea", "#fd79a8", "#8b93a7"];

export function swatches(current, onPick) {
  const wrap = h("div", { class: "swatches" });
  const draw = (cur) => wrap.replaceChildren(...PALETTE.map((c) =>
    h("button", { type: "button", class: c === cur ? "on" : "", style: { "--c": c }, title: c,
      onclick: () => { onPick(c); draw(c); } })));
  draw(current);
  return wrap;
}


// ------------------------------------------------------------ ícones (traço simples, sem emoji)
const PATHS = {
  board: "M4 5h5v14H4zM10 5h5v9h-5zM16 5h4v6h-4z",
  calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  trophy: "M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8",
  gear: "M4 6h9M17 6h3M15 4v4M4 12h3M11 12h9M9 10v4M4 18h11M19 18h1M17 16v4",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  plus: "M12 5v14M5 12h14",
  check: "M5 12l5 5 9-10",
  clock: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2",
  alert: "M12 4l9 16H3zM12 10v4M12 17v.5",
  flag: "M6 21V4M6 4h11l-2 4 2 4H6",
  refresh: "M20 11a8 8 0 1 0-2.3 6.3M20 5v6h-6",
  repeat: "M17 2l3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4",
  user: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21a8 8 0 0 1 16 0",
  users: "M9 5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM2 20a7 7 0 0 1 14 0M16 5.5a3 3 0 0 1 0 6M18 14a6 6 0 0 1 4 6",
  wait: "M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9",
  note: "M5 4h10l4 4v12H5zM14 4v5h5M8 13h8M8 17h5",
  bell: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
  copy: "M8 8h12v12H8zM4 16V4h12",
  archive: "M3 5h18v4H3zM5 9v11h14V9M10 13h4",
  x: "M6 6l12 12M18 6L6 18",
  left: "M15 5l-7 7 7 7",
  right: "M9 5l7 7-7 7",
  flame: "M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-3 2-4 2-6 2 1 3 3 3 5 1-1 1-3 0-9z",
  radar: "M12 12m-8 0a8 8 0 1 0 16 0 8 8 0 1 0-16 0M12 12m-4 0a4 4 0 1 0 8 0 4 4 0 1 0-8 0M12 12l6-6",
  list: "M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1",
  grip: "M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01",
  resize: "M20 14l-6 6M20 8L8 20",
  upload: "M12 16V4M6 10l6-6 6 6M4 20h16",
  download: "M12 4v12M6 10l6 6 6-6M4 20h16",
  edit: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4",
  shrink: "M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7",
  expand: "M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7",
  dots: "M5 12h.01M12 12h.01M19 12h.01",
  down: "M6 9l6 6 6-6",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  open: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
  panel: "M4 5h16v14H4zM9 5v14",
};
export function icon(name, size = 16) {
  const s = h("span", { class: "ic", "aria-hidden": "true" });
  s.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${PATHS[name] || ""}"/></svg>`;
  return s;
}

// ------------------------------------------------------------ datas no formato brasileiro (dia/mês)
// O campo de data do Windows segue o idioma do PC (em inglês vira mês/dia): por isso campos próprios.
export function fmtFull(s) {
  if (!s) return "";
  const [y, m, d] = s.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

const WEEKDAY_WORDS = { dom: 0, domingo: 0, seg: 1, segunda: 1, ter: 2, terca: 2, "terça": 2, qua: 3, quarta: 3,
  qui: 4, quinta: 4, sex: 5, sexta: 5, sab: 6, "sáb": 6, sabado: 6, "sábado": 6 };

export function parseDateText(text) {
  const w = String(text || "").trim().toLowerCase().replace(/-feira$/, "");
  if (!w) return null;
  const today = parseISO(todayISO());
  if (["hoje", "hj"].includes(w)) return iso(today);
  if (["amanha", "amanhã"].includes(w)) return iso(addDays(today, 1));
  if (w in WEEKDAY_WORDS) {
    const ahead = ((WEEKDAY_WORDS[w] - today.getDay()) + 7) % 7 || 7;
    return iso(addDays(today, ahead));
  }
  let m = w.match(/^\+(\d{1,3})d?$/);
  if (m) return iso(addDays(today, Number(m[1])));
  m = w.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/);
  if (m) {
    const d = Number(m[1]), mo = Number(m[2]);
    let y = m[3] ? Number(m[3]) : today.getFullYear();
    if (y < 100) y += 2000;
    const out = new Date(y, mo - 1, d);
    if (out.getMonth() !== mo - 1 || out.getDate() !== d) return null;
    if (!m[3] && out < today) out.setFullYear(y + 1);
    return iso(out);
  }
  return null;
}

export function parseTimeText(text) {
  const w = String(text || "").trim().toLowerCase().replace(/\s/g, "");
  if (!w) return null;
  const m = w.match(/^(\d{1,2})(?:[:h](\d{2})?)?h?$/);
  if (!m) return undefined;
  const hh = Number(m[1]), mm = Number(m[2] || 0);
  if (hh > 23 || mm > 59) return undefined;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

let openPicker = null;
document.addEventListener("pointerdown", (e) => { if (openPicker && !openPicker.contains(e.target)) closePicker(); }, true);
export function closePicker() { openPicker?.remove(); openPicker = null; }
export function pickerOpen() { return !!openPicker; }

// Campo de data: aceita 09/12, 9/12/26, hoje, amanhã, sexta, +3; botão abre um calendário próprio.
export function dateField({ value = null, onChange, placeholder = "dd/mm/aaaa", label = "Data" } = {}) {
  let cur = value;
  const input = h("input", { type: "text", class: "date-in", placeholder, value: fmtFull(cur), "aria-label": label,
    title: "Ex.: 09/12, 9/12/26, hoje, amanhã, sexta, +3" });
  const set = (v, notify = true) => {
    cur = v; input.value = fmtFull(v); input.classList.remove("bad");
    if (notify) onChange?.(v);
  };
  const commit = () => {
    const txt = input.value.trim();
    if (!txt) { if (cur !== null) set(null); return; }
    const v = parseDateText(txt);
    if (v) { if (v !== cur) set(v); else input.value = fmtFull(v); }
    else input.classList.add("bad");
  };
  input.addEventListener("blur", commit);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } });
  const btn = h("button", { type: "button", class: "icon-btn", title: "Escolher no calendário", "aria-label": "Escolher no calendário" }, icon("calendar", 15));
  const wrap = h("span", { class: "date-field" }, input, btn);
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (openPicker && openPicker.dataset.owner === "1" && wrap.contains(openPicker)) { closePicker(); return; }
    closePicker();
    let month = cur ? parseISO(cur) : parseISO(todayISO());
    month = new Date(month.getFullYear(), month.getMonth(), 1);
    const pop = h("div", { class: "picker", role: "dialog", "aria-label": "Calendário" });
    pop.dataset.owner = "1";
    const draw = () => {
      const first = new Date(month.getFullYear(), month.getMonth(), 1);
      const start = addDays(first, -first.getDay()); // semana começa no domingo
      const days = [];
      for (let i = 0; i < 42; i++) {
        const d = addDays(start, i), k = iso(d);
        days.push(h("button", { type: "button", class: "pd" + (d.getMonth() !== month.getMonth() ? " other" : "") +
          (k === todayISO() ? " now" : "") + (k === cur ? " on" : ""), onclick: () => { set(k); closePicker(); } }, d.getDate()));
      }
      pop.replaceChildren(
        h("div", { class: "ph" },
          h("button", { type: "button", class: "icon-btn", "aria-label": "Mês anterior", onclick: () => { month = new Date(month.getFullYear(), month.getMonth() - 1, 1); draw(); } }, icon("left", 14)),
          h("b", {}, `${MONTHS[month.getMonth()]} ${month.getFullYear()}`),
          h("button", { type: "button", class: "icon-btn", "aria-label": "Próximo mês", onclick: () => { month = new Date(month.getFullYear(), month.getMonth() + 1, 1); draw(); } }, icon("right", 14))),
        h("div", { class: "pg" }, ["D", "S", "T", "Q", "Q", "S", "S"].map((l) => h("span", {}, l)), days),
        h("div", { class: "pf" },
          h("button", { type: "button", class: "btn small ghost", onclick: () => { set(todayISO()); closePicker(); } }, "Hoje"),
          h("button", { type: "button", class: "btn small ghost", onclick: () => { set(null); closePicker(); } }, "Limpar")));
    };
    draw();
    wrap.append(pop);
    openPicker = pop;
  });
  wrap.setValue = (v) => set(v, false);
  wrap.commit = commit; // confirma o que está digitado (antes de salvar por um botão ou ao fechar)
  wrap.input = input;
  return wrap;
}

// Campo de hora em 24 h (o do Windows pode virar AM/PM): aceita 14, 14h, 14:30, 9h30.
export function timeField({ value = null, onChange, label = "Hora" } = {}) {
  let cur = value;
  const input = h("input", { type: "text", class: "time-in", placeholder: "hh:mm", value: cur || "", "aria-label": label, title: "Ex.: 14h, 14:30, 9h30" });
  const commit = () => {
    const v = parseTimeText(input.value);
    if (v === undefined) { input.classList.add("bad"); return; }
    input.classList.remove("bad");
    input.value = v || "";
    if (v !== cur) { cur = v; onChange?.(v); }
  };
  input.addEventListener("blur", commit);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } });
  input.setValue = (v) => { cur = v; input.value = v || ""; input.classList.remove("bad"); };
  input.commit = commit;
  return input;
}

// Grupo de opções (um botão ligado por vez)
export function seg(options, value, onPick, label) {
  const wrap = h("div", { class: "seg", role: "group", "aria-label": label || null });
  const draw = (v) => wrap.replaceChildren(...options.map(([val, text, ic]) =>
    h("button", { type: "button", class: v === val ? "on" : "", "aria-pressed": String(v === val),
      onclick: () => { onPick(val); draw(val); } }, ic ? icon(ic, 14) : null, text)));
  draw(value);
  return wrap;
}

// Arraste de divisória (largura de coluna/lateral). Escuta na janela, não só no elemento: se a
// tela for redesenhada no meio do arraste (ex.: leitura do Outlook), a divisória antiga some e o
// "soltar" nunca chegava nela, deixando o cursor de redimensionar preso na página inteira.
export function splitDrag(sp, e, onMove, onEnd) {
  const x0 = e.clientX;
  try { sp.setPointerCapture(e.pointerId); } catch { /* sem captura: a janela ainda recebe */ }
  sp.classList.add("on"); document.body.classList.add("col-resizing");
  let done = false;
  const move = (ev) => onMove(ev.clientX - x0);
  const end = () => {
    if (done) return;
    done = true;
    removeEventListener("pointermove", move); removeEventListener("pointerup", end);
    removeEventListener("pointercancel", end); removeEventListener("blur", end);
    sp.removeEventListener("lostpointercapture", end);
    sp.classList.remove("on"); document.body.classList.remove("col-resizing");
    onEnd?.();
  };
  addEventListener("pointermove", move); addEventListener("pointerup", end);
  addEventListener("pointercancel", end); addEventListener("blur", end);
  sp.addEventListener("lostpointercapture", end);
}
