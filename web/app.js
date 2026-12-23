"use strict";
/* Bản đồ loại trừ: bầu trời nhìn từ một điểm trên Trái Đất (mặc định Hà Nội), chấm mọi thiên thể đã khảo sát
   nhưng KHÔNG đạt tiêu chí "hành tinh đá trong vùng có thể sống quanh sao song sinh Mặt Trời".
   Phép chiếu nổi (stereographic) quanh hướng nhìn; tọa độ J2000 → tuế sai tới ngày quan sát → độ cao / phương vị. */

const DEG = Math.PI / 180;
const $ = (id) => document.getElementById(id);
const nf = (x, d = 2) => (x == null || Number.isNaN(x)) ? "–" : Number(x).toLocaleString("vi-VN", { maximumFractionDigits: d });

// ------------------------------------------------------------------ trạng thái
const state = {
  lat: 21.0285, lon: 105.8542, tz: 7,
  time: Date.UTC(2026, 11, 23, 12, 0, 0),  // 19:00 giờ Hà Nội
  speed: 0,
  az: 0, alt: 90, fov: 198,                 // nhìn thiên đỉnh, quay mặt về Bắc (Bắc ở dưới, Đông bên phải)
  selected: null,
  dirty: true,
};

const LAYERS = [
  { id: "nss", label: "Gaia DR3+DR4: sao KHÔNG đơn (sao đôi, gia tốc, hệ nhiều sao)", color: "#4d74b0", on: true },
  { id: "vari", label: "Gaia: sao CÓ THỂ biến quang (DR4 mật độ khi nhìn rộng; DR3 từng sao khi phóng to)", color: "#e0943a", on: true },
  { id: "vsx", label: "Sao biến quang ĐÃ XÁC NHẬN (AAVSO VSX; từng sao khi phóng to)", color: "#ff4f9a", on: true },
  { id: "gcvs", label: "Sao biến quang có tên (GCVS: Mira, Algol, δ Cep…)", color: "#ff9cc9", size: 1.4, on: true },
  { id: "untracked_faint", label: "Chưa được theo dõi nhưng mờ / không chắc (thiếu màu, RUWE cao, sao lùn trắng, G ≥ 12)", color: "#2f6b48", size: 1.5, on: false },
  { id: "untracked", label: "CHƯA được theo dõi: sao tin được, đủ sáng (≤ 50 pc, G < 12)", color: "#4fd17f", size: 3, on: true },
  { id: "gaia_dr3", label: "Gaia DR3: đồng hành ≥ 3 M_Jup / transit sâu", color: "#6fa8ff", size: 1.6, on: true },
  { id: "gaia_dr4", label: "Gaia DR4: ứng viên khí khổng lồ / sao lùn nâu", color: "#c9a0ff", size: 1.6, on: true },
  { id: "toi_fp", label: "TESS TOI: dương tính giả", color: "#8a7346", size: 1.6, on: true },
  { id: "koi_fp", label: "Kepler KOI: dương tính giả", color: "#8a7346", size: 1.6, on: true },
  { id: "toi", label: "TESS TOI: ứng viên không đạt", color: "#e0c87a", size: 1.9, on: true },
  { id: "koi", label: "Kepler KOI: ứng viên không đạt", color: "#e0c87a", size: 1.9, on: true },
  { id: "nasa_no_hz", label: "NASA: không có hành tinh trong vùng sống", color: "#9aa0aa", size: 2.2, on: true },
  { id: "nasa_giant_hz", label: "NASA: hành tinh vùng sống là khí / mini-Neptune", color: "#ff9f40", size: 3.4, on: true },
  { id: "nasa_rock_hz", label: "NASA: hành tinh đá vùng sống, sao không giống Mặt Trời", color: "#ff4d6d", size: 4.6, on: true },
  { id: "untracked_sun", label: "Sao giống Mặt Trời CHƯA được theo dõi (≤ 50 pc)", color: "#7dff8a", size: 5, on: true },
  { id: "seti", label: "Hoài nghi SETI (Breakthrough Listen)", color: "#33e0ff", ring: true, size: 5, on: true },
  { id: "refuted", label: "Hành tinh từng công bố rồi bị bác / còn treo", color: "#ffffff", cross: true, size: 6, on: true },
  { id: "updates", label: "Mới cập nhật (quét hằng ngày: hành tinh, TOI mới / đổi phân loại)", color: "#ff7df0", size: 7, on: true },
];
const LAYER = Object.fromEntries(LAYERS.map((l) => [l.id, l]));
const DISPLAY = [
  ["ground", "Mặt đất (ẩn vật dưới chân trời)", true], ["stars", "Sao sáng (tới cấp 6)", true],
  ["conLines", "Đường chòm sao", true], ["conNames", "Tên chòm sao", true], ["milky", "Ngân Hà", true],
  ["labels", "Tên vật thể khi phóng to", true], ["gridAltAz", "Lưới độ cao – phương vị", false], ["gridEq", "Lưới xích đạo", false],
];
const show = Object.fromEntries(DISPLAY.map(([k, , v]) => [k, v]));
const REPO = ["Kepler-6", "Kepler-10", "Kepler-186", "Kepler-452", "Kepler-1625", "Kepler-1708"];
const GOTO = [["Trường Kepler", 290.7, 44.5, 14], ["Kepler-452", null, null, 1], ["KOI-7711.01", null, null, 1], ["TRAPPIST-1", null, null, 1],
              ["K2-18", null, null, 1], ["Proxima Cen", null, null, 2]];

// ------------------------------------------------------------------ dữ liệu
const data = {};          // json gốc theo nguồn
const objs = {};          // theo lớp: { idx: [hàng], v: Float64Array(3n) }
let sky = null;
let searchIndex = [];

function unit(ra, dec) {
  const a = ra * DEG, d = dec * DEG, c = Math.cos(d);
  return [c * Math.cos(a), c * Math.sin(a), Math.sin(d)];
}

function pack(list) {  // list: [[ra, dec, ref], ...] → vector array
  const v = new Float64Array(list.length * 3);
  list.forEach(([ra, dec], i) => { const u = unit(ra, dec); v[3 * i] = u[0]; v[3 * i + 1] = u[1]; v[3 * i + 2] = u[2]; });
  return { v, ref: list.map((x) => x[2]), n: list.length };
}

async function loadJSON(name) {
  const r = await fetch(`data/${name}`);
  if (!r.ok) throw new Error(name);
  return r.json();
}

function col(src, name) { return data[src].cols.indexOf(name); }

async function loadAll() {
  const names = ["sky", "nasa", "koi", "toi", "gaia_dr4", "gaia_dr3", "seti", "refuted", "untracked", "meta", "updates", "news", "paper_summaries", "confirmed", "gcvs"];
  const res = await Promise.all(names.map((n) => loadJSON(n + ".json").catch(() => null)));
  names.forEach((n, i) => { data[n] = res[i]; });
  // lớp "Mới cập nhật" dựng từ lần quét gần nhất (scripts/09_daily_scan.py)
  const L = data.updates && data.updates.latest, urows = [];
  if (L) {
    L.new_planets.forEach((p) => urows.push([p.name, p.ra, p.dec, "Hành tinh mới (NASA)", `quanh ${p.host}; ${p.method}${p.year ? ", " + p.year : ""}; R = ${p.rade ?? "?"} R⊕, P = ${p.period_d ?? "?"} ngày`, `https://exoplanetarchive.ipac.caltech.edu/overview/${encodeURIComponent(p.host)}`]));
    L.toi_new.forEach((t) => urows.push([t.name, t.ra, t.dec, "TOI mới", `TIC ${t.tic}; R = ${t.rade ?? "?"} R⊕, P = ${t.period_d ?? "?"} ngày`, `https://exofop.ipac.caltech.edu/tess/target.php?id=${t.tic}`]));
    L.toi_changed.forEach((t) => urows.push([t.name, t.ra, t.dec, "TOI đổi phân loại", t.note, `https://exofop.ipac.caltech.edu/tess/target.php?id=${t.tic}`]));
  }
  data.upd = { cols: ["name", "ra", "dec", "kind", "text", "url"], rows: urows };
  sky = data.sky;
  sky.starV = pack(sky.stars.map((s, i) => [s[0], s[1], i]));
  const buckets = Object.fromEntries(LAYERS.map((l) => [l.id, []]));
  const add = (layer, src, row, i) => buckets[layer].push([row[col(src, "ra")], row[col(src, "dec")], { src, i }]);
  data.nasa.rows.forEach((r, i) => add({ no_hz: "nasa_no_hz", giant_hz: "nasa_giant_hz", rock_hz: "nasa_rock_hz" }[r[3]], "nasa", r, i));
  data.koi.rows.forEach((r, i) => r[3] != null && add(r[col("koi", "fp")] ? "koi_fp" : "koi", "koi", r, i));
  data.toi.rows.forEach((r, i) => r[2] != null && add(r[col("toi", "fp")] ? "toi_fp" : "toi", "toi", r, i));
  data.gaia_dr4.rows.forEach((r, i) => add("gaia_dr4", "gaia_dr4", r, i));
  data.gaia_dr3.rows.forEach((r, i) => add("gaia_dr3", "gaia_dr3", r, i));
  data.seti.rows.forEach((r, i) => add("seti", "seti", r, i));
  data.refuted.rows.forEach((r, i) => add("refuted", "refuted", r, i));
  if (data.untracked) data.untracked.rows.forEach((r, i) => add(r[col("untracked", "sunlike")] ? "untracked_sun"
    : r[col("untracked", "flaws")] ? "untracked_faint" : "untracked", "untracked", r, i));
  data.upd.rows.forEach((r, i) => add("updates", "upd", r, i));
  if (data.gcvs) data.gcvs.rows.forEach((r, i) => r[1] != null && add("gcvs", "gcvs", r, i));
  for (const l of LAYERS) if (!TILESETS[l.id]) { objs[l.id] = pack(buckets[l.id]); l.count = objs[l.id].n; }
  await Promise.all(Object.keys(TILESETS).map(loadTileset));  // sao không đơn, sao có thể biến quang
  buildSearch();
}

