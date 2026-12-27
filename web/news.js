"use strict";
/* Tab Tin tức + trợ lý "Hỏi tình hình". Dùng chung biến của app.js (data, objs, searchIndex, select, state…).
   Trợ lý KHÔNG gọi AI: trả lời bằng quy tắc từ dữ liệu web và bản tin hằng ngày (web/data/news.json, updates.json). */

const normName = (s) => String(s || "").toLowerCase().replace(/[\s\-_.]/g, "");
const fold = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");

// ------------------------------------------------------------------ chuyển tab
function switchTab(tab) {
  document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  $("view-sky").hidden = tab !== "sky";
  $("view-news").hidden = tab !== "news";
  $("view-confirmed").hidden = tab !== "confirmed";
  $("view-solar").hidden = tab !== "solar"; showSolar(tab === "solar");
  if (tab === "sky") { resize(); state.dirty = true; }
  history.replaceState(null, "", tab === "sky" ? location.pathname : `#tab=${tab}`);
}

function gotoObject(name) {
  const key = normName(name);
  const e = searchIndex.find((x) => normName(x[1]) === key) || searchIndex.find((x) => x[0] === key.replace(/[.]/g, ""));
  switchTab("sky");
  if (e) select(e[2]); else { $("search").value = name; runSearch(name); }
}

// ------------------------------------------------------------------ nút "Tóm tắt" cạnh bài báo
let paperIndex = null;  // url / id → bài báo (từ mọi lần quét, kể cả yêu cầu quét)
function paperFor(key) {
  if (!paperIndex) {
    paperIndex = new Map();
    for (const s of (data.updates && data.updates.history) || [])
      for (const p of [...(s.papers || []), ...(s.requests || []).flatMap((q) => q.papers || [])]) { paperIndex.set(p.url, p); paperIndex.set(p.id, p); }
  }
  return paperIndex.get(key);
}
const sumBtn = (key) => (paperFor(key) ? ` <button type="button" class="sum-btn" data-paper="${esc(key)}">Tóm tắt</button><div class="sum-box" hidden></div>` : "");

// Tóm tắt tiếng Việt bằng AI trong trình duyệt cho bài chưa có tóm tắt viết sẵn (lưu tạm trong phiên)
const localSummaries = new Map();
async function aiSummary(p, onText) {
  if (localSummaries.has(p.id)) { onText(localSummaries.get(p.id)); return localSummaries.get(p.id); }
  const txt = await window.AI.ask("Tóm tắt bài báo này bằng tiếng Việt, 2–4 câu cho người không chuyên: bài làm gì, dùng dữ liệu hay kính nào, kết quả chính, mức độ chắc chắn.",
    `Tiêu đề: ${p.title}\nTóm tắt gốc (tiếng Anh): ${p.abstract_en || p.abstract || "không có"}`, onText);
  localSummaries.set(p.id, txt);
  return txt;
}
const canAI = () => window.AI && window.AI.ready;

/** Điền tóm tắt AI vào các chỗ chờ <span class="ai-fill" data-paper="…"> (lần lượt từng bài). */
async function fillAISummaries(root) {
  for (const el of root.querySelectorAll(".ai-fill")) {
    const p = paperFor(el.dataset.paper);
    el.innerHTML = '<span class="muted">AI đang tóm tắt…</span>';
    try { await aiSummary(p, (t) => { el.textContent = t; }); el.insertAdjacentHTML("beforeend", ' <span class="muted small">(AI trên máy bạn)</span>'); }
    catch (e) { el.textContent = "Lỗi AI: " + e.message; }
  }
}

function bindSumButtons(root) {
  root.querySelectorAll(".sum-btn").forEach((b) => b.addEventListener("click", () => {
    const box = b.nextElementSibling, p = paperFor(b.dataset.paper), s = data.paper_summaries && data.paper_summaries[p.id];
    if (!box.hidden) { box.hidden = true; b.textContent = "Tóm tắt"; return; }
    if (s) box.innerHTML = `<b>Tóm tắt (AI, ${esc(s.model)}):</b> ${esc(s.vi)}`;
    else if (canAI()) { box.innerHTML = `<b>Tóm tắt:</b> <span class="ai-fill" data-paper="${esc(p.id)}"></span>`; fillAISummaries(box); }
    else box.innerHTML = `<span class="muted">Chưa có tóm tắt tiếng Việt. Bật AI ở tab Tin tức để AI trên máy bạn tóm tắt ngay. Tóm tắt gốc:</span> ${esc(p.abstract || "không có")}`;
    if (p.venue || p.cited_by != null) box.innerHTML += `<div class="muted small">${esc(p.venue || "")}${p.cited_by != null ? ` · ${p.cited_by} trích dẫn` : ""}</div>`;
    box.hidden = false; b.textContent = "Ẩn tóm tắt";
  }));
}

const objLinks = (names) => (names || []).map((n) => `<span class="obj-link" data-obj="${esc(n)}">${esc(n)}</span>`).join("");
function bindObjLinks(root) {
  root.querySelectorAll(".obj-link").forEach((a) => a.addEventListener("click", () => gotoObject(a.dataset.obj)));
  bindSumButtons(root);
}

// ------------------------------------------------------------------ tin theo vật thể (khung thông tin)
function newsFor(names) {
  const keys = new Set(names.filter(Boolean).map(normName));
  const hit = (objs) => (objs || []).some((o) => keys.has(normName(o)));
  const out = [];
  for (const day of (data.news && data.news.items) || []) for (const it of day.items || []) if (hit(it.objects)) out.push({ date: day.date, title: it.title, summary: it.summary, url: it.url });
  const seen = new Set(out.map((o) => o.url));
  for (const scan of (data.updates && data.updates.history) || []) for (const p of scan.papers || [])
    if (hit(p.objects) && !seen.has(p.url)) { seen.add(p.url); out.push({ date: p.date, title: "Bài báo arXiv", summary: p.title, url: p.url }); }
  return out.sort((a, b) => (a.date < b.date ? 1 : -1));
}

