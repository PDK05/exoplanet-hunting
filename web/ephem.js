"use strict";
/* Lịch thiên văn gọn cho tab "Hệ Mặt Trời": vị trí hành tinh, Mặt Trăng, vệ tinh lớn và hướng nhìn từ bề mặt một thiên thể.
   Nguồn: phần tử quỹ đạo gần đúng của JPL (Standish, 1800–2050), Mặt Trăng (Astronomical Almanac, chính xác thấp ~0,3°),
   trục quay và kinh tuyến gốc IAU WGCCRE, vệ tinh khớp từ JPL Horizons (data/moons.json, scripts/11_moon_elements.py).
   Không đụng tới DOM. Kiểm chứng với Horizons: node scripts/test_ephem.mjs */
(function (root) {
  const D = Math.PI / 180, AU = 149597870.7, C = 299792.458, OBL = 23.43928 * D;
  const sin = (x) => Math.sin(x * D), cos = (x) => Math.cos(x * D);
  const add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const len = (a) => Math.sqrt(dot(a, a));
  const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const matVec = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
  const tMatVec = (m, v) => [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]];
  const matMul = (A, B) => { const o = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o.push(A[3 * i] * B[j] + A[3 * i + 1] * B[3 + j] + A[3 * i + 2] * B[6 + j]); return o; };

  // a (AU), e, i, L, cận điểm, nút lên (độ) + tốc độ mỗi thế kỷ
  const EL = {
    mercury: [[0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593], [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081]],
    venus: [[0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255], [0.0000039, -0.00004107, -0.0007889, 58517.81538729, 0.00268329, -0.27769418]],
    emb: [[1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0], [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0]],
    mars: [[1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891], [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343]],
    jupiter: [[5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909], [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106]],
    saturn: [[9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448], [-0.0012506, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794]],
    uranus: [[19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.9542763, 74.01692503], [-0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589]],
    neptune: [[30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574], [0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664]],
  };

  // bán kính xích đạo, cực (km); V(1,0); hệ số pha (cấp sao / độ, k2: / độ²)
  const BODIES = {
    sun: { name: "Mặt Trời", r: 695700, rp: 695700, color: "#fff4d0" },
    mercury: { name: "Sao Thủy", r: 2440.5, rp: 2438.3, h: -0.6, k: 0.033, color: "#b8b0a8" },
    venus: { name: "Sao Kim", r: 6051.8, rp: 6051.8, h: -4.38, k: -0.001, k2: 1.9e-4, color: "#fff2cf" },
    earth: { name: "Trái Đất", r: 6378.1, rp: 6356.8, h: -3.99, k: -0.001, k2: 2.05e-4, color: "#8fc0ff" },
    moon: { name: "Mặt Trăng", r: 1738.1, rp: 1736, h: 0.21, k: 0.026, color: "#d8d4cc" },
    mars: { name: "Sao Hỏa", r: 3396.2, rp: 3376.2, h: -1.6, k: 0.016, color: "#ff9a6a" },
    jupiter: { name: "Sao Mộc", r: 71492, rp: 66854, h: -9.4, k: 0.005, color: "#ffe6c0" },
    saturn: { name: "Sao Thổ", r: 60268, rp: 54364, h: -8.9, k: 0.02, color: "#f5dfa0" },
    uranus: { name: "Sao Thiên Vương", r: 25559, rp: 24973, h: -7.1, k: 0.002, color: "#b0ecf0" },
    neptune: { name: "Sao Hải Vương", r: 24764, rp: 24341, h: -6.9, k: 0.002, color: "#7fa4ff" },
  };
  const PLANETS = ["mercury", "venus", "earth", "mars", "jupiter", "saturn", "uranus", "neptune"];
  let MOONS = [];

  /** ngày TDB kể từ J2000, từ mốc thời gian UTC (ms) */
  const days = (ms) => ms / 86400000 + 2440587.5 - 2451545 + 69.184 / 86400;
  const ecl2eq = (v) => [v[0], v[1] * Math.cos(OBL) - v[2] * Math.sin(OBL), v[1] * Math.sin(OBL) + v[2] * Math.cos(OBL)];

  function kepler(id, d) {
    const T = d / 36525, [q, r] = EL[id], [a, e, i, L, w, O] = q.map((x, k) => x + r[k] * T);
    const m = ((L - w) % 360) * D; let E = m + e * Math.sin(m);
    for (let k = 0; k < 8; k++) E -= (E - e * Math.sin(E) - m) / (1 - e * Math.cos(E));
    const x = a * (Math.cos(E) - e), y = a * Math.sqrt(1 - e * e) * Math.sin(E), u = w - O;
    const X = x * cos(u) - y * sin(u), Y = x * sin(u) + y * cos(u);
    return scale(ecl2eq([X * cos(O) - Y * cos(i) * sin(O), X * sin(O) + Y * cos(i) * cos(O), Y * sin(i)]), AU);
  }

  /** Mặt Trăng so với tâm Trái Đất, km, J2000 */
  function moonGeo(d) {
    const T = d / 36525;
    const lon = 218.32 + 481267.881 * T + 6.29 * sin(135 + 477198.87 * T) - 1.27 * sin(259.3 - 413335.36 * T) + 0.66 * sin(235.7 + 890534.22 * T)
      + 0.21 * sin(269.9 + 954397.74 * T) - 0.19 * sin(357.5 + 35999.05 * T) - 0.11 * sin(186.5 + 966404.03 * T) - 1.39697 * T;  // trừ tuế sai → J2000
    const lat = 5.13 * sin(93.3 + 483202.02 * T) + 0.28 * sin(228.2 + 960400.89 * T) - 0.28 * sin(318.3 + 6003.15 * T) - 0.17 * sin(217.6 - 407332.21 * T);
    const par = 0.9508 + 0.0518 * cos(135 + 477198.87 * T) + 0.0095 * cos(259.3 - 413335.36 * T) + 0.0078 * cos(235.7 + 890534.22 * T) + 0.0028 * cos(269.9 + 954397.74 * T);
    const r = 6378.14 / sin(par);
    return scale(ecl2eq([cos(lat) * cos(lon), cos(lat) * sin(lon), sin(lat)]), r);
  }

  /** vị trí nhật tâm, km, J2000 xích đạo */
  function helio(id, d) {
    if (id === "sun") return [0, 0, 0];
    if (id === "earth") return add(kepler("emb", d), moonGeo(d), -0.0121506);
    if (id === "moon") return add(kepler("emb", d), moonGeo(d), 1 - 0.0121506);
    return kepler(id, d);
  }

  /** cực Bắc IAU (RA, Dec) và góc kinh tuyến gốc W, độ */
  function rotation(id, d) {
    const T = d / 36525;
    switch (id) {
      case "mercury": return [281.0103 - 0.0328 * T, 61.4155 - 0.0049 * T, 329.5988 + 6.1385108 * d];
      case "venus": return [272.76, 67.16, 160.2 - 1.4813688 * d];
      case "earth": return [-0.641 * T, 90 - 0.557 * T, 190.147 + 360.9856235 * d];
      case "mars": return [317.68143 - 0.1061 * T, 52.8865 - 0.0609 * T, 176.63 + 350.89198226 * d];
      case "jupiter": return [268.056595 - 0.006499 * T, 64.495303 + 0.002413 * T, 284.95 + 870.536 * d];
      case "saturn": return [40.589 - 0.036 * T, 83.537 - 0.004 * T, 38.9 + 810.7939024 * d];
      case "uranus": return [257.311, -15.175, 203.81 - 501.1600928 * d];
      case "neptune": { const N = 357.85 + 52.316 * T; return [299.36 + 0.7 * sin(N), 43.46 - 0.51 * cos(N), 249.978 + 541.1397757 * d - 0.48 * sin(N)]; }
      case "moon": {
        const e = [125.045 - 0.0529921 * d, 250.089 - 0.1059842 * d, 260.008 + 13.0120009 * d, 176.625 + 13.3407154 * d, 357.529 + 0.9856003 * d, 311.589 + 26.4057084 * d, 134.963 + 13.064993 * d];
        return [269.9949 + 0.0031 * T - 3.8787 * sin(e[0]) - 0.1204 * sin(e[1]) + 0.07 * sin(e[2]) - 0.0172 * sin(e[3]),
          66.5392 + 0.013 * T + 1.5419 * cos(e[0]) + 0.0239 * cos(e[1]) - 0.0278 * cos(e[2]) + 0.0068 * cos(e[3]),
          38.3213 + 13.17635815 * d - 1.4e-12 * d * d + 3.561 * sin(e[0]) + 0.1208 * sin(e[1]) - 0.0642 * sin(e[2]) + 0.0158 * sin(e[3]) + 0.0252 * sin(e[4]) - 0.0066 * sin(e[5]) - 0.0047 * sin(e[6])];
      }
    }
    throw new Error("Không có trục quay cho " + id);
  }

  /** ma trận J2000 → hệ xích đạo của thiên thể (x: nút lên, z: cực Bắc) */
  function equatorMatrix(ra, dec) {
    const x = [-sin(ra), cos(ra), 0], z = [cos(dec) * cos(ra), cos(dec) * sin(ra), sin(dec)];
    return [...x, z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0], ...z];
  }
  const rotZ = (a) => [cos(a), sin(a), 0, -sin(a), cos(a), 0, 0, 0, 1];

  /** vệ tinh so với tâm hành tinh mẹ, km, J2000 */
  function moonOffset(m, d) {
    const L = m.L0 + m.n * d, w = m.w0 + m.dw * d, O = m.O0 + m.dO * d, M = L - w;
    let E = M; for (let k = 0; k < 6; k++) E = M + m.e * Math.sin(E);
    const x = m.a * (Math.cos(E) - m.e), y = m.a * Math.sqrt(1 - m.e * m.e) * Math.sin(E), u = w - O;
    const X = x * Math.cos(u) - y * Math.sin(u), Y = x * Math.sin(u) + y * Math.cos(u), ci = Math.cos(m.i);
    const POLE = { mars: [317.681, 52.887], jupiter: [268.057, 64.495], saturn: [40.589, 83.537], uranus: [257.311, -15.175], neptune: [299.36, 43.46] }[m.planet];
    return tMatVec(equatorMatrix(...POLE), [X * Math.cos(O) - Y * ci * Math.sin(O), X * Math.sin(O) + Y * ci * Math.cos(O), Y * Math.sin(m.i)]);
  }

  /** Người quan sát đứng tại (lat địa lý, lon Đông) trên thiên thể id. M: J2000 → (Bắc, Đông, Thiên đỉnh). */
  function observer(id, lat, lon, ms) {
    const d = days(ms), b = BODIES[id], [ra, dec, W] = rotation(id, d);
    const fixed = matMul(rotZ(W), equatorMatrix(ra, dec));                 // J2000 → gắn với thiên thể
    const sf = sin(lat), cf = cos(lat);
    const M = matMul([-sf, 0, cf, 0, 1, 0, cf, 0, sf], matMul(rotZ(lon), fixed));
    const N = b.r * b.r / Math.sqrt((b.r * cf) ** 2 + (b.rp * sf) ** 2);
    const local = [N * cf * cos(lon), N * cf * sin(lon), N * (b.rp / b.r) ** 2 * sf];
    return { id, d, lat, lon, M, fixed, local, pos: add(helio(id, d), tMatVec(fixed, local)) };
  }

  const altaz = (h) => ({ alt: Math.asin(Math.max(-1, Math.min(1, h[2]))) / D, az: (Math.atan2(h[1], h[0]) / D + 360) % 360 });

  /** Hướng, kích thước, pha, độ sáng của một thiên thể nhìn từ người quan sát (đã trừ thời gian ánh sáng đi). */
  function look(o, body, posAt) {
    let v, r, lt = 0;
    for (let k = 0; k < 3; k++) { v = add(posAt(o.d - lt / 86400), o.pos, -1); r = len(v); lt = r / C; }
    const dir = scale(v, 1 / r), sunV = scale(add(o.pos, v), -1), sr = len(sunV);   // từ thiên thể tới Mặt Trời
    const out = { ...body, dir, r, lt, size: 2 * Math.asin(Math.min(1, body.r / r)) / D, hor: matVec(o.M, dir) };
    Object.assign(out, altaz(out.hor));
    if (body.id === "sun") { out.mag = -26.74 + 5 * Math.log10(r / AU); return out; }
    out.phase = Math.acos(Math.max(-1, Math.min(1, dot(sunV, scale(v, -1)) / (sr * r)))) / D;
    out.lit = (1 + cos(out.phase)) / 2;
    out.sunDir = scale(sunV, 1 / sr);
    out.mag = out.h + 5 * Math.log10(sr / AU * r / AU) + (out.k ?? 0.02) * out.phase + (out.k2 || 0) * out.phase ** 2;
    return out;
  }

  /** Mọi thiên thể Hệ Mặt Trời nhìn từ người quan sát: Mặt Trời, hành tinh, vệ tinh của hành tinh đang đứng. */
  function bodiesFrom(o) {
    const list = ["sun", ...PLANETS, "moon"].filter((id) => id !== o.id).map((id) => look(o, { id, ...BODIES[id] }, (d) => helio(id, d)));
    for (const m of MOONS) if (m.planet === o.id)
      // hành tinh mẹ coi như đứng yên trong lúc ánh sáng đi (dưới vài giây): dùng cùng thời điểm d của người quan sát
      list.push(look(o, { id: m.name, name: m.name, r: m.r, h: m.h, k: 0.02, color: "#dcd6cc", err: m.err_deg, isMoon: true }, (d) => add(helio(o.id, o.d), moonOffset(m, d))));
    return list;
  }

  /** Giờ Mặt Trời thật tại chỗ (0–24): 12 giờ khi Mặt Trời qua kinh tuyến. Chiều quay ngược thì đổi dấu. */
  function solarTime(o, sun) {
    const f = matVec(o.fixed, sun.dir), lonSun = Math.atan2(f[1], f[0]) / D;
    const retro = o.id === "venus" || o.id === "uranus" ? -1 : 1;
    return (((12 + retro * (o.lon - lonSun) / 15) % 24) + 24) % 24;
  }

  /** kinh, vĩ độ nơi Mặt Trời ở thiên đỉnh (để tô ngày / đêm trên bản đồ) */
  function subsolar(id, ms) {
    const d = days(ms), [ra, dec, W] = rotation(id, d), f = matVec(matMul(rotZ(W), equatorMatrix(ra, dec)), scale(helio(id, d), -1));
    return { lat: Math.asin(f[2] / len(f)) / D, lon: Math.atan2(f[1], f[0]) / D };
  }

  root.Ephem = { BODIES, PLANETS, setMoons: (m) => { MOONS = m; }, observer, bodiesFrom, solarTime, subsolar, matVec, tMatVec, add, len, scale, dot, altaz };
})(typeof window === "undefined" ? globalThis : window);
