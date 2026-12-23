"""Mascote: loja e armário. O desenho de cada item fica em web/static/mascot.js (ITEMS).

Cada item ocupa um lugar (slot). O visual do nível (acessórios que o filhote ganha ao subir)
é grátis e também ocupa lugares; um item comprado vestido no mesmo lugar fica por cima.
"""

from __future__ import annotations

from datetime import date, timedelta

from . import holidays

SLOTS = [  # (lugar, nome)
    ("head", "Cabeça"),
    ("face", "Rosto"),
    ("neck", "Pescoço"),
    ("body", "Roupa"),
    ("toy", "Brinquedo"),
    ("bg", "Cenário"),
    ("rug", "Tapete"),  # os três últimos decoram a casinha (não vestem o cachorro)
    ("bowl", "Comedouro"),
    ("deco", "Enfeite"),
]
LOOK_BARE = -1  # pet_look: só o cachorro, sem a fantasia do nível (igual a BARE em mascot.js)
HOUSE_SLOTS = {"rug", "bowl", "deco"}
SHARED_SLOTS = HOUSE_SLOTS | {"bg"}  # da casinha, não do cachorro: valem para todos (0.8.0)
FIRE = ((8, 30), (5, 20), (3, 10))  # entregas no dia -> % de desconto na loja, até meia-noite
MAX_DOGS = 4  # cabem na cena da casinha
# campos de cada cachorro: nome aqui -> (configuração do escolhido, valor inicial)
DOG_FIELDS = {
    "name": ("pet_name", ""), "look": ("pet_look", 0), "outfit": ("pet_outfit", {}),
    "breed": ("pet_breed", "vira"), "color": ("pet_color", ""), "extra": ("pet_extra", {}),
    "gender": ("pet_gender", ""), "temper": ("pet_temper", "surprise"),
    "coats": ("pet_coats", {}),  # cores que ele usou em cada raça: {raça: {color, marks, ears, eyes}}
}  # fmt: skip
SLOT_KEYS = {s for s, _ in SLOTS}

