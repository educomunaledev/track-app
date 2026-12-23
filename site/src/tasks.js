// Regras portadas do Track (store.parse_quick, gamification.task_xp e xp_for_level)
export const DAY = 864e5, iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const today = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
export const plus = (n, d = today()) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const WEEK = { dom: 0, domingo: 0, seg: 1, segunda: 1, ter: 2, terca: 2, "terça": 2, qua: 3, quarta: 3, qui: 4, quinta: 4, sex: 5, sexta: 5, sab: 6, "sáb": 6, sabado: 6, "sábado": 6 };
const PRI = { alta: 2, a: 2, media: 1, "média": 1, m: 1, baixa: 0, b: 0 };
function when(w) {
  w = w.toLowerCase(); const t = today();
  if (["hoje", "hj"].includes(w)) return t;
  if (["amanha", "amanhã", "amn"].includes(w)) return plus(1);
  if (w in WEEK) return plus((WEEK[w] - t.getDay() + 7) % 7 || 7);
  let m = w.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
  if (m) { let y = m[3] ? (m[3].length === 2 ? +m[3] + 2000 : +m[3]) : t.getFullYear(), d = new Date(y, m[2] - 1, +m[1]); if (d.getMonth() !== m[2] - 1 || d.getDate() !== +m[1]) return null; if (!m[3] && d < t) d = new Date(y + 1, m[2] - 1, +m[1]); return d; }
  m = w.match(/^\+(\d{1,3})d?$/); return m ? plus(+m[1]) : null;
}
export function parse(text) {
  const out = { tags: [], parts: [], prio: 1 }, words = [];
  for (const tok of text.split(/(\s+)/)) {
    if (!tok.trim()) { out.parts.push([tok, ""]); continue; }
    const low = tok.toLowerCase(); let d, k = "";
    if (tok[0] === "#" && tok.length > 1) { out.tags.push(tok.slice(1)); k = "tag"; }
    else if (tok[0] === "!" && low.slice(1) in PRI) { out.prio = PRI[low.slice(1)]; k = "pri"; }
    else if (tok[0] === "@" && (d = when(tok.slice(1)))) { out.due = iso(d); k = "due"; }
    else if (/^\d{1,2}(h|:\d{2}|h\d{2})$/.test(low)) { const [h, mi] = low.replace("h", ":").split(":"); if (+h < 24 && +(mi || 0) < 60) { out.time = `${h.padStart(2, "0")}:${(mi || "0").padStart(2, "0")}`; k = "due"; } else words.push(tok); }
    else words.push(tok);
    out.parts.push([tok, k]);
  }
  out.title = words.join(" ") || text.trim(); out.due ||= iso(today()); // no app, o prazo padrão é Hoje
  return out;
}
export const taskXP = (t) => 15 + [0, 10, 20][t.prio] + (t.due && iso(today()) <= t.due ? 10 : 0) + Math.min(15, 3 * (t.check || 0));
export const need = (l) => 50 * l * (l - 1);
export const levelOf = (xp) => { let l = 1; while (need(l + 1) <= xp) l++; return l; };
export const colOf = (t) => t.done ? "done" : t.due && t.due <= iso(today()) || t.plan ? "today" : t.radar ? "radar" : "next";
let id = 0; const T = (title, o) => ({ id: ++id, title, tags: [], prio: 1, ...o });
export const S = { xp: 245, gained: 0, undo: null, tasks: [
  T("Enviar relatório", { tags: ["financeiro"], prio: 2, due: iso(today()), time: "14:00" }), T("Responder o Bruno", { due: iso(today()) }), T("Revisar apresentação", { due: iso(today()), check: 3 }),
  T("Conferir as notas", { due: iso(plus(2)), tags: ["mensal"] }), T("Agendar reunião", { due: iso(plus(6)) }), T("Curso de Excel", { radar: true, prio: 0 }), T("Trocar de operadora", { radar: true, tags: ["casa"] }),
  T("Pagar o boleto", { due: iso(today()), done: 1 })] };
const subs = []; export const onChange = (f) => subs.push(f); export const changed = (why) => subs.forEach((f) => f(why));
const snap = () => { S.undo = JSON.stringify([S.tasks, S.xp, S.gained]); };
export function undo() { if (S.undo) { [S.tasks, S.xp, S.gained] = JSON.parse(S.undo); S.undo = null; changed("undo"); } }
export function add(o) { snap(); const t = T(o.title, o); S.tasks.unshift(t); changed("add"); return t; }
export function move(t, col) {
  const from = colOf(t); if (from === col) return 0;
  snap(); t = S.tasks.find((x) => x.id === t.id); let got = 0;
  if (from === "done") { S.xp -= t.got || 0; S.gained -= t.got || 0; t.done = 0; t.got = 0; }
  if (col === "done") { got = t.got = taskXP(t); S.xp += got; S.gained += got; t.done = Date.now(); }
  else if (col === "today") { t.plan = 1; t.radar = false; }
  else { t.plan = 0; if (t.due && t.due <= iso(today())) t.due = col === "radar" ? "" : iso(plus(1)); t.radar = col === "radar"; }
  S.tasks = [t, ...S.tasks.filter((x) => x !== t)]; changed(got ? "done" : "move"); return got;
}
export const pct = () => { const d = S.tasks.filter((t) => t.done).length, o = S.tasks.filter((t) => colOf(t) === "today").length; return d + o ? Math.round(d / (d + o) * 100) : 0; };
