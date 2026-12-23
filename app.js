const API = "https://xzbogtrgdjrfdoralkgq.supabase.co/functions/v1/norikae";
const $ = id => document.getElementById(id);
const load = (k, d) => { try { return JSON.parse(localStorage.getItem("norikae." + k)) ?? d; } catch { return d; } };
const store = (k, v) => { try { localStorage.setItem("norikae." + k, JSON.stringify(v)); } catch {} };

// 祝日（2027年末まで）。12/30〜1/3 は近鉄の土休日ダイヤ
const HOLIDAYS = new Set(("2026-11-03 2026-11-23 2027-01-01 2027-01-11 2027-02-11 2027-02-23 2027-03-22 2027-04-29 2027-05-03 2027-05-04 2027-05-05 " +
  "2027-07-19 2027-08-11 2027-09-20 2027-09-23 2027-10-11 2027-11-03 2027-11-23").split(" "));
const fmt = m => `${Math.floor(m / 60) % 24}:${String(m % 60).padStart(2, "0")}`;

let data = load("data", null), days = null;
let cur = 0; // 表示中の出発（分）
const settings = Object.assign({ overshoot: true, pass: false, abenoMin: 3, changeMin: 1, walkMin: 5 }, load("settings", {}));
let saved = load("saved", []);

function holiday(d) {
  const md = (d.getMonth() + 1) * 100 + d.getDate();
  const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return d.getDay() % 6 === 0 || HOLIDAYS.has(ymd) || md >= 1230 || md <= 103;
}

const external = () => route().some(i => EXTERNAL.includes(i));
let seq = 0; // 後から来た古い応答を捨てるための番号
let shownArr = null; // 表示中の経路の到着（分）

// 今日以降で、選んでいる曜日区分に合う最初の日
function searchDate() {
  const d = new Date();
  if (d.getHours() < 3) d.setDate(d.getDate() - 1);
  while (holiday(d) !== ($("day").value === "1")) d.setDate(d.getDate() + 1);
  d.setHours(0, 0, 0, 0);
  return d;
}
const local = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

function yahoo(t, type) {
  const [from, to] = route();
  const name = i => ({ 0: "川西(大阪府)", 2: "古市(大阪府)", 10: "なんば(地下鉄)", 12: "梅田(地下鉄)", 14: "京橋(大阪府)", 19: "なんば(南海線)" })[i] ?? STATIONS[i];
  const d = searchDate(), m = String(t % 60).padStart(2, "0");
  const q = new URLSearchParams({ from: name(from), to: name(to), y: d.getFullYear(), m: String(d.getMonth() + 1).padStart(2, "0"),
    d: String(d.getDate()).padStart(2, "0"), hh: String(Math.floor(t / 60) % 24).padStart(2, "0"), m1: m[0], m2: m[1], type });
  return `<p><a class="open" href="https://transit.yahoo.co.jp/search/result?${esc(q)}" target="_blank" rel="noopener">Yahoo!路線情報で確認</a></p>`;
}

// 南海・JR環状線の区間はサーバー経由でNAVITIMEに聞く。結果は端末に保存しない
// kind: "dep" 指定時刻以降 / "arr" 指定時刻までに到着 / "last" 終電
async function showExternal(kind, t) {
  const my = ++seq, [from, to] = route(), base = searchDate();
  if (kind === "last") t = 26 * 60;
  const yt = () => yahoo(t % 1440, kind === "last" ? 2 : kind === "arr" ? 4 : 1);
  $("notice").textContent = "調べています…"; $("result").innerHTML = ""; shownArr = null;
  try {
    // 出発・到着を続けて選んだときに、途中の区間まで聞かない（回数制限がある）
    await new Promise(r => setTimeout(r, 800));
    if (my !== seq) return;
    const q = new URLSearchParams({ from, to, type: kind === "dep" ? "dep" : "arr", at: local(new Date(base.getTime() + t * 60000)) });
    const res = await fetch(`${API}?${q}`, { headers: { "x-passphrase": encodeURIComponent(load("word", "")) }, cache: "no-store" });
    const body = await res.json();
    if (my !== seq) return;
    if (!res.ok) throw new Error(res.status === 401 ? "合言葉を確認してください（設定の「時刻表を読み直す」）" : body.error);
    const min = iso => Math.round((new Date(iso) - base) / 60000);
    const routes = body.routes.map(r => ({ dep: min(r.dep), arr: min(r.arr), legs: r.legs.map(l => ({ ...l, dep: min(l.dep), arr: min(l.arr) })) }));
    routes.sort(kind === "dep" ? (a, b) => a.arr - b.arr || b.dep - a.dep : (a, b) => b.dep - a.dep || a.arr - b.arr);
    // 新大阪と京橋・寺田町の間はJRで行きたいので、JRだけの経路を先に出す
    if (route().includes(9) && route().some(i => i === 14 || i === 15)) {
      const jr = r => r.legs.every(l => l.walk || /^(JR|ＪＲ)/.test(l.line)) ? 0 : 1;
      routes.sort((a, b) => jr(a) - jr(b));
    }
    for (const r of routes) r.legs = r.legs.reduce((out, l) => { // 続く徒歩は一つにまとめる
      const p = out.at(-1);
      if (l.walk && p?.walk) Object.assign(p, { to: l.to, arr: l.arr }); else out.push(l);
      return out;
    }, []);
    $("notice").textContent = routes.length ? "" : "経路が見つかりません。";
    if (routes.length) { cur = routes[0].dep; shownArr = routes[0].arr; }
    $("result").innerHTML = routes.map((r, i) => {
      const legs = r.legs.map(l => l.walk
        ? `<li class="meta">徒歩${l.arr - l.dep}分　${esc(l.from)}${l.from === l.to ? "で乗り換え" : ` → ${esc(l.to)}`}</li>`
        : `<li><b>${fmt(l.dep)}</b> ${esc(l.from)} → <b>${fmt(l.arr)}</b> ${esc(l.to)}<div class="meta">${esc(l.line)}${l.dest ? ` ${esc(l.dest)}行き` : ""}</div></li>`).join("");
      return `<div class="card"><div class="meta">${i ? "ほかの候補" : kind === "last" ? "終電" : "おすすめ"}</div><div class="times">${fmt(r.dep)} → ${fmt(r.arr)}</div>
        <div class="meta">${r.arr - r.dep}分・乗換${Math.max(r.legs.filter(l => !l.walk).length - 1, 0)}回</div><ol>${legs}</ol></div>`;
    }).join("") + `<p class="meta">経路: NAVITIME</p>` + yt();
  } catch (e) {
    if (my !== seq) return;
    $("notice").textContent = e instanceof TypeError || e instanceof SyntaxError ? "取得できませんでした。通信を確認してください。" : e.message;
    $("result").innerHTML = yt();
  }
}

