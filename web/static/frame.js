// Track · barra de título própria (igual ao BAI): a janela abre sem a moldura do Windows e
// esta barra faz o papel dela: arrastar, maximizar com dois cliques, minimizar, fechar (vai
// para a bandeja) e mudar o tamanho pelas bordas. Só existe na janela do programa (pywebview);
// no navegador nada muda.
const FR = { api: null, max: false };
const ICON = {
  min: '<svg viewBox="0 0 12 12" width="12" height="12"><path d="M2 6.5h8" stroke="currentColor" stroke-width="1.2"/></svg>',
  max: '<svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.2"><rect x="2.5" y="2.5" width="7" height="7"/></svg>',
  restore: '<svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.2"><rect x="2.5" y="4" width="5.5" height="5.5"/><path d="M4 4V2.5h5.5V8H8"/></svg>',
  close: '<svg viewBox="0 0 12 12" width="12" height="12" stroke="currentColor" stroke-width="1.2"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7"/></svg>',
};

export function setupFrame() {
  const go = () => init().catch(() => {});
  window.addEventListener("pywebviewready", go);
  if (window.pywebview && window.pywebview.api) go();
}

export function frameTheme(theme) {
  try { window.pywebview?.api?.set_theme?.(theme); } catch { /* fora da janela */ }
}

// zoom da janela: Ctrl + rodinha é o do próprio WebView2 (o Track guarda); aqui volta ao guardado e Ctrl+0 zera
let zoomed = false;
async function zoomInit(api) {
  if (zoomed || !api?.zoom_apply) return;
  zoomed = true;
  zoomWatch(api);
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === "0" || e.code === "Numpad0")) { e.preventDefault(); api.zoom_set(1); }
  });
}

// mostra a porcentagem ao mudar (− 125% +), como no navegador; some sozinho
const STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5];
async function zoomWatch(api) {
  let dpr = 0, now = null, wait = 0, hide = 0, box = null;
  const step = (up) => { const z = up ? STEPS.find((s) => s > now + 0.01) : [...STEPS].reverse().find((s) => s < now - 0.01); if (z) api.zoom_set(z); };
  const later = () => { clearTimeout(hide); hide = setTimeout(() => { if (box.matches(":hover")) later(); else box.hidden = true; }, 2000); };
  const btn = (text, label, fn) => { const b = document.createElement("button"); b.type = "button"; b.textContent = text; b.title = label; b.setAttribute("aria-label", label); b.onclick = () => { fn(); later(); }; return b; };
  const show = () => {
    if (!box) {
      box = document.createElement("div");
      box.className = "zoom-tip";
      const pct = document.createElement("b");
      pct.setAttribute("role", "status");
      box.append(btn("−", "Diminuir a tela", () => step(false)), pct, btn("+", "Aumentar a tela", () => step(true)), btn("100%", "Voltar ao tamanho normal (Ctrl+0)", () => api.zoom_set(1)));
      document.body.append(box);
    }
    box.querySelector("b").textContent = `🔍 ${Math.round(now * 100)}%`;
    box.lastChild.hidden = Math.abs(now - 1) < 0.01;
    box.hidden = false;
    later();
  };
  window.addEventListener("resize", () => { // o zoom muda o devicePixelRatio; só mexer no tamanho da janela, não
    if (window.devicePixelRatio === dpr) return;
    dpr = window.devicePixelRatio;
    clearTimeout(wait);
    wait = setTimeout(async () => {
      const z = await api.zoom_now?.();
      if (!z || z === now) return; // mudou de monitor, não de zoom
      const first = now === null;
      now = z;
      if (!first) show();
    }, 40);
  });
  await api.zoom_apply();
  dpr = window.devicePixelRatio;
  now = (await api.zoom_now?.()) || now;
}

