// Paintball Arena — first-person team paintball.
// Networking: every player connects straight to the host's browser over WebRTC data channels.
// Netlify (/api/fps) only passes the connection offers/answers. The host's browser keeps the
// roster, round clock and scores; each player moves themselves and reports their own hits.
import * as THREE from "three";

// ---------------- constants ----------------
const ROUND_SECS = 120, COUNTDOWN = 3, RESPAWN_SECS = 3, SHIELD_SECS = 1.5;
const TEAMS = [
  { name: "Red", hex: 0xff3b4f, css: "#ff3b4f" },
  { name: "Blue", hex: 0x2f8cff, css: "#2f8cff" },
];
const P_R = 0.4, EYE = 1.6, SPEED = 6.2, JUMP = 7.2, GRAV = 20;
const BALL_SPEED = 48, BALL_GRAV = 5, FIRE_GAP = 0.15, HOPPER = 30, RELOAD_SECS = 1.4;
const FX = 22, FZ = 32;                    // field half-size (x, z)
const BODY = { y: 0.85, r: 0.5 }, HEAD = { y: 1.55, r: 0.34 };
const SNAP_HZ = 20;
const API = "/api/fps";
const ICE = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }, { urls: "stun:stun.cloudflare.com:3478" }];

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } }

// ---------------- renderer & scene ----------------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fc8ef);
scene.fog = new THREE.Fog(0x8fc8ef, 45, 95);
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.05, 200);
camera.rotation.order = "YXZ";
scene.add(camera);
addEventListener("resize", () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });

scene.add(new THREE.HemisphereLight(0xdff2ff, 0x4f6b2c, 1.1));
const sun = new THREE.DirectionalLight(0xfff3d6, 1.6);
sun.position.set(18, 30, 10);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 90 });
scene.add(sun);

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  t.anisotropy = 4;
  return t;
}

// ground
const grassTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = "#6f9e43"; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 3500; i++) {
    g.fillStyle = Math.random() < 0.5 ? "rgba(40,80,20,0.35)" : "rgba(160,200,90,0.3)";
    g.fillRect(Math.random() * w, Math.random() * h, 2, 3 + Math.random() * 4);
  }
  for (let i = 0; i < 6; i++) {
    g.fillStyle = "rgba(120,90,50,0.25)"; g.beginPath();
    g.ellipse(Math.random() * w, Math.random() * h, 20 + Math.random() * 30, 10 + Math.random() * 15, Math.random() * 3, 0, Math.PI * 2); g.fill();
  }
}, [14, 18]);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(FX * 2 + 40, FZ * 2 + 40), new THREE.MeshLambertMaterial({ map: grassTex }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

// boundary netting + posts
const netTex = canvasTex(64, 64, (g, w, h) => {
  g.strokeStyle = "rgba(30,30,30,0.75)"; g.lineWidth = 2;
  for (let i = 0; i <= w; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, h); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(w, i); g.stroke(); }
}, [1, 1]);
function netWall(len, x, z, ry) {
  const t = netTex.clone(); t.needsUpdate = true; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(len / 1.2, 4);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(len, 5), new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
  m.position.set(x, 2.5, z); m.rotation.y = ry; scene.add(m);
  const postMat = new THREE.MeshLambertMaterial({ color: 0x333333 });
  for (let i = -len / 2; i <= len / 2 + 0.01; i += 8) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 5.2), postMat);
    p.position.set(x + Math.cos(ry) * i, 2.6, z - Math.sin(ry) * i); scene.add(p);
  }
}
netWall(FX * 2, 0, -FZ, 0); netWall(FX * 2, 0, FZ, 0); netWall(FZ * 2, -FX, 0, Math.PI / 2); netWall(FZ * 2, FX, 0, Math.PI / 2);
// distant trees
const treeMat = new THREE.MeshLambertMaterial({ color: 0x2f6b3c }), trunkMat = new THREE.MeshLambertMaterial({ color: 0x5b3a1e });
for (let i = 0; i < 70; i++) {
  const a = (i / 70) * Math.PI * 2, rr = 50 + Math.random() * 14;
  const tr = new THREE.Group();
  const cone = new THREE.Mesh(new THREE.ConeGeometry(2.5 + Math.random(), 8 + Math.random() * 5, 7), treeMat);
  cone.position.y = 6; tr.add(cone);
  const tk = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.5, 3), trunkMat); tk.position.y = 1.5; tr.add(tk);
  tr.position.set(Math.cos(a) * rr * 0.8, 0, Math.sin(a) * rr); scene.add(tr);
}

// ---------------- arena obstacles (point-symmetric so both teams get the same field) ----------------
const OBST = [];
function both(o) { OBST.push(o); if (o.x !== 0 || o.z !== 0) OBST.push({ ...o, x: -o.x, z: -o.z }); }
both({ type: "cyl", kind: "can", x: 0, z: 0, r: 1.7, h: 2.6 });
both({ type: "box", kind: "sand", x: -8, z: 1, hw: 1.8, hd: 0.55, h: 1.1 });
both({ type: "cyl", kind: "tires", x: -5, z: 7, r: 0.9, h: 1.3 });
both({ type: "cyl", kind: "tires", x: 6, z: 6, r: 0.9, h: 1.3 });
both({ type: "box", kind: "crate", x: 3, z: 11, hw: 0.9, hd: 0.9, h: 1.8 });
both({ type: "box", kind: "crate", x: 4.8, z: 11.3, hw: 0.8, hd: 0.8, h: 1.2 });
both({ type: "box", kind: "crate", x: -12, z: 12, hw: 0.9, hd: 0.9, h: 1.8 });
both({ type: "box", kind: "sand", x: 0, z: 16, hw: 3.2, hd: 0.55, h: 1.2 });
both({ type: "cyl", kind: "can", x: -15, z: 3, r: 1.3, h: 2.4 });
both({ type: "box", kind: "bunker", x: 13, z: 17, hw: 1.0, hd: 2.2, h: 2.2 });
both({ type: "box", kind: "bunker", x: -6, z: 21, hw: 2.0, hd: 0.9, h: 1.7 });
both({ type: "cyl", kind: "tires", x: 9, z: 23, r: 0.9, h: 1.3 });
both({ type: "box", kind: "sand", x: 0, z: 26, hw: 4.5, hd: 0.55, h: 1.1 });
both({ type: "box", kind: "crate", x: 17, z: 8, hw: 0.9, hd: 0.9, h: 1.8 });
both({ type: "cyl", kind: "tires", x: -17, z: 20, r: 0.9, h: 1.3 });

