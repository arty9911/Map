// ══════════════════════════════════════════════════════════════════
//  12-layers — 지도 레이어: NDB · 활주로(+ 진입 연장선)
// ══════════════════════════════════════════════════════════════════
// 켜고 끄기는 지도 AWY 패널(항로 표시 목록 아래)과 CDU ⚙ Setting 두 곳에서 한다.
// 상태는 기기에 남는다(ndbOn · rwyOn — appStore.flag).

// 지도 위 지점으로 곧장(Direct-To) — 비행계획 끝에 넣고 지금 자리에서 그리로.
// 이미 같은 이름·자리의 지점이 계획에 있으면 새로 넣지 않고 그 지점으로 간다.
function mapDirectToPoint(ident, lat, lon) {
  appEmit('dto:point', ident);   // 최근 공항(18-design)
  let i = S.wps.findIndex(w => w.ident === ident && Math.abs(w.lat - lat) < 1e-5 && Math.abs(w.lon - lon) < 1e-5);
  if (i < 0) { pushWP({ ident, lat, lon }); i = S.wps.length - 1; }
  const wp = S.wps[i];
  delete wp.inCrs;
  S.awp = i;
  S.fwp = -1;
  S.dtoLive = true;
  try { if (!obsOn) S.crs = bearing(S.lat, S.lon, wp.lat, wp.lon); } catch (e) { _swallow(e); }
  updateWpMarkers(); updateNav();
  try { _fplPersist(); } catch (e) { _swallow(e); }
  try { fpRender(); } catch (e) { _swallow(e); }
  try { leafMap.closePopup(); } catch (e) { _swallow(e); }
  uiToast(`D→ ${ident}`);
}

// 현재 위치에서 그 지점까지 — "045°M · 12.3NM"
function _lyFromAc(lat, lon) {
  try {
    if (!Number.isFinite(S.lat) || !Number.isFinite(S.lon)) return '';
    const d = distance(S.lat, S.lon, lat, lon);
    return `현재 위치에서 ${brg3(toMag(bearing(S.lat, S.lon, lat, lon)))}°M · ${uDist(d)}`;
  } catch (e) { return ''; }
}

// ──────────────────────────────────────────────────────────────────
//  NDB
// ──────────────────────────────────────────────────────────────────
// 기호는 차트처럼 점으로 된 동그라미 + 가운데 점. 멀리서(줌 8 미만)는 그리지 않고,
// 줌 9 부터 식별부호·주파수를 붙인다.
const NDB_COL = '#c77dff', NDB_LBL = '#f0e0ff';
const NDB_MIN_Z = 8, NDB_LBL_Z = 10;
let ndbLayerOn = appStore.flag('ndbOn', true);
let _ndbGroup = null, _ndbLbl = null;