// ------------------------------------------------------------------ thiên văn
function jd(ms) { return ms / 86400000 + 2440587.5; }

function mul(A, B) {
  const C = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) C[3 * i + j] += A[3 * i + k] * B[3 * k + j];
  return C;
}
const R3 = (a) => [Math.cos(a), Math.sin(a), 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 1];
const R2 = (a) => [Math.cos(a), 0, -Math.sin(a), 0, 1, 0, Math.sin(a), 0, Math.cos(a)];

/** Ma trận J2000 → hệ chân trời (Bắc, Đông, Thiên đỉnh) tại vị trí và thời điểm hiện tại. */
function horizonMatrix() {
  const J = jd(state.time), T = (J - 2451545) / 36525, as = DEG / 3600;
  const zeta = (2306.2181 * T + 0.30188 * T * T + 0.017998 * T ** 3) * as;
  const z = (2306.2181 * T + 1.09468 * T * T + 0.018203 * T ** 3) * as;
  const th = (2004.3109 * T - 0.42665 * T * T - 0.041833 * T ** 3) * as;
  const P = mul(R3(-z), mul(R2(th), R3(-zeta)));                       // tuế sai IAU 1976
  const gmst = (280.46061837 + 360.98564736629 * (J - 2451545)) % 360;
  const lst = ((gmst + state.lon) % 360 + 360) % 360;
  state.lst = lst;
  const H = R3(lst * DEG);                                              // → hệ góc giờ
  const f = state.lat * DEG, sf = Math.sin(f), cf = Math.cos(f);
  const N = [-sf, 0, cf, 0, 1, 0, cf, 0, sf];                           // → Bắc, Đông, Thiên đỉnh
  return mul(N, mul(H, P));
}

function cameraBasis() {
  const a = state.alt * DEG, z = state.az * DEG;
  const f = [Math.cos(a) * Math.cos(z), Math.cos(a) * Math.sin(z), Math.sin(a)];
  const r = [-Math.sin(z), Math.cos(z), 0];
  const s = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];
  return { f, r, s };
}

// ------------------------------------------------------------------ vẽ
const canvas = $("sky"), ctx = canvas.getContext("2d");
let W = 0, H = 0, DPR = 1, K = 1, CX = 0, CY = 0;
let M = null, CAM = null, T = null;   // T: J2000 → camera (r, s, f); M: J2000 → chân trời
let picks = [];

function resize() {
  DPR = window.devicePixelRatio || 1;
  W = canvas.clientWidth; H = canvas.clientHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  state.dirty = true;
}

function setupFrame() {
  M = horizonMatrix(); CAM = cameraBasis();
  const rows = [CAM.r, CAM.s, CAM.f];
  T = [];
  for (const q of rows) for (let j = 0; j < 3; j++) T.push(q[0] * M[j] + q[1] * M[3 + j] + q[2] * M[6 + j]);
  CX = W / 2; CY = H / 2;
  K = (Math.min(W, H) / 2) / (2 * Math.tan(state.fov * DEG / 4));
}

/** chiếu vector J2000 → [x màn hình, y màn hình, độ cao (sin)] hoặc null */
function proj(x, y, z) {
  const cx = T[0] * x + T[1] * y + T[2] * z, cy = T[3] * x + T[4] * y + T[5] * z, cz = T[6] * x + T[7] * y + T[8] * z;
  if (cz < -0.97) return null;
  const k = 2 / (1 + cz);
  return [CX + K * k * cx, CY - K * k * cy, M[6] * x + M[7] * y + M[8] * z];
}

function projHor(n, e, u) {  // vector trong hệ chân trời → màn hình
  const f = CAM.f, r = CAM.r, s = CAM.s;
  const cz = f[0] * n + f[1] * e + f[2] * u;
  if (cz < -0.97) return null;
  const k = 2 / (1 + cz);
  return [CX + K * k * (r[0] * n + r[1] * e + r[2] * u), CY - K * k * (s[0] * n + s[1] * e + s[2] * u)];
}

function unproject(sx, sy) {  // màn hình → [Bắc, Đông, Thiên đỉnh]
  const X = (sx - CX) / K, Y = (CY - sy) / K, p2 = X * X + Y * Y;
  const z = (4 - p2) / (4 + p2), x = X * (1 + z) / 2, y = Y * (1 + z) / 2;
  const { f, r, s } = CAM;
  return [x * r[0] + y * s[0] + z * f[0], x * r[1] + y * s[1] + z * f[1], x * r[2] + y * s[2] + z * f[2]];
}

const onScreen = (p, m = 20) => p && p[0] > -m && p[0] < W + m && p[1] > -m && p[1] < H + m;

function bvColor(bv) {
  if (bv == null) return "#ffffff";
  const t = Math.max(-0.4, Math.min(2, bv));
  if (t < 0) return "#aabfff"; if (t < 0.4) return "#dfe6ff"; if (t < 0.8) return "#fff4e0"; if (t < 1.4) return "#ffd9a0"; return "#ffb37a";
}

function draw() {
  setupFrame();
  picks = [];
  // nền trời
  const grd = ctx.createRadialGradient(CX, CY, 0, CX, CY, Math.max(W, H) * 0.8);
  grd.addColorStop(0, "#0b1222"); grd.addColorStop(1, "#05070d");
  ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H);
  const hideBelow = show.ground;

  if (show.milky && sky) drawMilkyWay();
  if (show.gridEq) drawEqGrid();
  if (show.gridAltAz) drawAltAzGrid();
  if (show.conLines && sky) drawConLines();
  if (show.stars && sky) drawStars(hideBelow);
  for (const id of Object.keys(TILESETS)) if (LAYER[id].on && TILESETS[id].grid) drawTiles(id, hideBelow);
  for (const l of LAYERS) if (!TILESETS[l.id] && l.on && objs[l.id]) drawLayer(l, hideBelow);
  if (show.conNames && sky) drawConNames(hideBelow);
  if (show.labels) drawLabels(hideBelow);
  drawSelected();
  if (show.ground) drawGround();
  drawCardinals();
  updateStats();
}

function drawMilkyWay() {
  for (const [level, pts] of sky.milkyWayV || []) {
    ctx.beginPath(); let ok = true;
    for (let i = 0; i < pts.length; i += 3) {
      const p = proj(pts[i], pts[i + 1], pts[i + 2]);
      if (!p || Math.abs(p[0]) > 1e5 || Math.abs(p[1]) > 1e5) { ok = false; break; }
      i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]);
    }
    if (!ok) continue;
    ctx.fillStyle = `rgba(150,170,220,${0.028 + level * 0.006})`; ctx.fill();
  }
}

function polyline(points, color, width = 1, dash = null) {
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash || []);
  ctx.beginPath(); let pen = false;
  for (const p of points) {
    if (!p || Math.abs(p[0]) > 2e4 || Math.abs(p[1]) > 2e4) { pen = false; continue; }
    pen ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); pen = true;
  }
  ctx.stroke(); ctx.setLineDash([]);
}

function drawAltAzGrid() {
  for (let alt = -80; alt <= 80; alt += 10) {
    const pts = []; for (let az = 0; az <= 360; az += 2) { const a = alt * DEG, z = az * DEG; pts.push(projHor(Math.cos(a) * Math.cos(z), Math.cos(a) * Math.sin(z), Math.sin(a))); }
    polyline(pts, alt === 0 ? "rgba(140,170,220,0.5)" : "rgba(90,120,170,0.25)", alt === 0 ? 1.2 : 0.8);
  }
  for (let az = 0; az < 360; az += 15) {
    const pts = []; for (let alt = -90; alt <= 90; alt += 2) { const a = alt * DEG, z = az * DEG; pts.push(projHor(Math.cos(a) * Math.cos(z), Math.cos(a) * Math.sin(z), Math.sin(a))); }
    polyline(pts, "rgba(90,120,170,0.25)", 0.8);
  }
}

function drawEqGrid() {
  for (let dec = -75; dec <= 75; dec += 15) {
    const pts = []; for (let ra = 0; ra <= 360; ra += 2) { const u = unit(ra, dec); pts.push(proj(...u)); }
    polyline(pts, dec === 0 ? "rgba(120,190,160,0.55)" : "rgba(90,150,130,0.25)", dec === 0 ? 1.2 : 0.8, dec === 0 ? [6, 4] : null);
  }
  for (let ra = 0; ra < 360; ra += 15) {
    const pts = []; for (let dec = -88; dec <= 88; dec += 2) pts.push(proj(...unit(ra, dec)));
    polyline(pts, "rgba(90,150,130,0.25)", 0.8);
  }
  const pole = proj(0, 0, 1);
  if (onScreen(pole)) { ctx.fillStyle = "#cfe"; ctx.font = "11px system-ui"; ctx.fillText("+ thiên cực Bắc", pole[0] - 4, pole[1] + 4); }
}

function drawConLines() {
  ctx.strokeStyle = "rgba(91,127,191,0.7)"; ctx.lineWidth = 1; ctx.beginPath();
  for (const seg of sky.conLinesV) {
    let pen = false;
    for (let i = 0; i < seg.length; i += 3) {
      const p = proj(seg[i], seg[i + 1], seg[i + 2]);
      if (!p || Math.abs(p[0]) > 2e4 || Math.abs(p[1]) > 2e4) { pen = false; continue; }
      pen ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); pen = true;
    }
  }
  ctx.stroke();
}

function drawConNames(hideBelow) {
  ctx.font = "italic 12px system-ui"; ctx.textAlign = "center"; ctx.fillStyle = "rgba(159,182,230,0.85)";
  for (const c of sky.con_names) {
    const p = proj(...unit(c[3], c[4]));
    if (!onScreen(p, 0) || (hideBelow && p[2] < 0)) continue;
    ctx.fillText(c[2] || c[1], p[0], p[1]);
    if (state.fov < 120 && c[2]) { ctx.font = "italic 10px system-ui"; ctx.fillText(c[1], p[0], p[1] + 12); ctx.font = "italic 12px system-ui"; }
  }
  ctx.textAlign = "left";
}

