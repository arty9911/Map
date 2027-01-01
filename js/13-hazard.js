// ══════════════════════════════════════════════════════════════════
//  13-hazard — 장애물 · 송전선 · 헬기장 · 최저 안전 고도 격자
//    · 송전선 · 삭도(케이블카) · 철탑/안테나 · 굴뚝을 지도에 그리고, 진행 방향
//      앞에 고도 여유가 부족한 것이 있으면 띠와 소리로 경고한다
//    · 헬기장 · 헬리패드(병원 옥상 등)를 지도와 NRST 에 보탠다
//    · 0.1° 칸마다 '최고 지형 + 장애물 여유 + 1,000ft' 를 계산해 격자로 깐다
//
// 자료: OpenStreetMap(Overpass API) — 앱이 기기에서 직접 받아 칸 단위로 저장한다.
// 국토부 항공장애물 고시처럼 공인된 자료가 아니다. 빠진 장애물이 있을 수 있으므로
// 참고용이며, 경고가 없다고 안전하다는 뜻이 아니다(설명창·설정에 적어 둔다).
// 여기에 AIP 공식 장애물(ENR 5.4 · AD 2.10 — data/aip-obstacles.js, 꼭대기 해발 ft)을 함께 쓴다.
//   꼭대기(top)를 아는 것은 지형 자료 없이 그 값으로 여유를 셈하고, 곁(110 m 안)의 OSM 점 장애물은 같은 것으로 보고 뺀다.
// ══════════════════════════════════════════════════════════════════

const HZ_SRC = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const HZ_OBST_CELL = 0.2, HZ_HELI_CELL = 1.0;          // 칸 크기(도)
const HZ_TTL_MS = 30 * 86400e3, HZ_RETRY_MS = 5 * 60e3;
const HZ_OBST_Z = 10, HZ_OBST_LBL_Z = 12, HZ_HELI_Z = 9, HZ_HELI_LBL_Z = 11, HZ_TICK_Z = 11, HZ_AIP_Z = 9, HZ_AIP_LBL_Z = 11;
const FT = 3.28084;
let obstLayerOn = appStore.flag('obstOn', true), obstWarnOn = appStore.flag('obstWarn', true);
let heliLayerOn = appStore.flag('heliOn', true), padLayerOn = appStore.flag('padOn', heliLayerOn), kfsLayerOn = appStore.flag('kfsOn', true), msaGridOn = appStore.flag('msaOn', false);

const HZ = { cells: new Map(), pend: new Set(), fail: new Map(), queue: [], running: 0, gen: 0 };
const HZ_FETCH_MS = 20000;   // 응답이 없으면 끊는다 — 걸린 요청이 줄(동시 2개)을 막지 않게
let _hzVer = 0, _hzObstMemo = null;

