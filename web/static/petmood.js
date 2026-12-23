// Track · humor dos cachorros, um lugar só para a casinha, a visita, o Parque, o Escritório e o menu: o mesmo cachorro tem
// a mesma emoção em todo lugar. O meu segue o meu dia (`petMood`); num dia neutro, e sempre no do colega, é sorteado
// por dia. Do colega é brincadeira: não diz nada da pessoa. A cara de cada humor fica em petlife.js (FACE).
import { S, petAsleep, petMood, todayISO } from "./core.js";

const pick = (a) => a[Math.floor(Math.random() * a.length)];
export const MOOD = { glad: "😄 Animado", "m-calm": "😌 Tranquilo", "m-play": "🎾 Quer brincar", "m-cuddle": "🥰 Quer carinho", "m-hungry": "🦴 Com fome", wild: "😠 Bravo hoje", sad: "🥺 Cabisbaixo",
  "m-fire": "🔥 Pegando fogo", "m-pride": "😎 Orgulhoso", "m-anx": "😬 Ansioso", "m-miss": "🥺 Com saudade", "m-sleepy": "🥱 Com sono", sleep: "💤 Dormindo" };
const FEM = { Animado: "Animada", Tranquilo: "Tranquila", Bravo: "Brava", Cabisbaixo: "Cabisbaixa", Orgulhoso: "Orgulhosa", Ansioso: "Ansiosa" };
export const moodText = (kind, gender) => { const t = MOOD[kind] || MOOD.glad; return gender === "f" ? t.replace(/Animado|Tranquilo|Bravo|Cabisbaixo|Orgulhoso|Ansioso/, (w) => FEM[w]) : t; };

// o que ele responde ao carinho ou ao clique, e o que fala sozinho (curto: cabe no balão do Parque)
export const REPLY = { glad: ["Oba! Mais!", "Melhor do dia!", "Au au!"], "m-calm": ["Hmm… aí", "Continua…"], "m-play": ["E a bolinha?", "Joga algo!"], "m-cuddle": ["Atrás da orelha!", "Mais, mais!"],
  "m-hungry": ["E um ossinho?", "Tem petisco?"], sad: ["Precisava disso", "Já tô melhor"], "m-fire": ["Ninguém segura!"], "m-pride": ["Viu só?"], "m-anx": ["Ufa…", "Respira comigo"], "m-miss": ["Você voltou!"], "m-sleepy": ["Só 5 minutinhos"] };
const WANT = { glad: ["Que dia bom!", "Tô feliz hoje!"], "m-calm": ["Que paz…", "Tá tão gostoso aqui"], "m-play": ["Joga a bolinha?", "Bora brincar?"], "m-cuddle": ["Faz um carinho?", "Vem cá, vem"],
  "m-hungry": ["Minha barriga roncou", "Sinto cheiro de ossinho"], sad: ["Me dá um abraço?"], "m-fire": ["Hoje ninguém segura!"], "m-pride": ["Que orgulho!"], "m-anx": ["Respira… e vai", "Vamos juntos?"],
  "m-miss": ["Que saudade!"], "m-sleepy": ["Que soninho…", "Uáááh…"] };
export const reply = (kind) => pick(REPLY[kind] || REPLY.glad);
export const want = (kind) => pick(WANT[kind] || WANT.glad);

// "surpresa": sorteado por dia e por cachorro (igual o dia todo)
const friends = new Set(); // já fez as pazes nesta sessão
export function isWild(p, d, n) {
  if (friends.has(p.id + (n ? d.id || n : ""))) return false;
  const t = d.temper || p.pet?.temper || "surprise";
  if (t !== "surprise") return t === "wild";
  let k = 7;
  for (const c of p.id + (n ? d.id || n : "") + todayISO()) k = (k * 31 + c.charCodeAt(0)) >>> 0;
  return k % 5 < 2;
}
export const befriend = (p, d, n) => { friends.add(p.id + (n ? d.id || n : "")); pleased.add(keyOf(p, d, n)); }; // vale no Parque e na visita

function dayMood(id) {
  let k = 11;
  for (const c of id + todayISO()) k = (k * 33 + c.charCodeAt(0)) >>> 0;
  return ["m-calm", "m-play", "m-cuddle", "m-hungry", "glad"][k % 5];
}
// ganhou o que queria (ossinho, brinquedo, carinho): fica animado até fechar o Track
const pleased = new Set();
const WISH = { "m-hungry": "treat", "m-play": "toy", "m-cuddle": "love" };
export const keyOf = (p, d, n) => `${p.id}/${n ? d.id || n : 0}`;
const myKey = (id) => `eu/${id || "1"}`;
/** `what` = treat | food | water | love | id do brinquedo. Devolve true se era isso que ele queria. */
export function please(key, kind, what) {
  if (!WISH[kind] || WISH[kind] !== ({ treat: "treat", food: "treat", love: "love", water: "" }[what] ?? "toy")) return false;
  pleased.add(key);
  return true;
}
export const pleaseMine = (id, kind, what) => please(myKey(id), kind, what);
const daily = (key) => (pleased.has(key) ? "glad" : dayMood(key));
/** Cachorro do colega. */
export const moodOf = (p, d, n = 0) => (isWild(p, d, n) ? "wild" : daily(keyOf(p, d, n)));
/** Cachorro meu, pelo id. `party` = tem visita em casa. */
export const myMood = (id = S.progress?.pet?.dog, party = false) => (petAsleep() ? "sleep" : petMood().kind || (party ? "glad" : daily(myKey(id))));