function drawStars(hideBelow) {
  const v = sky.starV.v, zoomBoost = Math.max(0, Math.log2(120 / state.fov)) * 0.35;
  for (let i = 0; i < sky.starV.n; i++) {
    const p = proj(v[3 * i], v[3 * i + 1], v[3 * i + 2]);
    if (!onScreen(p, 5) || (hideBelow && p[2] < 0)) continue;
    const s = sky.stars[i], rad = Math.max(0.5, (6.6 - s[2]) * 0.55 + zoomBoost);
    ctx.fillStyle = bvColor(s[3]); ctx.globalAlpha = Math.min(1, 0.45 + (6.5 - s[2]) * 0.12);
    ctx.beginPath(); ctx.arc(p[0], p[1], rad, 0, 2 * Math.PI); ctx.fill();
    picks.push([p[0], p[1], "star", i, 0]);
    if (s[5] && (s[2] < 1.6 || (state.fov < 60 && s[2] < 3.5) || state.fov < 15) && show.labels) {
      ctx.globalAlpha = 0.85; ctx.font = "11px system-ui"; ctx.fillStyle = "#e8ecf5"; ctx.fillText(s[5], p[0] + rad + 3, p[1] - 3);
    }
  }
  ctx.globalAlpha = 1;
}

function drawLayer(l, hideBelow) {
  const o = objs[l.id], v = o.v, prio = LAYERS.indexOf(l) + 1;
  const sz = l.size * Math.min(2.2, Math.max(1, Math.log2(90 / state.fov) * 0.35 + 1));
  ctx.fillStyle = l.color; ctx.strokeStyle = l.color;
  ctx.lineWidth = l.cross ? 2 : 1.3;
  for (let i = 0; i < o.n; i++) {
    const p = proj(v[3 * i], v[3 * i + 1], v[3 * i + 2]);
    if (!onScreen(p, 8) || (hideBelow && p[2] < 0)) continue;
    const ref = o.ref[i];
    if (l.cross) {
      const st = data.refuted.rows[ref.i][3];
      ctx.strokeStyle = st === "refuted" ? "#ffffff" : "#ff7df0";
      ctx.beginPath(); ctx.moveTo(p[0] - sz, p[1] - sz); ctx.lineTo(p[0] + sz, p[1] + sz); ctx.moveTo(p[0] + sz, p[1] - sz); ctx.lineTo(p[0] - sz, p[1] + sz); ctx.stroke();
    } else if (l.ring) {
      ctx.beginPath(); ctx.arc(p[0], p[1], sz, 0, 2 * Math.PI); ctx.stroke();
    } else if (sz < 2.2) {
      ctx.fillRect(p[0] - sz / 2, p[1] - sz / 2, sz, sz);
    } else {
      ctx.beginPath(); ctx.arc(p[0], p[1], sz / 2, 0, 2 * Math.PI); ctx.fill();
    }
    if (ref.src === "nasa" && REPO.includes(data.nasa.rows[ref.i][0])) drawStarMark(p[0], p[1], 7);
    picks.push([p[0], p[1], l.id, i, prio]);
  }
}

function drawStarMark(x, y, r) {
  ctx.save(); ctx.fillStyle = "#ffe14d"; ctx.strokeStyle = "#000"; ctx.lineWidth = 0.6; ctx.beginPath();
  for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? r * 0.45 : r; ctx.lineTo(x + rr * Math.cos(a), y + rr * Math.sin(a)); }
  ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
}

const NSS_COLORS = ["#6f95d8", "#6f95d8", "#86a8e6", "#86a8e6", "#a9c2f0"];
/** Bộ ô dữ liệu lớn (hàng triệu sao): lưới mật độ 0,5° khi nhìn rộng, từng sao (ô 5° nhị phân) khi thị trường < 10°. */
const TILESETS = {
  nss: { dir: "nss", gridFile: "density_0p5deg.u16", gridType: Uint16Array, gridColor: "#4d74b0", alpha: 0.45,
         color: (t) => NSS_COLORS[t % 5] || "#4d74b0", tiles: new Map(), meta: null, grid: null },
  vari: { dir: "vari", gridFile: "density_dr4_0p5deg.u32", gridType: Uint32Array, gridColor: "#e0943a", alpha: 0.35,
          color: (t) => (t === 0 ? "#c98a4a" : t === 4 ? "#ffd27a" : "#ffb347"), tiles: new Map(), meta: null, grid: null },
  vsx: { dir: "vsx", gridFile: "density_0p5deg.u16", gridType: Uint16Array, gridColor: "#ff4f9a", alpha: 0.4,
         color: (t) => (t === 1 ? "#ff7fb6" : t === 6 || t === 8 ? "#ff4f9a" : "#ff9cc9"), tiles: new Map(), meta: null, grid: null },
};

async function loadTileset(id) {
  const ts = TILESETS[id];
  try {
    ts.meta = await loadJSON(`${ts.dir}/index.json`);
    const g = new ts.gridType(await (await fetch(`data/${ts.dir}/${ts.gridFile}`)).arrayBuffer()), cells = [];
    for (let j = 0; j < 360; j++) for (let i = 0; i < 720; i++) { const c = g[j * 720 + i]; if (c) cells.push([i * 0.5 + 0.25, j * 0.5 - 90 + 0.25, c]); }
    ts.grid = pack(cells); ts.grid.max = cells.reduce((m, c) => Math.max(m, c[2]), 1);  // không dùng Math.max(...): quá nhiều đối số
    LAYER[id].count = ts.meta.count ?? ts.meta.count_dr4;
  } catch (e) { LAYER[id].count = 0; LAYER[id].missing = true; }
}

function drawTiles(id, hideBelow) {
  const ts = TILESETS[id];
  if (state.fov > 10) {  // nhìn rộng: lưới mật độ 0,5°
    const v = ts.grid.v, cell = Math.max(1, 0.5 * DEG * K), lmax = Math.log(ts.grid.max + 1);
    ctx.fillStyle = ts.gridColor;
    for (let i = 0; i < ts.grid.n; i++) {
      const p = proj(v[3 * i], v[3 * i + 1], v[3 * i + 2]);
      if (!onScreen(p, cell) || (hideBelow && p[2] < 0)) continue;
      // độ đậm theo log số sao trong ô; ô thưa gần như trong suốt để không phủ kín trời
      const f = Math.log(ts.grid.ref[i] + 1) / lmax;
      ctx.globalAlpha = ts.alpha * f * f;
      ctx.fillRect(p[0] - cell / 2, p[1] - cell / 2, cell, cell);
    }
    ctx.globalAlpha = 1;
    return;
  }
  // phóng to: tải các ô 5° quanh tâm nhìn, vẽ từng sao
  const nssMeta = ts.meta, nssTiles = ts.tiles, c = centerRaDec(), rad = state.fov * 0.75 + 4;
  const j0 = Math.max(0, Math.floor((c.dec - rad + 90) / 5)), j1 = Math.min(35, Math.floor((c.dec + rad + 90) / 5));
  const cosd = Math.max(0.05, Math.cos(Math.min(89, Math.abs(c.dec) + rad) * DEG));
  const span = Math.abs(c.dec) + rad > 85 ? 180 : rad / cosd;
  for (let j = j0; j <= j1; j++) {
    for (let di = -Math.ceil(span / 5) - 1; di <= Math.ceil(span / 5) + 1; di++) {
      const i = ((Math.floor(c.ra / 5) + di) % 72 + 72) % 72, key = `${j}_${i}`;
      if (!nssMeta.tiles[key]) continue;
      const tile = nssTiles.get(key);
      if (!tile) { loadTile(id, j, i); continue; }
      if (tile === "loading") continue;
      const v = tile.v, sz = state.fov < 1 ? 3.5 : 2.5;
      for (let n = 0; n < tile.n; n++) {
        const p = proj(v[3 * n], v[3 * n + 1], v[3 * n + 2]);
        if (!onScreen(p, 3) || (hideBelow && p[2] < 0)) continue;
        ctx.fillStyle = ts.color(tile.t[n]);
        ctx.fillRect(p[0] - sz / 2, p[1] - sz / 2, sz, sz);
        picks.push([p[0], p[1], "tile", { set: id, key, n }, 0.5]);
      }
    }
  }
}

async function loadTile(id, j, i) {
  const ts = TILESETS[id], key = `${j}_${i}`; ts.tiles.set(key, "loading");
  try {
    const buf = await (await fetch(`data/${ts.dir}/t${String(j).padStart(2, "0")}_${String(i).padStart(2, "0")}.bin`)).arrayBuffer();
    const n = ts.meta.tiles[key], u = new Uint16Array(buf, 0, 2 * n), t = new Uint8Array(buf, 4 * n, n);
    const extra = ts.meta.extra ? new Uint32Array(buf.slice(5 * n, 9 * n)) : null;  // vd. OID của VSX (sau phần mã loại)
    const v = new Float32Array(3 * n), radec = new Float32Array(2 * n);
    for (let k = 0; k < n; k++) {
      const ra = i * 5 + u[2 * k] / 65535 * 5, dec = j * 5 - 90 + u[2 * k + 1] / 65535 * 5, w = unit(ra, dec);
      v[3 * k] = w[0]; v[3 * k + 1] = w[1]; v[3 * k + 2] = w[2]; radec[2 * k] = ra; radec[2 * k + 1] = dec;
    }
    ts.tiles.set(key, { v, t, n, radec, extra });
  } catch (e) { ts.tiles.delete(key); }
  state.dirty = true;
}