function setNow() {
  const now = new Date();
  $("mode").value = "dep";
  cur = now.getHours() * 60 + now.getMinutes();
  if (now.getHours() < 3) { cur += 1440; now.setDate(now.getDate() - 1); } // 深夜は前日のダイヤ
  $("day").value = holiday(now) ? "1" : "0";
  $("time").value = fmt(cur).padStart(5, "0");
}

const opt = overshoot => ({ overshoot, abenoMin: +settings.abenoMin, changeMin: +settings.changeMin, walkMin: +settings.walkMin });
const route = () => [+$("from").value, +$("to").value];
function list() {
  const [from, to] = route();
  return options(days[+$("day").value], from, to, opt(settings.overshoot));
}

function card(j, title) {
  const [from, to] = route();
  const over = isOvershoot(j);
  const legs = j.legs.map(l => l.walk
    ? `<li class="meta">徒歩${l.arr - l.dep}分　${STATIONS[l.from]} → ${STATIONS[l.to]}</li>`
    : `<li><b>${fmt(l.dep)}</b> ${STATIONS[l.from]} → <b>${fmt(l.arr)}</b> ${STATIONS[l.to]}<div class="meta">${l.type === "御堂筋線" ? `御堂筋線 ${esc(l.dest)}（着は目安）` : `${esc(l.type)} ${esc(l.dest)}行き`}</div></li>`).join("");
  const badge = over ? `<span class="badge">折り返し${settings.pass ? "（定期の区間内）" : "・別途運賃がかかります"}</span>` : "";
  return `<div class="card"><div class="meta">${title}</div><div class="times">${fmt(j.dep)} → ${fmt(j.arr)}</div>
    <div class="meta">${j.arr - j.dep}分・乗換${Math.max(j.legs.filter(l => !l.walk).length - 1, 0)}回</div>${badge}<ol>${legs}</ol></div>`;
}
const esc = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

const arriving = () => $("mode").value === "arr";

// 時刻欄は書き換えない（本人の指定を残す）。typed: 時刻を指定して検索したとき
function show(j, typed) {
  seq++;
  $("result").innerHTML = ""; $("notice").textContent = "";
  if (!j) { $("notice").textContent = arriving() ? "この時刻までに着く電車はありません。" : "この時刻以降の電車はありません。"; return; }
  cur = j.dep;
  const [from, to] = route();
  const over = isOvershoot(j);
  let html = card(j, !over ? "おすすめ" : arriving() ? "いちばん遅く出られる" : "いちばん早い");
  if (over && arriving()) {
    const by = typed ? toMin($("time").value) : j.arr;
    const n = options(days[+$("day").value], from, to, opt(false)).filter(x => x.arr <= by).at(-1);
    if (n) html += card(n, `折り返さない場合（${j.dep - n.dep}分早く出る）`);
  } else if (over) {
    const n = earliest(days[+$("day").value], from, to, j.dep, opt(false));
    if (n) html += card(n, `折り返さない場合（${n.arr - j.arr}分遅く着く）`);
  }
  $("result").innerHTML = html;
}

function search() {
  if (!days) return;
  const [from, to] = route();
  store("route", [from, to]);
  if (from === to) { seq++; $("result").innerHTML = ""; $("notice").textContent = "出発と到着が同じです。"; return; }
  const t = toMin($("time").value);
  if (external()) return showExternal(arriving() && t != null ? "arr" : "dep", t ?? cur);
  if (t != null) cur = t; // 区間などを変えたときも、指定した時刻から探し直す
  if (arriving() && t != null) show(list().filter(j => j.arr <= t).at(-1), true);
  else show(list().find(j => j.dep >= cur));
}

