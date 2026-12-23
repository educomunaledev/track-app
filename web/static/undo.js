// Desfazer / refazer (Ctrl+Z / Ctrl+Y) das ações do Quadro.
// Largura e minimizar das colunas entram por trackLocal (guardam o valor do localStorage).
// Cada ação guarda uma "foto" das tarefas que mexeu (coluna, posição, plano, tamanho, título, status,
// removida) antes e depois; desfazer devolve a foto de antes, refazer a de depois.
// Entrar/sair do Concluído pelo /move já dá e devolve o XP, então concluir também se desfaz.
import { S, api, toast, celebrate } from "./core.js";

const past = [], future = [];
const MAX = 40;
let busy = false;

function snap(id) {
  const t = S.tasks.find((x) => x.id === id);
  if (!t) return { id, gone: true };
  const index = S.tasks.filter((x) => x.column_id === t.column_id && !x.archived)
    .sort((a, b) => a.position - b.position || a.id - b.id).findIndex((x) => x.id === id);
  return { id, column_id: t.column_id, index, plan_date: t.plan_date || null, pin_date: t.pin_date || null, size: t.size || "auto", title: t.title,
    status: t.status || "todo", status_since: t.status_since || null, waiting_for: t.waiting_for || "" };
}

async function apply(list) {
  for (const s of list) {
    const t = S.tasks.find((x) => x.id === s.id);
    if (s.gone) { if (t) await api("POST", `/api/tasks/${s.id}/remove`); continue; }
    if (!t) await api("POST", `/api/tasks/${s.id}/restore`);
    const res = await api("POST", `/api/tasks/${s.id}/move`, { column_id: s.column_id, index: s.index });
    if (res.reward) celebrate(res.reward);
    const patch = {};
    for (const k of ["plan_date", "pin_date", "size", "title"]) if ((t ? t[k] ?? null : undefined) !== s[k]) patch[k] = s[k];
    // status, desde quando e "de quem" andam juntos (trocar o status apaga os outros dois)
    if (["status", "status_since", "waiting_for"].some((k) => (t ? t[k] ?? null : undefined) !== s[k])) {
      patch.status = s.status;
      if (s.status_since) patch.status_since = s.status_since;
      if (s.status === "waiting") patch.waiting_for = s.waiting_for;
    }
    if (Object.keys(patch).length) await api("PATCH", `/api/tasks/${s.id}`, patch);
  }
}

// Roda `fn` e guarda o antes/depois. `ids` = tarefas que a ação mexe; se `fn` devolver uma
// tarefa nova ({id}), ela entra também (desfazer = vai para Removidas).
export async function track(label, ids, fn) {
  const before = ids.map(snap);
  const out = await fn();
  const created = out && typeof out === "object" && out.id && !ids.includes(out.id) ? [out.id] : [];
  await S.actions.refresh(true);
  const all = [...ids, ...created];
  past.push({ label, before: [...before, ...created.map((id) => ({ id, gone: true }))], after: all.map(snap) });
  if (past.length > MAX) past.shift();
  future.length = 0;
  return out;
}

// Ação que não é de tarefa (ex.: largura das colunas, guardada no navegador): o chamador já fez a
// mudança e diz como voltar a cada estado (`set(valor)`).
export function trackLocal(label, before, after, set) {
  if (before === after) return;
  past.push({ label, before, after, set });
  if (past.length > MAX) past.shift();
  future.length = 0;
}

async function step(from, to, word, key) {
  if (busy) return;
  const a = from.pop();
  if (!a) { toast(word === "Desfeito" ? "Nada para desfazer" : "Nada para refazer", null, { ms: 1600 }); return; }
  busy = true;
  try {
    if (a.set) await a.set(word === "Desfeito" ? a.before : a.after);
    else await apply(word === "Desfeito" ? a.before : a.after);
    to.push(a);
    await S.actions.refresh(true);
    toast(`${word === "Desfeito" ? "↶" : "↷"} ${word}: ${a.label}`, `${key} ${word === "Desfeito" ? "refaz" : "desfaz de novo"}`, { ms: 2500 });
  } catch (e) {
    toast("Não deu para " + (word === "Desfeito" ? "desfazer" : "refazer"), e.message, { kind: "bad" });
  } finally { busy = false; }
}

export const undo = () => step(past, future, "Desfeito", "Ctrl+Y");
export const redo = () => step(future, past, "Refeito", "Ctrl+Z");
export const canUndo = () => past.length > 0;
