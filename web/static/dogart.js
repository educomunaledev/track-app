// Track · desenho novo dos cachorros (0.8.0). Só texto SVG: sem imagem, sem biblioteca.
// Estilo: contorno marrom grosso por fora e fino por dentro, sombra e luz recortadas (sem degradê liso)
// e pelo em mechas. O desenho é feito num espaço de 1932 x 1932 (metade esquerda; a direita é o espelho
// em x = 966; só Vira-lata, Shih Tzu e a cabeça do Lhasa: as outras raças estão em dogline.js) e encaixa no quadro de 200 x 200 do mascote com olhos em y 72 e pés em y 194.
import { browOf, faceAt, frame, tones, tracedDog, tracedHead, tracedShadow, wearGarment } from "./dogline.js";

const CX = 966;
export const FIT = `translate(${100 - CX * 0.112} -6.7) scale(.112)`;
const r1 = (n) => Math.round(n * 10) / 10;

// metade esquerda (só M, C e L, absolutos, de cima para baixo no eixo) -> contorno inteiro fechado
export function sym(half, right = half) {
  const t = right.match(/[MCL]|-?[\d.]+/g);
  const segs = [];
  let start, p, cmd, i = 0;
  const pt = () => [+t[i++], +t[i++]];
  while (i < t.length) {
    if (/[MCL]/.test(t[i])) cmd = t[i++];
    if (cmd === "M") { start = p = pt(); cmd = "L"; continue; }
    const [a, b] = cmd === "C" ? [pt(), pt()] : [p, null];
    const e = pt();
    segs.push([a, b || e, e, p]);
    p = e;
  }
  const m = ([x, y]) => `${r1(2 * CX - x)} ${y}`;
  return half + segs.reverse().map(([a, b, , from]) => `C${m(b)} ${m(a)} ${m(from)}`).join("") + "Z";
}
const both = (s) => `${s}<g transform="matrix(-1 0 0 1 ${2 * CX} 0)">${s}</g>`;
const flip = (s) => `<g transform="matrix(-1 0 0 1 ${2 * CX} 0)">${s}</g>`;
const line = (d, c, w, o = 1) => LITE && w < 13 ? "" : `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const fill = (d, c, o = 1) => `<path d="${d}" fill="${c}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
let LITE = false; // desenho pequeno: sem os fios e riscos finos
const OUT = 36, MID = 15, THIN = 9; // pesos do traço
const SHADE = "#8a4a2c"; // sombra por cima de qualquer cor (com opacidade)

// ---------------------------------------------------------------- rosto (igual em todas, muda a medida)
// olho esquerdo; no direito o branco espelha (os dois olham para a frente) e o brilho não
function eye({ x, y, rx, ry, white = 1 }, k, dark, side = -1) {
  const s = rx / 83, cx = side < 0 ? x : 2 * CX - x;
  const e = (dx, dy, a, b, c, flip = -side) => `<ellipse cx="${r1(cx + dx * s * flip)}" cy="${r1(y + dy * s)}" rx="${r1(a * s)}" ry="${r1(b * s)}" fill="${c}"/>`;
  const p = (d) => d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, a, b) => `${r1(cx + a * s * -side)} ${r1(y + b * s)}`);
  const u = 64 + (1 - white) * 8, o = 19 - (1 - white) * 8; // menos branco = pupila maior
  return `<ellipse cx="${cx}" cy="${y}" rx="${rx}" ry="${ry}" fill="${dark}"/>${e(2, 2, 70, 76, "#fff")}
    ${fill(p("M-66 -14C-56 -76 34 -92 58 -44C20 -62 -40 -54 -66 -14Z"), "#cfc9c4")}${e(o, 1, u, u + 4, dark)}
    ${fill(p(`M${o - 46} 14C${o - 44} 74 ${o + 44} 74 ${o + 46} 14C${o + 34} 46 ${o - 34} 46 ${o - 46} 14Z`), k.iris[0])}
    ${e(side < 0 ? 0 : -6, -20, 19, 19, "#fff", 1)}${e(side < 0 ? 48 : 34, 44, 9, 9, "#fff", 1)}`;
}
const nose = (y, w, h) => `${fill(`M${CX - w} ${y - h * 0.2}C${CX - w} ${y - h * 1.1} ${CX + w} ${y - h * 1.1} ${CX + w} ${y - h * 0.2}C${CX + w} ${y + h * 0.35} ${CX + w * 0.4} ${y + h} ${CX} ${y + h}C${CX - w * 0.4} ${y + h} ${CX - w} ${y + h * 0.35} ${CX - w} ${y - h * 0.2}Z`, "#2c201c")}
  ${fill(`M${CX - w * 0.84} ${y - h * 0.1}C${CX - w * 0.7} ${y - h * 0.72} ${CX + w * 0.7} ${y - h * 0.72} ${CX + w * 0.84} ${y - h * 0.1}C${CX + w * 0.7} ${y + h * 0.4} ${CX + w * 0.3} ${y + h * 0.8} ${CX} ${y + h * 0.8}C${CX - w * 0.3} ${y + h * 0.8} ${CX - w * 0.7} ${y + h * 0.4} ${CX - w * 0.84} ${y - h * 0.1}Z`, "#433631")}
  ${both(`<ellipse cx="${r1(CX - w * 0.45)}" cy="${r1(y + h * 0.12)}" rx="${r1(w * 0.17)}" ry="${r1(h * 0.24)}" fill="#1f1512"/>`)}
  <ellipse cx="${CX}" cy="${r1(y - h * 0.52)}" rx="${r1(w * 0.46)}" ry="${r1(h * 0.14)}" fill="#b5aaa4"/>`;