function newsSection(names) {
  const list = newsFor(names);
  if (!list.length) return "";
  return `<div class="sub" style="margin-top:8px">Tin tức và bài báo mới (${list.length}):</div><ul>` +
    list.slice(0, 8).map((n) => `<li><span class="muted">${esc(n.date)}</span> ${esc(n.summary)} ${link(n.url, "nguồn")}${sumBtn(n.url)}</li>`).join("") + "</ul>";
}

// ------------------------------------------------------------------ tab Tin tức
function renderNews() {
  const days = ((data.news && data.news.items) || []).slice().reverse();
  $("news-meta").textContent = days.length ? `${days.length} ngày · mới nhất ${days[0].date}` : "chưa có bản tin";
  $("news-list").innerHTML = days.length ? days.map((d) =>
    `<div class="news-day"><div class="date">${esc(d.date)}</div><div class="headline">${esc(d.headline)}</div>` +
    (d.items || []).map((it) => `<div class="news-item"><b>${esc(it.title)}</b> ${esc(it.summary)}<br>${objLinks(it.objects)} ${it.url ? link(it.url, "nguồn") : ""}${it.url ? sumBtn(it.url) : ""}</div>`).join("") +
    `<div class="muted small">${d.model ? `Tóm tắt bằng AI (${esc(d.model)}, GitHub Models), đã qua duyệt Pull Request.` : "Bản tin dạng liệt kê (không dùng AI)."}</div></div>`).join("")
    : `<p class="muted">Chưa có bản tin. Bản tin được tạo hằng ngày bởi GitHub Actions (scripts/09_daily_scan.py, 10_news_digest.py) và lên web sau khi chủ repo duyệt.</p>`;
  const L = data.updates && data.updates.latest;
  if (L) {
    const rows = [...L.new_planets.map((p) => [p.name, `hành tinh mới quanh ${p.host} (${p.method})`]),
                  ...L.toi_changed.map((t) => [t.name, `đổi phân loại: ${t.note}`]), ...L.toi_new.map((t) => [t.name, "TOI mới"])];
    $("updates-list").innerHTML = `<div class="muted small">Quét lúc ${esc(L.scanned_at)} · NASA ${L.counts.nasa_planets.toLocaleString("vi-VN")} hành tinh, ${L.counts.toi.toLocaleString("vi-VN")} TOI</div>` +
      (rows.length ? rows.map(([n, t]) => `<div class="upd-row">${objLinks([n])} ${esc(t)}</div>`).join("") : `<p class="muted">Không có hành tinh hay TOI mới so với dữ liệu web.</p>`) +
      ((L.requests || []).length ? `<h3 style="margin-top:12px;font-size:15px">Theo yêu cầu quét</h3>` + L.requests.map((q) =>
        `<div class="news-day"><b>${link(`https://github.com/${REPO_SLUG}/issues/${q.issue}`, "#" + q.issue)} ${esc(q.target)}</b>` +
        `${q.kind === "object" && !q.found ? ' <span class="muted">(không có trong dữ liệu web, chỉ tìm arXiv)</span>' : ""}<br>` +
        `<span class="muted small">${(q.planets || []).length} hành tinh NASA, ${(q.tois || []).length} TOI, ${q.papers.length} bài arXiv</span><br>` +
        objLinks((q.planets || []).map((p) => p.pl_name).slice(0, 12)) + objLinks((q.tois || []).map((t) => t.name).slice(0, 8)) +
        q.papers.map((p) => `<div class="paper"><span class="muted">${esc(p.date || "")}${p.venue ? " · " + esc(p.venue) : ""}${p.cited_by != null ? ` · ${p.cited_by} trích dẫn` : ""}</span> ${link(p.url, p.title)}${sumBtn(p.id)}</div>`).join("") + `</div>`).join("") : "");
    const seen = new Set(), papers = [];
    for (const s of data.updates.history.slice().reverse()) for (const p of s.papers) if (!seen.has(p.id)) { seen.add(p.id); papers.push(p); }
    $("papers-list").innerHTML = papers.length ? papers.map((p) => `<div class="paper"><span class="muted">${esc(p.date)}</span> ${link(p.url, p.title)}${sumBtn(p.id)}<br>` +
      `<span class="muted small">${esc(p.authors.join(", "))}</span><br>${objLinks(p.objects)}</div>`).join("") : `<p class="muted">Chưa có.</p>`;
  } else {
    $("updates-list").innerHTML = $("papers-list").innerHTML = `<p class="muted">Chưa có lần quét nào.</p>`;
  }
  bindObjLinks($("view-news"));
  const n = L ? L.new_planets.length + L.toi_new.length + L.toi_changed.length + L.papers.length : 0;
  $("news-badge").textContent = n ? String(n) : "";
  $("header-note").textContent = L ? `Quét gần nhất: ${L.date}` : "";
}

// ------------------------------------------------------------------ tab Đã xác nhận
function renderConfirmed() {
  const items = ((data.confirmed && data.confirmed.items) || []).slice().sort((a, b) => ((a.date || "") < (b.date || "") ? 1 : -1));
  $("confirmed-meta").textContent = items.length ? `${items.length} kết quả` : "";
  $("confirmed-badge").textContent = items.length ? String(items.length) : "";
  $("confirmed-list").innerHTML = items.length ? items.map((c) =>
    `<div class="confirmed-item"><h3>${esc(c.title_vi || c.title)}</h3>` +
    `<div class="muted small">${esc(c.date || "")}${c.venue ? " · " + esc(c.venue) : ""} · ${link(c.url, c.title)}</div>` +
    `<p>${esc(c.summary_vi || "")}</p>` +
    `<div class="quote">Lần đầu: “${esc(c.first)}”</div><div class="quote">Đã xác nhận: “${esc(c.evidence)}”</div>` +
    `${objLinks(c.objects)}<div class="muted small">Đề xuất ${esc(c.proposed || "")} bởi ${esc(c.model || "AI")}, đã được chủ repo duyệt.</div></div>`).join("")
    : `<p class="muted">Chưa có kết quả nào. Đây là chủ ý: tab này chỉ nhận kết quả thật sự đã xác nhận và chưa từng có tiền lệ, ` +
      `ví dụ hành tinh giống Trái Đất đầu tiên được xác nhận quanh sao giống Mặt Trời, hay khí quyển đầu tiên được xác nhận chắc chắn trên một hành tinh đá trong vùng có thể sống. ` +
      `Các tuyên bố như DMS trên K2-18 b (~3σ, bị nhiều nhóm phản bác) sẽ không vào đây.</p>`;
  bindObjLinks($("view-confirmed"));
}

