import postgres from "npm:postgres@3.4.5";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 1, prepare: false, idle_timeout: 20 });
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "x-passphrase, content-type",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};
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
    const [t] = await sql`select data, metro, fetched_at from norikae.timetable where id = 1`;
    if (!t) return json({ error: "no data" }, 404);
    return json({ days: t.data, metro: t.metro, fetchedAt: t.fetched_at });
  } catch (e) {
    console.error(e);
    return json({ error: "server error" }, 500);
  }
});