const STRIPES = [0xffb800, 0x23c483, 0xff7a00];
const crateTex = canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = "#b07a3c"; g.fillRect(0, 0, w, h);
  g.strokeStyle = "rgba(60,35,10,.5)"; g.lineWidth = 3;
  for (let i = 1; i < 5; i++) { g.beginPath(); g.moveTo(0, i * h / 5); g.lineTo(w, i * h / 5); g.stroke(); }
  g.strokeStyle = "#7d5020"; g.lineWidth = 12; g.strokeRect(6, 6, w - 12, h - 12);
  g.beginPath(); g.moveTo(10, 10); g.lineTo(w - 10, h - 10); g.stroke();
});
const sandTex = canvasTex(128, 64, (g, w, h) => {
  g.fillStyle = "#8c7a52"; g.fillRect(0, 0, w, h);
  for (let r = 0; r < 2; r++) for (let x = -32 + (r % 2) * 16; x < w; x += 32) {
    const gr = g.createLinearGradient(0, r * 32, 0, r * 32 + 32); gr.addColorStop(0, "#d8c08a"); gr.addColorStop(1, "#9b8556");
    g.fillStyle = gr; g.beginPath(); g.roundRect(x + 1, r * 32 + 1, 30, 30, 12); g.fill();
  }
});
const tireTex = canvasTex(128, 64, (g, w, h) => {
  g.fillStyle = "#1c1d20"; g.fillRect(0, 0, w, h);
  for (let r = 0; r < 3; r++) {
    g.fillStyle = "#2d2f34"; g.fillRect(0, r * h / 3 + 2, w, h / 3 - 4);
    g.strokeStyle = "rgba(255,255,255,0.08)"; g.lineWidth = 2;
    for (let x = 0; x < w; x += 8) { g.beginPath(); g.moveTo(x, r * h / 3 + 4); g.lineTo(x + 3, (r + 1) * h / 3 - 4); g.stroke(); }
  }
});
const obstacleMeshes = [];
OBST.forEach((o, i) => {
  let mesh;
  if (o.type === "box") {
    const geo = new THREE.BoxGeometry(o.hw * 2, o.h, o.hd * 2);
    let mat;
    if (o.kind === "crate") mat = new THREE.MeshLambertMaterial({ map: crateTex });
    else if (o.kind === "sand") { const t = sandTex.clone(); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(Math.max(1, o.hw), 1); t.needsUpdate = true; mat = new THREE.MeshLambertMaterial({ map: t }); }
    else mat = new THREE.MeshLambertMaterial({ color: STRIPES[i % STRIPES.length] });
    mesh = new THREE.Mesh(geo, mat);
  } else {
    const geo = new THREE.CylinderGeometry(o.r, o.r, o.h, 24);
    const mat = o.kind === "tires" ? new THREE.MeshLambertMaterial({ map: tireTex }) : new THREE.MeshLambertMaterial({ color: STRIPES[i % STRIPES.length] });
    mesh = new THREE.Mesh(geo, mat);
    if (o.kind === "can") {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(o.r + 0.01, o.r + 0.01, 0.25, 24), new THREE.MeshLambertMaterial({ color: 0xffffff }));
      band.position.y = o.h * 0.15; mesh.add(band);
    }
  }
  mesh.position.set(o.x, o.h / 2, o.z);
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh); obstacleMeshes.push(mesh);
});

// ---------------- collision helpers ----------------
function insideFoot(o, x, z, pad) {
  if (o.type === "box") return Math.abs(x - o.x) < o.hw + pad && Math.abs(z - o.z) < o.hd + pad;
  return Math.hypot(x - o.x, z - o.z) < o.r + pad;
}
function groundAt(x, z, y) {
  let g = 0;
  for (const o of OBST) if (o.h <= y + 0.35 && insideFoot(o, x, z, P_R * 0.5)) g = Math.max(g, o.h);
  return g;
}
function collide(p) {
  for (const o of OBST) {
    if (p.y >= o.h - 0.05) continue;
    if (o.type === "box") {
      const cx = clamp(p.x, o.x - o.hw, o.x + o.hw), cz = clamp(p.z, o.z - o.hd, o.z + o.hd);
      let dx = p.x - cx, dz = p.z - cz; const d = Math.hypot(dx, dz);
      if (d === 0) {
        const px = o.hw - Math.abs(p.x - o.x), pz = o.hd - Math.abs(p.z - o.z);
        if (px < pz) p.x = o.x + Math.sign(p.x - o.x || 1) * (o.hw + P_R); else p.z = o.z + Math.sign(p.z - o.z || 1) * (o.hd + P_R);
      } else if (d < P_R) { p.x = cx + dx / d * P_R; p.z = cz + dz / d * P_R; }
    } else {
      const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz), m = o.r + P_R;
      if (d < m) { const k = d ? m / d : 1; p.x = o.x + (d ? dx * k : m); p.z = o.z + dz * (d ? k : 0); }
    }
  }
  p.x = clamp(p.x, -FX + P_R, FX - P_R); p.z = clamp(p.z, -FZ + P_R, FZ - P_R);
}
// segment a->b against the world; returns {t, n} (t in 0..1) or null
function segWorld(a, b) {
  let best = null;
  const take = (t, n) => { if (t >= 0 && t <= 1 && (!best || t < best.t)) best = { t, n }; };
  const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  if (b.y <= 0 && a.y > 0) take(a.y / (a.y - b.y), [0, 1, 0]);
  if (b.x > FX) take((FX - a.x) / d.x, [-1, 0, 0]);
  if (b.x < -FX) take((-FX - a.x) / d.x, [1, 0, 0]);
  if (b.z > FZ) take((FZ - a.z) / d.z, [0, 0, -1]);
  if (b.z < -FZ) take((-FZ - a.z) / d.z, [0, 0, 1]);
  for (const o of OBST) {
    if (o.type === "box") {
      const mn = [o.x - o.hw, 0, o.z - o.hd], mx = [o.x + o.hw, o.h, o.z + o.hd], s = [a.x, a.y, a.z], dv = [d.x, d.y, d.z];
      let t0 = 0, t1 = 1, axis = -1, sign = 0, ok = true;
      for (let k = 0; k < 3; k++) {
        if (Math.abs(dv[k]) < 1e-9) { if (s[k] < mn[k] || s[k] > mx[k]) { ok = false; break; } continue; }
        let ta = (mn[k] - s[k]) / dv[k], tb = (mx[k] - s[k]) / dv[k], sg = -1;
        if (ta > tb) { [ta, tb] = [tb, ta]; sg = 1; }
        if (ta > t0) { t0 = ta; axis = k; sign = sg; }
        t1 = Math.min(t1, tb);
        if (t0 > t1) { ok = false; break; }
      }
      if (ok && axis >= 0) { const n = [0, 0, 0]; n[axis] = sign; take(t0, n); }
    } else {
      const fx = a.x - o.x, fz = a.z - o.z;
      const A = d.x * d.x + d.z * d.z, B = 2 * (fx * d.x + fz * d.z), C = fx * fx + fz * fz - o.r * o.r;
      if (A > 1e-9) {
        const disc = B * B - 4 * A * C;
        if (disc >= 0) {
          const t = (-B - Math.sqrt(disc)) / (2 * A), y = a.y + d.y * t;
          if (t >= 0 && t <= 1 && y >= 0 && y <= o.h) { const hx = fx + d.x * t, hz = fz + d.z * t, l = Math.hypot(hx, hz) || 1; take(t, [hx / l, 0, hz / l]); }
        }
      }
      if (a.y > o.h && b.y <= o.h) { const t = (a.y - o.h) / (a.y - b.y); if (Math.hypot(fx + d.x * t, fz + d.z * t) <= o.r) take(t, [0, 1, 0]); }
    }
  }
  return best;
}
function segSphere(a, b, c, r) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, fx = a.x - c.x, fy = a.y - c.y, fz = a.z - c.z;
  const A = dx * dx + dy * dy + dz * dz, B = 2 * (fx * dx + fy * dy + fz * dz), C = fx * fx + fy * fy + fz * fz - r * r;
  if (C <= 0) return 0;
  const disc = B * B - 4 * A * C; if (disc < 0 || A < 1e-12) return null;
  const t = (-B - Math.sqrt(disc)) / (2 * A); return t >= 0 && t <= 1 ? t : null;
}

