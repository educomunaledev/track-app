// Track · demanda designada numa linha das Anotações (0.8.22): clicar abre, arrastar muda o dia, botão
// direito troca a pessoa ou exclui. A linha guarda só ligações: data-task (minha tarefa), data-req (pedidos
// que mandei), data-to (nomes), data-owner (quem designou) e data-due (o dia combinado da última vez: diz
// se foi a linha ou o prazo que andou). Quem designou muda; administrador da equipe muda e vê todas (o
// servidor manda a ordem ao Track de quem designou, `lines.py`); os outros só veem.
import { S, api, h, toast, modal, confirmBox } from "./core.js";
import { suggestSheet } from "./suggest.js";

export const LINE = ".nb-sent, [data-task]";
const REQ = /^[0-9a-f]{4,32}(,[0-9a-f]{4,32}){0,39}$/;
export const okAttr = (n, v) => (n === "data-req" ? REQ.test(v) : /^\d{4}-\d{2}-\d{2}$/.test(v));
const reqsOf = (el) => (el.dataset.req || "").split(",").filter(Boolean);
const textOf = (el) => el.textContent.replace(/\s+/g, " ").trim();
const names = (l) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} e ${l.at(-1)}`);
const dm = (d) => `${d.slice(8)}/${d.slice(5, 7)}`;
const me = () => S.settings.team_id || "";
const theirs = (el) => !!el.dataset.owner && el.dataset.owner !== me();

/** Tira a ligação; o texto fica. */
export function unmark(el) {
  if (el.tagName === "SPAN" && !el.getAttribute("style")) { el.replaceWith(...el.childNodes); return; }
  for (const k of ["task", "to", "req", "due", "owner"]) delete el.dataset[k];
  el.classList.remove("nb-sent");
}
const outer = (el) => { let x = el; for (let p; (p = x.parentElement?.closest(LINE)); ) x = p; return x; };

// E = o que o editor empresta: ed(), page(), team(), cellDate(td), planLine(el), changed(), save(), hold(on), askWho(o), alive()
export function lines(E) {
  const all = () => [...E.ed().querySelectorAll(LINE)].filter((x) => outer(x) === x);
  const dayOf = (el) => { const td = el.closest(".nb-cal td"); return td ? E.cellDate(td) : null; };
  const ask = async (els) => {
    if (!els.length) return [];
    try {
      return await api("POST", "/api/notebook/lines", { lines: els.map((el) => ({ reqs: reqsOf(el), to: el.dataset.to || "", title: textOf(el),
        day: dayOf(el) || el.dataset.due || "", owner: el.dataset.owner || "", task: Number(el.dataset.task) || null })) });
    } catch { return null; }
  };
  const like = (a, b) => { const n = (x) => String(x || "").toLowerCase().replace(/\s+/g, " ").trim().slice(0, 14); return n(a).includes(n(b)) || n(b).includes(n(a)); };
  // ligação antiga, sem dono, em página da equipe: o mesmo número pode ser outra tarefa no meu Track
  const taskOf = (el, i) => (i.task && (i.via || el.dataset.owner || el.dataset.req || !E.team() || like(i.task.title, textOf(el))) ? i.task : null);
  const known = (el, i) => (!theirs(el) || !!i.via) && !!(taskOf(el, i) || i.reqs.length);
  const dueOf = (t, i) => (t ? t.due_date || t.plan_date : i.reqs[0]?.due_date) || null;
  const over = (t, i) => (t ? t.done : i.reqs.every((r) => ["done", "removed"].includes(r.edit_state)));
  const titles = new Map(); // título da última vez que olhei: se mudou na ficha, a linha acompanha
  const keyOf = (el) => el.dataset.task || el.dataset.req || "";

  function put(el, k, v) {
    if ((el.dataset[k] || "") === (v || "")) return 0;
    if (v) el.dataset[k] = v; else delete el.dataset[k];
    return 1;
  }
  function setText(el, text) {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), ns = [];
    while (w.nextNode()) if (w.currentNode.data.trim()) ns.push(w.currentNode);
    ns.forEach((n, i) => { n.data = i ? "" : text; });
  }
  /** Nomes, pedidos e dono na linha, como estão agora. Devolve quantas coisas mudou. */
  function dress(el, i) {
    const t = taskOf(el, i);
    const who = [...(t ? [i.me] : []), ...(t ? t.people : []).map((p) => p.nick), ...i.reqs.map((r) => r.peer_nick)].filter(Boolean);
    let n = put(el, "to", [...new Set(who)].join(", ").slice(0, 120));
    n += put(el, "req", [...(t?.people || []).map((p) => p.rid), ...i.reqs.map((r) => r.id)].slice(0, 40).join(","));
    n += put(el, "task", t ? String(t.id) : "");
    if (E.team()) n += put(el, "owner", i.via || me());
    if (!el.classList.contains("nb-sent") && el.dataset.to) { el.classList.add("nb-sent"); n++; }
    const now = (t || i.reqs[0])?.title || "", was = titles.get(keyOf(el));
    if (was && now && was !== now && textOf(el) === was) { setText(el, now); n++; }
    titles.set(keyOf(el), now);
    return n;
  }
  const cell = (day) => [...E.ed().querySelectorAll(".nb-cal td:not(.nb-off)")].find((td) => E.cellDate(td) === day) || null;
  /** Leva a linha para o quadradinho `td`; devolve o elemento ligado (item de lista vira linha comum). */
  function carry(el, td) {
    const from = el.closest("td"), box = E.planLine(el);
    let move = box && textOf(box) === textOf(el) ? box : el;
    if (move.tagName === "LI") {
      const ul = move.parentElement, div = document.createElement("div");
      for (const a of move.attributes) div.setAttribute(a.name, a.value);
      div.append(...move.childNodes); move.remove();
      if (el === move) el = div;
      if (!ul.children.length) ul.remove();
      move = div;
    } else if (move.tagName === "SPAN") { const div = h("div"); move.before(div); div.append(move); move = div; }
    const last = td.lastElementChild;
    if (last && last !== move && !last.classList.contains("nb-dn") && !textOf(last) && !last.querySelector("img, svg")) last.replaceWith(move); else td.append(move);
    if (from !== td && ![...from.children].some((x) => !x.classList.contains("nb-dn"))) from.append(h("div", {}, h("br")));
    return el;
  }
  /** Toda mudança passa por aqui: o servidor aplica ou, se é de outra pessoa, manda a ordem para o Track dela. */
  const change = (el, i, action, more = {}) => api("POST", "/api/notebook/line", { action, owner: el.dataset.owner || "",
    task: taskOf(el, i)?.id || null, reqs: i.reqs.map((r) => r.id), ...more });
  const people = (t, i) => [...(t ? [{ id: i.via || me(), nick: i.me, status: "accepted", edit_state: t.done ? "done" : "" }] : []), ...(t ? t.people : []),
    ...i.reqs.map((r) => ({ ...r, id: r.peer_id, nick: r.peer_nick }))];
  const others = (t, i) => [...new Set(people(t, i).filter((p) => p.id !== me()).map((p) => p.nick))];

  // ------------------------------------------------ manter a linha igual à demanda
  let timer = null, busy = false;
  const twice = new Set();
  const soon = (ms = 500) => { clearTimeout(timer); timer = setTimeout(sync, ms); };
  async function sync() {
    if (busy || !E.ed()) return;
    if (E.held()) { soon(1500); return; }
    const page = E.page(), els = all().filter((el) => !theirs(el));
    if (!els.length) return;
    busy = true;
    try {
      const got = await ask(els);
      if (!got || E.page() !== page || E.held()) return;
      let n = 0;
      for (const [k, el] of els.entries()) {
        const i = got[k];
        if (!i || !el.isConnected) continue;
        const t = taskOf(el, i);
        if (el.dataset.task && !el.dataset.req && (!i.task || i.task.gone) && (el.dataset.owner || !E.team())) { unmark(el); n++; continue; } // a tarefa foi apagada
        if (!known(el, i)) continue;
        const td = el.closest(".nb-cal td"), day = dayOf(el), due = dueOf(t, i), last = el.dataset.due || "";
        n += dress(el, i);
        if (!td || !day) continue;
        if (!last) { // primeira vez que olho esta linha
          if (due === day) { el.dataset.due = day; n++; if (t && !t.done && t.due_date) await api("PATCH", `/api/tasks/${t.id}`, { by_date: true }); }
        } else if (day !== last && due === last && !over(t, i)) { // a linha foi levada para outro dia
          await change(el, i, "edit", { fields: { due_date: day } }); el.dataset.due = day; n++;
        } else if (due && due !== last) { // o prazo mudou em outro lugar: a linha vai junto
          const key = `${keyOf(el)}:${due}`; // um administrador pode ter acabado de mudar a linha: confirma na próxima olhada
          if (E.team() && !twice.delete(key)) { twice.add(key); soon(6000); continue; }
          const to = cell(due);
          if (to) { const x = to === td ? el : carry(el, to); x.dataset.due = due; } else delete el.dataset.due;
          n++;
        }
      }
      if (n) E.changed();
    } catch { /* o api() já avisou */ } finally { busy = false; }
  }

  // ------------------------------------------------ abrir
  const opts = (el) => ({ who: () => reassign(el), drop: () => drop(el) });
  async function open(el) {
    await E.save();
    const i = (await ask([el]))?.[0];
    if (!i || !el.isConnected) return;
    const t = taskOf(el, i);
    if (t && !theirs(el)) {
      if (t.gone) { lost(el); return; }
      titles.set(keyOf(el), t.title);
      S.actions.openTask(t.id, { line: opts(el) });
    } else if (known(el, i)) {
      const who = people(t, i), r = t ? { ...t, id: `t${t.id}`, checklist: t.checklist || [], agenda: "me", status: "accepted", edit_state: t.done ? "done" : "", rev: 0, ack_rev: 0, reason: "", created_at: "" } : i.reqs[0];
      titles.set(keyOf(el), r.title);
      suggestSheet({ id: r.peer_id || "", nick: names([...new Set(who.map((x) => x.nick))]) }, r, () => S.actions.refresh(true), { group: who, ...opts(el), one: (x) => dropOne(el, x),
        note: i.via ? `Designada por ${i.me}. Você pode mudar porque é administrador.` : "",
        save: async (fields) => {
          const out = await change(el, i, "edit", { fields });
          if (!el.isConnected) return;
          if (textOf(el) === r.title && fields.title) setText(el, fields.title);
          titles.set(keyOf(el), fields.title);
          await settle(el, fields.due_date);
          if (out.later) toast("👑 Mudança enviada", `Vale assim que o Track de ${i.me} receber (segundos, se estiver aberto).`, { kind: "ok", ms: 4500 });
        } });
    } else if (i.inbox) {
      if (i.inbox.task_id) S.actions.openTask(i.inbox.task_id); else S.actions.openDemands("received");
    } else if (theirs(el) || (E.team() && el.dataset.task)) noWay(el, i);
    else lost(el);
  }
  function noWay(el, i) {
    const by = i?.owner_nick || "quem designou";
    if (i?.admin) toast("Ainda não recebi esta demanda", `O Track de ${by} precisa estar aberto e na versão 0.8.22.`, { ms: 5000 });
    else toast(el.dataset.to ? `Designada para ${el.dataset.to}` : "Demanda de outra pessoa", `Só ${by} e os administradores da equipe podem mudar.`, { ms: 4500 });
  }
  function lost(el) {
    modal("Não achei esta demanda", h("p", { style: { margin: 0 } }, `“${textOf(el)}” está marcada${el.dataset.to ? ` para ${el.dataset.to}` : ""}, mas este Track não tem o envio dela. Ela pode ter sido excluída, enviada por outra pessoa ou só ter copiado a marca da linha de cima.`), [
      ["Cancelar", null, "ghost"],
      ["Tirar a marca", () => { unmark(el); E.changed(); }],
      ["Designar", () => { setTimeout(() => reassign(el), 60); }, "primary"]]);
  }

  // ------------------------------------------------ trocar quem faz
  async function reassign(el) {
    await E.save();
    const i = (await ask([el]))?.[0];
    if (!i || !el.isConnected) return;
    if (theirs(el) && !known(el, i)) { noWay(el, i); return; }
    const t = taskOf(el, i), old = t || i.reqs[0] || null, day = dueOf(t, i) || dayOf(el), was = people(t, i).map((p) => p.id);
    if (old && over(t, i)) { toast("Esta demanda já foi concluída", "Escreva uma linha nova para designar de novo.", { ms: 4000 }); return; }
    const w = await E.askWho({ title: old?.title || textOf(el), day, now: { me: was.includes(me()), ids: was } });
    if (!w || !el.isConnected) return;
    E.hold(true);
    let r = null;
    try { r = await change(el, i, "who", { to: [...(w.me ? [me()] : []), ...w.to.map((p) => p.id)], fields: { title: w.title, due_date: w.day || null } }); }
    catch { return; } finally { E.hold(false); }
    if (!el.isConnected) return;
    put(el, "task", r.task ? String(r.task) : ""); put(el, "req", r.reqs.join(","));
    if (E.team()) put(el, "owner", i.via || me());
    if (textOf(el) === old?.title) setText(el, w.title);
    put(el, "to", [...(w.me ? [S.settings.team_nick] : []), ...w.to.map((p) => p.nick)].join(", "));
    el.classList.add("nb-sent");
    await settle(el, w.day);
    toast(`👤 Agora é de ${names([...(w.me ? ["você"] : []), ...w.to.map((p) => p.nick)])}`, r.later ? `Vale assim que o Track de ${i.me} receber.` : "Quem entrou e quem saiu recebe um aviso.", { kind: "ok", ms: 4000 });
  }
  /** Depois de criar ou trocar: nomes certos e a linha no dia do prazo. */
  async function settle(el, day) {
    const i = (await ask([el]))?.[0];
    if (i && el.isConnected && known(el, i)) dress(el, i);
    if (el.isConnected && dayOf(el)) {
      const to = day && day !== dayOf(el) ? cell(day) : null;
      if (to) el = carry(el, to);
      if (day && dayOf(el) === day) el.dataset.due = day; else delete el.dataset.due;
    }
    E.changed(); await E.save();
    await S.actions.refresh(true);
    return el;
  }

  // ------------------------------------------------ excluir
  async function dropOne(el, x) {
    const i = (await ask([el]))?.[0];
    if (!i || !el.isConnected || !await confirmBox(`Tirar ${x.nick}?`, `“${textOf(el)}” sai do Quadro de ${x.nick}, com aviso.`, "Tirar", true)) return;
    // a mesma pessoa duas vezes: ficar com ela uma vez só já tira a repetida
    const ids = people(taskOf(el, i), i).map((p) => p.id), twin = ids.filter((p) => p === x.id).length > 1;
    const to = [...new Set(ids)].filter((p) => twin || p !== x.id);
    let r;
    try { r = await change(el, i, "who", { to }); } catch { return; }
    if (!el.isConnected) return;
    put(el, "task", r.task ? String(r.task) : ""); put(el, "req", r.reqs.join(","));
    await settle(el, el.dataset.due);
    toast(`Saiu do Quadro de ${x.nick}`, textOf(el), { ms: 3000 });
  }
  async function drop(el) {
    await E.save();
    const i = (await ask([el]))?.[0];
    if (!i || !el.isConnected) return;
    if (!known(el, i)) { if (theirs(el)) noWay(el, i); else lost(el); return; }
    const t = taskOf(el, i), who = others(t, i);
    const go = async (line) => {
      try { await change(el, i, "drop"); } catch { soon(0); return; }
      if (el.isConnected) {
        if (line) {
          const box = E.planLine(el), td = el.closest("td"), out = box && textOf(box) === textOf(el) ? box : el;
          out.remove();
          if (td && ![...td.children].some((x) => !x.classList.contains("nb-dn"))) td.append(h("div", {}, h("br")));
        } else unmark(el);
        E.changed(); await E.save();
      }
      await S.actions.refresh(true);
      toast("🗑️ Demanda excluída", line ? "" : "O texto continua no calendário. Selecione para designar de novo.", { ms: 3500 });
    };
    modal(`Excluir “${textOf(el).slice(0, 60)}”?`, h("p", { style: { margin: 0 } },
      `${who.length ? `Sai do Quadro de ${names(who)}, com aviso.` : ""}${t && !i.via ? " Sai do seu Quadro e vai para Removidas." : ""} O que já foi concluído continua.`.trim()), [
      ["Cancelar", null, "ghost"], ["Excluir, mas deixar o texto", () => go(false)], ["Excluir e apagar a linha", () => go(true), "danger"]]);
  }

  // ------------------------------------------------ mouse: clicar abre, arrastar muda o dia
  /** A linha sob o mouse, só em cima do texto ou do nome (o resto do quadradinho continua para escrever). */
  function hit(e) {
    const x = e.target.closest?.(LINE);
    if (!x || !E.ed().contains(x)) return null;
    const el = outer(x);
    if (!el.closest(".nb-cal td")) return null;
    if (el.tagName === "SPAN") return el;
    const r = document.createRange(); r.selectNodeContents(el);
    const b = [...r.getClientRects()].filter((q) => q.width).at(-1);
    return b && (e.clientY < b.top || e.clientX <= b.right + 26 + (el.dataset.to || "").length * 7) ? el : null;
  }
  let dragged = false;
  function down(e) {
    dragged = false;
    if (e.button || e.shiftKey) return;
    const el = hit(e);
    if (!el) return;
    const x0 = e.clientX, y0 = e.clientY, sc = E.ed().closest(".nb-scroll");
    let ghost = null, box = null, over = null, roll = 0, last = e;
    const paint = () => {
      ghost.style.transform = `translate(${last.clientX + 10}px, ${last.clientY + 8}px)`;
      const td = document.elementFromPoint(last.clientX, last.clientY)?.closest?.(".nb-cal td:not(.nb-off)");
      over = td && E.ed().contains(td) && E.cellDate(td) ? td : null;
      box.hidden = !over;
      if (over) { const r = over.getBoundingClientRect(); Object.assign(box.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` }); }
    };
    const move = (ev) => {
      last = ev;
      if (!ghost) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
        dragged = true; E.hold(true);
        ghost = h("div", { class: "nb-ghost" }, textOf(el)); box = h("div", { class: "nb-dropbox", hidden: true });
        document.body.append(box, ghost); document.body.classList.add("nb-dragging");
        roll = setInterval(() => { // perto da borda: rola sozinho
          if (!sc) return;
          const r = sc.getBoundingClientRect(), d = last.clientY < r.top + 40 ? -14 : last.clientY > r.bottom - 40 ? 14 : 0;
          if (d) { sc.scrollTop += d; paint(); }
        }, 30);
      }
      paint();
    };
    const end = () => {
      clearInterval(roll); ghost?.remove(); box?.remove(); document.body.classList.remove("nb-dragging");
      if (ghost) E.hold(false);
      document.removeEventListener("pointermove", move); document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", end); document.removeEventListener("keydown", esc, true);
    };
    const up = () => { const to = ghost && over; end(); if (to && to !== el.closest("td")) moveTo(el, to); };
    const esc = (ev) => { if (ev.key === "Escape" && ghost) { ev.preventDefault(); ev.stopPropagation(); end(); } };
    document.addEventListener("pointermove", move); document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", end); document.addEventListener("keydown", esc, true);
  }
  async function moveTo(el, td) {
    const from = dayOf(el), day = E.cellDate(td);
    const i = (await ask([el]))?.[0];
    if (!i || !el.isConnected || !td.isConnected) return;
    if (!known(el, i)) { if (theirs(el)) noWay(el, i); else lost(el); return; }
    const t = taskOf(el, i), who = others(t, i), tell = S.settings.tell_edits !== false;
    if (over(t, i)) { toast("Esta demanda já foi concluída", "O dia dela não muda mais.", { ms: 3500 }); return; }
    E.hold(true);
    let x = el;
    try { x = carry(el, td); await change(x, i, "edit", { fields: { due_date: day } }); x.dataset.due = day; } catch { x = carry(x, cell(from) || td); } finally { E.hold(false); }
    E.changed(); await E.save();
    await S.actions.refresh(true);
    if (dayOf(x) !== day) return;
    toast(`📅 ${textOf(x).slice(0, 60)}: ${dm(from)} → ${dm(day)}`, who.length ? (tell ? `${names(who)} ${who.length > 1 ? "recebem" : "recebe"} um aviso.` : `O prazo mudou no Quadro de ${names(who)}, sem aviso.`) : "O prazo mudou no seu Quadro.", { kind: "ok", ms: 6000,
      actions: [["Desfazer", () => { const back = cell(from); if (x.isConnected && back) moveTo(x, back); }]] });
  }
  return { hit, down, open, reassign, drop, sync: soon, settle, all, unmark, wasDrag: () => dragged };
}

