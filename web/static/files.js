// Track · anexos da tarefa (files.py): um arquivo copiado para o Track ou o caminho de onde ele está.
// Tarefa sugerida por alguém: quem sugeriu recebe tudo junto quando ela for concluída.
import { S, api, h, icon, toast } from "./core.js";
import { suggestedBy } from "./comment.js";

const MAX_MB = 300; // igual a files.py
const EMOJI = [[/\.(xls[xmb]?|csv)$/i, "📊"], [/\.(docx?|txt|md|rtf)$/i, "📝"], [/\.(pptx?|potx)$/i, "📽️"], [/\.pdf$/i, "📕"], [/\.(png|jpe?g|gif|webp|bmp)$/i, "🖼️"], [/\.(zip|7z|rar)$/i, "🗜️"], [/\.pbi[xt]$/i, "📈"]];
const look = (f) => (f.kind === "link" ? (/^https?:/i.test(f.path) ? "🔗" : "📁") : EMOJI.find(([re]) => re.test(f.name))?.[1] || "📄");
const sizeTxt = (n) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0).replace(".", ",")} MB`);
export const openFile = (f, folder = false) => api("POST", `/api/files/${f.id}/open`, { folder }).catch(() => {}); // o api() já avisou

/** Um anexo que abre no clique. `f.here` = false: ainda está vindo pela rede. */
export function fileChip(f) {
  const away = f.here === false;
  return h("button", { type: "button", class: "fl-chip", disabled: away, title: away ? "Chegando pela rede…" : f.path || `Abrir ${f.name}`, onclick: (e) => { e.stopPropagation(); openFile(f); } },
    h("span", { "aria-hidden": "true" }, look(f)), h("span", { class: "fl-n" }, f.name), h("small", {}, away ? "chegando…" : f.kind === "file" ? sizeTxt(f.size) : ""));
}

async function send(tid, file) {
  if (file.size > MAX_MB * 1048576) {
    toast("Arquivo grande demais", `${file.name} passa de ${MAX_MB} MB. Salve na rede e cole aqui o caminho da pasta.`, { kind: "bad", ms: 8000 });
    return null;
  }
  let res;
  try { res = await fetch(`/api/tasks/${tid}/files?name=${encodeURIComponent(file.name)}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file }); }
  catch { toast("Não anexou", `Não consegui ler ${file.name}. Pasta inteira não dá: cole o caminho dela.`, { kind: "bad", ms: 7000 }); return null; }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) { toast("Não anexou", out.detail || "Tente de novo.", { kind: "bad", ms: 8000 }); return null; }
  return out;
}

/** Bloco da ficha. `box.drop(ficha)` = onde dá para soltar arquivos arrastados. */
export function filesBox(t) {
  let items = t.files || [], busy = "";
  const box = h("div", { class: "fl" });
  const pick = h("input", { type: "file", multiple: true, hidden: true, onchange: () => { add([...pick.files]); pick.value = ""; } });
  const way = h("input", { type: "text", class: "fl-in", maxlength: "1000", spellcheck: "false", placeholder: "ou cole o caminho da pasta ou um link e aperte Enter", "aria-label": "Caminho da pasta, do arquivo ou link",
    onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); keep(); } } });
  const who = suggestedBy(t);
  const hint = who ? `${who} recebe ${t.completed_at ? "em instantes" : "quando você concluir a tarefa"}.` : t.share_id ? "Ficam só com você: na demanda dividida, cole o caminho da pasta nas anotações." : "";
  const done = async (out) => { if (out) items = out.files; draw(); await S.actions.refresh(true); };

  async function add(files) {
    if (busy || !files.length) return;
    let last = null;
    for (const f of files) { busy = `Copiando ${f.name}…`; draw(); last = (await send(t.id, f)) || last; if (last) items = last.files; }
    busy = "";
    await done(last);
  }
  async function keep() {
    if (!way.value.trim()) { way.focus(); return; }
    let out;
    try { out = await api("POST", `/api/tasks/${t.id}/links`, { path: way.value }); } catch { way.focus(); return; } // o api() já avisou
    way.value = "";
    if (out.only_here && who) toast("Esse caminho é do seu computador", `${who} não vai conseguir abrir. Use uma pasta da rede ou anexe o arquivo.`, { ms: 8000 });
    await done(out);
    way.focus();
  }
  function draw() {
    box.replaceChildren(...items.map((f) => h("div", { class: "fl-r" }, fileChip(f),
      f.kind === "file" ? h("button", { type: "button", class: "icon-btn", title: "Mostrar na pasta", "aria-label": `Mostrar ${f.name} na pasta`, onclick: () => openFile(f, true) }, "📂") : null,
      h("button", { type: "button", class: "icon-btn", title: "Tirar da tarefa", "aria-label": `Tirar ${f.name} da tarefa`, onclick: async () => {
        try { await done(await api("DELETE", `/api/tasks/${t.id}/files/${f.id}`)); } catch { /* o api() já avisou */ }
      } }, icon("x", 13)))),
      busy ? h("div", { class: "muted fl-busy", role: "status" }, busy) : "",
      h("div", { class: "fl-add" }, h("button", { type: "button", class: "btn small", disabled: !!busy, onclick: () => pick.click() }, "📎 Anexar arquivo"), way, pick),
      hint ? h("small", { class: "muted" }, hint) : "");
  }
  draw();
  const files = (e) => e.dataTransfer?.types?.includes("Files");
  // na ficha toda: arquivo solto fora do lugar trocaria a tela do Track pelo arquivo
  box.drop = (sheet) => {
    sheet.addEventListener("dragover", (e) => { if (files(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; box.classList.add("over"); } });
    sheet.addEventListener("dragleave", (e) => { if (!sheet.contains(e.relatedTarget)) box.classList.remove("over"); });
    sheet.addEventListener("drop", (e) => { if (files(e)) { e.preventDefault(); box.classList.remove("over"); add([...e.dataTransfer.files]); } });
  };
  return box;
}