// ---------------- paint ----------------
function drawSplat(g, x, y, r, color) {
  g.fillStyle = color; g.beginPath();
  for (let i = 0; i <= 18; i++) {
    const a = i / 18 * Math.PI * 2, rr = r * (Math.random() < 0.25 ? rand(1.15, 1.6) : rand(0.75, 1.05));
    i ? g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : g.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath(); g.fill();
  for (let i = 0; i < 8; i++) { const a = rand(0, 6.28), d = r * rand(1.3, 2.2); g.beginPath(); g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, r * rand(0.06, 0.18), 0, 7); g.fill(); }
}
const splatTex = TEAMS.map(t => [0, 1, 2].map(() => canvasTex(128, 128, g => drawSplat(g, 64, 64, 30, t.css))));
const decals = [];
const decalGeo = new THREE.PlaneGeometry(1, 1);
function addDecal(pos, normal, team, size = rand(0.45, 0.75), parent = scene) {
  const mat = new THREE.MeshLambertMaterial({ map: splatTex[team][(Math.random() * 3) | 0], transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4 });
  const m = new THREE.Mesh(decalGeo, mat);
  m.scale.setScalar(size);
  const n = new THREE.Vector3(...normal);
  m.position.copy(pos).addScaledVector(n, 0.012);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n.normalize());
  m.rotateZ(rand(0, 6.28));
  parent.add(m);
  if (parent === scene) { decals.push(m); if (decals.length > 350) { const old = decals.shift(); scene.remove(old); old.material.dispose(); } }
  return m;
}
function clearDecals() { for (const d of decals) { scene.remove(d); d.material.dispose(); } decals.length = 0; }

// ---------------- faces ----------------
const PRESETS = { a: "faces/a.png", b: "faces/b.png" };
const faceCache = new Map();
function faceUrl(face) { return !face || face === "none" ? null : PRESETS[face] || (face.startsWith("data:image/") ? face : null); }
function faceTexture(face) {
  const url = faceUrl(face); if (!url) return null;
  if (!faceCache.has(url)) { const t = new THREE.TextureLoader().load(url); t.colorSpace = THREE.SRGBColorSpace; faceCache.set(url, t); }
  return faceCache.get(url);
}
function photoToFace(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const W = 120, H = 156, c = document.createElement("canvas"); c.width = W; c.height = H;
      const g = c.getContext("2d");
      g.beginPath(); g.ellipse(W / 2, H / 2, W / 2, H / 2, 0, 0, Math.PI * 2); g.clip();
      const s = Math.max(W / img.width, H / img.height) * 1.15;            // zoom in a little toward the face
      g.drawImage(img, (W - img.width * s) / 2, (H - img.height * s) / 2 - H * 0.04, img.width * s, img.height * s);
      let url = c.toDataURL("image/webp", 0.82);
      if (!url.startsWith("data:image/webp")) url = c.toDataURL("image/png");
      URL.revokeObjectURL(img.src); resolve(url);
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

// ---------------- avatars ----------------
const avatarMats = TEAMS.map(t => new THREE.MeshLambertMaterial({ color: t.hex }));
const maskMat = new THREE.MeshLambertMaterial({ color: 0x1d2128 });
const gunMat = new THREE.MeshLambertMaterial({ color: 0x3a3f47 });
function nameSprite(name, team) {
  const t = canvasTex(256, 64, (g, w, h) => {
    g.font = "bold 34px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.lineWidth = 6; g.strokeStyle = "rgba(0,0,0,.75)"; g.strokeText(name, w / 2, h / 2);
    g.fillStyle = TEAMS[team].css; g.fillText(name, w / 2, h / 2);
  });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: true, transparent: true }));
  s.scale.set(1.6, 0.4, 1); s.position.y = 2.35; return s;
}
function makeAvatar(p) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 0.75, 4, 12), avatarMats[p.team]);
  body.position.y = 0.85; body.castShadow = true; g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 12), maskMat);
  head.position.y = 1.58; head.castShadow = true; g.add(head);
  const tex = faceTexture(p.face);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.8),
    tex ? new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.1 }) : new THREE.MeshLambertMaterial({ color: 0x9ad0ff, transparent: true, opacity: 0.85 }));
  if (!tex) face.scale.set(0.8, 0.4, 1);
  face.position.set(0, 1.6, -0.34); face.rotation.y = Math.PI; g.add(face);
  const gun = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.7), gunMat);
  gun.position.set(0.32, 1.1, -0.4); g.add(gun);
  const hop = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), avatarMats[p.team]); hop.position.set(0.32, 1.26, -0.3); g.add(hop);
  g.add(nameSprite(p.name, p.team));
  const paint = new THREE.Group(); g.add(paint);
  scene.add(g);
  return { group: g, body, face, paint, pos: new THREE.Vector3(), target: new THREE.Vector3(), yaw: 0, tyaw: 0, alive: true, team: p.team, faceKey: p.face, name: p.name };
}
function dropAvatar(id) { const a = avatars.get(id); if (a) { scene.remove(a.group); avatars.delete(id); } }

// ---------------- first-person gun ----------------
const viewGun = new THREE.Group();
{
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.11, 0.42), gunMat); viewGun.add(body);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.4, 10), new THREE.MeshLambertMaterial({ color: 0x22252a }));
  barrel.rotation.x = Math.PI / 2; barrel.position.z = -0.38; viewGun.add(barrel);
  viewGun.hopper = new THREE.Mesh(new THREE.SphereGeometry(0.06, 14, 10), avatarMats[0]); viewGun.hopper.position.set(0, 0.1, 0.03); viewGun.add(viewGun.hopper);
  viewGun.position.set(0.2, -0.2, -0.42);
  viewGun.scale.setScalar(0.55);
  camera.add(viewGun);
}

// ---------------- balls ----------------
const ballGeo = new THREE.SphereGeometry(0.07, 10, 8);
const ballMats = TEAMS.map(t => new THREE.MeshBasicMaterial({ color: t.hex }));
const balls = [];
function spawnBall(owner, team, o, d, mine) {
  const m = new THREE.Mesh(ballGeo, ballMats[team]);
  m.position.set(o[0], o[1], o[2]); scene.add(m);
  balls.push({ m, owner, team, v: new THREE.Vector3(d[0], d[1], d[2]).multiplyScalar(BALL_SPEED), life: 2, mine });
}
function updateBalls(dt) {
  for (const b of balls) {
    const a = b.m.position.clone();
    b.v.y -= BALL_GRAV * dt;
    const c = a.clone().addScaledVector(b.v, dt);
    let hit = segWorld(a, c), hitPlayer = null;
    // players (teammates are see-through for paint)
    for (const [id, av] of avatars) {
      if (!av.alive || av.team === b.team || id === b.owner) continue;
      for (const part of [BODY, HEAD]) {
        const t = segSphere(a, c, { x: av.pos.x, y: av.pos.y + part.y, z: av.pos.z }, part.r);
        if (t !== null && (!hit || t < hit.t)) { hit = { t, n: null }; hitPlayer = { id, head: part === HEAD }; }
      }
    }
    if (b.owner !== net.myId && me.alive && me.team !== b.team) {
      for (const part of [BODY, HEAD]) {
        const t = segSphere(a, c, { x: me.pos.x, y: me.pos.y + part.y, z: me.pos.z }, part.r);
        if (t !== null && (!hit || t < hit.t)) { hit = { t, n: null }; hitPlayer = { id: net.myId, head: part === HEAD }; }
      }
    }
    b.life -= dt;
    if (hit) {
      const p = a.clone().lerp(c, hit.t);
      if (hitPlayer) {
        if (b.mine && hitPlayer.id !== net.myId) sendHost({ t: "hit", v: hitPlayer.id, head: hitPlayer.head, pt: [p.x, p.y, p.z] });
        burst(p, b.team);
      } else { addDecal(p, hit.n, b.team); burst(p, b.team); if (b.mine) sfx("thud"); }
      b.dead = true;
    } else b.m.position.copy(c);
    if (b.life <= 0) b.dead = true;
  }
  for (let i = balls.length - 1; i >= 0; i--) if (balls[i].dead) { scene.remove(balls[i].m); balls.splice(i, 1); }
}
const sparks = [];
const sparkGeo = new THREE.SphereGeometry(0.03, 6, 4);
function burst(p, team) {
  for (let i = 0; i < 10; i++) {
    const m = new THREE.Mesh(sparkGeo, ballMats[team]); m.position.copy(p); scene.add(m);
    sparks.push({ m, v: new THREE.Vector3(rand(-3, 3), rand(1, 4), rand(-3, 3)), life: rand(0.25, 0.5) });
  }
}
function updateSparks(dt) {
  for (const s of sparks) { s.v.y -= 15 * dt; s.m.position.addScaledVector(s.v, dt); s.life -= dt; }
  for (let i = sparks.length - 1; i >= 0; i--) if (sparks[i].life <= 0) { scene.remove(sparks[i].m); sparks.splice(i, 1); }
}