// 이름표 — 식별부호에 주파수가 이미 붙은 것(NEUNGG900 · 900)은 한 번만: 'NEUNGG 900'
function ndbLabel(n) {
  const id = String(n.id || ''), f = String(n.freq || '');
  return f && id.length > f.length && id.endsWith(f) ? `${id.slice(0, -f.length)} ${f}` : `${id} ${f}`.trim();
}
function _ndbIcon(n, withLbl) {
  const dots = [];
  for (let k = 0; k < 10; k++) {
    const a = k / 10 * Math.PI * 2;
    dots.push(`<circle cx="${(8 + 6 * Math.cos(a)).toFixed(2)}" cy="${(8 + 6 * Math.sin(a)).toFixed(2)}" r="1.1" fill="${NDB_COL}"/>`);
  }
  const svg = `<svg width="16" height="16" viewBox="0 0 16 16" style="display:block;filter:drop-shadow(0 0 1.2px #000);">` +
    `${dots.join('')}<circle cx="8" cy="8" r="3.2" fill="none" stroke="${NDB_COL}" stroke-width="1"/>` +
    `<circle cx="8" cy="8" r="1.4" fill="${NDB_COL}"/></svg>`;
  const lbl = withLbl
    ? `<div class="ndb-lbl" style="position:absolute;left:17px;top:0;color:${NDB_LBL};font-size:10px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;` +
      `font-weight:bold;white-space:nowrap;background:rgba(30,0,45,.62);padding:0 3px;border-radius:3px;text-shadow:0 0 2px #000;">${ndbLabel(n)}</div>` : '';
  return L.divIcon({ html: `<div class="ndb-sym" style="position:relative;">${svg}${lbl}</div>`,
                     iconSize: [16, 16], iconAnchor: [8, 8], className: '' });
}
function ndbPopupHtml(n) {
  const from = _lyFromAc(n.lat, n.lon);
  return _mapSymPopup({
    title: `◎ ${n.id}`, color: '#8e44ad', name: n.id, lat: n.lat, lon: n.lon,
    sub: `NDB ${n.name !== n.id ? n.name + ' · ' : ''}${n.freq} kHz`,
    note: from,
    extra: [{ label: 'D→ Direct-To', onclick: `mapDirectToPoint('${n.id}',${n.lat},${n.lon})`, fg: '#8e44ad', bg: '#f5ecfb' }],
  });
}
function _ndbDraw() {
  if (_ndbGroup) { try { leafMap.removeLayer(_ndbGroup); } catch (e) { _swallow(e); } _ndbGroup = null; }
  if (!ndbLayerOn || typeof NAVAID_NDB === 'undefined') return;
  const z = leafMap.getZoom();
  if (z < NDB_MIN_Z) { _ndbLbl = null; return; }
  _ndbLbl = z >= NDB_LBL_Z;
  _ndbGroup = L.layerGroup();
  NAVAID_NDB.forEach(n => {
    const mk = L.marker([n.lat, n.lon], { icon: _ndbIcon(n, _ndbLbl), keyboard: false, still: true });
    mk.bindTooltip(`${n.name} (${n.id}) NDB<br>${n.freq} kHz`, { sticky: true });
    mk.bindPopup(() => ndbPopupHtml(n), { maxWidth: 280 });
    mk._ndb = n;
    _ndbGroup.addLayer(mk);
  });
  _ndbGroup.addTo(leafMap);
}
function ndbToggle(on) {
  ndbLayerOn = typeof on === 'boolean' ? on : !ndbLayerOn;
  appStore.setFlag('ndbOn', ndbLayerOn);
  _ndbDraw();
  _lyPanelSync();
}

// ──────────────────────────────────────────────────────────────────
//  활주로 + 진입 연장선
// ──────────────────────────────────────────────────────────────────
// 위성 지도에서도 활주로 방향이 한눈에 보이게, 확대하면 활주로 면(실제 폭)과
// 양끝 번호, 시단에서 바깥으로 3NM 뻗은 연장선(1NM 마다 눈금)을 그린다.
//   · 연장선: 줌 10 이상   · 활주로 면: 줌 11 이상   · 끝 번호: 줌 12 이상
const RWY_EXT_NM = 3;
const RWY_EXT_Z = 10, RWY_BODY_Z = 11, RWY_NUM_Z = 12;
let rwyLayerOn = appStore.flag('rwyOn', true);
let _rwyGroup = null, _rwyZoomKey = '';