// ── 높이 ─────────────────────────────────────────────────────────
// OSM 의 height 태그(m · "45 m" · "150 ft"). 없으면 종류별 보수적인 기본값.
function hzParseHeight(v) {
  if (v == null) return null;
  const m = String(v).trim().match(/^([\d.]+)\s*(m|ft|')?/i);
  if (!m) return null;
  const n = parseFloat(m[1]);
  if (!(n > 0)) return null;
  return /ft|'/i.test(m[2] || '') ? n / FT : n;
}
function hzDefaultHeight(kind, tags) {
  if (kind === 'line') {
    const kv = parseInt(String(tags.voltage || '').split(';')[0], 10) / 1000;
    return kv >= 345 ? 80 : kv >= 154 ? 50 : 30;
  }
  if (kind === 'aerial') return 40;
  if (kind === 'chimney') return 80;
  if (kind === 'crane') return 50;
  return 60;                                             // 안테나 · 철탑
}
const HZ_KIND_KO = { line: '송전선', aerial: '삭도·케이블카', mast: '안테나·철탑', tower: '탑', chimney: '굴뚝', crane: '크레인', comm: '통신탑',
                     wind: '풍력발전기', bldg: '건물', pylon: '철탑', bridge: '교량 주탑' };

// ── AIP 공식 장애물(data/aip-obstacles.js) ────────────────────────
// 한 줄 [lat, lon, 꼭대기 ft AMSL, 높이 ft AGL, 종류, 이름, 등화, 출처] → 장애물 하나(OSM 것과 같은 꼴 + aip · top)
const HZ_AIP_KIND = { T: 'tower', W: 'wind', C: 'chimney', B: 'bldg', K: 'crane', M: 'comm', A: 'mast', P: 'pylon', G: 'bridge' };
const HZ_AIP_LGT = { R: '적색 등', W: '백색 등', 'W&R': '백 · 적색 등', L: '등화 있음' };
let _hzAipVer = 0, _hzAipMemo = null;
function hzAipObst() {
  if (typeof AIP_OBST === 'undefined' || !Array.isArray(AIP_OBST)) return [];
  if (_hzAipMemo && _hzAipMemo.v === _hzAipVer && _hzAipMemo.n === AIP_OBST.length) return _hzAipMemo.r;
  const r = [];
  AIP_OBST.forEach((a, i) => {
    if (!Array.isArray(a) || !Number.isFinite(a[0]) || !Number.isFinite(a[1])) return;
    const top = Number.isFinite(a[2]) ? a[2] : null, hft = Number.isFinite(a[3]) ? a[3] : null;
    if (top == null && hft == null) return;
    r.push({ id: 'aip' + i, aip: true, k: HZ_AIP_KIND[a[4]] || 'aip', kt: HZ_AIP_KIND[a[4]] ? '' : String(a[4] || ''),
             lat: a[0], lon: a[1], top, h: hft != null ? hft / FT : null, hk: hft != null, name: a[5] || '', lgt: a[6] || '', src: a[7] || '' });
  });
  _hzAipMemo = { v: _hzAipVer, n: AIP_OBST.length, r };
  return r;
}
// 꼭대기 ft AMSL — AIP 가 알려 준 값, 아니면 땅 높이(ft) + 높이. 땅을 모르면 null
function hzTopFt(o, groundFt) {
  if (o && o.top != null) return o.top;
  if (groundFt == null || !o) return null;
  return groundFt + (o.h || 0) * FT;
}
appOn('data:updated', () => { _hzAipVer++; _hzVer++; _msaObstVersion++; });
// ── Overpass 질의 ────────────────────────────────────────────────
function _hzBbox(kind, i, j) {
  const c = kind === 'h' ? HZ_HELI_CELL : HZ_OBST_CELL;
  return [i * c, j * c, (i + 1) * c, (j + 1) * c];     // S W N E
}
function hzQuery(kind, b) {
  const bb = b.map(v => v.toFixed(4)).join(',');
  if (kind === 'h') return `[out:json][timeout:25];(nwr["aeroway"~"^(helipad|heliport)$"](${bb}););out tags center;`;
  return `[out:json][timeout:25];(way["power"="line"](${bb});way["aerialway"](${bb});` +
         `node["man_made"~"^(mast|tower|chimney|communications_tower|crane)$"](${bb});node["power"="tower"]["height"](${bb}););out tags geom;`;
}
function hzParse(kind, json) {
  const els = (json && json.elements) || [];
  if (kind === 'h') {
    return { helis: els.map(e => {
      const t = e.tags || {}, lat = e.lat != null ? e.lat : e.center && e.center.lat, lon = e.lon != null ? e.lon : e.center && e.center.lon;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
      const name = t['name:ko'] || t.name || t.operator || '';
      return { id: `${e.type[0]}${e.id}`, lat: +lat.toFixed(6), lon: +lon.toFixed(6), name, kind: t.aeroway,
               hosp: /병원|의료|hospital|medical/i.test(name + ' ' + (t.operator || '')) || t.emergency === 'yes',
               elevFt: t.ele ? Math.round(parseFloat(t.ele) * FT) : null, icao: t.icao || '' };
    }).filter(Boolean) };
  }
  const lines = [], obs = [];
  els.forEach(e => {
    const t = e.tags || {};
    if (e.type === 'way' && Array.isArray(e.geometry)) {
      const k = t.aerialway ? 'aerial' : 'line';
      const pts = e.geometry.filter(p => p && Number.isFinite(p.lat)).map(p => [+p.lat.toFixed(6), +p.lon.toFixed(6)]);
      if (pts.length < 2) return;
      lines.push({ id: 'w' + e.id, k, h: hzParseHeight(t.height) || hzDefaultHeight(k, t), hk: !!hzParseHeight(t.height),
                   v: t.voltage || '', name: t.name || '', pts });
    } else if (e.type === 'node' && Number.isFinite(e.lat)) {
      const mm = t.man_made;
      const k = t.power === 'tower' ? 'tower' : mm === 'chimney' ? 'chimney' : mm === 'crane' ? 'crane' : mm === 'communications_tower' ? 'comm' : mm === 'tower' ? 'tower' : 'mast';
      const h = hzParseHeight(t.height);
      // 높이를 모르는 '탑'(전망대·종탑 등 낮은 것이 많다)은 빼고, 안테나·굴뚝은 기본값으로 둔다
      if (!h && k === 'tower') return;
      obs.push({ id: 'n' + e.id, k, lat: +e.lat.toFixed(6), lon: +e.lon.toFixed(6), h: h || hzDefaultHeight(k, t), hk: !!h, name: t.name || '' });
    }
  });
  return { lines, obs };
}

// ── 칸 저장(IndexedDB) ───────────────────────────────────────────
let _hzDb = null;
function _hzOpen() {
  if (_hzDb) return Promise.resolve(_hzDb);
  return new Promise((res, rej) => {
    try {
      const rq = indexedDB.open(appDbName('navaid-hazard'), 1);
      rq.onupgradeneeded = e => { const db = e.target.result; if (!db.objectStoreNames.contains('cells')) db.createObjectStore('cells', { keyPath: 'key' }); };
      rq.onsuccess = e => { _hzDb = idbWatch(e.target.result, () => { _hzDb = null; }); res(_hzDb); };
      rq.onerror = e => rej(e.target.error);
    } catch (e) { rej(e); }
  });
}
function _hzDbGet(key) {
  return _hzOpen().then(db => new Promise(res => {
    try { const r = db.transaction('cells').objectStore('cells').get(key); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); }
    catch (e) { res(null); }
  })).catch(() => null);
}
// 저장 한도 — 칸마다 크기·마지막으로 쓴 때를 가벼운 목록(localStorage 'hzIndex')에 적어 두고,
// 넘치면 오래 안 쓴 칸부터 지운다. 30일이 지나면 새로 받는 것과 별개로 용량이 끝없이 늘지 않게.
const HZ_MAX_BYTES = 20 * 1024 * 1024, HZ_MAX_CELLS = 600;
function _hzIndex() { try { return appStore.get('hzIndex', {}) || {}; } catch (e) { return {}; } }
function _hzIndexSave(ix) { appStore.set('hzIndex', ix); }
function _hzTouch(key, sz) {
  const ix = _hzIndex();
  ix[key] = [Date.now(), sz != null ? sz : (ix[key] ? ix[key][1] : 0)];
  _hzIndexSave(ix);
}
function hzStats() {
  const ix = _hzIndex(), ks = Object.keys(ix);
  return { cells: ks.length, bytes: ks.reduce((s, k) => s + (ix[k][1] || 0), 0), mem: HZ.cells.size, maxBytes: HZ_MAX_BYTES, maxCells: HZ_MAX_CELLS };
}
function _hzEvict() {
  const ix = _hzIndex(), ks = Object.keys(ix).sort((a, b) => ix[a][0] - ix[b][0]);   // 오래 안 쓴 것부터
  let bytes = ks.reduce((s, k) => s + (ix[k][1] || 0), 0), n = ks.length;
  const gone = [];
  while (ks.length && (bytes > HZ_MAX_BYTES || n > HZ_MAX_CELLS)) {
    const k = ks.shift();
    if (HZ.pend.has(k)) continue;
    bytes -= ix[k][1] || 0; n--; delete ix[k]; gone.push(k);
  }
  if (!gone.length) return 0;
  _hzIndexSave(ix);
  _hzOpen().then(db => { try { const st = db.transaction('cells', 'readwrite').objectStore('cells'); gone.forEach(k => st.delete(k)); } catch (e) { _swallow(e); } }).catch(() => {});
  return gone.length;
}
function _hzDbPut(rec) {
  let sz = 0; try { sz = JSON.stringify(rec).length; } catch (e) { _swallow(e); }
  _hzTouch(rec.key, sz);
  _hzEvict();
  return _hzOpen().then(db => { try { db.transaction('cells', 'readwrite').objectStore('cells').put(rec); } catch (e) { _swallow(e); } }).catch(() => {});
}
appOn('diag:storage', () => { const st = hzStats();
  return ['장애물 · 헬기장 자료(OSM)', `${st.cells}칸 · ${typeof _diagFmtBytes === "function" ? _diagFmtBytes(st.bytes) : st.bytes + 'B'} / 한도 ${Math.round(st.maxBytes / 1048576)}MB · ${st.maxCells}칸`]; });

// ── 칸 받기 ──────────────────────────────────────────────────────
function hzCellKey(kind, lat, lon) {
  const c = kind === 'h' ? HZ_HELI_CELL : HZ_OBST_CELL;
  return `${kind}:${Math.floor(lat / c)}:${Math.floor(lon / c)}`;
}
function hzWant(key) {
  if (HZ.cells.has(key) || HZ.pend.has(key)) return;
  const f = HZ.fail.get(key);
  if (f && Date.now() - f < HZ_RETRY_MS) return;
  HZ.pend.add(key);
  HZ.queue.push(key);
  _hzPump();
}
function _hzPump() {
  while (HZ.running < 2 && HZ.queue.length) {
    const key = HZ.queue.shift(), g = HZ.gen;
    HZ.running++;
    _hzLoad(key, g).finally(() => { if (g !== HZ.gen) return; HZ.running--; HZ.pend.delete(key); _hzPump(); });
  }
}
// 받아 둔 것 · 받는 중인 것을 모두 버린다(끝나지 않은 요청의 결과는 버려진다)
function hzReset() {
  HZ.gen++; HZ.cells.clear(); HZ.pend.clear(); HZ.fail.clear(); HZ.queue.length = 0; HZ.running = 0; _hzVer++;
}
// ── Overpass(OSM) 묻기 — 위험물 · 헬기장(_hzLoad) · 비상 착륙 후보(20-traffic) · 랜드마크 · 도로 따라가기(24-route) ──
// 서버 둘(HZ_SRC)을 차례로 묻되 지난번에 답한 서버부터 묻는다(한 서버가 바쁘면 매번 그쪽부터 기다리지 않게).
// stale() 이 참이면(부른 쪽이 그만뒀으면) 다음 서버로 넘어가지 않는다. 못 받으면 마지막 오류를 던진다.
let _ovGood = 0;
async function overpassFetch(q, ms, stale) {
  const order = [_ovGood, ...HZ_SRC.map((_, i) => i).filter(i => i !== _ovGood)];
  let err = null;
  for (const i of order) {
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), ms || 25000);
    try {
      const r = await fetch(HZ_SRC[i], { method: 'POST', body: 'data=' + encodeURIComponent(q), signal: ctl.signal,
                                         headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      _ovGood = i;
      return j;
    } catch (e) { err = e; } finally { clearTimeout(tm); }
    if (stale && stale()) break;
  }
  throw err || new Error('overpass');
}
async function _hzLoad(key, g) {
  const [kind, i, j] = key.split(':');
  const stale = () => g !== undefined && g !== HZ.gen;
  const old = await _hzDbGet(key);
  if (stale()) return;
  if (old && Date.now() - old.t < HZ_TTL_MS) { HZ.cells.set(key, old); _hzTouch(key); _hzChanged(kind); return; }
  if (navigator.onLine === false) { if (old) { HZ.cells.set(key, old); _hzChanged(kind); } else HZ.fail.set(key, Date.now()); return; }
  let json = null;
  try { json = await overpassFetch(hzQuery(kind, _hzBbox(kind, +i, +j)), HZ_FETCH_MS, stale); } catch (e) { /* 두 서버 모두 못 받음 */ }
  if (stale()) return;
  if (json) {
    const rec = Object.assign({ key, t: Date.now() }, hzParse(kind, json));
    HZ.cells.set(key, rec);
    HZ.fail.delete(key);
    _hzDbPut(rec);
    _hzChanged(kind);
    return;
  }
  if (old) { HZ.cells.set(key, old); _hzChanged(kind); } else HZ.fail.set(key, Date.now());
}
let _hzDrawT = 0;
function _hzChanged(kind) {
  _hzVer++;
  if (kind === 'o') _msaObstVersion++;      // 장애물 칸이 새로 들어오면 MSA 를 다시 계산한다
  clearTimeout(_hzDrawT);
  _hzDrawT = setTimeout(() => { try { hzDraw(); if (msaGridOn) msaDraw(); } catch (e) { _swallow(e); } }, 150);
}
// 반경 안 칸들
function _hzCellsAround(kind, lat, lon, nm) {
  const c = kind === 'h' ? HZ_HELI_CELL : HZ_OBST_CELL;
  const dLat = nm / 60, dLon = nm / 60 / Math.max(0.2, Math.cos(lat * D2R));
  const out = new Set();
  for (let a = Math.floor((lat - dLat) / c); a <= Math.floor((lat + dLat) / c); a++)
    for (let b = Math.floor((lon - dLon) / c); b <= Math.floor((lon + dLon) / c); b++) out.add(`${kind}:${a}:${b}`);
  return [...out];
}
function hzObstacles() {
  // 칸 경계를 지나는 선은 양쪽 칸에 다 들어온다 — 같은 것은 하나만
  const aip = hzAipObst();
  if (_hzObstMemo && _hzObstMemo.n === HZ.cells.size && _hzObstMemo.v === _hzVer && _hzObstMemo.a === aip) return _hzObstMemo.r;
  // AIP 장애물 곁(110 m 안)의 OSM 점 장애물은 같은 것 — AIP 쪽만 둔다(0.01° 칸으로 찾는다)
  const ix = new Map();
  aip.forEach(a => { const k = Math.floor(a.lat * 100) + ':' + Math.floor(a.lon * 100); if (!ix.has(k)) ix.set(k, []); ix.get(k).push(a); });
  const nearAip = o => {
    const i = Math.floor(o.lat * 100), j = Math.floor(o.lon * 100);
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) {
      const l = ix.get(a + ':' + b);
      if (l && l.some(q => distance(q.lat, q.lon, o.lat, o.lon) < 0.06)) return true;
    }
    return false;
  };
  const lines = [], obs = [], seen = new Set();
  HZ.cells.forEach((c, k) => {
    if (k[0] !== 'o') return;
    (c.lines || []).forEach(x => { if (!seen.has(x.id)) { seen.add(x.id); lines.push(x); } });
    (c.obs || []).forEach(x => { if (!seen.has(x.id)) { seen.add(x.id); if (!nearAip(x)) obs.push(x); } });
  });
  aip.forEach(x => obs.push(x));
  _hzObstMemo = { n: HZ.cells.size, v: _hzVer, a: aip, r: { lines, obs } };
  return _hzObstMemo.r;
}
// 산림청 산림항공본부 · 관리소 13곳 — 늘 들고 있는 헬기장(받아 오지 않는다).
// 좌표는 도로명주소 지오코딩값이라 실제 헬기장 중심과 수십~수백 m 다를 수 있다
const KFS_BASES = [
  ['KFS-WJ', '산림항공본부', 37.411170, 127.799111], ['KFS-IS', '익산산림항공관리소', 35.954490, 127.103131],
  ['KFS-YS', '양산산림항공관리소', 35.497087, 129.093748], ['KFS-YA', '영암산림항공관리소', 34.828751, 126.701604],
  ['KFS-AD', '안동산림항공관리소', 36.538270, 128.728909], ['KFS-GN', '강릉산림항공관리소', 37.763113, 128.951721],
  ['KFS-JC', '진천산림항공관리소', 36.793774, 127.452933], ['KFS-HY', '함양산림항공관리소', 35.483735, 127.797662],
  ['KFS-CY', '청양산림항공관리소', 36.385334, 126.787281], ['KFS-SL', '서울산림항공관리소', 37.554428, 126.794031],
  ['KFS-UJ', '울진산림항공관리소', 36.785560, 129.453658], ['KFS-JJ', '제주산림항공관리소', 33.430771, 126.596404],
  ['KFS-DMZ', '비무장지대산림항공관리소', 38.220687, 127.378445],
].map(([icao, name, lat, lon]) => ({ id: icao, icao, name, lat, lon, kind: 'heliport', kfs: true, hosp: false, elevFt: null }));
const HZ_KFS_Z = 7;   // 관리소는 넓게 본 지도에서도 보인다
function hzHelis() {
  const out = KFS_BASES.slice(), seen = new Set(out.map(h => h.id));
  HZ.cells.forEach((c, k) => { if (k[0] === 'h') (c.helis || []).forEach(h => { if (!seen.has(h.id)) { seen.add(h.id); out.push(h); } }); });
  return out;
}
function hzNearestHelis(n, lat, lon) {
  lat = lat == null ? S.lat : lat; lon = lon == null ? S.lon : lon;
  return hzHelis().map(h => Object.assign({}, h, { d: distance(lat, lon, h.lat, h.lon), brg: toMag(bearing(lat, lon, h.lat, h.lon)) }))
    .sort((a, b) => a.d - b.d).slice(0, n || 5);
}
// 무엇을 받을지 — 항공기 둘레, 그리고 확대한 지도 화면
function hzRequestTick() {
  if (!(obstLayerOn || obstWarnOn || heliLayerOn || padLayerOn || msaGridOn)) return;
  const want = [];
  const ac = Number.isFinite(S.lat) && Number.isFinite(S.lon);
  if (ac && (obstWarnOn || obstLayerOn)) _hzCellsAround('o', S.lat, S.lon, 3).forEach(k => want.push(k));
  if (ac && (heliLayerOn || padLayerOn)) _hzCellsAround('h', S.lat, S.lon, 25).forEach(k => want.push(k));
  try {
    const z = leafMap.getZoom(), b = leafMap.getBounds();
    const cells = (kind, cz) => {
      const c = kind === 'h' ? HZ_HELI_CELL : HZ_OBST_CELL, out = [];
      for (let a = Math.floor(b.getSouth() / c); a <= Math.floor(b.getNorth() / c); a++)
        for (let d = Math.floor(b.getWest() / c); d <= Math.floor(b.getEast() / c); d++) out.push(`${kind}:${a}:${d}`);
      return out.length <= cz ? out : [];
    };
    if (z >= HZ_OBST_Z && (obstLayerOn || msaGridOn)) cells('o', 12).forEach(k => want.push(k));
    if (z >= HZ_HELI_Z - 1 && (heliLayerOn || padLayerOn)) cells('h', 6).forEach(k => want.push(k));
  } catch (e) { _swallow(e); }
  want.forEach(hzWant);
}
appEvery('hzRequest', 3000, hzRequestTick, { flying: true, pos: true });
appOn('map:view', () => { hzRequestTick(); hzDraw(); if (msaGridOn) msaDraw(); });

