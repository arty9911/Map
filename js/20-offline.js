// ══════════════════════════════════════════════════════════════════
//  20-offline — 받아 둔 지도 관리 · 차트 ★ 즐겨찾기와 기기 보관 · 3D 경로 미리 날기
// ══════════════════════════════════════════════════════════════════
const _ofMB = b => b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : (b / 1048576).toFixed(b >= 104857600 ? 0 : 1) + ' MB';

// ══════════════════════════════════════════════════════════════════
//  18. 받아 둔 지도
// ══════════════════════════════════════════════════════════════════
// 서비스 워커가 지도 타일을 세 캐시(일반 · 위성 · 지형)에 둔다. 몇 장인지 · 얼마쯤인지 ·
// 지우기, '경로 지도 받기'로 받은 지역 목록(지도에 네모로), 지금 계획 경로에서 빠진 타일.
const OF_CACHES = [
  { name: 'navaid-tiles', label: '일반 지도', kb: 18 },
  { name: 'navaid-sat-tiles', label: '위성 지도', kb: 28 },
  { name: 'navaid-dem-tiles', label: '지형(고도) 자료', kb: 60 },
];
const OF_AREAS_KEY = 'mapAreas', OF_AREAS_MAX = 40;
function mapAreas() { const a = appStore.get(OF_AREAS_KEY, []); return Array.isArray(a) ? a : []; }
function _bboxOf(pts) {
  const la = pts.map(p => p.lat), lo = pts.map(p => p.lon), m = RT_CORRIDOR_NM / 60;
  return [Math.min(...la) - m, Math.min(...lo) - m / Math.cos(la[0] * D2R), Math.max(...la) + m, Math.max(...lo) + m / Math.cos(la[0] * D2R)];
}
// '경로 지도 받기'(13-data routePrefetch)가 끝나면 지역을 적는다
appOn('route:fetched', (job, { name, pts, sat }) => {
  if (!(job && job.done > 0 && pts.length)) return;
  const a = mapAreas().filter(x => !(x.name === name && x.sat === sat));
  a.unshift({ id: Date.now(), name, sat, tpl: tileProv(sat ? 'sat' : 'map').url, at: Date.now(), n: job.done, pts: pts.map(p => [+p.lat.toFixed(4), +p.lon.toFixed(4)]), bbox: _bboxOf(pts).map(v => +v.toFixed(4)) });
  appStore.set(OF_AREAS_KEY, a.slice(0, OF_AREAS_MAX));
  if (window.currentMode === 'MAPS') switchMode('MAPS');
});
async function mapCacheStats() {
  const out = [];
  for (const c of OF_CACHES) {
    let n = 0;
    try { if (window.caches && (await caches.has(c.name))) n = (await (await caches.open(c.name)).keys()).length; } catch (e) { _swallow(e); }
    out.push(Object.assign({ n, bytes: n * c.kb * 1024 }, c));
  }
  let est = null, persisted = null;
  try { if (navigator.storage && navigator.storage.estimate) est = await navigator.storage.estimate(); } catch (e) { _swallow(e); }
  try { if (navigator.storage && navigator.storage.persisted) persisted = await navigator.storage.persisted(); } catch (e) { _swallow(e); }
  return { caches: out, est, persisted };
}
// 지금 비행계획 경로에서 빠진 타일 수 — 지금 지도 종류(일반/위성) 기준
async function routeMissingTiles() {
  if (!S.wps || S.wps.length < 1 || !window.caches) return null;
  const sat = !!document.getElementById('layer-btn')?.classList.contains('sat');
  const tiles = routeTiles(S.wps, RT_Z_MIN, RT_Z_MAX, RT_CORRIDOR_NM);
  if (tiles.length > RT_MAX_TILES) return { total: tiles.length, miss: null, sat, tooMany: true };
  // 캐시 목록을 한 번 받아 견준다(종전에는 타일마다 c.match — 3000번까지)
  let have = null;
  try { have = new Set((await (await caches.open(sat ? 'navaid-sat-tiles' : 'navaid-tiles')).keys()).map(r => r.url)); } catch (e) { return null; }
  const norm = u => { try { return new URL(u).href; } catch (e) { return u; } };
  const miss = tiles.filter(t => !have.has(norm(_rtUrl(t, sat)))).length;
  return { total: tiles.length, miss, sat };
}
async function mapCacheClear(name) {
  const c = OF_CACHES.find(x => x.name === name);
  if (!c || !(await uiConfirm(`${c.label} 타일을 모두 지울까요?\n인터넷이 없을 때 그 지도가 안 보이게 됩니다.`, { okText: '지우기', danger: true }))) return;
  try { await caches.delete(name); } catch (e) { _swallow(e); }
  if (name !== 'navaid-dem-tiles') appStore.set(OF_AREAS_KEY, mapAreas().filter(a => a.sat !== (name === 'navaid-sat-tiles')));
  uiToast(`${c.label} 타일을 지웠습니다`);
  switchMode('MAPS');
}
// 한 지역만 지우기 — 그 경로로 받은 타일 주소를 다시 계산해 지운다(겹친 다른 지역의 타일도 함께 빠질 수 있다)
async function mapAreaDelete(id) {
  const a = mapAreas(), x = a.find(r => r.id === +id);
  if (!x) return;
  if (!(await uiConfirm(`'${x.name}' 지역 지도(${x.n}장)를 지울까요?\n겹치는 다른 지역의 타일도 함께 지워질 수 있습니다.`, { okText: '지우기', danger: true }))) return;
  try {
    const c = await caches.open(x.sat ? 'navaid-sat-tiles' : 'navaid-tiles');
    const tiles = routeTiles(x.pts.map(p => ({ lat: p[0], lon: p[1] })), RT_Z_MIN, RT_Z_MAX, RT_CORRIDOR_NM);
    await Promise.all(tiles.map(t => c.delete(_rtUrl(t, x.sat, x.tpl)).catch(() => false)));
  } catch (e) { _swallow(e); }
  appStore.set(OF_AREAS_KEY, a.filter(r => r.id !== x.id));
  uiToast(`'${x.name}' 지역 지도를 지웠습니다`);
  switchMode('MAPS');
}
let _ofAreaLayer = null;
function mapAreasShow() {
  try { navGo('map'); } catch (e) { _swallow(e); }
  if (_ofAreaLayer) { try { leafMap.removeLayer(_ofAreaLayer); } catch (e) { _swallow(e); } _ofAreaLayer = null; return; }
  const a = mapAreas();
  if (!a.length) { uiToast('받아 둔 지역이 없습니다'); return; }
  _ofAreaLayer = L.layerGroup();
  a.forEach(x => L.rectangle([[x.bbox[0], x.bbox[1]], [x.bbox[2], x.bbox[3]]], { color: x.sat ? '#ffcc44' : '#00e5ff', weight: 1.5, dashArray: '4 3', fillOpacity: 0.05 })
    .bindTooltip(`${escHtml(x.name)} · ${x.sat ? '위성' : '일반'} ${x.n}장`).addTo(_ofAreaLayer));
  _ofAreaLayer.addTo(leafMap);
  try { leafMap.fitBounds(_ofAreaLayer.getLayers().reduce((b, l) => b ? b.extend(l.getBounds()) : l.getBounds(), null), { padding: [20, 20] }); } catch (e) { _swallow(e); }
  uiToast(`받아 둔 지역 ${a.length}곳 — 한 번 더 누르면 감춥니다`);
}
async function storagePersistAsk() {
  let ok = false;
  try { ok = navigator.storage && navigator.storage.persist ? await navigator.storage.persist() : false; } catch (e) { _swallow(e); }
  uiToast(ok ? '저장 공간을 지키도록 했습니다 — 브라우저가 공간이 모자라도 지우지 않습니다' : '브라우저가 허락하지 않았습니다 — 홈 화면에 설치하면 허락되는 경우가 많습니다', ok ? '' : 'warn', 6000);
  if (window.currentMode === 'MAPS') switchMode('MAPS');
  return ok;
}
function renderMapsScreen(container, footer, title) {
  title.innerText = '받아 둔 지도';
  container.innerHTML = `<div id="of-body" class="of-dim">살펴보는 중…</div>`;
  footer.innerHTML = cduFooter("switchMode('XTRA')");
  const d = ms => { const x = new Date(ms); return `${x.getMonth() + 1}/${x.getDate()}`; };
  mapCacheStats().then(async st => {
    const el = document.getElementById('of-body');
    if (!el) return;
    const tot = st.caches.reduce((s, c) => s + c.bytes, 0);
    const areas = mapAreas();
    el.className = '';
    el.innerHTML =
      // 지도 받기는 여기 한 곳에서(설정의 두 줄 · 따로 있던 들어가는 곳을 모았다) — PLAN 의 '경로 지도 받기'는 같은 일
      `<div class="ui-btns" style="margin-bottom:6px;"><div ${act('routePrefetch')} class="ui-btn block sm primary">🗺 경로 지도 받기</div>` +
        `<div ${act('mapsNearPrefetch')} class="ui-btn block sm">지금 화면 주변 받기</div></div>` +
      `<div class="of-sum"><div><b>${_ofMB(tot)}</b><span>지도 타일(어림)</span></div>` +
        `<div><b>${st.est && st.est.usage != null ? _ofMB(st.est.usage) : '—'}</b><span>앱 전체 사용</span></div>` +
        `<div><b>${st.est && st.est.quota ? _ofMB(Math.max(0, st.est.quota - (st.est.usage || 0))) : '—'}</b><span>남은 공간</span></div></div>` +
      `<div class="of-persist ${st.persisted ? 'ok' : ''}">${st.persisted ? '저장 공간 지킴 켜짐 — 브라우저가 지우지 않습니다' : `브라우저가 공간이 모자라면 지울 수 있습니다 <span class="ui-btn sm" ${act('storagePersistAsk')}>지키기</span>`}</div>` +
      st.caches.map(c => `<div class="of-row"><span class="of-n"><b>${c.label}</b><small>${c.n.toLocaleString()}장 · 약 ${_ofMB(c.bytes)}</small></span>` +
        (c.n ? `<span class="ui-btn sm danger" ${act('mapCacheClear', c.name)}>지우기</span>` : '') + `</div>`).join('') +
      `<div class="of-h">받은 지역 ${areas.length}곳 ${areas.length ? `<span class="ui-btn sm" ${act('mapAreasShow')}>지도에 보기</span>` : ''}</div>` +
      (areas.length ? areas.map(x => `<div class="of-row"><span class="of-n"><b>${escHtml(x.name)}</b><small>${x.sat ? '위성' : '일반'} · ${x.n}장 · ${d(x.at)}</small></span>` +
        `<span class="ui-btn sm" ${act('mapAreaDelete', x.id)}>지우기</span></div>`).join('')
        : `<div class="of-dim">PLAN → '경로 지도 받기'로 받으면 여기에 남습니다.</div>`) +
      `<div class="of-h">지금 비행계획 경로</div><div id="of-miss" class="of-dim">${S.wps && S.wps.length ? '빠진 타일 세는 중…' : '비행계획이 없습니다'}</div>`;
    if (!S.wps || !S.wps.length) return;
    const m = await routeMissingTiles();
    const mel = document.getElementById('of-miss');
    if (!mel || !m) return;
    mel.className = m.miss ? 'of-warn' : 'of-ok';
    const off = tileOffline(m.sat);
    mel.innerHTML = !off.ok ? `${m.sat ? '위성' : '일반'} 지도 공급처(${escHtml(off.name)})는 미리 받기를 허락하지 않습니다 <span class="ui-btn sm" ${act('tileSrcOpen')}>공급처</span>`
      : m.tooMany ? `경로가 길어 타일이 ${m.total}장입니다 — 경로를 나눠 받으세요`
      : m.miss ? `${m.sat ? '위성' : '일반'} 지도 ${m.total}장 가운데 <b>${m.miss}장이 빠졌습니다</b> <span class="ui-btn sm primary" ${act('routePrefetch')}>받기</span>`
      : `${m.sat ? '위성' : '일반'} 지도 ${m.total}장 모두 받아 두었습니다 — 인터넷 없이도 보입니다`;
  }).catch(_swallow);
}
CDU_SCREENS.MAPS = renderMapsScreen;

