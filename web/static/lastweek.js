// Track · destaques da semana passada, embaixo do Ranking: vencedor e outros três, com reações.
// Os números vêm prontos de `last_week` (team.py). A reação vai no arquivo de quem reage, como no pódio.
import { h, toast } from "./core.js";
import { sendFun } from "./podiumfun.js";

const BEST = {
  win: ["🏆", "Vencedor da semana passada"],
  month: ["👑", "Vencedor do mês"],
  done: ["✅", "Mais tarefas concluídas"],
  rise: ["📈", "Quem mais cresceu"],
  day: ["⚡", "Maior dia"],
  best: ["🌟", "Melhor semana até hoje"],
};
const REACT = { w_wow: ["😱", "Surpresa"], w_yay: ["🥳", "Parabéns"], w_rigged: ["🍯", "Marmelada"] };
const DAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const dm = (iso) => iso.slice(8, 10) + "/" + iso.slice(5, 7);

function detail(b) {
  if (b.key === "win") return [`${b.n} XP`, b.row > 1 ? `${b.row}ª semana seguida` : b.lead ? `${b.lead} na frente` : b.ids.length > 1 ? "empate" : ""];
  if (b.key === "month") return [`${b.n} XP`, b.lead ? `${b.lead} na frente` : b.ids.length > 1 ? "empate" : ""];
  if (b.key === "best") return b.ids.length > 1 ? ["Recorde pessoal", "de cada um"] : [`${b.n} XP`, `antes, ${b.prev}`];
  if (b.key === "rise") return [`+${b.n} XP`, "na semana"];
  return [`${b.n} ${b.n === 1 ? "tarefa" : "tarefas"}`, b.d ? `${DAYS[new Date(b.d + "T12:00").getDay()]}, ${dm(b.d)}` : ""];
}

export function lastWeek(c, { name, dog }) {
  const { r, me } = c;
  if (!r.last) return null;
  const by = Object.fromEntries(r.people.map((p) => [p.id, p]));
  const card = (b) => {
    if (!BEST[b.key]) return null;
    const who = b.ids.map((i) => by[i]).filter(Boolean);
    if (!who.length) return null;
    if (b.key === "best") who.sort((x, y) => !!y.me - !!x.me);
    const [ic, t0] = BEST[b.key], many = who.length > 1, big = b.key === "win" || b.key === "month";
    const title = big && many ? t0.replace("Vencedor", "Vencedores") : t0, [main, sub] = detail(b);
    const mine = who.some((p) => p.me), can = r.play && who.some((p) => p.play && !p.me);
    const chip = ([kind, [emoji, label]]) => {
      const from = b.react[kind] || [], on = from.includes(me?.id);
      if (!can && !from.length) return null;
      const names = from.map((i) => (i === me?.id ? "você" : by[i]?.nick || "?")).join(", ");
      return h("button", { type: "button", class: "lw-re" + (on ? " on" : ""), disabled: !can, "aria-pressed": String(on),
        title: label + (names ? `: ${names}` : "") + (on ? " (clique para tirar)" : ""), "aria-label": `${label}: ${title}${from.length ? `, ${from.length}` : ""}`,
        onclick: async () => {
          const res = await sendFun(who.find((p) => !p.me).id, kind, { ref: b.key });
          if (!res) return;
          if (res.on && res.old) toast(`${emoji} ${label}`, `${who.find((p) => !p.me).nick} só vai ver quando atualizar o Track.`, { ms: 2600, kind: "ok" });
          c.redo();
        } }, emoji, big ? h("span", {}, label) : null, from.length ? h("b", {}, String(from.length)) : null);
    };
    const chips = r.play ? Object.entries(REACT).map(chip).filter(Boolean) : [];
    return h("li", { class: `lw-it ${big ? "big " : ""}${b.key}` },
      h("small", { class: "lw-t" }, `${ic} ${b.key === "month" ? title.replace("do mês", `de ${MONTHS[+b.ref.slice(6, 8) - 1]}`) : title}`),
      h("div", { class: "lw-who" }, dog(who[0], big ? 56 : 40),
        h("div", {}, h("div", { class: "lw-n" }, name(who[0]), who.length > 1 ? h("span", { title: who.slice(1).map((p) => p.nick).join(", ") }, who.length === 2 ? ` e ${c.names(who[1])[0]}` : ` e mais ${who.length - 1}`) : null, mine ? h("small", { class: "rk-you" }, "você") : null),
          h("div", { class: "lw-v" }, h("b", {}, main), sub ? h("small", { class: "muted" }, ` · ${sub}`) : null))),
      chips.length ? h("div", { class: "lw-res", role: "group", "aria-label": "Reagir" }, chips) : mine && r.play ? h("small", { class: "muted" }, "Ninguém reagiu ainda") : null);
  };
  return h("section", { class: "rk-card lw", "aria-label": "Destaques da semana passada" },
    h("div", { class: "lw-h" }, h("b", {}, "🏁 Semana passada"), h("small", { class: "muted" }, `${dm(r.last.start)} a ${dm(r.last.end)}`),
      r.last.team ? h("span", { class: "lw-team", title: `O recorde era ${r.last.team.prev}` }, `🚀 Recorde da equipe: ${r.last.team.n} tarefas`) : null),
    grid(r.last.items.map(card).filter(Boolean)));
}

// sem buraco no fim: quem venceu ocupa 2 lugares (o mês também, se sobrar) e as linhas ficam cheias
function grid(cards) {
  const month = cards.some((c) => c.classList.contains("month"));
  let n = cards.length + 1;
  const wide = n === 7 && month;
  if (wide) n++;
  return h("ul", { class: "lw-list" + (wide ? " wide" : "") + (cards.length % 2 ? " odd" : ""), style: { "--n": n <= 5 ? n : n === 6 ? 3 : 4 } }, cards);
}