# (id, lugar, nome, preço em ossinhos, nível mínimo)
CATALOG = [
    ("cap", "head", "Boné", 60, 1),
    ("party", "head", "Chapéu de festa", 50, 1),
    ("beanie", "head", "Gorro", 80, 1),
    ("flowers", "head", "Coroa de flores", 120, 2),
    ("halo", "head", "Auréola de anjo", 150, 2),
    ("headphones", "head", "Fone de ouvido", 140, 3),
    ("cowboy", "head", "Chapéu de cowboy", 160, 4),
    ("wizard", "head", "Chapéu de mago", 260, 6),
    ("nerd", "face", "Óculos nerd", 60, 1),
    ("sunglasses", "face", "Óculos escuros", 80, 1),
    ("mustache", "face", "Bigode", 45, 1),
    ("monocle", "face", "Monóculo", 180, 5),
    ("bandana", "neck", "Bandana", 50, 1),
    ("bow", "neck", "Laço", 45, 1),
    ("tie", "neck", "Gravata", 70, 1),
    ("scarf", "neck", "Cachecol", 90, 2),
    # 0.8.0: coleiras com nome (cor, plaquinha e texto em `extra`: COLLAR_COLORS, COLLAR_TAGS)
    ("collar_name", "neck", "Coleira com nome", 60, 1),
    ("collar_dots", "neck", "Coleira de bolinhas", 80, 1),
    ("collar_spike", "neck", "Coleira de espinhos", 110, 2),
    ("collar_gem", "neck", "Coleira de brilhantes", 180, 4),
    ("shirt", "body", "Camisa social", 120, 2),
    ("hoodie", "body", "Moletom", 150, 3),
    ("cape_blue", "body", "Capa azul", 220, 5),
    ("ball", "toy", "Bolinha", 30, 1),
    ("bone", "toy", "Osso de brinquedo", 35, 1),
    ("coffee", "toy", "Caneca de café", 60, 1),
    ("frisbee", "toy", "Frisbee", 55, 2),
    ("bottle", "toy", "Garrafa de plástico", 25, 1),
    ("park", "bg", "Parque", 180, 2),
    ("office", "bg", "Escritório", 200, 3),
    ("beach", "bg", "Praia", 220, 4),
    ("space", "bg", "Espaço", 320, 6),
    # época (só aparecem na loja na data; quem comprou usa o ano todo)
    ("santa", "head", "Gorro de Papai Noel", 90, 1),
    ("reindeer", "head", "Tiara de rena", 80, 1),
    ("xmas_sweater", "body", "Suéter de Natal", 140, 1),
    ("xmas_night", "bg", "Noite de Natal", 240, 1),
    ("snowman", "deco", "Boneco de neve", 120, 1),
    ("elf_hat", "head", "Gorro de duende", 80, 1),
    ("xmas_scarf", "neck", "Cachecol de Natal", 70, 1),
    ("santa_suit", "body", "Roupa de Papai Noel", 180, 1),
    ("xmas_tree", "deco", "Árvore de Natal", 130, 1),
    ("carnival_mask", "face", "Máscara de Carnaval", 90, 1),
    ("streamer", "neck", "Colar de serpentina", 60, 1),
    ("bunny", "head", "Orelhas de coelho", 80, 1),
    ("straw", "head", "Chapéu de palha", 80, 1),
    ("plaid", "body", "Camisa xadrez", 120, 1),
    ("bonfire", "deco", "Fogueirinha", 110, 1),
    ("witch", "head", "Chapéu de bruxa", 110, 1),
    ("pumpkin", "toy", "Abóbora", 70, 1),
    # só no baú semanal
    ("gold_crown", "head", "Coroa dourada", 0, 1),
    ("star_glasses", "face", "Óculos de estrela", 0, 1),
    ("medal", "neck", "Medalha de ouro", 0, 1),
    ("leather", "body", "Jaqueta de couro", 0, 1),
    ("rainbow", "bg", "Arco-íris", 0, 1),
    ("trophy_deco", "deco", "Troféu", 0, 1),
    # casinha
    ("rug_red", "rug", "Tapete vermelho", 60, 1),
    ("rug_round", "rug", "Tapete redondo", 70, 2),
    ("rug_paw", "rug", "Tapete de patinha", 110, 3),
    ("bowl_basic", "bowl", "Pote de ração", 40, 1),
    ("bowl_gold", "bowl", "Pote dourado", 150, 4),
    ("bowl_duo", "bowl", "Potes de ração e água", 30, 1),
    ("plant", "deco", "Vaso de planta", 60, 1),
    ("lamp", "deco", "Poste de luz", 90, 2),
    ("flags", "deco", "Bandeirinhas", 80, 2),
    # 0.7.3: fantasias, cenários e enfeites que vão liberando do nível 2 ao 10
    ("chef", "head", "Chapéu de chef", 110, 2),
    ("bee", "body", "Fantasia de abelha", 160, 2),
    ("pirate", "head", "Chapéu de pirata", 180, 3),
    ("forest", "bg", "Floresta", 210, 3),
    ("hero", "body", "Capa de super-herói", 240, 4),
    ("detective", "head", "Chapéu de detetive", 200, 4),
    ("city", "bg", "Cidade à noite", 260, 5),
    ("dino", "body", "Fantasia de dinossauro", 300, 5),
    ("viking", "head", "Capacete viking", 280, 6),
    ("fountain", "deco", "Fonte", 260, 6),
    ("knight", "body", "Armadura de cavaleiro", 380, 7),
    ("mountain", "bg", "Montanha nevada", 340, 7),
    ("astronaut", "head", "Capacete de astronauta", 420, 8),
    ("aurora", "bg", "Aurora boreal", 420, 8),
    ("royal_cape", "body", "Manto real", 520, 9),
    ("rug_royal", "rug", "Tapete real", 300, 9),
    ("diamond_crown", "head", "Coroa de diamante", 700, 10),
    ("castle_bg", "bg", "Castelo encantado", 650, 10),
    # 0.7.8: conjunto do Thor (mitologia nórdica)
    ("thor_hammer", "toy", "Martelo do Thor", 160, 3),
    ("thor_helm", "head", "Elmo do Thor", 240, 4),
    ("thor_armor", "body", "Armadura do Thor", 320, 5),
    ("thunder", "bg", "Tempestade de raios", 300, 6),
    # 0.7.9: femininas e masculinas (WEAR_STYLE; qualquer cachorro pode usar qualquer uma)
    ("hair_bow", "head", "Laço de cabelo", 55, 1),
    ("heart_glasses", "face", "Óculos de coração", 80, 1),
    ("pearls", "neck", "Colar de pérolas", 90, 1),
    ("sundress", "body", "Vestido florido", 130, 1),
    ("tutu", "body", "Roupa de bailarina", 190, 3),
    ("tiara", "head", "Tiara de princesa", 220, 4),
    ("gown", "body", "Vestido de gala", 340, 6),
    ("bowtie", "neck", "Gravata-borboleta", 55, 1),
    ("aviator", "face", "Óculos de aviador", 80, 1),
    ("fedora", "head", "Chapéu clássico", 90, 1),
    ("suspenders", "body", "Suspensório", 130, 1),
    ("suit", "body", "Terno", 190, 3),
    ("tophat", "head", "Cartola", 220, 4),
    ("tuxedo", "body", "Smoking", 340, 6),
    # modelos de casinha (o desenho fica em pethouse.js; comprar já troca o modelo)
    ("house_iglu", "home", "Casinha iglu", 250, 3),
    ("house_tree", "home", "Casa na árvore", 450, 5),
    ("house_mansion", "home", "Mansão", 650, 7),
    ("house_rocket", "home", "Casinha foguete", 900, 9),
]

