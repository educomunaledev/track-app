import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

const lerp = (a, b, t) => a + (b - a) * t, clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (t) => t * t * (3 - 2 * t);
const SKY = [["#aecbf2", "#eaf2fb"], ["#a3c4f3", "#eef4fb"], ["#86b4f5", "#e4f0fe"], ["#a9c6f0", "#fbe9d2"], ["#f3b98a", "#fde6c8"], ["#25244f", "#8a4a68"], ["#0a0c11", "#20264a"]].map((p) => p.map((c) => new THREE.Color().setStyle(c, THREE.LinearSRGBColorSpace)));
const TITLES = ["Enviar relatório", "Ligar para o contador", "Revisar apresentação", "Pagar o boleto", "Responder o Bruno", "Marcar dentista", "Atualizar planilha", "Comprar passagem", "Fechar o mês", "Renovar o seguro", "Ler o contrato", "Agendar reunião", "Trocar a senha", "Mandar as fotos", "Conferir as notas", "Regar as plantas"];
const TAG = ["#5767dc", "#9358d6", "#23a86b", "#d9822b"];

function cardTexture(i) {
  const c = document.createElement("canvas"); c.width = 512; c.height = 184; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  t.userData.draw = () => { const g = c.getContext("2d"), hot = i % 5 === 0;
  g.fillStyle = "#f8f9fb"; g.fillRect(0, 0, 512, 184);
  if (hot) { g.fillStyle = "#e85b5b"; g.fillRect(0, 0, 14, 184); }
  g.strokeStyle = "#b9c0d0"; g.lineWidth = 6; g.beginPath(); g.arc(62, 66, 22, 0, 7); g.stroke();
  g.fillStyle = "#272b3b"; g.font = "600 37px 'Onest Variable', sans-serif"; g.fillText(TITLES[i % TITLES.length], 104, 79, 390);
  g.fillStyle = TAG[i % 4]; g.globalAlpha = .18; g.beginPath(); g.roundRect(104, 112, 92 + (i * 37) % 70, 34, 17); g.fill();
  g.globalAlpha = 1; g.fillRect(120, 126, 60 + (i * 37) % 66, 6); t.needsUpdate = true; };
  t.userData.draw(); return t;
}