// 위경도 점에서 방위(진북) brg 로 dNM 만큼 — 짧은 거리라 평면 근사로 충분하다
function _rwyOffset(lat, lon, brgDeg, dNM) {
  const b = brgDeg * Math.PI / 180, dLat = dNM / 60 * Math.cos(b);
  const dLon = dNM / 60 * Math.sin(b) / Math.cos(lat * Math.PI / 180);
  return [lat + dLat, lon + dLon];
}
// 번호를 착륙 방향(land)의 왼쪽/오른쪽으로 비킨다 — L · R 만, C 와 홑 활주로는 그대로
const RWY_NUM_SIDE_NM = 0.1;
function _rwySide(p, land, id) {
  const s = /L$/.test(id || '') ? -1 : /R$/.test(id || '') ? 1 : 0;
  return s ? _rwyOffset(p[0], p[1], land + 90 * s, RWY_NUM_SIDE_NM) : p;
}
// 한 활주로의 그릴거리 — 테스트도 이 값을 본다
function rwyGeometry(r) {
  const [aLat, aLon] = r.a, [bLat, bLon] = r.b;
  const ab = bearing(aLat, aLon, bLat, bLon);          // a → b (진북)
  const halfNM = (r.w || 45) / 2 / 1852;
  const L1 = _rwyOffset(aLat, aLon, ab - 90, halfNM), R1 = _rwyOffset(aLat, aLon, ab + 90, halfNM);
  const L2 = _rwyOffset(bLat, bLon, ab - 90, halfNM), R2 = _rwyOffset(bLat, bLon, ab + 90, halfNM);
  const ids = String(r.id || '').split('/');
  return {
    body: [L1, L2, R2, R1],
    // a 쪽 연장선은 b→a 방향으로 a 바깥에, b 쪽은 그 반대
    extA: [[aLat, aLon], _rwyOffset(aLat, aLon, ab + 180, RWY_EXT_NM)],
    extB: [[bLat, bLon], _rwyOffset(bLat, bLon, ab, RWY_EXT_NM)],
    ticksA: [1, 2, 3].map(k => _rwyOffset(aLat, aLon, ab + 180, k)),
    ticksB: [1, 2, 3].map(k => _rwyOffset(bLat, bLon, ab, k)),
    // a 시단으로 내리는 활주로 번호는 앞쪽(15L/33R 의 15L) — 착륙 방향이 a→b
    // 평행 활주로(14L/14R)는 번호가 한 자리에 겹쳐 '14L14R' 로 읽혔다 — L 은 내리는 쪽에서 왼쪽, R 은 오른쪽으로 비켜 쓴다
    numA: { id: ids[0] || '', at: _rwySide(_rwyOffset(aLat, aLon, ab + 180, 0.12), ab, ids[0]) },
    numB: { id: ids[1] || '', at: _rwySide(_rwyOffset(bLat, bLon, ab, 0.12), ab + 180, ids[1]) },
    brg: ab,
  };
}
function _rwyNumIcon(id) {
  return L.divIcon({ className: '', iconSize: [0, 0], html:
    `<div class="rwy-num" style="transform:translate(-50%,-50%);color:#fff;font:bold 10px -apple-system,Segoe UI,Roboto,Arial,sans-serif;` +
    `text-shadow:0 0 2px #000,0 0 2px #000;white-space:nowrap;">${id}</div>` });
}
function _rwyDraw() {
  if (_rwyGroup) { try { leafMap.removeLayer(_rwyGroup); } catch (e) { _swallow(e); } _rwyGroup = null; }
  if (!rwyLayerOn || typeof RUNWAYS === 'undefined') { _rwyZoomKey = ''; return; }
  const z = leafMap.getZoom();
  const ext = z >= RWY_EXT_Z, body = z >= RWY_BODY_Z, num = z >= RWY_NUM_Z;
  _rwyZoomKey = `${ext}${body}${num}`;
  if (!ext) return;
  const g = L.layerGroup();
  // 연장선·눈금은 모두 한 선 묶음(경로 하나)으로 그린다 — 수백 개 따로 두면 지도가 무거워진다
  const segs = [], ticks = [];
  RUNWAYS.forEach(ap => (ap.rwys || []).forEach(r => {
    const G = rwyGeometry(r);
    segs.push(G.extA, G.extB);
    // 1NM 눈금 — 연장선에 가로로 짧게
    G.ticksA.concat(G.ticksB).forEach(p => ticks.push([_rwyOffset(p[0], p[1], G.brg - 90, 0.08), _rwyOffset(p[0], p[1], G.brg + 90, 0.08)]));
  }));
  g.addLayer(L.polyline(segs, { color: '#ffffff', weight: 1.4, opacity: 0.75, dashArray: '6 5', interactive: false, className: 'rwy-ext' }));
  g.addLayer(L.polyline(ticks, { color: '#ffffff', weight: 1.4, opacity: 0.75, interactive: false, className: 'rwy-tick' }));
  RUNWAYS.forEach(ap => (ap.rwys || []).forEach(r => {
    const G = rwyGeometry(r);
    if (body) {
      g.addLayer(L.polygon(G.body, { color: '#111', weight: 1, fillColor: '#d8dde3', fillOpacity: 0.9,
        interactive: true, className: 'rwy-body' })
        .bindTooltip(`${ap.apt} RWY ${r.id} · 폭 ${r.w || '?'}m · 표고 ${ap.elev}ft`, { sticky: true }));
    }
    if (num) {
      // 번호는 돌리지 않고 바로 세워 쓴다(지도가 어느 쪽을 위로 두든 읽히게)
      [G.numA, G.numB].forEach(n => { if (n.id) g.addLayer(L.marker(n.at, { icon: _rwyNumIcon(n.id), interactive: false, keyboard: false })); });
    }
  }));
  g.addTo(leafMap);
  _rwyGroup = g;
}
function rwyToggle(on) {
  rwyLayerOn = typeof on === 'boolean' ? on : !rwyLayerOn;
  appStore.setFlag('rwyOn', rwyLayerOn);
  _rwyDraw();
  _lyPanelSync();
}

