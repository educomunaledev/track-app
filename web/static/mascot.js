// Track · mascote do nível: um filhote (desenho próprio, SVG) que ganha acessórios a cada nível.
// Sem imagens externas (rede da empresa). Os nomes seguem gamification.LEVEL_TITLES.
import { dogArt, fitTo, garment, onCloth, shadowOf } from "./dogart.js";
import { belt, cape, faceAt, hatAt, snoutAt, spots, skirt, wings } from "./dogline.js";
import { grounded } from "./petground.js";

export const LEVELS = [
  ["Estagiário do caos", "Gravata torta, post-it na testa e papel para todo lado"],
  ["Organizador iniciante", "Boné de hélice, jardineira e a primeira prancheta em ordem"],
  ["Caçador de pendências", "Explorando a selva de tarefas com a lupa"],
  ["Domador de prazos", "Cartola, casaca e o despertador na coleira"],
  ["Mestre das listas", "Formatura na biblioteca, com a lista toda ticada"],
  ["Ninja da produtividade", "Capuz, espada nas costas e nenhum barulho"],
  ["Arquiteto do foco", "Capacete, colete e a obra inteira na planta"],
  ["Lenda do to-do", "Capa, máscara e a cidade salva dos atrasos"],
  ["Entidade da entrega", "Manto de estrelas e planetas girando em volta"],
  ["Divindade do Kanban", "Asas, coroa e cetro acima das nuvens"],
];

const INK = "#54291a";
let uid = 0;

const COLLAR = ["", "#3d7be0", "#8a5a2b", "#f08a24", "#7c5cff", "#2c2c2a", "#18a999", "#f5b82e", "#8f6bff", "#f5b82e"];

function paper(x, y, rot) {
  return `<g transform="translate(${x} ${y}) rotate(${rot})"><rect x="-10" y="-13" width="20" height="26" rx="2" fill="#fff" stroke="#c9c2b8" stroke-width="1.5"/>
  <path d="M-6 -6h12M-6 -1h12M-6 4h8" stroke="#b9b1a6" stroke-width="1.6" stroke-linecap="round"/></g>`;
}
function sparkle(x, y, r, c) {
  return `<path d="M${x} ${y - r}C${x + r * 0.18} ${y - r * 0.18} ${x + r * 0.18} ${y - r * 0.18} ${x + r} ${y}C${x + r * 0.18} ${y + r * 0.18} ${x + r * 0.18} ${y + r * 0.18} ${x} ${y + r}C${x - r * 0.18} ${y + r * 0.18} ${x - r * 0.18} ${y + r * 0.18} ${x - r} ${y}C${x - r * 0.18} ${y - r * 0.18} ${x - r * 0.18} ${y - r * 0.18} ${x} ${y - r}Z" fill="${c}"/>`;
}
function star(cx, cy, r, fill, stroke) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r;
    pts.push(`${(cx + rr * Math.cos(a)).toFixed(1)},${(cy + rr * Math.sin(a)).toFixed(1)}`);
  }
  return `<polygon points="${pts.join(" ")}" fill="${fill}" stroke="${stroke}" stroke-width="1.5" stroke-linejoin="round"/>`;
}

// Visual de cada nível: uma fantasia completa (cenário redondo, roupa, cabeça e objeto), para dar
// para reconhecer o nível de longe. Cada peça tem camada e lugar (head, face, neck, body, toy, bg);
// um item da loja no mesmo lugar fica no lugar da peça.
const s2 = (w = 2.2) => `stroke="${INK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`;
// cenário redondo com degradê próprio
const scene = (id, c1, c2, inner) => `<defs><linearGradient id="${id}sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>
  <g clip-path="url(#${id}bgc)"><rect width="200" height="200" fill="url(#${id}sky)"/>${inner}</g>`;