// ---------------- local player ----------------
const me = { pos: new THREE.Vector3(0, 0, 0), vel: new THREE.Vector3(), yaw: 0, pitch: 0, onGround: true, alive: true,
  team: 0, name: "Player", face: "a", ammo: HOPPER, reload: 0, fireCd: 0, deadUntil: 0, shieldUntil: 0, frozen: false };
const keys = {};
const TEST = { lock: false };
const isLocked = () => document.pointerLockElement === renderer.domElement || TEST.lock;
let mouseDown = false, recoil = 0;
function spawnPoint(team, slot) {
  const side = team === 0 ? -1 : 1;
  const x = ((slot % 5) - 2) * 3.2, z = side * (29 - Math.floor(slot / 5) * 1.5);
  return { x, z, yaw: team === 0 ? Math.PI : 0 };
}
function respawn() {
  const team = me.team, mates = roster.filter(p => p.team === team).map(p => p.id).sort();
  const sp = spawnPoint(team, Math.max(0, mates.indexOf(net.myId)));
  me.pos.set(sp.x, 0, sp.z); me.vel.set(0, 0, 0); me.yaw = sp.yaw; me.pitch = 0;
  me.alive = true; me.ammo = HOPPER; me.reload = 0; me.shieldUntil = performance.now() / 1000 + SHIELD_SECS;
  $("splatted").classList.add("hidden");
}
function updateMe(dt) {
  const now = performance.now() / 1000;
  if (!me.alive) {
    if (now >= me.deadUntil) { respawn(); sendHost({ t: "respawn" }); }
    return;
  }
  const locked = isLocked();
  let fx = 0, fz = 0;
  if (locked && !me.frozen) {
    if (keys.KeyW || keys.ArrowUp) fz -= 1;
    if (keys.KeyS || keys.ArrowDown) fz += 1;
    if (keys.KeyA || keys.ArrowLeft) fx -= 1;
    if (keys.KeyD || keys.ArrowRight) fx += 1;
  }
  const l = Math.hypot(fx, fz) || 1, sy = Math.sin(me.yaw), cy = Math.cos(me.yaw);
  const wx = (fx * cy + fz * sy) / l * SPEED, wz = (-fx * sy + fz * cy) / l * SPEED;
  const accel = me.onGround ? 14 : 4;
  me.vel.x += (wx - me.vel.x) * Math.min(1, accel * dt);
  me.vel.z += (wz - me.vel.z) * Math.min(1, accel * dt);
  if (locked && !me.frozen && keys.Space && me.onGround) { me.vel.y = JUMP; me.onGround = false; }
  me.vel.y -= GRAV * dt;
  me.pos.x += me.vel.x * dt; me.pos.z += me.vel.z * dt; me.pos.y += me.vel.y * dt;
  collide(me.pos);
  const g = groundAt(me.pos.x, me.pos.z, me.pos.y);
  if (me.pos.y <= g) { me.pos.y = g; me.vel.y = 0; me.onGround = true; } else me.onGround = false;

  // shooting
  me.fireCd -= dt;
  if (me.reload > 0) { me.reload -= dt; if (me.reload <= 0) { me.ammo = HOPPER; sfx("reload"); } }
  if (locked && mouseDown && me.fireCd <= 0 && me.reload <= 0 && !me.frozen) {
    if (me.ammo <= 0) startReload();
    else {
      me.fireCd = FIRE_GAP; me.ammo--; recoil = 1;
      const dir = new THREE.Vector3(0, 0, -1).applyEuler(camera.rotation);
      dir.x += rand(-0.012, 0.012); dir.y += rand(-0.012, 0.012); dir.normalize();
      const o = camera.position.clone().addScaledVector(dir, 0.45).add(new THREE.Vector3(0, -0.06, 0));
      spawnBall(net.myId, me.team, [o.x, o.y, o.z], [dir.x, dir.y, dir.z], true);
      sendHost({ t: "shot", o: [o.x, o.y, o.z].map(r3), d: [dir.x, dir.y, dir.z].map(r3) });
      sfx("shot");
      if (me.ammo === 0) startReload();
    }
  }
}
function startReload() { if (me.reload <= 0 && me.ammo < HOPPER && me.alive) { me.reload = RELOAD_SECS; sfx("reloadStart"); } }
const r3 = v => Math.round(v * 1000) / 1000;

// ---------------- input ----------------
addEventListener("keydown", e => {
  if (e.target.tagName === "INPUT") { if (e.key === "Enter" && e.target.id === "codeIn") joinRoom(); return; }
  keys[e.code] = true;
  if (e.code === "KeyR") startReload();
  if (e.code === "Tab") { e.preventDefault(); showBoard(true); }
  if (e.code === "Space") e.preventDefault();
});
addEventListener("keyup", e => { keys[e.code] = false; if (e.code === "Tab") showBoard(false); });
addEventListener("blur", () => { for (const k in keys) keys[k] = false; mouseDown = false; });
renderer.domElement.addEventListener("mousedown", e => { if (e.button === 0) mouseDown = true; });
addEventListener("mouseup", e => { if (e.button === 0) mouseDown = false; });
addEventListener("mousemove", e => {
  if (document.pointerLockElement !== renderer.domElement) return;
  me.yaw -= e.movementX * 0.0022; me.pitch = clamp(me.pitch - e.movementY * 0.0022, -1.45, 1.45);
});
function lockPointer() {
  audio();
  const p = renderer.domElement.requestPointerLock();
  if (p && p.catch) p.catch(() => {});
}
document.addEventListener("pointerlockchange", () => {
  const locked = document.pointerLockElement === renderer.domElement;
  if (!locked) { mouseDown = false; if (state.inGame) openPause(); }
  else $("pause").classList.add("hidden");
});
renderer.domElement.addEventListener("click", () => { if (state.inGame && document.pointerLockElement !== renderer.domElement) lockPointer(); });

