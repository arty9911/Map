// 국내 18개 공항 계기접근절차(js/data/ifr-procedures.js approaches) — AIP 계기접근 차트(INSTR APCH CHART)에서 뽑은 자료
//   모든 공항에 있는가 · 끝이 그 활주로 시단인가 · ILS/LOC 마지막 구간이 로컬라이저 코스와 같은 방향인가
//   · 차트에 찍힌 FAF 좌표와 맞는가(옮겨 적다 틀리면 여기서 튄다)
export const name = '계기접근절차 자료 — 18개 공항';

export async function run(page, t) {
  const r = await page.evaluate(() => {
    const want = ['RKJB', 'RKJJ', 'RKJK', 'RKJY', 'RKNW', 'RKNY', 'RKPC', 'RKPD', 'RKPK',
                  'RKPS', 'RKPU', 'RKSI', 'RKSM', 'RKSS', 'RKTH', 'RKTL', 'RKTN', 'RKTU'];
    const thr = {};
    RUNWAYS.forEach(a => (a.rwys || []).forEach(w => { const [x, y] = w.id.split('/'); thr[a.apt + '|' + x] = w.a; thr[a.apt + '|' + y] = w.b; }));
    const out = { empty: [], total: 0, endBad: [], thrFar: [], legLong: [], locBad: [], badCoord: [] };
    for (const icao of want) {
      const aps = (IFR_DB[icao] && IFR_DB[icao].approaches) || [];
      if (!aps.length) out.empty.push(icao);
      out.total += aps.length;
      for (const a of aps) {
        const w = a.wps, last = w[w.length - 1];
        const rw = (/RWY\s*(\d{2}[LRC]?)/.exec(a.name) || [])[1];
        if (w.length < 2 || last.ident !== 'RW' + rw) out.endBad.push(`${icao} ${a.name} → ${last.ident}`);
        w.forEach(p => { if (!(p.lat > 32 && p.lat < 39 && p.lon > 124 && p.lon < 131)) out.badCoord.push(`${icao} ${a.name} ${p.ident}`); });
        const T = thr[icao + '|' + rw];
        if (T) { const m = distance(T[0], T[1], last.lat, last.lon) * 1852; if (m > 700) out.thrFar.push(`${icao} ${a.name} ${Math.round(m)}m`); }
        for (let i = 1; i < w.length; i++) {
          const d = distance(w[i - 1].lat, w[i - 1].lon, w[i].lat, w[i].lon);
          if (d > 40) out.legLong.push(`${icao} ${a.name} ${w[i - 1].ident}→${w[i].ident} ${d.toFixed(0)}NM`);
        }
        if (/^(ILS|LOC)\b/.test(a.name)) {
          const L = LOC_STATIONS.find(x => x.apt === icao && x.rwy === rw);
          if (L) {
            const p = w[w.length - 2], fin = toMag(bearing(p.lat, p.lon, last.lat, last.lon));
            const df = Math.abs(((fin - L.crs + 540) % 360) - 180);
            if (df > 15) out.locBad.push(`${icao} ${a.name} ${Math.round(fin)}°/${L.crs}°`);
          }
        }
      }
    }
    // 차트에 찍힌 FAF 좌표(도·분·초)와 자료의 거리(NM)
    const dms = (d, m, s) => d + m / 60 + s / 3600;
    const at = (icao, name, ident) => (IFR_DB[icao].approaches.find(a => a.name === name) || { wps: [] }).wps.find(x => x.ident === ident);
    const spot = [
      ['RKSI', 'RNP RWY 15L · MUNAN', 'NOPEN', dms(37, 32, 53.5), dms(126, 22, 58.5)],
      ['RKJB', 'VOR RWY 01 · OLBES', 'MUN D5.0', dms(34, 53, 40), dms(126, 22, 58)],
      ['RKJY', 'VOR RWY 17', 'YSU D6.0', dms(34, 56, 0), dms(127, 33, 59)],
      ['RKJY', 'ILS Y RWY 35', 'IYSU D5.2', dms(34, 45, 21), dms(127, 39, 34)],
      ['RKPD', 'ILS RWY 01 · TENUL', 'IJDG D5.0', dms(33, 18, 10), dms(126, 42, 43)],
      ['RKSS', 'VOR RWY 32L', 'KIP D6.6', dms(37, 28, 41), dms(126, 53, 16)],
      ['RKTN', 'ILS Y RWY 31L', 'ITAG D7.0', dms(35, 49, 19.7), dms(128, 47, 14.5)],
    ];
    out.spot = spot.map(([icao, name, id, la, lo]) => { const p = at(icao, name, id); return [icao + ' ' + id, p ? distance(la, lo, p.lat, p.lon) : null]; });
    return out;
  });
  t.eq(r.empty.join(','), '', `18개 공항 모두 접근절차가 있다 (모두 ${r.total}개)`);
  t.ok(r.total >= 180, `접근절차 수 (${r.total})`);
  t.eq(r.endBad.join(' / '), '', '모든 접근절차는 이름의 활주로 시단(RWxx)에서 끝난다');
  t.eq(r.badCoord.join(' / '), '', '좌표가 모두 국내 범위 안');
  t.eq(r.thrFar.join(' / '), '', '끝점이 활주로 자료의 시단과 700m 안');
  t.eq(r.legLong.join(' / '), '', '한 구간이 40NM 을 넘지 않는다');
  t.eq(r.locBad.join(' / '), '', 'ILS · LOC 마지막 구간이 그 활주로 로컬라이저 코스와 15° 안');
  r.spot.forEach(([k, d]) => t.ok(d !== null && d < 0.15, `차트의 FAF 좌표와 맞는다 — ${k} (${d === null ? '없음' : d.toFixed(2) + 'NM'})`));
}