function drawLabels(hideBelow) {
  if (state.fov > 70) return;
  // ô chiếm chỗ 8×14 px: nhãn chỉ vẽ khi mọi ô nó phủ còn trống (ưu tiên lớp quan trọng, vật thể có tên trong repo)
  const occ = new Set(), cw = 8, ch = 14;
  const cells = (x, y, w) => { const out = []; for (let cx = Math.floor((x - 2) / cw); cx <= Math.floor((x + w + 2) / cw); cx++) out.push(`${cx}_${Math.floor(y / ch)}`, `${cx}_${Math.floor((y - 10) / ch)}`); return out; };
  // chấm của chính các vật thể cũng chiếm chỗ để nhãn không đè lên điểm
  const minRank = state.fov > 30 ? LAYERS.indexOf(LAYER.nasa_giant_hz) : state.fov > 8 ? LAYERS.indexOf(LAYER.nasa_no_hz)
                : state.fov > 2 ? LAYERS.indexOf(LAYER.toi) : 0;
  const order = picks.filter((p) => p[2] !== "star" && p[2] !== "tile" && LAYERS.indexOf(LAYER[p[2]]) >= minRank).sort((a, b) => b[4] - a[4]);
  ctx.font = "11px system-ui"; let n = 0;
  for (const p of order) {
    const l = LAYER[p[2]], ref = objRef(p[2], p[3]), text = nameOf(ref);
    const w = ctx.measureText(text).width, x = p[0] + 6, y = p[1] - 4;
    const cs = cells(x, y, w);
    if (cs.some((k) => occ.has(k))) continue;
    cs.forEach((k) => occ.add(k));
    ctx.fillStyle = l.id === "refuted" ? "#ffffff" : l.color;
    ctx.fillText(text, x, y);
    if (++n > 400) break;
  }
}

function drawSelected() {
  const s = state.selected; if (!s) return;
  const p = proj(...unit(s.ra, s.dec)); if (!onScreen(p)) return;
  ctx.strokeStyle = "#7dff8a"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(p[0], p[1], 12, 0, 2 * Math.PI); ctx.stroke();
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.beginPath(); ctx.moveTo(p[0] + dx * 15, p[1] + dy * 15); ctx.lineTo(p[0] + dx * 22, p[1] + dy * 22); ctx.stroke(); }
}

function drawGround() {
  // đường chân trời: ảnh của vòng tròn lớn qua phép chiếu nổi là một đường tròn → tìm qua 3 điểm
  const pts = [];
  for (let az = 0; az < 360; az += 1) { const p = projHor(Math.cos(az * DEG), Math.sin(az * DEG), 0); if (p && Math.abs(p[0]) < 1e6 && Math.abs(p[1]) < 1e6) pts.push(p); }
  if (pts.length < 3) return;
  const A = pts[0], B = pts[Math.floor(pts.length / 3)], C = pts[Math.floor(2 * pts.length / 3)];
  const d = 2 * (A[0] * (B[1] - C[1]) + B[0] * (C[1] - A[1]) + C[0] * (A[1] - B[1]));
  ctx.fillStyle = "rgba(24,20,14,0.93)";
  const nadir = projHor(0, 0, -1);
  if (Math.abs(d) < 1e-6) return;
  const ux = ((A[0] ** 2 + A[1] ** 2) * (B[1] - C[1]) + (B[0] ** 2 + B[1] ** 2) * (C[1] - A[1]) + (C[0] ** 2 + C[1] ** 2) * (A[1] - B[1])) / d;
  const uy = ((A[0] ** 2 + A[1] ** 2) * (C[0] - B[0]) + (B[0] ** 2 + B[1] ** 2) * (A[0] - C[0]) + (C[0] ** 2 + C[1] ** 2) * (B[0] - A[0])) / d;
  const R = Math.hypot(A[0] - ux, A[1] - uy);
  const groundInside = nadir && Math.hypot(nadir[0] - ux, nadir[1] - uy) < R;
  ctx.beginPath();
  if (!groundInside) ctx.rect(0, 0, W, H);
  ctx.arc(ux, uy, R, 0, 2 * Math.PI);
  ctx.fill("evenodd");
  ctx.strokeStyle = "rgba(150,170,210,0.8)"; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(ux, uy, R, 0, 2 * Math.PI); ctx.stroke();
}

function drawCardinals() {
  const names = ["BẮC", "ĐB", "ĐÔNG", "ĐN", "NAM", "TN", "TÂY", "TB"];
  ctx.font = "bold 14px system-ui"; ctx.textAlign = "center";
  names.forEach((nm, k) => {
    const a = k * 45 * DEG, p = projHor(Math.cos(a) * Math.cos(2 * DEG), Math.sin(a) * Math.cos(2 * DEG), -Math.sin(5 * DEG));
    if (!onScreen(p, -10)) return;
    ctx.fillStyle = k % 2 ? "#aab4c8" : "#ffd27a"; ctx.fillText(nm, p[0], p[1] + 10);
  });
  const zen = projHor(0, 0, 1);
  if (onScreen(zen, 0)) { ctx.strokeStyle = "#fff"; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(zen[0], zen[1], 4, 0, 2 * Math.PI); ctx.stroke(); ctx.font = "11px system-ui"; ctx.fillStyle = "#fff"; ctx.fillText("thiên đỉnh", zen[0], zen[1] - 8); }
  ctx.textAlign = "left";
}

function centerRaDec() {
  const f = CAM.f;  // chân trời → J2000: Mᵀ
  const x = M[0] * f[0] + M[3] * f[1] + M[6] * f[2], y = M[1] * f[0] + M[4] * f[1] + M[7] * f[2], z = M[2] * f[0] + M[5] * f[1] + M[8] * f[2];
  return { ra: ((Math.atan2(y, x) / DEG) + 360) % 360, dec: Math.asin(Math.max(-1, Math.min(1, z))) / DEG };
}

const hms = (ra) => { const h = ra / 15, hh = Math.floor(h), m = (h - hh) * 60, mm = Math.floor(m), s = (m - mm) * 60; return `${hh}h${String(mm).padStart(2, "0")}m${s.toFixed(1).padStart(4, "0")}s`; };
const dms = (dec) => { const sg = dec < 0 ? "−" : "+", a = Math.abs(dec), d = Math.floor(a), m = (a - d) * 60, mm = Math.floor(m), s = Math.round((m - mm) * 60); return `${sg}${d}°${String(mm).padStart(2, "0")}′${String(s).padStart(2, "0")}″`; };
const fmtFov = (f) => f >= 1 ? `${nf(f, 1)}°` : f * 60 >= 1 ? `${nf(f * 60, 1)}′` : `${nf(f * 3600, 0)}″`;

function updateStats() {
  const c = centerRaDec(), vis = picks.length;
  $("disp-fov").textContent = fmtFov(state.fov);
  const loc = new Date(state.time + state.tz * 3600000);
  $("stats-bar").textContent = `Tâm nhìn: phương vị ${nf(((state.az % 360) + 360) % 360, 1)}° · độ cao ${nf(state.alt, 1)}° | RA ${hms(c.ra)} · Dec ${dms(c.dec)} | ` +
    `giờ sao địa phương ${hms(state.lst)} | ${loc.toISOString().slice(0, 16).replace("T", " ")} (UTC${state.tz >= 0 ? "+" : ""}${state.tz}) | ${vis.toLocaleString("vi-VN")} điểm đang hiển thị`;
}

// ------------------------------------------------------------------ vật thể, tên, thông tin
function objRef(layer, i) {
  if (layer === "star") return { src: "star", i };
  if (layer === "tile") return { src: "tile", set: i.set, key: i.key, n: i.n };
  return objs[layer].ref[i];
}

function nameOf(ref) {
  if (ref.src === "star") { const s = sky.stars[ref.i]; return s[5] || s[6] || `HIP ${s[4]}`; }
  if (ref.src === "tile") return { vari: "Gaia: sao có thể biến quang", vsx: "Sao biến quang (VSX)" }[ref.set] || "Gaia: sao không đơn";
  const row = data[ref.src].rows[ref.i];
  if (ref.src === "koi") return row[2] ? `${row[0]} (${row[2]})` : row[0];
  if (ref.src === "gaia_dr4" || ref.src === "gaia_dr3") return row[col(ref.src, "known_system")] || `Gaia ${ref.src.slice(-3).toUpperCase()} ${row[0]}`;
  if (ref.src === "untracked") return row[col("untracked", "hip")] || `Gaia DR3 ${row[0]}`;
  return row[0];
}

/** Mọi tên của một vật thể (để khớp với bản tin / bài báo) */
function namesForRef(ref) {
  if (ref.src === "star") { const s = sky.stars[ref.i]; return [s[5], s[6], `HIP ${s[4]}`].filter(Boolean); }
  if (ref.src === "tile") return [];
  const row = data[ref.src].rows[ref.i];
  if (ref.src === "nasa") return [row[0], ...row[row.length - 1].map((p) => p[0])];
  if (ref.src === "koi") return [row[0], row[2], "KOI-" + row[0].slice(1).split(".")[0].replace(/^0+/, "")].filter(Boolean);
  if (ref.src === "toi") return [row[0], row[0].split(".")[0]];
  return [nameOf(ref)];
}

function radecOf(ref) {
  if (ref.src === "star") { const s = sky.stars[ref.i]; return { ra: s[0], dec: s[1] }; }
  if (ref.src === "tile") { const t = TILESETS[ref.set].tiles.get(ref.key); return { ra: t.radec[2 * ref.n], dec: t.radec[2 * ref.n + 1] }; }
  const row = data[ref.src].rows[ref.i];
  return { ra: row[col(ref.src, "ra")], dec: row[col(ref.src, "dec")] };
}

function altazOf(ra, dec) {
  const u = unit(ra, dec);
  const n = M[0] * u[0] + M[1] * u[1] + M[2] * u[2], e = M[3] * u[0] + M[4] * u[1] + M[5] * u[2], z = M[6] * u[0] + M[7] * u[1] + M[8] * u[2];
  return { alt: Math.asin(z) / DEG, az: ((Math.atan2(e, n) / DEG) + 360) % 360 };
}