// 줌이 문턱을 넘을 때만 다시 그린다(같은 단계 안에서의 줌은 그대로 둔다)
leafMap.on('zoomend', () => {
  try {
    const z = leafMap.getZoom();
    const nd = ndbLayerOn ? (z < NDB_MIN_Z ? null : z >= NDB_LBL_Z) : undefined;
    if (ndbLayerOn && (nd !== _ndbLbl || (nd !== null) !== !!_ndbGroup)) _ndbDraw();
    const rk = rwyLayerOn ? `${z >= RWY_EXT_Z}${z >= RWY_BODY_Z}${z >= RWY_NUM_Z}` : '';
    if (rk !== _rwyZoomKey) _rwyDraw();
  } catch (e) { _swallow(e); }
});

// AWY 패널 아래에 붙는 두 줄
// NDB 줄 — INFO 창의 항로(AWY) 칸에 VOR · LOC 와 함께 둔다(10-mapinfo)
function _ndbRow() {
  const n = NAVAID_NDB.length;
  return `<label class="aspc-item"><input type="checkbox" ${ndbLayerOn ? 'checked' : ''} data-onchange="ndbToggle()">` +
    `<span style="color:${NDB_COL};">■</span> NDB <span style="color:#666;font-size:11px;">${n}개소 · 줌 ${NDB_MIN_Z}+</span></label>`;
}
function _lyPanelRows() {
  const r = RUNWAYS.reduce((s, a) => s + (a.rwys || []).length, 0);
  return `<!--ly:apt--><label class="aspc-item"><input type="checkbox" ${rwyLayerOn ? 'checked' : ''} data-onchange="rwyToggle()">` +
      `<span style="color:#d8dde3;">■</span> 활주로 · 연장선 <span class="aspc-sub">${r}본 · 줌 ${RWY_EXT_Z}+</span></label>` +
    appCollect('layers:rows').join('');   // 장애물 · 헬기장 · MSA · 기호 보기(13-*)
}

// ── 레이어 창 — 일곱 묶음(2026-12) ─────────────────────────────────
// 줄을 내는 쪽(appOn('layers:rows'))은 HTML 앞에 <!--ly:열쇠--> 를 붙여 어느 묶음인지 알린다(없으면 '교통 · 참고').
// 묶음 머리를 누르면 접고 편다(기기에 남는다). 찾기 글이 있으면 모두 편다. 머리 오른쪽 수는 켜진 칸 수(data-on="1" 도 센다).
const LY_SECS = [['map', '지도', '#8ac6ff'], ['wx', '기상', '#ffcc44'], ['terrain', '지형 · 장애물', '#ff8a65'],
  ['aspc', '공역 · NOTAM', '#ce93d8'], ['apt', '비행장 · 착륙장', '#4fc3f7'], ['nav', '항로 · 무선시설', '#8bc34a'], ['etc', '교통 · 참고', '#b0bec5']];