SEASON_NAMES = {"natal": "Natal", "carnaval": "Carnaval", "pascoa": "Páscoa", "junina": "Festa Junina",
                "halloween": "Halloween"}  # fmt: skip
SEASON_OF = {
    "santa": "natal", "reindeer": "natal", "xmas_sweater": "natal", "xmas_night": "natal",
    "snowman": "natal", "elf_hat": "natal", "xmas_scarf": "natal", "santa_suit": "natal", "xmas_tree": "natal", "carnival_mask": "carnaval", "streamer": "carnaval", "bunny": "pascoa",
    "straw": "junina", "plaid": "junina", "bonfire": "junina", "witch": "halloween",
    "pumpkin": "halloween",
}  # fmt: skip
# estilo da roupa (só para o filtro da Loja e do Guarda-Roupa; fora daqui = unissex)
WEAR_STYLE = {
    **dict.fromkeys(("hair_bow", "heart_glasses", "pearls", "sundress", "tutu", "tiara", "gown", "bow", "flowers"), "f"),
    **dict.fromkeys(("bowtie", "aviator", "fedora", "suspenders", "suit", "tophat", "tuxedo", "tie", "mustache"), "m"),
}  # fmt: skip
CHEST_ONLY = {"gold_crown", "star_glasses", "medal", "leather", "rainbow", "trophy_deco"}


def seasons(d: date) -> set[str]:
    """Épocas abertas no dia (a loja mostra os itens delas)."""
    out = set()
    if (d.month == 12) or (d.month == 1 and d.day <= 6):
        out.add("natal")
    carnival = holidays.easter(d.year) - timedelta(days=47)  # terça de Carnaval
    if abs((d - carnival).days) <= 10:
        out.add("carnaval")
    if -14 <= (d - holidays.easter(d.year)).days <= 1:
        out.add("pascoa")
    if d.month in (6, 7):
        out.add("junina")
    if (d.month == 10 and d.day >= 15) or (d.month == 11 and d.day <= 2):
        out.add("halloween")
    return out


ITEMS = {i[0]: i for i in CATALOG}