// ══════════════════════════════════════════════════════════════════
//  19. 차트 ★ 즐겨찾기 · 기기 보관
// ══════════════════════════════════════════════════════════════════
// 차트는 AIRAC 묶음을 가져오면 기기(IndexedDB)에 들어가 인터넷 없이 열린다. 자주 보는 차트에
// ★ 를 달면 목록 맨 위에 모이고, 기기에 들어 있는지(오프라인 가능) 한눈에 보인다.
// 없는 것은 PDF 파일 하나만 넣거나, 브라우저가 허락하면 eAIP 에서 바로 받아 둔다.
// 저장 공간 지키기(persist)도 여기서 청한다.
const CH_FAV_KEY = 'chartFavs';
function chartFavs() { const a = appStore.get(CH_FAV_KEY, []); return Array.isArray(a) ? a : []; }
function chartFavToggle(icao, num) {
  const k = `${icao}|${num}`, a = chartFavs(), i = a.indexOf(k);
  if (i >= 0) a.splice(i, 1); else a.unshift(k);
  appStore.set(CH_FAV_KEY, a.slice(0, 60));
  uiToast(i >= 0 ? `★ 뺌 — ${icao} (${num})` : `★ 즐겨찾기 — ${icao} (${num})`);
  if (window.currentMode === 'CHARTS') switchMode('CHARTS');
}
function _chartFind(k) {
  const [icao, num] = k.split('|');
  try { return loadSavedCharts().find(c => c.icao === icao && c.chartNum === num) || { icao, chartNum: num, chartName: '', url: '' }; } catch (e) { return { icao, chartNum: num, chartName: '', url: '' }; }
}
// PDF 파일 하나를 그 차트 자리에 넣는다
function chartPdfPut(icao, num) {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'application/pdf,.pdf'; inp.style.display = 'none';
  document.body.appendChild(inp);
  inp.onchange = async () => {
    const f = inp.files[0]; inp.remove();
    if (!f) return;
    try { await idbPut(`${icao}|${num}`, f); localPdfKeys.add(`${icao}|${num}`); uiToast(`${icao} (${num}) 를 기기에 넣었습니다 — 인터넷 없이 열립니다`); }
    catch (e) { uiAlert('기기에 넣지 못했습니다 — 저장 공간을 확인해 주세요.'); }
    if (window.currentMode === 'CHARTS') switchMode('CHARTS');
  };
  inp.click();
}
// eAIP 에서 곧장 받아 두기 — 그쪽이 막으면(CORS) PDF 넣기로 안내한다
async function chartFetchStore(icao, num) {
  const c = _chartFind(`${icao}|${num}`);
  if (!c.url) { chartPdfPut(icao, num); return false; }
  try {
    const r = await fetchTo(c.url, {}, 60000);   // 큰 PDF 도 1분이면 — 멈추면 PDF 넣기로 안내한다
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const b = await r.blob();
    if (b.size < 1000 || !/pdf/i.test(b.type || 'application/pdf')) throw new Error('not pdf');
    await idbPut(`${icao}|${num}`, b); localPdfKeys.add(`${icao}|${num}`);
    uiToast(`${icao} (${num}) 를 받아 기기에 두었습니다`);
    if (window.currentMode === 'CHARTS') switchMode('CHARTS');
    return true;
  } catch (e) {
    const go = await uiConfirm(`eAIP 가 앱에서 바로 받는 것을 막습니다.\n\n1) [eAIP 열기]로 PDF 를 내려받은 뒤\n2) ★ 목록의 [PDF 넣기]로 그 파일을 고르면 기기에 들어갑니다.`, { okText: 'eAIP 열기', cancelText: '닫기' });
    if (go) uiOpenExternal(c.url);
    return false;
  }
}
appOn('cdu:screen', (mode, container) => {
  if (mode !== 'CHARTS') return;
  const scroll = container.querySelector('#charts-scroll');
  // 목록 줄마다 ★
  const favs = chartFavs();
  container.querySelectorAll('#charts-scroll [data-onclick^="openChart("]').forEach(row => {
    // 인자는 앱의 읽개(_ihParse)로 푼다 — 이름에 따옴표 · \ 가 있어도 차트를 바로 가리키게
    let m = null;
    try { const st = _ihParse(row.getAttribute('data-onclick'))[0]; if (st && st.fn === 'openChart') m = [null, ...st.args.map(a => a.v)]; } catch (e) { m = null; }
    if (!m || row.querySelector('.ch-star')) return;
    const on = favs.includes(`${m[1]}|${m[2]}`);
    const s = document.createElement('div');
    s.className = 'ch-star' + (on ? ' on' : '');
    s.setAttribute('role', 'button');
    s.setAttribute('aria-label', on ? '즐겨찾기 빼기' : '즐겨찾기');
    s.textContent = on ? '★' : '☆';
    // 줄 전체가 차트를 여는 onclick 이라, 별은 거기까지 올라가지 않게 직접 처리한다
    s.addEventListener('click', e => { e.stopPropagation(); chartFavToggle(m[1], m[2]); });
    row.insertBefore(s, row.firstChild);
  });
  if (!scroll || !favs.length) return;
  const box = document.createElement('div');
  box.className = 'ch-fav';
  const rows = favs.map(k => {
    const c = _chartFind(k), local = localPdfKeys.has(k), [icao, num] = k.split('|');
    const safe = String(c.url || '').replace(/'/g, '%27');
    return `<div class="ch-fav-r"><span class="ch-star on" ${act('chartFavToggle', icao, num)} aria-label="즐겨찾기 빼기">★</span>` +
      `<span class="ch-fav-n" ${local ? `data-onclick="openChart('${escArg(icao)}','${escArg(num)}','${escArg(safe)}')"` : ''}><b>${escHtml(icao)} (${escHtml(num)})</b> ${escHtml(c.chartName || '')}` +
      `<small class="${local ? 'ok' : 'no'}">${local ? '기기에 있음 · 인터넷 없이 열림' : '기기에 없음 — 인터넷이 있어야 열림'}</small></span>` +
      (local ? '' : `<span class="ui-btn sm" ${act('chartFetchStore', icao, num)}>받기</span><span class="ui-btn sm" ${act('chartPdfPut', icao, num)}>PDF 넣기</span>`) + `</div>`;
  }).join('');
  const nLocal = favs.filter(k => localPdfKeys.has(k)).length;
  box.innerHTML = `<div class="ch-fav-h">★ 즐겨찾는 차트 <small>${nLocal}/${favs.length} 기기에 있음</small>` +
    `<span class="ui-btn sm" ${act('storagePersistAsk')} title="브라우저가 저장한 차트를 지우지 않게">저장 지키기</span></div>` + rows;
  scroll.insertBefore(box, scroll.firstChild);
});

// 지금 지도 화면 둘레(09-session prefetchTiles) — 끝나면 이 화면을 다시 그린다
async function mapsNearPrefetch() { await prefetchTiles(); if (window.currentMode === 'MAPS') switchMode('MAPS'); }
appRegister({ mapCacheClear, mapAreaDelete, mapAreasShow, storagePersistAsk, chartFavToggle, chartPdfPut, chartFetchStore, mapsNearPrefetch });
