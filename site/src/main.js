import Lenis from "lenis";
import { makeScene } from "./scene.js";
import { chime, sound, woof } from "./bark.js";
import { S, add, changed, colOf, iso, levelOf, move, need, onChange, parse, pct, plus, today, undo } from "./tasks.js";
import { BARE, BREEDS, COLORS, LEVELS, mascot, mascotSVG, petPose, petReact } from "./pet/mascot.js";

// Endereços: trocar no build.py (LINKS)
const URLS = LINKS;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const el = (tag, cls = "", html = "") => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; return e; };
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches, clamp = (v) => Math.min(1, Math.max(0, v));
const say = (t) => { $("#live").textContent = t; };
const logo = (p) => { const C = 2 * Math.PI * 30; return `<svg viewBox="0 0 100 100" aria-hidden="true"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#7c8cff"/><stop offset="1" stop-color="#a55eea"/></linearGradient></defs><rect width="100" height="100" rx="26" fill="url(#lg)"/><circle cx="50" cy="50" r="30" fill="none" stroke="#c4bcff" stroke-width="8"/><circle class="arc" cx="50" cy="50" r="30" fill="none" stroke="#fecb57" stroke-width="8" stroke-linecap="round" stroke-dasharray="${p * C} ${C}" transform="rotate(-90 50 50)"/><path d="M37 51L46 60L64 41" stroke="#fff" stroke-width="9.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`; };
const setLogo = (n, p) => { if (!n.firstChild) n.innerHTML = logo(p); const v = `${(p * 188.5).toFixed(1)} 188.5`; if (n.dash !== v) $(".arc", n).setAttribute("stroke-dasharray", n.dash = v); };
const dayName = (d) => d === iso(today()) ? "Hoje" : d === iso(plus(1)) ? "Amanhã" : new Date(d + "T12:00").toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" }).replace(".", "");
let pop = 0;
// botão de som: um no quadro e outro no cachorro, sempre iguais
const sndTitle = () => sound.on ? "Silenciar os sons" : "Ligar os sons";
const sndBtn = (cls) => `<button type="button" class="snd ${cls}" aria-label="Sons do site" aria-pressed="${sound.on}" title="${sndTitle()}"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path class="on" d="M15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/><path class="off" d="m16 9.5 5 5m0-5-5 5"/></svg></button>`;
document.addEventListener("click", (e) => { const b = e.target.closest?.(".snd"); if (!b) return; sound.set(!sound.on); $$(".snd").forEach((x) => { x.setAttribute("aria-pressed", sound.on); x.title = sndTitle(); }); if (!sound.on) return; if (b.closest("#poses")) { if (!jumping) bark(1); } else chime(); });

// ------------------------------------------------ quadro
const COLS = [["today", "Hoje"], ["next", "Pendente"], ["radar", "Radar"], ["done", "Concluído"]];
const board = $("#board");
const cardHTML = (t) => `<button type="button" class="check" aria-label="${t.done ? "Reabrir" : "Concluir"}: ${esc(t.title)}"><svg viewBox="0 0 12 12"><path d="M2.5 6.3L5 8.7L9.6 3.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button><div class="t">${esc(t.title)}</div><div class="meta">${t.due ? `<span class="${colOf(t) === "today" ? "now" : ""}">${dayName(t.due)}${t.time ? " " + t.time : ""}</span>` : ""}${t.tags.map((x) => `<span class="tag">#${esc(x)}</span>`).join("")}${t.check ? `<span>${t.check} itens</span>` : ""}</div>`;
function drawBoard(focus) {
  const l = levelOf(S.xp), a = need(l), b = need(l + 1), p = pct();
  const open = S.tasks.filter((t) => colOf(t) === "today").length, dn = S.tasks.filter((t) => t.done).length;
  board.innerHTML = `<div class="b-top"><span class="day-logo"></span><div class="b-sum"><b>${p === 100 ? "Tudo feito hoje. Mandou bem!" : `${dn} de ${dn + open} para hoje`}</b><span>${p}% do dia</span></div><button type="button" class="undo" ${S.undo ? "" : "disabled"}>Desfazer</button>${sndBtn("b-snd")}<div class="b-xp"><b>Nível ${l}</b><span>${LEVELS[Math.min(9, l - 1)][0]}</span><i><u style="width:${(S.xp - a) / (b - a) * 100}%"></u></i><small>${S.xp - a} / ${b - a} XP</small></div></div><div class="cols"></div>`;
  setLogo($(".day-logo", board), p / 100); $(".undo", board).onclick = undo;
  for (const [id, name] of COLS) {
    const list = S.tasks.filter((t) => colOf(t) === id), c = el("div", "col", `<h3>${name}<span>${list.length}</span></h3><div class="list"></div>`); c.dataset.col = id; $(".cols", board).append(c);
    for (const t of list) { const k = el("article", `card${t.done ? " done" : ""}${t.prio === 2 ? " p2" : ""}`, cardHTML(t)); k.tabIndex = 0; k.dataset.id = t.id; k.setAttribute("aria-label", `${t.title}, em ${name}. Setas mudam de coluna, Enter conclui.`); $(".list", c).append(k); }
  }
  if (focus) $(`[data-id="${focus}"]`, board)?.focus({ preventScroll: true });
}
const find = (n) => S.tasks.find((t) => t.id === +n.dataset.id);
function drop(t, col, at, focus) {
  const l = levelOf(S.xp), got = move(t, col); drawBoard(focus ? t.id : 0);
  say(`${t.title}: ${COLS.find((c) => c[0] === col)[1]}${got ? `, mais ${got} XP` : ""}`);
  if (!got) return;
  chime(levelOf(S.xp) > l ? "level" : "done"); if (pct() === 100) setTimeout(() => chime("ach"), 600); // tudo feito hoje: toque de conquista
  pop = 1; const n = $(`[data-id="${t.id}"]`, board), r = n.getBoundingClientRect(), f = el("div", "xp", `+${got} XP${levelOf(S.xp) > l ? `<small>Nível ${levelOf(S.xp)}!</small>` : ""}`);
  f.style.cssText = `left:${Math.min(innerWidth - 80, Math.max(80, r.left + r.width / 2))}px;top:${r.top}px`; document.body.append(f); setTimeout(() => f.remove(), 1700); petReact("happy", $("#walker"));
}
let drag = null;
board.addEventListener("click", (e) => { const c = e.target.closest(".check"); if (!c) return; const t = find(c.parentNode); drop(t, t.done ? "next" : "done", 0, true); });
board.addEventListener("keydown", (e) => { const n = e.target; if (!n.classList?.contains("card")) return; const t = find(n), i = COLS.findIndex((c) => c[0] === colOf(t));
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); drop(t, t.done ? "next" : "done", 0, true); }
  if (/Arrow(Left|Right)/.test(e.key)) { e.preventDefault(); const c = COLS[i + (e.key === "ArrowRight" ? 1 : -1)]; if (c) drop(t, c[0], 0, true); } });