function sep(ra1, d1, ra2, d2) {
  const a = unit(ra1, d1), b = unit(ra2, d2);
  return Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) / DEG;
}

const tr = (rows) => `<table>${rows.filter((r) => r[1] != null && r[1] !== "–" && r[1] !== "").map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("")}</table>`;
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const link = (href, text) => `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(text)}</a>`;

function coordLinks(ra, dec) {
  const c = `${ra.toFixed(5)} ${dec >= 0 ? "+" : ""}${dec.toFixed(5)}`;
  return [link(`https://aladin.cds.unistra.fr/AladinLite/?target=${encodeURIComponent(c)}&fov=0.1&survey=CDS%2FP%2FDSS2%2Fcolor`, "Ảnh thật (Aladin)"),
          link(`https://simbad.cds.unistra.fr/simbad/sim-coo?Coord=${encodeURIComponent(c)}&Radius=10&Radius.unit=arcsec`, "SIMBAD"),
          link(`https://sky.esa.int/esasky/?target=${encodeURIComponent(c)}&hips=DSS2+color&fov=0.1&cooframe=J2000&sci=true`, "ESASky")];
}

function why(text) { const ok = /^ĐẠT/.test(text); return `<div class="why ${ok ? "ok" : ""}"><b>${ok ? "Đạt" : "Không đạt"}:</b> ${esc(text)}</div>`; }

const TOI_DISP = { PC: "Ứng viên", CP: "Đã xác nhận", KP: "Hành tinh đã biết", FP: "Dương tính giả", FA: "Báo động giả", APC: "Ứng viên mơ hồ" };

function crossRefs(ra, dec, self) {
  const out = [];
  const near = (src, tol) => data[src].rows.forEach((r, i) => {
    const a = r[col(src, "ra")], d = r[col(src, "dec")];
    if (a == null || (self && self.src === src && self.i === i)) return;
    if (Math.abs(d - dec) < tol && sep(ra, dec, a, d) < tol) out.push({ src, i });
  });
  near("nasa", 3 / 3600); near("koi", 3 / 3600); near("toi", 5 / 3600); near("seti", 2 / 60); near("gaia_dr4", 3 / 3600); near("gaia_dr3", 3 / 3600);
  if (!out.length) return "";
  const names = { nasa: "NASA", koi: "Kepler KOI", toi: "TESS TOI", seti: "SETI BL", gaia_dr4: "Gaia DR4", gaia_dr3: "Gaia DR3" };
  return `<div class="sub">Cùng vị trí trong lớp khác:</div><ul>${out.slice(0, 12).map((r) =>
    `<li><a href="#" data-src="${r.src}" data-i="${r.i}" class="xref">${esc(nameOf(r))}</a> <span class="muted">(${names[r.src]})</span></li>`).join("")}</ul>`;
}