// ------------------------------------------------------------------ trợ lý "Hỏi tình hình" (quy tắc, không AI)
const CHIPS = ["Hôm nay có gì mới?", "Tóm tắt", "Vùng đang xem có gì?", "Tình hình TRAPPIST-1", "Tìm thêm tin vùng đang xem", "Sao giống Mặt Trời chưa ai theo dõi", "Có hành tinh nào đạt chuẩn chưa?", "Trợ lý làm được gì?"];

const chatContext = { papers: [] };  // bài báo vừa liệt kê ở câu trả lời trước (để hiểu "tóm tắt" không kèm tên)

function summarizePapers(keys, label) {
  const papers = [...new Set(keys)].map(paperFor).filter(Boolean);
  if (!papers.length) return "Chưa có bài báo nào để tóm tắt. Thử hỏi \"hôm nay có gì mới?\" hoặc \"tóm tắt TRAPPIST-1\".";
  chatContext.papers = papers.map((p) => p.url);
  const firstSentences = (s, n = 2) => (String(s || "").match(/[^.!?]+[.!?]+/g) || [String(s || "")]).slice(0, n).join(" ");
  let missing = 0;
  const limit = canAI() ? 5 : 8;  // AI tóm tắt từng bài trên máy, nên giới hạn ít hơn cho nhanh
  const items = papers.slice(0, limit).map((p) => {
    const s = data.paper_summaries && data.paper_summaries[p.id];
    let body;
    if (s) body = esc(s.vi);
    else if (canAI()) body = `<span class="ai-fill" data-paper="${esc(p.id)}"></span>`;
    else { missing++; body = `<span class="muted">[chưa có tóm tắt tiếng Việt, trích tóm tắt gốc]</span> ${esc(firstSentences(p.abstract_en || p.abstract))}`; }
    return `<li><b>${esc(p.title)}</b> <span class="muted">(${esc(p.date || "")})</span><br>${body} ${link(p.url, "nguồn")}</li>`;
  });
  return `Tóm tắt ${papers.length > limit ? limit + "/" + papers.length : papers.length} bài ${label}:<ul>${items.join("")}</ul>` +
    (missing ? `<span class="muted small">Muốn tóm tắt tiếng Việt ngay: bấm "Bật AI" bên dưới (AI chạy trên máy bạn), rồi gõ "tóm tắt" lại.</span>` : "");
}

function say(html, who = "bot") {
  const d = document.createElement("div"); d.className = `msg ${who}`; d.innerHTML = html;
  $("chat-log").appendChild(d); bindObjLinks(d); $("chat-log").scrollTop = 1e9;
  if (d.querySelector(".ai-fill") && canAI()) fillAISummaries(d).then(() => { $("chat-log").scrollTop = 1e9; });
}

function findObjectsIn(text) {
  // tìm tên vật thể trong câu: thử các cụm 1–3 từ, khớp chính xác với chỉ mục tìm kiếm
  const words = text.replace(/[?!,;:]/g, " ").split(/\s+/).filter(Boolean), found = new Map();
  for (let n = 3; n >= 1; n--) for (let i = 0; i + n <= words.length; i++) {
    const key = normName(words.slice(i, i + n).join(" "));
    if (key.length < 3) continue;
    const e = searchIndex.find((x) => x[0] === key);
    if (e && !found.has(e[2].src + e[2].i)) found.set(e[2].src + e[2].i, e);
  }
  return [...found.values()].slice(0, 3);
}

function answerObject(e) {
  const ref = e[2], name = nameOf(ref), row = ref.src === "star" ? null : data[ref.src].rows[ref.i];
  const layer = LAYERS.find((l) => objs[l.id] && objs[l.id].ref.some((r) => r.src === ref.src && r.i === ref.i));
  let why = row && row[col(ref.src, "why")] ? row[col(ref.src, "why")] : null;
  if (ref.src === "nasa") why = row[row.length - 1].map((p) => `${p[0]}: ${p[p.length - 1]}`).join("<br>");
  if (ref.src === "untracked") why = "Chưa có trong chương trình săn hành tinh nào (theo các danh sách công khai web đã kiểm tra).";
  const news = newsFor(namesForRef(ref));
  chatContext.papers = news.map((n) => n.url).filter((u) => paperFor(u));
  return `<b>${esc(name)}</b> · ${esc(layer ? layer.label : e[3])}<br>` + (why ? `${ref.src === "nasa" ? why : esc(why)}<br>` : "") +
    (news.length ? `Tin mới: <ul>${news.slice(0, 3).map((n) => `<li>${esc(n.date)}: ${esc(n.summary)} ${link(n.url, "nguồn")}</li>`).join("")}</ul>` : "Chưa có tin mới trong các bản tin. ") +
    `<span class="obj-link" data-obj="${esc(e[1])}">Xem trên bản đồ</span>`;
}