// ---------------------------------------------------------------- raças
const VIRA = {
  earFromFur: true,
  eyes: { x: 778, y: 693, rx: 83, ry: 87 },
  // meio em pé, com a ponta dobrada para a frente: não parece a do Beagle, que cai até a bochecha
  ear: (c, id) => {
    const d = "M812 372C786 296 742 214 676 172C630 144 580 152 544 192C500 244 474 316 462 398C506 384 548 392 578 416C590 476 614 536 660 590L740 560Z";
    return `<path d="${d}" fill="${c.ear}" stroke="${c.ink}" stroke-width="${OUT}" stroke-linejoin="round"/><clipPath id="${id}ec"><path d="${d}"/></clipPath><g clip-path="url(#${id}ec)">
      ${fill(d, c.fur)}${fill("M690 260C726 300 752 350 766 400L700 560C660 500 640 420 650 340Z", "#e8a08e", 0.75)}${fill("M690 180C640 130 570 150 530 200L450 410C500 384 548 392 584 420C592 340 626 250 690 180Z", c.earD)}
      ${line("M660 186C610 170 570 190 544 232C520 272 500 320 490 366", c.ear, 20)}</g>${line("M684 184C628 250 596 336 582 414", c.ink, MID)}`;
  },
  head: (c, id) => {
    const half = "M966 340C862 340 782 374 712 424C690 450 682 490 668 524C638 590 626 690 630 905C672 986 750 1040 850 1064C890 1100 926 1117 966 1117";
    const d = sym(half);
    return `${fill(d, c.fur)}<clipPath id="${id}hc"><path d="${d}"/></clipPath><g clip-path="url(#${id}hc)">
      ${line("M966 346C862 346 782 382 712 432", c.furL, 22)}${both(fill("M630 800C634 920 700 1000 800 1040L860 1120L600 1040Z", c.furD))}
      ${fill(sym("M966 770C920 760 872 772 836 800C810 824 760 838 738 868C712 902 716 960 762 1010C790 1042 830 1060 850 1070L966 1130"), c.white)}
      ${both(`${fill("M852 1068C800 1040 770 1014 756 1000C790 1080 880 1130 966 1130L966 1112C920 1110 880 1094 852 1068Z", c.wshade)}${fill("M886 850C890 890 930 900 926 928C916 950 890 962 856 962C900 972 940 954 966 934L966 900Z", c.wshade)}`)}</g>
      ${both(line("M668 524C638 590 626 690 630 905C672 986 750 1040 806 1062", c.ink, MID) + line("M846 1066C888 1100 926 1117 966 1117", c.ink, MID))}${line("M712 422C782 372 862 338 966 338C1070 338 1150 372 1220 422", c.ink, 18)}`;
  },
  face: (c, k) => `${line("M918 738C950 726 982 726 1014 738", c.wshade, 8)}
    ${both(`<ellipse cx="704" cy="811" rx="44" ry="24" fill="${c.blush}" opacity=".75"/>${fill("M740 560C760 528 800 518 818 534C822 546 814 550 804 548C784 546 762 552 744 564Z", c.ink, 0.16)}
      <g fill="${c.wshade}"><circle cx="843" cy="883" r="5.5"/><circle cx="872" cy="894" r="5.5"/><circle cx="837" cy="909" r="5.5"/><circle cx="867" cy="921" r="5.5"/></g>`)}`,
  lid: (c) => both(fill("M690 690C690 560 866 560 866 690Z", c.furD)),
  brow: true,
  mouth: (c) => `${fill(sym("M966 934C940 954 900 970 862 962C830 956 800 924 776 898C790 946 830 988 880 1026C900 1060 930 1076 966 1076"), c.ink)}
    ${fill(sym("M966 990C940 974 910 974 884 986C892 1034 926 1064 966 1064"), "#d9656a")}${fill(sym("M966 1004C940 988 914 992 890 1008C902 1044 930 1064 966 1064"), "#f18d88")}${line("M966 986V1022", c.ink, 7)}${line("M966 900V938", c.ink, 13)}${both(line("M752 908C756 892 770 890 782 894", c.ink, 13))}`,
  nose: () => nose(842, 82, 62),
};