function showInfo(ref) {
  setupFrame();
  const { ra, dec } = radecOf(ref);
  state.selected = { ...ref, ra, dec };
  const h = altazOf(ra, dec);
  const pos = [["Xích kinh (J2000)", hms(ra)], ["Xích vĩ (J2000)", dms(dec)],
               ["Độ cao / phương vị lúc này", `${nf(h.alt, 1)}° / ${nf(h.az, 1)}°${h.alt < 0 ? " (dưới chân trời)" : ""}`]];
  let html = "";
  const src = ref.src;
  if (src === "star") {
    const s = sky.stars[ref.i];
    html = `<h3>${esc(s[5] || s[6] || "HIP " + s[4])}</h3><div class="sub">Sao sáng (nền trời, không thuộc dữ liệu loại trừ)</div>` +
      tr([["Ký hiệu", s[6]], ["HIP", s[4]], ["HD", s[7]], ["Cấp sao V", nf(s[2], 2)], ["Chỉ số màu B−V", nf(s[3], 2)], ...pos]) +
      `<div class="links">${link(`https://simbad.cds.unistra.fr/simbad/sim-id?Ident=HIP+${s[4]}`, "SIMBAD")}${coordLinks(ra, dec).join("")}</div>`;
  } else if (src === "tile" && ref.set === "vsx") {
    const ts = TILESETS.vsx, tile = ts.tiles.get(ref.key), code = tile.t[ref.n], oid = tile.extra[ref.n];
    html = `<h3>Sao biến quang đã xác nhận</h3><div class="sub">AAVSO VSX (cờ V = 0: đã xác nhận) · kiểu: ${esc(ts.meta.classes[String(code)] || "?")}</div>` +
      why("Biến quang đã được xác nhận trong tài liệu: không ổn định như Mặt Trời.") + tr(pos) +
      `<div class="muted small">Tên, chu kỳ, biên độ và tài liệu gốc xem trên trang VSX của sao (web chỉ lưu vị trí, kiểu và mã OID để nhẹ).</div>` +
      `<div class="links">${link(`https://www.aavso.org/vsx/index.php?view=detail.top&oid=${oid}`, "Trang VSX của sao này")}${coordLinks(ra, dec).join("")}</div>`;
  } else if (src === "gcvs") {
    const row = data.gcvs.rows[ref.i], g = (c) => row[col("gcvs", c)];
    html = `<h3>${esc(g("name"))}</h3><div class="sub">Sao biến quang có tên (GCVS) · ${esc(data.gcvs.groups[String(g("group"))] || "")}</div>` +
      why("Sao biến quang đã xác nhận: không ổn định như Mặt Trời.") +
      tr([["Kiểu (mã GCVS)", g("type")], ["Cấp sao lúc sáng nhất", nf(g("mag_max"), 2)], ["Cấp sao lúc tối nhất / biên độ", nf(g("mag_min"), 2)],
          ["Chu kỳ", g("period_d") && `${nf(g("period_d"), 4)} ngày`], ...pos]) +
      `<div class="links">${link(`https://www.aavso.org/vsx/index.php?view=results.get&ident=${encodeURIComponent(g("name"))}`, "VSX")}` +
      `${link(`https://simbad.cds.unistra.fr/simbad/sim-id?Ident=${encodeURIComponent(g("name"))}`, "SIMBAD")}${coordLinks(ra, dec).join("")}</div>`;
  } else if (src === "tile" && ref.set === "vari") {
    const ts = TILESETS.vari, code = ts.tiles.get(ref.key).t[ref.n], cls = ts.meta.classes[String(code)] || "chưa phân loại";
    html = `<h3>Sao có thể biến quang (Gaia DR3)</h3><div class="sub">Kiểu biến quang (bộ phân loại Gaia): ${esc(cls)}</div>` +
      why("Độ sáng thay đổi: không ổn định như Mặt Trời, và là nguồn tín hiệu giả hàng đầu khi săn hành tinh (transit giả, vận tốc xuyên tâm giả).") +
      tr([...pos, ["Độ chính xác vị trí trong web", "≈ ±1′: suy từ ô HEALPix mã hóa trong source_id (bảng biến quang của Gaia không ghi tọa độ)"]]) +
      `<div class="muted small">Từng sao chỉ có cho DR3 (${ts.meta.count_dr3.toLocaleString("vi-VN")} sao). DR4 gắn cờ ${ts.meta.count_dr4.toLocaleString("vi-VN")} sao ` +
      `(${Object.entries(ts.meta.dr4_by_flag || {}).map(([k, v]) => `${k} ${v.toLocaleString("vi-VN")}`).join(", ")}), quá nhiều để đưa lên web nên chỉ hiện dạng mật độ khi nhìn rộng. ` +
      `Lưu ý: DR4 rất nhạy, gắn cờ cả dao động chỉ cỡ 1% (vết sao), nhiều sao trong số đó vẫn khá giống Mặt Trời.</div>` +
      `<div class="links">${link(`https://vizier.cds.unistra.fr/viz-bin/VizieR-4?-source=I/358/vclassre&-c=${ra.toFixed(5)}%20${dec.toFixed(5)}&-c.rs=60`, "VizieR Gaia DR3 biến quang")}${coordLinks(ra, dec).join("")}</div>`;
  } else if (src === "tile") {
    const ts = TILESETS.nss, t = ts.tiles.get(ref.key), code = t.t[ref.n], table = ts.meta.tables[code % 5] || "Gaia NSS";
    html = `<h3>Sao không đơn (Gaia)</h3><div class="sub">${esc(table)}</div>` +
      why("Không phải sao đơn như Mặt Trời: Gaia đo được quỹ đạo hoặc gia tốc do một vật thể đồng hành (thường là sao) gây ra.") +
      tr([...pos, ["Độ chính xác vị trí trong web", code >= 5 ? "≈ ±1′: lời giải chỉ có quang phổ (sao đôi quang phổ), Gaia không ghi tọa độ trong bảng này; vị trí suy từ ô HEALPix mã hóa trong source_id"
                                                         : "≈ 0,3″ (nén 16 bit trong ô 5°)"]]) +
      `<div class="muted small">Web không lưu mã source_id để nhẹ; mở các liên kết dưới đây để tra đầy đủ.</div>` +
      `<div class="links">${link(`https://vizier.cds.unistra.fr/viz-bin/VizieR-4?-source=I/357/tboasb1c&-c=${ra.toFixed(5)}%20${dec.toFixed(5)}&-c.rs=2`, "VizieR Gaia DR3 NSS")}${coordLinks(ra, dec).join("")}</div>`;
  } else {
    const row = data[src].rows[ref.i], g = (c) => row[col(src, c)];
    if (src === "nasa") {
      const dist = g("dist_pc");
      const catText = { no_hz: "Không có hành tinh nào trong vùng có thể sống", giant_hz: "Có hành tinh trong vùng sống nhưng là khí / mini-Neptune", rock_hz: "Có hành tinh đá trong vùng sống nhưng sao mẹ không phải song sinh Mặt Trời" }[g("cat")];
      html = `<h3>${esc(g("name"))}${REPO.includes(g("name")) ? " ★" : ""}</h3><div class="sub">Hệ hành tinh đã xác nhận (NASA Exoplanet Archive) · ${g("planets").length} hành tinh</div>` +
        why(catText) +
        tr([...pos, ["Khoảng cách", dist ? `${nf(dist, 1)} pc ≈ ${nf(dist * 3.2616, 0)} năm ánh sáng` : null], ["Loại phổ", g("sptype")],
            ["Nhiệt độ sao", g("teff") && `${nf(g("teff"), 0)} K`], ["Bán kính sao", g("st_rad") && `${nf(g("st_rad"), 3)} R☉`],
            ["Khối lượng sao", g("st_mass") && `${nf(g("st_mass"), 3)} M☉`], ["[Fe/H]", nf(g("met"), 2)], ["logg", nf(g("logg"), 2)],
            ["Tuổi", g("age_gyr") && `${nf(g("age_gyr"), 2)} tỷ năm`], ["Cấp sao V", nf(g("vmag"), 2)], ["Số sao trong hệ", g("n_stars")],
            ["Song sinh Mặt Trời?", g("sunlike") ? "Có" : "Không"]]);
      const pc = data.nasa.planet_cols;
      for (const p of g("planets")) {
        const q = (c) => p[pc.indexOf(c)];
        html += `<div class="planet"><b>${esc(q("name"))}</b> <span class="muted">· ${esc(q("method"))}${q("year") ? ", " + q("year") : ""}${q("facility") ? ", " + esc(q("facility")) : ""}</span>` +
          tr([["Chu kỳ", q("period_d") && `${nf(q("period_d"), 3)} ngày`], ["Bán trục lớn", q("a_au") && `${nf(q("a_au"), 4)} AU`],
              ["Bán kính", q("rade") && `${nf(q("rade"), 2)} R⊕`], ["Khối lượng", q("masse") && `${nf(q("masse"), 2)} M⊕ (${esc(q("mass_kind") || "")})`],
              ["Độ lệch tâm", nf(q("ecc"), 3)], ["Bức xạ nhận được", q("insol") && `${nf(q("insol"), 3)} lần Trái Đất`], ["Nhiệt độ cân bằng", q("teq") && `${nf(q("teq"), 0)} K`],
              ["Trong vùng sống", q("hz") ? "Có" : "Không"], ["Hành tinh đá", q("rocky") ? "Có" : "Không"], ["Có phổ khí quyển", q("spectrum") ? "Có" : "Không"]]) +
          why(q("why")) + `</div>`;
      }
      html += `<div class="links">${link(`https://exoplanetarchive.ipac.caltech.edu/overview/${encodeURIComponent(g("name"))}`, "NASA Exoplanet Archive")}${coordLinks(ra, dec).join("")}</div>`;
    } else if (src === "koi") {
      html = `<h3>${esc(g("name"))}${g("kepler_name") ? " · " + esc(g("kepler_name")) : ""}</h3><div class="sub">Kepler Object of Interest (DR25) · KIC ${g("kepid")}</div>` +
        why(g("why")) +
        tr([["Phân loại (cuối cùng)", g("disposition")], ["Điểm tin cậy", nf(g("score"), 3)], ["Chu kỳ", g("period_d") && `${nf(g("period_d"), 4)} ngày`],
            ["Bán kính", g("rade") && `${nf(g("rade"), 2)} R⊕`], ["Bức xạ nhận được", g("insol") && `${nf(g("insol"), 3)} lần Trái Đất`],
            ["Nhiệt độ cân bằng", g("teq") && `${nf(g("teq"), 0)} K`], ["Nhiệt độ sao", g("teff") && `${nf(g("teff"), 0)} K`], ["logg sao", nf(g("logg"), 3)],
            ["Bán kính sao", g("st_rad") && `${nf(g("st_rad"), 3)} R☉`], ["[Fe/H]", nf(g("met"), 2)], ["Cấp sao Kepler", nf(g("kepmag"), 2)], ...pos]) +
        `<div class="links">${link(`https://exoplanetarchive.ipac.caltech.edu/cgi-bin/DisplayOverview/nph-DisplayOverview?objname=${encodeURIComponent(g("name"))}&type=KEPLER_TCE`, "NASA (KOI)")}${coordLinks(ra, dec).join("")}</div>`;
    } else if (src === "toi") {
      html = `<h3>${esc(g("name"))}</h3><div class="sub">TESS Object of Interest · TIC ${g("tic")}</div>` + why(g("why")) +
        tr([["Phân loại TFOPWG", g("disposition") ? `${g("disposition")} (${TOI_DISP[g("disposition")] || ""})` : "chưa có"], ["Chu kỳ", g("period_d") && `${nf(g("period_d"), 4)} ngày`],
            ["Bán kính", g("rade") && `${nf(g("rade"), 2)} R⊕`], ["Bức xạ nhận được", g("insol") && `${nf(g("insol"), 2)} lần Trái Đất`],
            ["Nhiệt độ cân bằng", g("teq") && `${nf(g("teq"), 0)} K`], ["Nhiệt độ sao", g("teff") && `${nf(g("teff"), 0)} K`], ["logg sao", nf(g("logg"), 3)],
            ["Bán kính sao", g("st_rad") && `${nf(g("st_rad"), 3)} R☉`], ["Khoảng cách", g("dist_pc") && `${nf(g("dist_pc"), 1)} pc`], ["Cấp sao TESS", nf(g("tmag"), 2)], ...pos]) +
        `<div class="links">${link(`https://exofop.ipac.caltech.edu/tess/target.php?id=${g("tic")}`, "ExoFOP-TESS")}${coordLinks(ra, dec).join("")}</div>`;
    } else if (src === "gaia_dr4" || src === "gaia_dr3") {
      const plx = g("parallax_mas");
      html = `<h3>${esc(nameOf(ref))}</h3><div class="sub">Gaia ${src === "gaia_dr4" ? "DR4: danh mục ứng viên ngoại hành tinh" : "DR3: " + esc(g("table"))} · source_id ${g("source_id")}</div>` + why(g("why")) +
        tr([["Nguồn chọn", src === "gaia_dr4" ? g("origin") : null], ["Kiểu lời giải", src === "gaia_dr4" ? g("solution_type") : null], ["Ghi chú Gaia", src === "gaia_dr4" ? g("comments") : null],
            ["Cấp sao G", nf(g("gmag"), 2)], ["Thị sai", plx && `${nf(plx, 3)} mas → ~${nf(1000 / plx, 0)} pc`], ["Khối lượng sao chính", g("m1_msun") && `${nf(g("m1_msun"), 3)} M☉`],
            ["Khối lượng đồng hành", g("m2_mearth") && `${nf(g("m2_mearth"), 0)} M⊕ ≈ ${nf(g("m2_mearth") / 317.83, 2)} M_Jup (${g("m2_kind")})`],
            ["Giới hạn trên", src === "gaia_dr4" && g("m2_upper_mearth") ? `${nf(g("m2_upper_mearth"), 0)} M⊕` : null],
            ["Xác suất là hành tinh", src === "gaia_dr4" ? nf(g("exo_proba"), 3) : null], ["Chu kỳ transit", g("transit_period_d") && `${nf(g("transit_period_d"), 4)} ngày`],
            ["Độ sâu transit", g("transit_depth_mmag") && `${nf(g("transit_depth_mmag"), 2)} mmag`], ...pos]) +
        `<div class="links">${src === "gaia_dr3" ? link(`https://vizier.cds.unistra.fr/viz-bin/VizieR-S?Gaia%20DR3%20${g("source_id")}`, "VizieR Gaia DR3") : ""}${coordLinks(ra, dec).join("")}</div>`;
    } else if (src === "seti") {
      const e = g("eirp_min_w");
      html = `<h3>${esc(g("name"))}</h3><div class="sub">Hoài nghi SETI: Breakthrough Listen đã nghe, không thấy tín hiệu (Price et al. 2020)</div>` +
        `<div class="why"><b>Hoài nghi:</b> không có máy phát vô tuyến băng hẹp, liên tục, mạnh hơn ~${e ? e.toExponential(1).replace("e+", "×10^") : "?"} W (EIRP) ở đúng dải tần và lúc nghe (~5 phút). Không loại được tín hiệu yếu hơn, ngắt quãng, laser hay nền văn minh không phát.</div>` +
        tr([["Loại phổ", g("sptype")], ["Khoảng cách", g("dist_pc") && `${nf(g("dist_pc"), 1)} pc`], ["Dải tần đã nghe", g("bands").join("; ")],
            ["Ngưỡng EIRP", e && `${e.toExponential(2)} W`], ...pos]) +
        `<div class="links">${link(`https://simbad.cds.unistra.fr/simbad/sim-id?Ident=${encodeURIComponent(g("name").replace("HIP", "HIP "))}`, "SIMBAD")}${link("https://arxiv.org/abs/1906.07750", "Price et al. 2020")}${coordLinks(ra, dec).join("")}</div>`;
    } else if (src === "untracked") {
      const sun = g("sunlike"), progs = data.untracked.programs.join(", ");
      html = `<h3>${esc(nameOf(ref))}</h3><div class="sub">${sun ? "Sao giống Mặt Trời " : "Sao "}CHƯA được chương trình săn hành tinh nào theo dõi · Gaia DR3 ${g("source_id")}</div>` +
        `<div class="why ${sun ? "ok" : ""}"><b>Chưa được theo dõi:</b> không có trong ${esc(progs)}. ` +
        `${sun ? "Sao đơn, màu và độ sáng tuyệt đối giống Mặt Trời, ở gần: mục tiêu đáng săn." : "Chưa biết có hành tinh hay không."}</div>` +
        (g("flaws") ? `<div class="why"><b>Lưu ý:</b> ${esc(g("flaws"))}</div>` : "") +
        (g("vari_note") ? `<div class="muted small">${esc(g("vari_note"))} (ngưỡng loại: biên độ ≥ 0,01 mag ≈ 1%, gấp ~10 lần dao động của Mặt Trời).</div>` : "") +
        tr([["Loại sao (ước từ màu Gaia)", g("kind")], ["Khoảng cách", `${nf(g("dist_pc"), 2)} pc ≈ ${nf(g("dist_pc") * 3.2616, 1)} năm ánh sáng`],
            ["Cấp sao G", nf(g("gmag"), 2)], ["Màu BP − RP", nf(g("bp_rp"), 3)], ["Cấp sao tuyệt đối G", nf(g("abs_g"), 2)],
            ["Nhiệt độ (Gaia GSP-Phot)", g("teff") && `${nf(g("teff"), 0)} K`], ["RUWE (≈1: sao đơn)", nf(g("ruwe"), 2)], ...pos]) +
        `<div class="muted small">Chỉ kiểm tra các danh sách công khai trên; sao vẫn có thể đã được một chương trình khác (CORALIE, SOPHIE, HARPS-N, ESPRESSO, CARMENES…) quan sát. Mọi sao đều đã được TESS chụp ở chế độ toàn trường, nhưng không đủ nhạy với một Trái Đất.</div>` +
        `<div class="links">${g("hip") ? link(`https://simbad.cds.unistra.fr/simbad/sim-id?Ident=${encodeURIComponent(g("hip"))}`, "SIMBAD") : ""}` +
        `${link(`https://vizier.cds.unistra.fr/viz-bin/VizieR-S?Gaia%20DR3%20${g("source_id")}`, "VizieR Gaia DR3")}${coordLinks(ra, dec).join("")}</div>`;
    } else if (src === "upd") {
      html = `<h3>${esc(g("name"))}</h3><div class="sub">${esc(g("kind"))} · lần quét ${esc(data.updates.latest.date)}</div>` +
        `<div class="why ok">${esc(g("text"))}</div>` + tr(pos) +
        `<div class="muted small">Chưa nằm trong dữ liệu chính của web; sẽ được lọc theo tiêu chí ở lần dựng lại bước 8.</div>` +
        `<div class="links">${link(g("url"), "Nguồn")}${coordLinks(ra, dec).join("")}</div>`;
    } else if (src === "refuted") {
      html = `<h3>${esc(g("name"))}</h3><div class="sub">${g("status") === "refuted" ? "Hành tinh từng công bố rồi BỊ BÁC" : "Ứng viên còn đang treo"} · hệ ${esc(g("system"))}</div>` +
        tr([["Chu kỳ (đã công bố)", g("period_d") && `${nf(g("period_d"), 2)} ngày`], ["Bán trục lớn", g("a_au") && `${nf(g("a_au"), 3)} AU`],
            ["Khối lượng", g("masse") && `${nf(g("masse"), 2)} M⊕`], ["Bán kính", g("rade") && `${nf(g("rade"), 2)} R⊕`], ...pos]) +
        `<ul>${(g("notes") || []).map((n) => `<li>${esc(n)}</li>`).join("")}</ul><div class="muted small">Chi tiết: docs/khi-quyen-va-tuong-lai.md mục 3.5</div>` +
        `<div class="links">${coordLinks(ra, dec).join("")}</div>`;
    }
    html += crossRefs(ra, dec, ref);
  }
  if (typeof newsSection === "function") html += newsSection(namesForRef(ref));
  $("info").innerHTML = html;
  if (typeof bindSumButtons === "function") bindSumButtons($("info"));
  $("info").querySelectorAll(".xref").forEach((a) => a.addEventListener("click", (ev) => { ev.preventDefault(); select({ src: a.dataset.src, i: +a.dataset.i }, false); }));
  state.dirty = true;
}