// roupa recortada no tronco
const suit = garment;
const check = (x, y, c = "#26a65b", w = 2.4) => `<path d="M${x} ${y}l3 3.4l5.5-7" stroke="${c}" stroke-width="${w}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
const NO_COLLAR = new Set([1, 4, 5, 6, 8, 9, 10]); // a roupa do nível já fecha no pescoço

const LEVEL_ART = {
  // 1 · mesa bagunçada, gravata torta e post-it na testa
  1: (id, put) => {
    put("back", "bg", scene(id, "#8b93a8", "#5d6478", `
      <path d="M0 156H200V200H0Z" fill="#7a5a44"/><path d="M0 156H200" stroke="#5c4232" stroke-width="3"/>
      <g fill="#f3f0e8" stroke="#b9b1a6" stroke-width="1.4"><path d="M4 156l3-13h36l2 13z"/><path d="M8 143l-3-11h37l1 11z"/><path d="M6 132l4-10h33l-2 10z"/><path d="M158 156l-2-12h40l2 12z"/><path d="M160 144l3-12h35l-2 12z"/></g>
      <path d="M84 8q10 12 -2 20t6 16" stroke="#4a5064" stroke-width="3" fill="none" opacity=".6" stroke-linecap="round"/>`));
    put("top", "bg", paper(26, 52, -24) + paper(176, 84, 18) + paper(20, 104, 14)
      + `<text x="156" y="46" font-size="38" font-weight="900" font-family="Segoe UI, sans-serif" fill="#ffd166" stroke="${INK}" stroke-width="1.6" transform="rotate(12 156 46)">?</text>`);
    put("cloth", "body", suit(id, "#f4f6fb", `<path d="M100 128V180" stroke="#c3cad8" stroke-width="2"/><path d="M72 172l12 10M124 168l14 8" stroke="#c3cad8" stroke-width="2"/>`));
    put("neck", "neck", `<path d="M76 122L100 138L122 122L128 132L104 146L72 134Z" fill="#fff" ${s2(1.8)}/>
      <g transform="rotate(16 100 138)"><path d="M93 135h14l-3 9h-8z" fill="#d94646" ${s2(1.8)}/><path d="M96 144h8l5 24l-9 8l-9-8z" fill="#d94646" ${s2(1.8)}/><path d="M94 156l12-5M93 164l14-6" stroke="#ffb3b3" stroke-width="2"/></g>`);
    put("top", "head", `<g transform="rotate(-9 92 46)"><rect x="76" y="28" width="30" height="27" rx="1.5" fill="#ffe066" stroke="#c9a21a" stroke-width="1.6"/><path d="M81 36h20M81 42h16M81 48h10" stroke="#a88410" stroke-width="2" stroke-linecap="round"/></g>
      <path d="M146 60c-4 6-6 9-6 12a6 6 0 0 0 12 0c0-3-2-6-6-12z" fill="#8fd3ff" stroke="#4aa3d8" stroke-width="1.2"/>`);
  },
  // 2 · primeiro dia organizado: boné de hélice, jardineira e prancheta
  2: (id, put) => {
    put("back", "bg", scene(id, "#bdeed3", "#6fd0a0", `
      <g fill="#fff" opacity=".9" stroke="#4fae82" stroke-width="1.6"><rect x="16" y="34" width="34" height="42" rx="4"/><rect x="152" y="44" width="34" height="42" rx="4"/><rect x="8" y="92" width="32" height="38" rx="4"/></g>
      ${check(22, 46)}${check(22, 60)}${check(158, 56)}${check(158, 70)}${check(14, 106)}
      <path d="M34 46h11M34 60h9M170 56h11M170 70h8M26 106h9" stroke="#9bb8aa" stroke-width="2.4" stroke-linecap="round"/>
      <ellipse cx="100" cy="206" rx="130" ry="34" fill="#4fb583"/>`));
    put("cloth", "body", suit(id, "#ffd166", `<path d="M-60 152H220V240H-60Z" fill="#2f7de0"/><rect x="80" y="140" width="40" height="30" rx="4" fill="#2f7de0" stroke="#1d57a5" stroke-width="2"/>
      <path d="M82 142L70 124M118 142L130 124" stroke="#2f7de0" stroke-width="8"/><rect x="90" y="150" width="20" height="12" rx="2" fill="none" stroke="#1d57a5" stroke-width="2"/>`, `<circle cx="84" cy="145" r="3" fill="#ffe89a" ${s2(1.2)}/><circle cx="116" cy="145" r="3" fill="#ffe89a" ${s2(1.2)}/>`));
    put("top", "head", `<path d="M62 52C62 20 138 20 138 52Z" fill="#ff5d5d"/><path d="M82 27C74 34 72 44 72 52H90C90 42 92 32 98 25Z" fill="#ffd54a"/><path d="M118 27C126 34 128 44 128 52H110C110 42 108 32 102 25Z" fill="#3d9df2"/>
      <path d="M62 52C62 20 138 20 138 52Z" fill="none" ${s2()}/><path d="M56 52C76 44 124 44 144 52C138 62 62 62 56 52Z" fill="#26a65b" ${s2(2)}/>
      <path d="M100 26V14" ${s2(3)}/><ellipse cx="86" cy="12" rx="15" ry="5" fill="#ffd54a" ${s2(1.8)} transform="rotate(-8 86 12)"/><ellipse cx="114" cy="12" rx="15" ry="5" fill="#ff5d5d" ${s2(1.8)} transform="rotate(8 114 12)"/><circle cx="100" cy="13" r="4" fill="#fff" ${s2(1.6)}/>`);
    put("top", "toy", `<g transform="translate(160 158) rotate(10)"><rect x="-19" y="-25" width="38" height="50" rx="4" fill="#b87a42" ${s2()}/><rect x="-14" y="-18" width="28" height="39" rx="1.5" fill="#fff"/>
      <rect x="-8" y="-29" width="16" height="9" rx="3" fill="#c8ccd4" ${s2(1.6)}/>${check(-11, -8)}${check(-11, 3)}${check(-11, 14)}<path d="M1 -8h9M1 3h9M1 14h7" stroke="#aab2c2" stroke-width="2.4" stroke-linecap="round"/></g>`);
  },
  // 3 · explorador na selva, farejando com a lupa
  3: (id, put) => {
    put("back", "bg", scene(id, "#ffe29a", "#8fbf5a", `<circle cx="152" cy="42" r="20" fill="#fff3c4"/>
      <path d="M-10 128C30 96 60 122 96 106S170 96 214 122V210H-10Z" fill="#5f9a45"/>
      <g fill="#2f6b3a"><path d="M-6 8C30 8 48 30 52 58C34 46 12 46 -6 58Z"/><path d="M206 60C176 62 160 80 156 104C172 94 190 96 206 106Z"/><path d="M-6 92C18 90 34 104 38 126C22 118 8 120 -6 128Z"/></g>
      <g stroke="#1e4a28" stroke-width="2" fill="none" opacity=".7"><path d="M-4 20C20 24 38 40 50 56M204 72C186 76 168 88 158 102M-4 102C14 104 28 112 37 125"/></g>
      <ellipse cx="100" cy="206" rx="130" ry="32" fill="#3f7a3a"/>`));
    put("cloth", "body", suit(id, "#d8b878", `<path d="M100 128V180" stroke="#9a7a42" stroke-width="2.4"/><path d="M64 136L96 180" stroke="#6b4a2b" stroke-width="7"/>
      <rect x="112" y="148" width="20" height="17" rx="2.5" fill="#c9a562" stroke="#8a6a36" stroke-width="2"/><path d="M112 154h20" stroke="#8a6a36" stroke-width="2"/><rect x="66" y="150" width="17" height="15" rx="2.5" fill="#c9a562" stroke="#8a6a36" stroke-width="2"/>`));
    put("neck", "neck", `<path d="M70 118C84 132 116 132 130 118L134 129C122 140 78 140 66 129Z" fill="#d9482b" ${s2(2)}/><path d="M92 134l8 18l9-18z" fill="#d9482b" ${s2(2)}/><g fill="#fff"><circle cx="82" cy="130" r="2"/><circle cx="118" cy="130" r="2"/><circle cx="100" cy="140" r="2"/></g>`);
    put("top", "head", `<path d="M62 48C62 12 138 12 138 48Z" fill="#e9d3a0" ${s2()}/><path d="M100 21V44M82 24C76 30 74 38 74 46M118 24C124 30 126 38 126 46" stroke="#bd9f62" stroke-width="2" fill="none"/>
      <rect x="62" y="40" width="76" height="9" fill="#7a5230"/><path d="M42 54C56 42 144 42 158 54C150 64 50 64 42 54Z" fill="#dcc188" ${s2()}/><circle cx="100" cy="20" r="4" fill="#bd9f62" ${s2(1.6)}/>`);
    put("top", "toy", `<path d="M166 156L186 182" stroke="${INK}" stroke-width="13" stroke-linecap="round"/><path d="M166 156L186 182" stroke="#8a4f24" stroke-width="8.5" stroke-linecap="round"/>
      <circle cx="152" cy="138" r="22" fill="#cdeeff" fill-opacity=".72" stroke="${INK}" stroke-width="8"/><circle cx="152" cy="138" r="22" fill="none" stroke="#f0b93a" stroke-width="4.5"/>
      ${check(147, 139, "#26a65b", 3.4)}<path d="M139 130a14 14 0 0 1 9-7" stroke="#fff" stroke-width="3.4" fill="none" stroke-linecap="round"/>`);
  },
  // 4 · domador no picadeiro: cartola, casaca vermelha e o despertador domado
  4: (id, put) => {
    const tent = [];
    for (let i = 0; i < 12; i += 2) tent.push(`<path d="M100 -20L${-80 + i * 30} 130L${-50 + i * 30} 130Z" fill="#ffe9c2"/>`);
    put("back", "bg", scene(id, "#c93a45", "#c93a45", `${tent.join("")}<path d="M-4 118q13 14 26 0t26 0t26 0t26 0t26 0t26 0t26 0t26 0V100H-4Z" fill="#f5b82e" stroke="#b07a10" stroke-width="2"/>
      <path d="M0 126H200V200H0Z" fill="#6d2030"/><ellipse cx="100" cy="196" rx="112" ry="26" fill="#e8c07a"/><ellipse cx="100" cy="196" rx="112" ry="26" fill="none" stroke="#f5b82e" stroke-width="5"/>`));
    put("cloth", "body", suit(id, "#d8232f", `<path d="M86 124L100 156L114 124Z" fill="#fff"/><path d="M86 126L94 180M114 126L106 180" stroke="#f5c542" stroke-width="4"/><path d="M94 156H106V182H94Z" fill="#2c2c2a"/>
      <path d="M74 146h10M72 156h12M72 166h13M116 146h10M116 156h12M115 166h13" stroke="#f5c542" stroke-width="3.4" stroke-linecap="round"/>`));
    put("neck", "neck", `<path d="M100 132L80 122V142ZM100 132L120 122V142Z" fill="#2c2c2a" ${s2(1.8)}/><circle cx="100" cy="132" r="5" fill="#f5c542" ${s2(1.6)}/>`);
    put("top", "head", `<g transform="translate(1 6) rotate(-7 100 40)"><path d="M70 46L65 2H135L130 46Z" fill="#26262c" ${s2()}/><path d="M69.5 42L68 28H132L130.500 42Z" fill="#d8232f"/><ellipse cx="100" cy="2" rx="35" ry="6" fill="#3a3a44" ${s2(2)}/>
      <path d="M46 46C58 56 142 56 154 46C156 38 146 40 130 44C112 48 88 48 70 44C54 40 44 38 46 46Z" fill="#26262c" ${s2()}/><path d="M76 10l3 14" stroke="#fff" stroke-width="3.4" opacity=".35" stroke-linecap="round"/></g>`);
    put("top", "toy", `<g transform="translate(160 160) rotate(8)"><circle cx="-13" cy="-20" r="8" fill="#f5c542" ${s2(2)}/><circle cx="13" cy="-20" r="8" fill="#f5c542" ${s2(2)}/><path d="M-11 19l-6 8M11 19l6 8" ${s2(3.4)}/>
      <circle r="23" fill="#3d9df2" ${s2()}/><circle r="17.500" fill="#fff"/><path d="M0 -11V0l8 5" stroke="${INK}" stroke-width="3" fill="none" stroke-linecap="round"/><circle r="2.400" fill="${INK}"/></g>`);
  },
  // 5 · formatura na biblioteca, com a lista toda ticada
  5: (id, put) => {
    const cols = ["#e2574c", "#3d9df2", "#f5b82e", "#26a65b", "#a06bff", "#ef7fb0", "#18a999"];
    const shelf = (y, off) => { let x = -2, s = ""; for (let i = 0; i < 17; i++) { const w = 9 + ((i * 7 + off) % 5), hh = 30 + ((i * 11 + off) % 11); s += `<rect x="${x}" y="${y - hh}" width="${w}" height="${hh}" fill="${cols[(i + off) % 7]}" stroke="#3b2418" stroke-width="1.4"/>`; x += w; } return s + `<rect x="0" y="${y}" width="200" height="7" fill="#8a5a34" stroke="#3b2418" stroke-width="1.4"/>`; };
    put("back", "bg", scene(id, "#5a3a28", "#3f281b", `${shelf(48, 0)}${shelf(100, 3)}${shelf(152, 5)}<rect y="159" width="200" height="41" fill="#6e4630"/>`));
    put("cloth", "body", suit(id, "#5a35b5", `<path d="M82 124L100 152L118 124Z" fill="#fff"/><path d="M80 124L92 182M120 124L108 182" stroke="#f5c542" stroke-width="8"/><path d="M66 150q-4 14 -2 28M134 150q4 14 2 28" stroke="#42248c" stroke-width="3" fill="none"/>`));
    put("top", "face", `<circle cx="80" cy="79" r="17" fill="#fff" fill-opacity=".16" stroke="#2b1c14" stroke-width="4.5"/><circle cx="120" cy="79" r="17" fill="#fff" fill-opacity=".16" stroke="#2b1c14" stroke-width="4.5"/>
      <path d="M97 77q3-3 6 0M63 75l-11-4M137 75l11-4" stroke="#2b1c14" stroke-width="4.5" fill="none" stroke-linecap="round"/>`);
    put("top", "head", `<path d="M68 34V52C80 60 120 60 132 52V34Z" fill="#2f1c6b" ${s2()}/><path d="M100 6L162 28L100 50L38 28Z" fill="#42248c" ${s2()}/>
      <path d="M100 28L150 34V58" stroke="#f5c542" stroke-width="3.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M144 56h12l2 18h-16z" fill="#f5c542" ${s2(1.8)}/><circle cx="100" cy="28" r="4" fill="#f5c542" ${s2(1.4)}/>`);
    put("top", "toy", `<g transform="translate(164 152) rotate(6)"><path d="M-17 -34H17V30H-17Z" fill="#fff8e6" ${s2()}/><rect x="-21" y="-39" width="42" height="9" rx="4.500" fill="#ecd6a4" ${s2(1.8)}/><rect x="-21" y="26" width="42" height="9" rx="4.500" fill="#ecd6a4" ${s2(1.8)}/>
      ${[-22, -10, 2, 14].map((y) => check(-12, y)).join("")}<path d="M1 -22h11M1 -10h9M1 2h11M1 14h8" stroke="#b7a98a" stroke-width="2.600" stroke-linecap="round"/></g>`);
  },
  // 6 · ninja: capuz, quimono preto, espada nas costas e lua vermelha
  6: (id, put) => {
    put("back", "bg", scene(id, "#1c1538", "#5a1f3d", `<circle cx="100" cy="80" r="66" fill="#ef4444"/><circle cx="100" cy="80" r="66" fill="#ff8a5c" opacity=".35"/>
      <g stroke="#0f2a22" stroke-width="9" stroke-linecap="round"><path d="M16 210V-10M36 210V30M184 210V-10"/></g><g stroke="#2d6a4f" stroke-width="3"><path d="M11 40h10M11 86h10M11 132h10M31 70h10M31 118h10M179 34h10M179 84h10M179 134h10"/></g>
      <g fill="#1f5a43"><path d="M16 52q22 -4 30 12q-20 2 -30 -12zM184 60q-22 -6 -32 10q22 4 32 -10zM36 92q18 0 22 14q-16 0 -22 -14z"/></g>
      <path d="M-6 176L40 152L70 168L110 150L150 170L206 148V210H-6Z" fill="#120d26"/>`));
    put("back", "toy", `<g class="k-sword" transform="rotate(38 150 110)"><rect x="145" y="44" width="10" height="34" rx="4" fill="#26262c" ${s2(1.8)}/><path d="M146 50l8 6M146 58l8 6M146 66l8 6" stroke="#ef4444" stroke-width="2.400"/><rect x="138" y="77" width="24" height="7" rx="3" fill="#f5c542" ${s2(1.8)}/><rect x="145" y="84" width="10" height="84" rx="4" fill="#7a1f2b" ${s2(1.8)}/></g>`);
    put("cloth", "body", suit(id, "#26262f", `<path d="M78 120L104 160L128 120" stroke="#ef4444" stroke-width="6" fill="none"/><path d="M104 158L96 182" stroke="#4a4a58" stroke-width="3"/><path d="M-60 160H220V171H-60Z" fill="#ef4444"/>`, `<path d="M98 166l-9 18l9 2l4-18M104 166l7 18l-8 3l-4-19" fill="#ef4444" ${s2(1.6)}/>`));
    put("top", "head", `<path d="M146 60c16-12 28-18 40-12c-8 10-20 16-34 18z" fill="#ef4444" ${s2(1.8)}/><path d="M148 66c16 0 28 8 34 22c-14-2-26-8-34-16z" fill="#c62f38" ${s2(1.8)}/>
      <path d="M100 28C138 28 156 54 154 84C153 98 147 110 138 118C142 104 143 92 138 82C132 62 118 64 100 64C82 64 68 62 62 82C57 92 58 104 62 118C53 110 47 98 46 84C44 54 62 28 100 28Z" fill="#26262f" ${s2()}/>
      <path d="M62 42C74 33 88 31 100 31" stroke="#fff" stroke-width="3.400" opacity=".25" fill="none" stroke-linecap="round"/>
      <path d="M49 60C70 46 130 46 151 60L152 72C130 58 70 58 48 72Z" fill="#ef4444" ${s2(2)}/><rect x="80" y="46" width="40" height="18" rx="4" fill="#dfe4ee" stroke="#5f6676" stroke-width="2"/>${check(95, 55, "#3b4254", 3.4)}`);
    put("top", "toy", `<g transform="translate(30 152) rotate(18)"><path d="M0 -22L6 -6L22 0L6 6L0 22L-6 6L-22 0L-6 -6Z" fill="#dfe4ee" stroke="#3b4254" stroke-width="2.200" stroke-linejoin="round"/><circle r="4" fill="#3b4254"/></g>`);
  },
  // 7 · obra: capacete, colete refletivo e planta azul no fundo
  7: (id, put) => {
    const g = []; for (let i = 10; i < 200; i += 18) g.push(`M${i} 0V200M0 ${i}H200`);
    put("back", "bg", scene(id, "#2b6fd6", "#1a4a9c", `<path d="${g.join("")}" stroke="#8fc0ff" stroke-width="1" opacity=".4"/>
      <g fill="none" stroke="#fff" stroke-width="2.600" opacity=".92"><path d="M10 168V78H44V168M10 96H44M10 114H44M10 132H44M27 78V168"/><path d="M160 168V22M172 168V22M160 22L172 40L160 58L172 76L160 94L172 112L160 130L172 148"/><path d="M196 26H104L166 10ZM116 26V48"/><rect x="108" y="48" width="16" height="11"/></g>
      <path d="M0 170H200V200H0Z" fill="#e8892b"/><path d="M-10 200l22-30h20l-22 30zM36 200l22-30h20l-22 30zM82 200l22-30h20l-22 30zM128 200l22-30h20l-22 30zM174 200l22-30h20l-22 30z" fill="#2c2c2a"/>`));
    put("cloth", "body", suit(id, "#ff7a1a", `<path d="M88 124L100 182L112 124Z" fill="#3b6fb5"/><path d="M100 124V182" stroke="#274f88" stroke-width="2"/><path d="M76 120L82 182M124 120L118 182" stroke="#e9ff70" stroke-width="8"/><path d="M-60 158H88M112 158H220" stroke="#e9ff70" stroke-width="8"/>`));
    put("top", "head", `<path d="M54 54C50 8 150 8 146 54Z" fill="#ffcf33" ${s2()}/><path d="M88 18C86 30 86 42 86 52H114C114 42 114 30 112 18Z" fill="#ffe27a" stroke="#d99e10" stroke-width="2"/>
      <path d="M44 54C60 44 140 44 156 54C158 64 146 62 130 60C112 58 88 58 70 60C54 62 42 64 44 54Z" fill="#f5b51f" ${s2()}/><path d="M64 42a34 34 0 0 1 14-18" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round" opacity=".75"/>`);
    put("top", "toy", `<g transform="translate(160 158) rotate(-38)"><rect x="-34" y="-11" width="68" height="22" rx="11" fill="#5fb0ff" ${s2()}/><ellipse cx="33" cy="0" rx="6" ry="11" fill="#e4f2ff" ${s2(1.8)}/><circle cx="33" cy="0" r="3" fill="#5fb0ff"/><path d="M-22 -4h34M-22 3h24" stroke="#e4f2ff" stroke-width="2.200" stroke-linecap="round"/><rect x="-10" y="-11" width="7" height="22" fill="#ef4444" ${s2(1.4)}/></g>`);
  },
  // 8 · super-herói: capa grande, máscara e estrela no peito
  8: (id, put) => {
    const r = []; for (let i = 0; i < 14; i++) { const a = (i * Math.PI) / 7; r.push(`<path d="M100 96L${(100 + 180 * Math.cos(a)).toFixed(0)} ${(96 + 180 * Math.sin(a)).toFixed(0)}L${(100 + 180 * Math.cos(a + 0.22)).toFixed(0)} ${(96 + 180 * Math.sin(a + 0.22)).toFixed(0)}Z" fill="#ffe14d"/>`); }
    put("back", "bg", scene(id, "#ff9f1c", "#ff6b35", `${r.join("")}<path d="M-4 210V142H14V122H36V150H50V134H66V166H134V130H152V148H164V112H186V140H204V210Z" fill="#3a1d5c"/>
      <g fill="#ffe14d"><path d="M18 130h5v6h-5zM27 130h5v6h-5zM18 144h5v6h-5zM168 120h5v6h-5zM177 120h5v6h-5zM177 134h5v6h-5zM138 140h5v6h-5z"/></g>`));
    put("back", "body", `<path d="M66 122C30 136 8 166 10 194C26 186 34 192 46 197H154C166 192 174 186 190 194C192 166 170 136 134 122Z" fill="url(#${id}cape)" ${s2()}/><path d="M52 144c-14 16-20 32-22 46M148 144c14 16 20 32 22 46" stroke="#7d1616" stroke-width="3" fill="none" opacity=".55"/>`);
    put("cloth", "body", suit(id, "#1f4fd8", `<path d="M-60 164H220V174H-60Z" fill="#ffd21f"/><path d="M66 134q-8 18 -6 44M134 134q8 18 6 44" stroke="#153a9e" stroke-width="4" fill="none"/>`, `<path d="M74 122C86 134 114 134 126 122L130 130C114 144 86 144 70 130Z" fill="#e5382f" ${s2(2)}/>${star(100, 152, 15, "#ffd21f", INK)}`));
    put("top", "face", `<path fill-rule="evenodd" d="M48 72C62 56 86 60 100 68C114 60 138 56 152 72C154 90 142 101 124 99C112 98 106 91 100 91C94 91 88 98 76 99C58 101 46 90 48 72ZM66 79A14.500 14 0 1 0 95 79A14.500 14 0 1 0 66 79ZM105 79A14.500 14 0 1 0 134 79A14.500 14 0 1 0 105 79Z" fill="#e5382f" ${s2()}/>`);
    put("top", "head", `<path d="M92 42C84 24 98 10 114 16C106 18 104 24 110 28C120 34 116 44 106 46Z" fill="#3a1d12" ${s2(1.8)}/>`);
  },
  // 9 · entidade cósmica: manto de estrelas, chifres de luz e planetas em volta
  9: (id, put) => {
    const dots = [[22, 60], [44, 24], [70, 12], [134, 14], [176, 66], [188, 104], [14, 108], [160, 30], [30, 142], [172, 142], [56, 48], [148, 54]];
    put("back", "bg", scene(id, "#120a38", "#4b1d86", `<ellipse cx="52" cy="60" rx="74" ry="34" fill="#c13bd6" opacity=".38" transform="rotate(-28 52 60)"/><ellipse cx="158" cy="124" rx="70" ry="34" fill="#1fb6d9" opacity=".36" transform="rotate(-28 158 124)"/>
      <g fill="#fff">${dots.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${1.2 + (i % 3) * 0.7}"/>`).join("")}</g><circle cx="100" cy="92" r="72" fill="none" stroke="#7ff3ff" stroke-width="3" opacity=".7"/><circle cx="100" cy="92" r="84" fill="none" stroke="#d9a3ff" stroke-width="2" stroke-dasharray="3 9" opacity=".9"/>`));
    put("back", "body", `<path d="M70 120C40 136 24 168 22 198H178C176 168 160 136 130 120Z" fill="#2a1470" ${s2()}/><path d="M70 120C40 136 24 168 22 198" stroke="#7ff3ff" stroke-width="3" fill="none"/><path d="M130 120C160 136 176 168 178 198" stroke="#7ff3ff" stroke-width="3" fill="none"/>`);
    put("cloth", "body", suit(id, "#3b1d94", `<circle cx="74" cy="150" r="2" fill="#fff"/><circle cx="128" cy="146" r="2" fill="#fff"/><circle cx="84" cy="168" r="1.600" fill="#fff"/><circle cx="122" cy="168" r="1.800" fill="#fff"/>${sparkle(68, 166, 6, "#7ff3ff")}${sparkle(133, 160, 6, "#ffb3f5")}`, `<path d="M70 119C84 132 116 132 130 119L135 130C116 146 84 146 65 130Z" fill="#7ff3ff" ${s2(2)}/><path d="M100 136L110 149L100 164L90 149Z" fill="#ff7be5" ${s2(2)}/><path d="M100 140L105 149H95Z" fill="#fff" opacity=".7"/>`));
    put("top", "head", `<path d="M74 46C52 40 46 20 54 2C60 20 70 28 86 36Z" fill="#7ff3ff" ${s2(2)}/><path d="M126 46C148 40 154 20 146 2C140 20 130 28 114 36Z" fill="#7ff3ff" ${s2(2)}/>
      <path d="M62 54C76 38 124 38 138 54L134 60C120 48 80 48 66 60Z" fill="#2a1470" ${s2(2)}/><path d="M108 32A14 14 0 1 0 108 56A11 12 0 1 1 108 32Z" fill="#ffe680" ${s2(1.800)}/>${sparkle(108, 44, 7, "#fff")}`);
    put("top", "toy", `<g ${s2(1.800)}><circle cx="172" cy="108" r="14" fill="#ff9d5c"/><ellipse cx="172" cy="108" rx="24" ry="6" fill="none" stroke="#ffe0b8" stroke-width="4" transform="rotate(-20 172 108)"/><circle cx="150" cy="44" r="10" fill="#4fe0c0"/><circle cx="130" cy="10" r="5" fill="#ff7be5"/></g><path d="M144 40q6 -5 12 0" stroke="#fff" stroke-width="2" opacity=".7" fill="none"/>`);
  },
  // 10 · divindade nas nuvens: asas, coroa, auréola, túnica e cetro
  10: (id, put) => {
    const r = []; for (let i = 0; i < 18; i++) { const a = (i * Math.PI) / 9; r.push(`<path d="M100 84L${(100 + 180 * Math.cos(a)).toFixed(0)} ${(84 + 180 * Math.sin(a)).toFixed(0)}L${(100 + 180 * Math.cos(a + 0.16)).toFixed(0)} ${(84 + 180 * Math.sin(a + 0.16)).toFixed(0)}Z" fill="#fff" opacity=".5"/>`); }
    put("back", "bg", scene(id, "#ffe88a", "#ffbe3d", `${r.join("")}<g fill="#fff"><ellipse cx="30" cy="186" rx="44" ry="22"/><ellipse cx="84" cy="196" rx="46" ry="20"/><ellipse cx="142" cy="194" rx="44" ry="20"/><ellipse cx="184" cy="182" rx="36" ry="24"/></g><g fill="#ffe9ad"><ellipse cx="30" cy="198" rx="40" ry="12"/><ellipse cx="170" cy="198" rx="44" ry="12"/></g>`));
    const wing = `<path d="M72 138C50 118 34 88 8 78C4 94 8 106 16 112C10 116 12 126 22 130C18 136 24 144 34 146C34 154 50 160 70 158Z" fill="#fff" ${s2()}/><path d="M16 112C30 112 42 120 54 130M22 130C34 130 46 136 58 142M34 146C44 146 52 148 62 150" stroke="#e0b64a" stroke-width="2.400" fill="none" stroke-linecap="round"/>`;
    put("back", "body", `${wing}<g transform="translate(200 0) scale(-1 1)">${wing}</g>`);
    put("cloth", "body", suit(id, "#fffdf5", `<path d="M66 128L128 182" stroke="#f5c542" stroke-width="11"/><path d="M66 128L128 182" stroke="#fff0b3" stroke-width="3"/><path d="M78 156q-4 12 -2 24M120 138q8 10 8 26" stroke="#ddd2b4" stroke-width="2.400" fill="none"/>`, `<path d="M70 119C84 132 116 132 130 119L135 130C116 146 84 146 65 130Z" fill="#f5c542" ${s2(2)}/><circle cx="100" cy="140" r="7" fill="#ff4d6d" ${s2(2)}/><circle cx="80" cy="134" r="3" fill="#4fc3f7"/><circle cx="120" cy="134" r="3" fill="#4fc3f7"/>`));
    put("top", "head", `<ellipse cx="100" cy="8" rx="32" ry="6.500" fill="none" stroke="${INK}" stroke-width="7.500"/><ellipse cx="100" cy="8" rx="32" ry="6.500" fill="none" stroke="#fff3a8" stroke-width="4.500"/>
      <path d="M62 54L58 22L80 38L100 14L120 38L142 22L138 54Z" fill="url(#${id}crown)" ${s2()}/><path d="M61 47C80 56 120 56 139 47L138 58C120 66 80 66 62 58Z" fill="#f0b21f" ${s2(2)}/>
      <circle cx="100" cy="36" r="6" fill="#ff4d6d" ${s2(1.600)}/><circle cx="58" cy="21" r="4.500" fill="#4fc3f7" ${s2(1.600)}/><circle cx="142" cy="21" r="4.500" fill="#4fc3f7" ${s2(1.600)}/><circle cx="80" cy="56" r="3" fill="#fff"/><circle cx="100" cy="59" r="3" fill="#fff"/><circle cx="120" cy="56" r="3" fill="#fff"/>`);
    put("top", "toy", `<path d="M162 194L170 118" stroke="${INK}" stroke-width="9" stroke-linecap="round"/><path d="M162 194L170 118" stroke="#f5c542" stroke-width="5" stroke-linecap="round"/><circle cx="172" cy="104" r="15" fill="#fff6cf" ${s2()}/>${star(172, 104, 11, "#f5b82e", "#a87a12")}`);
  },
};

function levelPieces(n, id) {
  const P = []; // [camada, lugar, svg]
  LEVEL_ART[Math.min(10, n)]?.(id, (layer, slot, svg) => P.push([layer, slot, svg]));
  return P;
}


// ------------------------------------------------------------ itens da loja (preço e nível em pet.py)
// Cada item: lugar (slot) e desenho por camada: bg (cenário), back (atrás do corpo),
// cloth (roupa no tronco), neck, mid (na frente do peito), face, head (sobe com a cabeça), top.
const r1 = (n) => Math.round(n * 10) / 10;
// ---- peças dos cenários: céu em degradê, nuvem, árvore, pinheiro, grama e estrelas
const sky = (id, a, b) => `<defs><linearGradient id="${id}sk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset=".8" stop-color="${b}"/></linearGradient></defs><rect width="200" height="200" fill="url(#${id}sk)"/>`;
const cloud = (x, y, k) => `<g transform="translate(${x} ${y}) scale(${k})"><path d="M-28 8C-38 8 -38 -6 -26 -6C-24 -18 -8 -20 -2 -11C6 -18 20 -13 20 -4C32 -5 34 8 24 8Z" fill="#fff"/><path d="M-28 8C-34 8 -36 3 -34 -1C-28 5 14 5 30 0C31 4 28 8 24 8Z" fill="#cfe4f4"/></g>`;
const tree = (x, y, k) => `<g transform="translate(${x} ${y}) scale(${k})"><path d="M-5 14L-3 -22H4L6 14Z" fill="#8a5a2b" stroke="#5c3716" stroke-width="1.8"/><path d="M-30 -22C-42 -34 -30 -52 -18 -50C-14 -68 14 -70 18 -52C34 -52 40 -32 28 -22C18 -12 -20 -12 -30 -22Z" fill="#57b356" stroke="#2f7a38" stroke-width="2"/><path d="M28 -22C18 -12 -20 -12 -30 -22C-10 -18 20 -24 24 -48C36 -44 38 -30 28 -22Z" fill="#37893f"/><path d="M-20 -42C-14 -52 -6 -56 2 -56" stroke="#a5e08d" stroke-width="3.4" fill="none" stroke-linecap="round"/></g>`;
const fir = (x, y, k, snow = "#fff") => `<g transform="translate(${x} ${y}) scale(${k})"><rect x="-4" y="-12" width="8" height="18" fill="#7a4a24"/>${[[-64, 14, 26], [-50, 19, 30], [-34, 25, 34]].map(([t, w, hh]) => `<path d="M0 ${t}L${-w} ${t + hh}H${w}Z" fill="#2f8a4a" stroke="#1c5c33" stroke-width="1.6" stroke-linejoin="round"/><path d="M0 ${t}L${w} ${t + hh}H${r1(w * 0.2)}Z" fill="#1f6a3a"/>${snow ? `<path d="M0 ${t}L${r1(-w * 0.45)} ${r1(t + hh * 0.45)}L${r1(-w * 0.1)} ${r1(t + hh * 0.36)}L${r1(w * 0.4)} ${r1(t + hh * 0.42)}Z" fill="${snow}"/>` : ""}`).join("")}</g>`;
const tufts = (l, c) => `<path d="${l.map(([x, y]) => `M${x - 5} ${y}l-3-6M${x} ${y}v-8M${x + 5} ${y}l3-6`).join("")}" stroke="${c}" stroke-width="2" stroke-linecap="round"/>`;
const dots = (l) => `<g fill="#fff">${l.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${r1(1 + (i % 3) * 0.5)}"/>`).join("")}</g>`;
// ---- peças dos enfeites (espaço da cena, 330 x 230)
const bowl = (x, c, d, l, k = 1, water = false) => `<g transform="translate(${x} 225) scale(${k})"><ellipse rx="23" ry="3" fill="#000" opacity=".16"/><path d="M-18 -13h36l4 12c0 2-44 2-44 0z" fill="${c}" ${s2(2)}/><path d="M8 -13h10l4 12c0 1-8 1.5-14 1.5z" fill="${d}"/><path d="M-14 -8l-2 5" stroke="${l}" stroke-width="2.6" stroke-linecap="round"/><ellipse cy="-13" rx="18" ry="4.6" fill="${d}" ${s2(2)}/>
    ${water ? `<ellipse cy="-13" rx="15" ry="3.2" fill="#63b9f2"/><path d="M-9 -14h7" stroke="#e2f5ff" stroke-width="1.6" stroke-linecap="round"/>` : `<g fill="#b27a42" stroke="#7a4a20" stroke-width="1"><circle cx="-9" cy="-14" r="3.6"/><circle cx="8" cy="-14" r="3.6"/><circle cy="-13" r="3.8"/><circle cx="-4" cy="-17.5" r="3.6"/><circle cx="4" cy="-17.5" r="3.6"/></g>`}</g>`;
const rug = (c, d, l, inner = "") => `<ellipse cx="232" cy="222.5" rx="97" ry="7" fill="${d}"/><ellipse cx="232" cy="220.5" rx="97" ry="8" fill="${c}"/><ellipse cx="232" cy="220.5" rx="87" ry="6.2" fill="none" stroke="${l}" stroke-width="1.8"/><ellipse cx="232" cy="220.5" rx="78" ry="4.8" fill="none" stroke="${d}" stroke-width="1.4" stroke-dasharray="6 5"/>${inner}`;
const sc = (id) => `clip-path="url(#${id}bgc)"`;
export const sceneArt = { tree, cloud, tufts }; // usados no Parque (petpark.js)
export const COLLARS = { vermelho: ["#e24b4a", "#9c2626"], rosa: ["#ff7fb0", "#c43f76"], roxo: ["#8a63f0", "#5a36b5"], azul: ["#3e7be0", "#23509e"], turquesa: ["#2bbcc4", "#127a82"], verde: ["#3fae5a", "#226f38"],
  amarelo: ["#ffcf3d", "#c4890f"], laranja: ["#ff9440", "#c25c14"], preto: ["#3a3d48", "#17181f"], branco: ["#f7f4ee", "#b9b2a6"] };
const TAGS = {
  osso: `<path d="M-19 -8C-30 -18 -41 -4 -32 2C-41 8 -30 22 -19 12H19C30 22 41 8 32 2C41 -4 30 -18 19 -8Z"/>`,
  coracao: `<path d="M0 25C-36 4 -34 -17 -16 -16C-7 -16 -2 -10 0 -6C2 -10 7 -16 16 -16C34 -17 36 4 0 25Z"/>`,
  placa: `<rect x="-33" y="-10" width="66" height="25" rx="9"/>`,
  estrela: `<path d="M0 -20L10 -6L34 -6L16 8L23 27L0 16L-23 27L-16 8L-34 -6L-10 -6Z"/>`,
};
function collar(kind, { collar: color = "", tag = "", text = "" } = {}) {
  const [c, d] = COLLARS[color] || COLLARS.vermelho, shape = TAGS[tag] || TAGS.osso, t = String(text || "").slice(0, 10).replace(/[&<>"]/g, "");
  const on = (n, f) => Array.from({ length: n }, (_, i) => { const u = (i + 0.5) / n, a = 1 - u; return f(a * a * 67 + 2 * a * u * 100 + u * u * 133, a * a * 124 + 2 * a * u * 147 + u * u * 124); }).join("");
  const trim = kind === "dots" ? on(8, (x, y) => `<circle cx="${r1(x)}" cy="${r1(y)}" r="2.6" fill="#fff"/>`)
    : kind === "spike" ? on(8, (x, y) => `<path d="M${r1(x - 4.2)} ${r1(y + 1)}L${r1(x)} ${r1(y - 11)}L${r1(x + 4.2)} ${r1(y + 1)}Z" fill="#dfe4ec" stroke="${INK}" stroke-width="1.4" stroke-linejoin="round"/>`)
    : kind === "gem" ? on(9, (x, y) => `<path d="M${r1(x)} ${r1(y - 4.6)}l4 4.600-4 4.600-4-4.600z" fill="#d8f6ff" stroke="#3b8fb8" stroke-width="1"/><circle cx="${r1(x - 1)}" cy="${r1(y - 1)}" r="1" fill="#fff"/>`)
    : `<path d="M71 124Q100 142 129 124" stroke="#fff" stroke-width="1.6" stroke-dasharray="4 3.500" opacity=".7" fill="none"/>`;
  return `<path d="M67 119Q100 141 133 119L135 130Q100 154 65 130Z" fill="${c}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/><path d="M66 128Q100 151 134 128" stroke="${d}" stroke-width="3" opacity=".55" fill="none"/>${trim}
    <circle cx="100" cy="145" r="5" fill="none" stroke="#a87a12" stroke-width="3"/><g transform="translate(100 161)"><g fill="#f5c542" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round">${shape}</g><g transform="scale(.82) translate(0 .4)" fill="none" stroke="#fff3b8" stroke-width="1.6" opacity=".8">${shape}</g>
      ${t ? `<text class="p-text" y="${tag === "estrela" ? 8 : 7}" text-anchor="middle" font-size="${t.length > 7 ? 10.5 : t.length > 5 ? 13 : 16}" ${t.length > 4 ? `textLength="${tag === "coracao" || tag === "estrela" ? 40 : 54}" lengthAdjust="spacingAndGlyphs"` : ""} font-weight="900" font-family="Segoe UI, sans-serif" fill="#4a2a08">${t}</text>` : `<path d="M0 8c-7 0-9-5-5-8 2-2 8-2 10 0 4 3 2 8-5 8z" fill="#7a4a10"/><circle cx="-7" cy="-1" r="2" fill="#7a4a10"/><circle cx="7" cy="-1" r="2" fill="#7a4a10"/><circle cx="-2.600" cy="-5" r="2" fill="#7a4a10"/><circle cx="2.600" cy="-5" r="2" fill="#7a4a10"/>`}</g>`;
}
export const ITEMS = {
  cap: { slot: "head", head: () => `<path d="M62 54C60 18 140 18 138 54Z" fill="#3f7fe4" ${s2(2.4)}/><path d="M108 27C124 30 136 38 137 54H118C119 42 116 33 108 27Z" fill="#2c5fb8"/><path d="M69 44C71 34 78 29 88 28" stroke="#9cc3ff" stroke-width="4" fill="none" stroke-linecap="round"/>
    <path d="M100 27V50M82 31C77 37 75 44 75 52M118 31C123 37 125 44 125 52" stroke="#2450a0" stroke-width="1.6" fill="none"/><ellipse cx="100" cy="26.5" rx="5" ry="3" fill="#2c5fb8" ${s2(1.6)}/>
    <path d="M56 53C72 45 128 45 144 53C150 60 138 67 122 63C108 60 92 60 78 63C62 67 50 60 56 53Z" fill="#2c5fb8" ${s2(2.4)}/><path d="M66 53C82 49 112 49 126 52" stroke="#6fa3f2" stroke-width="2.6" fill="none" stroke-linecap="round"/>
    <circle cx="100" cy="40" r="7" fill="#fff" ${s2(1.4)}/><path d="M100 43.5c-3 0-4-2-2.5-3.5 1-1.2 4-1.2 5 0 1.5 1.5.5 3.5-2.5 3.5z" fill="#2c5fb8"/><circle cx="96" cy="37.8" r="1.2" fill="#2c5fb8"/><circle cx="100" cy="36.6" r="1.2" fill="#2c5fb8"/><circle cx="104" cy="37.8" r="1.2" fill="#2c5fb8"/>` },
  party: { slot: "head", head: (id) => `<g transform="rotate(-9 100 50)"><clipPath id="${id}pt"><path d="M78 52L100 6L122 52C110 58 90 58 78 52Z"/></clipPath><path d="M78 52L100 6L122 52C110 58 90 58 78 52Z" fill="#ff6fb5" ${s2(2.4)}/>
    <g clip-path="url(#${id}pt)"><path d="M70 48L112 14M74 62L126 24M96 64L132 40" stroke="#ffe066" stroke-width="5"/><path d="M104 4L124 54L112 60Z" fill="#8c1d56" opacity=".22"/><path d="M96 18L84 46" stroke="#fff" stroke-width="3" opacity=".55" stroke-linecap="round"/></g>
    <path d="M78 52L100 6L122 52C110 58 90 58 78 52Z" fill="none" ${s2(2.4)}/><path d="M100 -2l3 6 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1Z" fill="#ffe066" ${s2(1.8)}/></g>` },
  beanie: { slot: "head", head: () => `<circle cx="100" cy="17" r="11" fill="#fff" ${s2(2.2)}/><path d="M93 20a8 8 0 0 0 13 3M95 12a6 6 0 0 1 6-2" stroke="#c9ced8" stroke-width="2" fill="none" stroke-linecap="round"/>
    <path d="M60 54C58 20 142 20 140 54Z" fill="#e24b4a" ${s2(2.4)}/><path d="M112 28C130 32 138 42 139 54H122C124 42 120 34 112 28Z" fill="#a92c30" opacity=".75"/><path d="M76 33C72 40 70 46 70 52M88 28C86 36 85 44 85 52M100 27V52M112 28C114 36 115 44 115 52M124 33C128 40 130 46 130 52" stroke="#b9373a" stroke-width="2.2" fill="none"/><path d="M68 42C71 35 76 31 82 29" stroke="#ff9d94" stroke-width="3.6" fill="none" stroke-linecap="round"/>
    <rect x="55" y="46" width="90" height="16" rx="8" fill="#fbfaf6" ${s2(2.4)}/><path d="M66 49v10M77 48v12M88 48v12M100 48v12M112 48v12M123 48v12M134 49v10" stroke="#d3cec4" stroke-width="2.2" stroke-linecap="round"/>` },
  flowers: { slot: "head", head: () => {
    const f = (x, y, c) => `<g transform="translate(${x} ${y})">${[0, 72, 144, 216, 288].map((a) => `<ellipse rx="5" ry="7.5" cy="-6" fill="${c}" stroke="${INK}" stroke-width="1" transform="rotate(${a})"/>`).join("")}<circle r="3.6" fill="#ffd54a" stroke="${INK}" stroke-width="1"/></g>`;
    return `<path d="M58 54C70 36 130 36 142 54" stroke="#4caf50" stroke-width="4" fill="none" stroke-linecap="round"/>
      <path d="M68 46l-8-6M132 46l8-6M92 38l-4-8M110 38l4-8" stroke="#4caf50" stroke-width="3" stroke-linecap="round"/>
      ${f(62, 50, "#ff8fb1")}${f(80, 40, "#fff")}${f(100, 36, "#b39dff")}${f(120, 40, "#fff")}${f(138, 50, "#ff8fb1")}`; } },
  // auréola: argola dourada que flutua acima da cabeça, com brilho
  halo: { slot: "head", head: () => `<g class="p-halo"><ellipse cx="100" cy="15" rx="41" ry="12" fill="#fff3a8" opacity=".28"/>
    <ellipse cx="100" cy="15" rx="33" ry="8" fill="none" stroke="#a87a12" stroke-width="9"/><ellipse cx="100" cy="15" rx="33" ry="8" fill="none" stroke="#ffd23f" stroke-width="6"/>
    <path d="M70 12C76 7 88 5.500 100 5.500M124 20.500C129 19 131 17.500 132.500 16" stroke="#fffbe0" stroke-width="2.6" fill="none" stroke-linecap="round"/>
    ${sparkle(146, 10, 5, "#ffe680")}${sparkle(54, 24, 4, "#ffe680")}</g>` },
  // ---- femininas
  hair_bow: { slot: "head", head: () => `<g transform="translate(130 42) rotate(22)"><path d="M0 0C-8 -16 -28 -18 -30 -6C-31 6 -28 16 -22 16C-12 16 -4 8 0 0Z" fill="#ff5d9e" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/><path d="M0 0C8 -16 28 -18 30 -6C31 6 28 16 22 16C12 16 4 8 0 0Z" fill="#ff5d9e" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M-7 -2C-13 -7 -19 -8 -23 -5M7 -2C13 -7 19 -8 23 -5M-7 4C-12 7 -17 8 -21 7M7 4C12 7 17 8 21 7" stroke="#c9306f" stroke-width="2" fill="none" stroke-linecap="round"/>${[[-20, 1], [20, 1], [-13, 10], [13, 10]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.9" fill="#fff"/>`).join("")}<ellipse rx="6.5" ry="7.5" fill="#ff8fbe" stroke="${INK}" stroke-width="2.2"/></g>` },
  heart_glasses: { slot: "face", face: () => {
    const heart = (x) => `<path d="M${x} 96C${x - 24} 82 ${x - 20} 64 ${x - 9} 65C${x - 4} 65 ${x - 1} 69 ${x} 72C${x + 1} 69 ${x + 4} 65 ${x + 9} 65C${x + 20} 64 ${x + 24} 82 ${x} 96Z" fill="#ff5d8f" fill-opacity=".42" stroke="#e0246a" stroke-width="3.6" stroke-linejoin="round"/><path d="M${x - 11} 72q-2 3 -1 6" stroke="#fff" stroke-width="2.4" fill="none" stroke-linecap="round"/>`;
    return `${heart(79)}${heart(121)}<path d="M95 76q5 -4 10 0M61 75l-9 -4M139 75l9 -4" stroke="#e0246a" stroke-width="3.4" fill="none" stroke-linecap="round"/>`; } },
  pearls: { slot: "neck", neck: () => {
    const row = (y0, n, w, sag) => Array.from({ length: n }, (_, i) => { const t = (i / (n - 1)) * 2 - 1; return `<circle cx="${(100 + t * w).toFixed(1)}" cy="${(y0 + sag * (1 - t * t)).toFixed(1)}" r="4.4" fill="#fffaf2" stroke="#b39a86" stroke-width="1.5"/>`; }).join("");
    return `${row(126, 10, 32, 24)}${row(122, 9, 31, 13)}<path d="M100 152c-6 -8 -15 0 -8 7l8 7l8 -7c7 -7 -2 -15 -8 -7z" fill="#ff6fa0" stroke="${INK}" stroke-width="1.8"/><circle cx="96" cy="155" r="1.8" fill="#fff"/>`; } },
  sundress: { slot: "body", cloth: (id) => {
    const f = (x, y, c) => `<g transform="translate(${x} ${y})">${[0, 72, 144, 216, 288].map((a) => `<circle cy="-3.4" r="2.5" fill="${c}" transform="rotate(${a})"/>`).join("")}<circle r="2" fill="#ffb300"/></g>`;
    return garment(id, "#ffb3d1", `${f(82, 144, "#fff")}${f(118, 144, "#fff")}`) + onCloth(`<path d="M56 149C50 160 45 170 41 183Q52 190 62 185Q72 192 81 186Q91 192 100 187Q109 192 119 186Q128 192 138 185Q148 190 159 183C155 170 150 160 144 149C118 160 82 160 56 149Z" fill="#ffd1e3" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M80 156L70 182M100 158V184M120 156L130 182" stroke="#f3a3c4" stroke-width="2" stroke-linecap="round"/><path d="M55 146C80 157 120 157 145 146L146 153C118 164 82 164 54 153Z" fill="#ff5d9e" stroke="${INK}" stroke-width="1.6"/>
    ${f(62, 176, "#fff")}${f(84, 170, "#b388ff")}${f(109, 177, "#fff")}${f(127, 170, "#b388ff")}${f(146, 178, "#fff")}`); } },
  tutu: { slot: "body", cloth: (id) => {
    const frill = (y, w, c) => {
      const n = 9;
      let d = `M${100 - Math.min(44, w * 0.8)} ${y - 18}L${100 - w} ${y}`;
      for (let i = 0; i < n; i++) { const x = 100 - w + ((i + 1) * 2 * w) / n; d += `Q${(x - w / n).toFixed(1)} ${y + 9} ${x.toFixed(1)} ${y}`; }
      return `<path d="${d}L${100 + Math.min(44, w * 0.8)} ${y - 18}Q100 ${y - 10} ${100 - Math.min(44, w * 0.8)} ${y - 18}Z" fill="${c}" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>`;
    };
    return garment(id, "#ff7db8", sparkle(84, 142, 4, "#fff") + sparkle(116, 142, 4, "#fff")) + onCloth(`${frill(181, 66, "#ffe3f1")}${frill(173, 61, "#ffc4e0")}${frill(165, 56, "#ffa6cf")}
    <path d="M55 147C80 158 120 158 145 147" stroke="${INK}" stroke-width="7.500" fill="none"/><path d="M55 147C80 158 120 158 145 147" stroke="#ffe07a" stroke-width="4" fill="none"/>
    ${sparkle(58, 172, 5, "#fff")}${sparkle(142, 174, 5, "#fff")}${sparkle(100, 170, 4, "#fff")}`); } },
  tiara: { slot: "head", head: () => `<path d="M62 54C64 46 68 40 72 34L80 42L86 22L94 36L100 10L106 36L114 22L120 42L128 34C132 40 136 46 138 54C118 46 82 46 62 54Z" fill="#eef3fb" stroke="#7c8db0" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M62 55C82 46 118 46 138 55" stroke="#7c8db0" stroke-width="6.5" fill="none" stroke-linecap="round"/><path d="M62 55C82 46 118 46 138 55" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/>
    <path d="M100 25c-4 -6 -11 0 -6 5l6 6l6 -6c5 -5 -2 -11 -6 -5z" fill="#ff4f93" stroke="#a81f58" stroke-width="1.4"/><circle cx="86" cy="36" r="3.4" fill="#b388ff" stroke="#6a45b8" stroke-width="1.2"/><circle cx="114" cy="36" r="3.4" fill="#b388ff" stroke="#6a45b8" stroke-width="1.2"/>
    ${sparkle(142, 26, 6, "#fff3a8")}${sparkle(60, 28, 5, "#fff3a8")}` },
  // closed = a roupa já fecha no pescoço: a coleira do nível não aparece por cima
  gown: { slot: "body", closed: true, cloth: (id) => garment(id, "#8f48f2") + onCloth(`<path d="M56 148C44 160 36 176 28 194Q46 200 64 196Q82 201 100 197Q118 201 136 196Q154 200 172 194C164 176 156 160 144 148C118 160 82 160 56 148Z" fill="#7a35d8" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M100 156C84 166 74 180 70 196Q86 199 100 197Q114 199 130 196C126 180 116 166 100 156Z" fill="#e3ccff" opacity=".9"/><path d="M100 160V195M87 170L80 195M113 170L120 195" stroke="#b98cf0" stroke-width="1.8" stroke-linecap="round"/>
    <path d="M55 146C80 157 120 157 145 146L146 153C118 164 82 164 54 153Z" fill="#ffd54a" stroke="#a87a12" stroke-width="1.6"/>
    <path d="M100 151l7 7-7 8-7-8Z" fill="#ff4f93" stroke="${INK}" stroke-width="1.6"/>${sparkle(50, 182, 5, "#ffe9a8")}${sparkle(150, 184, 5, "#ffe9a8")}${sparkle(62, 168, 3.5, "#fff")}${sparkle(139, 168, 3.5, "#fff")}`),
    neck: () => `<path d="M72 122C86 132 114 132 128 122" stroke="#a87a12" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M72 122C86 132 114 132 128 122" stroke="#ffe07a" stroke-width="2.6" fill="none" stroke-linecap="round"/>` },
  // ---- masculinas
  bowtie: { slot: "neck", neck: () => `<path d="M72 122C86 132 114 132 128 122L129 128C114 138 86 138 71 128Z" fill="#f4f6fb" stroke="${INK}" stroke-width="1.8"/>
    <path d="M100 138L77 127Q73 138 77 150Z" fill="#d32f2f" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/><path d="M100 138L123 127Q127 138 123 150Z" fill="#d32f2f" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
    ${[[82, 134], [84, 143], [118, 134], [116, 143]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.8" fill="#fff"/>`).join("")}<rect x="94" y="132" width="12" height="12" rx="4" fill="#ef5350" stroke="${INK}" stroke-width="2"/>` },
  aviator: { slot: "face", face: () => {
    const lens = (m) => `<g${m ? ' transform="translate(200 0) scale(-1 1)"' : ""}><path d="M61 70C70 66 88 66 96 70C98 84 92 97 80 97C67 97 60 84 61 70Z" fill="#2f5d50" fill-opacity=".82" stroke="#d4a017" stroke-width="3"/></g>`;
    return `${lens()}${lens(1)}<path d="M68 78L78 71M67 85L84 73M109 78L119 71M108 85L125 73" stroke="#fff" stroke-width="2.2" stroke-linecap="round" opacity=".5"/>
    <path d="M94 69Q100 65 106 69M95 76Q100 73 105 76M61 71l-9 -3M139 71l9 -3" stroke="#d4a017" stroke-width="2.8" fill="none" stroke-linecap="round"/>`; } },
  fedora: { slot: "head", head: () => `<path d="M66 50C66 28 74 16 86 18C92 19 96 23 100 23C104 23 108 19 114 18C126 16 134 28 134 50Z" fill="#8a6a4a" stroke="${INK}" stroke-width="2.2"/><path d="M100 23V36" stroke="#5f452c" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M65 40C82 47 118 47 135 40L135 52C118 58 82 58 65 52Z" fill="#33241a"/><path d="M44 52C60 46 66 52 100 52C134 52 140 46 156 52C150 66 124 66 100 66C76 66 50 66 44 52Z" fill="#9b7956" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M124 46L132 26L137 44Z" fill="#e2574c" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>` },
  tophat: { slot: "head", head: () => `<path d="M72 50C73 34 70 18 66 8C84 2 116 2 134 8C130 18 127 34 128 50Z" fill="#2c2c36" ${s2(2.4)}/><path d="M114 6C122 6 130 7 134 8C130 18 127 34 128 50H114C118 34 117 18 114 6Z" fill="#15151c"/><path d="M66 8C84 14 116 14 134 8" stroke="#4d4d5c" stroke-width="2.2" fill="none"/><path d="M79 17C81 23 82 28 82 33" stroke="#fff" stroke-opacity=".4" stroke-width="4.5" fill="none" stroke-linecap="round"/>
    <path d="M71 36C88 41 112 41 129 36L128.5 49C112 54 88 54 72 49Z" fill="#d32f3a" ${s2(1.8)}/><path d="M46 50C58 43 66 48 72 49C88 54 112 54 128 49C134 48 142 43 154 50C154 60 124 65 100 65S46 60 46 50Z" fill="#363642" ${s2(2.4)}/><path d="M55 52C68 59 92 60 112 60" stroke="#7a7a8c" stroke-width="2.6" fill="none" stroke-linecap="round"/>` },
  suspenders: { slot: "body", cloth: (id) => garment(id, `#f4f6fb`, `<path d="M70 146V166M130 146V166M88 134V166M112 134V166" stroke="#b9cdf0" stroke-width="2.4"/>
    <path d="M-60 164H59C80 170 120 170 141 164H220V240H-60Z" fill="#3f5f8f" stroke="${INK}" stroke-width="2"/><path d="M77 135L81 168M123 135L119 168" stroke="${INK}" stroke-width="9"/><path d="M77 135L81 168M123 135L119 168" stroke="#c0392b" stroke-width="5.5"/>
    <circle cx="81" cy="170" r="3.6" fill="#ffd54a" stroke="${INK}" stroke-width="1.4"/><circle cx="119" cy="170" r="3.6" fill="#ffd54a" stroke="${INK}" stroke-width="1.4"/><circle cx="100" cy="152" r="2.2" fill="#9aa3b5"/><circle cx="100" cy="160" r="2.2" fill="#9aa3b5"/>`) },
  suit: { slot: "body", closed: true, cloth: (id) => garment(id, "#2f4470", `<path d="M82 128L100 168L118 128Z" fill="#fff" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M95 132h10l-2 8h-6zM97 140h6l4 18-7 8-7-8z" fill="#d32f2f" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/><path d="M82 128L72 144L82 150L100 170L118 150L128 144L118 128L100 168Z" fill="#3d5890" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M100 169V180" stroke="${INK}" stroke-width="1.8"/><circle cx="106" cy="175" r="2.2" fill="#ffd54a"/><path d="M118 160h12l-2 -7-4 3-4 -5z" fill="#fff" stroke="${INK}" stroke-width="1.3" stroke-linejoin="round"/>`),
    neck: () => `<path d="M72 120C86 130 114 130 128 120L124 132L108 136L100 130L92 136L76 132Z" fill="#fff" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>` },
  tuxedo: { slot: "body", closed: true, cloth: (id) => garment(id, "#1f1f27", `<path d="M80 128C82 150 90 166 100 176C110 166 118 150 120 128Z" fill="#fff" stroke="${INK}" stroke-width="1.6"/>
    <path d="M94 146V164M106 146V164" stroke="#d8dce6" stroke-width="1.8"/><circle cx="100" cy="152" r="2.2" fill="#1f1f27"/><circle cx="100" cy="161" r="2.2" fill="#1f1f27"/>
    <path d="M80 128C70 134 68 142 70 148C80 160 90 170 100 180C90 166 83 150 80 128ZM120 128C130 134 132 142 130 148C120 160 110 170 100 180C110 166 117 150 120 128Z" fill="#4b4b5a" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>
    <g transform="translate(128 156)"><path d="M3 5l5 4" stroke="#43a047" stroke-width="2.6" stroke-linecap="round"/><circle r="5.4" fill="#e53935" stroke="${INK}" stroke-width="1.4"/><circle r="2" fill="none" stroke="#8e1a1a" stroke-width="1.4"/></g>`),
    neck: () => `<path d="M72 120C86 130 114 130 128 120L126 130C112 137 88 137 74 130Z" fill="#fff" stroke="${INK}" stroke-width="1.8"/><path d="M100 137L79 127Q76 137 79 147ZM100 137L121 127Q124 137 121 147Z" fill="#26262e" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/><rect x="95" y="131.5" width="10" height="11" rx="3.5" fill="#3c3c48" stroke="${INK}" stroke-width="1.6"/>` },
  headphones: { slot: "head", head: () => `<path d="M52 84C50 20 150 20 148 84" stroke="#2c2c2a" stroke-width="8" fill="none" stroke-linecap="round"/>
    <path d="M52 84C50 20 150 20 148 84" stroke="#55555a" stroke-width="3" fill="none" stroke-linecap="round"/>
    <rect x="38" y="66" width="20" height="34" rx="9" fill="#7c5cff" stroke="${INK}" stroke-width="2.2"/>
    <rect x="142" y="66" width="20" height="34" rx="9" fill="#7c5cff" stroke="${INK}" stroke-width="2.2"/>
    <rect x="43" y="72" width="6" height="22" rx="3" fill="#fff" opacity=".35"/>` },
  cowboy: { slot: "head", head: () => `<path d="M70 48C68 24 78 12 88 15C94 17 96 21 100 21S106 17 112 15C122 12 132 24 130 48Z" fill="#c07f3e" ${s2(2.4)}/><path d="M112 15C122 12 132 24 130 48H116C120 34 118 22 112 15Z" fill="#8d5523"/><path d="M100 21V33M79 24C77 29 76 34 76 38" stroke="#8d5523" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M82 21C79 25 78 29 78 33" stroke="#eab77a" stroke-width="3" fill="none" stroke-linecap="round"/>
    <path d="M69 38C86 44 114 44 131 38L131 48C114 54 86 54 69 48Z" fill="#5a3415" ${s2(1.8)}/>${star(100, 46, 6, "#ffd54a", "#a87a12")}
    <path d="M26 34C30 46 48 48 70 48C88 52 112 52 130 48C152 48 170 46 174 34C182 44 168 58 142 61C116 65 84 65 58 61C32 58 18 44 26 34Z" fill="#d0914e" ${s2(2.4)}/><path d="M34 46C48 56 80 59 108 59" stroke="#f0c28a" stroke-width="3" fill="none" stroke-linecap="round"/>` },
  wizard: { slot: "head", head: () => `<path d="M66 54C76 38 84 22 92 10C100 1 114 2 126 14C120 13 116 14 114 18C122 30 130 42 136 54Z" fill="#5f45d8" ${s2(2.4)}/><path d="M106 6C114 6 120 9 126 14C120 13 116 14 114 18C122 30 130 42 136 54H118C114 38 106 22 106 6Z" fill="#3c2799"/><path d="M78 46C85 34 91 22 98 13" stroke="#9c87ff" stroke-width="3.4" fill="none" stroke-linecap="round"/>
    ${star(98, 30, 6, "#ffe066", "#a87a12")}${star(113, 43, 4.5, "#ffe066", "#a87a12")}<circle cx="86" cy="44" r="2.2" fill="#ffe066"/><path d="M68 47C86 54 116 54 133 47L136 54C116 61 84 61 65 54Z" fill="#ffd54a" ${s2(1.8)}/>
    <path d="M48 55C60 48 66 53 100 55C134 53 140 48 152 55C150 66 124 68 100 68S50 66 48 55Z" fill="#4a32b8" ${s2(2.4)}/><path d="M58 58C74 63 98 64 116 63" stroke="#8a75f0" stroke-width="2.6" fill="none" stroke-linecap="round"/>` },
  nerd: { slot: "face", face: () => `<rect x="64" y="66" width="31" height="26" rx="6" fill="#fff" fill-opacity=".12" stroke="#2c2c2a" stroke-width="3.6"/>
    <rect x="105" y="66" width="31" height="26" rx="6" fill="#fff" fill-opacity=".12" stroke="#2c2c2a" stroke-width="3.6"/>
    <path d="M95 76q5-4 10 0M64 74l-12-5M136 74l12-5" stroke="#2c2c2a" stroke-width="3.4" fill="none" stroke-linecap="round"/>
    <path d="M98 76h4" stroke="#fff" stroke-width="1.6"/>` },
  sunglasses: { slot: "face", face: () => `<path d="M62 70h34v8c0 10-6 15-16 15s-18-5-18-15z" fill="#1d1d24" stroke="#000" stroke-width="2"/>
    <path d="M104 70h34v8c0 10-8 15-18 15s-16-5-16-15z" fill="#1d1d24" stroke="#000" stroke-width="2"/>
    <path d="M96 73h8M62 72l-10-4M138 72l10-4" stroke="#000" stroke-width="3" stroke-linecap="round"/>
    <path d="M68 76l8-4M110 76l8-4" stroke="#fff" stroke-width="2.4" stroke-linecap="round" opacity=".55"/>` },
  mustache: { slot: "face", face: () => `<path d="M100 103C93 97 80 97 72 106C68 111 74 114 80 110C88 106 94 108 100 108C106 108 112 106 120 110C126 114 132 111 128 106C120 97 107 97 100 103Z" fill="#3b2416" stroke="#1c0f07" stroke-width="1.4"/>` },
  monocle: { slot: "face", face: () => `<circle cx="120" cy="79" r="15" fill="#fff" fill-opacity=".12" stroke="#d4a017" stroke-width="3.4"/>
    <path d="M134 86C146 100 140 116 150 126" stroke="#d4a017" stroke-width="1.8" fill="none" stroke-dasharray="3 2"/>
    <path d="M112 72a9 9 0 0 1 8-3" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/>` },
  // ---- coleiras personalizadas: cor, plaquinha e nome em `extra` (petmod.COLLAR_COLORS/COLLAR_TAGS)
  collar_name: { slot: "neck", neck: (id, x) => collar("name", x) },
  collar_dots: { slot: "neck", neck: (id, x) => collar("dots", x) },
  collar_spike: { slot: "neck", neck: (id, x) => collar("spike", x) },
  collar_gem: { slot: "neck", neck: (id, x) => collar("gem", x) },
  bandana: { slot: "neck", neck: () => `<path d="M62 119C80 134 120 134 138 119C140 124 139 128 136 131C124 142 112 154 100 172C88 154 76 142 64 131C61 128 60 124 62 119Z" fill="#e24b4a" ${s2(2.4)}/><path d="M138 119C140 124 139 128 136 131C124 142 112 154 100 172C104 156 114 140 132 124Z" fill="#a92c30" opacity=".7"/><path d="M64 127C82 141 118 141 136 127" stroke="#a92c30" stroke-width="2.2" fill="none"/>
    ${[[84, 142], [100, 145], [114, 141], [93, 153], [106, 154], [100, 163], [74, 130], [124, 131]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.3" fill="#fff"/>`).join("")}` },
  bow: { slot: "neck", neck: () => `<path d="M72 122C86 132 114 132 128 122L130 128C114 140 86 140 70 128Z" fill="#ff8fb1" stroke="${INK}" stroke-width="1.8"/>
    <path d="M100 136L78 124L80 150Z" fill="#ff6fa0" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
    <path d="M100 136L122 124L120 150Z" fill="#ff6fa0" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
    <circle cx="100" cy="137" r="6" fill="#ff8fb1" stroke="${INK}" stroke-width="2"/>` },
  tie: { slot: "neck", neck: () => `<path d="M72 122C86 132 114 132 128 122L129 128C114 138 86 138 71 128Z" fill="#f4f6fb" stroke="${INK}" stroke-width="1.8"/>
    <path d="M93 132h14l-3 9h-8z" fill="#2c3e8f" stroke="${INK}" stroke-width="1.8"/>
    <path d="M96 141h8l6 30-10 10-10-10z" fill="#3451c6" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
    <path d="M97 150l9 6M95 162l12 6" stroke="#ffd54a" stroke-width="2.4"/>` },
  scarf: { slot: "neck", neck: () => `<path d="M64 118C84 138 116 138 136 118L138 134C116 154 84 154 62 134Z" fill="#2bb673" stroke="${INK}" stroke-width="2.2"/>
    <path d="M74 128l4 14M90 134l2 14M108 134l-2 14M124 128l-4 14" stroke="#fff" stroke-width="3.6" opacity=".8"/>
    <path d="M112 138h16l-2 40h-14z" fill="#2bb673" stroke="${INK}" stroke-width="2"/>
    <path d="M114 150h12M114 162h12" stroke="#fff" stroke-width="3.6" opacity=".8"/>
    <path d="M114 178v6M120 178v6M126 178v6" stroke="#2bb673" stroke-width="2.4"/>` },
  shirt: { slot: "body", cloth: (id) => garment(id, `#f4f6fb`, `<path d="M82 130L100 150L118 130" fill="#e3e8f3" stroke="${INK}" stroke-width="1.8"/>
    <circle cx="100" cy="158" r="2.2" fill="#9aa3b5"/><circle cx="100" cy="168" r="2.2" fill="#9aa3b5"/>`) },
  hoodie: { slot: "body", cloth: (id) => garment(id, "#7c5cff", `<path d="M74 132C84 144 116 144 126 132" stroke="#5a3fd6" stroke-width="5" fill="none" stroke-linecap="round"/>
    <path d="M92 140v18M108 140v18" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
    <circle cx="92" cy="159" r="2.4" fill="#fff"/><circle cx="108" cy="159" r="2.4" fill="#fff"/>
    <path d="M80 164h40v12H80z" fill="#6a4bf0" stroke="${INK}" stroke-width="1.6"/>`) },
  cape_blue: { slot: "body", back: () => `<path d="M64 124C40 146 30 172 38 196L162 196C170 172 160 146 136 124Z" fill="#3d7be0" stroke="${INK}" stroke-width="2.2"/>
    <path d="M58 150c-6 14-8 28-6 42M142 150c6 14 8 28 6 42" stroke="#1f4f9e" stroke-width="2" fill="none" opacity=".6"/>`,
    neck: () => `<circle cx="72" cy="126" r="6" fill="#ffd54a" stroke="${INK}" stroke-width="1.8"/><circle cx="128" cy="126" r="6" fill="#ffd54a" stroke="${INK}" stroke-width="1.8"/>` },
  ball: { slot: "toy", top: () => `<circle cx="170" cy="181" r="13" fill="#cdea3c" ${s2(2.2)}/><path d="M181 174A13 13 0 1 1 159 188A16 16 0 0 0 181 174Z" fill="#8fb01c" opacity=".7"/><path d="M158 177c7 1 13 7 14 16M182 184c-7-1-12-7-13-15" stroke="#fff" stroke-width="2.2" fill="none"/><path d="M163 174a8 8 0 0 1 4-2.5" stroke="#fff" stroke-width="2.6" stroke-linecap="round" fill="none"/>` },
  bone: { slot: "toy", top: () => `<g transform="translate(36 186) rotate(-12)"><path d="M-13 -4C-12 -12 -24 -13 -23 -5C-30 -3 -28 8 -21 6C-19 12 -11 10 -13 4H13C11 10 19 12 21 6C28 8 30 -3 23 -5C24 -13 12 -12 13 -4Z" fill="#fff8ec" ${s2(2.2)}/><path d="M-21 5C-19 11 -12 9 -13 3H13C12 9 19 11 21 5C17 6 15 2 13 1H-13C-15 2 -17 6 -21 5Z" fill="#d8c7ac"/><path d="M-12 -1.5H6" stroke="#fff" stroke-width="2" stroke-linecap="round"/></g>` },
  coffee: { slot: "toy", top: () => `<path d="M174 170c12-1 12 15-1 14" stroke="${INK}" stroke-width="7" fill="none"/><path d="M174 170c12-1 12 15-1 14" stroke="#fff" stroke-width="3" fill="none"/><path d="M151 165h25l-2 24c-5 3-16 3-21 0z" fill="#fff" ${s2(2.2)}/><path d="M168 165h8l-2 24c-3 2-6 2-9 2 3-8 4-17 3-26z" fill="#cfd5e2"/><path d="M151.5 172h24l-.8 8h-22.4z" fill="#7c5cff"/><ellipse cx="163.5" cy="165" rx="12.5" ry="3.4" fill="#6b3d1e" ${s2(2)}/>
    <path d="M159 159c-4-4 3-6 0-11M167 159c-4-4 3-6 0-11" stroke="#d9d2c7" stroke-width="2.4" fill="none" stroke-linecap="round" class="p-steam"/>` },
  frisbee: { slot: "toy", top: () => `<g transform="rotate(-10 36 182)"><path d="M15 182C15 190 57 190 57 182V185C57 194 15 194 15 185Z" fill="#c43c42" ${s2(2)}/><ellipse cx="36" cy="181.5" rx="21" ry="7.5" fill="#ff6b6b" ${s2(2.2)}/><ellipse cx="36" cy="181" rx="12" ry="3.8" fill="#ff9a94" stroke="#c43c42" stroke-width="1.4"/><path d="M20 180C23 177 28 175.5 33 175.5" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/></g>` },
  // garrafa pet deitada (barulhenta: o cachorro chacoalha)
  bottle: { slot: "toy", top: () => `<g transform="translate(168 182) rotate(-18)">
    <path d="M-20 -8h22l6 4h6v8h-6l-6 4h-22a6 6 0 0 1-6-6v-4a6 6 0 0 1 6-6z" fill="#bfe8ff" fill-opacity=".75" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>
    <rect x="14" y="-5" width="6" height="10" rx="1.5" fill="#2f7cf6" stroke="${INK}" stroke-width="1.6"/>
    <rect x="-16" y="-8" width="12" height="16" fill="#ff8a3d" opacity=".85"/>
    <path d="M-22 -3h14M-10 -6l3 5-3 5" stroke="#fff" stroke-width="1.6" fill="none" opacity=".8" stroke-linecap="round"/></g>` },
  park: { slot: "bg", bg: (id) => `<g ${sc(id)}>${sky(id, "#8fd3ff", "#e6f8ff")}<!--1--><circle cx="46" cy="38" r="26" fill="#fff3b0" opacity=".5"/><circle cx="46" cy="38" r="16" fill="#ffe066"/><!--/1-->${cloud(120, 34, 1)}${cloud(176, 58, 0.7)}
    <path d="M-10 128C30 100 70 108 104 118S170 98 214 116V210H-10Z" fill="#a9dc8f"/><path d="M-10 146C40 128 90 140 130 136S190 128 214 138V210H-10Z" fill="#86c96c"/><!--1-->${tree(46, 142, 1.05)}<!--/1-->${tree(176, 138, 0.8)}
    <path d="M150 146h44v5h-44zM154 134h36v5h-36zM156 151v10M188 151v10" fill="#b87a42" stroke="#7a4a24" stroke-width="1.6"/><path d="M-10 166C50 152 150 152 214 166V210H-10Z" fill="#6fba58"/>${tufts([[14, 172], [40, 182], [150, 176], [184, 184], [66, 190], [134, 194]], "#4f9a3f")}
    ${[[26, 186, "#ff8fb1"], [52, 174, "#fff"], [166, 188, "#ffe066"], [190, 172, "#fff"]].map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="3" fill="${c}"/><circle cx="${x}" cy="${y}" r="1.2" fill="#f39c12"/>`).join("")}</g>` },
  office: { slot: "bg", bg: (id) => `<g ${sc(id)}>${sky(id, "#f6efe4", "#e8dccb")}<rect x="112" y="18" width="76" height="62" rx="4" fill="#fff" stroke="#b7a58d" stroke-width="3"/><rect x="117" y="23" width="66" height="52" fill="#a9dcff"/><path d="M117 62l14-14 10 8 16-20 26 26v13h-66z" fill="#7f93b8"/><path d="M121 62h8v13h-8zM133 52h9v23h-9zM146 44h11v31h-11zM161 56h10v19h-10z" fill="#5f719a"/><path d="M150 23v52M117 48h66" stroke="#fff" stroke-width="3"/><path d="M117 23h26l-26 30z" fill="#fff" opacity=".35"/>
    <rect x="14" y="26" width="58" height="40" rx="3" fill="#fff" stroke="#b7a58d" stroke-width="2.6"/><path d="M22 58V46M32 58V40M42 58V48M52 58V34M62 58V42" stroke="#7c5cff" stroke-width="5"/><path d="M20 40l14-8 14 6 16-9" stroke="#26a65b" stroke-width="2.2" fill="none"/>
    <rect y="148" width="200" height="52" fill="#c99f70"/><path d="M0 148H200M0 164H200M0 182H200M40 148V164M120 148V164M80 164V182M170 164V182" stroke="#a87c4e" stroke-width="1.8"/><rect y="142" width="200" height="7" fill="#fff" stroke="#cdbda6" stroke-width="1.4"/>
    <path d="M-4 112H58V118H-4Z" fill="#9a6a3c" stroke="#6b4522" stroke-width="1.8"/><path d="M4 118v32M52 118v32" stroke="#6b4522" stroke-width="5"/><rect x="14" y="88" width="34" height="20" rx="2" fill="#3b4254" stroke="#262b38" stroke-width="2"/><rect x="17" y="91" width="28" height="14" fill="#7fc3ff"/><path d="M31 108v4" stroke="#262b38" stroke-width="5"/>
    <path d="M166 148l3-20h20l3 20z" fill="#e07a55" stroke="#8a4126" stroke-width="1.8"/><path d="M179 128C162 120 160 104 166 96C176 104 180 114 179 128ZM179 128C196 120 198 104 192 96C182 104 178 114 179 128ZM179 128C172 110 174 96 179 86C184 96 186 110 179 128Z" fill="#4caf50" stroke="#2e7d32" stroke-width="1.6"/></g>` },
  beach: { slot: "bg", bg: (id) => `<g ${sc(id)}>${sky(id, "#6cc7f5", "#ffe9c2")}<!--1--><circle cx="44" cy="40" r="30" fill="#fff1b0" opacity=".45"/><circle cx="44" cy="40" r="18" fill="#ffdc5c"/><!--/1-->${cloud(116, 30, 0.9)}${cloud(84, 58, 0.5)}
    <path d="M-4 108H204V146H-4Z" fill="#2f95dc"/><path d="M-4 108H204V118H-4Z" fill="#57b4ec"/><path d="M0 124q12 -6 25 0t25 0t25 0t25 0t25 0t25 0t25 0t25 0M10 134q12 -6 25 0t25 0t25 0t25 0t25 0t25 0t25 0" stroke="#bfe8ff" stroke-width="2.2" fill="none" opacity=".8"/>
    <!--1--><path d="M76 108l20-2 4 6H80zM88 106V84l12 18z" fill="#fff" stroke="#8fb2cc" stroke-width="1.4"/><!--/1--><path d="M-4 144C40 134 80 150 120 142S180 138 204 146V204H-4Z" fill="#fff" opacity=".8"/><path d="M-4 149C40 139 80 155 120 147S180 143 204 151V204H-4Z" fill="#f6d79a"/><path d="M-4 176C60 166 140 182 204 172V204H-4Z" fill="#e9bf78"/>
    <path d="M166 160L176 72" stroke="#8a5a2b" stroke-width="5"/><path d="M130 84C136 52 176 40 206 70C196 70 190 74 186 80C178 74 168 74 160 82C150 76 138 76 130 84Z" fill="#ff6464" stroke="#b03a3a" stroke-width="1.8"/><path d="M160 82C160 66 168 56 176 55C182 60 186 70 186 80C178 74 168 74 160 82Z" fill="#fff"/>
    <!--1--><path d="M30 186l3-8 3 8 8 1-6 5 2 8-7-4-7 4 2-8-6-5z" fill="#ff9d5c" stroke="#c4672c" stroke-width="1.4"/><!--/1--><path d="M138 188a8 8 0 0 1 16 0q-8 4-16 0z" fill="#ffd2de" stroke="#d1859a" stroke-width="1.4"/></g>` },
  space: { slot: "bg", bg: (id) => `<g ${sc(id)}>${sky(id, "#140f36", "#43307e")}<ellipse cx="50" cy="70" rx="80" ry="26" fill="#8a4fd0" opacity=".3" transform="rotate(-24 50 70)"/><ellipse cx="150" cy="110" rx="70" ry="22" fill="#3fa2d8" opacity=".25" transform="rotate(-24 150 110)"/>
    ${dots([[20, 30], [60, 18], [176, 26], [150, 92], [30, 110], [186, 110], [14, 150], [90, 12], [120, 34], [74, 48], [104, 74], [10, 78]])}${sparkle(46, 60, 6, "#ffe680")}${sparkle(176, 136, 5, "#c9bfff")}
    <circle cx="156" cy="52" r="20" fill="#ff9f68"/><path d="M170 38A20 20 0 1 1 142 66A24 24 0 0 0 170 38Z" fill="#c4562f"/><path d="M138 46q14 6 34 0M137 56q16 6 36 2" stroke="#ffc79d" stroke-width="2.2" fill="none" opacity=".7"/><path d="M130 62C118 70 124 76 148 66S194 42 186 38C184 37 180 38 176 40" stroke="#ffe0b8" stroke-width="4" fill="none" stroke-linecap="round"/>
    <!--1--><circle cx="26" cy="96" r="8" fill="#6fe0d0"/><path d="M32 91a8 8 0 1 1-11 11a10 10 0 0 0 11-11z" fill="#2f9a94"/><!--/1--><path d="M-10 170C40 150 160 150 210 170V210H-10Z" fill="#8d7be0"/><path d="M-10 182C50 170 150 170 210 182V210H-10Z" fill="#6a58c0"/>
    ${[[40, 172, 10, 3.5], [156, 168, 13, 4], [96, 164, 7, 2.4], [184, 186, 8, 3]].map(([x, y, a, b]) => `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="#54449f"/><path d="M${x - a} ${y}a${a} ${b} 0 0 0 ${a * 2} 0" stroke="#b5a7f5" stroke-width="1.4" fill="none"/>`).join("")}</g>` },
  // ---- época (Natal, Carnaval, Páscoa, Festa Junina, Halloween)
  santa: { slot: "head", head: () => `<path d="M64 52C62 24 88 8 114 16C134 22 148 36 152 56C146 50 140 47 134 47L136 54Z" fill="#e2312d" ${s2(2.4)}/><path d="M114 16C134 22 148 36 152 56C146 50 140 47 134 47C130 34 124 24 114 16Z" fill="#a81f22"/><path d="M76 36C80 26 90 20 101 20" stroke="#ff8d84" stroke-width="4" fill="none" stroke-linecap="round"/>
    <path d="M58 50C56 42 64 40 68 43C72 37 80 37 84 41C90 36 98 36 102 41C108 36 116 37 120 41C126 38 134 40 136 45C144 46 146 56 138 59C132 64 124 62 120 60C114 65 106 64 102 61C96 65 88 64 84 61C78 64 70 63 67 59C60 60 56 56 58 50Z" fill="#fff" ${s2(2.2)}/><path d="M70 57C76 60 82 58 86 57M104 58C110 61 116 59 122 57" stroke="#cfd6e2" stroke-width="2.2" fill="none" stroke-linecap="round"/>
    <circle cx="153" cy="60" r="10" fill="#fff" ${s2(2.2)}/><path d="M147 64a8 8 0 0 0 12 1" stroke="#cfd6e2" stroke-width="2.2" fill="none" stroke-linecap="round"/>` },
  reindeer: { slot: "head", head: () => `<path d="M58 62C60 30 140 30 142 62" stroke="#7a4a24" stroke-width="5" fill="none" stroke-linecap="round"/>
    <path d="M74 40L62 12M66 24L52 20M68 32L80 16M126 40L138 12M134 24L148 20M132 32L120 16" stroke="#9a6532" stroke-width="5.5" stroke-linecap="round" fill="none"/>
    <circle cx="100" cy="94" r="8" fill="#e2312d" stroke="${INK}" stroke-width="1.8"/><circle cx="97" cy="91" r="2.4" fill="#fff" opacity=".7"/>` },
  xmas_sweater: { slot: "body", cloth: (id) => garment(id, "#c62828", `<path d="M-56 142l8-6 8 6 8-6 8 6 8-6 8 6 8-6 8 6 8-6 8 6 8-6 8 6 8-6 8 6 8-6 8 6 8-6 8 6 8-6 8 6 8-6 8 6 8-6 8 6 8-6 8 6" stroke="#fff" stroke-width="3" fill="none"/><path d="M-60 150H220" stroke="#2e7d32" stroke-width="3.4"/><path d="M-60 172H220" stroke="#fff" stroke-width="3" stroke-dasharray="4 4"/>
    <path d="M100 148L88 170H112Z" fill="#2e8b3a" ${s2(1.4)}/>${star(100, 149, 4, "#ffd54a", "#a87a12")}<circle cx="97" cy="163" r="1.7" fill="#ffd54a"/><circle cx="103" cy="166" r="1.7" fill="#fff"/>${[[68, 161], [132, 161]].map(([x, y]) => `<path d="M${x} ${y - 5}v10M${x - 4.5} ${y - 2.5}l9 5M${x + 4.5} ${y - 2.5}l-9 5" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>`).join("")}`,
    `<path d="M74 126C86 142 114 142 126 126" stroke="${INK}" stroke-width="10" fill="none" stroke-linecap="round"/><path d="M74 126C86 142 114 142 126 126" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round"/>`) },
  xmas_night: { slot: "bg", bg: (id) => `<g ${sc(id)}>${sky(id, "#141f45", "#4a5fa0")}<circle cx="158" cy="38" r="26" fill="#fff6c8" opacity=".16"/><circle cx="158" cy="38" r="16" fill="#fff6c8"/><circle cx="153" cy="34" r="3" fill="#e8dda0"/><circle cx="163" cy="43" r="2.4" fill="#e8dda0"/>
    ${dots([[30, 20], [70, 34], [120, 16], [186, 80], [14, 70], [100, 50], [134, 90], [60, 78], [90, 90], [184, 20], [110, 112]])}<path d="M-10 146C40 118 70 140 110 130S180 122 214 138V210H-10Z" fill="#8fa5d8"/>
    <path d="M140 138h36v18h-36z" fill="#8a4a2c" stroke="#5c2d18" stroke-width="1.6"/><path d="M134 140l24-20 24 20z" fill="#fff" stroke="#b9c8e4" stroke-width="1.6"/><rect x="146" y="143" width="8" height="8" fill="#ffd86b"/><rect x="162" y="143" width="8" height="13" fill="#5c2d18"/>
    <path d="M-10 164C50 148 150 150 214 162V210H-10Z" fill="#eef4ff"/><path d="M-10 184C50 172 140 180 214 178V210H-10Z" fill="#cfdcf4"/><!--1-->${fir(30, 170, 1.15)}
    <g>${[[22, 124, "#e2312d"], [38, 130, "#ffd54a"], [20, 146, "#4fc3f7"], [34, 150, "#e2312d"], [44, 162, "#ffd54a"], [14, 163, "#ff8fb1"]].map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="3" fill="${c}"/>`).join("")}${star(30, 95, 8, "#ffd54a", "#a87a12")}</g><!--/1--></g>` },
  elf_hat: { slot: "head", head: () => `<path d="M64 52C64 30 84 10 112 8C130 6 150 14 166 30C154 30 144 34 138 42L136 54Z" fill="#2e9b4f" ${s2(2.4)}/><path d="M112 8C130 6 150 14 166 30C154 30 144 34 138 42C132 28 124 16 112 8Z" fill="#1f7a3c"/><path d="M80 34C86 24 96 18 106 16" stroke="#7fd69a" stroke-width="4" fill="none" stroke-linecap="round"/>
    <path d="M58 54L66 44L74 54L82 44L90 54L98 44L106 54L114 44L122 54L130 44L138 54L142 52L138 62H62Z" fill="#e2312d" ${s2(2)}/><circle cx="168" cy="32" r="7.500" fill="#ffd54a" ${s2(2)}/><path d="M163 33h10M168 33v5" stroke="#a87a12" stroke-width="1.600" stroke-linecap="round"/>` },
  xmas_scarf: { slot: "neck", neck: () => `<path d="M70 118C86 130 114 130 130 118L132 130C114 142 86 142 68 130Z" fill="#e2312d" ${s2(2)}/><path d="M74 125C88 134 112 134 126 125" stroke="#fff" stroke-width="3" stroke-dasharray="5 5" fill="none"/>
    <path d="M108 132L118 166L105 169L99 136Z" fill="#e2312d" ${s2(2)}/><path d="M103 150l13-3M105 160l13-3" stroke="#fff" stroke-width="2.600"/><path d="M106 169l-2 6M110 168l-1 6M114 167l1 6" stroke="#2e9b4f" stroke-width="2.400" stroke-linecap="round"/>` },
  santa_suit: { slot: "body", closed: true, cloth: (id) => garment(id, "#d62828", `<path d="M-60 178H220" stroke="#fff" stroke-width="9"/><path d="M-60 162H220" stroke="#2b2b33" stroke-width="7"/><rect x="91" y="156" width="18" height="12" rx="2" fill="#ffd54a" stroke="${INK}" stroke-width="1.600"/><rect x="96" y="159" width="8" height="6" fill="#2b2b33"/><circle cx="100" cy="140" r="2.600" fill="#fff"/><circle cx="100" cy="150" r="2.600" fill="#fff"/>`,
    `<path d="M72 124C86 138 114 138 128 124" stroke="${INK}" stroke-width="12" fill="none" stroke-linecap="round"/><path d="M72 124C86 138 114 138 128 124" stroke="#fff" stroke-width="8" fill="none" stroke-linecap="round"/>`) },
  xmas_tree: { slot: "deco", scene: () => `<ellipse cx="27" cy="225" rx="22" ry="3.5" fill="#000" opacity=".16"/><path d="M23 226v-10h8v10z" fill="#8a5428" ${s2(1.6)}/><path d="M27 162L13 184H20L6 203H15L0 218H54L39 203H48L34 184H41Z" fill="#2f8f4e" ${s2(2)}/><path d="M27 162L41 184H34L48 203H39L54 218H33Z" fill="#23733e"/>
    <path d="M16 192q12 6 24-2M8 210q20 8 38-2" stroke="#ffd54a" stroke-width="2" fill="none"/>${[[20, 188, "#e2312d"], [34, 195, "#4fc3f7"], [14, 208, "#ffd54a"], [28, 213, "#e2312d"], [42, 207, "#b48cf2"]].map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="2.600" fill="${c}"/>`).join("")}${star(27, 160, 6, "#ffd54a", "#a87a12")}`, front: true },
  snowman: { slot: "deco", scene: () => `<ellipse cx="27" cy="225" rx="22" ry="3.5" fill="#000" opacity=".16"/><circle cx="27" cy="206" r="18" fill="#fff" ${s2(2)}/><path d="M43 198a18 18 0 0 1-30 19a22 22 0 0 0 30-19z" fill="#cddcef"/><circle cx="27" cy="180" r="13.5" fill="#fff" ${s2(2)}/><path d="M39 174a13.5 13.5 0 0 1-22 14a17 17 0 0 0 22-14z" fill="#cddcef"/>
    <path d="M9 200L-1 190M45 198L54 188M3 194l-5 1M50 192l5 1" stroke="#7a4a24" stroke-width="2.6" stroke-linecap="round"/><path d="M14 189C20 195 34 195 40 189L41 195C34 200 20 200 13 195ZM34 194l7 14-7 2-4-14z" fill="#e2312d" ${s2(1.6)}/>
    <path d="M17 170V155h20v15z" fill="#33333d" ${s2(1.8)}/><path d="M17 164h20v5H17z" fill="#e2312d"/><rect x="11" y="168" width="32" height="5" rx="2.5" fill="#33333d" ${s2(1.6)}/><circle cx="22" cy="178" r="1.9" fill="#222"/><circle cx="32" cy="178" r="1.9" fill="#222"/><path d="M27 181l11 2.5-11 2z" fill="#f77f00" ${s2(1)}/><circle cx="27" cy="204" r="1.7" fill="#222"/><circle cx="27" cy="212" r="1.7" fill="#222"/>`, front: true },
  carnival_mask: { slot: "face", face: () => `<path fill-rule="evenodd" d="M58 72C66 60 88 62 100 72C112 62 134 60 142 72C145 88 132 97 118 93C110 91 104 85 100 85C96 85 90 91 82 93C68 97 55 88 58 72Z M70 79a10 8 0 1 0 20 0a10 8 0 1 0 -20 0Z M110 79a10 8 0 1 0 20 0a10 8 0 1 0 -20 0Z" fill="#7b2cbf" stroke="#3c096c" stroke-width="2"/>
    <path d="M140 70C148 50 158 40 170 32C164 50 156 62 142 76Z" fill="#ff5d8f" stroke="#3c096c" stroke-width="1.6"/><path d="M144 70C154 58 162 54 172 52C164 62 156 68 146 76Z" fill="#ffd54a" stroke="#3c096c" stroke-width="1.4"/>
    ${sparkle(100, 76, 4, "#ffd54a")}` },
  streamer: { slot: "neck", neck: () => `<path d="M66 120q8 12 17 5t17 5t17 -5t17 5" stroke="#ff5d8f" stroke-width="4.5" fill="none" stroke-linecap="round"/>
    <path d="M68 128q8 12 16 5t16 5t16 -5t16 5" stroke="#ffd54a" stroke-width="4" fill="none" stroke-linecap="round"/>
    <path d="M72 136q7 10 14 4t14 4t14 -4t14 4" stroke="#4fc3f7" stroke-width="3.5" fill="none" stroke-linecap="round"/>` },
  bunny: { slot: "head", head: () => `<path d="M76 42C58 22 58 -2 74 0C90 2 94 24 90 42Z" fill="#fff" ${s2(2.4)}/><path d="M80 36C70 22 68 6 76 7C84 9 86 24 85 37Z" fill="#ffb3c6"/><path d="M124 42C134 28 150 22 150 14C146 -2 112 4 110 42Z" fill="#fff" ${s2(2.4)}/><path d="M117 36C117 18 126 8 136 10C134 20 124 26 121 37Z" fill="#ffb3c6"/><path d="M150 14C144 28 130 26 124 42C134 30 152 30 150 14Z" fill="#dfe3ea" ${s2(1.8)}/>
    <path d="M60 58C62 32 138 32 140 58" stroke="${INK}" stroke-width="9" fill="none" stroke-linecap="round"/><path d="M60 58C62 32 138 32 140 58" stroke="#ff8fb1" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M72 44C80 39 90 38 98 38" stroke="#ffd2de" stroke-width="2" fill="none" stroke-linecap="round"/>` },
  straw: { slot: "head", head: () => `<path d="M70 50C70 20 130 20 130 50Z" fill="#f2d084" ${s2(2.4)}/><path d="M112 26C126 30 130 40 130 50H116C119 40 117 32 112 26Z" fill="#c99a48"/><path d="M76 40C88 34 112 34 124 40M80 32C90 27 110 27 120 32M88 26V36M100 24V35M112 26V36" stroke="#c99a48" stroke-width="1.7" fill="none"/>
    <path d="M69.5 40C86 46 114 46 130.5 40L130 50C114 55 86 55 70 50Z" fill="#e0424f" ${s2(1.8)}/><path d="M76 45.5C90 49 110 49 124 45.5" stroke="#fff" stroke-width="1.8" fill="none" stroke-dasharray="3 3"/>
    <path d="M36 52C48 46 60 49 70 49C88 54 112 54 130 49C140 49 152 46 164 52C160 64 128 67 100 67S40 64 36 52Z" fill="#e9bf68" ${s2(2.4)}/><path d="M46 55C62 61 84 63 106 63M60 53L56 60M78 56L76 64M122 56L124 64M140 53L144 60" stroke="#c99a48" stroke-width="1.8" fill="none" stroke-linecap="round"/><path d="M38 60l-6 5M44 63l-4 6M160 61l6 5" stroke="#e9bf68" stroke-width="2.4" stroke-linecap="round"/>` },
  plaid: { slot: "body", cloth: (id) => `<defs><pattern id="${id}plaid" width="16" height="16" patternUnits="userSpaceOnUse"><rect width="16" height="16" fill="#d8323a"/><path d="M0 8h16M8 0v16" stroke="#7d1420" stroke-width="6" opacity=".5"/><path d="M0 8h16M8 0v16" stroke="#fff" stroke-width="1.6" opacity=".75"/></pattern></defs>` + garment(id, "#d8323a", `<rect x="-60" y="100" width="280" height="130" fill="url(#${id}plaid)"/><path d="M100 136V182" stroke="#7d1420" stroke-width="2"/>${[146, 157, 168].map((y) => `<circle cx="104" cy="${y}" r="1.9" fill="#fff"/>`).join("")}`,
    `<path d="M80 126L100 144L92 152L74 134ZM120 126L100 144L108 152L126 134Z" fill="#f04a50" ${s2(1.8)}/>`) },
  bonfire: { slot: "deco", scene: () => `<ellipse cx="27" cy="222" rx="26" ry="5" fill="#ff9d3a" opacity=".25"/><path d="M10 222L44 208M10 208L44 222" stroke="${INK}" stroke-width="11" stroke-linecap="round"/><path d="M10 222L44 208M10 208L44 222" stroke="#9a6532" stroke-width="7" stroke-linecap="round"/><path d="M12 208l10 4M44 208l-10 4" stroke="#c98d52" stroke-width="2" stroke-linecap="round"/>
    <path d="M27 214C8 212 6 194 16 182C17 190 21 191 22 186C21 176 26 168 32 162C31 174 40 178 43 188C47 202 42 213 27 214Z" fill="#ff7a1a" stroke="#b8400f" stroke-width="1.8" stroke-linejoin="round"/><path d="M27 213C15 210 16 198 22 192C24 197 26 196 27 190C28 184 30 182 32 179C32 188 38 192 37 201C36 209 33 212 27 213Z" fill="#ffc23a"/><path d="M27 212C21 210 22 203 26 199C28 203 32 203 31 208C30 211 29 212 27 212Z" fill="#fff3b0"/>`, front: true },
  witch: { slot: "head", head: () => `<path d="M68 54C80 38 88 20 98 8C106 0 118 4 126 16C118 14 114 18 115 24C121 34 128 44 132 54Z" fill="#463669" ${s2(2.4)}/><path d="M108 5C116 5 122 10 126 16C118 14 114 18 115 24C121 34 128 44 132 54H116C112 38 106 20 108 5Z" fill="#261b40"/><path d="M82 44C89 33 94 21 101 13" stroke="#8d76c2" stroke-width="3.2" fill="none" stroke-linecap="round"/>
    <path d="M70 44C86 50 114 50 128 44L132 54C114 60 86 60 67 54Z" fill="#f77f1a" ${s2(1.8)}/><rect x="91" y="45" width="18" height="14" rx="2" fill="none" stroke="${INK}" stroke-width="5.5"/><rect x="91" y="45" width="18" height="14" rx="2" fill="none" stroke="#ffd54a" stroke-width="3"/>
    <path d="M42 56C58 49 66 54 100 57C134 54 142 49 158 56C152 67 124 69 100 69S48 67 42 56Z" fill="#33264f" ${s2(2.4)}/><path d="M54 59C72 64 96 65 114 64" stroke="#7a64ab" stroke-width="2.6" fill="none" stroke-linecap="round"/>` },
  pumpkin: { slot: "toy", top: () => `<path d="M152 183C150 170 164 167 170 171C176 167 190 170 188 183C188 196 176 198 170 195C164 198 152 196 152 183Z" fill="#f78a1a" ${s2(2.2)}/><path d="M178 169C190 170 190 180 188 186C186 197 176 197 172 195C180 190 182 178 178 169Z" fill="#c45f00"/><path d="M163 170c-5 7-5 18 0 25M170 172v5M177 170c5 7 5 18 0 25" stroke="#c45f00" stroke-width="1.7" fill="none"/><path d="M168 171c-1-6 1-9 7-11l1 4c-3 1-4 4-3 7z" fill="#3f9a46" ${s2(1.6)}/>
    <path d="M160 181l4-5 4 5zM172 181l4-5 4 5z" fill="#4a2511"/><path d="M159 185q11 5 22 0c-1 4-4 6-6 6l-1-2-2 3h-4l-2-3-1 2c-3 0-5-2-6-6z" fill="#4a2511"/><path d="M157 178c1-3 2-4 4-5" stroke="#ffc98a" stroke-width="2.2" stroke-linecap="round" fill="none"/>` },
  // ---- só no baú semanal
  gold_crown: { slot: "head", head: () => `<path d="M70 52L74 22L88 38L100 14L112 38L126 22L130 52Z" fill="#ffd54a" stroke="#a87a12" stroke-width="2.2" stroke-linejoin="round"/>
    <rect x="69" y="47" width="62" height="8" rx="3" fill="#f5c542" stroke="#a87a12" stroke-width="2"/>
    <circle cx="100" cy="36" r="4" fill="#e2312d" stroke="#a87a12" stroke-width="1.4"/><circle cx="84" cy="44" r="3" fill="#2bb673"/><circle cx="116" cy="44" r="3" fill="#2bb673"/>
    ${sparkle(64, 26, 6, "#ffe680")}${sparkle(138, 20, 5, "#ffe680")}` },
  star_glasses: { slot: "face", face: () => `${star(80, 80, 19, "rgba(255,93,143,.22)", "#ff2d75").replace('stroke-width="1.5"', 'stroke-width="3.4"')}
    ${star(120, 80, 19, "rgba(255,93,143,.22)", "#ff2d75").replace('stroke-width="1.5"', 'stroke-width="3.4"')}<path d="M95 78h10" stroke="#ff2d75" stroke-width="3"/>` },
  medal: { slot: "neck", neck: () => `<path d="M84 122L100 150L116 122" stroke="#1e88e5" stroke-width="8" fill="none" stroke-linejoin="round"/>
    <circle cx="100" cy="154" r="11" fill="#ffd54a" stroke="#a87a12" stroke-width="2"/>${star(100, 154, 6, "#fff3b0", "#a87a12")}` },
  leather: { slot: "body", cloth: (id) => garment(id, `#2b2b2b`, `<path d="M91 130L100 178L109 130Z" fill="#f4f6fb"/><path d="M91 130L82 152L95 160M109 130L118 152L105 160" stroke="#666" stroke-width="2.4" fill="none" stroke-linejoin="round"/>
    <circle cx="126" cy="160" r="2" fill="#c0c0c0"/><circle cx="74" cy="160" r="2" fill="#c0c0c0"/>`) },
  rainbow: { slot: "bg", bg: (id) => `<g ${sc(id)}>${sky(id, "#8fd0ff", "#f2fbff")}<!--1-->${["#ef5350", "#ffa040", "#ffe04a", "#54cf7a", "#4aa8f0", "#9a66d8"].map((c, i) => `<path d="M${6 + i * 9} 172A${94 - i * 9} ${118 - i * 9} 0 0 1 ${194 - i * 9} 172" stroke="${c}" stroke-width="9.5" fill="none"/>`).join("")}
    <path d="M12 130A92 114 0 0 1 60 66" stroke="#fff" stroke-width="3" opacity=".5" fill="none" stroke-linecap="round"/><!--/1--><path d="M-10 164C50 144 150 144 214 164V210H-10Z" fill="#9edb7e"/><path d="M-10 182C50 170 150 170 214 182V210H-10Z" fill="#79c25f"/>${cloud(18, 160, 1.1)}${cloud(182, 160, 1.1)}${tufts([[56, 180], [146, 186], [90, 190]], "#57a544")}${sparkle(100, 30, 6, "#fff")}${sparkle(150, 22, 4, "#fff")}</g>` },
  trophy_deco: { slot: "deco", scene: () => `<ellipse cx="27" cy="225" rx="20" ry="3.5" fill="#000" opacity=".18"/><path d="M12 180C0 180 0 196 15 196M42 180C54 180 54 196 39 196" stroke="${INK}" stroke-width="7" fill="none"/><path d="M12 180C0 180 0 196 15 196M42 180C54 180 54 196 39 196" stroke="#f5c542" stroke-width="3.6" fill="none"/>
    <path d="M22 198h10v14H22z" fill="#d9a520" ${s2(1.8)}/><path d="M9 172h36C46 190 38 204 27 204S8 190 9 172Z" fill="#ffd54a" ${s2(2)}/><path d="M36 172h9C46 190 38 204 27 204C34 198 38 186 36 172Z" fill="#d49a1c"/><path d="M15 177C15 184 17 190 20 194" stroke="#fff6cf" stroke-width="3" fill="none" stroke-linecap="round"/><rect x="7" y="168" width="40" height="6" rx="3" fill="#ffe27a" ${s2(1.8)}/>${star(26, 185, 6.5, "#fff6cf", "#a87a12")}
    <path d="M12 224l3-13h24l3 13z" fill="#7a4a24" ${s2(2)}/><rect x="19" y="215" width="16" height="5" rx="1" fill="#ffd54a"/>`, front: true },
  // ---- 0.7.3: fantasias e cenários por nível (preço e nível em pet.py)
  chef: { slot: "head", head: () => `<path d="M70 48C54 46 52 26 68 22C70 8 90 4 100 13C110 4 130 8 132 22C148 26 146 46 130 48Z" fill="#fff" ${s2(2.4)}/><path d="M132 22C148 26 146 46 130 48H112C122 42 126 32 122 22Z" fill="#d7dbe6"/><path d="M86 24C89 31 89 37 87 43M113 24C110 31 110 37 112 43" stroke="#c3c9d6" stroke-width="2.2" fill="none" stroke-linecap="round"/>
    <path d="M69 44C86 49 114 49 131 44L130 59C114 64 86 64 70 59Z" fill="#f4f6fa" ${s2(2.4)}/><path d="M118 49L130 46L129 58L117 60Z" fill="#cfd5e2"/><path d="M80 49V59M92 50V61" stroke="#d7dbe6" stroke-width="2"/>` },
  bee: { slot: "body", cloth: (id) => garment(id, "#ffd54a", `<g fill="#2b2b2b"><rect x="-60" y="142" width="280" height="9"/><rect x="-60" y="160" width="280" height="9"/><rect x="-60" y="178" width="280" height="9"/></g>`),
    back: () => `<ellipse cx="62" cy="140" rx="20" ry="13" fill="#e8f6ff" fill-opacity=".85" stroke="#8fb8d8" stroke-width="2" transform="rotate(-30 62 140)"/>
    <ellipse cx="138" cy="140" rx="20" ry="13" fill="#e8f6ff" fill-opacity=".85" stroke="#8fb8d8" stroke-width="2" transform="rotate(30 138 140)"/>`,
    head: () => `<path d="M86 46C84 30 78 22 72 18M114 46C116 30 122 22 128 18" stroke="#2b2b2b" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="72" cy="17" r="5" fill="#2b2b2b"/><circle cx="128" cy="17" r="5" fill="#2b2b2b"/>` },
  pirate: { slot: "head", head: () => `<path d="M66 50C68 30 84 22 100 22S132 30 134 50Z" fill="#1d1d24" ${s2(2.4)}/>
    <path d="M40 46C42 34 52 26 62 26C70 14 88 8 100 8S130 14 138 26C148 26 158 34 160 46C150 50 144 58 136 62C118 52 82 52 64 62C56 58 50 50 40 46Z" fill="#2c2c38" ${s2(2.6)}/><path d="M138 26C148 26 158 34 160 46C150 50 144 58 136 62L124 57C136 50 142 38 138 26Z" fill="#15151c"/>
    <path d="M43 44C46 36 54 31 64 30C72 19 88 13 100 13S128 19 136 30C146 31 154 36 157 44" stroke="#d9a520" stroke-width="3.2" fill="none" stroke-linecap="round"/><path d="M66 59C84 50 116 50 134 59" stroke="#d9a520" stroke-width="2.6" fill="none" stroke-linecap="round"/><path d="M62 38C66 32 72 27 79 24" stroke="#fff" stroke-opacity=".3" stroke-width="3.4" fill="none" stroke-linecap="round"/>
    <path d="M86 40L114 26M86 26L114 40" stroke="${INK}" stroke-width="7" stroke-linecap="round"/><path d="M86 40L114 26M86 26L114 40" stroke="#fff6e4" stroke-width="4" stroke-linecap="round"/><path d="M90 29C90 20 110 20 110 29C110 34 107 36 106 37V42H94V37C93 36 90 34 90 29Z" fill="#fff6e4" ${s2(1.8)}/><circle cx="96" cy="30" r="2.7" fill="#1d1d24"/><circle cx="104" cy="30" r="2.7" fill="#1d1d24"/><path d="M98 38v4M102 38v4" stroke="#1d1d24" stroke-width="1.4"/>` },
  forest: { slot: "bg", bg: (id) => `<g ${sc(id)}>${sky(id, "#a6e0d0", "#f1fbd9")}<path d="M120 -10L80 170H126L196 -10Z" fill="#fff" opacity=".35"/><g fill="#8cc9b0">${[10, 46, 84, 122, 160, 196].map((x, i) => `<path d="M${x} ${50 + (i % 2) * 14}L${x - 26} 150H${x + 26}Z"/>`).join("")}</g>
    <path d="M-10 144C50 130 150 134 214 144V210H-10Z" fill="#7cc27a"/>${fir(16, 158, 1.2, "")}${fir(184, 156, 1.25, "")}${fir(54, 146, 0.8, "")}${fir(148, 145, 0.75, "")}<path d="M-10 168C50 154 150 156 214 168V210H-10Z" fill="#5faa62"/>
    <g stroke="#8a3a24" stroke-width="1.4"><path d="M34 190v-8h8v8z" fill="#fff3de"/><path d="M28 183a10 8 0 0 1 20 0z" fill="#ef5350"/><path d="M162 194v-7h7v7z" fill="#fff3de"/><path d="M157 188a8.5 7 0 0 1 17 0z" fill="#ef5350"/></g><g fill="#fff"><circle cx="34" cy="179" r="1.5"/><circle cx="41" cy="178" r="1.7"/><circle cx="163" cy="184" r="1.3"/><circle cx="168" cy="183" r="1.4"/></g>${tufts([[20, 184], [60, 192], [142, 190], [186, 180]], "#3d8a4a")}</g>` },
  hero: { slot: "body", back: () => `<path d="M64 124C38 148 26 176 34 198L166 198C174 176 162 148 136 124Z" fill="#e53935" stroke="${INK}" stroke-width="2.2"/>
    <path d="M56 152c-6 14-8 28-6 42M144 152c6 14 8 28 6 42" stroke="#9e1b1b" stroke-width="2" fill="none" opacity=".6"/>`,
    cloth: (id) => garment(id, `#1e63d6`, `<path d="M100 142l14 8-14 16-14-16Z" fill="#ffd54a" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/><path d="M96 150h8l-6 9" stroke="#e53935" stroke-width="2.6" fill="none"/>`) },
  detective: { slot: "head", head: (id) => `<clipPath id="${id}dt"><path d="M64 52C62 18 138 18 136 52Z"/></clipPath><path d="M64 52C62 18 138 18 136 52Z" fill="#b08d68" ${s2(2.4)}/><g clip-path="url(#${id}dt)"><path d="M60 34H140M60 46H140M76 14V60M92 14V60M108 14V60M124 14V60" stroke="#8a6a48" stroke-width="3" opacity=".7"/><path d="M112 14C140 20 140 40 140 60H120C124 44 120 26 112 14Z" fill="#5f4329" opacity=".55"/><path d="M70 44C73 34 80 28 90 27" stroke="#e6cba8" stroke-width="3.6" fill="none" stroke-linecap="round"/></g><path d="M64 52C62 18 138 18 136 52Z" fill="none" ${s2(2.4)}/>
    <path d="M100 27C94 18 84 18 82 24C84 30 94 30 100 27ZM100 27C106 18 116 18 118 24C116 30 106 30 100 27Z" fill="#7a5a3a" ${s2(1.8)}/>
    <path d="M64 49C48 48 42 58 48 64C60 68 66 60 74 56ZM136 49C152 48 158 58 152 64C140 68 134 60 126 56Z" fill="#9a7751" ${s2(2.2)}/><path d="M66 47C86 54 114 54 134 47C142 52 136 63 122 61C108 59 92 59 78 61C64 63 58 52 66 47Z" fill="#8a6743" ${s2(2.4)}/><path d="M74 53C88 56 106 56 120 55" stroke="#c9a67e" stroke-width="2.4" fill="none" stroke-linecap="round"/>`,
    top: () => `<path d="M168 176L182 192" stroke="${INK}" stroke-width="10" stroke-linecap="round"/><path d="M168 176L182 192" stroke="#8a5a34" stroke-width="5.5" stroke-linecap="round"/><circle cx="160" cy="166" r="14" fill="#cfeaff" fill-opacity=".8" stroke="${INK}" stroke-width="7"/><circle cx="160" cy="166" r="14" fill="none" stroke="#e8b23a" stroke-width="3.4"/><path d="M152 163a9 9 0 0 1 6-6" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/>` },
  city: { slot: "bg", bg: (id) => `<g ${sc(id)}>${sky(id, "#1a1f48", "#b0548a")}<circle cx="158" cy="38" r="24" fill="#fff4c4" opacity=".18"/><circle cx="158" cy="38" r="14" fill="#fff4c4"/>${dots([[20, 22], [54, 34], [90, 16], [124, 30], [186, 18], [70, 56]])}
    <path d="M-4 176V96H14V80H34V104H52V72H72V92H92V64H108V100H128V82H150V106H168V74H188V92H204V176Z" fill="#54427e"/>
    ${[[-4, 110, 30], [28, 92, 26], [58, 118, 24], [84, 100, 32], [120, 112, 24], [146, 90, 28], [176, 108, 30]].map(([x, y, w], n) => `<rect x="${x}" y="${y}" width="${w}" height="${180 - y}" fill="#2c2f5e"/><rect x="${x + w - 7}" y="${y}" width="7" height="${180 - y}" fill="#1f2249"/>` + Array.from({ length: 8 }, (_, i) => ((i + n) % 3 ? `<rect x="${x + 5 + (i % 2) * 9}" y="${y + 8 + (i >> 1) * 14}" width="5" height="7" rx="1" fill="#ffd86b"/>` : "")).join("")).join("")}
    <path d="M98 100V84M94 88h8" stroke="#2c2f5e" stroke-width="2.6"/><circle cx="98" cy="83" r="2" fill="#ff5d73"/><rect y="172" width="200" height="30" fill="#3b3f63"/><rect y="168" width="200" height="6" fill="#6f7499"/><path d="M0 187h200" stroke="#ffd54a" stroke-width="2.6" stroke-dasharray="14 10"/>
    <!--1--><path d="M24 170V122q0-8 9-8" stroke="#15172f" stroke-width="3.4" fill="none"/><circle cx="35" cy="117" r="13" fill="#ffe680" opacity=".25"/><circle cx="35" cy="116" r="4.5" fill="#fff3b0"/><!--/1--></g>` },
  dino: { slot: "body", cloth: (id) => garment(id, "#5cbf6a", `<path d="M78 130C88 144 112 144 122 130V176H78Z" fill="#d9f2bd"/><path d="M80 148H120M80 158H120M82 168H118" stroke="#a5cf8a" stroke-width="2.2"/><path d="M62 146l6 4M64 158l6 4M138 146l-6 4M136 158l-6 4" stroke="#3b8f4b" stroke-width="3" stroke-linecap="round"/>`),
    back: () => `<path d="M134 160C156 168 176 156 188 132C192 164 170 190 132 188Z" fill="#5cbf6a" ${s2(2.4)}/><path d="M134 178C158 182 178 168 188 140C190 168 168 190 132 188Z" fill="#3b8f4b"/><path d="M154 163l3-11 8 7M170 154l1-11 8 4" fill="#ff9f43" ${s2(1.8)}/>`,
    head: () => `<path d="M70 34L74 14L86 26L93 6L103 22L114 7L118 27L132 16L131 36Z" fill="#ff9f43" ${s2(2.4)}/><path d="M93 6L103 22L98 28Z M114 7L118 27L110 26Z M132 16L131 36L124 30Z M74 14L86 26L78 30Z" fill="#d97818"/>
    <path d="M58 58C54 26 78 22 100 22S146 26 142 58C136 48 122 44 100 44S64 48 58 58Z" fill="#5cbf6a" ${s2(2.4)}/><path d="M118 25C138 28 144 40 142 58C138 51 132 48 126 46C128 38 126 30 118 25Z" fill="#3b8f4b"/><path d="M66 42C70 33 78 29 88 28" stroke="#b4ecb0" stroke-width="3.6" fill="none" stroke-linecap="round"/>
    <circle cx="82" cy="33" r="5.5" fill="#fff" ${s2(1.8)}/><circle cx="118" cy="33" r="5.5" fill="#fff" ${s2(1.8)}/><circle cx="83" cy="33" r="2.6" fill="#222"/><circle cx="117" cy="33" r="2.6" fill="#222"/>` },
  viking: { slot: "head", head: () => `<path d="M62 54C62 22 138 22 138 54Z" fill="#a7b0bf" stroke="${INK}" stroke-width="2.2"/>
    <path d="M60 52h80" stroke="#8a6a3a" stroke-width="7"/><path d="M100 24v28" stroke="#8a6a3a" stroke-width="5"/>
    <path d="M64 42C50 38 42 24 46 10C54 22 62 28 70 32Z" fill="#fff7e6" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
    <path d="M136 42C150 38 158 24 154 10C146 22 138 28 130 32Z" fill="#fff7e6" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
    ${[74, 88, 112, 126].map((x) => `<circle cx="${x}" cy="52" r="2" fill="#d4a017"/>`).join("")}` },
  fountain: { slot: "deco", scene: () => `<ellipse cx="300" cy="225" rx="32" ry="4" fill="#000" opacity=".16"/><path d="M270 206C270 220 280 224 300 224S330 220 330 206Z" fill="#b8c0ce" ${s2(2)}/><path d="M316 206H330C330 220 320 224 304 224C314 220 317 214 316 206Z" fill="#8791a3"/><ellipse cx="300" cy="206" rx="30" ry="6" fill="#d7dde8" ${s2(2)}/><ellipse cx="300" cy="206.5" rx="25" ry="4" fill="#63b9f2"/>
    <path d="M295 204l1-24h8l1 24z" fill="#b8c0ce" ${s2(1.8)}/><path d="M284 178C286 186 314 186 316 178Z" fill="#b8c0ce" ${s2(1.8)}/><ellipse cx="300" cy="178" rx="16" ry="3.6" fill="#63b9f2" ${s2(1.6)}/>
    <g class="p-steam" fill="none" stroke-linecap="round"><path d="M300 176C298 158 284 158 281 182M300 176C302 158 316 158 319 182M300 176V158" stroke="#63b9f2" stroke-width="4"/><path d="M300 174C298 160 286 160 283 178M300 174C302 160 314 160 317 178" stroke="#e2f5ff" stroke-width="1.6"/></g>` },
  knight: { slot: "body", cloth: (id) => garment(id, "#b9c2cf", `<path d="M-60 148H220M-60 160H220M-60 172H220M-60 184H220" stroke="#7f8a9b" stroke-width="2.4"/><path d="M70 130C66 146 66 160 70 178" stroke="#fff" stroke-width="5" opacity=".7" fill="none"/>${[70, 130].map((x) => `<circle cx="${x}" cy="154" r="1.9" fill="#6d7788"/><circle cx="${x}" cy="166" r="1.9" fill="#6d7788"/>`).join("")}`,
    `<path d="M82 134h36v22c0 13-18 21-18 21s-18-8-18-21Z" fill="#c62828" ${s2(2.2)}/><path d="M100 134h18v22c0 13-18 21-18 21Z" fill="#8f1a1e"/><path d="M100 137v36M85 151h30" stroke="#ffd54a" stroke-width="4"/>`),
    neck: () => `<path d="M62 121C82 136 118 136 138 121L140 133C118 150 82 150 60 133Z" fill="#8d98a8" ${s2(2.2)}/><path d="M66 127C84 139 110 140 128 131" stroke="#e8edf4" stroke-width="3" fill="none" stroke-linecap="round"/>` },
  // conjunto do Thor: elmo com asas, armadura com capa, martelo com raios e tempestade
  thor_helm: { slot: "head", head: () => {
    const wing = `<path d="M62 50C44 46 28 28 24 2C34 10 42 14 49 15C46 10 45 5 45 0C56 10 66 24 70 40Z" fill="#fff" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M34 16C40 26 50 36 62 42M49 15C53 24 59 32 66 38" stroke="#b7c3d6" stroke-width="2" fill="none" stroke-linecap="round"/>`;
    return `${wing}<g transform="translate(200 0) scale(-1 1)">${wing}</g>
      <path d="M60 56C60 20 140 20 140 56Z" fill="#b9c4d4" stroke="${INK}" stroke-width="2.2"/><path d="M70 46C72 34 82 28 92 27" stroke="#fff" stroke-opacity=".8" stroke-width="4" fill="none" stroke-linecap="round"/>
      <path d="M94 29C96 24 104 24 106 29L104 60C102 65 98 65 96 60Z" fill="#8492a8" stroke="${INK}" stroke-width="1.8"/>
      <path d="M58 50C80 60 120 60 142 50L141 61C120 70 80 70 59 61Z" fill="#8492a8" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
      ${[[72, 59.5], [86, 62.5], [114, 62.5], [128, 59.5]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.4" fill="#ffd54a" stroke="#a87a12" stroke-width="1"/>`).join("")}<circle cx="100" cy="40" r="4" fill="#5fd0ff" stroke="${INK}" stroke-width="1.6"/>`; } },
  thor_armor: { slot: "body", back: () => `<path d="M64 122C36 146 22 176 30 199L170 199C178 176 164 146 136 122Z" fill="#d32f2f" stroke="${INK}" stroke-width="2.2"/>
    <path d="M54 150c-8 14-11 30-9 46M146 150c8 14 11 30 9 46" stroke="#8e1a1a" stroke-width="2.4" fill="none" opacity=".7"/>`,
    cloth: (id) => garment(id, `#263247`, `<path d="M100 130V178" stroke="#16202f" stroke-width="2"/>${[[84, 142], [116, 142], [81, 158], [119, 158]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="6.5" fill="#c9d3e0" stroke="${INK}" stroke-width="1.8"/><circle cx="${x - 1.500}" cy="${y - 1.500}" r="2.4" fill="#fff"/>`).join("")}
    <path d="M59 168C80 174 120 174 141 168L141 178H59Z" fill="#7a5230" stroke="${INK}" stroke-width="1.8"/><rect x="91" y="167" width="18" height="12" rx="2" fill="#ffd54a" stroke="#a87a12" stroke-width="1.8"/>`),
    neck: () => `<path d="M66 121C84 134 116 134 134 121L136 130C116 144 84 144 64 130Z" fill="#d32f2f" stroke="${INK}" stroke-width="1.8"/>
    <circle cx="70" cy="128" r="8" fill="#c9d3e0" stroke="${INK}" stroke-width="2"/><circle cx="130" cy="128" r="8" fill="#c9d3e0" stroke="${INK}" stroke-width="2"/><circle cx="70" cy="128" r="3" fill="#ffd54a"/><circle cx="130" cy="128" r="3" fill="#ffd54a"/>` },
  thor_hammer: { slot: "toy", top: () => `<g transform="translate(168 178) rotate(10)"><path d="M0 -44V0" stroke="${INK}" stroke-width="9" stroke-linecap="round"/><path d="M0 -43V0" stroke="#8a5a2b" stroke-width="5.5" stroke-linecap="round"/>
    <path d="M-2.500 -36l5 4M-2.500 -27l5 4M-2.500 -18l5 4" stroke="#5c3a18" stroke-width="1.8"/><circle cx="0" cy="-47" r="4" fill="#c9d3e0" stroke="${INK}" stroke-width="1.8"/>
    <path d="M-17 -10H17L21 -6V10L17 14H-17L-21 10V-6Z" fill="#aeb9c9" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/><path d="M-13 -10V14M13 -10V14" stroke="#75839a" stroke-width="2"/><path d="M-9 -6H9" stroke="#fff" stroke-opacity=".8" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M2 -4L-5 4H0L-2 11L6 2H1Z" fill="#5fd0ff" stroke="#1d6fa5" stroke-width="1"/></g>
    <path d="M190 152l-6 8h5l-4 8M142 168l6 5-5 1 5 6" stroke="#5fd0ff" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` },
  thunder: { slot: "bg", bg: (id) => {
    const bolt = (x, y, k) => `<path transform="translate(${x} ${y}) scale(${k})" d="M10 0L-8 34H4L-6 70L20 26H7L20 0Z" fill="#fff6b0" stroke="#ffd23f" stroke-width="2.5" stroke-linejoin="round"/>`;
    return `<g ${sc(id)}><defs><linearGradient id="${id}st" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1a2145"/><stop offset="1" stop-color="#5a6fb0"/></linearGradient></defs><rect width="200" height="200" fill="url(#${id}st)"/>
    <circle cx="168" cy="66" r="46" fill="#bcd6ff" opacity=".18"/>${bolt(160, 42, 1.15)}${bolt(28, 44, 0.9)}
    <path d="M-10 170L34 112L62 150L96 104L140 160L176 122L212 170V200H-10Z" fill="#2a3360"/><path d="M-10 180Q50 158 100 176T212 172V204H-10Z" fill="#1c2346"/>
    <g fill="#39447a"><ellipse cx="30" cy="30" rx="46" ry="18"/><ellipse cx="90" cy="18" rx="52" ry="20"/><ellipse cx="160" cy="30" rx="50" ry="19"/></g><g fill="#4d5a96"><ellipse cx="14" cy="20" rx="36" ry="14"/><ellipse cx="72" cy="8" rx="44" ry="15"/><ellipse cx="140" cy="16" rx="44" ry="15"/><ellipse cx="196" cy="12" rx="30" ry="16"/></g>
    <path d="M12 70l-4 12M56 78l-4 12M96 66l-4 12M128 84l-4 12M188 96l-4 12M76 104l-4 12" stroke="#a9c4ff" stroke-width="2" opacity=".55" stroke-linecap="round"/></g>`; } },
  mountain: { slot: "bg", bg: (id) => `<g ${sc(id)}>${sky(id, "#7fbcf0", "#eaf6ff")}${cloud(40, 36, 0.8)}${cloud(172, 28, 0.7)}<path d="M-20 160L30 84L64 120L96 78L132 126L166 92L220 160Z" fill="#a9c0dc"/>
    <path d="M-14 172L52 58L118 172Z" fill="#7f90b2"/><path d="M52 58L118 172H70L60 120Z" fill="#5d6d90"/><path d="M52 58L72 93L62 88L56 100L48 88L38 96L32 92Z" fill="#fff"/><path d="M52 58L72 93L62 88L56 96Z" fill="#cfdcf0"/>
    <path d="M78 178L148 40L218 178Z" fill="#6b7ca0"/><path d="M148 40L218 178H168L158 110Z" fill="#4b5a7d"/><path d="M148 40L170 84L158 78L152 94L142 78L130 90L126 83Z" fill="#fff"/><path d="M148 40L170 84L158 78L152 90Z" fill="#cfdcf0"/>
    <path d="M-10 164C50 148 150 154 214 160V210H-10Z" fill="#f4f8ff"/><path d="M-10 184C60 170 140 184 214 178V210H-10Z" fill="#d6e3f5"/>${fir(20, 176, 0.7, "#fff")}${fir(42, 184, 0.55, "#fff")}${fir(184, 178, 0.75, "#fff")}</g>` },
  astronaut: { slot: "head", head: () => `<circle cx="100" cy="76" r="60" fill="#bfe3ff" fill-opacity=".13"/><circle cx="100" cy="76" r="60" fill="none" stroke="${INK}" stroke-width="10"/><circle cx="100" cy="76" r="60" fill="none" stroke="#eef2f8" stroke-width="6"/><path d="M152 106A60 60 0 0 1 60 121" stroke="#b5bfce" stroke-width="5" fill="none"/>
    <path d="M52 62C56 44 68 32 82 28" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round" opacity=".85"/><path d="M50 76v4" stroke="#fff" stroke-width="6" stroke-linecap="round" opacity=".7"/>
    <path d="M100 16V6" ${s2(5)}/><circle cx="100" cy="5" r="5" fill="#ff5d73" ${s2(1.8)}/><rect x="34" y="66" width="12" height="22" rx="5" fill="#ff8a3d" ${s2(2.2)}/><rect x="154" y="66" width="12" height="22" rx="5" fill="#ff8a3d" ${s2(2.2)}/>` },
  aurora: { slot: "bg", bg: (id) => `<g ${sc(id)}>${sky(id, "#0a1230", "#24487a")}<defs><linearGradient id="${id}au" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b79bff" stop-opacity=".1"/><stop offset=".55" stop-color="#4ff0b0" stop-opacity=".75"/><stop offset="1" stop-color="#4ff0b0" stop-opacity="0"/></linearGradient></defs>
    <path d="M-10 30C30 -4 60 60 100 24S170 10 210 34V96C170 78 140 106 100 88S30 104 -10 92Z" fill="url(#${id}au)"/><path d="M-10 10C40 -10 80 40 120 4S180 10 210 14V64C170 50 140 80 110 58S40 74 -10 62Z" fill="url(#${id}au)" opacity=".7"/>${dots([[20, 20], [70, 14], [150, 18], [186, 30], [40, 112], [176, 108], [100, 8], [124, 104], [12, 96]])}
    <path d="M-10 168L36 118L62 146L104 108L146 150L176 126L214 160V210H-10Z" fill="#1c2f5c"/><path d="M36 118L48 131L38 128L30 136L26 129ZM104 108L120 124L108 121L100 132L90 121Z" fill="#b5cdf0"/><path d="M-10 166C50 150 150 154 214 164V210H-10Z" fill="#dbe9ff"/><path d="M-10 184C60 172 140 184 214 178V210H-10Z" fill="#b0c8ee"/>
    ${fir(184, 174, 0.8, "#dbe9ff")}<!--1--><path d="M12 178a18 17 0 0 1 36 0z" fill="#f2f8ff" stroke="#7d99c6" stroke-width="1.8"/><path d="M24 178v-5a6 6 0 0 1 12 0v5z" fill="#ffd86b" stroke="#7d99c6" stroke-width="1.6"/><path d="M17 170h26M24 163h13M30 162v8" stroke="#9db6dc" stroke-width="1.4"/><!--/1--></g>` },
  royal_cape: { slot: "body", back: (id) => `<defs><linearGradient id="${id}rc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8e24aa"/><stop offset="1" stop-color="#5e1580"/></linearGradient></defs>
    <path d="M62 122C34 148 22 178 30 200L170 200C178 178 166 148 138 122Z" fill="url(#${id}rc)" stroke="${INK}" stroke-width="2.2"/>
    <path d="M30 196h140" stroke="#fff" stroke-width="7"/>${[40, 60, 80, 100, 120, 140, 160].map((x) => `<circle cx="${x}" cy="196" r="1.8" fill="#2b2b2b"/>`).join("")}`,
    neck: () => `<path d="M64 120C84 136 116 136 136 120L138 130C116 148 84 148 62 130Z" fill="#fff" stroke="${INK}" stroke-width="1.8"/>
    ${[74, 88, 100, 112, 126].map((x, i) => `<circle cx="${x}" cy="${130 + (i === 2 ? 4 : i % 2 ? 3 : 0)}" r="1.8" fill="#2b2b2b"/>`).join("")}<circle cx="100" cy="142" r="5" fill="#ffd54a" stroke="#a87a12" stroke-width="1.6"/>` },
  diamond_crown: { slot: "head", head: () => `<path d="M68 52L72 20L86 36L100 10L114 36L128 20L132 52Z" fill="#e8f4ff" stroke="#6aa6d8" stroke-width="2.2" stroke-linejoin="round"/>
    <rect x="67" y="46" width="66" height="9" rx="3" fill="#cfe6ff" stroke="#6aa6d8" stroke-width="2"/>
    <path d="M100 26l6 8-6 8-6-8Z" fill="#7fd3ff" stroke="#3a86c8" stroke-width="1.4"/><path d="M78 38l4 5-4 5-4-5ZM122 38l4 5-4 5-4-5Z" fill="#ff9ad5" stroke="#c8559a" stroke-width="1.2"/>
    ${sparkle(140, 18, 6, "#fff")}${sparkle(62, 26, 5, "#e8f4ff")}` },
  castle_bg: { slot: "bg", bg: (id) => `<g ${sc(id)}>${sky(id, "#ffb3d9", "#fff1dc")}<!--1--><circle cx="40" cy="36" r="24" fill="#fff" opacity=".4"/><circle cx="40" cy="36" r="14" fill="#fff6c4"/><!--/1-->${cloud(84, 46, 0.7)}<path d="M-10 146C40 122 80 136 120 128S190 126 214 136V210H-10Z" fill="#bfe3a6"/>
    <!--1--><path d="M116 152V84h64v68z" fill="#d9c8ff" stroke="#7d62c4" stroke-width="2.2"/><path d="M164 84h16v68h-16z" fill="#b59df0"/><path d="M114 84v-9h9v5h8v-5h9v5h8v-5h9v5h8v-5h9v5h8v9z" fill="#d9c8ff" stroke="#7d62c4" stroke-width="2"/>
    ${[[108, 92, 20], [172, 92, 20], [139, 58, 20]].map(([x, y, w]) => `<path d="M${x} ${y}h${w}v${152 - y}h-${w}z" fill="#e8dcff" stroke="#7d62c4" stroke-width="2.2"/><path d="M${x + w - 7} ${y}h7v${152 - y}h-7z" fill="#b59df0"/><path d="M${x - 4} ${y}L${x + w / 2} ${y - 28}L${x + w + 4} ${y}Z" fill="#ff8fc0" stroke="#a84a7c" stroke-width="2.2" stroke-linejoin="round"/><path d="M${x + w / 2} ${y - 28}L${x + w + 4} ${y}H${x + w / 2 + 3}Z" fill="#d65f98"/><path d="M${x + w / 2} ${y - 28}v-9l9 4-9 4" fill="#ffd54a" stroke="#a87a12" stroke-width="1.3"/><path d="M${x + 6} ${y + 18}v-7a4 4 0 0 1 8 0v7z" fill="#6a4bb8"/>`).join("")}
    <path d="M140 152v-18a9 9 0 0 1 18 0v18z" fill="#7a4a24" stroke="#4d2c12" stroke-width="2"/><path d="M140 152C132 164 120 176 112 204H178C170 180 164 164 158 152Z" fill="#f6e2bc"/><!--/1--><path d="M-10 170C40 158 90 162 124 164C118 176 112 190 112 210H-10ZM168 164C184 162 200 164 214 168V210H180C178 192 172 176 168 164Z" fill="#94cf7c"/>
    ${tufts([[20, 180], [60, 188], [194, 184]], "#63a850")}${sparkle(30, 90, 6, "#fff")}${sparkle(92, 78, 5, "#fff")}</g>` },
  rug_royal: { slot: "rug", scene: () => rug("#7a2ba8", "#4c1170", "#ffd54a", `<ellipse cx="232" cy="221" rx="30" ry="3.6" fill="#ffd54a"/><ellipse cx="232" cy="221" rx="20" ry="2" fill="#7a2ba8"/>`) },
  // modelos de casinha: o desenho é o houseSVG de pethouse.js (comprar troca o modelo)
  house_iglu: { slot: "home" },
  house_tree: { slot: "home" },
  house_mansion: { slot: "home" },
  house_rocket: { slot: "home" },
  // ---- casinha (desenho no espaço da cena, 330 x 230; front = na frente do cachorro)
  rug_red: { slot: "rug", scene: () => rug("#c8353a", "#8f1f28", "#ffd54a") },
  rug_round: { slot: "rug", scene: () => rug("#3f7fe4", "#2450a0", "#cfe2ff") },
  rug_paw: { slot: "rug", scene: () => rug("#ecd6b2", "#b08a5a", "#fff6e4", [160, 200, 264, 304].map((x) => `<g fill="#a87c4a"><ellipse cx="${x}" cy="223" rx="5" ry="2.6"/><circle cx="${x - 5}" cy="218.5" r="1.6"/><circle cx="${x}" cy="217.5" r="1.6"/><circle cx="${x + 5}" cy="218.5" r="1.6"/></g>`).join("")) },
  bowl_basic: { slot: "bowl", scene: () => bowl(132, "#3f7fe4", "#2450a0", "#8fb8ff"), front: true },
  bowl_gold: { slot: "bowl", scene: () => bowl(132, "#ffd54a", "#c4901c", "#fff3b0") + sparkle(152, 204, 4, "#ffe680"), front: true },
  // minimalista: dois potinhos claros, um com ração e um com água
  bowl_duo: { slot: "bowl", scene: () => bowl(120, "#f2f1ee", "#c3bfb8", "#fff", 0.72) + bowl(149, "#f2f1ee", "#c3bfb8", "#fff", 0.72, true), front: true },
  plant: { slot: "deco", scene: () => `<ellipse cx="26" cy="225" rx="20" ry="3.5" fill="#000" opacity=".18"/><path d="M25 204C8 198 4 182 8 170C20 176 26 188 25 204ZM25 204C42 198 48 182 44 168C32 176 24 188 25 204Z" fill="#3f9a46" ${s2(1.6)}/><path d="M25 204C14 188 16 170 26 156C36 170 36 188 25 204Z" fill="#5cbf6a" ${s2(1.6)}/><path d="M25 202C25 186 25 174 26 164M22 196C16 190 12 184 10 177M28 196C34 190 39 183 42 175" stroke="#2c7a34" stroke-width="1.5" fill="none"/>
    <path d="M10 204h32l-4 20H14Z" fill="#e07a55" ${s2(2)}/><path d="M32 205h9l-4 18h-8z" fill="#b5532f"/><rect x="7" y="200" width="38" height="7" rx="2.5" fill="#f09470" ${s2(1.8)}/>`, front: true },
  lamp: { slot: "deco", scene: () => `<circle cx="310" cy="52" r="30" fill="#ffe680" opacity=".18"/><circle cx="310" cy="52" r="18" fill="#fff0a8" opacity=".35"/><path d="M307 66h6v150h-6z" fill="#4b515d" ${s2(1.6)}/><path d="M298 224l4-9h16l4 9z" fill="#4b515d" ${s2(1.8)}/><rect x="303" y="120" width="14" height="5" rx="2" fill="#6d7482" ${s2(1.4)}/><rect x="303" y="66" width="14" height="5" rx="2" fill="#6d7482" ${s2(1.4)}/>
    <path d="M299 40h22l-4 27h-14z" fill="#fff3b0" ${s2(2)}/><path d="M310 40v27M301 50h18" stroke="${INK}" stroke-width="1.3"/><path d="M295 41l8-11h14l8 11z" fill="#4b515d" ${s2(2)}/><circle cx="310" cy="27" r="3" fill="#6d7482" ${s2(1.4)}/>` },
  flags: { slot: "deco", scene: () => {
    const cols = [["#ef5350", "#b93a3a"], ["#ffd54a", "#d19f1c"], ["#54c472", "#33914e"], ["#4a9df0", "#2c6fb8"], ["#ff7dbb", "#c9508c"], ["#ffa040", "#cf7420"]];
    let out = `<path d="M0 20Q165 72 330 20" stroke="#7a4a24" stroke-width="2" fill="none"/>`;
    for (let i = 1; i < 14; i++) {
      const t = i / 14, x = r1(330 * t), y = r1(20 + 2 * t * (1 - t) * 52), [c, d] = cols[i % 6];
      out += `<path d="M${r1(x - 8)} ${y}H${r1(x + 8)}L${x} ${r1(y + 18)}Z" fill="${c}" ${s2(1.3)}/><path d="M${r1(x + 1)} ${r1(y + 1)}H${r1(x + 7)}L${x} ${r1(y + 16)}Z" fill="${d}"/>`;
    }
    return out;
  } },
};

// ------------------------------------------------------------ raças e cores
// Raça = formato (orelhas, focinho, marcas). Cor = pelagem; "" usa a cor típica da raça.
// Ids iguais aos de pet.py (BREEDS/COLORS; um teste confere).
export const COLORS = {
  caramelo: { name: "Caramelo", sw: "#e08c3e", fur: ["#f7b56c", "#e08c3e", "#b9642a"], body: ["#e9984a", "#c06a2b"], ear: ["#8f4a1c", "#5a2a0c"] },
  chocolate: { name: "Chocolate", sw: "#7a4a2a", fur: ["#b07a52", "#7f4e2c", "#55321b"], body: ["#8a5632", "#5f3a21"], ear: ["#4d2b16", "#2e180b"] },
  preto: { name: "Preto", sw: "#2c2c33", fur: ["#5a5a64", "#33333b", "#1b1b20"], body: ["#3d3d45", "#222228"], ear: ["#26262c", "#111115"] },
  branco: { name: "Branco", sw: "#f3f0ea", fur: ["#ffffff", "#f3f0ea", "#d6cfc2"], body: ["#f8f5ef", "#dcd4c6"], ear: ["#e6dfd2", "#c9bfae"] },
  creme: { name: "Creme", sw: "#ecd3a6", fur: ["#fbe9c8", "#ecd3a6", "#c9a874"], body: ["#f0d9b0", "#cfae7b"], ear: ["#c9a46b", "#9c7a45"] },
  dourado: { name: "Dourado", sw: "#f2b84b", fur: ["#ffd98a", "#f2b84b", "#c98a24"], body: ["#f5c062", "#d39433"], ear: ["#d9a03c", "#a8731f"] },
  ruivo: { name: "Ruivo", sw: "#d0582c", fur: ["#f08a5d", "#d0582c", "#9c3a17"], body: ["#db6a3a", "#a8431c"], ear: ["#8e3214", "#5e1f0a"] },
  cinza: { name: "Cinza", sw: "#9aa1b0", fur: ["#d3d7df", "#9aa1b0", "#6d7486"], body: ["#aab0bd", "#7e8596"], ear: ["#6b7282", "#4a5060"] },
  azulado: { name: "Cinza-azulado", sw: "#6f86a8", fur: ["#a9bad3", "#6f86a8", "#4a5d7c"], body: ["#7d93b4", "#53688a"], ear: ["#4f6386", "#33445f"] },
};
// cores extras (Armário): marcas = focinho, peito e patas; olhos = íris. Ids iguais aos de pet.py.
export const MARKS = {
  branco: { name: "Branco", c: ["#fffdf8", "#f1e3d0"] },
  creme: { name: "Creme", c: ["#fbe9c8", "#e6cc9c"] },
  caramelo: { name: "Caramelo claro", c: ["#f7d9a8", "#dfae6c"] },
  cinza: { name: "Cinza claro", c: ["#e4e7ec", "#c3c8d1"] },
  chocolate: { name: "Chocolate", c: ["#9a6a48", "#6e4529"] },
  preto: { name: "Preto", c: ["#4a4a52", "#2a2a30"] },
};
export const EYE_COLORS = {
  castanho: { name: "Castanho", c: ["#9a5a2a", "#24130a"] },
  mel: { name: "Mel", c: ["#e0a83c", "#6b4210"] },
  verde: { name: "Verde", c: ["#86cc7e", "#245a2a"] },
  azul: { name: "Azul", c: ["#8fd0ff", "#1d4f8a"] },
  cinza: { name: "Cinza", c: ["#c9d1db", "#4a5566"] },
};
const TAN = { fur: ["#f5c27a", "#d99a4e", "#a8692a"], ear: ["#c8843f", "#93571f"], light: ["#f7d9a8", "#dfae6c"], mark: ["#e9a25c", "#c47634"] };
const WHITE = ["#fffdf8", "#f1e3d0"];
// O formato de cada raça (cabeça, orelhas, corpo, rabo) está em dogart.js, com os mesmos ids.
export const BREEDS = {
  vira: { name: "Vira-lata", color: "caramelo" },
  beagle: { name: "Beagle", color: "caramelo", saddle: true },
  pinscher: { name: "Pinscher", color: "preto", tan: true },
  yorkshire: { name: "Yorkshire", color: "azulado", yorkie: true },
  shihtzu: { name: "Shih Tzu", color: "dourado", furEar: true },
  lhasa: { name: "Lhasa Apso", color: "creme", lhasa: true },
  husky: { name: "Husky", color: "cinza", blue: true },
  dalmata: { name: "Dálmata", color: "preto", spots: true },
  pug: { name: "Pug", color: "creme", pug: true },
  poodle: { name: "Poodle", color: "creme", curly: true, furEar: true },
  salsicha: { name: "Salsicha", color: "caramelo" },
  pitbull: { name: "Pitbull", color: "azulado" },
  rottweiler: { name: "Rottweiler", color: "preto", tan: true },
  spitz: { name: "Spitz (Lulu)", color: "ruivo" },
};
// raça/cor da pessoa: myPet() grava aqui e todo mascote sem raça explícita usa
let STYLE = { breed: "vira", color: "", extra: {}, gender: "" };
export function setPetStyle(p = {}) { STYLE = { breed: p.breed || "vira", color: p.color || "", extra: p.extra || {}, gender: p.gender || "" }; }

// escurece (n < 0) ou clareia uma cor #rrggbb
function shade(hex, n) {
  const v = parseInt(hex.slice(1), 16), f = (x) => Math.round(Math.max(0, Math.min(255, n < 0 ? x * (1 + n) : x + (255 - x) * n)));
  return "#" + [v >> 16, (v >> 8) & 255, v & 255].map((x) => f(x).toString(16).padStart(2, "0")).join("");
}

// cores e marcas de uma raça numa cor
export function coat(breedId, colorId, extra = {}) {
  const b = BREEDS[breedId] || BREEDS.vira;
  const c = COLORS[colorId] || COLORS[b.color];
  const k = { b, typical: !COLORS[colorId], fur: c.fur, body: c.body, ear: c.ear, white: WHITE, iris: ["#9a5a2a", "#24130a"], spot: c.ear[1] };
  // beagle: cabeça e orelhas na cor, corpo branco com sela preta, orelhas mais escuras
  if (b.saddle) Object.assign(k, { body: COLORS.branco.body, ear: [shade(c.ear[0], -0.15), shade(c.ear[1], -0.2)] });
  if (b.spots) Object.assign(k, { fur: COLORS.branco.fur, body: COLORS.branco.body, white: ["#ffffff", "#f2eee8"] });
  if (b.yorkie) Object.assign(k, { fur: TAN.fur, ear: TAN.ear, white: TAN.light });
  if (b.tan) k.white = TAN.mark;
  if (b.pug || b.curly) k.white = [c.fur[0], c.fur[1]];
  if (b.blue) k.iris = ["#8fd0ff", "#1d4f8a"];
  // lhasa: orelhas um tom acima do pelo, barba e bigode bem claros
  if (b.lhasa) Object.assign(k, { ear: c === COLORS.creme ? ["#e6bf83", "#bb8c4e"] : [c.fur[1], c.fur[2]], white: [shade(c.fur[0], 0.55), shade(c.fur[0], 0.15)] });
  // shih tzu e poodle: a orelha é de pelo, então por padrão tem a cor do pelo (a escolha em "Orelhas" vale por cima)
  if (b.furEar) k.ear = k.fur;
  // escolhas da pessoa por cima do padrão da raça
  if (MARKS[extra.marks]) { k.white = MARKS[extra.marks].c; k.marked = true; }
  if (COLORS[extra.ears]) { k.ear = COLORS[extra.ears].ear; k.earPicked = true; }
  if (EYE_COLORS[extra.eyes]) { k.iris = EYE_COLORS[extra.eyes].c; k.eyePicked = true; }
  return k;
}

// Quem fica em pé de lado (dogline.js): capa deitada nas costas, asas presas no lombo e saia em volta da cintura.
const WING = (a, b) => `<path d="M72 138C50 118 34 88 8 78C4 94 8 106 16 112C10 116 12 126 22 130C18 136 24 144 34 146C34 154 50 160 70 158Z" fill="${a}" ${s2()}/><path d="M16 112C30 112 42 120 54 130M22 130C34 130 46 136 58 142M34 146C44 146 52 148 62 150" stroke="${b}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`;
const BEE_WING = `<ellipse cx="52" cy="122" rx="27" ry="15" fill="#e8f6ff" stroke="#8fb8d8" stroke-width="2.4" transform="rotate(38 52 122)"/>`;
const ASIDE = {
  8: (f) => ({ cloth: cape(f, "#e5483f", "#8e1a1a") }),
  9: (f) => ({ cloth: cape(f, "#2a1470", "#7ff3ff", "#7ff3ff") }),
  10: (f) => { const w = wings(f, WING("#fff", "#e0b64a"), 0.95); return { behind: w.far, cloth: w.near }; },
  cape_blue: (f) => ({ cloth: cape(f, "#3d7be0", "#1f4f9e") }),
  hero: (f) => ({ cloth: cape(f, "#e53935", "#9e1b1b") }),
  thor_armor: (f) => ({ cloth: cape(f, "#d32f2f", "#8e1a1a") }),
  royal_cape: (f) => ({ cloth: cape(f, "#8e24aa", "#4a0f68", "#fff") }),
  bee: (f) => { const w = wings(f, BEE_WING, 0.95); return { behind: w.far, cloth: w.near }; },
  dino: (f) => ({ spikes: (f.spikes = true), behind: `<g transform="${f.m}"><path d="${f.T.back.filter((_, i) => i % 3 === 1).map(([x, y]) => `M${x - 24} ${y + 16}L${x - 8} ${y - 40}L${x + 24} ${y + 16}Z`).join("")}" fill="#ff9f43" stroke="${INK}" stroke-width="11" stroke-linejoin="round"/></g>` }),
};
const SKIRTS = {
  tutu: (f, id) => skirt(f, [["#ffe3f1", 150], ["#ffc4e0", 118], ["#ffa6cf", 84]]) + garment(id, "#ff7db8", `${sparkle(100, 152, 6, "#fff")}${sparkle(62, 146, 4, "#fff")}`) + belt(f, "#ffe07a", "#a87a12"),
  sundress: (f, id) => skirt(f, [["#ffd1e3", 138, "#f3a3c4"]], { fall: 0.5, n: 7, dots: "#fff" }) + garment(id, "#ffb3d1", [[84, 142, "#fff"], [116, 142, "#fff"], [100, 160, "#b388ff"], [60, 140, "#b388ff"], [40, 160, "#fff"]].map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="5" fill="${c}"/><circle cx="${x}" cy="${y}" r="2" fill="#ffb300"/>`).join("")) + belt(f, "#ff5d9e", "#a81f58"),
  gown: (f, id) => skirt(f, [["#7a35d8", 190, "#5a1fae"], ["#e3ccff", 128, "#b98cf0"]], { fall: 1, n: 7 }) + garment(id, "#8f48f2", `<path d="M100 150l8 9-8 10-8-10Z" fill="#ff4f93" stroke="${INK}" stroke-width="1.8"/>${sparkle(70, 146, 4, "#ffe9a8")}${sparkle(40, 158, 4, "#ffe9a8")}`) + belt(f, "#ffd54a", "#a87a12"),
};

// junta o visual do nível com os itens vestidos; outfit = { lugar: item | "none" }
function layers(n, id, outfit = {}, f = null, extra = {}) {
  const L = { behind: [], bg: [], back: [], cloth: [], neck: [], mid: [], face: [], head: [], toy: [], top: [] };
  const late = []; // capa e asa vêm por cima da roupa
  const aside = (o) => { if (o.behind) L.behind.push(o.behind); if (o.cloth) late.push(o.cloth); };
  for (const [layer, slot, svg] of levelPieces(n, id)) {
    if (outfit[slot]) continue;
    if (f && layer === "back" && slot === "body" && ASIDE[n]) { aside(ASIDE[n](f)); continue; }
    const dest = layer === "top" && slot === "toy" ? "toy" : slot === "head" || slot === "face" ? (layer === "top" ? slot : layer) : layer === "back" && slot === "bg" ? "bg" : layer;
    L[dest].push(svg);
  }
  for (const [slot, item] of Object.entries(outfit)) {
    const it = ITEMS[item];
    if (!it || it.slot !== slot) continue;
    for (const k of Object.keys(L)) {
      if (!it[k]) continue;
      if (f && slot === "body" && k === "back" && ASIDE[item]) aside(ASIDE[item](f));
      else L[slot === "toy" && k === "top" ? "toy" : k].push(f && k === "cloth" && SKIRTS[item] ? SKIRTS[item](f, id) : it[k](id, extra));
    }
  }
  L.cloth.push(...late);
  return Object.fromEntries(Object.entries(L).map(([k, v]) => [k, v.join("")]));
}

// cenário da cena inteira (atrás da casinha e do cachorro): o desenho de 200x200 fica à direita e
// continua espelhado para a esquerda, onde a casinha cobre quase tudo. "" = sem cenário.
// o que só pode aparecer uma vez fica entre <!--1--> e <!--/1--> e sai da cópia espelhada (sol, árvore, castelo…; lua do nível 6)
const ONE_SUN = /<!--1-->[^]*?<!--\/1-->|<circle cx="100" cy="80" r="66"[^>]*\/>/g;
// `top` = altura do chão (y do horizonte, petground.js): a casinha e os cachorros pisam nele
export function wideScene(level = 1, { outfit = {}, look = 0, top = 124 } = {}) {
  const lv = Math.max(1, Math.min(10, level | 0));
  const n = look === BARE ? 0 : look >= 1 && look <= lv ? look | 0 : lv;
  const id = `wide${++uid}`;
  const it = ITEMS[outfit.bg];
  const art = outfit.bg ? (it?.slot === "bg" ? it.bg(id) : "")
    : n ? levelPieces(n, id).filter(([layer, slot]) => layer === "back" && slot === "bg").map(([, , svg]) => svg).join("") : "";
  if (!art) return "";
  const g = grounded(outfit.bg || n, art, id, top);
  return `<svg viewBox="-90 0 290 200" preserveAspectRatio="xMaxYMax slice" class="ph-wide-svg" aria-hidden="true">
    <defs><clipPath id="${id}bgc"><rect x="-.5" width="201" height="200"/></clipPath></defs>
<g transform="translate(1.5 0) scale(-1 1)">${g.art.replace(ONE_SUN, "")}</g>${g.art}${g.floor}</svg>`;
}

// enfeites da casinha (tapete, comedouro, enfeite): SVG no espaço da cena (330 x 230)
const DECO_BOX = { bowl_duo: "100 204 68 24", fountain: "264 156 72 74", rug: "136 210 192 24", bowl: "106 200 52 30", deco: "-3 150 60 80", lamp: "276 20 68 206", flags: "50 26 130 52" };
// Brinquedo solto (brincar na casinha): recorta o desenho do item no espaço 200x200 do cachorro.
// "treat" = ossinho-petisco grátis (não é item da loja: ele come).
const TOY_BOX = { ball: "154 165 32 32", bone: "4 167 64 37", coffee: "146 146 40 48", frisbee: "12 168 48 28",
  pumpkin: "148 157 44 42", bottle: "138 160 60 44", thor_hammer: "136 124 64 74" };
const TREAT = ITEMS.bone.top().replace("#fff8ec", "#dda05a").replace("#d8c7ac", "#a86a2c").replace('"#fff"', '"#f3cf9c"');
export function toyMini(id) {
  if (id === "treat") return `<svg viewBox="${TOY_BOX.bone}" class="toy-mini long" aria-hidden="true">${TREAT}</svg>`;
  const it = ITEMS[id];
  if (!it?.top) return "";
  return `<svg viewBox="${TOY_BOX[id] || "140 160 60 44"}" class="toy-mini${id === "bone" ? " long" : ""}" aria-hidden="true">${it.top()}</svg>`;
}

// peça solta para a cena (petscene.js põe cada uma no lugar dela)
export function houseItem(id, slot) {
  const it = ITEMS[id];
  return it?.scene && it.slot === slot ? { kind: DECO_BOX[id] && slot === "deco" ? id : slot, svg: decoMini(id) } : null;
}
export function decoMini(id) {
  const it = ITEMS[id];
  if (!it?.scene) return "";
  const box = DECO_BOX[id] || DECO_BOX[it.slot];
  const flat = it.slot === "rug" ? ' preserveAspectRatio="none"' : ""; // tapete visto de cima: estica na altura
  return `<svg viewBox="${box}"${flat} class="deco-mini${flat ? " rug" : ""}" aria-hidden="true">${it.scene()}</svg>`;
}

// O que o cachorro carrega acompanha a posição e o lado para onde ele olha (raça de cabeça à direita: tudo do outro lado).
// Medidas no espaço do desenho do objeto: [centro x, centro y, meia largura, meia altura]; `s` = pequeno, fica no chão junto da pata.
const HELD = { 2: [160, 158, 21, 28], 3: [163, 156, 26, 30], 4: [160, 160, 22, 28], 5: [164, 150, 21, 39], 6: [30, 152, 22, 22, "s"], 7: [160, 158, 32, 28], 10: [168, 150, 13, 46],
  ball: [170, 181, 13, 13, "s"], bone: [36, 186, 27, 14, "s"], coffee: [166, 172, 18, 20, "s"], frisbee: [36, 182, 22, 12, "s"], bottle: [168, 182, 28, 17, "s"], pumpkin: [170, 181, 18, 16, "s"], thor_hammer: [168, 158, 24, 30] };
const SWORD = { sit: "translate(-12 4)", scratch: "translate(-12 4)", lie: "translate(-16 34)", sleep: "translate(-16 34)", back: "translate(-20 76) rotate(48 150 110)", front: "translate(-34 14)", rear: "translate(-34 14)" };
function carry(x, key, pose, f) {
  const out = f.sx > 0 ? 1 : -1, flip = out > 0 ? "translate(200 0) scale(-1 1) " : ""; // out = lado da cabeça
  x.back = x.back.replace(/(class="k-sword" transform=")/, (a) => `${a}${flip}${SWORD[pose] || ""} `);
  const h = HELD[key];
  if (!x.toy) return {};
  if (!h) return { top: `<g transform="translate(${/^(front|rear)/.test(pose || "") ? -out * 12 : 0} 0) matrix(.8 0 0 .8 36 39) ${flip}">${x.toy}</g>` }; // planetas do nível 9
  const [cx, cy, w, t, small] = h, base = [cx * 0.8 + 36, cy * 0.8 + 39], hw = w * 0.8, ht = t * 0.8, [px, py] = f.paw || [100 + out * 46, 193];
  const fit = (v) => Math.max(hw + 1, Math.min(199 - hw, v));
  let at = [out > 0 ? 200 - base[0] : base[0], base[1]], under = false;
  if (key === 6 && !pose) at[0] = 100 + out * 40; // a estrela é da pata da frente
  if (pose === "back") { at = [px, py - ht * 0.72]; under = true; } // de barriga para cima: segura com as patas
  else if (/^(sit|scratch|front|rear)$/.test(pose || "")) { at = small && f.paw ? [fit(px + out * hw), 194 - ht] : [fit(100 - out * 76), 194 - ht]; under = !small; }
  else if (small && pose === "lie") at = [fit(px + out * hw * 0.7), 194 - ht];
  else if (small && pose === "sleep") at = [100 - out * 14, 194 - ht]; // o focinho está no chão junto da pata
  else if (f.rump && /lie|sleep/.test(pose || "")) { at = [fit(f.rump[0]), f.rump[1] - ht + 7]; under = true; } // deitado: apoiado nas costas
  const art = `<g transform="translate(${Math.round(at[0] - base[0])} ${Math.round(at[1] - base[1])})"><g transform="matrix(.8 0 0 .8 36 39)">${x.toy}</g></g>`;
  return under ? { back: art } : { top: art };
}
// opts: { outfit, look } — look = visual de qual nível (0/indefinido = o próprio nível; BARE = só o cachorro)
export const BARE = -1;
const NECK = (n) => `<path d="M68 119C84 134 116 134 132 119L135 129C116 145 84 145 65 129Z" fill="${COLLAR[n - 1]}" stroke="${INK}" stroke-width="2"/><path d="M70 122C85 135 115 135 130 122" stroke="#fff" stroke-width="2" opacity=".35" fill="none"/>
    ${n === 8 ? star(100, 146, 10, "#f5c542", "#a87a12") : `<circle cx="100" cy="143" r="6.5" fill="#f5c542" stroke="#a87a12" stroke-width="1.8"/><circle cx="98" cy="141" r="1.8" fill="#fff6cf"/>`}`;
// opts.lite: desenho pequeno (sem os fios finos); mascot() liga sozinho até 64 px, se estiver parado
export function mascotSVG(level = 1, opts = {}) {
  const lv = Math.max(1, Math.min(10, level | 0));
  const n = opts.look === BARE ? 0 : opts.look >= 1 && opts.look <= lv ? opts.look | 0 : lv; // 0 = sem fantasia nem coleira
  const id = `pup${++uid}`, outfit = opts.outfit || {};
  const breed = BREEDS[opts.breed ?? STYLE.breed] ? opts.breed ?? STYLE.breed : "vira";
  const k = coat(breed, opts.color ?? STYLE.color, opts.extra ?? STYLE.extra);
  const gender = opts.gender ?? (opts.breed == null ? STYLE.gender : "");
  const f = fitTo(breed, { gender, way: opts.way, hat: !!(ITEMS[outfit.head] || (n && !outfit.head)), solo: outfit.bg !== "none" });
  const x = layers(n, id, outfit, f, opts.extra ?? STYLE.extra);
  const small = f && x.bg ? "matrix(.9 0 0 .9 10 16) " : ""; // no cenário redondo, de lado, encolhe um pouco para as patas caberem
  // fêmea: cílios. Quem chama com a raça de outra pessoa e sem gênero (versão antiga) fica sem
  const lash = gender === "f";
  const collar = n >= 2 && !outfit.neck && !ITEMS[outfit.body]?.closed && !(NO_COLLAR.has(n) && !outfit.body) ? NECK(n) : "";
  const wear = { behind: x.behind, cloth: x.cloth, neck: collar + x.neck, mid: x.mid, face: x.face, head: x.head };
  const dog = dogArt(breed, k, id, { wear, lash, gender, lite: !!opts.lite, pose: opts.pose || "" }); // antes do resto: a pose muda onde fica a cabeça
  const held = f ? carry(x, ITEMS[outfit.toy] ? outfit.toy : n, opts.pose, f) : { top: x.toy };
  return `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" class="pup"${f ? ` data-face="${small}${faceAt(f)}" data-hat="${small}${hatAt(f)}" data-snout="${small}${snoutAt(f)}" data-brow="${shade(k.ear[1], -0.25)}" data-dir="${f.sx > 0 ? 1 : -1}" data-at="${spots(f).split(" ").map((v, i) => (small ? v * 0.9 + (i % 2 ? 16 : 10) : v)).join(" ")}"` : ""} role="img" aria-label="${n ? `Mascote do nível ${n}: ${LEVELS[n - 1][0]}` : "Mascote sem roupa"}">
  <defs><clipPath id="${id}bgc"><circle cx="100" cy="100" r="98"/></clipPath>
    <linearGradient id="${id}cape" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e5483f"/><stop offset="1" stop-color="#a5221d"/></linearGradient>
    <linearGradient id="${id}crown" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe680"/><stop offset="1" stop-color="#f0b21f"/></linearGradient></defs>
  ${x.bg}
  ${small ? `<g transform="${small}">` : "<g>"}<g class="p-back">${x.back}</g>${held.back || ""}
  <ellipse class="p-shadow" cx="${shadowOf(breed).cx}" cy="193" rx="${shadowOf(breed).rx}" ry="5.5" fill="#000" opacity=".18"/>
  <g class="p-dog">${dog}${f && x.top ? `<g transform="matrix(.8 0 0 .8 36 39)">${x.top}</g>` : x.top}${held.top || ""}</g></g>
  ${opts.lite ? "" : `<g class="p-fx" aria-hidden="true">
    <path class="p-heart" d="M150 52c-6-8-18-2-12 7l12 11l12-11c6-9-6-15-12-7z" fill="#ff5d7a" stroke="#fff" stroke-width="2"/>
    <text class="p-zzz" x="146" y="46" font-size="26" font-weight="800" font-family="Segoe UI, sans-serif" fill="#8f9cff">z<tspan font-size="18" dy="-12">z</tspan><tspan font-size="13" dy="-10">z</tspan></text>
  </g>`}
</svg>`;
}

// Entrando na casinha: anda de costas para quem vê; sem fantasia nem brinquedo.
export function mascotBackSVG(level = 1, opts = {}) {
  const bare = level === BARE;
  return mascotSVG(bare ? 1 : level, { ...opts, look: bare ? BARE : 0, outfit: { ...opts.outfit, bg: "none", toy: "none" }, pose: "rear-up" }).replace('class="pup"', 'class="pup pup-aside"');
}

// onde ficam a boca e o topo da cabeça, em fração do quadro (cada raça tem a cabeça num lugar)
export function petSpots(el) {
  const [mx, my, hx, hy] = (el?.querySelector(".pup")?.dataset.at || "100 103 100 34").split(" ").map((v) => v / 200);
  return { mouth: [mx, my], top: [hx, hy] };
}

export function mascot(level, size = 48, cls = "", opts = {}) {
  const el = document.createElement("span");
  // grande e sem cenário (casinha, visita) respira no quadro inteiro, que a placa de vídeo move sem redesenhar;
  // pequeno fica parado entre um gesto e outro (respirar sem parar custava processador o dia todo)
  el.className = `mascot ${cls}${opts.live && size >= 150 && opts.outfit?.bg === "none" ? " big" : ""}`.trim();
  el.style.width = el.style.height = `${size}px`;
  const own = (size <= 64 && !opts.live) || liteOn ? { ...opts, lite: true } : opts, rigged = opts.live ? size >= 90 : / ?pup-walk/.test(cls);
  el.pose = opts.pose || (/(^| )sleep( |$)/.test(cls) ? "sleep" : "");
  // refaz o desenho noutra pose, sem perder a raça, as roupas e o tamanho
  el.repaint = (pose) => {
    const box = document.createElement("span");
    box.innerHTML = mascotSVG(level, { ...own, pose });
    if (!reduced() && rigged) rig(box);
    return box.firstElementChild;
  };
  el.append(el.repaint(el.pose));
  if (opts.live) liven(el, size);
  return el;
}

// ------------------------------------------------------------ movimento
// Parado é quase imperceptível (respira; pisca e abana o rabo em intervalos aleatórios).
// Reações curtas: happy (pulinho + coração), tilt (inclina a cabeça), stretch (espreguiça),
// proud (se olha com o item novo), out (sai da casinha). Desligável em Configurações › Diversão
// e respeita "efeitos de animação" desligados no Windows.
let animOn = true;
export const petAnim = () => animOn;
export function setPetAnim(on) { animOn = !!on; document.documentElement.classList.toggle("pet-still", !animOn || liteOn); }
// Modo leve (0.8.3, Configurações › Aparência): nada se mexe, desenho simples em todo tamanho, sem música nem confete
let liteOn = false;
export const isLite = () => liteOn;
export function setLite(on) {
  liteOn = !!on;
  document.documentElement.classList.toggle("lite", liteOn);
  document.documentElement.classList.toggle("pet-still", !animOn || liteOn);
}
const reduced = () => !animOn || liteOn || matchMedia("(prefers-reduced-motion: reduce)").matches;

// Parado = nada se mexe (0.8.3): qualquer animação sem fim faz a tela ser redesenhada 60 vezes por segundo, e no PC da
// empresa (placa de vídeo integrada) isso pesa. Sem mexer no Track por QUIET_MS, ou com outro programa na frente,
// a classe `quiet` pausa toda animação e o relógio dos cachorros (onClock) não começa nada novo.
const QUIET_MS = 45000;
let lastIn = performance.now(), quietOn = false;
export const isQuiet = () => quietOn;
function setQuiet(q) {
  if (q === quietOn) return;
  quietOn = q;
  document.documentElement.classList.toggle("quiet", q);
  if (!q) { clearTimeout(alarm); alarm = setTimeout(wake, 60); }
}
const poke = () => { lastIn = performance.now(); if (quietOn && document.hasFocus()) setQuiet(false); };
["pointermove", "pointerdown", "keydown", "wheel"].forEach((e) => addEventListener(e, poke, { passive: true, capture: true }));
addEventListener("blur", () => setQuiet(true));
addEventListener("focus", poke);
// com a retrospectiva ou o Parque abertos, a pessoa está olhando: só pausa se for para outro programa
setInterval(() => { if (!quietOn && (!document.hasFocus() || (performance.now() - lastIn > QUIET_MS && !document.querySelector(".rw, .pk-wrap")))) setQuiet(true); }, 5000);
const rnd = (a, b) => a + Math.random() * (b - a);

// Cachorro grande: cada parte (rabo, patas, corpo, cabeça, orelhas) vira uma camada própria. Assim ele se mexe o
// tempo todo e quem move é a placa de vídeo; dentro de um SVG só, cada quadro seria redesenhado inteiro.
const PARTS = "p-dog,p-tail,p-leg,p-head,p-ear,p-claw,p-back,p-shadow,p-fx".split(",");
const MOVES = "." + PARTS.slice(0, 6).join(",.");
function rig(el) {
  const svg = el.querySelector("svg.pup");
  if (!svg) return;
  const root = document.createElement("span");
  root.className = "pup rig";
  Object.assign(root.dataset, svg.dataset);
  root.setAttribute("role", "img");
  root.setAttribute("aria-label", svg.getAttribute("aria-label") || "");
  const layer = (to, nodes) => {
    if (!nodes.length) return;
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", "0 0 200 200");
    s.append(...nodes);
    to.append(s);
  };
  const split = (from, to) => {
    let still = [];
    for (const n of [...from.childNodes]) {
      if (n.nodeType !== 1) continue;
      const part = n.localName === "g" && PARTS.slice(0, 6).some((c) => n.classList.contains(c));
      if (!part && !(n.localName === "g" && n.querySelector(MOVES))) { still.push(n); continue; }
      layer(to, still); still = [];
      const box = document.createElement("span"), m = n.getAttribute("transform")?.match(/-?[\d.]+/g)?.map(Number);
      box.className = n.getAttribute("class") || "p-set";
      box.style.cssText = n.getAttribute("style") || ""; // ponto de giro e poses (--sit, --lie)
      if (m?.length === 6) { box.style.transformOrigin = "0 0"; box.style.transform = `translate(${m[4] / 2}%, ${m[5] / 2}%) matrix(${m.slice(0, 4).join(",")},0,0)`; }
      to.append(box);
      split(n, box);
    }
    layer(to, still);
  };
  split(svg, root);
  svg.replaceWith(root);
}

// Gestos: um por vez, sorteado e bem de vez em quando. Com a janela escondida, nada acontece.
const GESTURES = { look: 1900, "look-b": 1900, perk: 900, flick: 520, tilt: 800, wag: 1700 };
const BAG = ["look", "look-b", "look", "perk", "flick", "tilt", "wag", "wag"];
/** Põe na pose: "" (em pé) | sit | lie | sleep | scratch | back | front | rear (sentado de frente e de costas; `-up` = em pé). Antes de trocar o desenho, o corpo de pé se abaixa até
    perto da pose nova (`to-sit`/`to-lie`), e ao levantar faz o contrário. `quick` = sem passagem. */
export function petPose(el, pose = "", quick = false) {
  if (!el?.repaint || (el.pose || "") === pose) return;
  el.mood = el.querySelector(".p-mood") || el.mood; // de costas a cara some, mas volta depois
  const was = el.pose, old = el.querySelector(".pup"), low = (p) => (/lie|sleep|back/.test(p) ? "to-lie" : "to-sit");
  clearTimeout(el.posing);
  el.pose = pose;
  const art = el.repaint(pose), mood = /^rear/.test(pose) ? null : el.mood, head = art.querySelector(".p-head");
  const place = () => {
    if (mood && head) head.append(mood.parentNode?.localName === "svg" && mood.parentNode.childElementCount === 1 && head.localName === "span" ? mood.parentNode : mood);
    el.querySelector(".pup").replaceWith(art);
  };
  el.classList.remove("to-sit", "to-lie");
  if (quick || reduced() || !el.isConnected) { place(); return; }
  if (!was) { // abaixa e troca
    el.classList.add(low(pose));
    el.posing = setTimeout(() => {
      place();
      el.classList.remove("to-sit", "to-lie");
      art.animate([{ transform: "translateY(-1.5%) scaleY(1.015)" }, { transform: "translateY(.6%) scaleY(.985)", offset: 0.5 }, { transform: "none" }], { duration: 300, easing: "ease-out" }); // assenta
    }, 300);
  } else if (!pose) { // levanta: já entra de pé, abaixado, e sobe
    place();
    el.classList.add(low(was));
    void el.offsetWidth;
    el.posing = setTimeout(() => el.classList.remove("to-sit", "to-lie"), 30);
  } else { place(); art.animate([{ transform: "translateY(1.2%) scaleY(.98)" }, { transform: "none" }], { duration: 260, easing: "ease-out" }); }
}
/** Levanta: sai de sentado, deitado ou do que estiver fazendo. */
export function petUp(el, quick = false) {
  if (!el) return;
  el.petStop?.(); // no meio de um buraco, por exemplo
  el.classList.remove(...[...el.classList].filter((c) => /^(nap|do-\w+)$/.test(c)));
  if (!el.classList.contains("sleep")) petPose(el, "", quick);
}
// o cachorro grande acompanha o mouse com a cabeça
function follow(el) {
  let raf = 0, e = null;
  const move = (ev) => {
    if (!el.isConnected) return document.removeEventListener("pointermove", move);
    e = ev;
    raf ||= requestAnimationFrame(() => {
      raf = 0;
      if (reduced() || el.classList.contains("sleep")) return;
      const b = el.getBoundingClientRect(), [hx, hy] = petSpots(el).mouth;
      const dx = e.clientX - b.left - b.width * hx, dy = e.clientY - b.top - b.height * hy, far = Math.hypot(dx, dy) || 1, k = Math.min(1, far / 160);
      el.style.setProperty("--gx", (dx / far * k).toFixed(2));
      el.style.setProperty("--gy", (dy / far * k).toFixed(2));
    });
  };
  document.addEventListener("pointermove", move, { passive: true });
}

// Um relógio só para todos os cachorros (e para o que a cena precisar): acorda apenas na hora do próximo evento
// e para de vez com a janela escondida. `fn` devolve em quantos ms quer ser chamada de novo; 0 = nunca mais.
const jobs = new Set();
let alarm = 0;
function wake() {
  clearTimeout(alarm);
  if (!jobs.size || document.hidden || quietOn) return; // volta sozinho quando a pessoa mexer (setQuiet)
  const now = performance.now();
  let next = Infinity;
  for (const j of jobs) {
    if (j.at <= now) {
      if (!j.el.isConnected && j.seen) { jobs.delete(j); continue; } // saiu da tela
      j.seen ||= j.el.isConnected || ++j.miss > 3;
      const ms = j.el.isConnected ? j.fn() : 1500;
      if (!ms) { jobs.delete(j); continue; }
      j.at = now + ms;
    }
    next = Math.min(next, j.at);
  }
  if (next < Infinity) alarm = setTimeout(wake, Math.max(60, next - now));
}
export function onClock(el, fn, first = 1000) {
  jobs.add({ el, fn, at: performance.now() + first, seen: false, miss: 0 });
  clearTimeout(alarm);
  alarm = setTimeout(wake, 60);
}
document.addEventListener("visibilitychange", wake);

function liven(el, size = 48) {
  el.classList.add("live");
  if (el.classList.contains("big")) follow(el);
  const flash = (cls, ms) => { el.classList.add(cls); setTimeout(() => el.classList.remove(cls), ms); };
  onClock(el, () => {
    if (!reduced() && !el.classList.contains("sleep")) flash("blink", 160);
    return rnd(2500, 6500);
  }, rnd(1200, 3200));
  const [min, max] = el.classList.contains("big") ? [9000, 20000] : size >= 90 ? [14000, 30000] : [25000, 60000];
  onClock(el, () => {
    const g = BAG[Math.random() * BAG.length | 0];
    if (!reduced() && !/ (sleep|away|inside|happy|love|out|proud|stretch|nap|do-\w+)\b/.test(" " + el.className)) flash(g, GESTURES[g]);
    return GESTURES[g] + rnd(min, max);
  }, rnd(min / 2, max / 2));
  el.addEventListener("pointerenter", () => { if (!reduced()) el.classList.add("hover"); });
  el.addEventListener("pointerleave", () => el.classList.remove("hover"));
}

const REACT_MS = { happy: 1400, tilt: 650, stretch: 2200, proud: 1600, out: 1300, love: 2000, shake: 1100, sniff: 1300 };
export function petReact(kind, root = document) {
  if (reduced()) return;
  root.querySelectorAll(".mascot.live").forEach((el) => {
    if (el.classList.contains("sleep") && kind !== "stretch") return;
    if (/happy|stretch|proud|out|shake/.test(kind)) petUp(el);
    el.classList.remove(kind); void el.offsetWidth; // reinicia a animação
    el.classList.add(kind);
    setTimeout(() => el.classList.remove(kind), REACT_MS[kind] || 1200);
  });
}
