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

// 近鉄のこの駅どうしはアプリ内で計算し、それ以外は Yahoo!乗換案内で調べる（値は engine.js の駅番号）
const KINTETSU = { "川西(大阪府)": 0, "富田林": 1, "古市(大阪府)": 2, "河内松原": 5, "河堀口": 6, "大阪阿部野橋": 7 };
const names = () => [$("from").value.trim(), $("to").value.trim()];
const external = () => !names().every(n => n in KINTETSU);
const route = () => names().map(n => KINTETSU[n]);

// 今日以降で、選んでいる曜日区分に合う最初の日
function searchDate() {
  const d = new Date();
  if (d.getHours() < 3) d.setDate(d.getDate() - 1);
  while (holiday(d) !== ($("day").value === "1")) d.setDate(d.getDate() + 1);
  return d;
}

// kind: "dep" 出発 / "arr" 到着 / "last" 終電
function showExternal(kind) {
  const [from, to] = names(), d = searchDate(), t = (toMin($("time").value) ?? cur) % 1440, m = String(t % 60).padStart(2, "0");
  const q = new URLSearchParams({ from, to, y: d.getFullYear(), m: String(d.getMonth() + 1).padStart(2, "0"),
    d: String(d.getDate()).padStart(2, "0"), hh: String(Math.floor(t / 60)).padStart(2, "0"), m1: m[0], m2: m[1], type: { dep: 1, arr: 4, last: 2 }[kind] });
  const label = kind === "last" ? "終電" : `${d.getMonth() + 1}/${d.getDate()} ${fmt(t)} ${kind === "arr" ? "到着" : "出発"}`;
  $("notice").textContent = "";
  $("result").innerHTML = `<div class="card"><div class="times">${esc(from)} → ${esc(to)}</div><div class="meta">${label}</div>
    <p><a class="open" href="https://transit.yahoo.co.jp/search/result?${esc(q)}" target="_blank" rel="noopener">Yahoo!乗換案内で検索</a></p></div>`;
  $("result").querySelector("a").onclick = () => remember(from, to);
}

function setNow() {
  const now = new Date();
  $("mode").value = "dep";
  cur = now.getHours() * 60 + now.getMinutes();
  if (now.getHours() < 3) { cur += 1440; now.setDate(now.getDate() - 1); } // 深夜は前日のダイヤ
  $("day").value = holiday(now) ? "1" : "0";
  $("time").value = fmt(cur).padStart(5, "0");
}

const opt = overshoot => ({ overshoot, abenoMin: +settings.abenoMin, changeMin: +settings.changeMin, walkMin: 5 });
function list() {
  const [from, to] = route();
  return options(days[+$("day").value], from, to, opt(settings.overshoot));
}

function card(j, title) {
  const [from, to] = route();
  const over = isOvershoot(j);
  const legs = j.legs.map(l => l.walk
    ? `<li class="meta">徒歩${l.arr - l.dep}分　${STATIONS[l.from]} → ${STATIONS[l.to]}</li>`
    : `<li><b>${fmt(l.dep)}</b> ${STATIONS[l.from]} → <b>${fmt(l.arr)}</b> ${STATIONS[l.to]}<div class="meta">${esc(l.type)} ${esc(l.dest)}行き</div></li>`).join("");
  const badge = over ? `<span class="badge">折り返し${settings.pass ? "（定期の区間内）" : "・別途運賃がかかります"}</span>` : "";
  return `<div class="card"><div class="meta">${title}</div><div class="times">${fmt(j.dep)} → ${fmt(j.arr)}</div>
    <div class="meta">${j.arr - j.dep}分・乗換${Math.max(j.legs.filter(l => !l.walk).length - 1, 0)}回</div>${badge}<ol>${legs}</ol></div>`;
}
const esc = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

const arriving = () => $("mode").value === "arr";

// 時刻欄は書き換えない（本人の指定を残す）。typed: 時刻を指定して検索したとき
function show(j, typed) {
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
  const [from, to] = names();
  $("prev").disabled = $("next").disabled = external();
  if (!from || !to || from === to) { $("result").innerHTML = ""; $("notice").textContent = from && from === to ? "出発と到着が同じです。" : "駅を入力してください。"; return; }
  store("route", [from, to]);
  if (external()) return showExternal(arriving() ? "arr" : "dep");
  if (!days) return ready();
  const t = toMin($("time").value);
  if (t != null) cur = t; // 区間などを変えたときも、指定した時刻から探し直す
  if (arriving() && t != null) show(list().filter(j => j.arr <= t).at(-1), true);
  else show(list().find(j => j.dep >= cur));
}

// 時刻表は近鉄の区間を調べるときだけ必要
let loading = false;
function ready() {
  if (loading) return;
  if (data) return useData();
  loading = true;
  $("result").innerHTML = ""; $("notice").textContent = "時刻表を読み込んでいます…";
  fetchData().then(() => { loading = false; useData(); }, e => { loading = false; $("notice").textContent = e.message; });
}