const start = (n, e) => { const r = n.getBoundingClientRect(), g = n.cloneNode(true); g.className += " dragging app"; g.style.cssText = `width:${r.width}px;left:${r.left}px;top:${r.top}px`; document.body.append(g); n.classList.add("lift"); drag = { n, g, x: e.clientX, y: e.clientY, col: null }; };
board.addEventListener("pointerdown", (e) => { const n = e.target.closest(".card"); if (!n || e.button || e.target.closest(".check")) return;
  const o = { x: e.clientX, y: e.clientY }, touch = e.pointerType !== "mouse"; let hold = touch ? setTimeout(() => { start(n, o); navigator.vibrate?.(12); }, 220) : 0;
  const mv = (ev) => { const d = Math.hypot(ev.clientX - o.x, ev.clientY - o.y);
    if (!drag) { if (touch) { if (d > 9) end(); } else if (d > 5) start(n, o); if (!drag) return; }
    drag.g.style.transform = `translate(${ev.clientX - o.x}px,${ev.clientY - o.y}px) rotate(2deg)`;
    const c = document.elementsFromPoint(ev.clientX, ev.clientY).find((x) => x.classList.contains("col")); drag.col = c?.dataset.col; $$(".col", board).forEach((x) => x.classList.toggle("over", x === c)); };
  const end = (ev) => { clearTimeout(hold); removeEventListener("pointermove", mv); removeEventListener("pointerup", end); removeEventListener("pointercancel", end); if (!drag) return; const d = drag; drag = null; d.g.remove(); d.n.classList.remove("lift"); $$(".over", board).forEach((x) => x.classList.remove("over")); if (d.col && ev?.type === "pointerup") drop(find(d.n), d.col); };
  addEventListener("pointermove", mv); addEventListener("pointerup", end); addEventListener("pointercancel", end); });
document.addEventListener("touchmove", (e) => { if (drag) e.preventDefault(); }, { passive: false }); // toque longo arrasta; toque curto rola a página
board.addEventListener("contextmenu", (e) => { if (drag) e.preventDefault(); });

// ------------------------------------------------ adição rápida
const q = $("#q"), mir = $("#q-mirror"), NAMES = { today: "Hoje", next: "Pendente", radar: "Radar" };
function drawQuick() {
  const r = parse(q.value); mir.innerHTML = r.parts.map(([t, k]) => k ? `<mark class="${k}">${esc(t)}</mark>` : esc(t)).join("") + "\u200b"; q.style.height = mir.offsetHeight + "px";
  $("#q-out").innerHTML = q.value.trim() ? `<b>${esc(r.title)}</b><span class="due">${dayName(r.due)}${r.time ? ", " + r.time : ""}</span><span class="pri">Prioridade ${["baixa", "normal", "alta"][r.prio]}</span>${r.tags.map((t) => `<span class="tag">#${esc(t)}</span>`).join("")}<span class="to">vai para ${NAMES[colOf(r)]}</span>` : "<span>Escreva algo acima.</span>";
}
let typing = 0; const DEMO = "Enviar relatório #financeiro !alta @sexta 14h";
function type(text) { clearInterval(typing); if (calm) { q.value = text; return drawQuick(); } let i = 0; q.value = ""; typing = setInterval(() => { q.value = text.slice(0, ++i); drawQuick(); if (i >= text.length) clearInterval(typing); }, 38); }
q.addEventListener("input", drawQuick); q.addEventListener("pointerdown", () => clearInterval(typing));
q.addEventListener("keydown", (e) => { clearInterval(typing); if (e.key === "Enter") { e.preventDefault(); $("#quick").requestSubmit(); } });
$("#quick").onsubmit = (e) => { e.preventDefault(); clearInterval(typing); if (!q.value.trim()) return q.focus(); const r = parse(q.value), t = add(r); drawBoard(); pop = 1; say("Tarefa criada"); $("#q-out").innerHTML = `<b>${esc(t.title)}</b><span class="ok">Criada em ${NAMES[colOf(t)]}</span><a href="#quadro">Ver no Quadro</a>`; q.value = ""; mir.innerHTML = "\u200b"; q.focus({ preventScroll: true }); };
$$(".tries button").forEach((b) => (b.onclick = () => type(b.dataset.t))); q.value = DEMO; drawQuick();

