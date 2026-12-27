/* Đối chiếu web/ephem.js với JPL Horizons (độ cao / phương vị nhìn từ bề mặt).  Chạy: node scripts/test_ephem.mjs
   Mẫu chuẩn: scripts/ephem_horizons.txt, mỗi dòng: thiên thể nhìn | nơi đứng | kinh Đông,vĩ,cao | dòng CSV của Horizons */
import fs from "node:fs";
const here = new URL(".", import.meta.url);
(0, eval)(fs.readFileSync(new URL("../web/ephem.js", here), "utf8"));
Ephem.setMoons(JSON.parse(fs.readFileSync(new URL("../web/data/moons.json", here), "utf8")).moons);
const ID = { 10: "sun", 199: "mercury", 299: "venus", 399: "earth", 499: "mars", 599: "jupiter", 699: "saturn", 799: "uranus", 899: "neptune", 301: "moon", 401: "Phobos", 402: "Deimos", 501: "Io", 606: "Titan", 703: "Titania", 801: "Triton" };
const D = Math.PI / 180, vec = (az, alt) => [Math.cos(alt * D) * Math.cos(az * D), Math.cos(alt * D) * Math.sin(az * D), Math.sin(alt * D)];
let bad = 0, n = 0;
for (const line of fs.readFileSync(new URL("ephem_horizons.txt", here), "utf8").trim().split(/\r?\n/)) {
  const [tgt, site, coord, csv] = line.split("|"), [lon, lat] = coord.split(",").map(Number), c = csv.split(",");
  const ms = Date.parse(c[0].trim().replace(/^(\d+)-(\w+)-(\d+) /, "$2 $3, $1 ") + " UTC");
  // Horizons: kinh độ Đông ghi số ÂM với thiên thể quay thuận (trừ Mặt Trăng)
  const east = ["mercury", "mars", "jupiter", "saturn", "neptune"].includes(ID[site]) ? -lon : lon;
  const o = Ephem.observer(ID[site], lat, east, ms), b = Ephem.bodiesFrom(o).find((x) => x.id === ID[tgt]);
  const a = vec(+c[3], +c[4]), err = Math.acos(Math.min(1, Ephem.dot(a, b.hor))) / D, size = +c[7] / 3600;
  const limit = { moon: 0.5 }[ID[site]] ?? (["jupiter", "saturn", "uranus", "neptune"].includes(ID[site]) ? 0.5 : 0.3);
  const ok = err < limit && (Math.abs(b.size / size - 1) < 0.02 || ["Phobos", "Deimos"].includes(b.id));  // hai vệ tinh méo: Horizons dùng trục dài, web dùng bán kính trung bình
  n++; if (!ok) bad++;
  console.log(`${ok ? "OK " : "SAI"} ${ID[site]} → ${ID[tgt]}  ${c[0].trim().slice(0, 17)}  lệch ${err.toFixed(3)}°  cỡ ${b.size.toFixed(4)}° / ${size.toFixed(4)}°  sáng ${b.mag.toFixed(1)} / ${c[5].trim()}`);
}
console.log(`${n - bad}/${n} đạt`); process.exit(bad ? 1 : 0);