export function makeScene(canvas, calm, svh) {
  const small = innerWidth < 760;
  const R = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  R.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 1.75));
  R.shadowMap.enabled = !small; R.shadowMap.type = THREE.PCFShadowMap; R.autoClear = false;
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(32, 1, .1, 100); cam.position.z = 24;
  const pm = new THREE.PMREMGenerator(R); scene.environment = pm.fromScene(new RoomEnvironment(), .03).texture; scene.environmentIntensity = .55;
  const sun = new THREE.DirectionalLight("#fff", 2.1); sun.position.set(-7, 10, 14); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 10, bottom: -10, far: 50 }); sun.shadow.radius = 6; sun.shadow.bias = -.0006; scene.add(sun);
  const rim = new THREE.DirectionalLight("#a99cff", 1.2); rim.position.set(9, -4, -6); scene.add(rim);

  // céu
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ depthTest: false, depthWrite: false,
    uniforms: { a: { value: new THREE.Color() }, b: { value: new THREE.Color() }, s: { value: new THREE.Vector2() }, g: { value: 1 }, r: { value: 1 }, n: { value: 0 } },
    vertexShader: "varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}",
    fragmentShader: `varying vec2 v;uniform vec3 a,b;uniform vec2 s;uniform float g,r,n;float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
    void main(){vec3 c=mix(b,a,smoothstep(0.,1.,v.y));vec2 d=v-s;d.x*=r;float l=length(d);c+=vec3(1.,.86,.62)*g*(.34*exp(-l*3.2)+.4*smoothstep(.075,.066,l));
    vec2 q=v*vec2(r,1.)*38.,i=floor(q);float k=h(i);vec2 o=fract(q)-vec2(h(i+3.),h(i+7.))*.8-.1;c+=n*step(.86,k)*smoothstep(.055,.0,length(o))*(k-.8)*4.*smoothstep(.25,.8,v.y);
    c+=(h(gl_FragCoord.xy)-.5)/160.;gl_FragColor=vec4(c,1.);}` }));
  const bg = new THREE.Scene(); bg.add(sky); const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); sky.frustumCulled = false;

  // anel do logotipo: mesmas medidas do ícone (raio 30, traço 8, visto 9,5 num quadro de 100)
  const enamel = (c, o = {}) => new THREE.MeshPhysicalMaterial({ color: c, roughness: .26, clearcoat: 1, clearcoatRoughness: .12, ...o });
  const ring = new THREE.Group(), spin = new THREE.Group(); ring.add(spin); scene.add(ring);
  const track = new THREE.Mesh(new THREE.TorusGeometry(3, .37, 40, 160), enamel("#a79cf5")); track.castShadow = track.receiveShadow = true;
  const uf = { value: 0 }, gold = enamel("#ffb91f", { roughness: .2 });
  gold.onBeforeCompile = (s) => { s.uniforms.uf = uf;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vp;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvp=position.xy;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec2 vp;uniform float uf;").replace("#include <clipping_planes_fragment>", "float an=atan(vp.x,vp.y)/6.2831853;if(an<0.)an+=1.;if(an>uf)discard;"); };
  const arc = new THREE.Mesh(new THREE.TorusGeometry(3, .43, 40, 200), gold); arc.castShadow = true;
  const capM = enamel("#ffb91f", { roughness: .2 }), caps = [0, 1].map(() => new THREE.Mesh(new THREE.SphereGeometry(.43, 32, 24), capM));
  spin.add(track, arc, ...caps);
  const check = new THREE.Group(), white = enamel("#ffffff");
  const stick = (x0, y0, x1, y1) => { const l = Math.hypot(x1 - x0, y1 - y0), m = new THREE.Mesh(new THREE.CapsuleGeometry(.46, l, 12, 28), white); m.position.set((x0 + x1) / 2, (y0 + y1) / 2, 0); m.rotation.z = Math.atan2(y1 - y0, x1 - x0) - Math.PI / 2; m.castShadow = true; check.add(m); };
  stick(-1.3, -.1, -.4, -1); stick(-.4, -1, 1.4, .9); spin.add(check);
  const tileM = enamel("#ffffff", { roughness: .35, vertexColors: true }), tileG = new RoundedBoxGeometry(10, 10, 1, 8, .5);
  { // canto arredondado 2,6 como no ícone, com o degradê da marca
    const s = new THREE.Shape(), r = 2.6, w = 4.8; s.moveTo(-w + r, -w).lineTo(w - r, -w).absarc(w - r, -w + r, r, -Math.PI / 2, 0).lineTo(w, w - r).absarc(w - r, w - r, r, 0, Math.PI / 2).lineTo(-w + r, w).absarc(-w + r, w - r, r, Math.PI / 2, Math.PI).lineTo(-w, -w + r).absarc(-w + r, -w + r, r, Math.PI, Math.PI * 1.5);
    const g = new THREE.ExtrudeGeometry(s, { depth: .7, bevelSize: .2, bevelThickness: .2, bevelSegments: 6, curveSegments: 24 }), p = g.attributes.position, col = [], A = new THREE.Color("#7c8cff"), B = new THREE.Color("#a55eea"), C = new THREE.Color();
    for (let i = 0; i < p.count; i++) { C.lerpColors(A, B, clamp((p.getX(i) - p.getY(i) + 10) / 20)); col.push(C.r, C.g, C.b); }
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); tileG.dispose(); var tile = new THREE.Mesh(g, tileM); tile.position.z = -1.5; tile.receiveShadow = true; spin.add(tile); }

  // cartões
  const N = small ? 18 : 28, geo = new RoundedBoxGeometry(2.8, 1, .12, 4, .055), side = new THREE.MeshStandardMaterial({ color: "#eef0f5", roughness: .6 }), cards = [];
  { const n = geo.attributes.position.count / 6; geo.clearGroups(); geo.addGroup(0, n * 4, 0); geo.addGroup(n * 4, n, 4); geo.addGroup(n * 5, n, 5); } // 3 desenhos por cartão em vez de 6
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < N; i++) {
    const front = new THREE.MeshStandardMaterial({ map: cardTexture(i), roughness: .75, envMapIntensity: .75, color: "#e9ebf0" });
    const m = new THREE.Mesh(geo, [side, side, side, side, front, side]); m.castShadow = m.receiveShadow = true;
    const an = (i / N) * Math.PI * 2 + rnd() * .4, ra = 3.4 + rnd() * 3.4;
    Object.assign(m.userData, { an, ra, z: (rnd() - .45) * 7, r: [(rnd() - .5) * 1.3, (rnd() - .5) * 1.5, (rnd() - .5) * 1.5], ph: rnd() * 6, px: 0, py: 0, k: .55 + rnd() * .3 });
    cards.push(m); scene.add(m);
  }

  let W = 1, H = 1; // meia largura e meia altura visíveis em z = 0
  // Celular (small): as barras do navegador abrem e fecham durante a rolagem. A tela 3D tem sempre a altura maior (100lvh) e a
  // conta usa a menor (view = 100svh): nada é refeito no meio da rolagem, que era o que travava.
  let view = innerHeight, wide = 0, room = null, tw = 0, th = 0;
  const size = () => { const w = innerWidth, full = small ? canvas.clientHeight || innerHeight : Math.max(innerHeight, canvas.clientHeight); if (w !== wide) { wide = w; view = small ? svh() : innerHeight; } if (w === tw && full === th) return small || lens(); tw = w; th = full; R.setSize(w, full, false); lens(); sky.material.uniforms.r.value = w / full; };
  const lens = () => { const w = innerWidth; cam.setViewOffset(w, view, 0, 0, w, th); H = Math.tan(cam.fov * Math.PI / 360) * cam.position.z; W = H * cam.aspect; };
  size(); addEventListener("resize", size); new ResizeObserver(size).observe(canvas);

  // posição do anel por capítulo: x e y em fração da meia tela, escala, giros
  const start = () => { // celular: o anel ocupa só o vão entre o texto e a linha do dia
    if (!room) return [0, -.46, .56, -.28, .3];
    const px = view / (2 * H), R0 = 3.7, s = Math.min(.6, Math.max(.3, (room[1] - room[0]) / (2 * R0 * px))), r = s * R0 * px;
    return [0, 1 - 2 * Math.max(room[0] + r, (room[0] + room[1]) / 2) / view, s, -.28, .3]; };
  const poses = () => W < H ? [
    start(), [.5, 1.3, .2, 0, .4], [.1, ph ? 1 - 2 * Math.min(ph.spot, view * 1.3) / view : -.66, ph ? .42 : .5, -.4, .5], [.7, 1.3, .2, 0, .4], [0, -.05, .72, 0, 0], [.7, 1.3, .2, .2, -.4], [0, .1, .56, 0, 0]]
    : [[.47, .02, 1.02, -.26, .34], [.86, .66, .25, -.1, .4], [.84, .46, 1.35, -.55, -.5], [.2, .8, .22, 0, .4], [0, -.02, 1.16, 0, 0], [.84, .62, .28, .2, -.4], [0, .16, .9, 0, 0]];
  let ph = null; // celular: { y: rolagem, spot: onde o anel para embaixo de "Uma linha basta", cols: colunas do quadro na tela, b: chegada ao quadro, o: quadro aparecendo }
  // celular: os cartões saem da abertura, dão a volta por fora da tela (sem passar no texto) e pousam nas colunas do quadro
  const phoneCard = (c, n, t, p, tm) => {
    const u = c.userData, i = t | 0, f = ease(t - i); let s = 0;
    if (t < 1.98 && ph.o < 1) { const k = ease(clamp(ph.b * 1.45 - (n % 9) * .05)), C = ph.cols[n % 4], px = 2 * H / view, s0 = pose(c, n, 0, 0, tm, qa, va), row = n / 4 | 0;
      vb.set((C[0] + C[2] / 2 - innerWidth / 2) * px, H - (C[1] + 66 + row * 52) * px, 0); qb.identity(); s = lerp(s0, C[2] * .88 * px / 2.8, k); c.position.lerpVectors(va, vb, k); c.position.x += (n % 2 ? 1 : -1) * Math.sin(k * Math.PI) * W * 1.7; c.position.z += Math.sin(k * Math.PI) * 1.5; c.quaternion.slerpQuaternions(qa, qb, k); }
    else if (i === 1 || i === 2) { s = pose(c, n, 2, 0, tm, qa, va) * (i === 1 ? f : 1 - f); c.position.copy(va); c.quaternion.copy(qa); }
    else if (i >= 5) { s = pose(c, n, 6, t >= 6 ? p : 0, tm, qa, va) * (i === 5 ? f : 1); c.position.copy(va); c.quaternion.copy(qa); }
    c.visible = s > .01; if (c.visible) c.scale.setScalar(s); };
  const O = new THREE.Object3D(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), va = new THREE.Vector3(), vb = new THREE.Vector3(), E = new THREE.Euler();
  const pose = (c, i, ch, p, tm, q, v) => { // devolve a escala
    const u = c.userData, port = W < H; let s = 0; E.set(0, 0, 0); v.set(0, 0, 0);
    if (ch === 0) { const P = poses()[0], k = port ? .62 : 1; v.set(P[0] * W + Math.cos(u.an + tm * .03) * u.ra * 1.25 * k, P[1] * H + Math.sin(u.an + tm * .03) * u.ra * .95 * k + Math.sin(tm * .6 + u.ph) * .16, u.z); E.set(u.r[0] + Math.sin(tm * .4 + u.ph) * .1, u.r[1], u.r[2]); s = u.k * (port ? .62 : 1); if (!port) { const lim = W * .06 + u.k * 1.6 + Math.max(0, -u.z) * .1; if (v.x < lim) { v.x = lim + (lim - v.x) * 1.5; v.z = -3.6 - u.k; } } else { const top = (room ? H * (1 - 2 * room[0] / view) : -H * .16) - s * .9; if (v.y > top) v.y = top - (v.y - top) * .7; const q = 1 - v.z / 24, a0 = (top - .1) * q, a1 = (-H + s * 1.5 + .2) * q; v.y = Math.max(a1 + Math.sin(u.ph) * .15, Math.min(a0, v.y)); if (ph) v.y += 2 * H * ph.y / view * q; } } // no celular, nada atrás do texto
    else if (ch === 1) { const col = i % 4, row = i / 4 | 0, w = Math.min(W * .43, 5.1); v.set((col - 1.5) * w, H * .34 - row * 1.5, 0); s = 1.25 * (1 - ease(clamp((p - .1) * 5))); v.z = ease(clamp((p - .1) * 5)) * 3; }
    else if (ch === 2) { const P = poses()[2], a = i / N * Math.PI * 2 + tm * .06; v.set(P[0] * W + Math.cos(a) * 6.6 * P[2] / 1.35, P[1] * H + Math.sin(a) * 6.6 * P[2] / 1.35, -2); E.set(0, 0, a); s = .55 * P[2] / 1.35; }
    else if (ch === 3) { v.set(W * .42 + (i % 7 - 3) * W * .13, H * .3 - (i / 7 | 0) * 1.9, 0); s = 0; }
    else if (ch === 6) { const k = ease(clamp(p * 1.5 - i / N * .35)), a = i / N * Math.PI * 2 + tm * .1 + k * 5, r = lerp(port ? 4.4 : 7.4, 0, k), P = poses()[6]; v.set(Math.cos(a) * r, P[1] * H + Math.sin(a) * r * .62, Math.sin(a) * 2.4 + 1); E.set(0, 0, Math.sin(a) * .5); s = (port ? .4 : .62) * (1 - k); }
    q.setFromEuler(E); return s;
  };
  let mx = 0, my = 0; addEventListener("pointermove", (e) => { mx = e.clientX / innerWidth * 2 - 1; my = 1 - e.clientY / innerHeight * 2; }, { passive: true });
  let fill = .06, warm = 3, cx = 0, cy = 0;
  return { room: (a) => { room = a; }, paint: () => cards.forEach((c) => c.material[4].map.userData.draw()), render(t, p, tm, want, pop, snap, dog, exit, phone) { // t = capítulo contínuo, p = andamento dentro do capítulo
    if (calm) tm = 0; ph = phone;
    if (!small && view !== innerHeight) { view = snap || calm || Math.abs(view - innerHeight) < 1 ? innerHeight : lerp(view, innerHeight, .12); lens(); }
    const i = Math.min(6, t | 0), j = Math.min(6, i + 1), f = ease(t - i), P = poses(); P[4][0] = dog[0]; P[4][1] = dog[1]; if (dog[2]) P[4][2] = dog[2]; const a = P[i], b = P[j], m = (n) => lerp(a[n], b[n], f);
    fill = calm || snap ? want : lerp(fill, want, .09); uf.value = fill;
    const ang = fill * Math.PI * 2; caps[0].position.set(0, 3, 0); caps[1].position.set(Math.sin(ang) * 3, Math.cos(ang) * 3, 0);
    cx = lerp(cx, mx, .05); cy = lerp(cy, my, .05);
    const bow = !ph ? 0 : i === 0 ? .5 : i < 3 ? 1.5 : 0; // celular: entre uma parte e outra o anel dá a volta por fora, sem passar no texto
    ring.position.set((m(0) + Math.sin(f * Math.PI) * bow) * W, m(1) * H + exit * 2 * H * 1.09, lerp(0, i === 3 || i === 4 ? -2 : 0, i === 4 ? 1 - f : f)); ring.scale.setScalar(m(2) * (1 + pop * .12));
    const end = clamp(t - 5), idle = calm ? 0 : 1 - ease(end);
    spin.rotation.set(m(3) - cy * .16 + Math.sin(tm * .5) * .05 * idle, m(4) + cx * .3 + Math.sin(tm * (small ? .8 : .35)) * (small ? .3 : .12) * idle, 0);
    const back = i === 4 ? f : i === 3 ? 1 - f : 1; check.scale.setScalar(Math.max(.001, back)); // no capítulo do cachorro o visto dá lugar a ele
    const tl = t >= 6 ? ease(clamp((p - .5) * 3)) : 0; tile.visible = tl > 0 || warm-- > 0; tile.scale.setScalar(Math.max(.001, tl));
    cards.forEach((c, n) => { if (ph) return phoneCard(c, n, t, p, tm); const s0 = pose(c, n, i, t >= 6 ? p : i === 1 ? p : 0, tm, qa, va), s1 = pose(c, n, j, 0, tm, qb, vb), u = c.userData, k = ease(clamp((t - i) * 1.35 - (n % 9) * .04));
      const s = lerp(s0, s1, k); c.visible = s > .01; if (!c.visible) return;
      c.position.lerpVectors(va, vb, k); c.position.z += Math.sin(k * Math.PI) * 2.4; c.quaternion.slerpQuaternions(qa, qb, k); c.scale.setScalar(s);
      const dx = c.position.x - mx * W, dy = c.position.y - my * H, d = Math.hypot(dx, dy) || 1, push = !calm && i === 0 ? Math.max(0, 1 - d / 3) * 1.1 : 0;
      u.px = lerp(u.px, dx / d * push, .08); u.py = lerp(u.py, dy / d * push, .08); c.position.x += u.px; c.position.y += u.py; });
    const su = sky.material.uniforms, A = SKY[i], B = SKY[j], q = t / 6;
    su.a.value.copy(A[0]).lerp(B[0], f); su.b.value.copy(A[1]).lerp(B[1], f);
    su.s.value.set(lerp(.08, .95, q), q < .5 ? lerp(.62, .98, Math.sin(q * Math.PI)) : lerp(-.25, .98, Math.sin(q * Math.PI))); su.g.value = clamp((5.2 - t) * 1.2); su.n.value = clamp(t - 4.6);
    const dark = clamp(t - 4.3); sun.intensity = lerp(1.75, 1.4, dark); sun.color.setRGB(1, lerp(1, .82, clamp(t - 3)), lerp(.98, .72, clamp(t - 3))); scene.environmentIntensity = lerp(.6, .42, dark);
    cam.position.x = cx * .5; cam.position.y = cy * .3; cam.lookAt(0, 0, 0);
    R.clear(); R.render(bg, flat); R.clearDepth(); R.render(scene, cam);
  } };
}
