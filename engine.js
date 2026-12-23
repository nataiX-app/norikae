// 経路計算。data = [平日の列車[], 土休日の列車[]]、列車 = [種別, 行先, [[駅, 着, 発], ...]]
const STATIONS = ["川西","富田林","古市","道明寺","藤井寺","河内松原","河堀口","大阪阿部野橋","天王寺（御堂筋線）","新大阪","なんば","淀屋橋","梅田","西中島南方","京橋","寺田町","金剛","北野田","堺東","南海難波"];
const ABENO = 7, TENNOJI = 8, SHINOSAKA = 9;
// 御堂筋線の駅（南から北）と、天王寺からの所要（分。各駅の発車時刻の差から）
const METRO = [["天王寺", TENNOJI, 0], ["なんば", 10, 7], ["淀屋橋", 11, 13], ["梅田", 12, 16], ["西中島南方", 13, 21], ["新大阪", SHINOSAKA, 23]];
const toMin = s => { const m = /^(\d+)[:：](\d+)$/.exec(s); if (!m) return null; const h = +m[1]; return (h < 3 ? h + 24 : h) * 60 + +m[2]; };
const prepare = list => list.filter(t => !t[0].includes("特急")).map(([type, dest, st]) =>
  ({ type, dest, stops: st.map(([s, a, d]) => ({ s, a: toMin(a), d: toMin(d) })).sort((x, y) => (x.a ?? x.d) - (y.a ?? y.d)) }));

// 各駅の発車時刻を「その駅から先へ行く列車」にする。到着は所要の目安を足す
// 北行きの負の値は中津行（梅田より先の西中島南方・新大阪には行かない）
function metroTrains(metro, day) {
  const out = [];
  for (const [key, line, dest] of [["n", METRO, "新大阪方面"], ["s", [...METRO].reverse(), "天王寺方面"]]) {
    line.forEach(([name, id, pos], i) => {
      for (const v of metro.st[key][name]?.[day] ?? []) {
        const d = Math.abs(v);
        const ahead = line.slice(i + 1).filter(x => v > 0 || x[2] <= 16);
        out.push({ type: "御堂筋線", dest: v < 0 ? "中津行き" : dest, metro: true, stops: [{ s: id, a: null, d }, ...ahead.map(x => ({ s: x[1], a: d + Math.abs(x[2] - pos), d: null }))] });
      }
    });
  }
  return out;
}

// 阿部野橋と御堂筋線天王寺は徒歩で乗り換える
function walk(labels, opt) {
  const out = labels.slice();
  for (const [a, b] of [[ABENO, TENNOJI], [TENNOJI, ABENO]]) {
    const l = labels[a];
    if (!l || l.legs.at(-1)?.walk) continue;
    const time = l.time + opt.walkMin;
    if (time < (out[b]?.time ?? 1e9)) out[b] = { time, legs: [...l.legs, { from: a, dep: l.time, to: b, arr: time, walk: true }] };
  }
  return out;
}

// 時刻 t 以降に from を出て to に最も早く着く経路（同着なら乗換が少ないもの）
function earliest(trains, from, to, t, opt) {
  const INF = 1e9;
  let prev = STATIONS.map(() => null);
  prev[from] = { time: t, legs: [] };
  prev = walk(prev, opt);
  let best = prev[to] && from !== to ? prev[to] : null;
  for (let k = 0; k < 4; k++) {
    const next = prev.slice();
    for (const tr of trains) {
      let board = null;
      for (const p of tr.stops) {
        if (board && p.a != null) {
          if (p.a < (next[p.s]?.time ?? INF))
            next[p.s] = { time: p.a, legs: [...board.label.legs, { from: board.s, dep: board.d, to: p.s, arr: p.a, type: tr.type, dest: tr.dest }] };
        }
        const l = prev[p.s];
        if (l && p.d != null && p.s !== to) {
          const last = l.legs.at(-1);
          const wait = !last || last.walk ? 0 : p.s === ABENO ? opt.abenoMin : opt.changeMin;
          // 折り返し＝近鉄で阿部野橋に着いて、また近鉄で戻る
          const back = p.s === ABENO && !tr.metro && last && !last.walk;
          // 同じ御堂筋線の中では乗り継がない
          if (tr.metro && last && !last.walk && last.type === "御堂筋線") continue;
          if (l.time + wait <= p.d && (opt.overshoot || !back)) board = { s: p.s, d: p.d, label: l };
        }
      }
    }
    prev = walk(next, opt);
    if (prev[to] && (!best || prev[to].time < best.time)) best = prev[to];
  }
  return best && best.legs.length ? { dep: best.legs[0].dep, arr: best.time, legs: best.legs } : null;
}

// 出発の候補（あとから出て同じか早く着く便がある出発は除く）
function options(trains, from, to, opt) {
  const near = from === ABENO ? TENNOJI : from === TENNOJI ? ABENO : null; // 歩いた先から乗る場合
  const deps = [...new Set(trains.flatMap(tr => tr.stops.filter(p => p.d != null && (p.s === from || p.s === near)).map(p => p.s === from ? p.d : p.d - opt.walkMin)))].sort((a, b) => b - a);
  const out = [];
  let bestArr = 1e9;
  for (const d of deps) {
    const j = earliest(trains, from, to, d, opt);
    if (j && j.arr < bestArr) { bestArr = j.arr; out.unshift(j); }
  }
  return out;
}

const isOvershoot = j => j.legs.some((l, i) => { const n = j.legs[i + 1]; return l.to === ABENO && !l.walk && n && !n.walk && n.from === ABENO; });
if (typeof module !== "undefined") module.exports = { STATIONS, metroTrains, toMin, prepare, earliest, options, isOvershoot };