function answerRegion() {
  setupFrame();
  const c = centerRaDec(), rad = Math.min(90, state.fov / 2), counts = [], notable = [];
  for (const l of LAYERS) {
    if (!objs[l.id]) continue;
    let n = 0;
    objs[l.id].ref.forEach((ref, k) => {
      const v = objs[l.id].v, u = unit(c.ra, c.dec);
      const d = Math.acos(Math.max(-1, Math.min(1, v[3 * k] * u[0] + v[3 * k + 1] * u[1] + v[3 * k + 2] * u[2]))) / DEG;
      if (d <= rad) { n++; if (["nasa_rock_hz", "nasa_giant_hz", "untracked_sun", "refuted", "updates"].includes(l.id) && notable.length < 12) notable.push(nameOf(ref)); }
    });
    if (n) counts.push(`${l.label}: <b>${n.toLocaleString("vi-VN")}</b>`);
  }
  const names = new Set(notable.map(normName));
  const news = [];
  for (const day of (data.news && data.news.items) || []) for (const it of day.items || []) if ((it.objects || []).some((o) => names.has(normName(o)))) news.push(`${day.date}: ${esc(it.summary)}`);
  return `Vùng đang xem: tâm RA ${hms(c.ra)}, Dec ${dms(c.dec)}, bán kính ${fmtFov(rad)} (đổi bằng tab Quan sát).<ul>${counts.map((x) => `<li>${x}</li>`).join("") || "<li>Không có vật thể nào.</li>"}</ul>` +
    (notable.length ? `Đáng chú ý: ${objLinks(notable)}<br>` : "") + (news.length ? `Tin liên quan:<ul>${news.slice(0, 4).map((x) => `<li>${x}</li>`).join("")}</ul>` : "");
}

function answerToday() {
  const days = (data.news && data.news.items) || [], L = data.updates && data.updates.latest;
  if (!days.length && !L) return "Chưa có lần quét hằng ngày nào.";
  const d = days[days.length - 1];
  chatContext.papers = d ? (d.items || []).map((it) => it.url).filter((u) => paperFor(u)) : [];
  let html = d ? `<b>Bản tin ${esc(d.date)}:</b> ${esc(d.headline)}<ul>${(d.items || []).slice(0, 5).map((it) => `<li><b>${esc(it.title)}</b> ${esc(it.summary).slice(0, 220)} ${objLinks(it.objects)}</li>`).join("")}</ul>` : "";
  if (L) html += `Lần quét ${esc(L.date)}: ${L.new_planets.length} hành tinh mới, ${L.toi_new.length} TOI mới, ${L.toi_changed.length} TOI đổi phân loại, ${L.papers.length} bài arXiv liên quan. Xem đủ ở tab Tin tức.`;
  return html;
}

function answerUntracked() {
  if (!data.untracked) return "Chưa có dữ liệu sao chưa được theo dõi.";
  const c = data.untracked.cols, rows = data.untracked.rows.filter((r) => r[c.indexOf("sunlike")]).sort((a, b) => a[c.indexOf("dist_pc")] - b[c.indexOf("dist_pc")]);
  return `Có <b>${rows.length}</b> sao giống Mặt Trời trong 50 pc chưa có trong chương trình săn hành tinh nào (NASA, Kepler, K2, TESS TOI, Breakthrough Listen, HARPS, HIRES, Lick, Gaia). Gần nhất:<ul>` +
    rows.slice(0, 8).map((r) => `<li>${objLinks([r[c.indexOf("hip")] || "Gaia DR3 " + r[0]])} ${nf(r[c.indexOf("dist_pc")], 1)} pc, G = ${nf(r[c.indexOf("gmag")], 2)}</li>`).join("") +
    `</ul>Lưu ý: chỉ đối chiếu các danh sách công khai; một số sao có thể đã được chương trình khác quan sát.`;
}

/** Sao mang số HIP trong danh sách SETI: không sao nào có tín hiệu vô tuyến; liệt kê sao có tín hiệu hành tinh (đã xác nhận / bị bác). */
function answerSeti() {
  const s = data.seti, near = (r, ra, dec) => Math.abs(r[2] - dec) < 0.05 && sep(ra, dec, r[1], r[2]) < 2 / 60;
  const hipName = (r) => r[0].replace("HIP", "HIP ");
  if (!answerSeti.hosts) {  // chỉ mục NASA theo Dec (0,1°) để khỏi so 1.255 × mọi hành tinh
    const nc = col("nasa", "ra"), dc = col("nasa", "dec"), bins = new Map();
    for (const n of data.nasa.rows) if (n[dc] != null) { const k = Math.round(n[dc] * 10); (bins.get(k) || bins.set(k, []).get(k)).push(n); }
    answerSeti.hosts = s.rows.filter((r) => [-1, 0, 1].some((o) => (bins.get(Math.round(r[2] * 10) + o) || []).some((n) => sep(r[1], r[2], n[nc], n[dc]) < 5 / 3600)));
  }
  const hosts = answerSeti.hosts;
  const rc = data.refuted.cols, disputed = data.refuted.rows.map((p) => ({ p, h: s.rows.find((r) => near(r, p[1], p[2])) })).filter((x) => x.h);
  return `<b>Tín hiệu vô tuyến (SETI):</b> Breakthrough Listen đã nghe <b>${s.rows.length.toLocaleString("vi-VN")}</b> sao mang số HIP (1,1–3,45 GHz, Price et al. 2020) và ` +
    `<b>không ghi nhận tín hiệu nhân tạo nào</b>: mỗi sao chỉ cho một giới hạn trên (không có máy phát băng hẹp mạnh hơn ~10¹¹–10¹³ W). Bấm một vòng xanh trên bản đồ để xem ngưỡng của từng sao.<br>` +
    `<b>Tín hiệu hành tinh:</b> ${hosts.length} sao trong số đó có hành tinh đã xác nhận (NASA):<br>${objLinks(hosts.slice(0, 15).map(hipName))}${hosts.length > 15 ? ` <span class="muted">… và ${hosts.length - 15} sao khác</span>` : ""}` +
    (disputed.length ? `<br><b>Tín hiệu hành tinh bị bác / còn treo</b> ở sao HIP:<ul>${disputed.map(({ p, h }) =>
      `<li>${objLinks([p[0]])} (${p[rc.indexOf("status")] === "refuted" ? "bị bác" : "còn treo"}) quanh ${objLinks([hipName(h)])}</li>`).join("")}</ul>` : "");
}

