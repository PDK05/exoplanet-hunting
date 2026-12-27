"use strict";
/* Tab "Hệ Mặt Trời": (1) đứng trên hành tinh khác nhìn trời, chọn chỗ đứng trên bản đồ; (2) ảnh thật mới nhất kèm giờ chụp.
   Tính toán: ephem.js. Dùng chung nền sao, chòm sao, Ngân Hà và hàm phụ của app.js. */
(function () {
  const E = Ephem, TAU = 2 * Math.PI;
  const HANOI_TZ = 7;
  // trời: màu ban ngày (thiên đỉnh, chân trời), màu mặt đất; clear = nhìn thấy sao ban ngày (không khí quyển)
  const WORLDS = {
    mercury: { name: "Sao Thủy", clear: true, ground: "#4b4540", note: "Không có khí quyển đáng kể: trời đen cả ban ngày. Một ngày Mặt Trời dài 176 ngày Trái Đất.",
      sites: [["Hố Kuiper", -11.3, -31.4], ["Bồn địa Caloris", 31.5, 162.7], ["Cực Bắc", 89, 0]] },
    venus: { name: "Sao Kim", opaque: true, day: ["#b5702a", "#d99a4e"], ground: "#5a3a1e", note: "Mây axit che kín: đứng ở bề mặt không bao giờ thấy sao, Mặt Trời chỉ là vùng trời sáng hơn. Tắt \"Khí quyển\" để xem trên mây có gì. Mặt Trời mọc ở hướng Tây.",
      sites: [["Venera 13", -7.5, 303], ["Dãy Maxwell", 65.2, 3.3], ["Maat Mons", 0.5, 194.6]] },
    moon: { name: "Mặt Trăng", clear: true, ground: "#55534f", note: "Không có khí quyển: trời đen cả ban ngày. Trái Đất gần như đứng yên một chỗ trên trời; đứng ở nửa khuất thì không bao giờ thấy.",
      sites: [["Apollo 11", 0.674, 23.473], ["Apollo 17", 20.19, 30.77], ["Cực Nam", -89, 0], ["Nửa khuất: Hằng Nga 4", -45.46, 177.6]] },
    mars: { name: "Sao Hỏa", day: ["#a5835f", "#d3a878"], dusk: "#7f9bc0", ground: "#6b3a22", note: "Bụi làm trời ban ngày màu nâu vàng, còn quanh Mặt Trời lặn lại xanh. Phobos mọc ở hướng Tây, khoảng hai lần mỗi ngày.",
      sites: [["Xe Perseverance", 18.44, 77.4], ["Xe Curiosity", -4.8, 137.4], ["Olympus Mons", 18.65, 226.2], ["Valles Marineris", -14, 300], ["Cực Bắc", 89, 0]] },
    jupiter: { name: "Sao Mộc", gas: true, day: ["#8b9bb0", "#d8c7a8"], ground: "#8a6a48", sites: [["Xích đạo", 0, 0], ["Vĩ độ 45° Bắc", 45, 0], ["Vĩ độ Vết Đỏ Lớn", -22, 0]] },
    saturn: { name: "Sao Thổ", gas: true, day: ["#9aa4a8", "#e0cd98"], ground: "#8f7c4c", ring: true, note: "Vành đai vắt ngang trời như một cầu vồng khổng lồ. Đứng đúng xích đạo thì vành chỉ còn là một vạch mảnh qua thiên đỉnh.",
      sites: [["Vĩ độ 20° Bắc", 20, 0], ["Xích đạo", 0, 0], ["Vĩ độ 40° Nam", -40, 0], ["Lục giác cực Bắc", 78, 0]] },
    uranus: { name: "Sao Thiên Vương", gas: true, day: ["#6fb7c4", "#b5e4e6"], ground: "#4f8a90", note: "Trục quay nằm ngang: mỗi cực có 42 năm ngày rồi 42 năm đêm.", sites: [["Xích đạo", 0, 0], ["Cực Bắc (IAU)", 89, 0], ["Cực Nam (IAU)", -89, 0]] },
    neptune: { name: "Sao Hải Vương", gas: true, day: ["#3f63b8", "#86a6e0"], ground: "#2c4482", note: "Mặt Trời ở đây chỉ còn là một điểm cực sáng.", sites: [["Xích đạo", 0, 0], ["Vĩ độ 45° Nam", -45, 0]] },
  };
  const GAS_NOTE = "Không có mặt đất: đây là góc nhìn tưởng tượng từ ngay trên đỉnh mây. Kinh độ chỉ là quy ước, vì các dải mây trôi.";

  const st = { id: "mars", lat: 18.44, lon: 77.4, time: Date.now(), speed: 0, az: 90, alt: 25, fov: 110, sel: null, dirty: true, atm: true, cons: true, names: true, follow: false };
  const cv = $("sol-sky"), g = cv.getContext("2d"), mapC = $("sol-map"), mg = mapC.getContext("2d");
  let W = 0, H = 0, K = 1, cam = null, obs = null, list = [], hits = [], started = false, visible = false, last = 0, lastPanel = 0, panelDue = false;
  const maps = {};

  // ---------------------------------------------------------------- chiếu
  function resizeSky() {
    const r = window.devicePixelRatio || 1; W = cv.clientWidth; H = cv.clientHeight;
    cv.width = Math.round(W * r); cv.height = Math.round(H * r); g.setTransform(r, 0, 0, r, 0, 0);
    const mw = mapC.clientWidth; mapC.width = Math.round(mw * r); mapC.height = Math.round(mw / 2 * r); mg.setTransform(r, 0, 0, r, 0, 0);
    st.dirty = true;
  }
  function setCam() {
    const a = st.alt * DEG, z = st.az * DEG;
    const f = [Math.cos(a) * Math.cos(z), Math.cos(a) * Math.sin(z), Math.sin(a)], r = [-Math.sin(z), Math.cos(z), 0];
    cam = { f, r, s: [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]] };
    K = (Math.min(W, H) / 2) / (2 * Math.tan(st.fov * DEG / 4));
  }
  function pr(h) {  // (Bắc, Đông, Thiên đỉnh) → màn hình
    const c = E.dot(cam.f, h); if (c < -0.95) return null;
    const k = 2 * K / (1 + c); return [W / 2 + k * E.dot(cam.r, h), H / 2 - k * E.dot(cam.s, h)];
  }
  function unpr(x, y) {
    const X = (x - W / 2) / K, Y = (H / 2 - y) / K, p = X * X + Y * Y, z = (4 - p) / (4 + p), a = X * (1 + z) / 2, b = Y * (1 + z) / 2;
    return E.add(E.add(E.scale(cam.r, a), cam.s, b), cam.f, z);
  }
  const toHor = (x, y, z) => E.matVec(obs.M, [x, y, z]);
  const inView = (p, m = 10) => p && p[0] > -m && p[0] < W + m && p[1] > -m && p[1] < H + m;
  const mix = (a, b, t) => { const h = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)); const A = h(a), B = h(b); return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(",")})`; };

  function path(pts) {
    g.beginPath(); let pen = false, prev = null;
    for (const p of pts) {
      if (!p || Math.abs(p[0]) > 1e4 || Math.abs(p[1]) > 1e4 || (prev && Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 1500)) { pen = false; prev = p; continue; }
      pen ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); pen = true; prev = p;
    }
  }
  const spread = (v) => { const o = []; for (let i = 0; i < v.length; i += 3) o.push(pr(toHor(v[i], v[i + 1], v[i + 2]))); return o; };

  // ---------------------------------------------------------------- vẽ trời
  function drawSky() {
    if (!W || !sky || !sky.starV) return;
    const w = WORLDS[st.id];
    obs = E.observer(st.id, st.lat, st.lon, st.time); list = E.bodiesFrom(obs);
    const sun = list[0];
    if (st.follow && st.sel) { const b = list.find((x) => x.id === st.sel); if (b) { st.az = b.az; st.alt = b.alt; } }
    setCam(); hits = [];
    // ban ngày = 1, đêm = 0; hoàng hôn từ −10° tới +6°
    const air = st.atm && !w.clear, day = air ? Math.max(0, Math.min(1, (sun.alt + 10) / 16)) : 0;
    const starA = !air ? 1 : w.opaque ? 0 : Math.max(0, 1 - day * 1.7);
    g.fillStyle = "#04060c"; g.fillRect(0, 0, W, H);

    if (starA > 0) {
      g.globalAlpha = starA;
      for (const [lv, pts] of sky.milkyWayV || []) {
        g.beginPath(); let ok = true;
        for (let i = 0; i < pts.length; i += 3) { const p = pr(toHor(pts[i], pts[i + 1], pts[i + 2])); if (!p || Math.abs(p[0]) > 1e4 || Math.abs(p[1]) > 1e4) { ok = false; break; } i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }
        if (ok) { g.fillStyle = `rgba(150,170,220,${0.028 + lv * 0.006})`; g.fill(); }
      }
      if (st.cons) {
        g.strokeStyle = "rgba(91,127,191,0.45)"; g.lineWidth = 1;
        for (const seg of sky.conLinesV) { path(spread(seg)); g.stroke(); }
        if (st.names) {
          g.font = "italic 12px system-ui"; g.textAlign = "center"; g.fillStyle = "rgba(159,182,230,0.6)";
          for (const c of sky.con_names) { const h = toHor(...unit(c[3], c[4])); if (h[2] < 0) continue; const p = pr(h); if (inView(p, 0)) g.fillText(c[2] || c[1], p[0], p[1]); }
          g.textAlign = "left";
        }
      }
      const v = sky.starV.v, boost = Math.max(0, Math.log2(120 / st.fov)) * 0.35;
      for (let i = 0; i < sky.starV.n; i++) {
        const h = toHor(v[3 * i], v[3 * i + 1], v[3 * i + 2]); if (h[2] < -0.01) continue;
        const p = pr(h); if (!inView(p, 3)) continue;
        const s = sky.stars[i], rad = Math.max(0.5, (6.6 - s[2]) * 0.5 + boost);
        g.fillStyle = bvColor(s[3]); g.globalAlpha = starA * Math.min(1, 0.4 + (6.5 - s[2]) * 0.12);
        g.beginPath(); g.arc(p[0], p[1], rad, 0, TAU); g.fill();
        if (s[5] && st.names && (s[2] < 1.3 || st.fov < 40 && s[2] < 3)) { g.font = "11px system-ui"; g.fillStyle = "#c9d2e6"; g.fillText(s[5], p[0] + rad + 3, p[1] - 3); }
      }
      g.globalAlpha = 1;
    }
    if (air && (day > 0 || w.opaque)) {
      const zen = pr([0, 0, 1]), hz = pr([Math.cos(st.az * DEG), Math.sin(st.az * DEG), 0]) || [W / 2, H];
      const y0 = zen && Math.abs(zen[1]) < 1e4 ? zen[1] : -H, gr = g.createLinearGradient(0, y0, 0, Math.abs(hz[1] - y0) < 1 ? y0 + H : hz[1]);
      const lum = w.opaque ? 0.12 + 0.88 * day : day;
      gr.addColorStop(0, mix("#04060c", w.day[0], lum)); gr.addColorStop(1, mix("#04060c", w.day[1], lum));
      g.globalAlpha = w.opaque ? 1 : Math.min(1, day * 1.15); g.fillStyle = gr; g.fillRect(0, 0, W, H); g.globalAlpha = 1;
      const sp = pr(sun.hor);
      if (sp && sun.alt > -10) {
        const R = K * (w.opaque ? 1.6 : 0.9), low = Math.max(0, 1 - Math.abs(sun.alt) / 14), glow = g.createRadialGradient(sp[0], sp[1], 0, sp[0], sp[1], R);
        const col = w.dusk && low > 0.3 ? "170,200,240" : "255,240,205";
        glow.addColorStop(0, `rgba(${col},${0.75 * Math.max(day, 0.35)})`); glow.addColorStop(0.25, `rgba(${col},${0.25 * Math.max(day, 0.35)})`); glow.addColorStop(1, `rgba(${col},0)`);
        g.fillStyle = glow; g.fillRect(0, 0, W, H);
      }
    }
    if (w.ring) drawRings(sun, air ? 1 - 0.55 * day : 1);
    if (!(air && w.opaque)) {
      // xa vẽ trước, gần vẽ sau để che đúng thứ tự
      for (const b of [...list].sort((a, c) => c.r - a.r)) drawBody(b, starA, day, air);
    }
    drawGround(w, sun, air);
    drawMarks();
  }

  /** Vành Sao Thổ: chia ô theo bán kính và góc, bỏ ô nằm trong bóng hành tinh. */
  function drawRings(sun, alpha) {
    const bands = [[74658, 91975, 0.16], [91975, 104500, 0.6], [104500, 117507, 0.75], [117507, 122340, 0.07], [122340, 133410, 0.5], [133750, 136780, 0.45]];
    const sf = E.matVec(obs.fixed, sun.dir), R = E.BODIES.saturn.r;                    // hướng Mặt Trời trong hệ gắn với Sao Thổ
    const sameSide = Math.sign(sf[2]) === Math.sign(obs.lat || 1), N = 240;
    const P = (r, a) => { const f = E.add([r * Math.cos(a), r * Math.sin(a), 0], obs.local, -1), l = E.len(f); return E.matVec(obs.M, E.tMatVec(obs.fixed, E.scale(f, 1 / l))); };
    for (const [r0, r1, op] of bands) {
      const lit = new Path2D(), dark = new Path2D(), rm = (r0 + r1) / 2;
      for (let k = 0; k < N; k++) {
        const a = k / N * TAU, b = (k + 1.03) / N * TAU, q = [P(r0, a), P(r1, a), P(r1, b), P(r0, b)];
        if (q.every((h) => h[2] < 0)) continue;
        const s = q.map(pr); if (s.some((p) => !p || Math.abs(p[0]) > 6000 || Math.abs(p[1]) > 6000)) continue;
        const c = [rm * Math.cos(a), rm * Math.sin(a), 0], along = E.dot(c, sf), shadow = along < 0 && E.len(E.add(c, sf, -along)) < R;
        const t = shadow ? dark : lit; t.moveTo(...s[0]); t.lineTo(...s[1]); t.lineTo(...s[2]); t.lineTo(...s[3]); t.closePath();
      }
      // mặt không được chiếu sáng: vành B dày thành tối, vành thưa lọt sáng
      g.globalAlpha = alpha * (sameSide ? op : op > 0.55 ? 0.15 : op * 0.7); g.fillStyle = "#e9d6a8"; g.fill(lit);
      g.globalAlpha = alpha * 0.05; g.fill(dark); g.globalAlpha = 1;
    }
  }

  function drawBody(b, starA, day, air) {
    if (b.alt < -b.size) return;
    const p = pr(b.hor); if (!inView(p, 200)) return;
    const c = E.dot(cam.f, b.hor), k = 2 * K / (1 + c), disc = k * Math.sin(b.size / 2 * DEG);   // bán kính thật trên màn hình
    if (b.id === "sun") {
      const r = Math.max(disc, 3.5), gl = g.createRadialGradient(p[0], p[1], r * 0.6, p[0], p[1], r + 38);
      gl.addColorStop(0, "rgba(255,250,230,0.95)"); gl.addColorStop(0.15, "rgba(255,238,190,0.45)"); gl.addColorStop(1, "rgba(255,230,170,0)");
      g.fillStyle = gl; g.beginPath(); g.arc(p[0], p[1], r + 38, 0, TAU); g.fill();
      g.fillStyle = "#fffdf2"; g.beginPath(); g.arc(p[0], p[1], r, 0, TAU); g.fill();
    } else {
      const lim = air ? 6.5 - 11 * day : 6.5;                                       // ban ngày chỉ thấy vật rất sáng
      if (b.mag > lim && disc < 2 && st.fov > 15) return;
      if (disc >= 2) {
        // pha: nửa vành sáng + nửa elip, xoay về phía Mặt Trời
        const to = E.add(b.dir, b.sunDir, 0.02), q = pr(E.matVec(obs.M, E.scale(to, 1 / E.len(to))));
        const ang = q ? Math.atan2(q[1] - p[1], q[0] - p[0]) : 0, sh = Math.cos(b.phase * DEG);
        g.save(); g.translate(p[0], p[1]); g.rotate(ang);
        g.fillStyle = day > 0.5 ? "rgba(120,110,100,0.35)" : "#15171d"; g.beginPath(); g.arc(0, 0, disc, 0, TAU); g.fill();
        g.fillStyle = b.color; g.beginPath(); g.arc(0, 0, disc, -Math.PI / 2, Math.PI / 2); g.ellipse(0, 0, disc * Math.abs(sh), disc, 0, Math.PI / 2, -Math.PI / 2, sh < 0); g.fill();
        g.restore();
      } else {
        g.globalAlpha = Math.max(0.35, air ? 1 - day * 0.4 : 1); g.fillStyle = b.color; g.beginPath(); g.arc(p[0], p[1], Math.max(1.6, Math.min(5.5, 3.6 - b.mag * 0.45)), 0, TAU); g.fill(); g.globalAlpha = 1;
      }
    }
    if (st.names) { g.font = "600 12px system-ui"; g.fillStyle = b.id === "sun" ? "#ffe9a8" : "#ffe14d"; g.strokeStyle = "rgba(0,0,0,0.85)"; g.lineWidth = 3; g.lineJoin = "round"; const x = p[0] + Math.max(disc, 5) + 5; g.strokeText(b.name, x, p[1] + 4); g.fillText(b.name, x, p[1] + 4); }
    hits.push([p[0], p[1], Math.max(disc, 10), b.id]);
    if (b.id === st.sel) { g.strokeStyle = "#7dff8a"; g.lineWidth = 1.5; g.beginPath(); g.arc(p[0], p[1], Math.max(disc, 5) + 6, 0, TAU); g.stroke(); }
  }

  function drawGround(w, sun, air) {
    const pts = []; for (let a = 0; a < 360; a += 2) { const p = pr([Math.cos(a * DEG), Math.sin(a * DEG), 0]); if (p && Math.hypot(...p) < 1e6) pts.push(p); }
    if (pts.length < 3) return;
    const lit = Math.max(0.16, Math.min(1, 0.2 + Math.max(0, Math.sin(sun.alt * DEG)) * 0.9 + (air ? 0.12 : 0)));
    g.fillStyle = mix("#050505", w.ground, lit);
    const [A, B, C] = [pts[0], pts[Math.floor(pts.length / 3)], pts[Math.floor(2 * pts.length / 3)]];
    const d = 2 * (A[0] * (B[1] - C[1]) + B[0] * (C[1] - A[1]) + C[0] * (A[1] - B[1]));
    const n = (q) => q[0] ** 2 + q[1] ** 2;
    if (Math.abs(st.alt) < 0.3 || Math.abs(d) < 1) {                                   // chân trời thẳng
      const y = pr([Math.cos(st.az * DEG), Math.sin(st.az * DEG), 0])[1]; g.fillRect(0, y, W, H - y + 1); return;
    }
    const ux = (n(A) * (B[1] - C[1]) + n(B) * (C[1] - A[1]) + n(C) * (A[1] - B[1])) / d, uy = (n(A) * (C[0] - B[0]) + n(B) * (A[0] - C[0]) + n(C) * (B[0] - A[0])) / d;
    g.beginPath(); if (st.alt > 0) g.rect(0, 0, W, H);                                 // nhìn lên: đất ở ngoài vòng tròn chân trời
    g.arc(ux, uy, Math.hypot(A[0] - ux, A[1] - uy), 0, TAU); g.fill("evenodd");
  }

  function drawMarks() {
    g.font = "bold 14px system-ui"; g.textAlign = "center";
    ["BẮC", "ĐB", "ĐÔNG", "ĐN", "NAM", "TN", "TÂY", "TB"].forEach((nm, k) => {
      const a = k * 45 * DEG, p = pr([Math.cos(a) * 0.9986, Math.sin(a) * 0.9986, -0.052]);
      if (inView(p, -8)) { g.fillStyle = k % 2 ? "#aab4c8" : "#ffd27a"; g.fillText(nm, p[0], p[1] + 10); }
    });
    const z = pr([0, 0, 1]); if (inView(z, 0)) { g.fillStyle = "rgba(255,255,255,0.7)"; g.font = "11px system-ui"; g.fillText("+ thiên đỉnh", z[0], z[1]); }
    g.textAlign = "left";
  }

  // ---------------------------------------------------------------- bản đồ chọn chỗ đứng
  const wrap = (l) => ((l + 540) % 360 + 360) % 360 - 180;
  function drawMap() {
    const w = mapC.clientWidth, h = w / 2, im = maps[st.id] || (maps[st.id] = Object.assign(new Image(), { onload: () => { st.dirty = true; }, src: `img/planets/${st.id}.jpg` }));
    mg.fillStyle = "#222"; mg.fillRect(0, 0, w, h); if (im.complete && im.naturalWidth) mg.drawImage(im, 0, 0, w, h);
    const s = E.subsolar(st.id, st.time), X = (l) => (wrap(l) + 180) / 360 * w, Y = (l) => (90 - l) / 180 * h;
    // đêm: tô từng ô 3°
    mg.fillStyle = "rgba(0,0,16,0.55)"; mg.beginPath(); const n = 120, sd = Math.sin(s.lat * DEG), cd = Math.cos(s.lat * DEG);
    for (let j = 0; j < 60; j++) { const la = (90 - (j + 0.5) * 3) * DEG; let run = -1;
      for (let i = 0; i <= n; i++) { const night = i < n && Math.sin(la) * sd + Math.cos(la) * cd * Math.cos((-180 + (i + 0.5) * 3 - s.lon) * DEG) < 0;
        if (night && run < 0) run = i; if (!night && run >= 0) { mg.rect(run / n * w, Math.round(j / 60 * h), (i - run) / n * w, Math.round((j + 1) / 60 * h) - Math.round(j / 60 * h)); run = -1; } } }
    mg.fill();
    mg.fillStyle = "#ffe14d"; mg.beginPath(); mg.arc(X(s.lon), Y(s.lat), 5, 0, TAU); mg.fill();
    const x = X(st.lon), y = Y(st.lat); mg.strokeStyle = "#000"; mg.lineWidth = 4;
    for (const pass of [0, 1]) { if (pass) { mg.strokeStyle = "#7dff8a"; mg.lineWidth = 2; } mg.beginPath(); mg.arc(x, y, 6, 0, TAU); mg.moveTo(x - 11, y); mg.lineTo(x - 3, y); mg.moveTo(x + 3, y); mg.lineTo(x + 11, y); mg.moveTo(x, y - 11); mg.lineTo(x, y - 3); mg.moveTo(x, y + 3); mg.lineTo(x, y + 11); mg.stroke(); }
  }

  // ---------------------------------------------------------------- bảng bên phải
  const hm = (h) => { const m = Math.floor(h * 60) % 1440; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
  const angSize = (d) => d >= 1 ? `${nf(d, 2)}°` : d * 60 >= 1 ? `${nf(d * 60, 1)}′` : `${nf(d * 3600, 1)}″`;
  const ltText = (s) => s < 60 ? `${nf(s, s < 1 ? 3 : 1)} giây` : s < 3600 ? `${Math.floor(s / 60)} phút ${Math.round(s % 60)} giây` : `${Math.floor(s / 3600)} giờ ${Math.round(s % 3600 / 60)} phút`;
  const compass = (az) => ["Bắc", "Đông Bắc", "Đông", "Đông Nam", "Nam", "Tây Nam", "Tây", "Tây Bắc"][Math.round(az / 45) % 8];
  const vn = (ms) => new Date(ms + HANOI_TZ * 3600000).toISOString();
  const setTime = () => { if (document.activeElement !== $("sol-time")) $("sol-time").value = vn(st.time).slice(0, 19); };

  function panel() {
    const sun = list[0]; if (!sun) return;
    const w = WORLDS[st.id];
    $("sol-place").textContent = `${w.name}: ${nf(Math.abs(st.lat), 2)}° ${st.lat >= 0 ? "Bắc" : "Nam"}, ${nf(((st.lon % 360) + 360) % 360, 2)}° Đông`;
    $("sol-local").textContent = `${hm(E.solarTime(obs, sun))} · ${sun.alt > 0 ? "ban ngày" : sun.alt > -10 && !w.clear ? "chạng vạng" : "ban đêm"}`;
    $("sol-fov").textContent = fmtFov(st.fov);
    $("sol-stats").textContent = `Mặt Trời ${sun.alt >= 0 ? "cao" : "dưới chân trời"} ${nf(Math.abs(sun.alt), 1)}° · to bằng ${nf(sun.size / 0.533, 2)} lần nhìn từ Trái Đất · ${vn(st.time).slice(0, 19).replace("T", " ")} giờ Việt Nam`;
    $("sol-list").innerHTML = [...list].sort((a, b) => (b.alt > 0) - (a.alt > 0) || a.mag - b.mag).map((b) =>
      `<button type="button" class="sol-row${b.id === st.sel ? " on" : ""}${b.alt > 0 ? "" : " down"}" data-b="${esc(b.id)}"><b>${esc(b.name)}</b><span>${b.alt > 0 ? `cao ${nf(b.alt, 0)}° · ${compass(b.az)}` : "dưới chân trời"}</span></button>`).join("");
    const b = list.find((x) => x.id === st.sel);
    $("sol-info").innerHTML = !b ? `<p class="muted">Bấm một thiên thể trên trời hoặc trong danh sách.</p>` : `<h3>${esc(b.name)}</h3>` + tr([
      ["Độ cao · phương vị", `${nf(b.alt, 2)}° · ${nf(b.az, 2)}° (${compass(b.az)})`], ["Kích thước trên trời", `${angSize(b.size)} (Mặt Trăng nhìn từ Trái Đất: 31′)`],
      ["Khoảng cách", b.r > 1e6 ? `${nf(b.r / 1e6, 1)} triệu km` : `${nf(b.r, 0)} km`], ["Ánh sáng đi mất", ltText(b.lt)],
      ["Phần được chiếu sáng", b.id === "sun" ? null : `${nf(b.lit * 100, 0)}%`], ["Cấp sao (gần đúng)", nf(b.mag, 1)], ["Sai số vị trí tối đa của mô hình", b.err > 0.2 ? `${nf(b.err, 1)}° (tính từ tâm hành tinh)` : null]]);
  }

  function gotoWorld(id, lat, lon) {
    st.id = id; const s = WORLDS[id].sites[0]; st.lat = lat ?? s[1]; st.lon = wrap(lon ?? s[2]); st.sel = null; st.follow = false; $("sol-follow").checked = false;
    document.querySelectorAll("[data-world]").forEach((b) => b.classList.toggle("on", b.dataset.world === id));
    $("sol-sites").innerHTML = WORLDS[id].sites.map(([n], i) => `<button type="button" data-site="${i}">${esc(n)}</button>`).join("");
    $("sol-note").textContent = [WORLDS[id].gas && GAS_NOTE, WORLDS[id].note].filter(Boolean).join(" ");
    syncPos();
  }
  function syncPos() { $("sol-lat").value = +st.lat.toFixed(3); $("sol-lon").value = +(((st.lon % 360) + 360) % 360).toFixed(3); lastPanel = 0; st.dirty = true; }
  function lookAt(b) { st.az = b.az; st.alt = Math.max(-10, Math.min(90, b.alt)); st.dirty = true; }

  function bind() {
    $("sol-worlds").innerHTML = Object.entries(WORLDS).map(([k, w]) => `<button type="button" data-world="${k}">${w.name}</button>`).join("");
    $("sol-worlds").addEventListener("click", (e) => { const b = e.target.closest("[data-world]"); if (b) gotoWorld(b.dataset.world); });
    $("sol-sites").addEventListener("click", (e) => { const b = e.target.closest("[data-site]"); if (!b) return; const s = WORLDS[st.id].sites[+b.dataset.site]; st.lat = s[1]; st.lon = wrap(s[2]); syncPos(); });
    let mdrag = false; const pick = (e) => { const r = mapC.getBoundingClientRect(); st.lon = Math.max(-180, Math.min(179.99, (e.clientX - r.left) / r.width * 360 - 180)); st.lat = Math.max(-89.9, Math.min(89.9, 90 - (e.clientY - r.top) / r.height * 180)); syncPos(); };
    mapC.addEventListener("pointerdown", (e) => { mdrag = true; mapC.setPointerCapture(e.pointerId); pick(e); });
    mapC.addEventListener("pointermove", (e) => mdrag && pick(e)); for (const n of ["pointerup", "pointercancel"]) mapC.addEventListener(n, () => { mdrag = false; });
    $("sol-lat").addEventListener("change", () => { st.lat = Math.max(-89.9, Math.min(89.9, +$("sol-lat").value || 0)); syncPos(); });
    $("sol-lon").addEventListener("change", () => { st.lon = wrap(+$("sol-lon").value || 0); syncPos(); });
    $("sol-time").addEventListener("change", () => { const t = Date.parse($("sol-time").value + "Z"); if (Number.isNaN(t)) return; st.time = Math.max(Date.UTC(1900, 0, 1), Math.min(Date.UTC(2050, 0, 1), t - HANOI_TZ * 3600000)); $("sol-time").blur(); setTime(); lastPanel = 0; st.dirty = true; });
    $("sol-now").addEventListener("click", () => { st.time = Date.now(); setTime(); lastPanel = 0; st.dirty = true; });
    $("sol-speed").addEventListener("change", () => { st.speed = +$("sol-speed").value; });
    for (const [id, k] of [["sol-atm", "atm"], ["sol-cons", "cons"], ["sol-names", "names"], ["sol-follow", "follow"]]) $(id).addEventListener("change", () => { st[k] = $(id).checked; st.dirty = true; });
    $("sol-dirs").addEventListener("click", (e) => { const b = e.target.closest("[data-saz]"); if (!b) return; st.az = +b.dataset.saz; st.alt = +b.dataset.salt; st.fov = st.alt === 90 ? 185 : 110; st.follow = $("sol-follow").checked = false; st.dirty = true; });
    $("sol-list").addEventListener("click", (e) => { const r = e.target.closest("[data-b]"); if (!r) return; st.sel = r.dataset.b; const b = list.find((x) => x.id === st.sel); if (b && b.alt > 0) lookAt(b); lastPanel = 0; st.dirty = true; });
    let drag = null;
    cv.addEventListener("pointerdown", (e) => { drag = { x: e.offsetX, y: e.offsetY, m: 0 }; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener("pointermove", (e) => {
      if (!drag) return; const dx = e.offsetX - drag.x, dy = e.offsetY - drag.y; drag.x = e.offsetX; drag.y = e.offsetY; drag.m += Math.abs(dx) + Math.abs(dy);
      if (drag.m < 4) return; if (st.follow) st.follow = $("sol-follow").checked = false;
      st.alt = Math.max(-60, Math.min(90, st.alt + dy / K / DEG)); st.az -= dx / K / DEG / Math.max(0.25, Math.cos(st.alt * DEG)); st.dirty = true;
    });
    cv.addEventListener("pointerup", (e) => {
      if (drag && drag.m < 4) { const h = hits.filter((q) => Math.hypot(q[0] - e.offsetX, q[1] - e.offsetY) < q[2] + 4).sort((a, b) => Math.hypot(a[0] - e.offsetX, a[1] - e.offsetY) - Math.hypot(b[0] - e.offsetX, b[1] - e.offsetY))[0]; st.sel = h ? h[3] : null; lastPanel = 0; st.dirty = true; }
      drag = null;
    });
    cv.addEventListener("pointercancel", () => { drag = null; });
    const zoomBy = (f) => { st.fov = Math.max(0.02, Math.min(200, st.fov * f)); lastPanel = 0; st.dirty = true; };
    cv.addEventListener("wheel", (e) => { e.preventDefault(); const f = Math.exp(e.deltaY * 0.0015), a = E.altaz(unpr(e.offsetX, e.offsetY)); zoomBy(f); setCam(); const b = E.altaz(unpr(e.offsetX, e.offsetY)); if (!st.follow && Math.abs(st.alt) < 85) { st.az += ((a.az - b.az + 540) % 360) - 180; st.alt = Math.max(-60, Math.min(90, st.alt + a.alt - b.alt)); } }, { passive: false });
    $("sol-in").addEventListener("click", () => zoomBy(1 / 1.6)); $("sol-out").addEventListener("click", () => zoomBy(1.6));
    window.addEventListener("resize", () => visible && resizeSky());
    document.querySelectorAll("[data-sub]").forEach((b) => b.addEventListener("click", () => sub(b.dataset.sub)));
    $("sol-reload").addEventListener("click", loadPhotos);
    $("sol-photos").addEventListener("click", (e) => { const b = e.target.closest("[data-stand]"); if (!b) return; const [la, lo, t] = b.dataset.stand.split(","); sub("stand"); gotoWorld("mars", +la, +lo); st.time = +t; st.speed = 0; $("sol-speed").value = "0"; setTime(); obs = E.observer("mars", st.lat, st.lon, st.time); lookAt(E.bodiesFrom(obs)[0]); if (st.alt < 15) st.alt = 25; });
  }

  let photosLoaded = 0;
  function sub(name) {
    document.querySelectorAll("[data-sub]").forEach((b) => b.classList.toggle("on", b.dataset.sub === name));
    $("sol-stand").hidden = name !== "stand"; $("sol-photo-view").hidden = name !== "photos"; $("sol-panel").hidden = name !== "stand";
    if (name === "photos") { if (Date.now() - photosLoaded > 5 * 60000) loadPhotos(); } else resizeSky();
  }

  // ---------------------------------------------------------------- ảnh thật mới nhất
  const getJSON = async (u) => { const r = await fetch(u, { signal: AbortSignal.timeout(25000), cache: "no-store" }); if (!r.ok) throw new Error(`máy chủ trả lỗi ${r.status}`); return r.json(); };
  const imgOK = (u) => new Promise((ok) => { const i = new Image(), t = setTimeout(() => { i.src = ""; ok(false); }, 12000); i.onload = () => { clearTimeout(t); ok(i.naturalWidth > 50); }; i.onerror = () => { clearTimeout(t); ok(false); }; i.src = u; });
  const p2 = (x) => String(x).padStart(2, "0");
  /** thử lùi từng mốc 10 phút tới khi gặp ảnh có thật */
  async function latestSlot(url, test, skip = 1, tries = 18) {
    const base = Math.floor(Date.now() / 600000) * 600000;
    for (let k = skip; k < tries; k++) { const d = new Date(base - k * 600000), u = url(d); if (await test(u)) return { url: u, t: d.getTime() }; }
    throw new Error("không thấy ảnh trong 3 giờ qua");
  }
  const suviTime = (s) => Date.parse(s.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, "$1-$2-$3T$4:$5:$6Z"));
  async function suvi(band) {
    const l = await getJSON(`https://services.swpc.noaa.gov/products/animations/suvi-primary-${band}.json`), u = l[l.length - 1].url, m = u.match(/_s(\w+Z)_e(\w+Z)_/);
    return { url: "https://services.swpc.noaa.gov" + u, t: suviTime(m[1]), t2: suviTime(m[2]) };
  }
  const M20 = { MCZ: "Mastcam-Z", NAVCAM: "Navcam", FRONT_HAZ: "Hazcam trước", REAR_HAZ: "Hazcam sau", PIXL: "PIXL (cận cảnh đá)", SUPERCAM: "SuperCam", SHERLOC: "SHERLOC (cận cảnh đá)", SKYCAM: "Camera trời", HELI: "trực thăng Ingenuity" };
  // ảnh chụp từ Trái Đất: danh sách dò sẵn bằng scripts/12_latest_images.py
  let latest = null;
  const fromList = async (id) => { const j = await (latest || (latest = getJSON("data/latest.json"))), b = j.bodies[id]; if (!b) throw new Error("chưa dò được ảnh"); return { url: b.images[0].url, day: b.date, images: b.images, page: b.page, checked: Date.parse(j.checked) }; };
  const alpo = (id, body, note) => ({ body, title: "Chụp qua kính thiên văn trên mặt đất", by: "ALPO-Japan", note, get: () => fromList(id) });
  /** ảnh phong cảnh: camera dẫn đường hoặc Mastcam-Z màu thường, nhìn gần ngang; bỏ khung hiệu chuẩn (1264 px, hướng xuống bảng màu) và kính lọc */
  const isView = (i) => { const c = i.camera, el = parseFloat(i.extended.mastEl); return (/NAVCAM/.test(c.instrument) || /ZCAM_[LR]0_RGB/.test(c.filter_name)) && el > -25 && el < 12 && !/^\(1264,/.test(i.extended.dimension); };
  async function percy(keep) {
    for (const page of [0, 1, 2, 3, 4]) {
      const j = await getJSON(`https://mars.nasa.gov/rss/api/?feed=raw_images&category=mars2020&feedtype=json&num=100&page=${page}&order=sol+desc`);
      const l = j.images.filter((i) => i.sample_type === "Full" && i.date_taken_utc && keep(i)); if (!l.length) continue;
      const x = l.reduce((a, b) => a.date_taken_utc > b.date_taken_utc ? a : b), k = Object.keys(M20).find((q) => x.camera.instrument.includes(q));
      return { url: x.image_files.large || x.image_files.medium, t: Date.parse(x.date_taken_utc + "Z"), extra: `Sol ${x.sol} · camera ${k ? M20[k] : x.camera.instrument}`, page: x.link };
    }
    throw new Error("chưa có ảnh");
  }
  const SOURCES = [
    { body: "Mặt Trời", title: "Khí quyển Mặt Trời, 304 Å (cực tím)", by: "Kính SUVI, vệ tinh GOES-19 (NOAA)", note: "Màu gán: mắt người không thấy cực tím. Ảnh ghép từ các lần phơi sáng trong khoảng thời gian ghi ở trên.", page: "https://www.swpc.noaa.gov/products/goes-solar-ultraviolet-imager-suvi", lt: "khoảng 8 phút 20 giây", get: () => suvi(304) },
    { body: "Mặt Trời", title: "Vành nhật hoa, 171 Å (cực tím)", by: "Kính SUVI, vệ tinh GOES-19 (NOAA)", note: "Màu gán. Cho thấy các vòng khí nóng gần 1 triệu độ.", page: "https://www.swpc.noaa.gov/products/goes-solar-ultraviolet-imager-suvi", lt: "khoảng 8 phút 20 giây", get: () => suvi(171) },
    { body: "Mặt Trời", title: "Bề mặt thấy được và vết đen", by: "HMI, tàu SDO (NASA)", note: "Máy chủ NASA không cho trang web đọc giờ chụp, nên xem giờ in ở góc dưới bên trái ảnh (năm tháng ngày _ giờ phút giây, UTC). Màu cam là màu gán.", page: "https://sdo.gsfc.nasa.gov/data/", lt: "khoảng 8 phút 20 giây",
      get: async () => { const u = "https://sdo.gsfc.nasa.gov/assets/img/latest/latest_1024_HMIIC.jpg?t=" + Math.floor(Date.now() / 600000); if (!await imgOK(u)) throw new Error("máy chủ SDO không trả ảnh"); return { url: u, t: null }; } },
    // ảnh cần ~20 phút mới xong; mốc mới hơn máy chủ trả ảnh giữ chỗ "No Image" mà trang không phân biệt được, nên bắt đầu từ mốc 30 phút trước
    { body: "Trái Đất", title: "Nửa có Việt Nam", by: "Himawari-9 (JMA / NICT)", scan: true, note: "Vệ tinh quét cả đĩa từ Bắc xuống Nam mất gần 10 phút, nên giờ ghi là lúc bắt đầu đợt quét. Ban đêm ảnh màu thật sẽ tối đen.", page: "https://himawari8.nict.go.jp/",
      get: () => latestSlot((d) => `https://himawari8.nict.go.jp/img/D531106/1d/550/${d.getUTCFullYear()}/${p2(d.getUTCMonth() + 1)}/${p2(d.getUTCDate())}/${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}00_0_0.png`, imgOK, 3) },
    { body: "Trái Đất", title: "Nửa châu Mỹ", by: "GOES-19 (NOAA)", scan: true, note: "Ban ngày gần màu thật; ban đêm là ảnh hồng ngoại ghép với ánh đèn thành phố có sẵn. Giờ ghi là mốc bắt đầu đợt quét.", page: "https://www.star.nesdis.noaa.gov/goes/fulldisk.php?sat=G19",
      get: () => latestSlot((d) => `https://cdn.star.nesdis.noaa.gov/GOES19/ABI/FD/GEOCOLOR/${d.getUTCFullYear()}${String(Math.floor((d - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400000)).padStart(3, "0")}${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}_GOES19-ABI-FD-GEOCOLOR-1808x1808.jpg`, (u) => fetch(u, { method: "HEAD", signal: AbortSignal.timeout(12000) }).then((r) => r.ok, () => false), 2) },
    { body: "Trái Đất", title: "Cả Trái Đất từ 1,5 triệu km", by: "EPIC, tàu DSCOVR (NASA / NOAA)", note: "Gần màu mắt thấy. Các kênh màu chụp lần lượt cách nhau vài phút. Thường công bố trễ vài ngày.", page: "https://epic.gsfc.nasa.gov/", lt: "khoảng 5 giây",
      get: async () => { const l = await getJSON("https://epic.gsfc.nasa.gov/api/natural"); if (!l.length) throw new Error("chưa có ảnh"); const x = l.reduce((a, b) => a.date > b.date ? a : b); return { url: `https://epic.gsfc.nasa.gov/archive/natural/${x.date.slice(0, 10).replace(/-/g, "/")}/jpg/${x.image}.jpg`, t: Date.parse(x.date.replace(" ", "T") + "Z") }; } },
    { body: "Mặt Trăng", title: "Chụp từ Trái Đất", by: "Flickr", lt: "khoảng 1,3 giây", note: "Nguồn chỉ ghi ngày, không ghi giờ chụp.", get: () => fromList("moon") },
    alpo("jupiter", "Sao Mộc", ""), alpo("saturn", "Sao Thổ", ""), alpo("mars", "Sao Hỏa", "Ảnh cả hành tinh; ảnh trên bề mặt ở các thẻ bên cạnh."),
    { body: "Sao Hỏa", title: "Hố Jezero: ảnh mới nhất", by: "Xe Perseverance (NASA/JPL-Caltech)", site: [18.44, 77.4], note: "Ảnh thô gửi về, chưa chỉnh màu.", page: "https://mars.nasa.gov/mars2020/multimedia/raw-images/",
      get: () => percy(() => true) },
    { body: "Sao Hỏa", title: "Hố Jezero: cảnh quan", by: "Xe Perseverance (NASA/JPL-Caltech)", site: [18.44, 77.4], note: "Ảnh mới nhất nhìn ra xa, bỏ qua ảnh cận cảnh đá và ảnh hiệu chuẩn camera.", page: "https://mars.nasa.gov/mars2020/multimedia/raw-images/",
      get: () => percy(isView) },
    { body: "Sao Hỏa", title: "Hố Gale", by: "Xe Curiosity (NASA/JPL-Caltech)", site: [-4.8, 137.4], note: "Ảnh thô gửi về, chưa chỉnh màu; camera dẫn đường chụp đen trắng.", page: "https://mars.nasa.gov/msl/multimedia/raw-images/",
      get: async () => { const j = await getJSON("https://mars.nasa.gov/api/v1/raw_image_items/?order=sol+desc,date_taken+desc&per_page=100&page=0&condition_1=msl:mission"); let l = j.items.filter((i) => !i.is_thumbnail && i.date_taken); const f = l.filter((i) => i.extended && i.extended.sample_type === "full"); if (f.length) l = f; if (!l.length) throw new Error("chưa có ảnh");
        const x = l.reduce((a, b) => a.date_taken > b.date_taken ? a : b); return { url: x.https_url, t: Date.parse(x.date_taken), extra: `Sol ${x.sol} · ${x.title.replace(/^Sol \d+: /, "")}`, page: "https://mars.nasa.gov" + x.link }; } },
    alpo("venus", "Sao Kim", "Thường chụp qua kính lọc cực tím hoặc hồng ngoại để thấy mây."), alpo("mercury", "Sao Thủy", "Rất khó chụp từ mặt đất vì luôn ở gần Mặt Trời."),
    alpo("uranus", "Sao Thiên Vương", ""), alpo("neptune", "Sao Hải Vương", ""),
  ];
  const fmt = (ms, scan) => `${vn(ms).slice(8, 10)}/${vn(ms).slice(5, 7)}/${vn(ms).slice(0, 4)} ${vn(ms).slice(11, scan ? 16 : 19)}`;
  const utc = (ms, scan) => new Date(ms).toISOString().slice(0, scan ? 16 : 19).replace("T", " ");
  const dayAgo = (d) => { const n = Math.round((Date.parse(new Date().toISOString().slice(0, 10)) - Date.parse(d)) / 86400000); return n <= 0 ? "Hôm nay" : n === 1 ? "Hôm qua" : `${n} ngày trước`; };
  const ago = (ms) => { const m = Math.max(0, Math.round((Date.now() - ms) / 60000)); return m < 60 ? `${m} phút trước` : m < 2880 ? `${Math.floor(m / 60)} giờ ${m % 60} phút trước` : `${Math.floor(m / 1440)} ngày trước`; };

  function loadPhotos() {
    photosLoaded = Date.now(); latest = null;
    $("sol-photos").innerHTML = SOURCES.map((s, i) => `<article class="shot" id="shot-${i}"><div class="shot-img muted">Đang tìm ảnh mới nhất…</div><div class="shot-text"><span class="shot-body">${s.body}</span><h3>${s.title}</h3></div></article>`).join("");
    SOURCES.forEach(async (s, i) => {
      const el = $(`shot-${i}`), me = photosLoaded; let x;
      try { x = await s.get(); } catch (e) { if (me === photosLoaded) el.querySelector(".shot-img").textContent = `Không lấy được ảnh (${e.name === "TimeoutError" ? "quá thời gian chờ" : e.message}). Bấm "Tải lại" để thử lại.`; return; }
      if (me !== photosLoaded) return;
      let light = s.lt;
      if (s.site) { const o = E.observer("mars", ...s.site, x.t), e = E.bodiesFrom(o); light = ltText(e.find((b) => b.id === "earth").lt); x.extra += ` · ${hm(E.solarTime(o, e[0]))} giờ Mặt Trời tại chỗ`; }
      const page = x.page || s.page;
      el.innerHTML = `<a class="shot-img" href="${esc(x.url)}" target="_blank" rel="noopener"><img src="${esc(x.url)}" alt="${esc(s.body + ": " + s.title)}" loading="lazy" referrerpolicy="no-referrer"></a><div class="shot-text"><span class="shot-body">${s.body}</span><h3>${s.title}</h3>` +
        (x.day ? `<div class="shot-time">${x.day.split("-").reverse().join("/")} <small>ngày theo UTC</small></div><div class="small"><b>${dayAgo(x.day)}</b>${s.by === "ALPO-Japan" ? " · giờ chụp (UT) in trên ảnh" : ""}</div>` : x.t == null ? `<div class="shot-time">Giờ chụp in trên ảnh (UTC)</div>` : `<div class="shot-time">${fmt(x.t, s.scan)}${x.t2 ? ` → ${vn(x.t2).slice(11, 19)}` : ""} <small>giờ Việt Nam</small></div><div class="small">${utc(x.t, s.scan)} UTC · <b>${ago(x.t)}</b></div>`) +
        `<div class="small">${x.images ? `<span class="shot-by">${esc(x.images[0].by)}</span> · ` : ""}${esc(s.by)}${x.extra ? " · " + esc(x.extra) : ""}</div>${light ? `<div class="small muted">Ánh sáng từ đó tới Trái Đất: ${light}</div>` : ""}${s.note ? `<div class="small muted">${s.note}</div>` : ""}${x.images && x.images.length > 1 ? `<div class="shot-nav"><button type="button" data-step="-1" aria-label="Ảnh trước">‹</button><span>1 / ${x.images.length} ảnh trong ngày</span><button type="button" data-step="1" aria-label="Ảnh sau">›</button></div>` : ""}<div class="shot-links">${link(page, "Trang nguồn")}${s.site ? `<button type="button" data-stand="${s.site.join(",")},${x.t}">Nhìn trời tại đó, đúng lúc chụp</button>` : ""}</div></div>`;
      const im = el.querySelector("img"); let at = 0;
      if (x.images) {
        const put = () => { im.src = im.parentNode.href = x.images[at].url; el.querySelector(".shot-by").textContent = x.images[at].by; const n = el.querySelector(".shot-nav span"); if (n) n.textContent = `${at + 1} / ${x.images.length} ảnh trong ngày`; };
        el.querySelectorAll("[data-step]").forEach((b) => b.addEventListener("click", () => { at = (at + +b.dataset.step + x.images.length) % x.images.length; put(); }));
        if (Date.now() - x.checked > 3 * 86400000) el.querySelector(".shot-links").insertAdjacentHTML("beforebegin", `<div class="small muted">Danh sách dò lần cuối ${fmt(x.checked, true)}, có thể đã có ảnh mới hơn ở trang nguồn.</div>`);
      }
      im.onerror = () => { if (x.images && x.images.length > 1) { im.alt = "Ảnh này không tải được"; return; } el.querySelector(".shot-img").textContent = "Máy chủ nguồn không trả ảnh."; };
    });
  }

  // ---------------------------------------------------------------- vòng lặp
  function loop(now) {
    if (!visible) return;
    if (st.speed) { st.time += (now - last) * st.speed; if (st.time > Date.UTC(2050, 0, 1)) { st.time = Date.UTC(2050, 0, 1); st.speed = 0; $("sol-speed").value = "0"; } st.dirty = true; }
    last = now;
    if (st.dirty && !$("sol-stand").hidden && sky && sky.milkyWayV) { st.dirty = false; drawSky(); drawMap(); panelDue = true; }
    if (panelDue && obs && (now - lastPanel > 250 || !lastPanel)) { panelDue = false; panel(); setTime(); lastPanel = now; }
    requestAnimationFrame(loop);
  }

  window.showSolar = async function (on) {
    if (!on) { visible = false; return; }
    if (visible) return; visible = true;
    if (!started) { started = true; bind(); gotoWorld("mars"); setTime(); loadJSON("moons.json").then((m) => { E.setMoons(m.moons); lastPanel = 0; st.dirty = true; }).catch(() => { $("sol-note").textContent += " (Không tải được dữ liệu vệ tinh.)"; }); }
    resizeSky(); last = performance.now(); lastPanel = 0; requestAnimationFrame(loop);
  };
})();
