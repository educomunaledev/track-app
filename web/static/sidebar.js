// Track · menu lateral: largura arrastando a borda (dois cliques recolhe/abre) e modo "só ícones".
// Guardado neste PC: track.sidew (px) e track.sidemini ("1" = só ícones).
import { $, h } from "./core.js";

const MIN = 170, MAX = 360, SNAP = 120;  // arrastar abaixo de SNAP recolhe para só ícones
const app = () => $(".app");

export const sideMini = () => localStorage.getItem("track.sidemini") === "1";

export function setSideMini(on) {
  if (on) localStorage.setItem("track.sidemini", "1"); else localStorage.removeItem("track.sidemini");
  apply();
}
export const toggleSide = () => setSideMini(!sideMini());

function apply() {
  const a = app();
  if (!a) return;
  const w = Number(localStorage.getItem("track.sidew"));
  if (w) a.style.setProperty("--side-w", `${w}px`); else a.style.removeProperty("--side-w");
  a.classList.toggle("side-mini", sideMini());
  const t = $("#side-tog");
  if (t) {
    const label = sideMini() ? "Abrir o menu (Ctrl+\\)" : "Recolher o menu: só ícones (Ctrl+\\)";
    t.title = label; t.setAttribute("aria-label", label); t.setAttribute("aria-expanded", String(!sideMini()));
  }
  document.dispatchEvent(new CustomEvent("track:side"));
}

export function setupSide() {
  const side = $(".side");
  if (!side) return;
  const tog = h("button", { id: "side-tog", class: "side-tog", type: "button", onclick: toggleSide },
    h("span", { "aria-hidden": "true" }, "‹"));
  const sp = h("div", { class: "side-split", role: "separator", "aria-orientation": "vertical", tabindex: "0",
    "aria-label": "Largura do menu", title: "Arraste para mudar a largura · dois cliques recolhe ou abre" });
  sp.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    const x0 = e.clientX, start = side.getBoundingClientRect().width;
    sp.setPointerCapture(e.pointerId);
    sp.classList.add("on");
    const mv = (ev) => {
      const w = start + ev.clientX - x0;
      if (w < SNAP) { if (!sideMini()) setSideMini(true); return; }
      localStorage.setItem("track.sidew", String(Math.round(Math.max(MIN, Math.min(MAX, w)))));
      if (sideMini()) setSideMini(false); else apply();
    };
    const up = () => { sp.removeEventListener("pointermove", mv); sp.removeEventListener("pointerup", up); sp.classList.remove("on"); };
    sp.addEventListener("pointermove", mv);
    sp.addEventListener("pointerup", up);
  });
  sp.addEventListener("dblclick", toggleSide);
  sp.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleSide(); return; }
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    if (sideMini()) { if (e.key === "ArrowRight") setSideMini(false); return; }
    const w = side.getBoundingClientRect().width + (e.key === "ArrowLeft" ? -20 : 20);
    if (w < MIN) { setSideMini(true); return; }
    localStorage.setItem("track.sidew", String(Math.min(MAX, w)));
    apply();
  });
  side.append(tog, sp);
  apply();
}