// ---------------- networking ----------------
const net = { room: null, isHost: false, hostKey: null, myId: null, peers: new Map(), host: null, handled: new Set() };
const state = { inGame: false, round: "warmup", score: [0, 0], timeLeft: 0, timeAt: 0, countdownAt: 0 };
let roster = [];                       // [{id,name,team,face?,alive,splats,outs}]
const faces = new Map();               // id -> face (preset key or data URL)
const avatars = new Map();             // id -> avatar

async function api(method, body, query = "", headers = {}) {
  const res = await fetch(API + query, method === "GET" ? { cache: "no-store", headers } :
    { method, headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  let data = {}; try { data = await res.json(); } catch (e) {}
  if (!res.ok) throw new Error(data.error || (res.status === 404 ? "Game server not found." : "Network error " + res.status));
  return data;
}
function waitIce(pc) {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise(r => {
    const t = setTimeout(r, 3500);
    pc.addEventListener("icegatheringstatechange", () => { if (pc.iceGatheringState === "complete") { clearTimeout(t); r(); } });
  });
}
function chSend(ch, msg) { if (ch && ch.readyState === "open") { try { ch.send(typeof msg === "string" ? msg : JSON.stringify(msg)); } catch (e) {} } }

// --- joining player ---
async function connectToHost(room) {
  const pc = new RTCPeerConnection({ iceServers: ICE });
  const rel = pc.createDataChannel("rel", { ordered: true });
  const fast = pc.createDataChannel("fast", { ordered: false, maxRetransmits: 0 });
  await pc.setLocalDescription(await pc.createOffer());
  $("connMsg").textContent = "Gathering network info…";
  await waitIce(pc);
  const { player } = await api("POST", { action: "offer", room, sdp: pc.localDescription.sdp });
  net.myId = player;
  $("connMsg").textContent = "Waiting for the host to answer…";
  let answered = false;
  for (let i = 0; i < 30 && !answered; i++) {
    await sleep(1000);
    const d = await api("GET", null, `?room=${room}&answer=${player}`);
    if (d.answer) { await pc.setRemoteDescription({ type: "answer", sdp: d.answer }); answered = true; }
  }
  if (!answered) throw new Error("The host didn't answer. Are they still in the room with the game open?");
  $("connMsg").textContent = "Connecting directly to the host…";
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("Couldn't connect directly to the host. One of your networks may block direct connections — try a different Wi-Fi or a phone hotspot.")), 15000);
    rel.onopen = () => { clearTimeout(t); resolve(); };
  });
  const onMsg = e => onHostMsg(JSON.parse(e.data));
  rel.onmessage = onMsg; fast.onmessage = onMsg;
  pc.onconnectionstatechange = () => { if (pc.connectionState === "failed" || pc.connectionState === "closed") lostHost(); };
  rel.onclose = () => lostHost();
  net.host = { pc, rel, fast };
}
function lostHost() {
  if (!state.inGame || net.isHost) return;
  state.inGame = false;
  document.exitPointerLock?.();
  showMenu("Lost connection to the host.");
}

// --- host ---
let hostPollTimer = 0;
async function hostPoll() {
  if (!net.isHost || !net.room) return;
  try {
    const d = await api("GET", null, `?room=${net.room}&offers=1`, { "x-host-key": net.hostKey });
    for (const o of d.offers) if (!net.handled.has(o.pid)) { net.handled.add(o.pid); acceptOffer(o.pid, o.sdp).catch(() => net.handled.delete(o.pid)); }
  } catch (e) {}
  hostPollTimer = setTimeout(hostPoll, 2000);
}
async function acceptOffer(pid, sdp) {
  const pc = new RTCPeerConnection({ iceServers: ICE });
  const peer = { pc, id: pid, rel: null, fast: null, lastSeen: performance.now() };
  net.peers.set(pid, peer);
  pc.ondatachannel = e => {
    const ch = e.channel; peer[ch.label] = ch;
    ch.onmessage = ev => { peer.lastSeen = performance.now(); hostHandle(pid, JSON.parse(ev.data)); };
    if (ch.label === "rel") ch.onclose = () => hostDrop(pid);
  };
  pc.onconnectionstatechange = () => { if (pc.connectionState === "failed" || pc.connectionState === "closed") hostDrop(pid); };
  await pc.setRemoteDescription({ type: "offer", sdp });
  await pc.setLocalDescription(await pc.createAnswer());
  await waitIce(pc);
  await api("POST", { action: "answer", room: net.room, hostKey: net.hostKey, player: pid, sdp: pc.localDescription.sdp });
}
function hostDrop(pid) {
  const peer = net.peers.get(pid); if (!peer) return;
  net.peers.delete(pid); try { peer.pc.close(); } catch (e) {}
  const p = H.players.get(pid);
  if (p) { H.players.delete(pid); hostBroadcast({ t: "left", id: pid, name: p.name }); hostSendRoster(); }
}

// messages to the host (the host talks to itself directly)
function sendHost(msg, fast = false) {
  if (net.isHost) { hostHandle(net.myId, msg); return; }
  if (net.host) chSend(fast ? net.host.fast : net.host.rel, msg);
}
// host -> everyone (including itself)
function hostBroadcast(msg, fast = false, except = null) {
  const s = JSON.stringify(msg);
  for (const [pid, peer] of net.peers) if (pid !== except) chSend(fast ? peer.fast : peer.rel, s);
  if (except !== net.myId) onHostMsg(msg);
}
function hostSendTo(pid, msg) {
  if (pid === net.myId) { onHostMsg(msg); return; }
  const peer = net.peers.get(pid); if (peer) chSend(peer.rel, msg);
}