const REPO_SLUG = "PDK05/exoplanet-hunting";

/** Soạn GitHub Issue "[Yêu cầu quét]" cho tác vụ quét hằng ngày. Trang tĩnh không tự gửi được: người dùng bấm nút,
    đăng nhập GitHub và gửi; lần quét kế tiếp xử lý, kết quả vào Pull Request để chủ repo duyệt. */
function answerRequest(objsFound) {
  let req, label;
  if (objsFound.length) {
    const e = objsFound[0];
    req = { kind: "object", name: e[1] };
    label = `thiên thể <b>${esc(e[1])}</b>`;
  } else {
    setupFrame();
    const c = centerRaDec(), rad = Math.min(5, Math.max(0.05, state.fov / 2));
    req = { kind: "region", ra: +c.ra.toFixed(4), dec: +c.dec.toFixed(4), radius_deg: +rad.toFixed(3) };
    label = `vùng trời đang xem (tâm RA ${hms(c.ra)}, Dec ${dms(c.dec)}, bán kính ${fmtFov(rad)}${state.fov / 2 > 5 ? ", giới hạn 5°: hãy phóng to để quét vùng hẹp hơn" : ""})`;
  }
  const target = req.kind === "object" ? req.name : `RA ${req.ra}, Dec ${req.dec}, r ${req.radius_deg}°`;
  const title = `[Yêu cầu quét] ${target}`;
  const body = `Yêu cầu tác vụ quét hằng ngày bổ sung tin tức và dữ liệu cho ${req.kind === "object" ? "thiên thể" : "vùng trời"} này.\n\n` +
    "```yeu-cau-quet\n" + JSON.stringify(req) + "\n```\n\n" +
    "Chỉ khối trên được máy đọc. Kết quả sẽ nằm trong Pull Request \"Cập nhật hằng ngày\"; issue tự đóng khi Pull Request được merge.\n\nGhi chú thêm (tùy chọn): ";
  const url = `https://github.com/${REPO_SLUG}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  return `Mình đã soạn yêu cầu quét cho ${label}.<br>Yêu cầu của chủ repo được quét ngay vài phút sau khi gửi; yêu cầu của người khác chờ chủ repo gắn nhãn <code>duyet-quet</code> hoặc lần quét 07:00. ` +
    `Kết quả (hành tinh, TOI trong vùng từ NASA, bài báo arXiv theo tên) vào Pull Request để chủ repo duyệt.<br>` +
    `${link(url, "→ Mở GitHub để gửi yêu cầu")} <span class="muted">(cần đăng nhập GitHub, bấm "Submit new issue")</span>`;
}

function reply(q) {
  const f = fold(q), objsFound = findObjectsIn(q);
  if (/(tim them|bo sung|yeu cau quet|quet them|quet vung|quet giup|dieu tra|tim tin)/.test(f)) return answerRequest(objsFound);
  if (/(tieng viet|dich|viet hoa|tieng anh)/.test(f) && !objsFound.length) {
    if (!canAI()) return `Tóm tắt tiếng Việt cần AI. Có 2 cách:<ul><li><b>Ngay bây giờ:</b> bấm "Bật AI" bên dưới (AI chạy trên máy bạn, miễn phí), rồi gõ "tóm tắt" hoặc "dùng tiếng Việt" lại.</li>` +
      `<li><b>Tự động:</b> lần quét hằng ngày trên GitHub viết sẵn tóm tắt tiếng Việt cho mọi bài (hiện tạm dừng vì tài khoản GitHub bị khóa Actions).</li></ul>`;
    if (chatContext.papers.length) return summarizePapers(chatContext.papers, "vừa liệt kê, bằng tiếng Việt");
  }
  if (/(tom tat|tom luoc|tong ket|noi gon|summar)/.test(f)) {
    if (objsFound.length) {
      const keys = objsFound.flatMap((e) => newsFor(namesForRef(e[2])).map((n) => n.url));
      return keys.length ? summarizePapers(keys, `về ${objsFound.map((e) => esc(e[1])).join(", ")}`)
                         : `Chưa có bài báo nào về ${objsFound.map((e) => esc(e[1])).join(", ")} trong các lần quét. Gõ "tìm thêm tin ${esc(objsFound[0][1])}" để gửi yêu cầu quét (tìm cả bài cũ).`;
    }
    if (chatContext.papers.length) return summarizePapers(chatContext.papers, "vừa liệt kê");
    const d = ((data.news && data.news.items) || []).slice(-1)[0];
    return summarizePapers(d ? (d.items || []).map((it) => it.url) : [], "trong bản tin mới nhất");
  }
  if (/(lam duoc gi|giup|huong dan|help)/.test(f)) return `Mình trả lời từ dữ liệu của web và bản tin hằng ngày, không gọi AI. Bạn có thể hỏi:<ul>` +
    `<li>"hôm nay có gì mới?"</li><li>"tình hình Kepler-452" (bất kỳ tên hệ, hành tinh, KOI-…, TOI-…, HIP …)</li><li>"vùng đang xem có gì?" (theo hướng nhìn ở tab Quan sát)</li>` +
    `<li>"các HIP có tín hiệu ghi nhận?" (SETI Breakthrough Listen và tín hiệu hành tinh)</li><li>"sao giống Mặt Trời chưa ai theo dõi"</li><li>"có hành tinh nào đạt chuẩn chưa?"</li>` +
    `<li>"tóm tắt" (các bài vừa liệt kê) hoặc "tóm tắt TRAPPIST-1"</li>` +
    `<li>"tìm thêm tin vùng này" hoặc "bổ sung dữ liệu Kepler-186": soạn yêu cầu quét gửi lên GitHub cho tác vụ quét hằng ngày</li></ul>`;
  if (/(nhac|de cap|nhieu nhat|pho bien|noi tieng|quan tam)/.test(f)) {
    const onlyHip = /hip/.test(f), list = mentionCounts().filter((o) => !onlyHip || o.hip);
    return (list.length ? `Được nhắc nhiều nhất${onlyHip ? " (sao có số HIP)" : ""} trong các bài báo web đã quét:<ul>` +
      list.slice(0, 10).map((o) => `<li>${objLinks([o.name])}${o.hip ? ` = ${esc(o.hip)}` : ""}: ${o.n} bài</li>`).join("") + "</ul>"
      : `Chưa có ${onlyHip ? "sao mang số HIP nào" : "thiên thể nào"} được nhắc trong các bài báo đã quét. `) +
      `<span class="muted small">Chỉ đếm trong các bài web đã quét (arXiv vài ngày gần đây + yêu cầu quét), không phải toàn bộ tài liệu. Muốn đếm đầy đủ cho một sao: gõ "tìm thêm tin HIP …" để quét cả bài cũ.</span>`;
  }
  if (!objsFound.length && /(seti|tin hieu|van minh|nguoi ngoai|breakthrough|lien lac|\bhip\b)/.test(f)) return answerSeti();
  if (objsFound.length) return objsFound.map(answerObject).join("<hr>");
  if (/(vung|khu vuc|dang xem|o day|quanh day|goc nhin)/.test(f)) return answerRegion();
  if (/(chua (duoc )?theo doi|chua ai|bo trong|vung trong)/.test(f)) return answerUntracked();
  if (/(dat chuan|dat tieu chi|trai dat thu hai|tieu chi|song sinh)/.test(f))
    return `Hiện có <b>${data.meta.passed}</b> thiên thể đạt tiêu chí "hành tinh đá trong vùng có thể sống quanh sao song sinh Mặt Trời". Gần nhất là Kepler-452 b (quá lớn, sát mép trong vùng sống) và KOI-7711.01 (ứng viên, sao hơi nhỏ, nghèo kim loại). ${objLinks(["Kepler-452", "KOI-7711.01"])}`;
  if (/(hom nay|moi|tin tuc|cap nhat|ban tin)/.test(f)) return answerToday();
  return `Mình chưa hiểu câu này. Thử hỏi tên một thiên thể (vd. "TOI-700", "Kepler-186"), "hôm nay có gì mới?" hoặc "vùng đang xem có gì?".`;
}

// ------------------------------------------------------------------ AI trong trình duyệt: tra dữ liệu trước, AI chỉ diễn đạt
const strip = (html) => { const d = document.createElement("div"); d.innerHTML = String(html).replace(/<(br|li|hr|div|ul)[^>]*>/g, "\n$&"); return d.textContent.replace(/\n\s*\n+/g, "\n").trim(); };

function rowText(src, i) {
  const t = data[src], row = t.rows[i];
  if (src === "nasa") {
    const pc = t.planet_cols, host = t.cols.map((c, k) => (c === "planets" || row[k] == null ? null : `${c}=${row[k]}`)).filter(Boolean).join(", ");
    return host + "\n" + row[row.length - 1].map((p) => "  hành tinh " + pc.map((c, k) => (p[k] == null ? null : `${c}=${p[k]}`)).filter(Boolean).join(", ")).join("\n");
  }
  return t.cols.map((c, k) => (row[k] == null || c === "ra" || c === "dec" ? null : `${c}=${Array.isArray(row[k]) ? row[k].join("; ") : row[k]}`)).filter(Boolean).join(", ");
}

function overviewText() {
  const m = data.meta || {};
  return `TỔNG QUAN WEB: dữ liệu dựng ${m.built}; số thiên thể đạt tiêu chí "hành tinh đá trong vùng có thể sống quanh sao song sinh Mặt Trời": ${m.passed}. ` +
    `Các lớp: ` + LAYERS.map((l) => `${l.label} (${(l.count || 0).toLocaleString("vi-VN")})`).join("; ") + ".";
}

function refutedText() {
  const t = data.refuted, c = t.cols, seti = data.seti;
  return "HÀNH TINH BỊ BÁC / ỨNG VIÊN CÒN TREO:\n" + t.rows.map((r) => {
    const hip = seti.rows.find((s) => Math.abs(s[2] - r[2]) < 0.05 && sep(r[1], r[2], s[1], s[2]) < 2 / 60);
    return `- ${r[0]} (${r[c.indexOf("status")] === "refuted" ? "BỊ BÁC" : "ứng viên còn treo"}), hệ ${r[c.indexOf("system")]}` +
      (hip ? `, sao này có trong danh sách SETI Breakthrough Listen là ${hip[0].replace("HIP", "HIP ")}` : "") +
      `. Ghi chú: ${(r[c.indexOf("notes")] || [])[0] || ""}`;
  }).join("\n");
}

function setiText() {
  const s = data.seti, hosts = s.rows.filter((r) => crossRefsList(r[1], r[2]).some((x) => x.src === "nasa"));
  return `SETI (Breakthrough Listen, Price et al. 2020): ${s.rows.length} sao (mã HIP) đã được nghe vô tuyến 1,1–3,45 GHz, không thấy máy phát băng hẹp mạnh hơn ~2×10¹²–10¹³ W. ` +
    `${hosts.length} sao trong số đó có hành tinh đã biết (vd. ${hosts.slice(0, 12).map((r) => r[0].replace("HIP", "HIP ")).join(", ")}).`;
}

function crossRefsList(ra, dec) {
  const out = [];
  for (const src of ["nasa", "koi", "toi"]) data[src].rows.forEach((r, i) => {
    const a = r[col(src, "ra")], d = r[col(src, "dec")];
    if (a != null && Math.abs(d - dec) < 0.01 && sep(ra, dec, a, d) < 5 / 3600) out.push({ src, i });
  });
  return out;
}

function variText() {
  const v = TILESETS.vari && TILESETS.vari.meta, x = TILESETS.vsx && TILESETS.vsx.meta;  // lớp có thể chưa dựng
  return `SAO BIẾN QUANG: ` + (x ? `${x.count.toLocaleString("vi-VN")} sao biến quang đã ghi nhận trong AAVSO VSX (cờ V=0), theo nhóm: ${Object.entries(x.by_class).map(([k, n]) => `${k} ${n}`).join(", ")}. ` : "") +
    (data.gcvs ? `${data.gcvs.rows.length.toLocaleString("vi-VN")} sao biến quang có tên trong GCVS. ` : "") +
    (v ? `Gaia DR3 có ${v.count_dr3.toLocaleString("vi-VN")} sao có thể biến quang; DR4 gắn cờ ${v.count_dr4.toLocaleString("vi-VN")} sao (VARIABLE/POSSIBLE). ` : "") +
    `Quy tắc: sao biến quang (DR3, hoặc DR4 VARIABLE biên độ ≥ 1%) bị loại khỏi danh sách "giống Mặt Trời".`;
}

function criteriaText() {
  const c = data.meta.criteria;
  return `TIÊU CHÍ: sao song sinh Mặt Trời Teff ${c.teff.join("–")} K, M ${c.mass.join("–")} M☉, R ${c.rad.join("–")} R☉, [Fe/H] ${c.met.join("…")}, logg ${c.logg.join("–")}, tuổi ${c.age.join("–")} tỷ năm; ` +
    `hành tinh đá R ≤ 1,5 R⊕ hoặc M ≤ 5 M⊕; trong vùng có thể sống bảo thủ (Kopparapu 2013); sao đơn. Kết quả: ${data.meta.passed} đạt. ` +
    `Gần nhất: Kepler-452 b (R 1,63 R⊕, sát mép trong vùng sống, sao hơi khác Mặt Trời), KOI-7711.01 (ứng viên, sao nhỏ và nghèo kim loại theo DR25). ` +
    `"Không đạt" chủ yếu vì chưa đo được: transit Trái Đất quanh sao như Mặt Trời chỉ sâu ~84 ppm.`;
}

function papersText() {
  const seen = new Set(), out = [];
  for (const s of ((data.updates && data.updates.history) || []).slice().reverse())
    for (const p of [...s.papers, ...(s.requests || []).flatMap((q) => q.papers || [])]) {
      if (seen.has(p.id) || out.length >= 12) continue;
      seen.add(p.id);
      const sm = data.paper_summaries && data.paper_summaries[p.id];
      out.push(`- ${p.title} (${p.date}; ${p.objects.join(", ")}): ${sm ? sm.vi : String(p.abstract_en || p.abstract || "").slice(0, 260)}`);
    }
  return out.length ? "\nBÀI BÁO GẦN ĐÂY:\n" + out.join("\n") : "";
}

/** Đếm số lần mỗi thiên thể được nhắc trong bài báo (mọi lần quét) và bản tin; ghép số HIP qua danh sách SETI. */
function mentionCounts() {
  const count = new Map(), seenPaper = new Set();
  const bump = (name, k) => { const key = normName(name).replace(/[b-h]$/, ""); const o = count.get(key) || { name, n: 0, src: new Set() }; o.n++; o.src.add(k); count.set(key, o); };
  for (const s of (data.updates && data.updates.history) || [])
    for (const p of [...(s.papers || []), ...(s.requests || []).flatMap((q) => q.papers || [])])
      if (!seenPaper.has(p.id)) { seenPaper.add(p.id); new Set(p.objects.map((o) => o.replace(/\s[b-h]$/, ""))).forEach((o) => bump(o, p.id)); }
  const hipOf = (name) => {
    const e = searchIndex.find((x) => x[0] === normName(name) && x[2].src === "nasa");
    if (!e) return null;
    const r = data.nasa.rows[e[2].i], s = data.seti.rows.find((t) => Math.abs(t[2] - r[2]) < 0.05 && sep(r[1], r[2], t[1], t[2]) < 2 / 60);
    return s ? s[0].replace("HIP", "HIP ") : null;
  };
  return [...count.values()].sort((a, b) => b.n - a.n).map((o) => ({ ...o, hip: hipOf(o.name) }));
}

function mentionsText(onlyHip) {
  const all = mentionCounts(), list = onlyHip ? all.filter((o) => o.hip) : all;
  const nPapers = new Set(((data.updates && data.updates.history) || []).flatMap((s) => s.papers.map((p) => p.id))).size;
  return `MỨC ĐỘ ĐƯỢC NHẮC TỚI (đếm số bài báo trong các lần quét của web, ${nPapers} bài arXiv gần đây + bài từ yêu cầu quét; KHÔNG phải toàn bộ tài liệu khoa học):\n` +
    (list.length ? list.slice(0, 15).map((o) => `- ${o.name}${o.hip ? ` (= ${o.hip})` : ""}: ${o.n} bài`).join("\n")
                 : (onlyHip ? "- Chưa có sao mang số HIP nào được nhắc trong các bài đã quét." : "- Chưa có dữ liệu."));
}

function retrieveContext(q) {
  const f = fold(q), parts = [overviewText()], found = findObjectsIn(q);
  for (const e of found) parts.push(`THIÊN THỂ ${e[1]}:\n${strip(answerObject(e))}\nTHÔNG SỐ: ${e[2].src === "star" ? "sao sáng nền" : rowText(e[2].src, e[2].i)}`);
  if (/(bac|sai|tranh cai|khong ton tai|ung vien|treo|gia)/.test(f)) parts.push(refutedText());
  if (/(bien quang|bien sang|vsx|gcvs|on dinh|nhap nhay)/.test(f)) parts.push(variText());
  if (/(chua (duoc )?theo doi|chua ai|giong mat troi|song sinh)/.test(f)) parts.push(strip(answerUntracked()));
  if (/(dat|tieu chi|trai dat thu hai|vung (co the )?song|giong trai dat)/.test(f)) parts.push(criteriaText());
  if (/(moi|tin|bai bao|hom nay|cap nhat|nghien cuu|tom tat)/.test(f)) parts.push(strip(answerToday()) + papersText());
  if (/(vung|dang xem|o day|quanh day|bau troi|huong)/.test(f)) parts.push(strip(answerRegion()));
  if (/(seti|tin hieu|van minh|nguoi ngoai|breakthrough|hip|lien lac)/.test(f)) parts.push(setiText(), refutedText());
  if (/(nhac|de cap|nhieu nhat|nhieu|pho bien|noi tieng|quan tam|hot)/.test(f)) parts.push(mentionsText(/hip/.test(f)));
  return [...new Set(parts)].join("\n\n").slice(0, 6000);  // ~2.000 token: vừa cửa sổ 4k của mô hình, và card yếu xử lý kịp (lâu quá Windows ngắt card: DEVICE_REMOVED)
}

function renderMd(text) {
  const lines = esc(text).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").split("\n");
  let html = "", inList = false;
  for (const ln of lines) {
    const m = ln.match(/^\s*[-*•]\s+(.*)/);
    if (m) { if (!inList) { html += "<ul>"; inList = true; } html += `<li>${m[1]}</li>`; continue; }
    if (inList) { html += "</ul>"; inList = false; }
    if (ln.trim()) html += `<p>${ln}</p>`;
  }
  return html + (inList ? "</ul>" : "");
}

async function askAI(q) {
  const d = document.createElement("div"); d.className = "msg bot ai"; d.innerHTML = '<span class="muted">AI đang tra dữ liệu và soạn câu trả lời…</span>';
  $("chat-log").appendChild(d); $("chat-log").scrollTop = 1e9;
  try {
    const found = findObjectsIn(q);
    await window.AI.ask(q, retrieveContext(q), (txt) => { d.innerHTML = renderMd(txt); $("chat-log").scrollTop = 1e9; });
    d.innerHTML += (found.length ? `<div>${objLinks(found.map((e) => e[1]))}</div>` : "") +
      `<div class="muted small">AI trong trình duyệt (${esc(window.AI.model)}), chỉ dựa trên dữ liệu của web; có thể sai, hãy kiểm tra bằng liên kết.</div>`;
    bindObjLinks(d);
  } catch (e) { d.innerHTML = `Lỗi AI: ${esc(e.message)}. Trả lời theo mẫu câu:<br>${reply(q)}`; bindObjLinks(d); }
}

function setupAIControls() {
  const status = $("ai-status"), btn = $("ai-load"), sel = $("ai-model");
  const ready = () => {
    if (!window.AI) return;
    if (!window.AI.supported) { status.textContent = "Trình duyệt này không có WebGPU nên không chạy được AI (dùng Chrome/Edge bản mới)."; btn.disabled = true; return; }
    sel.innerHTML = Object.entries(window.AI.MODELS).map(([k, m]) => `<option value="${k}">${m.label}</option>`).join("");
    btn.disabled = false;
    let auto = null; try { auto = localStorage.getItem("ai-auto"); } catch (e) { /* trình duyệt chặn lưu trữ */ }
    if (auto) { sel.value = auto; btn.click(); }
  };
  btn.addEventListener("click", async () => {
    btn.disabled = true; sel.disabled = true;
    try {
      await window.AI.load(sel.value, (p, txt) => { status.textContent = `Đang tải mô hình: ${Math.round(p * 100)}%. ${txt.slice(0, 80)}`; });
      status.innerHTML = `<b>AI đã bật</b> (${esc(window.AI.model)}, lưu đệm ${esc(window.AI.backend)}). Hỏi tự do bằng tiếng Việt; lần sau mở web sẽ tự bật lại (mô hình đã lưu trong trình duyệt).`;
      btn.textContent = "AI đang bật";
      try { localStorage.setItem("ai-auto", sel.value); } catch (e) { /* bỏ qua */ }
      $("chat-input").placeholder = "Hỏi tự do: trong các HIP có sao nào có tín hiệu bị bác?";
    } catch (e) { status.textContent = "Không bật được AI: " + e.message; btn.disabled = false; sel.disabled = false; }
  });
  if (window.AI) ready(); else window.addEventListener("ai-module-ready", ready, { once: true });
}

function initNews() {
  document.querySelectorAll(".tab").forEach((b) => b.addEventListener("click", () => switchTab(b.dataset.tab)));
  renderNews();
  renderConfirmed();
  $("chat-chips").innerHTML = CHIPS.map((c) => `<button type="button">${c}</button>`).join("");
  $("chat-chips").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { say(esc(b.textContent), "user"); say(reply(b.textContent)); }));
  $("chat-form").addEventListener("submit", (ev) => {
    ev.preventDefault(); const q = $("chat-input").value.trim(); if (!q) return;
    $("chat-input").value = ""; say(esc(q), "user");
    // yêu cầu quét (cần liên kết issue) và tóm tắt / dịch (cần biết các bài vừa liệt kê) đi đường riêng, kể cả khi AI bật
    const special = /(tim them|bo sung|yeu cau quet|quet them|quet vung|quet giup|dieu tra|tim tin|tom tat|tom luoc|tong ket|tieng viet|dich)/.test(fold(q));
    if (canAI() && !special) askAI(q); else say(reply(q));
  });
  setupAIControls();
  say("Chào bạn! Mình là trợ lý của Bản đồ loại trừ. Hỏi mình về tình hình một thiên thể, vùng trời đang xem, hoặc tin mới hôm nay.");
  const tab = new URLSearchParams(location.hash.slice(1)).get("tab");
  if (tab === "news" || tab === "confirmed") switchTab(tab);
}
