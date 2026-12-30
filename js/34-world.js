// ════════════════════════════════════════════════════════════════
//  34-world — 세계 주요 공항(OurAirports · 공개 자료)
//    · data/world_airports.json — 정기편이 있는 대형 공항 1,141곳(한국 공항은 AIRPORTS_KR 의 자세한 자료를 쓰므로 뺐다)
//    · 지도 기호(줌 4부터, 이름표는 줌 8부터) · 찾기 · D→ · 경로 지점(identIndex 의 apt) · NRST '세계 공항' 묶음
// ════════════════════════════════════════════════════════════════
const WA_URL = 'data/world_airports.json', WA_Z = 4, WA_LBL_Z = 8, WA_NRST_NM = 300;
let WORLD_APTS = [], WORLD_APTS_META = null;
let worldAptOn = appStore.flag('worldAptOn', true);
let _waGroup = null, _waDrawn = null;

async function waLoad() {
  try {
    const r = await fetch(WA_URL);
    if (!r.ok) return false;
    const d = await r.json(), F = d.fields;
    WORLD_APTS = d.airports.map(row => { const a = {}; F.forEach((k, i) => { a[k] = row[i]; }); return a; });
    WORLD_APTS_META = { source: d.source, license: d.license, updated: d.source_data_updated };
    try { if (typeof _idIdx !== 'undefined') _idIdx = null; } catch (e) { _swallow(e); }   // 찾기 색인을 새로
    waDraw(true);
    return true;
  } catch (e) { _swallow(e); return false; }
}
function waSub(a) {
  return [a.iata, a.city, a.country_name].filter(Boolean).join(' · ');
}
function waPopupHtml(a) {
  return _mapSymPopup({
    title: `✈ ${escHtml(a.icao)} ${escHtml(a.name)}`, color: '#5e35b1', name: a.icao, lat: a.lat, lon: a.lon,
    sub: escHtml(waSub(a)) + (a.elev_ft != null ? ` · 표고 ${uAltC(a.elev_ft)}` : '') +
      (a.runways ? `<br>RWY ${escHtml(a.runways)}` : '') + (a.freqs ? `<br>${escHtml(a.freqs)}` : ''),
    note: 'OurAirports 공개 자료 — 비행 전 그 나라 AIP · NOTAM 으로 확인하십시오',
  });
}
function waDraw(force) {
  if (typeof leafMap === 'undefined' || !leafMap) return;
  const z = leafMap.getZoom(), view = leafMap.getBounds();
  const sig = [z, worldAptOn, WORLD_APTS.length].join();
  if (!force && _waDrawn && _waDrawn.sig === sig && _waDrawn.b.contains(view)) return;
  if (_waGroup) { leafMap.removeLayer(_waGroup); _waGroup = null; }
  const vb = view.pad(0.5);
  _waDrawn = { sig, b: vb };
  if (!worldAptOn || z < WA_Z || !WORLD_APTS.length) return;
  _waGroup = L.layerGroup();
  WORLD_APTS.forEach(a => {
    if (!vb.contains([a.lat, a.lon])) return;
    const lbl = z >= WA_LBL_Z ? `<span class="wapt-lbl">${escHtml(a.icao)}</span>` : '';
    const mk = L.marker([a.lat, a.lon], { keyboard: false, icon: L.divIcon({ className: '', iconSize: [12, 12], iconAnchor: [6, 6],
      html: `<div class="wapt-sym">${lbl}</div>` }) });
    mk.bindPopup(() => waPopupHtml(a), { maxWidth: 300 });
    mk._wapt = a;
    _waGroup.addLayer(mk);
  });
  _waGroup.addTo(leafMap);
}
function waNearest(n, lat, lon) {
  lat = lat == null ? S.lat : lat; lon = lon == null ? S.lon : lon;
  return WORLD_APTS.map(a => Object.assign({}, a, { d: distance(lat, lon, a.lat, a.lon), brg: toMag(bearing(lat, lon, a.lat, a.lon)) }))
    .sort((a, b) => a.d - b.d).slice(0, n || 5);
}
function worldAptToggle() {
  worldAptOn = !worldAptOn; appStore.setFlag('worldAptOn', worldAptOn);
  waDraw(true);
}

appOn('map:view', () => waDraw());
appOn('layers:rows', () =>
  `<!--ly:apt--><label class="aspc-item"><input type="checkbox" ${worldAptOn ? 'checked' : ''} data-onchange="worldAptToggle()">` +
    `<span style="color:#9575cd;">■</span> 세계 주요 공항 <span class="aspc-sub">OurAirports · 줌 ${WA_Z}+</span></label>`);
// NRST — 300NM 안의 세계 공항(나라 밖으로 나갔을 때)
appOn('cdu:screen', (mode, container) => {
  if (mode !== 'NRST' || !worldAptOn || !WORLD_APTS.length) return;
  const rows = waNearest(5).filter(a => a.d <= WA_NRST_NM).map(a =>
    `<div class="nrst-row wapt">` +
      `<div class="nrst-main"><div class="nrst-id">${escHtml(a.icao)} <span>${escHtml(a.name)}</span></div>` +
      `<div class="nrst-sub">${escHtml(waSub(a))}${a.longest_rwy_ft ? ` · 최장 ${a.longest_rwy_ft.toLocaleString()}ft` : ''}${a.elev_ft != null ? ` · 표고 ${a.elev_ft}ft` : ''}</div></div>` +
      `<div class="nrst-nav"><b>${brg3(a.brg)}°</b><span>${uDistC(a.d)}</span></div>` +
      `<div class="nrst-acts"><div ${act('mapDirectToPoint', a.icao, a.lat, a.lon)} class="ui-btn primary sm">D→</div></div></div>`).join('');
  if (rows) container.insertAdjacentHTML('beforeend',
    `<div class="nrst-sec">세계 공항 <span>OurAirports · ${WA_NRST_NM}NM 안</span></div><div class="nrst-list">${rows}</div>`);
});

appRegister({ worldAptToggle });
waLoad();