// ------------------------------------------------ calendário
const biz = (y, m) => { const o = []; for (let d = new Date(y, m, 1); d.getMonth() === m; d = plus(1, d)) if (d.getDay() % 6) o.push(d); return o; };
const RULES = [["Último dia útil", "Fechar o mês", (y, m) => [biz(y, m).at(-1)]], ["5º dia útil", "Conferir pagamentos", (y, m) => [biz(y, m)[4]]], ["Toda segunda", "Planejar a semana", (y, m) => biz(y, m).filter((d) => d.getDay() === 1)], ["Primeira segunda do mês", "Reunião mensal", (y, m) => [biz(y, m).find((d) => d.getDay() === 1)]], ["Dias úteis", "Ver a caixa de entrada", biz]];
let rule = 0, off = 0;
function holidays(y) { const a = y % 19, b = y / 100 | 0, c = y % 100, d = b >> 2, e = b % 4, g = (8 * b + 13) / 25 | 0, h = (19 * a + b - d - g + 15) % 30, i = c >> 2, k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = (a + 11 * h + 22 * l) / 451 | 0, n = h + l - 7 * m + 114, E = new Date(y, (n / 31 | 0) - 1, n % 31 + 1);
  return Object.fromEntries([["01-01", "Ano Novo"], ["04-21", "Tiradentes"], ["05-01", "Dia do Trabalho"], ["09-07", "Independência"], ["10-12", "N. Sra. Aparecida"], ["11-02", "Finados"], ["11-15", "República"], ["11-20", "Consciência Negra"], ["12-25", "Natal"]].map(([x, t]) => [`${y}-${x}`, t]).concat([[iso(plus(-2, E)), "Sexta-feira Santa"]])); }
function drawCal() {
  const n = today(), f = new Date(n.getFullYear(), n.getMonth() + off, 1), y = f.getFullYear(), m = f.getMonth(), H = holidays(y), hit = new Set(RULES[rule][2](y, m).map(iso)), last = new Date(y, m + 1, 0).getDate();
  let h = `<div class="c-top"><b>${f.toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}</b><button type="button" aria-label="Mês anterior">‹</button><button type="button" aria-label="Próximo mês">›</button></div><div class="days">${["dom", "seg", "ter", "qua", "qui", "sex", "sáb"].map((d) => `<em>${d}</em>`).join("")}${"<i></i>".repeat(f.getDay())}`;
  for (let d = 1; d <= last; d++) { const k = iso(new Date(y, m, d)), ts = S.tasks.filter((t) => t.due === k && !t.done);
    const items = [...(H[k] ? [["hol", H[k]]] : []), ...(hit.has(k) ? [["rec", RULES[rule][1]]] : []), ...ts.map((t) => ["tk", t.title])];
    h += `<div class="${k === iso(n) ? "now" : ""}"><b>${d}</b>${items.slice(0, 2).map(([c, t]) => `<span class="${c}" title="${esc(t)}">${esc(t)}</span>`).join("")}${items.length > 2 ? `<small>+${items.length - 2} mais</small>` : ""}</div>`; }
  $("#cal").innerHTML = h + "</div>"; $$("#cal .c-top button").forEach((b, i) => (b.onclick = () => { off += i ? 1 : -1; drawCal(); $$("#cal .c-top button")[i].focus({ preventScroll: true }); }));
}
const slide = (box, b) => { if (box.scrollWidth > box.clientWidth + 2) { const r = b.getBoundingClientRect(), o = box.getBoundingClientRect(); box.scrollBy({ left: r.left + r.width / 2 - o.left - o.width / 2, behavior: calm ? "instant" : "smooth" }); } }; // fileira que passa para o lado: o escolhido vem para o meio
const radio = (box, items, get, set) => { box.innerHTML = ""; items.forEach(([id, html, label], i) => { const b = el("button", "", html); b.type = "button"; b.setAttribute("role", "radio"); if (label) b.setAttribute("aria-label", label), b.title = label; const on = get() === id; b.setAttribute("aria-checked", on); b.tabIndex = on ? 0 : -1; b.onclick = () => { set(id); mark(); slide(box, b); }; b.onkeydown = (e) => { const s = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (s) { e.preventDefault(); const n = box.children[(i + s + items.length) % items.length]; n.focus({ preventScroll: true }); n.click(); } }; box.append(b); });
  const mark = () => [...box.children].forEach((b, i) => { const on = items[i][0] === get(); b.setAttribute("aria-checked", on); b.tabIndex = on ? 0 : -1; }); return mark; };