# raça (formato) e cor (pelagem): grátis, escolhidas no Armário. Desenho em mascot.js (BREEDS/COLORS).
BREEDS = [
    ("vira", "Vira-lata"),
    ("beagle", "Beagle"),
    ("pinscher", "Pinscher"),
    ("yorkshire", "Yorkshire"),
    ("shihtzu", "Shih Tzu"),
    ("lhasa", "Lhasa Apso"),
    ("husky", "Husky"),
    ("dalmata", "Dálmata"),
    ("pug", "Pug"),
    ("poodle", "Poodle"),
    ("salsicha", "Salsicha"),
    ("pitbull", "Pitbull"),
    ("rottweiler", "Rottweiler"),
    ("spitz", "Spitz (Lulu)"),
]
COLORS = [
    ("caramelo", "Caramelo"),
    ("chocolate", "Chocolate"),
    ("preto", "Preto"),
    ("branco", "Branco"),
    ("creme", "Creme"),
    ("dourado", "Dourado"),
    ("ruivo", "Ruivo"),
    ("cinza", "Cinza"),
    ("azulado", "Cinza-azulado"),
]
# casinha (grátis, Casinha › 🏠): modelo, telhado, parede e placa com o nome. Desenho em pethouse.js.
HOUSE_STYLES = [
    ("classica", "Clássica"),
    ("chale", "Chalé"),
    ("castelo", "Castelinho"),
    ("iglu", "Iglu"),  # os 4 últimos são comprados na loja (HOUSE_PAID)
    ("arvore", "Casa na árvore"),
    ("mansao", "Mansão"),
    ("foguete", "Foguete"),
]
GENDERS = ("", "m", "f")  # "" = não disse
TEMPERS = ("surprise", "nice", "wild")  # como ele recebe os colegas (petvisit.js)
HOUSE_PAID = {
    "iglu": "house_iglu",
    "arvore": "house_tree",
    "mansao": "house_mansion",
    "foguete": "house_rocket",
}
HOME_STYLE = {v: k for k, v in HOUSE_PAID.items()}  # item da loja -> modelo
HOUSE_ROOFS = [
    ("vermelho", "Vermelho"),
    ("azul", "Azul"),
    ("verde", "Verde"),
    ("roxo", "Roxo"),
    ("laranja", "Laranja"),
    ("grafite", "Grafite"),
]
HOUSE_WALLS = [
    ("madeira", "Madeira"),
    ("branca", "Branca"),
    ("azul", "Azul-claro"),
    ("rosa", "Rosa"),
    ("verde", "Verde-claro"),
    ("cinza", "Cinza"),
]
HOUSE_DEFAULT = {"style": "classica", "roof": "vermelho", "wall": "madeira", "plate": True}


def clean_house(h: dict | None, base: dict | None = None, owned: set[str] | None = None) -> dict:
    """Aplica o que veio sobre `base` (padrão: HOUSE_DEFAULT); valor desconhecido é ignorado.
    Com `owned`, modelo pago só entra se o item foi comprado."""
    h = h if isinstance(h, dict) else {}
    ok = {"style": HOUSE_STYLES, "roof": HOUSE_ROOFS, "wall": HOUSE_WALLS}
    out = dict(base or HOUSE_DEFAULT)
    for k, opts in ok.items():
        if h.get(k) in {key for key, _ in opts}:
            if k == "style" and owned is not None and HOUSE_PAID.get(h[k], "") not in owned | {""}:
                continue
            out[k] = h[k]
    if "plate" in h:
        out["plate"] = bool(h["plate"])
    return out


# cores extras (grátis, Armário): marcas (focinho, peito, patas), orelhas (usa COLORS) e olhos.
# "" = a da raça. Desenho em mascot.js (MARKS/EYE_COLORS; um teste confere os ids).
MARK_COLORS = [
    ("branco", "Branco"),
    ("creme", "Creme"),
    ("caramelo", "Caramelo claro"),
    ("cinza", "Cinza claro"),
    ("chocolate", "Chocolate"),
    ("preto", "Preto"),
]
EYE_COLORS = [
    ("castanho", "Castanho"),
    ("mel", "Mel"),
    ("verde", "Verde"),
    ("azul", "Azul"),
    ("cinza", "Cinza"),
]


# coleiras personalizadas: cor, plaquinha e nome escrito nela (desenho em COLLARS/TAGS de mascot.js)
COLLAR_COLORS = [
    ("vermelho", "Vermelho"),
    ("rosa", "Rosa"),
    ("roxo", "Roxo"),
    ("azul", "Azul"),
    ("turquesa", "Turquesa"),
    ("verde", "Verde"),
    ("amarelo", "Amarelo"),
    ("laranja", "Laranja"),
    ("preto", "Preto"),
    ("branco", "Branco"),
]
COLLAR_TAGS = [
    ("osso", "Ossinho"),
    ("coracao", "Coração"),
    ("placa", "Plaquinha"),
    ("estrela", "Estrela"),
]
COLLAR_TEXT = 10  # letras na plaquinha


