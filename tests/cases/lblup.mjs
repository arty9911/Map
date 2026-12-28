// HDG↑ 이름표 바로 세우기 · 겹침 숨기기(js/05-gps-map.js _lblUpright · js/12-design.js mapDeclutter · css/mapui.css --lbl-rot)
//   지도째 90° 돌려도 이름표 글자는 가로로 누워 있지 않고(바로 서고), 제 기호 곁에 붙어 있다.
//   랜드마크 · 헬기장 이름표도 겹치면 덜 중요한 것을 숨긴다.
export const name = 'HDG↑ 이름표 바로 세우기 · 겹침 숨기기';

export async function run(page, t) {
  const r = await page.evaluate(async () => {
    navGo('map'); leafMap.invalidateSize(false);
    if (mapHdgUp) toggleMapOrient();
    leafMap.setView([37.5, 127.0], 11, { animate: false });
    const g = L.layerGroup().addTo(leafMap);
    const lm = (lat, lon, k, txt) => L.marker([lat, lon], { interactive: false, icon: L.divIcon({ className: `lm-ic lm-k-${k}`, iconSize: [0, 0], html: `<span>${txt}</span>` }) }).addTo(g);
    const heli = (lat, lon, txt) => L.marker([lat, lon], { interactive: false, icon: L.divIcon({ className: '', iconSize: [18, 18], iconAnchor: [9, 9], html: `<div class="heli-sym">H<span class="heli-lbl">${txt}</span></div>` }) }).addTo(g);
    const a = lm(37.5, 127.0, 'bridge', '⌒ 시험대교가아주긴이름'), h = heli(37.52, 127.05, '시험헬기장');
    lm(37.6, 127.1, 'ic', '⇆ 겹침IC'); lm(37.6, 127.1, 'bridge', '⌒ 겹침대교');   // 같은 자리 두 개
    await new Promise(q => setTimeout(q, 50));
    const span = a.getElement().querySelector('span'), hl = h.getElement().querySelector('.heli-lbl');
    const box = el => { const b = el.getBoundingClientRect(); return { w: b.width, h: b.height, cx: b.left + b.width / 2, cy: b.top + b.height / 2, l: b.left, t: b.top }; };
    const out = { ow: span.offsetWidth, oh: span.offsetHeight, hw: hl.offsetWidth };
    out.n0 = box(span);
    toggleMapOrient(); _hdgUpRotate(90); await new Promise(q => setTimeout(q, 50));
    const anchor = () => { const p = leafMap.latLngToContainerPoint([37.5, 127.0]), m = document.getElementById('map').getBoundingClientRect();
      // #map 은 가운데를 축으로 -90° 돈다 — 기준점의 화면 자리를 같은 회전으로 셈
      const cx = m.left + m.width / 2, cy = m.top + m.height / 2, mw = document.getElementById('map').offsetWidth, mh = document.getElementById('map').offsetHeight;
      const x = p.x - mw / 2, y = p.y - mh / 2, th = -90 * Math.PI / 180;
      return { x: cx + x * Math.cos(th) - y * Math.sin(th), y: cy + x * Math.sin(th) + y * Math.cos(th) }; };
    out.u = box(span); out.hu = box(hl); out.anc = anchor(); out.var = document.getElementById('map').style.getPropertyValue('--lbl-rot');
    mapDeclutter();
    const ov = [...g.getLayers()].slice(2).map(m => getComputedStyle(m.getElement().querySelector('span')).visibility);
    out.ov = ov;
    toggleMapOrient(); await new Promise(q => setTimeout(q, 50));
    out.off = { var: document.getElementById('map').style.getPropertyValue('--lbl-rot'), b: box(span) };
    leafMap.removeLayer(g);
    return out;
  });
  t.ok(Math.abs(r.n0.w - r.ow) < 2 && r.ow > r.oh * 3, `N↑ — 이름표는 가로로 (${Math.round(r.n0.w)}×${Math.round(r.n0.h)})`);
  t.ok(r.var === '90deg' && Math.abs(r.u.w - r.ow) < 2 && Math.abs(r.u.h - r.oh) < 2, `HDG↑ 90° — 랜드마크 이름표가 바로 선다 (${Math.round(r.u.w)}×${Math.round(r.u.h)} · ${r.var})`);
  t.ok(Math.hypot(r.u.cx - r.anc.x, r.u.cy - r.anc.y) < 3, `HDG↑ — 이름표 가운데가 제 기준점에 그대로 (${Math.round(r.u.cx - r.anc.x)}, ${Math.round(r.u.cy - r.anc.y)}px)`);
  t.ok(Math.abs(r.hu.w - r.hw) < 2, `HDG↑ — 헬기장 이름표도 바로 선다 (${Math.round(r.hu.w)} / ${r.hw})`);
  t.eq(r.ov.sort().join(','), 'hidden,visible', '같은 자리 랜드마크 이름표 둘 — 하나만 남긴다');
  t.ok(r.off.var === '0deg' && Math.abs(r.off.b.w - r.ow) < 2, 'N↑ 로 돌아오면 이름표 회전도 0');
}