radio($("#rules"), RULES.map((r, i) => [i, r[0]]), () => rule, (i) => { rule = i; drawCal(); });
$("#ata-btn").onclick = (e) => { const r = parse("Mandar o resumo do mês @sexta"); add(r); $("#ata").classList.add("made"); e.target.disabled = true; e.target.textContent = `Criada para ${dayName(r.due)}`; const d = new Date(r.due + "T12:00"); off = (d.getFullYear() - today().getFullYear()) * 12 + d.getMonth() - today().getMonth(); drawCal(); say("Tarefa criada a partir da ata"); };
setLogo($("#t-logo"), .7);

// ------------------------------------------------ cachorro
const pet = { breed: "beagle", color: "", level: 8 }; let big = null;
// no celular o cachorro e todas as opções cabem na mesma tela: ele usa um pedaço da altura (tall, que não muda quando as barras do navegador somem)
const phone = innerWidth < 760, svh = () => { const d = el("div"); d.style.cssText = "position:absolute;visibility:hidden;height:100svh"; document.body.append(d); const h = d.offsetHeight; d.remove(); return h || innerHeight; };
let tall = svh(); const ringSize = () => phone || innerWidth < innerHeight ? .76 * dogSize() * 13.764 / 6 * (26 / 24) / (phone ? tall : innerHeight) : 1.16; // anel do tamanho do cachorro
const dogSize = () => innerWidth < 760 ? Math.min(300, innerWidth * .8, tall * .35) : Math.min(520, innerWidth * .36, innerHeight * .66);
function drawDog(act) { if (jumping) return void setTimeout(() => drawDog(act), 300); const s = dogSize(); big = mascot(pet.level || 1, s, "", { live: true, breed: pet.breed, color: pet.color, gender: "", look: pet.level || BARE, outfit: { bg: "none" } }); $("#dog").replaceChildren(big);
  $("#lv-n").textContent = pet.level ? `Nível ${pet.level}` : "Sem fantasia"; $("#lv-t").textContent = pet.level ? LEVELS[pet.level - 1][0] : "Só ele, do jeito que veio"; $("#lv").setAttribute("aria-valuetext", $("#lv-n").textContent + ", " + $("#lv-t").textContent);
  $("#br-n").textContent = BREEDS[pet.breed].name; $("#co-n").textContent = "Pelo: " + (pet.color ? COLORS[pet.color].name : "cor da raça").toLowerCase(); if (act) petReact(act, $("#dog")); }
$("#lv").oninput = (e) => { pet.level = +e.target.value; drawDog("proud"); }; $("#dog").onclick = () => { if (jumping) return; petPose(big, ""); petReact("happy", $("#dog")); };
[["Em pé", ""], ["Sentar", "sit"], ["Deitar", "lie"], ["Barriga para cima", "back"]].forEach(([n, p]) => { const b = el("button", "chip", n); b.type = "button"; b.onclick = () => { if (!jumping) petPose(big, p); }; $("#poses").append(b); });
// ---- o pulo pelo anel: espia por trás, salta por dentro, pousa na frente e late
let jumping = false, waiting = !calm; const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function bark(times = 2) {
  const box = $("#dog"), b = box.getBoundingClientRect(), hd = big.querySelector(".p-head"), r = (hd.querySelector?.(".p-skull") || hd).getBoundingClientRect(), left = r.left + r.width / 2 < b.left + b.width / 2;
  for (let i = 0; i < times; i++) { woof(pet.breed, i);
    const s = el("span", "au", "Au!"); Object.assign(s.style, { left: `${left ? r.left - b.left - 6 - i % 2 * 26 : r.right - b.left + 6 + i % 2 * 26}px`, top: `${r.top - b.top + r.height * (i % 2 ? .08 : .5)}px` }); s.classList.add(left ? "l" : "r"); box.append(s); setTimeout(() => s.remove(), 900);
    big.classList.remove("shut"); hd.animate({ rotate: ["0deg", left ? "9deg" : "-9deg", "0deg"], translate: ["0 0", "0 -2.5%", "0 0"] }, { duration: 230, easing: "ease-out" });
    big.animate({ translate: ["0 0", "0 -1.2%", "0 0"] }, { duration: 230 }); await wait(230); big.classList.add("shut"); await wait(150);
  }
  big.classList.remove("shut");
}
async function jump(back) {
  if (jumping || calm) return; jumping = true;
  const box = $("#dog"), D = dogSize(), hole = 2.57 * ringSize() * (24 / 26) / 13.764 * (phone ? tall : innerHeight), flying = (pose) => { const m = mascot(pet.level || 1, D, "", { live: true, breed: pet.breed, color: pet.color, gender: "", look: pet.level || BARE, outfit: { bg: "none", toy: "none" }, pose }); return m; };
  const air = el("span", "air"), clip = (on) => { air.style.clipPath = on ? `circle(${hole}px at 50% 50%)` : ""; }, at = (y, k, kx = k) => `translateY(${y}px) scale(${kx}, ${k})`, under = hole + D * .16;
  const go = (m, frames, ms, easing = "linear") => m.animate(frames, { duration: ms, easing, fill: "forwards" }).finished;
  petPose(big, "", true); big.style.visibility = "hidden"; box.classList.remove("wait"); box.append(air);
  try {
    if (back) { // pelo botão: primeiro ele entra no anel, de costas
      const m = flying("rear-up"); air.replaceChildren(m); clip(false);
      await go(m, [{ transform: at(0, 1) }, { transform: at(D * .03, .9, 1.06), offset: .3, easing: "ease-out" }, { transform: at(-D * .13, .5) }], 520); clip(true); pop = 1;
      await go(m, [{ transform: at(-D * .13, .5), easing: "ease-in" }, { transform: at(under, .3) }], 300);
    }
    const m = flying("front-up"); air.replaceChildren(m); clip(true);
    await go(m, [{ transform: at(under, .3), easing: "ease-out" }, { transform: at(hole * .5, .34), offset: .28 }, { transform: at(hole * .5, .34), offset: .62, easing: "ease-in" }, { transform: at(hole * .72, .3, .36), offset: .76, easing: "ease-out" }, { transform: at(-D * .13, .5) }], 1150);
    clip(false); pop = 1;
    await go(m, [{ transform: at(-D * .13, .5), easing: "cubic-bezier(.5,0,.9,.6)" }, { transform: at(0, 1.08, 1) }], 330);
  } finally { big.style.visibility = ""; air.remove(); }
  [-1, 1].forEach((k) => [0, 1].forEach((n) => { const p = el("i", "puff"); p.style.top = `calc(50% + ${D * .4}px)`; box.append(p); p.animate([{ transform: "translate(-50%,0) scale(.4)", opacity: .8 }, { transform: `translate(calc(-50% + ${k * D * (.2 + n * .1)}px),${-n * 14}px) scale(${1.3 - n * .3})`, opacity: 0 }], { duration: 520, easing: "ease-out" }).finished.then(() => p.remove()); }));
  await big.animate([{ transform: "translateY(3%) scale(1.07,.9)" }, { transform: "translateY(-1.5%) scale(.98,1.03)", offset: .55 }, { transform: "none" }], { duration: 340, easing: "ease-out" }).finished;
  await wait(120); await bark(2); jumping = false;
}
if (calm) $("#dog").classList.remove("wait"); else { const b = el("button", "chip leap", "Pular o anel"); b.type = "button"; b.onclick = () => jump(true); $("#poses").append(b);
  const s = el("span", "", sndBtn("chip")); $("#poses").append(s.firstChild); }