// ---------------- host game logic ----------------
const H = { players: new Map(), round: "warmup", endsAt: 0, startsAt: 0, score: [0, 0], snapTimer: 0 };
const nowS = () => performance.now() / 1000;
function hostRoster() {
  return [...H.players.values()].map(p => ({ id: p.id, name: p.name, team: p.team, alive: p.alive, splats: p.splats, outs: p.outs }));
}
function hostSendRoster() { hostBroadcast({ t: "roster", players: hostRoster(), round: H.round, score: H.score }); }
function hostHandle(pid, m) {
  const p = H.players.get(pid);
  if (m.t === "hello") {
    if (H.players.size >= 12 && !p) return;
    const counts = [0, 0]; for (const q of H.players.values()) counts[q.team]++;
    const name = String(m.name || "Player").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 16) || "Player";
    const face = typeof m.face === "string" && m.face.length < 120000 ? m.face : "none";
    const np = { id: pid, name, team: counts[0] <= counts[1] ? 0 : 1, face, alive: true, splats: 0, outs: 0,
      x: 0, y: 0, z: 0, yaw: 0, pitch: 0, shieldUntil: nowS() + SHIELD_SECS };
    H.players.set(pid, np);
    hostSendTo(pid, { t: "welcome", id: pid, team: np.team, round: H.round, score: H.score,
      timeLeft: H.round === "live" ? H.endsAt - nowS() : 0 });
    for (const q of H.players.values()) if (q.id !== pid) hostSendTo(pid, { t: "face", id: q.id, face: q.face });
    hostBroadcast({ t: "face", id: pid, face }, false, pid);
    hostSendTo(pid, { t: "face", id: pid, face });
    hostSendRoster();
    hostBroadcast({ t: "joined", name });
    return;
  }
  if (!p) return;
  switch (m.t) {
    case "st":
      if (Array.isArray(m.p) && m.p.length === 3 && m.p.every(Number.isFinite)) {
        p.x = clamp(m.p[0], -FX, FX); p.y = clamp(m.p[1], 0, 6); p.z = clamp(m.p[2], -FZ, FZ);
        p.yaw = Number(m.yaw) || 0; p.pitch = Number(m.pitch) || 0;
      }
      break;
    case "shot":
      if (p.alive && Array.isArray(m.o) && Array.isArray(m.d)) hostBroadcast({ t: "shot", id: pid, team: p.team, o: m.o, d: m.d }, false, pid);
      break;
    case "hit": {
      const v = H.players.get(m.v);
      if (!v || !p.alive || !v.alive || v.team === p.team || nowS() < v.shieldUntil) break;
      if (H.round === "countdown" || H.round === "over") break;
      v.alive = false; v.shieldUntil = nowS() + RESPAWN_SECS + SHIELD_SECS;
      if (H.round === "live") { p.splats++; v.outs++; H.score[p.team]++; }
      hostBroadcast({ t: "splat", s: pid, v: v.id, head: !!m.head, pt: Array.isArray(m.pt) ? m.pt : null, score: H.score });
      hostSendRoster();
      break;
    }
    case "respawn":
      if (!p.alive) { p.alive = true; p.shieldUntil = nowS() + SHIELD_SECS; hostSendRoster(); }
      break;
    case "team":
      if (H.round !== "live" && H.round !== "countdown") { p.team = 1 - p.team; p.alive = true; hostSendTo(pid, { t: "teamset", team: p.team }); hostSendRoster(); }
      break;
    case "start":
      if (pid === net.myId && H.round !== "live" && H.round !== "countdown") hostStartRound();
      break;
  }
}
function hostStartRound() {
  H.round = "countdown"; H.startsAt = nowS() + COUNTDOWN; H.score = [0, 0];
  for (const p of H.players.values()) { p.splats = 0; p.outs = 0; p.alive = true; p.shieldUntil = H.startsAt + SHIELD_SECS; }
  hostBroadcast({ t: "round", state: "countdown", in: COUNTDOWN });
  hostSendRoster();
}
function hostTick() {
  if (!net.isHost) return;
  const t = nowS();
  if (H.round === "countdown" && t >= H.startsAt) {
    H.round = "live"; H.endsAt = t + ROUND_SECS;
    hostBroadcast({ t: "round", state: "live", timeLeft: ROUND_SECS });
  } else if (H.round === "live" && t >= H.endsAt) {
    H.round = "over";
    hostBroadcast({ t: "round", state: "over", score: H.score, players: hostRoster() });
    hostSendRoster();
  }
  const ps = [...H.players.values()].map(p => [p.id, r3(p.x), r3(p.y), r3(p.z), r3(p.yaw), r3(p.pitch), p.alive ? 1 : 0]);
  hostBroadcast({ t: "snap", ps, tl: H.round === "live" ? Math.max(0, H.endsAt - t) : 0, sc: H.score, rs: H.round }, true);
  // drop peers that went silent
  for (const [pid, peer] of net.peers) if (performance.now() - peer.lastSeen > 10000) hostDrop(pid);
}

// ---------------- client: messages from the host ----------------
function onHostMsg(m) {
  switch (m.t) {
    case "welcome":
      me.team = m.team; state.round = m.round; state.score = m.score;
      state.timeLeft = m.timeLeft; state.timeAt = nowS();
      state.inGame = true;
      respawn();
      if (m.round === "countdown" || m.round === "over") me.frozen = m.round === "countdown";
      enterGameUI();
      break;
    case "face":
      faces.set(m.id, m.face);
      { const a = avatars.get(m.id), p = roster.find(q => q.id === m.id);
        if (a && a.faceKey !== m.face) { dropAvatar(m.id); if (p) { const na = makeAvatar({ ...p, face: m.face }); na.pos.copy(a.pos); na.target.copy(a.target); avatars.set(m.id, na); } } }
      if (m.id === net.myId) { const u = faceUrl(m.face); $("meFace").src = u || ""; $("meFace").classList.toggle("hidden", !u); }
      break;
    case "roster": {
      roster = m.players; state.round = m.round; state.score = m.score;
      const mine = roster.find(p => p.id === net.myId);
      if (mine && mine.team !== me.team) { me.team = mine.team; respawn(); }
      for (const p of roster) {
        if (p.id === net.myId) continue;
        let a = avatars.get(p.id);
        if (a && (a.team !== p.team)) { dropAvatar(p.id); a = null; }
        if (!a) { a = makeAvatar({ ...p, face: faces.get(p.id) || "none" }); avatars.set(p.id, a); }
        setAvatarAlive(a, p.alive);
      }
      for (const id of [...avatars.keys()]) if (!roster.find(p => p.id === id)) dropAvatar(id);
      refreshTeamsUI(); updateHUD();
      break;
    }
    case "teamset": me.team = m.team; respawn(); break;
    case "snap":
      state.timeLeft = m.tl; state.timeAt = nowS(); state.score = m.sc;
      if (m.rs !== state.round && m.rs) state.round = m.rs;
      for (const [id, x, y, z, yaw, pitch, alive] of m.ps) {
        if (id === net.myId) continue;
        const a = avatars.get(id); if (!a) continue;
        if (a.pos.lengthSq() === 0) a.pos.set(x, y, z);
        a.target.set(x, y, z); a.tyaw = yaw;
        setAvatarAlive(a, !!alive);
      }
      break;
    case "shot": spawnBall(m.id, m.team, m.o, m.d, false); sfx("shotFar", m.o); break;
    case "splat": onSplat(m); break;
    case "round":
      state.round = m.state;
      if (m.state === "countdown") {
        clearDecals(); respawn(); me.frozen = true; state.countdownAt = nowS() + m.in;
        for (const a of avatars.values()) a.paint.clear();
        $("board").classList.add("hidden"); delete $("board").dataset.results;
      } else if (m.state === "live") {
        me.frozen = false; state.timeLeft = m.timeLeft; state.timeAt = nowS();
        flashBig("GO!", "#ffd400", 700); sfx("go");
      } else if (m.state === "over") {
        me.frozen = false; state.score = m.score; roster = m.players;
        showResults();
      }
      updateHUD(); refreshTeamsUI();
      break;
    case "joined": feed(`${esc(m.name)} joined`); break;
    case "left": feed(`${esc(m.name)} left`); dropAvatar(m.id); break;
  }
}
function setAvatarAlive(a, alive) {
  if (a.alive === alive) return;
  a.alive = alive;
  a.group.rotation.z = alive ? 0 : Math.PI / 2 * 0.95;
  if (alive) a.paint.clear();
}
function onSplat(m) {
  const s = roster.find(p => p.id === m.s), v = roster.find(p => p.id === m.v);
  const sn = s ? s.name : "?", vn = v ? v.name : "?", st = s ? s.team : 0, vt = v ? v.team : 1;
  feed(`<span style="color:${TEAMS[st].css}">${esc(sn)}</span> ${m.head ? "🎯" : "💥"} <span style="color:${TEAMS[vt].css}">${esc(vn)}</span>`);
  state.score = m.score;
  if (m.s === net.myId) { hitMarker(); sfx("hitConfirm"); }
  if (m.v === net.myId) {
    me.alive = false; me.deadUntil = nowS() + RESPAWN_SECS; mouseDown = false;
    const sp = $("splatted");
    sp.innerHTML = `SPLATTED!<small>by ${esc(sn)}${m.head ? " — right in the face" : ""}</small>`;
    sp.style.background = `radial-gradient(circle at 50% 45%, ${TEAMS[st].css}cc 0 22%, ${TEAMS[st].css}55 35%, transparent 70%)`;
    sp.classList.remove("hidden");
    sfx("splatted");
  } else {
    const a = avatars.get(m.v);
    if (a && m.pt) {
      const local = a.group.worldToLocal(new THREE.Vector3(...m.pt));
      const n = new THREE.Vector3(local.x, 0, local.z).normalize();
      addDecal(local, [n.x || 0, 0, n.z || 1], st, 0.7, a.paint);
      setAvatarAlive(a, false);
    }
  }
  updateHUD();
}