def clean_extra(h: dict | None, base: dict | None = None) -> dict:
    """Aplica marcas/orelhas/olhos e coleira sobre `base`; valor desconhecido é ignorado, "" = padrão."""
    h = h if isinstance(h, dict) else {}
    ok = {
        "marks": MARK_COLORS,
        "ears": COLORS,
        "eyes": EYE_COLORS,
        "collar": COLLAR_COLORS,
        "tag": COLLAR_TAGS,
    }
    out = {**dict.fromkeys((*ok, "text"), ""), **(base or {})}
    for k, opts in ok.items():
        v = h.get(k)
        if v == "" or v in {key for key, _ in opts}:
            out[k] = v
    if isinstance(h.get("text"), str):
        out["text"] = " ".join(h["text"].split())[:COLLAR_TEXT]
    return {k: out[k] for k in (*ok, "text")}


COAT_KEYS = ("marks", "ears", "eyes")  # do `extra`, o que é da pelagem (o resto é da coleira)
BREED_KEYS = {k for k, _ in BREEDS}
COLOR_KEYS = {k for k, _ in COLORS}


def clean_coats(h: dict | None) -> dict:
    """Cores guardadas por raça; o que for desconhecido sai."""
    out = {}
    for breed, c in (h if isinstance(h, dict) else {}).items():
        if breed in BREED_KEYS and isinstance(c, dict):
            x = clean_extra(c)
            color = c.get("color") if c.get("color") in COLOR_KEYS else ""
            out[breed] = {"color": color, **{k: x[k] for k in COAT_KEYS}}
    return out


def catalog(today: date | None = None) -> list[dict]:
    open_ = seasons(today or date.today())
    out = []
    for i, s, n, p, lv in CATALOG:
        season = SEASON_OF.get(i)
        out.append({
            "id": i, "slot": s, "name": n, "price": p, "min_level": lv,
            "season": season, "season_name": SEASON_NAMES.get(season or "", ""),
            "in_season": season is None or season in open_,
            "chest": i in CHEST_ONLY, "house": s in HOUSE_SLOTS, "home": HOME_STYLE.get(i),
            "style": WEAR_STYLE.get(i, ""),
        })  # fmt: skip
    return out


def fire(count: int) -> dict:
    """Desconto do dia e o próximo degrau."""
    pct = next((p for n, p in FIRE if count >= n), 0)
    nxt = next(({"need": n - count, "pct": p} for n, p in reversed(FIRE) if count < n), None)
    return {"count": count, "pct": pct, "next": nxt}


def sale(price: int, pct: int) -> int:
    """Preço com desconto, arredondado para cima (nunca de graça)."""
    return max(1, -(-price * (100 - pct) // 100))


# Item novo numa versão: até a 0.7.22 o Track não abre se o cachorro veste um item que ele não conhece.
# Gravado com esta marca, quem voltar de versão só deixa de ver o item (e ele reaparece ao atualizar).
LATER = "0.8:"
NEW_ITEMS = {
    "collar_name",
    "collar_dots",
    "collar_spike",
    "collar_gem",
    "elf_hat",
    "xmas_scarf",
    "santa_suit",
    "xmas_tree",
}

# presente de Natal (0.8.3): uma vez por Natal, para todo mundo comprar uma roupa da época. Fica fora do ranking.
XMAS_GIFT = 300


def saved_as(item: str) -> str:
    return LATER + item if item in NEW_ITEMS else item


def clean_outfit(outfit: dict, owned: set[str]) -> dict:
    """Mantém só lugares válidos com item comprado do mesmo lugar (ou "none" = tirar o do nível)."""
    out = {}
    for slot, item in (outfit or {}).items():
        if slot not in SLOT_KEYS:
            continue
        if item == "none" or (item in owned and item in ITEMS and ITEMS[item][1] == slot):
            out[slot] = item
    return out
