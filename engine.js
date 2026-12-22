// 経路計算。data = [平日の列車[], 土休日の列車[]]、列車 = [種別, 行先, [[駅, 着, 発], ...]]
const STATIONS = ["川西","富田林","古市","道明寺","藤井寺","河内松原","河堀口","大阪阿部野橋"];
const ABENO = 7;
const toMin = s => { const m = /^(\d+)[:：](\d+)$/.exec(s); if (!m) return null; const h = +m[1]; return (h < 3 ? h + 24 : h) * 60 + +m[2]; };
const prepare = list => list.filter(t => !t[0].includes("特急")).map(([type, dest, st]) =>
  ({ type, dest, stops: st.map(([s, a, d]) => ({ s, a: toMin(a), d: toMin(d) })).sort((x, y) => (x.a ?? x.d) - (y.a ?? y.d)) }));

// 時刻 t 以降に from を出て to に最も早く着く経路（同着なら乗換が少ないもの）
function earliest(trains, from, to, t, opt) {
  const INF = 1e9;
  let prev = STATIONS.map(() => null);
  prev[from] = { time: t, legs: [] };
  let best = null;
  for (let k = 0; k < 4; k++) {
    const next = prev.slice();
    for (const tr of trains) {
      let board = null;
      for (const p of tr.stops) {
        if (board && p.a != null) {
          // 折り返しを使わない場合は、阿部野橋が出発・到着でない限り立ち寄らない
          if (!(p.s === ABENO && !opt.overshoot && from !== ABENO && to !== ABENO) && p.a < (next[p.s]?.time ?? INF))
            next[p.s] = { time: p.a, legs: [...board.label.legs, { from: board.s, dep: board.d, to: p.s, arr: p.a, type: tr.type, dest: tr.dest }] };
        }
        const l = prev[p.s];
        if (l && p.d != null && p.s !== to) {
          const wait = l.legs.length ? (p.s === ABENO ? opt.abenoMin : opt.changeMin) : 0;
          if (l.time + wait <= p.d) board = { s: p.s, d: p.d, label: l };
        }
      }
    }
    prev = next;
    if (next[to] && (!best || next[to].time < best.time)) best = next[to];
  }
  return best && best.legs.length ? { dep: best.legs[0].dep, arr: best.time, legs: best.legs } : null;
}

// 出発の候補（あとから出て同じか早く着く便がある出発は除く）
function options(trains, from, to, opt) {
  const deps = [...new Set(trains.flatMap(tr => tr.stops.filter(p => p.s === from && p.d != null).map(p => p.d)))].sort((a, b) => b - a);
  const out = [];
  let bestArr = 1e9;
  for (const d of deps) {
    const j = earliest(trains, from, to, d, opt);
    if (j && j.arr < bestArr) { bestArr = j.arr; out.unshift(j); }
  }
  return out;
}

const isOvershoot = (j, from, to) => from !== ABENO && to !== ABENO && j.legs.some(l => l.to === ABENO);
if (typeof module !== "undefined") module.exports = { STATIONS, toMin, prepare, earliest, options, isOvershoot };