function select(ref, center = true) {
  showInfo(ref);
  if (center) {
    setupFrame();
    const h = altazOf(state.selected.ra, state.selected.dec);
    state.az = h.az; state.alt = h.alt;
    if (state.fov > 20) state.fov = 8;
    if (h.alt < 0 && show.ground) toggleDisplay("ground", false);
  }
  state.dirty = true;
}

// ------------------------------------------------------------------ tìm kiếm
function buildSearch() {
  const add = (name, ref, kind) => name && searchIndex.push([name.toLowerCase().replace(/\s+/g, ""), name, ref, kind]);
  data.nasa.rows.forEach((r, i) => { add(r[0], { src: "nasa", i }, "NASA"); r[r.length - 1].forEach((p) => add(p[0], { src: "nasa", i }, "hành tinh")); });
  data.koi.rows.forEach((r, i) => { add(r[0], { src: "koi", i }, "KOI"); add(r[0].replace(/^K0*/, "KOI-"), { src: "koi", i }, "KOI"); add(r[2], { src: "koi", i }, "KOI"); add(`KIC ${r[1]}`, { src: "koi", i }, "KOI"); });
  data.toi.rows.forEach((r, i) => { add(r[0], { src: "toi", i }, "TOI"); add(`TIC ${r[1]}`, { src: "toi", i }, "TOI"); });
  data.gaia_dr4.rows.forEach((r, i) => { add(r[0], { src: "gaia_dr4", i }, "Gaia DR4"); add(r[5], { src: "gaia_dr4", i }, "Gaia DR4"); });
  data.gaia_dr3.rows.forEach((r, i) => add(r[0], { src: "gaia_dr3", i }, "Gaia DR3"));
  data.seti.rows.forEach((r, i) => add(r[0].replace("HIP", "HIP "), { src: "seti", i }, "SETI"));
  data.refuted.rows.forEach((r, i) => add(r[0], { src: "refuted", i }, "bị bác"));
  if (data.gcvs) {
    // tên thường gọi của vài sao biến quang nổi tiếng → mã GCVS
    const nick = { "omi Cet": "Mira", "bet Per": "Algol", "del Cep": "Delta Cephei", "alf Ori": "Betelgeuse", "R CrB": "R Coronae Borealis",
                   "eta Car": "Eta Carinae", "chi Cyg": "Chi Cygni", "khi Cyg": "Chi Cygni", "RR Lyr": "RR Lyrae", "bet Lyr": "Sheliak (beta Lyrae)", "eps Aur": "Epsilon Aurigae" };
    data.gcvs.rows.forEach((r, i) => { add(r[0], { src: "gcvs", i }, "sao biến quang"); if (nick[r[0]]) add(nick[r[0]], { src: "gcvs", i }, `sao biến quang (${r[0]})`); });
  }
  if (data.untracked) data.untracked.rows.forEach((r, i) => { const k = r[col("untracked", "sunlike")] ? "chưa theo dõi, giống Mặt Trời" : "chưa theo dõi";
    add(r[col("untracked", "hip")], { src: "untracked", i }, k); add(`Gaia DR3 ${r[0]}`, { src: "untracked", i }, k); });
  sky.stars.forEach((s, i) => { add(s[5], { src: "star", i }, "sao sáng"); add(s[6], { src: "star", i }, "sao sáng"); add(`HIP ${s[4]}`, { src: "star", i }, "sao sáng"); });
}

let searchHits = [], searchActive = 0;
function runSearch(q) {
  const box = $("search-results"), key = q.toLowerCase().replace(/\s+/g, "");
  if (key.length < 2) { box.style.display = "none"; return; }
  const starts = [], contains = [], seen = new Set();
  for (const e of searchIndex) {
    const id = `${e[2].src}:${e[2].i}`;
    if (seen.has(id)) continue;
    if (e[0].startsWith(key)) { starts.push(e); seen.add(id); } else if (contains.length < 40 && e[0].includes(key)) { contains.push(e); seen.add(id); }
    if (starts.length > 40) break;
  }
  searchHits = [...starts.sort((a, b) => a[0].length - b[0].length), ...contains].slice(0, 40); searchActive = 0;
  box.innerHTML = searchHits.length ? searchHits.map((e, k) => `<div data-k="${k}" class="${k === 0 ? "active" : ""}"><span>${esc(e[1])}</span><span class="kind">${e[3]}</span></div>`).join("")
                                    : `<div class="muted">Không tìm thấy</div>`;
  box.style.display = "block";
  box.querySelectorAll("[data-k]").forEach((d) => d.addEventListener("mousedown", () => pickHit(+d.dataset.k)));
}
function pickHit(k) { const e = searchHits[k]; if (!e) return; $("search-results").style.display = "none"; $("search").value = e[1]; select(e[2]); }

// ------------------------------------------------------------------ điều khiển
function toggleDisplay(key, val) { show[key] = val; const el = document.querySelector(`[data-display="${key}"]`); if (el) el.checked = val; state.dirty = true; }