let _lySecOpen = {};
try { const o = appStore.get('lySecOpen', {}); if (o && typeof o === 'object') _lySecOpen = o; } catch (e) { _swallow(e); }
let _lyForce = false;   // 켜진 수를 셀 때만 — 안쪽 묶음(공역 · VFR)까지 모두 편 것으로 그린다(10-mapinfo _infoOpen)
function _lySecToggle(k) {
  _lySecOpen[k] = !_lySecOpen[k];
  try { appStore.set('lySecOpen', _lySecOpen); } catch (e) { _swallow(e); }
  _lyPanelSync();
}
// 묶음마다 줄 HTML — 앱에 붙박인 줄 + 다른 파일이 낸 줄(표시로 나눔)
function _lySecRows() {
  const out = {}; LY_SECS.forEach(([k]) => { out[k] = ''; });
  const add = (k, h) => { out[out[k] === undefined ? 'etc' : k] += h; };
  // 지도 — 바탕 지도 고르기
  add('map', `<div class="aspc-item ly-kind">` + Object.keys(MAP_KINDS).filter(k => k !== 'sea').map(k =>
    `<span class="ly-kind-b${typeof mapKind !== 'undefined' && mapKind === k ? ' on' : ''}" ${act('lyKind', k)}>${MAP_KINDS[k].short}</span>`).join('') +
    `<span class="ly-kind-b" data-act="mapKindOpen">더보기</span></div>`);
  // 기상 — 바람(지도 줄에도 단추가 있다)
  add('wx', `<label class="aspc-item"><input type="checkbox" ${typeof windActive !== 'undefined' && windActive ? 'checked' : ''} data-onchange="lyWind()">` +
    `<span style="color:#80deea;">≋</span> 바람 <span class="aspc-sub">바람 흐름 · 공항 풍향</span></label>`);
  // 지형 · 장애물 — 지도 줄의 장애물 단추와 같은 스위치
  add('terrain', `<label class="aspc-item"><input type="checkbox" ${dsObstOn('msa') ? 'checked' : ''} data-onchange="lyObst('msa')">` +
    `<span style="color:#ffb74d;">▦</span> 안전고도 <span class="aspc-sub">최저 안전 고도 격자</span></label>` +
    `<label class="aspc-item"><input type="checkbox" ${dsObstOn('obst') ? 'checked' : ''} data-onchange="lyObst('obst')">` +
    `<span style="color:#ff5252;">▲</span> 장애물 <span class="aspc-sub">고압선 · 송전탑 · 철탑 · 풍력발전기 · 건물</span></label>`);
  // 공역 · NOTAM
  add('aspc', `<label class="aspc-item"><input type="checkbox" ${typeof _notamActive !== 'undefined' && _notamActive ? 'checked' : ''} data-onchange="lyNotam()">` +
    `<span style="color:#ffab40;">⚠</span> NOTAM <span class="aspc-sub">국내 유효 NOTAM · 켜면 목록 창</span></label>` +
    `<div class="aspc-grp" style="color:#ce93d8;">공역</div>` + _aspcRows());
  // 항로 · 무선시설
  add('nav', _fixRows() + _awyRows() + _ndbRow());
  // 다른 파일이 낸 줄(활주로 줄 포함)을 표시대로 나눈다
  let cur = 'etc';
  _lyPanelRows().split(/(<!--ly:\w+-->)/).forEach(part => {
    const m = /^<!--ly:(\w+)-->$/.exec(part);
    if (m) cur = m[1]; else if (part) add(cur, part);
  });
  return out;
}
function _lySections() {
  _lyForce = true;
  let all;
  try { all = _lySecRows(); } finally { _lyForce = false; }
  const rows = _lySecRows();
  return LY_SECS.map(([k, nm, col]) => {
    const n = (all[k].match(/\schecked[\s>]|data-on="1"/g) || []).length;   // 켠 칸 · 켜진 TAWS
    const open = !!_infoQ || !!_lySecOpen[k];
    return `<div class="aspc-grp ly-sec" data-sec="${k}" style="color:${col};" data-onclick="_lySecToggle('${k}')">` +
      `${open ? '▼' : '▶'} ${nm}${n ? ` <b class="ly-n">${n}</b>` : ''}</div>` + (open ? rows[k] : '');
  }).join('');
}
function lyKind(k) { try { mapKindSet(k); } catch (e) { _swallow(e); } _lyPanelSync(); }
async function lyWind() { try { await toggleWind(); } catch (e) { _swallow(e); } _lyPanelSync(); }
function lyObst(k) { dsObstSet(k); _lyPanelSync(); }
async function lyNotam() { try { await toggleNotamLayer(); } catch (e) { _swallow(e); } _lyPanelSync(); }
function _lyPanelSync() {
  try { if (typeof dsObstSync === 'function') dsObstSync(); } catch (e) { _swallow(e); }   // Obstacle 켜짐 표시(18-design)
  try { const p = document.getElementById('awy-panel'); if (p && p.classList.contains('open')) _awyRenderPanel(); } catch (e) { _swallow(e); }
}

try { _ndbDraw(); _rwyDraw(); } catch (e) { _swallow(e); }
appRegister({ ndbToggle, rwyToggle, _lySecToggle, lyKind, lyWind, lyObst, lyNotam });   // 층 패널 줄(data-onchange)

// ── 레이어 묶음 — 지금 켜고 끈 층을 이름 붙여 두고 한 번에 되돌린다(VFR Mate 1차 의견 8) ──
// 층 스위치는 저마다 기기에 남지만(다시 열어도 그대로), '산불 진화용' · '이동 비행용' 처럼 여러 벌을 갈아 쓰려면 묶음이 있어야 한다.
// 묶음 = 아래 열쇠들의 저장 값 그대로. 불러오면 값을 되쓰고 앱을 다시 연다(층마다 켤 때 하는 일을 다시 하지 않아도 되게).
const LY_PRESET_KEYS = ['mapKind', 'aspcOn', 'awyCat', 'fixLayerOn', 'ndbOn', 'rwyOn', 'kfsOn', 'armyOn', 'heliOn', 'padOn', 'obstOn', 'obstWarn', 'msaOn',
  'lmOn', 'lmKindOff', 'routeHazOn', 'worldAptOn', 'vfrOn', 'vfrHide', 'droneOn', 'adsbOn', 'radarOn', 'sigmetOn', 'lgtOn', 'lowWxOn', 'elcOn',
  'tawsMode'];
