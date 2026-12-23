import postgres from "npm:postgres@3.4.5";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 1, prepare: false, idle_timeout: 20 });
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "x-passphrase, content-type",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};
// NAVITIMEで調べる駅の位置（番号は engine.js の STATIONS と同じ）
const POS: Record<number, string> = {
  0: "34.492333,135.591000", 1: "34.501500,135.601900", 2: "34.556200,135.609500", 5: "34.577600,135.555300",
  6: "34.637500,135.519700", 7: "34.645500,135.513900", 9: "34.733500,135.500200", 10: "34.666600,135.500400",
  11: "34.692200,135.501400", 12: "34.703300,135.498000", 13: "34.726300,135.499100", 14: "34.696800,135.534200",
  15: "34.648300,135.523300", 16: "34.495222,135.559440", 17: "34.520500,135.551500", 18: "34.575200,135.482700",
  19: "34.663050,135.502270",
};
const HOST = "navitime-route-totalnavi.p.rapidapi.com";

// 結果は保存もログ出力もしない（NAVITIMEの規約でキャッシュ等への保存は禁止）
async function route(q: URLSearchParams) {
  const start = POS[Number(q.get("from"))], goal = POS[Number(q.get("to"))];
  const at = q.get("at") ?? "", type = q.get("type");
  if (!start || !goal || start === goal || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(at) || (type !== "dep" && type !== "arr")) {
    return json({ error: "bad request" }, 400);
  }
  const key = Deno.env.get("NAVITIME_KEY")?.trim();
  if (!key) return json({ error: "NAVITIMEのキーが設定されていません" }, 503);
  const p = new URLSearchParams({ start, goal, limit: "3", [type === "arr" ? "goal_time" : "start_time"]: at + ":00" });
  // 新大阪と京橋・寺田町の間は、JRで大阪を経由する（本人の指定）
  const pair = [Number(q.get("from")), Number(q.get("to"))];
  if (pair.includes(9) && (pair.includes(14) || pair.includes(15))) p.set("via", JSON.stringify([{ lat: 34.702485, lon: 135.495951, name: "大阪" }]));
  const call = () => fetch(`https://${HOST}/route_transit?${p}`, { headers: { "x-rapidapi-key": key, "x-rapidapi-host": HOST } });
  let res = await call();
  if (res.status === 429) { await new Promise((r) => setTimeout(r, 1500)); res = await call(); } // 短時間の回数制限は一度だけ待つ
  if (!res.ok) {
    console.error("navitime status", res.status);
    const msg = res.status === 429 ? "NAVITIMEの回数制限にかかりました。少し待ってやり直してください" : res.status === 401 || res.status === 403
      ? "NAVITIMEのキーか申し込みを確認してください" : `NAVITIMEから取得できません（${res.status}）`;
    return json({ error: msg }, 502);
  }
  const body = await res.json();
  return json({ routes: (body.items ?? []).map(trim).filter(Boolean).slice(0, 3) });
}

// deno-lint-ignore no-explicit-any
function trim(item: any) {
  const s = item.sections ?? [], legs = [];
  for (let i = 1; i + 1 < s.length; i++) {
    if (s[i].type !== "move") continue;
    legs.push({ walk: s[i].move === "walk", from: s[i - 1].name, to: s[i + 1].name, dep: s[i].from_time, arr: s[i].to_time,
      line: s[i].line_name ?? "", dest: s[i].transport?.links?.[0]?.destination?.name ?? "" });
  }
  // 指定した地点から駅までの短い徒歩は省く
  const short = (l: typeof legs[number]) => l.walk && (Date.parse(l.arr) - Date.parse(l.dep)) <= 5 * 60000;
  if (legs.length && short(legs[0]) && legs[0].from === "start") legs.shift();
  if (legs.length && short(legs[legs.length - 1]) && legs[legs.length - 1].to === "goal") legs.pop();
  if (!legs.some((l) => !l.walk)) return null;
  for (const l of legs) {
    if (l.from === "start") l.from = "出発駅";
    if (l.to === "goal") l.to = "到着駅";
  }
  return { dep: legs[0].dep, arr: legs[legs.length - 1].arr, legs };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  try {
    const [row] = await sql`select value from norikae.settings where key = 'passphrase'`;
    const pass = (row?.value ?? "").trim();
    let given = "";
    try { given = decodeURIComponent(req.headers.get("x-passphrase") ?? "").trim(); } catch { /* 不正な値は不一致扱い */ }
    // 合言葉が未設定のあいだは誰にも返さない
    if (!pass || given !== pass) return json({ error: "unauthorized" }, 401);
    const q = new URL(req.url).searchParams;
    if (q.has("from")) return await route(q);
    const [t] = await sql`select data, metro, fetched_at from norikae.timetable where id = 1`;
    if (!t) return json({ error: "no data" }, 404);
    return json({ days: t.data, metro: t.metro, fetchedAt: t.fetched_at });
  } catch (e) {
    console.error(e);
    return json({ error: "server error" }, 500);
  }
});