/** Enter no fim da linha, copiar e colar ou apagar o texto não podem repetir nem deixar uma marca solta. */
export function oneEach(ed, cellDate, caret) {
  const seen = new Map();
  for (const el of [...ed.querySelectorAll(LINE)]) {
    if (!el.isConnected) continue;
    if (!el.textContent.trim()) { unmark(el); continue; }
    const key = el.dataset.task || el.dataset.req;
    if (!key) continue;
    const was = seen.get(key);
    if (!was) { seen.set(key, el); continue; }
    if (was.contains(el)) continue;
    // duas iguais: fica a que está no dia combinado
    const td = el.closest("td"), home = el.dataset.due && td && cellDate(td) === el.dataset.due, w = was.closest("td");
    if (home && !(w && cellDate(w) === was.dataset.due)) { unmark(was); seen.set(key, el); } else unmark(el);
  }
  const cur = caret?.closest?.(LINE); // linha antiga, sem número: a de baixo nasceu com a marca da de cima
  if (cur && !cur.dataset.task && !cur.dataset.req) {
    const line = cur.closest("div, p, li"), up = line?.previousElementSibling, prev = up?.matches(LINE) ? up : up?.querySelector(LINE);
    if (prev && prev.dataset.to === cur.dataset.to && !prev.dataset.req) unmark(cur);
  }
}
/** Copiado (não recortado) ou levado para outra página: é texto novo, sem ligação. */
export function stripMarks(html, others = false) { // others = só as designadas por outra pessoa (mudar o dia dela é arrastando)
  const d = document.createElement("div"); d.innerHTML = html;
  d.querySelectorAll(LINE).forEach((el) => { if (!others || theirs(el)) unmark(el); });
  return d.innerHTML;
}
