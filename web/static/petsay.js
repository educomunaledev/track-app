// Track · falas curtas dos cachorros no Parque e no Escritório. Curtas para caber num balão pequeno, e cada uma só
// volta depois que muitas outras passaram. Sem desempenho, atraso ou falta: é brincadeira (teste cobra o tamanho).
export const SAY = {
  any: ["Au!", "Au au!", "Auuu!", "Cadê a bolinha?", "Coça minha orelha?", "Que cheirinho bom!", "Ouvi um pacote abrindo?", "Que soninho…", "Quase peguei meu rabo!", "Não fui eu!", "Olha pra mim!", "Bora brincar?", "Quero colo",
    "Perdi meu ossinho", "Achei meu ossinho!", "Quem me chamou?", "Atchim!", "Tem petisco?", "Só mais um carinho", "Tô pronto!", "Vem cá!", "Vem comigo!", "Tô com fome de novo", "Que preguiça…", "Fiz um amigo!",
    "Sentei. Cadê o petisco?", "Dou a pata por um ossinho", "Fui um bom garoto?", "Psiu, aqui!", "Faz carinho na barriga?", "Hora da soneca", "Cansei de correr", "Ih, um mosquito!", "Alguém falou passear?"],
  park: ["Que grama fofinha!", "Vi um peixe no lago!", "Aquilo é um pato?", "Quem cavou? Eu não!", "Achei uma minhoca!", "Aquela nuvem é um osso!", "Que sol gostoso", "Que cheiro de flor", "A água tá geladinha", "Olha, uma borboleta!", "Lama? Oba!", "Que sombra boa", "Que ventinho bom", "Vai ter piquenique?", "Quem joga a bolinha?"],
  office: ["Outra reunião?", "O sofá é meu lugar", "Que cheiro de café!", "Perdi meu crachá", "Pauta de hoje: petisco", "Quem mordeu o cabo?", "Esse tapete é ótimo", "A cadeira gira!", "Salvei a planilha!", "Seu microfone tá ligado", "O wi-fi caiu de novo?", "Quem sentou no meu lugar?", "Alguém quer café?", "Já é hora do almoço?", "A impressora me assusta"],
  night: ["Lua cheia! Auuu!", "Quantas estrelas!", "Olha, um vaga-lume!", "Boa noite!", "Já é hora de dormir?"],
  mate: [(n) => `Oi, ${n}!`, (n) => `${n}, bora?`, (n) => `Me pega, ${n}!`, (n) => `${n}, divide o osso?`, (n) => `Te achei, ${n}!`, (n) => `${n}, vem cá`, (n) => `${n}, quer brincar?`],
  owner: [(n) => `Cadê ${n}?`, (n) => `${n} me deve 1 osso`, (n) => `${n} ronca!`, (n) => `${n} foi pro café`, (n) => `Adoro ${n}`, (n) => `Saudade de ${n}`, (n) => `Eu mando em ${n}`, (n) => `${n}, vamos passear?`, (n) => `${n} fala com a tela`, (n) => `Tô esperando ${n}`],
  ball: ["Minha!", "Peguei!", "De novo!", "Essa foi longe", "Joga outra!", "Quase peguei!", "Deixa comigo!"],
  snow: ["Brrr!", "Que gelado!", "Bem na orelha!", "Guerra de neve!", "Agora é a minha vez!", "Ei! Quem foi?", "Tem neve no meu nariz", "Essa doeu… de frio!"],
  win: ["Ganhei!", "Sou forte!", "Sou campeão!", "Essa foi boa!"],
  love: ["Gostei de você", "Vem de novo?", "Somos uma dupla!", "Meu amigo!"],
};
const used = []; // as últimas que apareceram, de qualquer cachorro
/** Sorteia uma fala dos grupos pedidos, sem repetir as últimas. `name` = nome para as falas que citam alguém. */
export function line(groups, name = "") {
  const all = groups.flatMap((g) => SAY[g].map((t, i) => [`${g}${i}`, t])), fresh = all.filter(([k]) => !used.includes(k)), from = fresh.length ? fresh : all;
  const [key, t] = from[Math.floor(Math.random() * from.length)];
  used.push(key);
  if (used.length > 60) used.shift();
  return typeof t === "function" ? t(name) : t;
}