const LY_PRESET_MAX = 10;
function lyPresets() { const o = appStore.get('layerPresets', {}); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; }
function lyPresetSnap() {
  const v = {};
  LY_PRESET_KEYS.forEach(k => { const x = appStore.str(k); if (x !== null) v[k] = x; });
  return v;
}
async function lyPresetSave() {
  const all = lyPresets();
  const name = String((await uiPrompt('이 레이어 묶음의 이름', '', { okText: '저장' })) || '').trim().slice(0, 20);
  if (!name) return;
  if (!all[name] && Object.keys(all).length >= LY_PRESET_MAX) { uiAlert(`묶음은 ${LY_PRESET_MAX}개까지 둘 수 있습니다 — 하나를 지우고 저장하십시오.`); return; }
  if (all[name] && !(await uiConfirm(`'${name}' 묶음을 지금 레이어로 바꿀까요?`, { okText: '바꾸기' }))) return;
  all[name] = { t: Date.now(), v: lyPresetSnap() };
  appStore.set('layerPresets', all);
  uiToast(`레이어 묶음 '${name}' 저장`);
  lyPresetOpen();
}
async function lyPresetLoad(name) {
  const p = lyPresets()[name];
  if (!p || !p.v) return;
  if (!(await uiConfirm(`'${name}' 레이어로 바꿀까요?\n앱을 다시 열어 적용합니다(비행 계획 · 기록은 그대로).`, { okText: '바꾸기' }))) return;
  lyPresetApply(p.v);
  try { location.reload(); } catch (e) { _swallow(e); }
}
// 묶음에 없는 열쇠는 지운다(기본값으로) — 저장할 때 기본값이던 층이 지금 켜져 있으면 그것도 되돌린다
function lyPresetApply(v) {
  LY_PRESET_KEYS.forEach(k => { if (Object.prototype.hasOwnProperty.call(v, k)) appStore.setStr(k, String(v[k])); else appStore.del(k); });
}
async function lyPresetDel(name) {
  const all = lyPresets();
  if (!all[name] || !(await uiConfirm(`'${name}' 묶음을 지울까요?`, { okText: '지우기', danger: true }))) return;
  delete all[name]; appStore.set('layerPresets', all); lyPresetOpen();
}
function lyPresetOpen() {
  const all = lyPresets(), names = Object.keys(all).sort((a, b) => (all[b].t || 0) - (all[a].t || 0));
  const rows = names.map(n => `<div class="ly-pre-row"><b>${escHtml(n)}</b><span class="aspc-sub">${all[n].t ? new Date(all[n].t).toLocaleDateString('ko-KR') : ''}</span>` +
    `<button class="ui-btn primary sm" ${act('lyPresetLoad', n)}>불러오기</button><button class="ui-btn danger sm" ${act('lyPresetDel', n)}>지우기</button></div>`).join('');
  uiSheetOpen('lypreset', '레이어 묶음', `<div class="ly-pre">` +
    `<p class="aspc-sub">지금 켜고 끈 층(바탕 지도 · 공역 · 항로 · 헬기장 · 장애물 · 랜드마크 · 기상 …)을 이름 붙여 두고 한 번에 되돌립니다. 이 기기에만 남습니다.</p>` +
    `<button class="ui-btn primary" data-act="lyPresetSave">＋ 지금 레이어를 묶음으로 저장</button>` +
    (rows || `<div class="ui-empty-d" style="padding:8px 2px;">저장한 묶음이 없습니다.</div>`) + `</div>`);
}
appOn('layers:rows', () => `<!--ly:map--><div class="aspc-item" data-act="lyPresetOpen" style="color:#8ac6ff;">💾 레이어 묶음 저장 · 불러오기 <span class="aspc-sub">${Object.keys(lyPresets()).length}개</span></div>`);
appRegister({ lyPresetOpen, lyPresetSave, lyPresetLoad, lyPresetDel });