const colorItems = () => [["", '<i style="background:linear-gradient(135deg,#e08c3e 25%,#f3f0ea 25% 50%,#6f86a8 50% 75%,#2c2c33 75%)"></i>', "Cor da raça"], ...Object.entries(COLORS).map(([id, c]) => [id, `<i style="background:${c.sw}"></i>`, c.name])];
let markC = radio($("#colors"), colorItems(), () => pet.color, (c) => { pet.color = c; pet.mine = true; drawDog(); walkDog(); podium(); });
radio($("#breeds"), Object.entries(BREEDS).map(([id, b]) => [id, mascotSVG(1, { breed: id, color: "", look: BARE, lite: true, outfit: { bg: "none" } }), b.name]), () => pet.breed, (b) => { pet.breed = b; pet.color = ""; pet.mine = true; markC(); drawDog("happy"); walkDog(); podium(); });
// na linha do dia começa um beagle; quem escolhe uma raça ou cor passa a ver o próprio cachorro andando
let wdog; function walkDog() { const l = Math.min(10, levelOf(S.xp)); wdog = mascot(l, 100, "pup-walk halt live", { breed: pet.mine ? pet.breed : "beagle", color: pet.mine ? pet.color : "", way: 1, outfit: { bg: "none" } }); $("#wdog").replaceChildren(wdog); }

// ------------------------------------------------ o jogo: loja, conquistas e retrospectiva
const SHOP = [["sunglasses", "face", "Óculos escuros", 80], ["cap", "head", "Boné", 60], ["hoodie", "body", "Moletom", 150], ["tophat", "head", "Cartola", 220], ["dino", "body", "Dinossauro", 300], ["thor_helm", "head", "Elmo do Thor", 240], ["coffee", "toy", "Caneca de café", 60], ["beach", "bg", "Praia", 220]]; // preços do programa (pet.py)
const wear = {}, owned = new Set(); let spent = 0, gdog = null, drawn = "";
const coins = () => 500 + Math.round(S.gained / 15) - spent, look = (o) => ({ breed: pet.breed, color: pet.color, look: BARE, outfit: { bg: "none", ...o } });
const bones = (n) => `${n} <span aria-label="ossinhos">🦴</span>`;
function drawGame(act) { $("#g-coins").innerHTML = bones(coins()); gdog = mascot(1, phone ? 190 : 250, "", { live: true, gender: "", ...look(wear) }); $("#g-dog").replaceChildren(gdog); if (act) petReact(act, $("#g-dog"));
  [...$("#g-items").children].forEach((b, i) => { const [id, slot, , cost] = SHOP[i], on = wear[slot] === id; b.setAttribute("aria-pressed", on); $("small", b).innerHTML = on ? "Vestido" : owned.has(id) ? "É seu" : bones(cost); }); }
