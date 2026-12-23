// Track · a equipe ao lado do título "Quadro" (Configurações › Equipe, desligada por padrão): um clique mostra o quadro da
// pessoa ali mesmo, só leitura. É o mesmo quadro do Ranking (peekBoard, em ranking.js), com o que ela compartilha.
import { S, api, h } from "./core.js";
import { isLite } from "./mascot.js";
import { endPeek, peekBoard } from "./ranking.js";

const T = { who: null, people: null, bar: null, key: "", box: null, tick: null, timer: 0, n: 0 };
export const peeking = () => !!T.who;
export async function teamPeople() {
  if (!S.teamOn) return [];
  try { T.people = (await api("GET", "/api/team/status")).people || []; } catch { /* o api() já avisou */ }
  return T.people || [];
}

/** Volta para o meu quadro (sem redesenhar: quem chama desenha). */
export function closePeek() {
  if (!T.who) return;
  T.who = T.box = T.tick = null;
  endPeek();
}
const back = () => { closePeek(); S.actions.render(); };

/** Abre o quadro de alguém no lugar do meu (fileira ou Ctrl+K). */
export function openPeek(id) {
  if (S.view !== "board") S.actions.go("board");
  if (!id || T.people?.some((p) => p.me && p.id === id)) closePeek();
  else { T.who = id; T.box = T.tick = null; } // de uma pessoa para outra: continua na mesma aba (Quadro, Status ou Calendário)
  document.querySelector("#view").scrollTop = 0;
  S.actions.render();
}

function drawBar() {
  if (!T.bar || !T.people) return;
  const others = T.people.filter((p) => !p.me);
  const key = JSON.stringify([T.who, others]);
  if (key === T.key) return;
  T.key = key;
  const had = T.bar.contains(document.activeElement) ? document.activeElement.dataset.id : null;
  const chip = (id, text, title, ...kids) => h("button", { type: "button", class: "rk-pchip" + ((T.who || "") === id ? " on" : ""), "data-id": id,
    "aria-pressed": String((T.who || "") === id), title, onclick: () => ((T.who || "") === id ? null : openPeek(id)) }, ...kids, text);
  T.bar.hidden = !others.length;
  T.bar.replaceChildren(chip("", "Meu", "O seu quadro (Esc)"), ...others.map((p) => {
    const el = chip(p.id, p.nick, p.share === "rank" ? `${p.nick} compartilha só o ranking` : `Ver o quadro de ${p.nick}: ${p.count} em aberto`);
    el.append(h("small", {}, p.share === "rank" ? "🔒" : String(p.count)));
    return el;
  }), h("button", { type: "button", class: "rk-pchip ts-more", "aria-haspopup": "menu", onclick: (e) => moreMenu(e.currentTarget) }));
  fit();
  if (had != null) T.bar.querySelector(`[data-id="${CSS.escape(had)}"]`)?.focus();
}

// uma linha só, no espaço entre o título e os botões: quem não cabe vai para o "+N" (a pessoa aberta sempre aparece)
function fit() {
  const more = T.bar?.querySelector(".ts-more");
  if (!more || !T.bar.clientWidth) return;
  const chips = [...T.bar.querySelectorAll("[data-id]")], gap = 6, room = T.bar.clientWidth;
  for (const el of [...chips, more]) el.hidden = false;
  more.textContent = `+${chips.length}`;
  const w = chips.map((el) => el.offsetWidth + gap), extra = more.offsetWidth;
  let used = w.reduce((a, b) => a + b, -gap);
  if (used <= room) { more.hidden = true; return; }
  used += gap + extra;
  let out = 0;
  for (let i = chips.length - 1; i > 0 && used > room; i--) {
    if (chips[i].classList.contains("on")) continue;
    chips[i].hidden = true; used -= w[i]; out++;
  }
  more.textContent = `+${out}`;
  more.title = `Mais ${out} da equipe`;
  more.setAttribute("aria-label", more.title);
}

function moreMenu(btn) {
  if (T.menu) { T.menu(); return; }
  const out = T.people.filter((p) => T.bar.querySelector(`[data-id="${CSS.escape(p.id)}"]`)?.hidden);
  const close = (focus) => { box.remove(); T.menu = null; document.removeEventListener("pointerdown", away, true); if (focus) btn.focus(); };
  const away = (e) => { if (!box.contains(e.target) && !btn.contains(e.target)) close(); };
  const box = h("div", { class: "menu ts-menu", role: "menu", "aria-label": "Mais pessoas da equipe" }, out.map((p) =>
    h("button", { type: "button", role: "menuitem", onclick: () => { close(); openPeek(p.id); } }, h("span", {}, p.nick), h("small", {}, p.share === "rank" ? "🔒" : String(p.count)))));
  T.menu = close;
  document.body.append(box);
  const r = btn.getBoundingClientRect();
  box.style.left = `${Math.max(8, Math.min(r.left, innerWidth - box.offsetWidth - 8))}px`;
  box.style.top = `${r.bottom + 4}px`;
  box.addEventListener("keydown", (e) => {
    e.stopPropagation();
    const l = [...box.children], i = l.indexOf(document.activeElement);
    if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); close(true); }
    if (e.key === "ArrowDown") { e.preventDefault(); l[(i + 1) % l.length].focus(); }
    if (e.key === "ArrowUp") { e.preventDefault(); l[(i - 1 + l.length) % l.length].focus(); }
  });
  box.firstChild?.focus();
  document.addEventListener("pointerdown", away, true);
}

async function pulse() {
  if (S.view !== "board" || !(T.bar?.isConnected || T.box?.isConnected)) { clearInterval(T.timer); T.timer = 0; return; }
  if (document.querySelector(".set-wrap") || (isLite() && ++T.n % 4)) return;
  T.tick?.();
  if (T.bar?.isConnected && !(T.beat = ((T.beat || 0) + 1) % 4)) { await teamPeople(); drawBar(); } // os números: a cada 16 s
}
function run() { if (!T.timer) T.timer = setInterval(pulse, 4000); }

/** Os botões da equipe na barra de cima, ao lado do título (só aparecem no Quadro: CSS). true = estão ligados. */
export function teamStrip() {
  if (!S.teamOn || !S.settings.team_strip) { T.bar?.remove(); T.bar = null; T.key = ""; return false; }
  if (!T.bar) {
    T.bar = h("div", { class: "team-strip", role: "group", "aria-label": "Ver o quadro de alguém da equipe", hidden: true });
    T.key = "";
    document.querySelector("#page-title").after(T.bar);
    new ResizeObserver(fit).observe(T.bar);
    teamPeople().then(drawBar);
  } else drawBar();
  run();
  return true;
}

/** Quadro de alguém aberto: desenha no lugar do meu. false = é o meu, segue normal. */
export function drawPeek(root) {
  if (!T.who) return false;
  if (!S.teamOn) { closePeek(); return false; }
  const on = teamStrip();
  if (T.box?.isConnected) { T.box.parentNode.classList.toggle("strip", on); T.tick(); return true; }
  T.box = h("div", { class: "rk" });
  root.replaceChildren(h("div", { class: "peek-page" + (on ? " strip" : "") }, T.box));
  T.tick = peekBoard(T.box, T.who, back);
  run();
  return true;
}

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || e.defaultPrevented || !T.who || S.view !== "board") return;
  if (document.querySelector("#modal")?.hidden === false || document.querySelector(".set-wrap, .menu, .ck, .off-wrap, .tour-card:not([hidden])")) return;
  back();
});
