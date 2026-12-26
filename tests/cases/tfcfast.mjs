// 많은 교통 — 기호 재사용 · 먼 것은 캔버스 점 · 글자 줄이기(20-traffic · 26-rx)
export const name = '교통 많을 때';

export async function run(page, t) {
  await page.setViewportSize({ width: 390, height: 844 });
  const r = await page.evaluate(async () => {
    navGo('map'); await new Promise(r => setTimeout(r, 150));
    S.lat = 37.5; S.lon = 127.0; S.alt = 3000; leafMap.setView([37.5, 127.0], 10, { animate: false });
    const mk = (i, dl) => ({ hex: 'h' + i, cs: 'T' + i, lat: 37.5 + Math.sin(i) * (0.02 + i * 0.004) + dl, lon: 127.0 + Math.cos(i) * (0.02 + i * 0.004),
      alt: 3000 + (i % 7) * 500, gs: 120, trk: (i * 37) % 360, vs: 0, gnd: false, age: 3 });
    adsbOn = true;
    _adsb.list = Array.from({ length: 300 }, (_, i) => mk(i, 0));
    let t0 = performance.now(); _adsbDraw(); const first = performance.now() - t0;
    const marks = _adsbLayer.getLayers().length, dots = _adsbDots ? _adsbDots.getLayers().length : 0;
    const objA = _adsbMk.get('h0').m, labels = document.querySelectorAll('.tfc-l').length;
    _adsb.list = Array.from({ length: 300 }, (_, i) => mk(i, 0.001));
    t0 = performance.now(); _adsbDraw(); const second = performance.now() - t0;
    const same = _adsbMk.get('h0').m === objA, moved = Math.abs(_adsbMk.get('h0').m.getLatLng().lat - _adsb.list[0].lat) < 1e-9;
    leafMap.setZoom(7, { animate: false }); _adsbDraw();
    const farLabels = document.querySelectorAll('.tfc-l').length;
    // 줄어들면 남는 기호를 치운다
    _adsb.list = _adsb.list.slice(0, 5); _adsbDraw();
    const shrink = { marks: _adsbLayer.getLayers().length, dots: _adsbDots ? _adsbDots.getLayers().length : 0 };
    adsbToggle(false);
    const off = !_adsbLayer && !_adsbDots && _adsbMk.size === 0;
    return { first, second, marks, dots, labels, same, moved, farLabels, shrink, off };
  });
  t.ok(r.marks === 60 && r.dots === 240, `가까운 60대만 기호 · 나머지 ${r.dots}개는 캔버스 점`);
  t.ok(r.labels <= 30 && r.labels > 0, `글자는 가까운 것 위주로 (${r.labels}개)`);
  t.ok(r.same && r.moved, '다음 그리기에서 기호를 다시 만들지 않고 옮긴다');
  t.ok(r.second < 80, `300대 다시 그리기 ${r.second.toFixed(1)}ms (처음 ${r.first.toFixed(1)}ms)`);
  t.ok(r.farLabels < r.labels, `지도를 멀리 보면 글자를 줄인다 (${r.farLabels}개 — 경고 · 주의만)`);
  t.ok(r.shrink.marks === 5 && r.shrink.dots === 0 && r.off, '대수가 줄거나 끄면 남는 기호 · 점을 치운다');
  t.ok(page.errors.length === 0, '페이지 오류 없음' + (page.errors.length ? ': ' + page.errors.join(' | ') : ''));
}