function shop() { const key = pet.breed + pet.color; if (drawn === key) return; drawn = key; // um desenho por vez, para não travar a rolagem
  $("#g-items").replaceChildren(...SHOP.map(([id, slot, name, cost]) => { const b = el("button", "", `<span class="g-pic"></span><b>${name}</b><small></small>`); b.type = "button"; b.onclick = () => {
    let t = `${name}: guardado no armário.`;
    if (wear[slot] === id) delete wear[slot];
    else if (!owned.has(id) && coins() < cost) { $("#g-msg").textContent = `Faltam ${cost - coins()} ossinhos. Cada entrega rende de 1 a 5.`; return; }
    else { t = `${name}: vestido.`; if (!owned.has(id)) { owned.add(id); spent += cost; chime(); t = `${name} comprado. Toque de novo para tirar.`; } wear[slot] = id; }
    drawGame("proud"); $("#g-msg").textContent = t; }; return b; })); drawGame(); SHOP.forEach(([id, slot], i) => setTimeout(() => { if (drawn === key) $$(".g-pic", $("#g-items"))[i].innerHTML = mascotSVG(1, { lite: true, ...look({ [slot]: id }) }); }, 90 * (i + 1))); }
$("#g-msg").textContent = "Toque num item para comprar.";
setTimeout(shop, 1500); new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) shop(); }).observe($("#jogo")); // refaz só se a raça ou a cor mudou
const ACH = [["🎯", "Primeira de muitas", "Concluir a primeira tarefa"], ["🔥", "Esquentando", "3 dias seguidos concluindo tarefas"], ["🧹", "Mesa limpa", "Concluir tudo o que era para hoje"], ["⏰", "Pontual", "Entregar 10 tarefas dentro do prazo"], ["🐘", "Elefante comido", "Concluir uma tarefa que valeu 50 XP ou mais"], ["🌅", "Madrugador", "Concluir uma tarefa antes das 9h"], ["💯", "Centenário", "Concluir 100 tarefas"], ["👑", "Divindade do Kanban", "Chegar ao nível 10"]];
let ach = 4; const drawAch = () => { $("#g-ach-t").innerHTML = `<b>${ACH[ach][1]}</b>${ACH[ach][2]}`; }; radio($("#g-ach"), ACH.map((a, i) => [i, a[0], a[1]]), () => ach, (i) => { ach = i; drawAch(); }); drawAch();
const WEEK = [["seg", 4], ["ter", 6], ["qua", 3], ["qui", 8], ["sex", 5]]; $("#g-bars").innerHTML = WEEK.map(([d, n]) => `<div><b>${n}</b><i style="height:${n * 11}px"></i><span>${d}</span></div>`).join("");
const RECAP = [["58", "entregas em dezembro"], ["Quinta", "foi o seu dia mais forte"], ["1.240 XP", "e dois níveis a mais"], ["9h às 11h", "é quando você mais entrega"]]; let rc = 0;
const drawRecap = () => { $("#g-recap").innerHTML = `<span class="g-dots">${RECAP.map((_, i) => `<i class="${i <= rc ? "on" : ""}"></i>`).join("")}</span><span class="g-rt">Retrospectiva do mês</span><strong>${RECAP[rc][0]}</strong><em>${RECAP[rc][1]}</em><small>Toque para ver o próximo</small>`; };
$("#g-recap").onclick = () => { rc = (rc + 1) % RECAP.length; drawRecap(); if (!calm) $$("strong,em", $("#g-recap")).forEach((n, i) => n.animate([{ opacity: 0, transform: "translateY(18px)" }, { opacity: 1, transform: "none" }], { duration: 420, delay: i * 90, fill: "backwards", easing: "cubic-bezier(.2,.9,.3,1)" })); }; drawRecap();

// ------------------------------------------------ equipe
function podium() {
  const ps = [{ n: "Ana", xp: 340, b: "husky", c: "", l: 5 }, { n: "Bruno", xp: 295, b: "pug", c: "", l: 3 }, { n: "Você", xp: 210 + S.gained, b: pet.breed, c: pet.color, l: Math.min(10, levelOf(S.xp)), me: 1 }].sort((a, b) => b.xp - a.xp);
  $("#podium").innerHTML = ""; [1, 0, 2].forEach((i) => { const p = ps[i], d = el("div", `step s${i + 1}${p.me ? " me" : ""}`, `<div class="pd mascot"></div><div class="blk"><b>${i + 1}º</b><span>${p.n}</span><small>${p.xp} XP</small></div>`); $(".pd", d).innerHTML = mascotSVG(p.l, { breed: p.b, color: p.c, look: p.l, outfit: { bg: "none" } }); $("#podium").append(d); });
}
let share = "area"; const LIST = [["Fechar indicadores do mês", "area"], ["Preparar treinamento", "area"], ["Revisar meu plano de estudos", "me"], ["Buscar exame #pessoal", "never"]];
function seen() { $("#seen").innerHTML = LIST.map(([t, k]) => { const v = k !== "never" && (share === "all" || share === "area" && k === "area"); return `<li class="${v ? "" : "off"}"><span>${t}</span><small>${v ? "a equipe vê" : k === "never" ? "nunca aparece" : "só você vê"}</small></li>`; }).join(""); }
radio($("#share"), [["rank", "Só o ranking"], ["area", "Demandas da área"], ["all", "Tudo"]], () => share, (v) => { share = v; seen(); });
function ask(st) { $("#ask").innerHTML = st ? `<div><b>Revisar o texto do convite</b><span>${st === "y" ? "Aceita. Está no seu Radar." : "Recusada. A Ana recebe a resposta."}</span></div>` : `<div><small>Ana sugeriu</small><b>Revisar o texto do convite</b></div><button type="button" class="btn small">Aceitar</button><button type="button" class="btn small ghost">Recusar</button>`;
  const b = $$("#ask button"); if (b[0]) { b[0].onclick = () => { add({ title: "Revisar o texto do convite", tags: [], prio: 1, radar: true }); ask("y"); say("Sugestão aceita"); }; b[1].onclick = () => ask("n"); } }

