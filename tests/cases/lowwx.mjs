// 저고도 기상(js/35-lowwx.js) — 공항 METAR 색 점 · 격자 예보 기호(Open-Meteo) · 시각 넘기기
//   바깥 자료는 쓰지 않는다 — METAR 중계 자료를 끼워 두고 omGet 을 바꿔 가짜 예보를 돌려준다.
export const name = '저고도 기상 — 공항 색 점 · 격자 예보';

export async function run(page, t) {
  // ── 1 갈래 셈 ──
  const cat = await page.evaluate(() => [
    lowWxCat({ vis: 20000, low: 10, code: 1, pr: 0 }),
    lowWxCat({ vis: 3000, low: 10, code: 3, pr: 0 }),
    lowWxCat({ vis: 20000, low: 85, code: 3, pr: 0 }),
    lowWxCat({ vis: 800, low: 100, code: 45, pr: 0 }),
    lowWxCat({ vis: 20000, low: 30, code: 95, pr: 3 }),
    lowWxCat(null),
  ]);
  t.eq(cat.join(','), 'VFR,MVFR,MVFR,IFR,IFR,', `예보 갈래 — 시정 · 낮은 구름 · 안개 · 뇌우 (${cat.join(',')})`);

  // ── 2 격자 — 눈금에 맞고 개수 한도 안 ──
  const gr = await page.evaluate(() => {
    const b = L.latLngBounds([36.0, 126.0], [38.0, 129.0]);
    const a = lowWxGrid(b, 400, 700), c = lowWxGrid(b, 4000, 7000);
    const big = lowWxGrid(L.latLngBounds([33, 124], [39, 131]), 3000, 3000);
    const onStep = a.every(p => Math.abs(p.lat / 0.25 - Math.round(p.lat / 0.25)) < 1e-6 || Math.abs(p.lat / 0.5 - Math.round(p.lat / 0.5)) < 1e-6 || Math.abs(p.lat * 20 - Math.round(p.lat * 20)) < 1e-6);
    return { n: a.length, n2: c.length, big: big.length, onStep, url: lowWxUrl(a.slice(0, 2)), keys: new Set(a.map(p => p.k)).size === a.length };
  });
  t.ok(gr.n >= 4 && gr.n <= 80 && gr.n2 <= 80 && gr.big <= 80 && gr.keys && gr.onStep, `격자 점 — 눈금에 맞고 80개 안 (${gr.n} · ${gr.n2} · ${gr.big})`);
  t.ok(/api\.open-meteo\.com\/v1\/forecast\?latitude=/.test(gr.url) && /cloud_cover_low/.test(gr.url) && /visibility/.test(gr.url) && /wind_speed_925hPa/.test(gr.url), '한 번에 여러 점의 구름 · 시정 · 2,500ft 바람');

  // ── 3 켜기 — 공항 색 점 · 격자 기호 · 상태 줄 · 레이어 줄 ──
  const on = await page.evaluate(async () => {
    const keep = { om: omGet, relay: _metarRelay.map, at: _metarRelay.at };
    const now = Date.now(), d = new Date(now), z = n => String(n).padStart(2, '0');
    const stamp = `${z(d.getUTCDate())}${z(d.getUTCHours())}${z(d.getUTCMinutes())}Z`;
    _metarRelay.map = {
      RKSS: { raw: `RKSS ${stamp} 27010KT 9999 FEW030 20/10 Q1003`, obs: now - 10 * 60e3 },
      RKSI: { raw: `RKSI ${stamp} 09005KT 3000 BR BKN012 15/14 Q1008`, obs: now - 10 * 60e3 },
      RKPK: { raw: `RKPK ${stamp} 00000KT 0800 FG VV002 12/12 Q1010`, obs: now - 10 * 60e3 },
      RKTU: { raw: `RKTU 010000Z 27010KT 9999 FEW030 20/10 Q1003`, obs: now - 30 * 3600e3 },
    };
    _metarRelay.at = now;
    let calls = 0;
    const hr = Math.floor(now / 3600e3) * 3600;
    omGet = async url => {
      calls++;
      const n = new URL(url).searchParams.get('latitude').split(',').length;
      const time = Array.from({ length: 30 }, (_, i) => hr + i * 3600);
      const one = () => ({ hourly: { time, cloud_cover_low: time.map((_, i) => i < 3 ? 10 : 90), visibility: time.map(() => 20000),
        precipitation: time.map((_, i) => i < 3 ? 0 : 1.2), weather_code: time.map((_, i) => i < 3 ? 1 : 61),
        wind_speed_925hPa: time.map(() => 22), wind_direction_925hPa: time.map(() => 270), wind_speed_10m: time.map(() => 8), wind_direction_10m: time.map(() => 250) } });
      return n === 1 ? one() : Array.from({ length: n }, one);
    };
    leafMap.setView([37.0, 127.5], 8, { animate: false });
    _lw.pts.clear(); _lw.off = 0;
    lowWxToggle(true);
    for (let i = 0; i < 60 && (!document.querySelector('.lw-g') || !document.querySelector('.lw-a')); i++) await new Promise(r => setTimeout(r, 50));
    const g = document.querySelectorAll('.lw-g').length, a = [...document.querySelectorAll('.lw-a')].map(e => e.className);
    const tag = (document.getElementById('wxr-tag') || {}).textContent || '';
    const row = appCollect('layers:rows').join('');
    const c1 = calls;
    // 같은 자리를 다시 그리면 받지 않는다
    await lowWxRefresh();
    const c2 = calls;
    // 3시간 뒤 — 낮은 구름 90% → 주의, 강수 기호
    lowWxStep(1); lowWxStep(1); lowWxStep(1);
    const later = { mv: document.querySelectorAll('.lw-g.lw-MVFR').length, rain: document.querySelectorAll('.lw-g em').length, tag: document.getElementById('wxr-tag').textContent };
    for (let i = 0; i < 30; i++) lowWxStep(1);
    const capped = _lw.off;
    // 공항 점 누르면 METAR
    const m = _lw.apt.getLayers().find(x => /RKPK/.test(x.getPopup().getContent()));
    const pop = m ? m.getPopup().getContent() : '';
    const gp = _lw.layer.getLayers()[0].getPopup().getContent();
    const flag = appStore.flag('lowWxOn', false);
    lowWxToggle(false);
    const off = { g: document.querySelectorAll('.lw-g').length, a: document.querySelectorAll('.lw-a').length, tag: !!document.getElementById('wxr-tag'), flag: appStore.flag('lowWxOn', true) };
    omGet = keep.om; _metarRelay.map = keep.relay; _metarRelay.at = keep.at; _lw.off = 0;
    return { g, a, tag, row, c1, c2, later, capped, pop, gp, flag, off };
  });
  t.ok(on.g >= 4, `격자 예보 기호를 지도에 그린다 (${on.g}개)`);
  t.ok(on.a.some(c => /lw-VFR/.test(c)) && on.a.some(c => /lw-MVFR/.test(c)) && on.a.some(c => /lw-IFR/.test(c)) && on.a.some(c => /\bst\b/.test(c)),
    `공항 색 점 — VFR · 주의 · IFR · 오래된 관측은 빈 점 (${on.a.length}곳)`);
  t.ok(/저고도 \d{2}시/.test(on.tag) && /참고용/.test(on.tag), `상태 줄에 예보 시각 · 참고용 (${on.tag.trim().slice(0, 40)})`);
  t.ok(/data-onchange="lowWxToggle\(\)"/.test(on.row) && /저고도 기상/.test(on.row), '레이어 창에 "저고도 기상" 줄');
  t.ok(on.c1 >= 1 && on.c2 === on.c1, `받은 점은 다시 받지 않는다 (${on.c1} → ${on.c2})`);
  t.ok(on.later.mv >= 4 && on.later.rain >= 4 && /\+3h/.test(on.later.tag), `시각 넘기기 — 3시간 뒤 낮은 구름 · 비 (주의 ${on.later.mv} · ☂ ${on.later.rain})`);
  t.eq(on.capped, 24, '24시간 뒤까지만');
  t.ok(/RKPK/.test(on.pop) && /IFR/.test(on.pop) && /VV002/.test(on.pop) && /기상청/.test(on.pop), '공항 점 — METAR 원문 · 갈래 · 출처');
  t.ok(/2,500ft 바람/.test(on.gp) && /Open-Meteo/.test(on.gp) && /공식 예보/.test(on.gp), '격자 점 — 바람 · 출처 · 공식 예보 안내');
  t.ok(on.flag === true && on.off.g === 0 && on.off.a === 0 && !on.off.tag && on.off.flag === false, '끄면 모두 걷고 상태 줄도 없앤다 · 켠 상태를 기억');

  // ── 4 레이어 창 '기상' 묶음의 '저고도 기상' 칸(2026-12 — 지도 줄 단추에서 옮김) ──
  const btn = await page.evaluate(async () => {
    const keep = omGet; omGet = async () => [];
    const b = document.getElementById('lowwx-btn');
    const r = { hidden: !!(b && !b.getBoundingClientRect().width), inWx: /lowWxToggle/.test(_lySecRows().wx), was: lowWxOn };
    const keepSec = _lySecOpen.wx; _lySecOpen.wx = true;
    setSolo('map'); toggleAwyLayer();
    const box = () => document.querySelector('#awy-panel input[data-onchange="lowWxToggle()"]');
    box().click(); await new Promise(q => setTimeout(q, 50));
    r.on1 = lowWxOn; r.act1 = b.classList.contains('active');
    r.cnt = !!document.querySelector('#awy-panel .ly-sec[data-sec="wx"] .ly-n');
    box().click(); await new Promise(q => setTimeout(q, 50));
    r.on2 = lowWxOn;
    toggleAwyLayer(); _lySecOpen.wx = keepSec;
    omGet = keep; return r;
  });
  t.ok(btn.hidden && btn.inWx, '저고도 기상은 레이어 창의 기상 묶음에 있다(지도 줄 단추는 숨김)');
  t.ok(btn.was === false && btn.on1 && btn.act1 && btn.cnt && !btn.on2, '누르면 켜지고(기상 묶음 수) 다시 누르면 꺼진다');
}