// ---------------- HUD ----------------
let feedItems = [];
function feed(html) {
  feedItems.push({ html, at: nowS() });
  feedItems = feedItems.slice(-5);
  renderFeed();
}
function renderFeed() { $("feed").innerHTML = feedItems.filter(f => nowS() - f.at < 6).map(f => `<div>${f.html}</div>`).join(""); }
let hmTimer = 0;
function hitMarker() { $("hitmark").style.transition = "none"; $("hitmark").style.opacity = 1; clearTimeout(hmTimer); hmTimer = setTimeout(() => { $("hitmark").style.transition = "opacity .25s"; $("hitmark").style.opacity = 0; }, 120); }
let bigTimer = 0;
function flashBig(text, color, ms) { const b = $("big"); b.textContent = text; b.style.color = color; clearTimeout(bigTimer); if (ms) bigTimer = setTimeout(() => { b.textContent = ""; }, ms); }
function fmtTime(s) { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }
function updateHUD() {
  $("scR").textContent = state.score[0]; $("scB").textContent = state.score[1];
  $("ammoN").textContent = me.reload > 0 ? "…" : me.ammo;
  $("meName").innerHTML = `<span style="color:${TEAMS[me.team].css}">${esc(me.name)}</span>`;
  viewGun.hopper.material = avatarMats[me.team];
  let status = "";
  if (state.round === "warmup") status = net.isHost ? "Warm-up · press Esc and start the round when everyone's in" : "Warm-up · waiting for the host to start the round";
  else if (state.round === "over") status = net.isHost ? "Round over · press Esc to start another" : "Round over · waiting for the host";
  else if (me.alive && nowS() < me.shieldUntil) status = "Spawn shield";
  $("status").textContent = status; $("status").classList.toggle("hidden", !status);
}
function hudTick() {
  if (state.round === "live") $("timer").textContent = fmtTime(state.timeLeft - (nowS() - state.timeAt));
  else if (state.round === "countdown") {
    const n = Math.ceil(state.countdownAt - nowS());
    $("timer").textContent = "2:00"; flashBig(n > 0 ? String(n) : "", TEAMS[me.team].css, 0);
  } else $("timer").textContent = state.round === "over" ? "FINAL" : "WARM-UP";
  if (!me.alive) { const s = $("splatted").querySelector("small"); if (s && !s.dataset.base) s.dataset.base = s.textContent; if (s) s.textContent = `${s.dataset.base} · back in ${Math.ceil(me.deadUntil - nowS())}`; }
  renderFeed(); updateHUD();
}
function teamsHTML(withStats) {
  return [0, 1].map(t => {
    const ps = roster.filter(p => p.team === t).sort((a, b) => b.splats - a.splats);
    return `<div class="team t${t}"><h3><span style="color:${TEAMS[t].css}">${TEAMS[t].name}</span><span>${withStats ? state.score[t] : ps.length + " player" + (ps.length === 1 ? "" : "s")}</span></h3><ul>` +
      ps.map(p => `<li class="${p.id === net.myId ? "me" : ""}">${esc(p.name)}${withStats ? `<span class="s">${p.splats} splats · ${p.outs} outs</span>` : ""}</li>`).join("") +
      (ps.length ? "" : `<li class="s">—</li>`) + `</ul></div>`;
  }).join("");
}
function showBoard(on) {
  if (!state.inGame) return;
  const b = $("board");
  if (on) { b.innerHTML = `<h2>Scoreboard</h2><div class="teams">${teamsHTML(true)}</div>`; b.classList.remove("hidden"); }
  else if (state.round !== "over" || !b.dataset.results) b.classList.add("hidden");
}
function showResults() {
  const [r, bl] = state.score;
  const head = r === bl ? "It's a tie!" : `<span style="color:${TEAMS[r > bl ? 0 : 1].css}">${TEAMS[r > bl ? 0 : 1].name} team wins!</span>`;
  const myWin = r !== bl && (r > bl ? 0 : 1) === me.team;
  const b = $("board");
  b.innerHTML = `<h2>${head}</h2><p class="center">${r} – ${bl}${r === bl ? "" : myWin ? " · nice work 🏆" : ""}</p><div class="teams">${teamsHTML(true)}</div>` +
    `<p class="center small">${net.isHost ? "Press Esc → Start 2-min round to play again." : "Waiting for the host to start the next round."}</p>`;
  b.dataset.results = "1";
  b.classList.remove("hidden");
  sfx("end");
}
function refreshTeamsUI() {
  $("pauseTeams").innerHTML = teamsHTML(state.round !== "warmup");
  const canStart = net.isHost && state.round !== "live" && state.round !== "countdown";
  $("startBtn").classList.toggle("hidden", !canStart);
  $("teamBtn").disabled = state.round === "live" || state.round === "countdown";
  $("pauseNote").textContent = net.isHost
    ? (state.round === "live" ? "Round in progress." : "You're the host. Keep this tab open — the game runs through your browser.")
    : (state.round === "live" ? "Round in progress." : "Waiting for the host to start a 2-minute round. Warm up in the meantime!");
}

// ---------------- UI flow ----------------
let chosenFace = store("fpsFace") || "a", uploadedFace = null;
try { uploadedFace = store("fpsUpload"); } catch (e) {}
if (uploadedFace) { $("upImg").src = uploadedFace; $("upImg").classList.remove("hidden"); $("upPh").classList.add("hidden"); }
if (chosenFace === "upload" && !uploadedFace) chosenFace = "a";
function selectFace(k) { chosenFace = k; store("fpsFace", k); document.querySelectorAll(".face-opt").forEach(b => b.classList.toggle("sel", b.dataset.face === k)); }
selectFace(chosenFace);
document.querySelectorAll(".face-opt").forEach(b => b.addEventListener("click", () => {
  if (b.dataset.face === "upload") $("fileIn").click(); else selectFace(b.dataset.face);
}));
$("fileIn").addEventListener("change", async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    uploadedFace = await photoToFace(f); store("fpsUpload", uploadedFace);
    $("upImg").src = uploadedFace; $("upImg").classList.remove("hidden"); $("upPh").classList.add("hidden");
    selectFace("upload");
  } catch (err) { $("menuErr").textContent = "Couldn't read that photo."; }
});
$("nameIn").value = store("fpsName") || "";
$("codeIn").addEventListener("input", e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, ""); });
function myFace() { return chosenFace === "upload" ? uploadedFace : chosenFace; }
function myNameVal() { const n = $("nameIn").value.trim() || "Player"; store("fpsName", n); return n; }

function showMenu(err) {
  for (const id of ["connecting", "pause"]) $(id).classList.add("hidden");
  $("hud").classList.add("hidden");
  $("menu").classList.remove("hidden");
  $("menuErr").textContent = err || "";
}
function enterGameUI() {
  for (const id of ["menu", "connecting"]) $(id).classList.add("hidden");
  $("hud").classList.remove("hidden");
  $("roomCode").textContent = net.room;
  $("shareLink").value = location.origin + location.pathname + "?room=" + net.room;
  history.replaceState(null, "", "?room=" + net.room);
  refreshTeamsUI(); updateHUD();
  openPause();
}
function openPause() { refreshTeamsUI(); $("pauseErr").textContent = ""; $("pause").classList.remove("hidden"); }