onChange((w) => { if (drawn) $("#g-coins").innerHTML = bones(coins()); if (w !== "move" && w !== "done") drawBoard(); drawCal(); podium(); if (w === "done" || w === "undo") walkDog(); });
$$("[data-link]").forEach((a) => { const u = URLS[a.dataset.link]; a.hidden = !u; if (u) { a.href = u; if (a.dataset.link !== "zip") { a.target = "_blank"; a.rel = "noopener"; } } });
console.log("%cTrack%c\nCriado e desenvolvido por Eduardo Comunale\n" + URLS.autor, "font:700 26px sans-serif;color:#7c70f8", "font:14px sans-serif");

// ------------------------------------------------ telas de verdade (fotos.py)
const SHOTS = [["quadro", "Quadro", "O dia inteiro numa tela: hoje, o que vem depois e o que já foi feito."], ["anotacoes", "Anotações", "Cadernos com listas e tabelas. Um trecho vira tarefa com um clique."], ["equipe", "Equipe", "Ranking do mês, com o cachorro de cada pessoa no pódio."], ["casinha", "Casinha", "Os ossinhos ganhos com as entregas compram roupas, brinquedos e casinhas."], ["cafe", "Café", "“Vamos tomar um café?” Os cachorros da equipe inteira se encontram no escritório."], ["parque", "Parque", "Cada pessoa com a sua casinha. O cenário muda sozinho no Natal, no Carnaval, na Páscoa, na festa junina e no Halloween."]];
let shot = "quadro"; const drawShot = () => { const s = SHOTS.find((x) => x[0] === shot), u = `img/${shot}.webp`; $("#shot").src = phone ? `img/${shot}-m.webp` : u; $("#shot").alt = `Tela ${s[1]} do Track, com dados de exemplo`; $("#shot-a").href = u; $("#shot-t").textContent = s[2]; };
radio($("#shots"), SHOTS.map((s) => [s[0], s[1]]), () => shot, (v) => { shot = v; drawShot(); }); drawShot();
drawBoard(); drawCal(); drawDog(); walkDog(); podium(); seen(); ask();