function buildPanels() {
  $("layer-list").innerHTML = LAYERS.map((l) => `<label class="check-row"><input type="checkbox" data-layer="${l.id}" ${l.on ? "checked" : ""} ${l.missing ? "disabled" : ""}>` +
    `<span class="swatch ${l.ring ? "ring" : ""}" style="background:${l.color};border-color:${l.color}"></span><span>${l.label}</span>` +
    `<span class="count">${l.missing ? "chưa dựng" : (l.count || 0).toLocaleString("vi-VN")}</span></label>`).join("");
  $("layer-list").querySelectorAll("input").forEach((el) => el.addEventListener("change", () => { LAYER[el.dataset.layer].on = el.checked; state.dirty = true; }));
  $("display-list").innerHTML = DISPLAY.map(([k, label]) => `<label class="check-row"><input type="checkbox" data-display="${k}" ${show[k] ? "checked" : ""}><span>${label}</span></label>`).join("");
  $("display-list").querySelectorAll("input").forEach((el) => el.addEventListener("change", () => toggleDisplay(el.dataset.display, el.checked)));
  $("goto-buttons").innerHTML = GOTO.map(([n], k) => `<button data-goto="${k}">${n}</button>`).join("");
  $("goto-buttons").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
    const [n, ra, dec, fov] = GOTO[+b.dataset.goto];
    if (ra != null) { setupFrame(); const h = altazOf(ra, dec); state.az = h.az; state.alt = h.alt; state.fov = fov; if (h.alt < 0) toggleDisplay("ground", false); state.dirty = true; return; }
    const key = n.toLowerCase().replace(/\s+/g, ""), e = searchIndex.find((x) => x[0] === key);
    if (e) { select(e[2]); state.fov = fov; }
  }));
  const m = data.meta, c = m.criteria;
  $("criteria").innerHTML = `Sao song sinh Mặt Trời: Teff ${c.teff[0]}–${c.teff[1]} K, M ${c.mass.join("–")} M☉, R ${c.rad.join("–")} R☉, [Fe/H] ${c.met.join("…")}, logg ${c.logg.join("–")}, tuổi ${c.age.join("–")} tỷ năm; ` +
    `hành tinh đá R ≤ 1,5 R⊕ (hoặc M ≤ 5 M⊕); vùng có thể sống bảo thủ (Kopparapu 2013). Sao đôi / nhiều sao cũng không đạt (Mặt Trời là sao đơn).<br>` +
    `<b>Kết quả: ${m.passed} thiên thể đạt.</b> "Không đạt" chủ yếu vì chưa đo được (transit Trái Đất quanh sao như Mặt Trời chỉ sâu ~84 ppm), không có nghĩa là không có.<br>` +
    (data.untracked ? `<b>Chưa được theo dõi (≤ 50 pc):</b> ${(objs.untracked.n + objs.untracked_sun.n + objs.untracked_faint.n).toLocaleString("vi-VN")} / ${Object.values(data.untracked.stats).reduce((s, v) => s + v["đã theo dõi"] + v["chưa"], 0).toLocaleString("vi-VN")} sao Gaia DR3; ` +
      `tin được và đủ sáng (G < 12): ${(objs.untracked.n + objs.untracked_sun.n).toLocaleString("vi-VN")}, trong đó ${objs.untracked_sun.n} sao giống Mặt Trời. Theo loại (chưa / tổng): ${Object.entries(data.untracked.stats).map(([k, v]) => `${k} ${v["chưa"]}/${v["chưa"] + v["đã theo dõi"]}`).join("; ")}.<br>` : "") +
    `Dữ liệu dựng lúc ${m.built}.`;
}

function setTimeInput() {
  const loc = new Date(state.time + state.tz * 3600000);
  $("time").value = loc.toISOString().slice(0, 16);
}

function bindControls() {
  $("time").addEventListener("change", () => { const v = $("time").value; if (v) { state.time = Date.parse(v + ":00Z") - state.tz * 3600000; state.dirty = true; } });
  $("tz").addEventListener("change", () => { state.tz = +$("tz").value || 0; setTimeInput(); state.dirty = true; });
  $("speed").addEventListener("change", () => { state.speed = +$("speed").value; });
  $("now").addEventListener("click", () => { state.time = Date.now(); setTimeInput(); state.dirty = true; });
  $("lat").addEventListener("change", () => { state.lat = +$("lat").value; state.dirty = true; $("disp-place").textContent = placeName(); });
  $("lon").addEventListener("change", () => { state.lon = +$("lon").value; state.dirty = true; $("disp-place").textContent = placeName(); });
  $("hanoi").addEventListener("click", () => { state.lat = 21.0285; state.lon = 105.8542; $("lat").value = state.lat; $("lon").value = state.lon; $("disp-place").textContent = placeName(); state.dirty = true; });
  document.querySelectorAll("[data-alt]").forEach((b) => b.addEventListener("click", () => { state.az = +b.dataset.az; state.alt = +b.dataset.alt; state.fov = state.alt === 90 ? 198 : 100; state.dirty = true; }));
  $("zoom-in").addEventListener("click", () => zoom(1 / 1.6));
  $("zoom-out").addEventListener("click", () => zoom(1.6));
  $("zoom-all").addEventListener("click", () => { state.az = 0; state.alt = 90; state.fov = 198; state.dirty = true; });
  const s = $("search");
  s.addEventListener("input", () => runSearch(s.value));
  s.addEventListener("keydown", (e) => {
    const box = $("search-results");
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { searchActive = Math.max(0, Math.min(searchHits.length - 1, searchActive + (e.key === "ArrowDown" ? 1 : -1))); box.querySelectorAll("[data-k]").forEach((d) => d.classList.toggle("active", +d.dataset.k === searchActive)); e.preventDefault(); }
    if (e.key === "Enter") pickHit(searchActive);
    if (e.key === "Escape") box.style.display = "none";
  });
  s.addEventListener("blur", () => setTimeout(() => { $("search-results").style.display = "none"; }, 150));

  // kéo để xoay, cuộn để phóng to, bấm để chọn
  let drag = null;
  canvas.addEventListener("pointerdown", (e) => { drag = { x: e.offsetX, y: e.offsetY, moved: 0 }; canvas.setPointerCapture(e.pointerId); canvas.classList.add("dragging"); });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.offsetX - drag.x, dy = e.offsetY - drag.y; drag.moved += Math.abs(dx) + Math.abs(dy); drag.x = e.offsetX; drag.y = e.offsetY;
    const rad = 1 / K / DEG;  // độ trên mỗi pixel gần tâm (×½ hệ số phép chiếu nổi)
    state.alt = Math.max(-90, Math.min(90, state.alt + dy * rad * 0.5 * 2));
    state.az = state.az - dx * rad / Math.max(0.25, Math.cos(state.alt * DEG));
    state.dirty = true;
  });
  canvas.addEventListener("pointerup", (e) => {
    canvas.classList.remove("dragging");
    if (drag && drag.moved < 4) clickPick(e.offsetX, e.offsetY);
    drag = null;
  });
  canvas.addEventListener("wheel", (e) => { e.preventDefault(); zoom(Math.exp(e.deltaY * 0.0015), e.offsetX, e.offsetY); }, { passive: false });
  window.addEventListener("resize", resize);
}

function placeName() {
  const near = Math.abs(state.lat - 21.0285) < 0.05 && Math.abs(state.lon - 105.8542) < 0.05;
  return near ? "Hà Nội" : `${nf(Math.abs(state.lat), 2)}°${state.lat >= 0 ? "B" : "N"}, ${nf(Math.abs(state.lon), 2)}°${state.lon >= 0 ? "Đ" : "T"}`;
}

function zoom(factor, sx = W / 2, sy = H / 2) {
  setupFrame();
  const before = unproject(sx, sy);
  state.fov = Math.max(0.005, Math.min(220, state.fov * factor));
  setupFrame();
  const after = unproject(sx, sy);
  const ang = (v) => ({ alt: Math.asin(Math.max(-1, Math.min(1, v[2]))) / DEG, az: Math.atan2(v[1], v[0]) / DEG });
  const a = ang(before), b = ang(after);
  if (Math.abs(state.alt) < 89) { let d = a.az - b.az; d = ((d + 540) % 360) - 180; state.az += d; }
  state.alt = Math.max(-90, Math.min(90, state.alt + a.alt - b.alt));
  state.dirty = true;
}

function clickPick(x, y) {
  let best = null, bd = 1e9;
  for (const p of picks) {
    const d = Math.hypot(p[0] - x, p[1] - y) - p[4] * 0.6;
    if (Math.hypot(p[0] - x, p[1] - y) < 10 && d < bd) { bd = d; best = p; }
  }
  if (best) select(objRef(best[2], best[3]), false);
}

/** Thông số qua đường dẫn, ví dụ #q=Kepler-452&fov=3&t=2026-12-23T19:00&lat=21.03&lon=105.85&az=0&alt=90&ground=0 */
function applyHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  if (p.has("lat")) { state.lat = +p.get("lat"); $("lat").value = state.lat; }
  if (p.has("lon")) { state.lon = +p.get("lon"); $("lon").value = state.lon; }
  if (p.has("tz")) { state.tz = +p.get("tz"); $("tz").value = state.tz; }
  if (p.has("t")) { const t = Date.parse(p.get("t") + ":00Z"); if (!Number.isNaN(t)) state.time = t - state.tz * 3600000; }
  if (p.has("ground")) toggleDisplay("ground", p.get("ground") !== "0");
  setTimeInput(); $("disp-place").textContent = placeName();
  if (p.has("q")) {
    const key = p.get("q").toLowerCase().replace(/\s+/g, ""), e = searchIndex.find((x) => x[0] === key) || searchIndex.find((x) => x[0].startsWith(key));
    if (e) select(e[2]);
  }
  if (p.has("az")) state.az = +p.get("az");
  if (p.has("alt")) state.alt = +p.get("alt");
  if (p.has("fov")) state.fov = +p.get("fov");
  state.dirty = true;
}

// ------------------------------------------------------------------ vòng lặp
let last = performance.now();
function loop(now) {
  if (state.speed) { state.time += (now - last) * state.speed; state.dirty = true; if (Math.random() < 0.05) setTimeInput(); }
  last = now;
  if (state.dirty && sky) { state.dirty = false; draw(); }
  requestAnimationFrame(loop);
}

(async function main() {
  resize(); bindControls(); setTimeInput();
  try {
    await loadAll();
  } catch (e) {
    $("loading").textContent = "Không tải được dữ liệu. Chạy scripts/08_sky_web.py rồi mở web qua một HTTP server (python -m http.server -d web).";
    return;
  }
  sky.conLinesV = sky.con_lines.map((seg) => { const a = []; for (const [ra, dec] of seg) a.push(...unit(ra, dec)); return a; });
  sky.milkyWayV = sky.milky_way.map(([lv, pts]) => { const a = []; for (const [ra, dec] of pts) a.push(...unit(ra, dec)); return [lv, a]; });
  buildPanels();
  if (typeof initNews === "function") initNews();
  applyHash();
  $("loading").style.display = "none";
  state.dirty = true;
  requestAnimationFrame(loop);
})();