async function init() {
  const api = window.pywebview && window.pywebview.api;
  zoomInit(api);
  if (!api || !api.frame_info || FR.api) return;
  const info = await api.frame_info();
  if (!info || !info.custom) return;
  FR.api = api;
  FR.max = info.maximized;
  const root = document.documentElement;
  root.classList.add("custom-frame");
  if (info.rounded) root.classList.add("rounded");
  frameTheme(root.dataset.theme || "dark");

  const ctl = document.createElement("div");
  ctl.className = "winctl";
  ctl.innerHTML = `
    <button type="button" data-w="min" title="Minimizar" aria-label="Minimizar">${ICON.min}</button>
    <button type="button" data-w="max" title="Maximizar" aria-label="Maximizar">${ICON.max}</button>
    <button type="button" data-w="close" class="close" title="Fechar (continua na bandeja)" aria-label="Fechar">${ICON.close}</button>`;
  document.querySelector(".top").appendChild(ctl);
  ctl.querySelector('[data-w="min"]').addEventListener("click", () => api.frame_minimize());
  ctl.querySelector('[data-w="max"]').addEventListener("click", toggleMax);
  ctl.querySelector('[data-w="close"]').addEventListener("click", () => api.frame_close());

  ["n", "s", "e", "w", "ne", "nw", "se", "sw"].forEach((d) => {
    const el = document.createElement("div");
    el.className = `rz rz-${d}`;
    el.addEventListener("pointerdown", (ev) => frameDrag(ev, d));
    document.body.appendChild(el);
  });
  const isControl = (t) => t.closest("button, a, input, select, textarea, label, .winctl");
  for (const bar of document.querySelectorAll(".top, .brand")) {
    bar.addEventListener("pointerdown", (ev) => { if (!isControl(ev.target)) frameDrag(ev, "move"); });
    bar.addEventListener("dblclick", (ev) => { if (!isControl(ev.target)) toggleMax(); });
  }
  const topH = () => root.style.setProperty("--top-h", document.querySelector(".top").offsetHeight + "px");
  topH();
  addEventListener("resize", topH);
  syncMax();
}

async function toggleMax() {
  FR.max = await FR.api.frame_toggle_max();
  syncMax();
}

function syncMax() {
  document.documentElement.classList.toggle("frame-max", FR.max);
  const b = document.querySelector('.winctl [data-w="max"]');
  if (!b) return;
  b.title = FR.max ? "Restaurar" : "Maximizar";
  b.setAttribute("aria-label", b.title);
  b.innerHTML = FR.max ? ICON.restore : ICON.max;
}

// Arrastar (mode "move") ou mudar o tamanho por uma borda (n, s, e, w, ne...).
// As posições da tela vêm em pixels "da página"; a janela trabalha em pixels reais (× zoom).
function frameDrag(ev, mode) {
  if (ev.button !== 0 || !FR.api) return;
  if (mode !== "move" && FR.max) return;
  ev.preventDefault();
  const el = ev.currentTarget;
  try { el.setPointerCapture(ev.pointerId); } catch { /* ignora */ }
  const dpr = window.devicePixelRatio || 1;
  let sx = ev.screenX, sy = ev.screenY;
  let start = null, pending = null, busy = false, moved = false, restoring = false;
  FR.api.frame_rect().then((r) => { start = r; });
  const minW = 900 * dpr, minH = 600 * dpr;
  const flush = async () => {
    if (busy || !pending) return;
    busy = true;
    const p = pending; pending = null;
    try { await FR.api.frame_set(p[0], p[1], p[2], p[3]); } catch { /* ignora */ }
    busy = false;
    if (pending) flush();
  };
  const onMove = async (e) => {
    if (!start || restoring) return;
    const dx = Math.round((e.screenX - sx) * dpr), dy = Math.round((e.screenY - sy) * dpr);
    if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    moved = true;
    if (mode === "move") {
      if (FR.max) { // arrastou a janela maximizada: volta ao tamanho de antes sob o cursor
        restoring = true;
        const r = await FR.api.frame_restore_under(Math.round(e.screenX * dpr), Math.round(e.screenY * dpr));
        FR.max = false; syncMax();
        if (r) { start = r; sx = e.screenX; sy = e.screenY; }
        restoring = false;
        return;
      }
      pending = [start.x + dx, start.y + dy, start.w, start.h];
    } else {
      let { x, y, w, h } = start;
      if (mode.includes("e")) w = Math.max(minW, start.w + dx);
      if (mode.includes("s")) h = Math.max(minH, start.h + dy);
      if (mode.includes("w")) { w = Math.max(minW, start.w - dx); x = start.x + start.w - w; }
      if (mode.includes("n")) { h = Math.max(minH, start.h - dy); y = start.y + start.h - h; }
      pending = [x, y, w, h];
    }
    flush();
  };
  const onUp = () => {
    el.removeEventListener("pointermove", onMove);
    el.removeEventListener("pointerup", onUp);
    el.removeEventListener("pointercancel", onUp);
  };
  el.addEventListener("pointermove", onMove);
  el.addEventListener("pointerup", onUp);
  el.addEventListener("pointercancel", onUp);
}