// ------------------------------------------------ rolagem, hora e cena
let pe = 0, bk = 0, cols = [], boardY = 0, spotY = 0, gameY = 0; // pe: andamento do final; bk: chegada dos cartões ao quadro (só celular)
const chs = $$(".ch"), end = $("#baixar"); let tops = [], H = innerHeight;
const measure = () => { H = phone ? tall : innerHeight; gameY = $("#jogo").getBoundingClientRect().top + scrollY; if (phone) { cols = $$(".col", board).map((c) => { const r = c.getBoundingClientRect(); return [r.left, r.top + scrollY, r.width]; }); boardY = board.getBoundingClientRect().top + scrollY; spotY = $("#calendario").getBoundingClientRect().top + scrollY - 104; } tops = [...chs, end].map((s) => s.getBoundingClientRect().top + scrollY); gl?.room([$(".hero .by").getBoundingClientRect().bottom + scrollY + 16, (phone ? tall : H) - 34]); }; let gl = null; measure(); new ResizeObserver(measure).observe(document.body);
let lw = innerWidth; addEventListener("resize", () => { measure(); if (innerWidth !== lw) { lw = innerWidth; if (phone !== innerWidth < 760) return location.reload(); tall = svh(); drawDog(); drawQuick(); } });
const lenis = calm || phone ? null : new Lenis({ anchors: true, lerp: .11 });
try { gl = makeScene($("#gl"), calm, svh); measure(); } catch { document.documentElement.classList.add("nogl"); }
document.fonts.ready.then(() => { gl?.paint(); measure(); drawQuick(); });
const chapter = (y) => { let i = 0; while (i < 6 && y >= tops[i + 1]) i++; const from = Math.max(tops[i], tops[i + 1] - H); return [i < 6 ? i + clamp((y - from) / (tops[i + 1] - from)) : 6, clamp((y - tops[i]) / Math.max(1, tops[i + 1] - tops[i] - H))]; };
// posições usadas pela cena 3D no celular
const phoneAt = (y) => ({ y, b: bk, o: clamp((bk - .72) * 4), spot: spotY - y, cols: cols.map(([x, top, w]) => [x, top - y, w]) });
const dogAt = (t) => { if (t < 3 || t > 5) return [0, 0]; const r = $("#dog").getBoundingClientRect(), k = 1.09; return [((r.left + r.width / 2) / innerWidth * 2 - 1) * k, (1 - (r.top + r.height / 2) / (phone ? tall : innerHeight) * 2) * k, ringSize()]; }; // o anel fica atrás do cachorro
const HOURS = [8, 9, 11, 14, 16, 17, 18]; let t = 0, was = 0, still = 0, clock = "", typed = false, first = true, stop = false;
function frame(ms) {
  lenis?.raf(ms); const y = scrollY, [want, p] = chapter(y); t = calm || first ? want : t + (want - t) * .16; if (Math.abs(t - want) < .0005) t = want; const snap = first; first = false;
  const root = document.documentElement, i = t | 0, g = i === 4 ? .7 * clamp((y - gameY + H) / Math.max(1, tops[5] - gameY)) : 0, h = i >= 6 ? 18 : HOURS[i] + g + (HOURS[i + 1] - HOURS[i] - g) * (t - i), c = `${h | 0}h${String((h % 1) * 60 | 0).padStart(2, "0")}`;
  if (c !== clock) { $("#clock").textContent = clock = c; } root.classList.toggle("night", t > 4.62);
  const f = t >= 6 ? .9 + .1 * clamp(p * 1.6) : .07 + t / 6 * .8 + Math.min(.05, S.gained / 3000); pop = Math.max(0, pop - .04); setLogo($("#logo"), f);
  // o cachorro anda pela linha do dia
  const k = clamp(y / tops[6]), d = y - was; was = y; const hide = (t > 3.4 && y < gameY - H * .35) || y > tops[7] - H * .6; // some só onde o cachorro grande aparece
  $("#walker").style.transform = `translateX(${k * (innerWidth - $("#walker").offsetWidth)}px)`; $("#day").classList.toggle("hide", hide);
  if (Math.abs(d) > .6) { still = 0; wdog.classList.remove("halt"); $("#wdog").style.scale = d > 0 ? "1 1" : "-1 1"; } else if (++still === 14) wdog.classList.add("halt");
  // quadro aparece quando os cartões 3D chegam às colunas
  if (innerWidth >= 760) { const o = t < 1 ? 0 : i === 1 ? clamp((p - .16) * 6) : 1; board.style.opacity = o; board.style.transform = `scale(${.94 + o * .06})`; board.style.pointerEvents = o > .8 ? "" : "none"; board.inert = o < .5 && !calm; } else { // celular: os cartões 3D pousam nas colunas e o quadro aparece por cima
    const to = clamp((y - tall * .06) / Math.max(1, boardY - tall * .46 - tall * .06)); bk = calm || !gl ? 1 : snap ? to : Math.abs(to - bk) < .002 ? to : bk + (to - bk) * .13; const o = clamp((bk - .72) * 4); if (board.o !== o) { board.o = o; board.style.opacity = o; board.inert = o < .5; } }
  pe = t < 6 ? 0 : snap || calm ? p : pe + (p - pe) * .14; $("#closed").style.opacity = clamp((pe - .55) * 4) * (t >= 6 ? 1 : 0);
  if (!typed && t > 1.8) { typed = true; if (document.activeElement !== q && q.value === DEMO) type(DEMO); }
  // cachorro grande: pula o anel sozinho toda vez que a pessoa chega nele; saiu da tela, volta para trás do anel
  if (!calm && !jumping) { const r = $("#dog").getBoundingClientRect(), m = (r.top + r.height / 2) / H; if (!gl) $("#dog").classList.remove("wait"); else if (waiting) { if (m > .15 && m < .85 && Math.abs(t - 4) < .12 && Math.abs(d) < H * .06) { waiting = false; jump(); } } else if (r.bottom < -20 || r.top > H + 20) { waiting = true; $("#dog").classList.add("wait"); } }
  $("#toast").classList.toggle("in", t > 2.7);
  if (gl && y < tops[7] + 20) gl.render(t, t >= 6 ? pe : p, ms / 1000, f, pop, snap, dogAt(t), Math.max(0, y + H - tops[7]) / H, phone ? phoneAt(y) : null);
}
// A placa de vídeo prepara cada desenho na 1ª vez que ele aparece (100 a 300 ms): descendo rápido, a página parava. Aqui tudo
// é pintado uma vez na abertura, quase transparente e uma parte por vez.
async function warm(list) {
  const box = el("div", "warm"); box.inert = true; box.setAttribute("aria-hidden", "true"); document.body.append(box);
  for (const e of $$(list)) { const r = e.getBoundingClientRect(), c = e.cloneNode(true); if (!r.width) continue; c.style.cssText += `;position:absolute;inset:0 auto auto 0;margin:0;opacity:1;width:${r.width}px`; if (e.id === "toast" || e === board) c.style.transform = "none"; c.classList.remove("wait"); box.replaceChildren(c); await wait(60); await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); }
  box.remove();
}
if (!calm) document.fonts.ready.then(async () => { await warm("#board,#quick,.note,.ch h2,.ch p,#cal,#toast,#dog,.lvl,#poses,#breeds,#colors,.g-box,#podium,#seen,#ask,#shots,#shot-a"); await wait(1800); shop(); await wait(900); await warm("#g-items"); });
const loop = (ms) => { if (!stop) { if (!document.hidden) frame(ms); requestAnimationFrame(loop); } }; requestAnimationFrame(loop);
window.__track = { still(y) { stop = true; first = true; scrollTo({ top: y, behavior: "instant" }); measure(); for (let n = 0; n < 2; n++) { first = true; frame(4000); } }, tops: () => (measure(), tops), S, woof, chime, go() { stop = false; requestAnimationFrame(loop); } };