async function createRoom() {
  audio(); $("menuErr").textContent = "";
  me.name = myNameVal(); me.face = myFace();
  try {
    const d = await api("POST", { action: "create" });
    Object.assign(net, { room: d.room, isHost: true, hostKey: d.hostKey, myId: d.player });
    store("fpsHost", JSON.stringify({ room: d.room, hostKey: d.hostKey }));
    hostHandle(net.myId, { t: "hello", name: me.name, face: me.face });
    hostPoll();
  } catch (e) { $("menuErr").textContent = e.message; }
}
async function joinRoom() {
  audio(); $("menuErr").textContent = "";
  const code = $("codeIn").value.trim().toUpperCase();
  if (!/^[A-Z]{4}$/.test(code)) { $("menuErr").textContent = "Room codes are 4 letters."; return; }
  me.name = myNameVal(); me.face = myFace();
  $("menu").classList.add("hidden"); $("connecting").classList.remove("hidden");
  $("connErr").textContent = ""; $("connBack").classList.add("hidden"); $("connMsg").textContent = "Finding the room…";
  try {
    await api("GET", null, "?room=" + code);
    net.room = code; net.isHost = false;
    await connectToHost(code);
    $("connMsg").textContent = "Connected! Loading…";
    sendHost({ t: "hello", name: me.name, face: me.face });
  } catch (e) {
    $("connErr").textContent = e.message; $("connBack").classList.remove("hidden");
  }
}
$("createBtn").onclick = createRoom;
$("joinBtn").onclick = joinRoom;
$("connBack").onclick = () => { net.host?.pc.close(); net.host = null; showMenu(); };
$("playBtn").onclick = lockPointer;
$("startBtn").onclick = () => { sendHost({ t: "start" }); lockPointer(); };
$("teamBtn").onclick = () => sendHost({ t: "team" });
$("leaveBtn").onclick = () => location.href = location.pathname;
$("copyBtn").onclick = async () => {
  try { await navigator.clipboard.writeText($("shareLink").value); $("copyBtn").textContent = "Copied!"; } catch (e) { $("shareLink").select(); }
  setTimeout(() => { $("copyBtn").textContent = "Copy link"; }, 1500);
};
{
  const q = (new URLSearchParams(location.search).get("room") || "").toUpperCase();
  if (q) { $("codeIn").value = q; }
}
addEventListener("beforeunload", e => { if (net.isHost && net.peers.size) { e.preventDefault(); e.returnValue = ""; } });

// ---------------- audio ----------------
let AC = null;
function audio() { try { if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === "suspended") AC.resume(); } catch (e) {} }
function noise(dur) {
  const b = AC.createBuffer(1, Math.ceil(AC.sampleRate * dur), AC.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = AC.createBufferSource(); s.buffer = b; return s;
}
function env(node, t0, peak, dur) {
  const g = AC.createGain(); g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  node.connect(g); g.connect(AC.destination);
}
function tone(type, f, t, peak, dur) { const o = AC.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); env(o, t, peak, dur); o.start(t); o.stop(t + dur + 0.05); return o; }
function sfx(kind, at) {
  if (!AC) return;
  const t = AC.currentTime;
  if (kind === "shot" || kind === "shotFar") {
    let vol = 0.4;
    if (at) { const d = Math.hypot(at[0] - me.pos.x, at[2] - me.pos.z); vol = 0.35 / (1 + d / 6); }
    const n = noise(0.1), f = AC.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = 1700; n.connect(f); env(f, t, vol, 0.08); n.start(t);
    const o = AC.createOscillator(); o.frequency.setValueAtTime(170, t); o.frequency.exponentialRampToValueAtTime(60, t + 0.07); env(o, t, vol * 0.7, 0.08); o.start(t); o.stop(t + 0.1);
  } else if (kind === "thud") {
    const n = noise(0.15), f = AC.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 600; n.connect(f); env(f, t, 0.12, 0.12); n.start(t);
  } else if (kind === "hitConfirm") { tone("triangle", 880, t, 0.25, 0.12); tone("triangle", 1320, t + 0.08, 0.2, 0.18); }
  else if (kind === "splatted") {
    const n = noise(0.4), f = AC.createBiquadFilter(); f.type = "lowpass"; f.frequency.setValueAtTime(1500, t); f.frequency.exponentialRampToValueAtTime(150, t + 0.35);
    n.connect(f); env(f, t, 0.7, 0.35); n.start(t); tone("sawtooth", 200, t + 0.05, 0.12, 0.4).frequency.exponentialRampToValueAtTime(70, t + 0.45);
  } else if (kind === "reloadStart") tone("square", 220, t, 0.05, 0.05);
  else if (kind === "reload") { tone("square", 330, t, 0.05, 0.05); tone("square", 440, t + 0.07, 0.05, 0.05); }
  else if (kind === "go") { tone("square", 660, t, 0.08, 0.15); tone("square", 990, t + 0.15, 0.08, 0.3); }
  else if (kind === "end") { tone("triangle", 523, t, 0.15, 0.2); tone("triangle", 659, t + 0.2, 0.15, 0.2); tone("triangle", 784, t + 0.4, 0.15, 0.4); }
}

// ---------------- main loop ----------------
let last = performance.now(), sendAcc = 0, hudAcc = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (state.inGame) {
    updateMe(dt);
    // remote avatars glide toward their latest reported position
    for (const a of avatars.values()) {
      a.pos.lerp(a.target, Math.min(1, dt * 14));
      let dy = a.tyaw - a.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); a.yaw += dy * Math.min(1, dt * 14);
      a.group.position.copy(a.pos); a.group.rotation.y = a.yaw;
      if (!a.alive) a.group.position.y += 0.45;
    }
    updateBalls(dt); updateSparks(dt);
    recoil = Math.max(0, recoil - dt * 8);
    camera.position.set(me.pos.x, me.pos.y + (me.alive ? EYE : 0.5), me.pos.z);
    camera.rotation.set(me.pitch + recoil * 0.02, me.yaw, me.alive ? 0 : 0.4);
    viewGun.position.set(0.17, -0.15, -0.36 + recoil * 0.03);
    viewGun.visible = me.alive;
    sendAcc += dt;
    if (sendAcc >= 1 / SNAP_HZ) {
      sendAcc = 0;
      sendHost({ t: "st", p: [r3(me.pos.x), r3(me.pos.y), r3(me.pos.z)], yaw: r3(me.yaw), pitch: r3(me.pitch) }, true);
    }
    hudAcc += dt; if (hudAcc > 0.1) { hudAcc = 0; hudTick(); }
  } else {
    // menu: slow fly-around of the arena
    const t = now / 1000 * 0.08;
    camera.position.set(Math.sin(t) * 26, 9, Math.cos(t) * 34);
    camera.lookAt(0, 0, 0);
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
// host ticks on a timer so the round keeps running even if the host's tab drops frames
setInterval(() => { if (net.isHost && state.inGame) hostTick(); }, 1000 / SNAP_HZ);

window.__fps = { me, net, state, avatars, H, roster: () => roster, sendHost, OBST, TEST, keys, camera, setMouse: v => { mouseDown = v; } };
