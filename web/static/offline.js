// Track · janela "saiu do ar": a tela perdeu o programa (TRK-701). Só aparece depois de 3 tentativas seguidas,
// para uma falha de um instante não assustar; some sozinha quando ele responde.
import { S, copyText, errorText, h, myPet, toast } from "./core.js";
import { petPose } from "./mascot.js";
import { setMood } from "./petlife.js";

const TRIES = 3, GAP = 900, BACK = 2000;
let looking = false, box = null, hidden = false;
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

// qualquer resposta serve: o programa está vivo. 403 = é outra abertura dele (a tela precisa recarregar)
async function ping() {
  try { return (await fetch("/api/notices?since=999999999", { signal: AbortSignal.timeout(5000) })).status; } catch { return 0; }
}

/** Uma chamada ao programa falhou: confere e, se ele caiu mesmo, avisa. */
export async function lost(where = "") {
  if (looking) return;
  looking = true;
  for (let i = 0; i < TRIES; i++) {
    if (await ping()) { looking = false; return; }
    if (i < TRIES - 1) await wait(GAP);
  }
  show(where);
  let code;
  while (!(code = await ping())) await wait(BACK);
  looking = hidden = false;
  box?.remove(); box = null;
  if (code === 403) { location.reload(); return; }
  toast("🐾 O Track voltou", "Pode continuar de onde parou.", { ms: 3500, kind: "ok" });
  S.actions.refresh(true).catch(() => {});
}

const PLUG = `<svg viewBox="0 0 230 60" aria-hidden="true" fill="none" stroke-linecap="round" stroke-linejoin="round">
<path d="M4 42C30 60 52 20 84 34" stroke="var(--muted)" stroke-width="4"/><rect x="84" y="24" width="20" height="20" rx="6" fill="var(--accent)"/><path d="M104 29h9M104 39h9" stroke="var(--muted)" stroke-width="4"/>
<path d="M122 20l4-7M127 34h8M122 47l4 7" stroke="#ffb03a" stroke-width="3.500"/>
<rect x="146" y="22" width="22" height="24" rx="7" fill="var(--accent)" opacity=".55"/><path d="M168 34C196 46 206 14 226 28" stroke="var(--muted)" stroke-width="4"/></svg>`;

function show(where) {
  if (box || hidden || document.querySelector(".upd")) return; // atualizando: ele fecha de propósito
  const pet = myPet(168, "off-pet");
  if (pet.matches(".mascot")) petPose(pet, "sit", true);
  (pet.matches(".mascot") ? [pet] : pet.querySelectorAll(".mascot")).forEach((m) => { m.querySelector(".p-mood")?.remove(); m.classList.remove(...[...m.classList].filter((c) => /^(m-.*|sleep|glad|sad)$/.test(c))); setMood(m, "sad"); });
  const name = S.progress?.pet?.name || "Seu cachorro";
  const reopen = window.pywebview?.api?.reopen;
  const btn = (text, cls, onclick, title) => h("button", { type: "button", class: `btn ${cls}`, onclick, title }, text);
  const go = reopen ? btn("Reabrir o Track", "primary", async (e) => {
    const b = e.currentTarget; b.disabled = true; b.textContent = "Reabrindo…";
    const ok = await reopen().catch(() => false);
    if (!ok) { b.textContent = "Feche e abra pelo atalho"; }
  }) : null;
  box = h("div", { class: "off-wrap", role: "alertdialog", "aria-modal": "true", "aria-labelledby": "off-t", "aria-describedby": "off-d" },
    h("div", { class: "off-box" },
      pet, h("div", { class: "off-plug", html: PLUG }),
      h("h2", { id: "off-t" }, "Ops! O Track saiu do ar"),
      h("p", { id: "off-d" }, `${name} já está farejando o problema. O que estava salvo continua guardado neste computador.`),
      h("div", { class: "off-who" }, "💌 Entre em contato com o responsável pelo Track da sua área."),
      h("div", { class: "off-acts" }, go,
        btn("📋 Copiar erro", go ? "" : "primary", async (e) => {
          const b = e.currentTarget; // o aviso de sempre ficaria atrás desta janela
          await copyText(errorText({ code: "TRK-701", title: "A tela perdeu o contato com o programa", where }), "Erro copiado"); b.textContent = "✅ Copiado, é só colar";
        }),
        btn("Ver a tela", "ghost", () => { hidden = true; box.remove(); box = null; }, "Para copiar o que você estava escrevendo")),
      h("small", { class: "muted" }, "Se ele voltar, esta janela some sozinha · TRK-701")));
  document.body.append(box);
  box.querySelector("button").focus();
}

/** Fechou a janela para ver a tela e clicou em algo que precisa do programa. */
export const isDown = () => hidden;