// 固定の候補はいつも出す。使った駅はその上に足し、✕で消した固定の候補は次に使うまで出さない
const DEFAULTS = [...Object.keys(KINTETSU), "金剛", "新大阪"];
const remember = (...n) => {
  store("recent", [...new Set([...n, ...load("recent", [])])].slice(0, 8));
  store("hidden", load("hidden", []).filter(x => !n.includes(x)));
};
const kana = s => s.normalize("NFKC").replace(/ケ/g, "ヶ");
// 入力した文字を含む駅を出す。何も入れていないときは最近使った駅
function suggest(input) {
  const q = kana(input.value.trim());
  const hidden = load("hidden", []);
  const recent = [...new Set([...load("recent", []), ...DEFAULTS.filter(n => !hidden.includes(n))])];
  const hit = q
    ? stations.filter(([n, , alias]) => kana(n).includes(q) || kana(alias).includes(q))
      .sort((a, b) => kana(b[0]).startsWith(q) - kana(a[0]).startsWith(q)).slice(0, 8)
    : recent.map(n => stations.find(x => x[0] === n) ?? [n, ""]);
  $("suggest").innerHTML = "";
  for (const [name, line] of hit) {
    const b = document.createElement("button");
    b.type = "button";
    b.innerHTML = `${esc(name)} <span class="meta">${esc(line)}</span>`;
    b.onpointerdown = e => e.preventDefault(); // 入力欄の選択を保ったまま押せるようにする
    b.onclick = () => { input.value = name; input.dataset.value = name; input.blur(); search(); };
    if (q) { $("suggest").append(b); continue; }
    const row = document.createElement("div"), del = document.createElement("button");
    del.type = "button"; del.className = "del"; del.innerHTML = "<span aria-hidden=\"true\">✕</span>"; del.setAttribute("aria-label", `${name}を候補から消す`);
    del.onpointerdown = e => e.preventDefault();
    del.onclick = () => {
      store("recent", load("recent", []).filter(n => n !== name));
      if (DEFAULTS.includes(name)) store("hidden", [...load("hidden", []), name]);
      suggest(input);
    };
    row.append(b, del); $("suggest").append(row);
  }
}
let stations = [];
for (const id of ["from", "to"]) {
  const el = $(id);
  el.onfocus = () => { el.dataset.value = el.value; el.value = ""; suggest(el); };
  el.oninput = () => suggest(el);
  el.onkeydown = e => { if (e.key === "Enter") el.blur(); };
  // 何も入れずに離れたら元に戻す。一覧にない名前もそのまま使う
  el.onblur = () => { $("suggest").innerHTML = ""; if (!el.value.trim()) el.value = el.dataset.value; else if (el.value !== el.dataset.value) { el.dataset.value = el.value; search(); } };
}

function drawSaved() {
  $("saved").innerHTML = "";
  saved.forEach(([f, t], i) => {
    const s = document.createElement("span"), go = document.createElement("button"), del = document.createElement("button");
    go.textContent = `${f}→${t}`;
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
  days = data.days.map(prepare);
  $("asof").textContent = `取得日 ${data.fetchedAt.slice(0, 10)}`;
  search();
}

// 以前は駅番号で保存していたので、名前に直す
const OLD = { 0: "川西(大阪府)", 2: "古市(大阪府)", 10: "なんば(地下鉄)", 12: "梅田(地下鉄)", 14: "京橋(大阪府)", 19: "なんば(南海線)" };
const toName = v => typeof v === "number" ? OLD[v] ?? STATIONS[v] : v;
saved = saved.map(r => r.map(toName));
store("saved", saved);
[$("from").value, $("to").value] = (load("route") ?? saved[0] ?? ["川西(大阪府)", "大阪阿部野橋"]).map(toName);
for (const k of ["overshoot", "pass", "abenoMin", "changeMin"]) {
  const el = $(k), check = el.type === "checkbox";
  el[check ? "checked" : "value"] = settings[k];
  el.onchange = () => { settings[k] = check ? el.checked : el.value; store("settings", settings); search(); };
}
$("day").onchange = search;
// 出発と到着を切り替えるときは、入力中の時刻をそのまま使う
$("mode").onchange = () => { const t = toMin($("time").value); if (t != null) cur = t; search(); };
$("time").onchange = () => { const m = toMin($("time").value); if (m != null) { cur = m; search(); } };
$("swap").onclick = () => { [$("from").value, $("to").value] = [$("to").value, $("from").value]; search(); };
$("now").onclick = () => { setNow(); search(); };
$("next").onclick = () => { if (days && !external()) show(list().find(j => j.dep > cur) ?? list().at(-1)); };
$("prev").onclick = () => { if (days && !external()) show(list().filter(j => j.dep < cur).at(-1) ?? list()[0]); };
$("last").onclick = () => { if (external()) showExternal("last"); else if (days) show(list().at(-1)); else ready(); };
$("save").onclick = () => { const r = names(); if (r[0] && r[1] && r[0] !== r[1] && !saved.some(s => s[0] === r[0] && s[1] === r[1])) { saved.push(r); store("saved", saved); drawSaved(); } };
$("reload").onclick = () => fetchData().then(useData).catch(e => $("notice").textContent = e.message);

// ホーム画面から開くと再読み込みができないので、画面と時刻表をここで取り直す
$("update").onclick = async () => {
  $("update").disabled = true;
  $("notice").textContent = "更新しています…";
  try {
    if (data) await fetchData();
    const urls = [location.href, "stations.json", ...[...document.querySelectorAll('link[rel="stylesheet"], script[src]')].map(e => e.href || e.src)];
    for (const u of urls) if (!(await fetch(u, { cache: "reload" })).ok) throw new Error("更新できませんでした");
    location.reload();
  } catch (e) {
    $("notice").textContent = e instanceof TypeError ? "更新できませんでした。通信を確認してください。" : e.message;
    $("update").disabled = false;
  }
};

drawSaved(); setNow(); search();
fetch("stations.json").then(r => r.json()).then(v => stations = v).catch(() => {});