// ── 지도 그리기 ──────────────────────────────────────────────────
let _hzGroup = null, _heliGroup = null;
function _hzMastIcon(o, lbl) {
  const ft = Math.round(o.h * FT);
  return L.divIcon({ className: '', iconSize: [14, 16], iconAnchor: [7, 15],
    html: `<div class="hz-sym"><svg width="14" height="16" viewBox="0 0 14 16" style="display:block">` +
          `<path d="M7 1 L12.5 15 M7 1 L1.5 15 M3.6 9.5 H10.4" stroke="#000" stroke-opacity=".6" stroke-width="3.4" fill="none" stroke-linecap="round"/>` +
          `<path d="M7 1 L12.5 15 M7 1 L1.5 15 M3.6 9.5 H10.4" stroke="#ff7043" stroke-width="1.8" fill="none" stroke-linecap="round"/>` +
          `<circle cx="7" cy="1.8" r="1.6" fill="#ffccbc"/></svg>` +
          (lbl ? `<span class="hz-lbl">${ft}′${o.hk ? '' : '?'}</span>` : '') + `</div>` });
}
// AIP 장애물 — 항공차트의 장애물 기호(∧ + 점), 등화가 있으면 빛살. 이름표는 꼭대기 해발(높이 AGL)
function _hzAipIcon(o, lbl) {
  const rays = o.lgt ? `<path d="M8 0.6 V2.2 M3.6 2 L4.7 3.2 M12.4 2 L11.3 3.2" stroke="#ffd54f" stroke-width="1.3" stroke-linecap="round"/>` : '';
  const t = o.top != null ? o.top.toLocaleString() : '', h = o.hk ? `(${Math.round(o.h * FT)})` : '';
  return L.divIcon({ className: '', iconSize: [16, 18], iconAnchor: [8, 17],
    html: `<div class="hz-sym aip"><svg width="16" height="18" viewBox="0 0 16 18" style="display:block">` + rays +
          `<path d="M8 3.5 L13.6 17 M8 3.5 L2.4 17" stroke="#000" stroke-opacity=".6" stroke-width="3.8" fill="none" stroke-linecap="round"/>` +
          `<path d="M8 3.5 L13.6 17 M8 3.5 L2.4 17" stroke="#ff1744" stroke-width="2.2" fill="none" stroke-linecap="round"/>` +
          `<circle cx="8" cy="14.2" r="1.8" fill="#ff1744"/></svg>` +
          (lbl ? `<span class="hz-lbl aip">${t}${t && h ? ' ' : ''}${h}</span>` : '') + `</div>` });
}
// ── 이름표 없는 장애물 — 그림 한 장에 모아 그린다 ─────────────────
// 기호마다 DOM 표식을 두면 멀리 본 화면에 수백 개가 쌓여 지도를 끌 때 1초에 25장쯤으로 떨어졌다.
// 판은 누름을 받지 않고(아래 선 · 공역이 눌리게), 누른 자리 가까운 기호는 hzSymAt 이 찾는다.
const HZ_TAP_PX = 14;         // 기호 가운데에서 이만큼 안을 누르면 그 장애물
const HZ_CANVAS_PX = 12e6;    // 판의 화소 한도 — iOS 는 약 16.7M 화소를 넘으면 그리지 않는다
let _hzSyms = [];             // 지금 판에 그린 장애물
// 기호 모양은 _hzMastIcon · _hzAipIcon 과 같다. (x, y) = 그 자리(기호 아래 가운데), k = 크기
function _hzPaint(g, o, x, y, k) {
  const ln = (a, col, w) => { g.beginPath(); a.forEach(p => { g.moveTo(p[0], p[1]); g.lineTo(p[2], p[3]); }); g.strokeStyle = col; g.lineWidth = w; g.stroke(); };
  const dot = (cy, r, col) => { g.beginPath(); g.arc(0, cy, r, 0, 7); g.fillStyle = col; g.fill(); };
  g.save(); g.translate(x, y); g.scale(k, k); g.lineCap = 'round';
  if (o.aip) {
    const legs = [[0, -13.5, 5.6, 0], [0, -13.5, -5.6, 0]];
    if (o.lgt) ln([[0, -16.4, 0, -14.8], [-4.4, -15, -3.3, -13.8], [4.4, -15, 3.3, -13.8]], '#ffd54f', 1.3);
    ln(legs, 'rgba(0,0,0,.6)', 3.8); ln(legs, '#ff1744', 2.2); dot(-2.8, 1.8, '#ff1744');
  } else {
    const legs = [[0, -14, 5.5, 0], [0, -14, -5.5, 0], [-3.4, -5.5, 3.4, -5.5]];
    ln(legs, 'rgba(0,0,0,.6)', 3.4); ln(legs, '#ff7043', 1.8); dot(-13.2, 1.6, '#ffccbc');
  }
  g.restore();
}
function _hzCanvas(list, vb, z) {
  const nw = leafMap.latLngToLayerPoint(vb.getNorthWest()), sz = leafMap.latLngToLayerPoint(vb.getSouthEast()).subtract(nw);
  const r = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(HZ_CANVAS_PX / (sz.x * sz.y)));
  const cv = document.createElement('canvas');
  cv.width = Math.round(sz.x * r); cv.height = Math.round(sz.y * r);
  const g = cv.getContext('2d'); g.scale(r, r);
  const k = z <= 10 ? 0.72 : 1;      // 멀리 보면 작게 — #map.sym-far 와 같은 값(css/theme.css)
  list.forEach(o => { const p = leafMap.latLngToLayerPoint([o.lat, o.lon]).subtract(nw); _hzPaint(g, o, p.x, p.y, k); });
  if (!leafMap.getPane('hzPane')) { const p = leafMap.createPane('hzPane'); p.style.zIndex = 590; p.style.pointerEvents = 'none'; }
  return L.svgOverlay(cv, vb, { pane: 'hzPane', interactive: false });   // 확대 · 축소 움직임을 Leaflet 이 맞춰 준다
}
// 누른 자리(화면 좌표)에서 가장 가까운 장애물 — 지도가 돌아가 있어도 맞는다
function hzSymAt(clientX, clientY) {
  if (!_hzSyms.length) return null;
  const at = leafMap.latLngToLayerPoint(mapClientToLatLng(clientX, clientY));
  let best = null, bd = HZ_TAP_PX;
  _hzSyms.forEach(o => { const p = leafMap.latLngToLayerPoint([o.lat, o.lon]), d = Math.hypot(p.x - at.x, p.y - 7 - at.y); if (d <= bd) { bd = d; best = o; } });
  return best;
}
(function hzTapInit() {
  const el = leafMap.getContainer();
  let sx = 0, sy = 0;
  el.addEventListener('pointerdown', e => { sx = e.clientX; sy = e.clientY; }, true);
  // 공역 · 회랑보다 먼저 본다(장애물이 위에 그려져 있다). 끌고 난 뒤 · 거리 재기 중 · 다른 표식 위는 넘긴다
  el.addEventListener('click', e => {
    if (Math.hypot(e.clientX - sx, e.clientY - sy) > 8 || _rulerOn) return;
    if (e.target.closest('.leaflet-marker-icon, .leaflet-popup, .leaflet-control, button')) return;
    const o = hzSymAt(e.clientX, e.clientY);
    if (!o) return;
    e.stopImmediatePropagation();
    L.popup({ maxWidth: 280, offset: [0, -8] }).setLatLng([o.lat, o.lon]).setContent(o.aip ? hzAipPopupHtml(o) : hzPopupHtml(o, false)).openOn(leafMap);
  }, true);
})();
function hzAipPopupHtml(o) {
  const what = HZ_KIND_KO[o.k] || o.kt || '장애물';
  let top = o.top, est = false;
  if (top == null) { try { const e = _tcElev(o.lat, o.lon); if (e != null) { top = hzTopFt(o, Math.max(0, e) * FT); est = true; } } catch (e) { _swallow(e); } }
  const src = o.src === 'E' ? 'AIP ENR 5.4' : `AIP AD 2.10 ${o.src}`;
  let asOf = ''; try { asOf = (typeof dataUpdAsOf === 'function' && dataUpdAsOf('aip-obst')) || AIP_OBST_ASOF; } catch (e) { _swallow(e); }
  return _mapSymPopup({
    title: `⚠ ${escHtml(what)}${o.name ? ' ' + escHtml(o.name) : ''}`, color: '#c62828',
    name: (o.name || what).replace(/['"\\]/g, '').slice(0, 20), lat: o.lat, lon: o.lon,
    sub: [top != null ? `꼭대기 해발 <b>${uAlt(top)}</b>${est ? ' (지형 + 높이로 추정)' : ''}` : '꼭대기 해발 모름',
          o.hk ? `높이 ${Math.round(o.h * FT).toLocaleString()} ft (${Math.round(o.h)} m) AGL` : '',
          HZ_AIP_LGT[o.lgt] || '등화 모름'].filter(Boolean).join(' · '),
    note: `${src}${asOf ? ` (${escHtml(asOf)})` : ''} — 공식 자료 · 빠진 장애물이 있을 수 있습니다`, noAdd: true,
  });
}
function hzPopupHtml(o, isLine) {
  const hm = Math.round(o.h), hft = Math.round(o.h * FT);
  let top = '';
  try {
    const p = isLine ? o.pts[0] : [o.lat, o.lon];
    const e = _tcElev(p[0], p[1]);
    if (e != null) top = ` · 꼭대기 약 ${uAlt((Math.max(0, e) + o.h) * FT)} (해발)`;
  } catch (e) { _swallow(e); }
  const lat = isLine ? o.pts[0][0] : o.lat, lon = isLine ? o.pts[0][1] : o.lon;
  return _mapSymPopup({
    title: `⚡ ${HZ_KIND_KO[o.k] || '장애물'}${o.name ? ' ' + o.name : ''}`, color: '#d84315',
    name: (o.name || HZ_KIND_KO[o.k] || 'OBST').replace(/['"\\]/g, ''), lat, lon,
    sub: `높이 ${hm} m (${hft} ft)${o.hk ? '' : ' — 높이 자료 없음, 추정값'}${o.v ? ` · ${String(o.v).split(';').map(v => Math.round(v / 1000) + 'kV').join('/')}` : ''}${top}`,
    note: 'OpenStreetMap 자료(참고용) — 빠진 장애물이 있을 수 있습니다', noAdd: true,
  });
}
// 따라가기 중에는 지도가 0.5초마다 움직여(map:view) 선 · 눈금 · 표식 수백 개를 통째로 지우고 새로 만들었다 —
// 배터리를 먹고, 열어 둔 장애물 팝업이 곧바로 닫혔다. 이제 자료 · 줌 · 켠 층이 같고 화면이 지난번에 그린 넓이
// (보이는 곳의 두 배) 안에 있으면 그대로 둔다. 자료가 들어오거나 켜고 끄면 서명이 바뀌어 다시 그린다.
let _hzDrawn = null;
function hzDraw(force) {
  if (typeof leafMap === 'undefined') return;
  const z = leafMap.getZoom(), view = leafMap.getBounds();
  const sig = [z, obstLayerOn, heliLayerOn, padLayerOn, kfsLayerOn, HZ.cells.size, _hzVer, hzAipObst().length].join();
  if (!force && _hzDrawn && _hzDrawn.sig === sig && _hzDrawn.b.contains(view)) return;
  if (_hzGroup) { leafMap.removeLayer(_hzGroup); _hzGroup = null; }
  if (_heliGroup) { leafMap.removeLayer(_heliGroup); _heliGroup = null; }
  _hzSyms = [];
  const vb = view.pad(0.5);
  _hzDrawn = { sig, b: vb };
  if (obstLayerOn && z >= Math.min(HZ_OBST_Z, HZ_AIP_Z)) {
    _hzGroup = L.layerGroup();
    const { lines: allLines, obs } = hzObstacles();
    const lines = z >= HZ_OBST_Z ? allLines : [];     // 줌 9 에서는 AIP 장애물(100 m 넘는 것)만
    // 항로선(노랑 점선)과 헷갈리지 않게 — 송전선은 실선 + 철탑 자리 'ㅅ' 눈금(항공차트처럼),
    // 삭도(케이블카)는 굵은 둥근 점 무늬. 눈금은 화면 안 철탑만, 많아도 400개까지.
    let ticks = 0;
    lines.forEach(l => {
      if (!l.pts.some(p => vb.contains(p))) return;
      const aerial = l.k === 'aerial', col = aerial ? '#e040fb' : '#ff7043';
      const pl = aerial
        ? L.polyline(l.pts, { color: col, weight: z >= 12 ? 4.5 : 3.5, opacity: 0.95, dashArray: '0.1 7', lineCap: 'round', className: 'hz-line hz-aerial' })
        : L.polyline(l.pts, { color: col, weight: z >= 12 ? 2.2 : 1.6, opacity: 0.95, className: 'hz-line hz-power' });
      pl.bindPopup(() => hzPopupHtml(l, true), { maxWidth: 280 });
      pl._hz = l;
      _hzGroup.addLayer(pl);
      if (!aerial && z >= HZ_TICK_Z) l.pts.forEach((p, k) => {
        if (ticks >= 400 || !vb.contains(p)) return;
        const q = l.pts[k + 1] || l.pts[k - 1];
        const brg = k + 1 < l.pts.length ? bearing(p[0], p[1], q[0], q[1]) : bearing(q[0], q[1], p[0], p[1]);
        ticks++;
        _hzGroup.addLayer(L.marker(p, { interactive: false, keyboard: false, icon: L.divIcon({ className: '', iconSize: [0, 0],
          html: `<div class="pl-tick" style="transform:translate(-50%,-50%) rotate(${Math.round(brg)}deg)"><i></i></div>` }) }));
      });
    });
    obs.forEach(o => {
      if (!o.aip && z < HZ_OBST_Z) return;
      if (!vb.contains([o.lat, o.lon])) return;
      if (z < (o.aip ? HZ_AIP_LBL_Z : HZ_OBST_LBL_Z)) { _hzSyms.push(o); return; }
      const mk = L.marker([o.lat, o.lon], { icon: o.aip ? _hzAipIcon(o, true) : _hzMastIcon(o, true), keyboard: false,
                                            zIndexOffset: o.aip ? 200 : 0 });
      mk.bindPopup(() => o.aip ? hzAipPopupHtml(o) : hzPopupHtml(o, false), { maxWidth: 280 });
      mk._hz = o;
      _hzGroup.addLayer(mk);
    });
    if (_hzSyms.length) _hzGroup.addLayer(_hzCanvas(_hzSyms, vb, z));
    _hzGroup.addTo(leafMap);
  }
  if ((heliLayerOn || padLayerOn || kfsLayerOn) && z >= HZ_KFS_Z) {
    _heliGroup = L.layerGroup();
    hzHelis().forEach(h => {
      if (h.kfs ? !kfsLayerOn : (!_hzOsmOn(h) || z < HZ_HELI_Z)) return;   // 관리소 · 헬기장 · 헬리패드는 따로 켠다
      if (!vb.contains([h.lat, h.lon])) return;
      const lbl = (z >= HZ_HELI_LBL_Z || h.kfs) && h.name ? `<span class="heli-lbl">${escHtml(h.name)}</span>` : '';
      const mk = L.marker([h.lat, h.lon], { keyboard: false, zIndexOffset: h.kfs ? 300 : 0, icon: L.divIcon({ className: '', iconSize: [18, 18], iconAnchor: [9, 9],
        html: `<div class="heli-sym${h.hosp ? ' hosp' : ''}${h.kfs ? ' kfs' : ''}">H${lbl}</div>` }) });
      mk.bindPopup(() => heliPopupHtml(h), { maxWidth: 280 });
      mk._heli = h;
      _heliGroup.addLayer(mk);
    });
    _heliGroup.addTo(leafMap);
  }
}
function heliPopupHtml(h) {
  const nm = (h.name || '헬기장').replace(/['"\\]/g, '');
  const ident = (h.icao || ('H-' + nm)).slice(0, 12);
  const extra = [{ label: 'D→ Direct-To', onclick: `mapDirectToPoint('${ident}',${h.lat},${h.lon})`, fg: '#0277bd', bg: '#e1f5fe' }];
  if (typeof divertTo === 'function') extra.push({ label: '↪ 회항', onclick: `divertTo('${ident}',${h.lat},${h.lon})`, fg: '#c62828', bg: '#ffebee' });
  return _mapSymPopup({
    title: `Ⓗ ${escHtml(h.name || (h.kind === 'heliport' ? '헬리포트' : '헬리패드'))}`, color: '#0277bd', name: ident, lat: h.lat, lon: h.lon,
    sub: h.kfs ? '산림항공 관리소' : `${h.kind === 'heliport' ? '헬리포트' : '헬리패드'}${h.hosp ? ' · 병원' : ''}${h.elevFt != null ? ` · 표고 ${uAltC(h.elevFt)}` : ''}`,
    note: (_lyFromAc(h.lat, h.lon) || '') + (h.kfs ? ' — 도로명주소 기준 좌표: 헬기장 중심과 수십~수백 m 다를 수 있습니다' : ' — OSM 자료: 사용 가능 여부·허가를 확인하십시오'), extra,
  });
}
function _hzLayerToggle(which) {
  if (which === 'obst') { obstLayerOn = !obstLayerOn; appStore.setFlag('obstOn', obstLayerOn); }
  else if (which === 'heli') { heliLayerOn = !heliLayerOn; appStore.setFlag('heliOn', heliLayerOn); }
  else if (which === 'pad') { padLayerOn = !padLayerOn; appStore.setFlag('padOn', padLayerOn); }
  else if (which === 'kfs') { kfsLayerOn = !kfsLayerOn; appStore.setFlag('kfsOn', kfsLayerOn); }
  else if (which === 'msa') { msaGridOn = !msaGridOn; appStore.setFlag('msaOn', msaGridOn); msaDraw(); }
  else if (which === 'warn') { obstWarnOn = !obstWarnOn; appStore.setFlag('obstWarn', obstWarnOn); obstAlertTick(); }
  hzRequestTick(); hzDraw();
  try { _lyPanelSync(); } catch (e) { _swallow(e); }
}
function obstToggle() { _hzLayerToggle('obst'); }
function heliToggle() { _hzLayerToggle('heli'); }
function kfsToggle() { _hzLayerToggle('kfs'); }
function padToggle() { _hzLayerToggle('pad'); }
// OSM 헬기장(aeroway=heliport) · 헬리패드(helipad · 병원 옥상 등)는 따로 켠다
function _hzOsmOn(h) { return h.kind === 'heliport' ? heliLayerOn : padLayerOn; }
function msaToggle() { _hzLayerToggle('msa'); }
function obstWarnToggle() { _hzLayerToggle('warn'); }

// ── 진행 방향 장애물 경고 ────────────────────────────────────────
// 앞으로 90초(1~3NM) 갈 길 양옆 0.15NM 안에서 꼭대기와의 고도 여유를 본다.
//   여유 < 100ft → 빨강(경고) · < 300ft → 주황(주의) · 지형 자료가 없으면 주황(높이 확인)
//   내 고도를 모르면(ALT N/A — 05-gps altValid) 여유를 셈하지 않고 모두 주황(고도 없음)으로 알린다.
const OBST_CORR_NM = 0.15, OBST_WARN_FT = 100, OBST_CAUTION_FT = 300;
function _hzXY(lat0, lon0, lat, lon) {
  return [(lon - lon0) * 60 * Math.cos(lat0 * D2R), (lat - lat0) * 60];   // NM
}
// 점-선분 · 선분-선분 거리는 02-math(segDistXY · segSegDistXY)
// 같은 길 · 같은 고도 · 같은 장애물 · 같은 지형 자료면 앞서 셈한 것 — 장애물 경보와 선회 예측(둘 다 2초)이
// 같은 박자에 같은 셈을 했고, GPS 위치 사이에도 거듭 셈했다. 높이를 모르는 것이 있으면 두지 않는다(다시 읽어 받기를 건다).
let _otMemo = null;
function obstThreats(opts) {
  opts = opts || {};
  const gs = opts.gs != null ? opts.gs : _flGsKt();
  const trk = opts.trk != null ? opts.trk : (S.hdg || 0);
  const lat0 = opts.lat != null ? opts.lat : S.lat, lon0 = opts.lon != null ? opts.lon : S.lon;
  // 고도를 넘겨받지 않았으면 지금 고도 — 믿을 수 없으면(ALT N/A) null 로 두고 여유를 셈하지 않는다
  const altFt = opts.alt != null ? opts.alt : (altValid() ? (S.alt || 0) : null);
  const L = Math.max(1, Math.min(3, gs * 90 / 3600));
  // 갈 길 — 선회 중이면 휘어 간다(13-turn.js lookaheadPath). 없으면 기수 방향 직선
  const path = (typeof lookaheadPath === 'function')
    ? lookaheadPath(L, 12, { lat: lat0, lon: lon0, trk, gs, rate: opts.rate })
    : [[lat0, lon0], destPoint(lat0, lon0, trk, L)];
  const data = hzObstacles();
  if (_otMemo && _otMemo.path === path && _otMemo.alt === altFt && _otMemo.data === data && _otMemo.seq === _TC.seq && _otMemo.elev === _tcElev) return _otMemo.out;
  const P = path.map(p => _hzXY(lat0, lon0, p[0], p[1]));
  const cum = [0];
  for (let k = 1; k < P.length; k++) cum.push(cum[k - 1] + Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]));
  const ys = P.map(q => q[1]), yLo = Math.min(...ys) - 1, yHi = Math.max(...ys) + 1;
  const out = [];
  // 땅 높이 — 송전선은 지나는 곳 양쪽 철탑 중 높은 쪽의 땅(p2). 종전에는 구간 앞 철탑의 땅만 봐서,
  // 골짜기 쪽 철탑에서 시작하는 구간이면 산 쪽 철탑의 높이를 놓쳤다. 한쪽만 알면 아는 쪽으로 셈하되,
  // 그 값이 '여유 있음' 이면 믿지 않고 높이 확인(null)으로 둔다.
  const consider = (o, nm, p, p2) => {
    if (o.top != null) {                     // AIP 가 꼭대기 해발을 알려 준 것 — 지형 자료 없이
      out.push({ o, nm, topFt: o.top, clrFt: altFt == null ? null : altFt - o.top, why: altFt == null ? 'alt' : '' });
      return;
    }
    let e = null, part = false;
    for (const q of p2 ? [p, p2] : [p]) {
      let v = null; try { v = _tcElev(q[0], q[1]); } catch (er) { _swallow(er); }
      if (v == null) part = true; else e = e == null ? v : Math.max(e, v);
    }
    const top = e == null ? null : (Math.max(0, e) + o.h) * FT;
    let clr = top == null || altFt == null ? null : altFt - top;
    if (clr != null && part && clr >= OBST_WARN_FT) clr = null;
    out.push({ o, nm, topFt: top, clrFt: clr, why: altFt == null ? 'alt' : clr == null ? 'terr' : '' });
  };
  const { lines, obs } = data;
  lines.forEach(l => {
    let best = null;
    for (let k = 0; k + 1 < l.pts.length; k++) {
      const c = _hzXY(lat0, lon0, l.pts[k][0], l.pts[k][1]), d = _hzXY(lat0, lon0, l.pts[k + 1][0], l.pts[k + 1][1]);
      if (Math.min(c[1], d[1]) > yHi || Math.max(c[1], d[1]) < yLo) continue;
      // 길 전체에서 가장 가까이 가는 곳(가로지르면 그 자리) — 통로에 처음 드는 곳이 아니라
      for (let s = 0; s + 1 < P.length; s++) {
        const r = segSegDistXY(P[s], P[s + 1], c, d);
        if (r.d > OBST_CORR_NM) continue;
        const nm = cum[s] + r.u * (cum[s + 1] - cum[s]);
        if (!best || r.d < best.d - 1e-9 || (Math.abs(r.d - best.d) <= 1e-9 && nm < best.nm)) best = { d: r.d, nm, p: l.pts[k], p2: l.pts[k + 1] };
      }
    }
    if (best) consider(l, best.nm, best.p, best.p2);
  });
  const xs = P.map(q => q[0]), xLo = Math.min(...xs) - 1, xHi = Math.max(...xs) + 1;
  obs.forEach(o => {
    const q = _hzXY(lat0, lon0, o.lat, o.lon);
    if (q[1] < yLo || q[1] > yHi || q[0] < xLo || q[0] > xHi) return;     // 갈 길 둘레 밖(AIP 장애물은 전국 것이 다 들어 있다)
    let best = null;
    for (let s = 0; s + 1 < P.length; s++) {
      const r = segDistXY(q, P[s], P[s + 1]);
      if (r.d <= OBST_CORR_NM && (!best || r.d < best.d)) best = { d: r.d, nm: cum[s] + r.u * (cum[s + 1] - cum[s]) };
    }
    if (best) consider(o, best.nm, [o.lat, o.lon]);
  });
  // 가장 위험한 것이 먼저: 여유가 적은 것 → 가까운 것
  out.sort((a, b) => ((a.clrFt == null ? 1e5 : a.clrFt) - (b.clrFt == null ? 1e5 : b.clrFt)) || a.nm - b.nm);
  _otMemo = !out.some(t => t.why === 'terr') ? { path, alt: altFt, data, seq: _TC.seq, elev: _tcElev, out } : null;
  return out;
}
let _obstLvl = '';
function obstAlertTick() {
  const el = document.getElementById('obst-alert');
  if (!el) return;
  let cls = '', txt = '';
  let flying = false; try { flying = tawsFlying(); } catch (e) { _swallow(e); }
  if (obstWarnOn && flying) {
    const th = obstThreats().filter(t => t.clrFt == null || t.clrFt < OBST_CAUTION_FT);
    const t = th[0];
    if (t) {
      const what = HZ_KIND_KO[t.o.k] || '장애물';
      if (t.clrFt == null) { cls = 'near'; txt = `${what} ${uDistC(t.nm)} 앞 — 높이 확인(${t.why === 'alt' ? '고도 없음 ALT N/A' : '지형 자료 없음'})`; }
      else if (t.clrFt < OBST_WARN_FT) { cls = 'on'; txt = `${what} ${uDistC(t.nm)} 앞 · 꼭대기 ${uAlt(t.topFt)} — 상승!`; }
      else { cls = 'near'; txt = `${what} ${uDistC(t.nm)} 앞 · 고도 여유 ${uAltC(t.clrFt)}`; }
    }
  }
  if (cls === 'on' && _obstLvl !== 'on') {
    try { navigator.vibrate && navigator.vibrate([200, 80, 200]); } catch (e) { _swallow(e); }
    try { if (voiceEnabled()) voiceSay('장애물 주의. 상승하십시오.', 'obst', 15000, { urgent: true }); } catch (e) { _swallow(e); }
  } else if (cls === 'near' && !_obstLvl) {
    try { if (voiceEnabled()) voiceSay('전방 장애물', 'obst-near', 30000); } catch (e) { _swallow(e); }
  }
  _obstLvl = cls;
  if (el.className !== cls) el.className = cls;
  if (el.textContent !== txt) el.textContent = txt;
}
(function obstAlertInit() {
  const st = document.getElementById('alert-stack');
  if (!st || document.getElementById('obst-alert')) return;
  const el = document.createElement('div');
  el.id = 'obst-alert';
  st.appendChild(el);
})();
appEvery('obstAlert', 2000, obstAlertTick, { flying: true });

// ── NRST 에 헬기장 ───────────────────────────────────────────────
appOn('cdu:screen', (mode, container) => {
    if (mode !== 'NRST' || !(heliLayerOn || padLayerOn || kfsLayerOn)) return;
    try { hzRequestTick(); } catch (e) { _swallow(e); }
    const row = h => {
      const ident = (h.icao || ('H-' + (h.name || '헬기장').replace(/['"\\]/g, ''))).slice(0, 12);
      return `<div class="nrst-row heli">` +
        `<div class="nrst-main"><div class="nrst-id">Ⓗ <span>${escHtml(h.name || (h.kind === 'heliport' ? '헬리포트' : '헬리패드'))}</span></div>` +
        `<div class="nrst-sub">${h.kfs ? '산림항공 관리소' : `${h.kind === 'heliport' ? '헬리포트' : '헬리패드'}${h.hosp ? ' · 병원' : ''}${h.elevFt != null ? ` · 표고 ${uAltC(h.elevFt)}` : ''} · OSM`}</div></div>` +
        `<div class="nrst-nav"><b>${brg3(h.brg)}°</b><span>${uDistC(h.d)}</span></div>` +
        `<div class="nrst-acts"><div ${act('divertTo', ident, h.lat, h.lon)} class="ui-btn danger sm" title="회항">↪</div>` +
        `<div ${act('mapDirectToPoint', ident, h.lat, h.lon)} class="ui-btn primary sm">D→</div></div></div>`;
    };
    // 산림항공 관리소(늘 들고 있음 — 가까운 3곳은 거리와 상관없이) · 헬기장 · 헬리패드(OSM, 50NM 안)를 따로 보인다
    const near = hzNearestHelis(hzHelis().length);
    if (kfsLayerOn) container.insertAdjacentHTML('beforeend',
      `<div class="nrst-sec">산림항공 관리소 <span>도로명주소 기준 좌표</span></div>` +
      `<div class="nrst-list">${near.filter(h => h.kfs).slice(0, 3).map(row).join('')}</div>`);
    if (heliLayerOn || padLayerOn) {
      const rows = near.filter(h => !h.kfs && _hzOsmOn(h) && h.d <= 50).slice(0, 5).map(row).join('');
      const ttl = heliLayerOn && padLayerOn ? '헬기장 · 헬리패드' : heliLayerOn ? '헬기장' : '헬리패드';
      container.insertAdjacentHTML('beforeend',
        `<div class="nrst-sec">${ttl} <span>OpenStreetMap · 사용 전 허가 확인</span></div>` +
        (rows ? `<div class="nrst-list">${rows}</div>` : `<div class="ui-empty-d" style="padding:6px 4px;">50NM 안에 받아 둔 헬기장 자료가 없습니다${navigator.onLine === false ? ' (오프라인)' : ' — 잠시 뒤 ↻ 새로'}</div>`));
    }
});

// ── 최저 안전 고도 격자(MSA) ─────────────────────────────────────
// 칸(0.1°)마다 표고 타일(z11, 약 60m 화소)을 훑어 최고 지형을 찾고,
//   값 = 올림100( max(최고 지형 + 300ft(모르는 장애물 여유), 받아 둔 장애물 · AIP 장애물 꼭대기) + 1,000ft )
// 지도에는 천 단위 큰 글자 + 백 단위 작은 글자(예: 2³ = 2,300ft). 지금 칸보다 낮게 날면 빨강.
const MSA_CELL = 0.1, MSA_MIN_Z = 9, MSA_MAX_Z = 12, MSA_CLEAR_FT = 1000, MSA_UNK_OBST_FT = 300, MSA_NEAR_NM = 10, MSA_ROUTE_NM = 5;
const _msa = new Map();
function _msaTileKeys(s, w, n, e) {
  const a = tileXY(n, w, _TC.z), b = tileXY(s, e, _TC.z);
  return { x0: a.x, x1: b.x, y0: a.y, y1: b.y };
}
// 칸 하나의 최고 지형(ft). 타일이 아직 없으면 받기를 걸고 null
// 타일 한 장의 한 조각 최고 높이 — 타일(배열)마다 기억한다. 칸에 모자란 타일이 있으면 칸 값은 두지 않아(null)
// 다시 셈하게 되는데, 그때 이미 훑은 타일을 또 훑지 않는다(오프라인에서 1.2초마다 다시 훑던 것).
const _msaPart = new WeakMap();
function _msaTileMax(t, px0, px1, py0, py1) {
  let m = _msaPart.get(t); if (!m) { m = new Map(); _msaPart.set(t, m); }
  const k = px0 + ',' + px1 + ',' + py0 + ',' + py1;
  let max = m.get(k);
  if (max === undefined) {
    max = -Infinity;
    // 화소를 하나도 건너뛰지 않는다(종전 두 칸마다 — 좁은 봉우리를 놓쳤다)
    for (let py = py0; py <= py1; py++) for (let px = px0; px <= px1; px++) {
      const v = t[py * 256 + px];
      if (v > max) max = v;
    }
    m.set(k, max);
  }
  return max;
}
function msaTerrainFt(i, j) {
  const s = i * MSA_CELL, w = j * MSA_CELL, n = s + MSA_CELL, e = w + MSA_CELL;
  const r = _msaTileKeys(s, w, n, e);
  let max = -Infinity, missing = false;
  for (let tx = Math.floor(r.x0); tx <= Math.floor(r.x1 - 1e-9); tx++) {
    for (let ty = Math.floor(r.y0); ty <= Math.floor(r.y1 - 1e-9); ty++) {
      const key = _TC.z + '/' + tx + '/' + ty;
      const t = _tcTile(key);             // 높이(Int16Array) — 아직 없거나 받지 못했으면 null(05-gps — 실패는 잠시 뒤 다시 받는다)
      if (!t) { missing = true; continue; }
      const px0 = Math.max(0, Math.floor((r.x0 - tx) * 256)), px1 = Math.min(255, Math.ceil((r.x1 - tx) * 256));
      const py0 = Math.max(0, Math.floor((r.y0 - ty) * 256)), py1 = Math.min(255, Math.ceil((r.y1 - ty) * 256));
      max = Math.max(max, _msaTileMax(t, px0, px1, py0, py1));
    }
  }
  if (missing) return null;
  return Math.max(0, max) * FT;
}
function msaCell(lat, lon) {
  const i = Math.floor(lat / MSA_CELL), j = Math.floor(lon / MSA_CELL);
  const key = i + ':' + j;
  const c = _msa.get(key);
  if (c && c.v != null && c.obstN === _msaObstVersion) return c;
  const terr = msaTerrainFt(i, j);
  if (terr == null) return { i, j, v: null };
  // 받아 둔 장애물 중 이 칸 안의 가장 높은 꼭대기(지형 + 높이)
  let obstTop = 0;
  const { lines, obs } = hzObstacles();
  const inCell = (la, lo) => Math.floor(la / MSA_CELL) === i && Math.floor(lo / MSA_CELL) === j;
  const topAt = (la, lo, h) => { const e = _tcElev(la, lo); return e == null ? 0 : (Math.max(0, e) + h) * FT; };
  obs.forEach(o => { if (inCell(o.lat, o.lon)) obstTop = Math.max(obstTop, o.top != null ? o.top : topAt(o.lat, o.lon, o.h || 0)); });
  lines.forEach(l => l.pts.forEach(p => { if (inCell(p[0], p[1])) obstTop = Math.max(obstTop, topAt(p[0], p[1], l.h)); }));
  const v = Math.ceil((Math.max(terr + MSA_UNK_OBST_FT, obstTop) + MSA_CLEAR_FT) / 100) * 100;
  const rec = { i, j, v, terr: Math.round(terr), obstTop: Math.round(obstTop), obstN: _msaObstVersion };
  _msa.set(key, rec);
  return rec;
}
let _msaObstVersion = 0;
let _msaGroup = null;
function msaLabelHtml(v, cls) {
  if (unitAlt === 'm') {                                   // m 로 두면 미터(10m 단위)로
    const c = cls === true ? 'low' : (cls || '');
    return `<div class="msa-lbl${c ? ' ' + c : ''}"><b>${Math.round(v * 0.3048 / 10) * 10}</b><small>m</small></div>`;
  }
  const th = Math.floor(v / 1000), hu = Math.round((v % 1000) / 100);
  const c = cls === true ? 'low' : (cls || '');
  return `<div class="msa-lbl${c ? ' ' + c : ''}"><b>${th}</b><small>${hu}</small></div>`;
}
// 그린 것과 같은 그림이면(칸 범위 · 줌 · 내 칸 · 고도 100ft 단 · 기체 자리 0.01° · 경로 · 자료) 다시 만들지 않는다 —
// 따라가기 중 0.5초마다 사각형 · 이름표 수백 개를 새로 만들던 것.
let _msaSig = '';
function msaDraw(force) {
  if (typeof leafMap === 'undefined') return;
  const z = leafMap.getZoom();
  if (!msaGridOn || z < MSA_MIN_Z || z > MSA_MAX_Z) {
    if (_msaGroup) { leafMap.removeLayer(_msaGroup); _msaGroup = null; }
    _msaSig = ''; return;
  }
  const b = leafMap.getBounds();
  const i0 = Math.floor(b.getSouth() / MSA_CELL), i1 = Math.floor(b.getNorth() / MSA_CELL);
  const j0 = Math.floor(b.getWest() / MSA_CELL), j1 = Math.floor(b.getEast() / MSA_CELL);
  const cur = Number.isFinite(S.lat) ? Math.floor(S.lat / MSA_CELL) + ':' + Math.floor(S.lon / MSA_CELL) : '';
  // 고도를 모르면(ALT N/A) 낮다 · 높다를 셈하지 않는다(남은 옛 고도로 칠하지 않는다)
  const flying = flyLive() && altValid();
  const alt = S.alt || 0;
  const sig = [z, i0, i1, j0, j1, cur, flying, Math.floor(alt / 100), unitAlt, _msaObstVersion, _TC.seq,
    Number.isFinite(S.lat) ? S.lat.toFixed(2) + S.lon.toFixed(2) : '',
    (S.wps || []).map(w => (+w.lat).toFixed(3) + (+w.lon).toFixed(3)).join()].join('|');
  if (!force && _msaGroup && sig === _msaSig) return;
  if (_msaGroup) { leafMap.removeLayer(_msaGroup); _msaGroup = null; }
  _msaSig = sig;
  if ((i1 - i0 + 1) * (j1 - j0 + 1) > 400) return;
  // 덜 시끄럽게 — 기체 둘레(MSA_NEAR_NM) · 경로 곁(MSA_ROUTE_NM) 칸만 진하게, 나머지는 옅게.
  // 날고 있으면 지금 고도보다 높은 칸을 따로 강조한다(그 칸으로 가면 낮다는 뜻)
  const rpts = S.wps && S.wps.length > 1 ? routeSamples(2) : [];
  const nearAc = (la, lo) => Number.isFinite(S.lat) && distance(S.lat, S.lon, la, lo) <= MSA_NEAR_NM;
  const nearRoute = (la, lo) => rpts.some(p => Math.abs(p.lat - la) < 0.1 && distance(p.lat, p.lon, la, lo) <= MSA_ROUTE_NM);
  _msaGroup = L.layerGroup();
  let pending = false;
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const s = i * MSA_CELL, w = j * MSA_CELL, la = s + MSA_CELL / 2, lo = w + MSA_CELL / 2;
    const focus = nearAc(la, lo) || nearRoute(la, lo);
    _msaGroup.addLayer(L.rectangle([[s, w], [s + MSA_CELL, w + MSA_CELL]], { color: '#9fb3c8', weight: 0.5, opacity: focus ? 0.4 : 0.15, fill: false, interactive: false }));
    const c = msaCell(la, lo);
    if (c.v == null) { pending = true; continue; }
    const here = cur === i + ':' + j;
    const low = flying && here && alt < c.v;
    const hi = flying && !here && focus && alt < c.v;
    const cls = low ? 'low' : hi ? 'hi' : focus ? '' : 'dim';
    _msaGroup.addLayer(L.marker([la, lo], { interactive: false, keyboard: false,
      icon: L.divIcon({ className: '', iconSize: [0, 0], html: msaLabelHtml(c.v, cls) }) }));
  }
  _msaGroup.addTo(leafMap);
  // 모자란 표고 타일이 있으면 — 받기가 끝나 무엇이 들어왔을 때(_TC.seq)만 다시 그린다. 오프라인이라 받기가 없으면
  // 기다리지 않고 멈춘다(10초 일 · 지도 움직임이 다시 받기를 건다). 종전에는 1.2초마다 끝없이 다시 셈했다.
  clearTimeout(msaDraw._t);
  if (pending) {
    const seq = _TC.seq;
    const wait = () => {
      if (_TC.seq !== seq) { try { msaDraw(); } catch (e) { _swallow(e); } }
      else if (Object.keys(_TC.pend).length) msaDraw._t = setTimeout(wait, 1200);
    };
    msaDraw._t = setTimeout(wait, 1200);
  }
}
// 지금 칸의 MSA — 상태 칩
function msaHere() {
  if (!Number.isFinite(S.lat)) return null;
  const c = msaCell(S.lat, S.lon);
  return c.v == null ? null : c.v;
}
appOn('status:chips', () => {
  if (!msaGridOn) return '';
  const v = msaHere();
  const flying = flyLive();
  if (v == null) return '';
  const lbl = `MSA ${unitAlt === 'm' ? uAltC(v) : v.toLocaleString()}`;
  // 고도를 모르면 견주지 않고 주의 색으로 '고도 없음' 을 함께 적는다
  if (flying && !altValid()) return _stChip('warn', `${lbl} · 고도 없음`, '내 고도를 몰라 MSA 와 견주지 못합니다 (ALT N/A)');
  return _stChip(flying && (S.alt || 0) < v ? 'warn' : '', lbl, '이 칸의 최저 안전 고도(앱 계산 참고값)');
});
appEvery('msaDraw', 10000, () => { if (msaGridOn) msaDraw(); }, { visual: true });
try { leafMap.on('zoomend', () => { try { msaDraw(); } catch (e) { _swallow(e); } }); } catch (e) { _swallow(e); }

// ── 레이어 패널 · 설정 ───────────────────────────────────────────
// 장애물(고압선) · 안전고도 격자는 지도 버튼 줄의 Obstacle 단추에서 켠다(18-design) — 여기엔 헬기장만
appOn('layers:rows', () =>
      `<!--ly:apt--><label class="aspc-item"><input type="checkbox" ${kfsLayerOn ? 'checked' : ''} data-onchange="kfsToggle()">` +
        `<span style="color:#ef6c00;">■</span> 산림항공 관리소 <span class="aspc-sub">${KFS_BASES.length}곳 · 줌 ${HZ_KFS_Z}+</span></label>` +
      `<label class="aspc-item"><input type="checkbox" ${heliLayerOn ? 'checked' : ''} data-onchange="heliToggle()">` +
        `<span style="color:#4fc3f7;">■</span> 헬기장 <span class="aspc-sub">OSM · 줌 ${HZ_HELI_Z}+</span></label>` +
      `<label class="aspc-item"><input type="checkbox" ${padLayerOn ? 'checked' : ''} data-onchange="padToggle()">` +
        `<span style="color:#4fc3f7;">■</span> 헬리패드 <span class="aspc-sub">병원 옥상 등 · OSM · 줌 ${HZ_HELI_Z}+</span></label>`);

try { hzRequestTick(); hzDraw(); } catch (e) { _swallow(e); }
appRegister({ obstToggle, heliToggle, padToggle, kfsToggle, msaToggle, obstWarnToggle, mapDirectToPoint });