function drawSaved() {
  $("saved").innerHTML = "";
  saved.forEach(([f, t], i) => {
    const s = document.createElement("span"), go = document.createElement("button"), del = document.createElement("button");
    go.textContent = `${STATIONS[f]}→${STATIONS[t]}`;
    go.onclick = () => { $("from").value = f; $("to").value = t; setNow(); search(); };
    del.textContent = "×"; del.setAttribute("aria-label", "この登録を消す");
    del.onclick = () => { saved.splice(i, 1); store("saved", saved); drawSaved(); };
    s.append(go, del); $("saved").append(s);
  });
}

function askWord(msg) {
  $("authMsg").textContent = msg;
  $("auth").showModal();
  return new Promise(r => $("auth").addEventListener("close", () => r($("word").value.trim()), { once: true }));
}

async function fetchData() {
  let word = load("word", "");
  for (;;) {
    const res = await fetch(API, { headers: { "x-passphrase": encodeURIComponent(word) } });
    if (res.status === 401) { word = await askWord(word ? "合言葉が違います。" : "合言葉を入力してください。"); if (!word) throw new Error("合言葉が必要です"); continue; }
    if (!res.ok) throw new Error(`時刻表を読み込めません（${res.status}）`);
    store("word", word);
    data = await res.json(); store("data", data); return;
  }
}
function useData() {
  days = data.days.map((d, i) => prepare(d).concat(metroTrains(data.metro, i)));
  $("asof").textContent = `取得日 ${data.fetchedAt.slice(0, 10)}`;
  search();
}

// 並びは路線順。道明寺・藤井寺（使わない）と天王寺（御堂筋線・乗り換え用）は出さない
// 南海高野線と京橋・寺田町（JR環状線）は時刻表を持たず、外部の経路検索を開く
const EXTERNAL = [14, 15, 16, 17, 18, 19];
const CHOICES = [16, 17, 18, 19, 0, 1, 2, 5, 6, 7, 10, 11, 12, 13, 9, 14, 15];
for (const i of CHOICES) { $("from").add(new Option(STATIONS[i], i)); $("to").add(new Option(STATIONS[i], i)); }
const usable = r => r?.every(i => CHOICES.includes(+i));
saved = saved.filter(usable);
[$("from").value, $("to").value] = [load("route"), saved[0], [0, 7]].find(usable);
for (const k of ["overshoot", "pass", "abenoMin", "changeMin", "walkMin"]) {
  const el = $(k), check = el.type === "checkbox";
  el[check ? "checked" : "value"] = settings[k];
  el.onchange = () => { settings[k] = check ? el.checked : el.value; store("settings", settings); search(); };
}
$("from").onchange = $("to").onchange = $("day").onchange = search;
// 出発と到着を切り替えるときは、入力中の時刻をそのまま使う
$("mode").onchange = () => { const t = toMin($("time").value); if (t != null) cur = t; search(); };
$("time").onchange = () => { const m = toMin($("time").value); if (m != null) { cur = m; search(); } };
$("swap").onclick = () => { [$("from").value, $("to").value] = [$("to").value, $("from").value]; search(); };
$("now").onclick = () => { setNow(); search(); };
$("next").onclick = () => { if (external()) return showExternal("dep", cur + 1); if (days) show(list().find(j => j.dep > cur) ?? list().at(-1)); };
$("prev").onclick = () => { if (external()) { if (shownArr != null) showExternal("arr", shownArr - 1); return; } if (days) show(list().filter(j => j.dep < cur).at(-1) ?? list()[0]); };
$("last").onclick = () => { if (days) external() ? showExternal("last") : show(list().at(-1)); };
$("save").onclick = () => { const r = route(); if (r[0] !== r[1] && !saved.some(s => s[0] === r[0] && s[1] === r[1])) { saved.push(r); store("saved", saved); drawSaved(); } };
$("reload").onclick = () => fetchData().then(useData).catch(e => $("notice").textContent = e.message);

// ホーム画面から開くと再読み込みができないので、画面と時刻表をここで取り直す
$("update").onclick = async () => {
  $("update").disabled = true;
  $("notice").textContent = "更新しています…";
  try {
    await fetchData();
    const urls = [location.href, ...[...document.querySelectorAll('link[rel="stylesheet"], script[src]')].map(e => e.href || e.src)];
    for (const u of urls) if (!(await fetch(u, { cache: "reload" })).ok) throw new Error("更新できませんでした");
    location.reload();
  } catch (e) {
    $("notice").textContent = e instanceof TypeError ? "更新できませんでした。通信を確認してください。" : e.message;
    $("update").disabled = false;
  }
};

drawSaved(); setNow();
if (data?.metro?.st) useData(); else { $("notice").textContent = "時刻表を読み込んでいます…"; fetchData().then(useData).catch(e => $("notice").textContent = e.message); }