const SHIH = {
  tone: { fur: ["#f0cfa0", "#e2b47c", "#b27d50"], ear: ["#d9a066", "#a87048"] }, // cor típica da raça
  eyes: { x: 790, y: 724, rx: 78, ry: 77, white: 0.1 },
  ear: (c, id) => {
    const d = "M760 420C700 424 660 420 620 428C636 434 650 440 655 448C615 450 570 470 553 500C575 490 600 488 615 492C560 520 530 600 490 622C465 632 440 632 422 628C440 640 465 640 485 636C440 680 395 750 402 833C408 815 415 795 425 780C425 850 445 905 475 935C490 970 520 995 545 1000C560 1012 575 1012 590 1006C615 1010 640 985 640 950L700 800L760 500Z";
    return `<path d="${d}" fill="${c.ear}" stroke="${c.ink}" stroke-width="${OUT}" stroke-linejoin="round"/><clipPath id="${id}ec"><path d="${d}"/></clipPath><g clip-path="url(#${id}ec)">${fill(d, `url(#${id}eg)`)}
      ${fill("M425 780C440 740 450 750 470 720C466 780 490 800 500 830C510 790 530 770 534 740C548 780 566 790 574 770C580 800 600 800 606 780L700 780L660 1040L460 1020Z", c.earD)}
      ${line("M700 440C670 450 650 460 630 470M640 510C590 530 560 580 530 610M480 660C440 700 416 750 410 790", c.furL, 22)}
      ${line("M540 660C510 700 500 730 506 756M470 700C458 720 452 736 452 752", c.furL, 12)}
      ${line("M478 820C460 870 466 910 482 940M540 830C510 880 520 940 552 980M590 840C570 900 574 950 592 990M600 590C570 630 556 670 552 720", c.ink, 10, 0.8)}</g>`;
  },
  head: (c, id) => {
    const d = sym("M966 386C956 366 926 332 897 322C905 340 922 362 928 385C905 360 850 345 792 360C815 365 832 372 842 390C800 380 745 400 712 432C716 462 700 490 680 504C650 520 634 534 626 548C640 540 654 536 666 534C636 558 612 582 604 602C620 590 636 580 650 576C622 622 604 690 602 775C612 770 624 766 634 764C636 778 640 784 642 790C616 810 596 846 590 876C598 868 606 862 614 860C602 920 614 956 632 974C640 1012 670 1042 706 1056C740 1080 776 1092 802 1092L778 1062C800 1086 826 1106 856 1120L852 1104C876 1122 900 1136 924 1142L916 1128C936 1142 952 1147 966 1147");
    const inner = "M712 432C716 462 700 490 680 504C650 520 634 534 626 548C640 540 654 536 666 534C636 558 612 582 604 602C620 590 636 580 650 576C622 622 604 690 602 775C612 770 624 766 634 764C636 778 640 784 642 790C616 810 596 846 590 876C598 868 606 862 614 860C602 920 614 956 632 974C640 1012 670 1042 706 1056C740 1080 776 1092 802 1092";
    return `${fill(d, c.furM)}<clipPath id="${id}hc"><path d="${d}"/></clipPath><g clip-path="url(#${id}hc)">
      ${both(`${fill("M706 770C690 700 720 620 790 600C850 596 900 640 912 720C880 690 850 660 790 656C740 664 716 700 706 770Z", c.furD, 0.5)}${fill("M712 760C690 720 716 668 760 652C720 660 690 690 670 740C680 760 700 768 712 760Z", c.furD, 0.6)}${fill("M600 1000C640 960 640 1000 668 990C690 1030 740 1030 780 1060L860 1130L680 1080Z", c.furD, 0.55)}${line("M760 440C720 470 690 500 672 530M700 560C670 590 650 620 636 660M740 520C716 536 700 548 686 566M664 640C650 670 640 700 634 730M660 880C640 910 640 940 650 960M700 1000C716 1030 736 1050 760 1062", c.furL, 13)}`)}
      ${fill(sym("M966 300L780 330L842 392C800 406 766 436 744 470C770 462 790 462 806 466C790 480 780 490 776 500C830 490 876 510 896 560C900 590 904 620 902 650C912 640 920 630 926 620C930 670 930 710 922 752L966 752"), c.white)}
      ${fill(sym("M966 590C950 640 944 660 936 650C934 690 930 720 914 752L966 752"), c.wshade, 0.8)}
      ${fill(sym("M966 742C950 712 944 716 930 746C910 734 892 734 878 738L906 756C880 760 856 766 840 776L864 780C838 782 812 792 794 806L836 802C778 822 716 872 710 942L736 914C712 962 716 1002 754 1008C750 1040 770 1056 786 1064C800 1086 826 1106 856 1120L852 1104C876 1122 900 1136 924 1142L966 1150"), c.white)}
      ${both(`${fill("M846 962C826 990 792 1010 754 1010C770 1040 800 1040 830 1030C850 1080 900 1110 966 1116L966 1076C920 1070 892 1040 878 1004Z", c.wshade)}${fill("M900 860C880 890 900 890 884 910C900 910 900 920 892 934C920 926 950 920 966 904L966 870Z", c.wshade)}`)}</g>
      ${both(line(inner, c.ink, 13) + line("M778 1062C800 1086 826 1106 856 1120L852 1104C876 1122 900 1136 924 1142L916 1128C936 1142 952 1147 966 1147", c.ink, 12))}
      <path d="M712 432C745 400 800 380 842 390C832 372 815 365 792 360C850 345 905 360 928 385C922 362 905 340 897 322C926 332 956 366 966 386C976 366 1006 332 1035 322C1027 340 1010 362 1004 385C1027 360 1082 345 1140 360C1117 365 1100 372 1090 390C1132 380 1187 400 1220 432" fill="none" stroke="${c.ink}" stroke-width="18" stroke-linejoin="round" stroke-linecap="round"/>`;
  },
  face: (c) => `${both(`${line("M884 406C904 422 918 440 922 456M806 466C830 450 852 452 880 462M870 420C840 416 820 422 806 436M776 560C796 550 840 552 866 570M890 530C916 560 922 600 916 640", c.hair, 9)}
      <ellipse cx="702" cy="826" rx="47" ry="25" fill="${c.blush}" opacity=".8"/>${line("M846 962C826 988 792 1008 754 1010C768 1002 780 992 788 978M710 942C716 900 740 872 766 850M930 746C912 734 894 734 880 738M862 778C840 780 818 788 800 800", c.hair, 11)}`)}`,
  lid: (c) => both(line("M706 742C716 664 760 648 800 648C840 650 866 680 872 700", c.ink, 10, 0.7)),
  mouth: (c) => `${fill(sym("M966 906C944 934 900 958 846 962C860 984 876 996 890 1008C906 1048 934 1068 966 1068"), c.ink)}
    ${fill(sym("M966 972C944 952 910 952 888 966C890 1016 920 1054 966 1054"), "#d9656a")}${fill(sym("M966 992C944 972 914 976 892 988C900 1028 926 1054 966 1054"), "#f18d88")}${line("M966 968V1010", c.ink, 7)}${line("M966 880V912", c.ink, 13)}`,
  nose: () => nose(832, 70, 54),
};

const outlined = (d, c, color, w = OUT) => `<path d="${d}" fill="${color}" stroke="${c.ink}" stroke-width="${w}" stroke-linejoin="round"/>${fill(d, color)}`;
// cabeça lisa: top (até a orelha) + side (bochecha e queixo)
function headS(c, id, o) {
  const half = o.top + o.side, d = sym(half), [, from] = o.top.match(/(-?[\d.]+ -?[\d.]+)$/);
  const base = o.color || c.fur;
  return `${fill(d, base)}<clipPath id="${id}hc"><path d="${d}"/></clipPath><g clip-path="url(#${id}hc)">
    ${both(line(`M${from}${o.side}`, o.dark || c.furD, 64, 0.75))}${o.rim === false ? "" : both(line(o.top, o.light || c.furL, 46))}${o.marks || ""}</g>
    ${both(line(`M${from}${o.side}`, c.ink, MID))}${both(line(o.top, c.ink, 18))}`;
}
function earS(c, id, d, o = {}) {
  return `${outlined(d, c, o.color || c.ear)}<clipPath id="${id}ec"><path d="${d}"/></clipPath><g clip-path="url(#${id}ec)">${o.flat ? "" : fill(d, `url(#${id}eg)`)}${o.in || ""}</g>`;
}
const blush = (c, x, y) => both(`<ellipse cx="${x}" cy="${y}" rx="42" ry="23" fill="${c.blush}" opacity=".7"/>`);
const smile = (c, s = 1, dy = 0) => `<g transform="translate(${r1(CX * (1 - s))} ${r1(900 * (1 - s) + dy)}) scale(${s})">${VIRA.mouth(c)}</g>`;

const LHASA = { // só a cabeça: o corpo é de traço
  eyes: { x: 792, y: 716, rx: 74, ry: 76, white: 0.4 },
  ear: (c, id) => earS(c, id, "M800 380C690 396 600 480 540 620C480 770 450 950 462 1130C488 1116 506 1098 520 1074C534 1122 562 1156 594 1174C616 1140 636 1110 648 1076C664 1090 680 1096 700 1096L760 640Z", {
    in: fill("M720 640C660 760 640 900 650 1060L594 1190L450 1150L480 1000C520 1040 540 960 560 1000C580 960 600 900 606 840Z", c.earD) + line("M760 410C670 440 606 520 560 640C510 780 486 900 480 1020", c.furL, 22) + line("M640 560C580 690 550 830 546 980M690 600C630 740 604 880 600 1040M560 700C524 820 510 930 508 1030", c.ink, 10, 0.5) }),
  head: (c, id) => headS(c, id, { rim: false, top: "M966 326C856 322 762 366 704 440", side: "C650 530 632 660 638 800C640 900 654 990 690 1066C706 1060 718 1050 728 1036C746 1090 776 1130 812 1156C824 1140 832 1126 838 1110C860 1160 890 1196 920 1212C930 1196 940 1180 946 1166C952 1176 958 1184 966 1190",
    marks: `${fill(sym("M966 740C900 720 830 780 780 850C730 920 710 1000 720 1080L840 1200L966 1240"), c.white)}${both(`${fill("M780 1010C830 1060 900 1090 966 1090L966 1130C950 1150 940 1140 930 1170C900 1130 880 1150 860 1110C830 1130 800 1080 780 1010Z", c.wshade)}${fill("M966 320C880 360 800 440 740 560C700 650 690 720 700 800C670 780 650 760 640 700L640 420L800 300Z", c.furL)}${fill("M640 800C670 860 660 960 700 1060L640 1060Z", c.furD, 0.6)}
      ${line("M950 350C860 410 780 500 730 620C712 670 704 720 704 770M900 350C800 410 720 500 680 620C664 680 660 740 664 800M830 370C750 420 690 500 660 590", c.hair, 11)}${line("M800 930C770 980 760 1030 770 1080M860 1060C856 1100 866 1130 876 1150M930 1100V1160", c.hair, 10, 0.7)}`)}` }),
  face: (c) => blush(c, 722, 846) + both(line("M946 790C896 766 846 806 806 866C790 890 770 910 746 920", c.hair, 11)), lid: (c) => both(line("M716 712C726 640 780 620 826 632", c.hair, 13)), mouth: (c) => smile(c, 0.86, 12), nose: () => nose(838, 66, 50),
};
export const ART = { vira: VIRA, shihtzu: SHIH, lhasa: LHASA }; // as outras raças são de traço: dogline.js + dogtrace.js

function shade(hex, n) {
  const v = parseInt(hex.slice(1), 16), f = (x) => Math.round(Math.max(0, Math.min(255, n < 0 ? x * (1 + n) : x + (255 - x) * n)));
  return "#" + [v >> 16, (v >> 8) & 255, v & 255].map((x) => f(x).toString(16).padStart(2, "0")).join("");
}
const mix = (a, b, t) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, "0")).join("");
// as cores de coat() (mascot.js) viram a paleta recortada: luz, meio e sombra
export function palette(k, A = {}) {
  if (A.tone && k.typical) k = { ...k, ...A.tone, body: [A.tone.fur[1], A.tone.fur[2]] };
  if (A.earFromFur && !k.earPicked) k = { ...k, ear: [mix(k.fur[1], k.fur[2], 0.5), shade(k.fur[2], 0.02)] };
  const warm = k.white[0] === "#fffdf8";
  return { furL: shade(k.fur[0], 0.12), fur: shade(k.fur[1], 0.06), furM: mix(k.fur[0], k.fur[1], 0.22), furD: shade(k.fur[2], 0.06), body: shade(k.body[0], 0.05), bodyD: shade(k.body[1], 0.05),
    ear: k.ear[0], earD: k.ear[1], white: warm ? "#faf5ea" : k.white[0], wshade: warm ? "#dbc9b8" : shade(k.white[1], -0.08), ink: "#653220", hair: "#b08a70", blush: "#f39a86", spot: k.spot };
}

// ---------------------------------------------------------------- roupa
// Peça de roupa: quem recorta na silhueta da raça é `wearGarment` (dogline.js); a estampa usa o espaço antigo (60-140 x 128-178).
const CLOTH = "matrix(.8 0 0 1.04 20 -19.1)";
const INK = "#54291a";
// mascot.js avisa a raça antes de montar a roupa, que muda de forma com ela
let NOW = null;
export function fitTo(breed, opts = {}) { NOW = frame(breed, opts); return NOW; }
export const onCloth = (s) => (s ? `<g transform="${CLOTH}">${s}</g>` : "");
export const garment = (id, color, inner = "", over = "") => wearGarment(NOW, id, color, inner, over);
const near = (t, s) => (s ? `<g transform="${t}">${s}</g>` : "");

// ---------------------------------------------------------------- o cachorro
const part = (cls, s, extra = "") => `<g class="${cls}"><g transform="${FIT}">${s}</g>${extra}</g>`;
const earPair = (A, c, id) => `${part("p-ear p-ear-l", A.ear(c, id))}${part("p-ear p-ear-r", `<g transform="matrix(-1 0 0 1 ${2 * CX} 0)">${A.ear(c, id)}</g>`)}`;
const earTone = (c, id, furry) => `<defs><linearGradient id="${id}eg" gradientUnits="userSpaceOnUse" x1="690" y1="440" x2="520" y2="640"><stop offset="0" stop-color="${furry ? c.furM : c.fur}"/><stop offset="1" stop-color="${c.ear}"/></linearGradient></defs>`;
function headOf(breed, A, k, c, id, { face = "", head = "", lash = false, gender = "" } = {}) {
  const E = A.eyes, ears = earPair(A, c, id);
  const shut = `M${E.x - E.rx * 0.8} ${E.y + 10}C${r1(E.x - E.rx * 0.4)} ${E.y + 52} ${r1(E.x + E.rx * 0.5)} ${E.y + 52} ${r1(E.x + E.rx * 0.85)} ${E.y + 6}`;
  const lashes = lash ? both(line(`M${r1(E.x - E.rx * 0.6)} ${r1(E.y - E.ry * 0.74)}l-26 -26M${r1(E.x - E.rx * 0.86)} ${r1(E.y - E.ry * 0.42)}l-32 -16M${r1(E.x - E.rx * 0.98)} ${r1(E.y - E.ry * 0.06)}l-32 -2`, "#2a1a14", 14)) : "";
  const brow = gender === "m" ? both(fill(browOf(E.x, E.y, E.rx, E.ry, -1), c.ink, 0.22)) : "";
  const es = (CX - E.x) / 178, skull = part("p-skull", A.head(c, id));
  return `<g class="p-head"><g>${A.earFront ? skull + ears : ears + skull}
    <g class="p-face"><g transform="${FIT}">${A.lid(c)}${A.face(c, k)}${brow}</g><g class="p-eyes"><g transform="${FIT}">${eye(E, k, "#2a1a14")}${eye(E, k, "#2a1a14", 1)}${lashes}</g></g>
    <g class="p-shut" transform="${FIT}">${both(line(shut, c.ink, 16))}</g>
    <g class="p-mouth" transform="${FIT}">${A.mouth(c)}</g><g class="p-calm" transform="${FIT}">${line("M966 896V930", c.ink, 13)}${both(line("M966 930C950 962 904 966 880 934", c.ink, 14))}</g>
    <ellipse class="p-yawn" cx="100" cy="103.5" rx="7" ry="8" fill="#5a1d24" stroke="${c.ink}" stroke-width="1.8"/><g transform="${FIT}">${A.nose()}</g>
    ${near(`matrix(${r1(es * 100) / 100} 0 0 .95 ${r1(100 - es * 100)} ${r1(E.y * 0.112 - 6.7 - 79 * 0.95)})`, face)}</g>${near("matrix(.95 0 0 .9 5 2.5)", head)}</g></g>`;
}
// a cabeça vista de trás: o contorno do crânio e das orelhas, sem rosto
function napeArt(breed, A, c, id) {
  const first = (s) => s.match(/ d="([^"]+)"/)[1], flat = (d, k) => `<path d="${d}" fill="${k}" stroke="${c.ink}" stroke-width="22" stroke-linejoin="round"/>`;
  const ear = flat(first(A.ear(c, id)), breed === "vira" ? c.fur : c.ear), ears = `${part("p-ear p-ear-l", ear)}${part("p-ear p-ear-r", flip(ear))}`;
  const skull = part("p-skull", flat(first(A.head(c, id)), c.fur) + line("M880 400Q966 372 1052 400", "#fff", 18, 0.3) + (breed === "vira" ? "" : both(line("M930 420C860 520 800 700 780 900M900 620C860 740 840 860 840 980", c.hair, 12, 0.5))));
  return A.earFront ? skull + ears : ears + skull;
}
// wear = { behind, cloth, neck, mid, face, head }; `cloth` já vem encaixado (garment)
export function dogArt(breed, k, id, { wear = {}, lite = false, lash = false, gender = "", pose = "" } = {}) {
  const A = ART[breed];
  if (!A) return tracedDog(NOW, k, { wear, lash, gender, pose });
  LITE = lite;
  const c = palette(k, A), kb = A.tone && k.typical ? { ...k, ...A.tone, body: A.tone.fur } : k;
  c.hat = !!wear.head; // com chapéu o topete some
  const head = `<g transform="${faceAt(NOW, 72)}">${earTone(c, id, breed === "shihtzu")}${headOf(breed, A, k, c, id, { ...wear, lash, gender })}</g>`;
  const back = /^rear/.test(pose) ? `<g transform="${faceAt(NOW, 72)}">${napeArt(breed, A, c, id)}${near("matrix(.95 0 0 .9 5 2.5)", wear.head)}</g>` : "";
  LITE = false;
  return tracedDog(NOW, kb, { wear: { ...wear, face: "", head: "" }, gender, head, back, pose });
}
// sombra no chão { cx, rx }
export const shadowOf = () => tracedShadow(NOW);
// só a cabeça (deitado na porta da casinha)
export function dogHead(breed, k, id) {
  if (!ART[breed]) return { head: tracedHead(breed, k), c: tones(breed, k) };
  LITE = true;
  const A = ART[breed] || VIRA, c = palette(k, A), out = earTone(c, id, breed === "shihtzu") + headOf(breed, A, k, c, id);
  LITE = false;
  return { head: out, c };
}
