// ═════════════════════════════════════════════════════════════════
//  35-lowwx — 저고도 기상(지도 위) — 공항 관측 색 점 · 격자 예보 기호
// ═════════════════════════════════════════════════════════════════
//  ① 공항 색 점: 기상청 중계 METAR(09-session metarRelayLoad)를 13-route metarParse 로 갈라
//     VFR(초록) · 주의 MVFR(파랑) · IFR(빨강). 관측이 묵었으면 속이 빈 회색. 누르면 METAR 원문.
//  ② 격자 예보: 보이는 화면에 일정 간격의 점을 깔고 Open-Meteo 시간별 예보(29-fcst 와 같은 자료)에서
//     낮은 구름 · 시정 · 강수 · 날씨 · 925hPa(약 2,500ft) 바람을 그린다. 시각은 지금부터 24시간까지 ◀ ▶ 로.
//     격자는 눈금(0.05° · 0.1° …)에 맞춰 두어, 지도를 옮겨도 받은 점은 다시 받지 않는다(30분).
//  수치모델 예보라 산악의 낮은 구름 · 안개를 잘 못 맞힌다 — 참고용, VFR 판단은 공식 예보로.
//  Open-Meteo(CC BY 4.0) 무료판은 비상업용이다(docs/legal-review.md).

const LW_TTL_MS = 30 * 60e3, LW_MAX_PTS = 80, LW_CHUNK = 50, LW_GAP_PX = 95, LW_MAX_H = 24, LW_KEEP = 800;
const LW_STEPS = [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2];
let lowWxOn = (() => { try { return appStore.flag('lowWxOn', false); } catch (e) { return false; } })();
const _lw = { pts: new Map(), off: 0, busy: false, err: '', layer: null, apt: null, tmo: 0, gen: 0 };

// 예보 한 칸 → 'VFR' | 'MVFR' | 'IFR' (모델 값 — 운고가 아니라 낮은 구름 양으로 본다)
function lowWxCat(fc) {
  if (!fc) return null;
  const code = fc.code, vis = fc.vis, low = fc.low;
  if ((vis != null && vis < 1500) || code === 45 || code === 48 || code >= 95) return 'IFR';
  if ((vis != null && vis < 5000) || (low != null && low >= 70) || (code >= 61 && code <= 67 && fc.pr >= 2)) return 'MVFR';
  return 'VFR';
}
const LW_CAT_TXT = { VFR: 'VFR', MVFR: '주의(MVFR)', IFR: 'IFR' };

// 보이는 범위 → 눈금에 맞춘 격자 점 [{lat, lon, k}]
function lowWxGrid(b, wPx, hPx) {
  const s = b.getSouth(), n = b.getNorth(), w = b.getWest(), e = b.getEast();
  const nice = raw => LW_STEPS.find(x => x >= raw) || LW_STEPS[LW_STEPS.length - 1];
  let ls = nice((n - s) / Math.max(2, Math.round(hPx / LW_GAP_PX)));
  let lo = nice((e - w) / Math.max(2, Math.round(wPx / LW_GAP_PX)));
  const build = () => {
    const out = [];
    for (let la = Math.ceil(s / ls) * ls; la <= n; la += ls)
      for (let ln = Math.ceil(w / lo) * lo; ln <= e; ln += lo) {
        const lat = +la.toFixed(3), lon = +ln.toFixed(3);
        out.push({ lat, lon, k: `${lat},${lon}` });
      }
    return out;
  };
  let pts = build();
  while (pts.length > LW_MAX_PTS && ls < 2) { ls = nice(ls * 1.5); lo = nice(lo * 1.5); pts = build(); }
  return pts;
}
function lowWxUrl(pts) {
  return 'https://api.open-meteo.com/v1/forecast?' + omLatLon(pts) +
    '&hourly=cloud_cover_low,visibility,precipitation,weather_code,wind_speed_925hPa,wind_direction_925hPa,wind_speed_10m,wind_direction_10m' +
    '&wind_speed_unit=kn&timeformat=unixtime&timezone=GMT&forecast_days=2';
}
// 없는 점만 받아 _lw.pts 에 둔다
async function lowWxFetch(pts) {
  const now = Date.now();
  const need = pts.filter(p => { const c = _lw.pts.get(p.k); return !c || now - c.at > LW_TTL_MS; });
  for (let i = 0; i < need.length; i += LW_CHUNK) {
    const part = need.slice(i, i + LW_CHUNK);
    const d = await omGet(lowWxUrl(part), { ttl: LW_TTL_MS });
    const arr = Array.isArray(d) ? d : [d];
    part.forEach((p, j) => { if (arr[j] && arr[j].hourly) _lw.pts.set(p.k, { lat: p.lat, lon: p.lon, h: arr[j].hourly, at: now }); });
  }
  while (_lw.pts.size > LW_KEEP) _lw.pts.delete(_lw.pts.keys().next().value);
}
const lowWxTime = () => { const t = new Date(); t.setMinutes(0, 0, 0); return t.getTime() + _lw.off * 3600e3; };

function _lwPopup(p, fc) {
  const cat = lowWxCat(fc), t = new Date(fc.t);
  const kt = v => v == null ? '—' : `${Math.round(v)}kt`;
  const dir = v => v == null ? '' : `${fmtA(toMag(v))}° `;
  return `<div class="lw-pop"><b class="lw-${cat}">${LW_CAT_TXT[cat]}</b> <small>${t.getMonth() + 1}/${t.getDate()} ${String(t.getHours()).padStart(2, '0')}시 예보</small>` +
    `<div>낮은 구름 ${fc.low == null ? '—' : Math.round(fc.low) + '%'} · 시정 ${fc.vis == null ? '—' : (fc.vis >= 10000 ? '10km+' : (fc.vis / 1000).toFixed(1) + 'km')}</div>` +
    `<div>${typeof FC_WX !== 'undefined' && FC_WX[fc.code] ? FC_WX[fc.code] : '날씨 —'}${fc.pr ? ` · 강수 ${(+fc.pr).toFixed(1)}mm/h` : ''}</div>` +
    `<div>2,500ft 바람 ${dir(fc.wDir)}${kt(fc.wKt)} · 지상 ${dir(fc.sDir)}${kt(fc.sKt)}</div>` +
    `<div class="lw-note">모델 예보 © Open-Meteo — 참고용, VFR 판단은 공식 예보로</div></div>`;
}
function _lwGridIcon(fc) {
  const cat = lowWxCat(fc);
  const arrow = fc.wDir != null && fc.wKt != null ? `<span class="lw-w" style="transform:rotate(${Math.round(fc.wDir)}deg)">↑</span><b>${Math.round(fc.wKt)}</b>` : '';
  return L.divIcon({ className: '', iconSize: [46, 20], iconAnchor: [23, 10],
    html: `<div class="lw-g lw-${cat}"><i></i>${arrow}${fc.pr >= 0.5 ? '<em>☂</em>' : ''}</div>` });
}
// 공항 색 점 — 공항 기호(마름모)의 오른쪽 위
function _lwAptIcon(cat, stale) {
  return L.divIcon({ className: '', iconSize: [12, 12], iconAnchor: [-6, 16], html: `<div class="lw-a lw-${cat}${stale ? ' st' : ''}"></div>` });
}
function _lwAptPopup(a, m, r, stale) {
  return `<div class="lw-pop"><b>${escHtml(a.icao)} ${escHtml(a.name)}</b> <b class="lw-${r.cat}">${LW_CAT_TXT[r.cat]}</b>` +
    `<div>시정 ${r.vis == null ? '—' : r.vis >= 9999 ? '10km+' : (r.vis / 1000).toFixed(1) + 'km'} · 운고 ${r.ceil == null ? '없음' : r.ceil.toLocaleString() + 'ft'}</div>` +
    `<div class="lw-raw">${escHtml(m.raw)}</div>` +
    `<div class="lw-note">${escHtml(metarAgeTxt(m.obs))}${stale ? ' — 오래된 관측' : ''} · 기상청</div></div>`;
}

async function lowWxDrawApts() {
  if (_lw.apt) { try { leafMap.removeLayer(_lw.apt); } catch (e) { _swallow(e); } _lw.apt = null; }
  if (!lowWxOn) return 0;
  let map = null;
  try { map = await metarRelayLoad(); } catch (e) { _swallow(e); }
  if (!lowWxOn || !map) return 0;
  const g = L.layerGroup();
  let n = 0;
  AIRPORTS_KR.forEach(a => {
    const m = map[a.icao];
    if (!m || !m.raw) return;
    const r = metarParse(m.raw), stale = metarStale(m.obs);
    L.marker([a.lat, a.lon], { icon: _lwAptIcon(r.cat, stale), zIndexOffset: 650, keyboard: false })
      .bindPopup(_lwAptPopup(a, m, r, stale), { maxWidth: 280 }).addTo(g);
    n++;
  });
  if (_lw.apt) { try { leafMap.removeLayer(_lw.apt); } catch (e) { _swallow(e); } }
  _lw.apt = g.addTo(leafMap);
  return n;
}
function lowWxDrawGrid() {
  if (_lw.layer) { try { leafMap.removeLayer(_lw.layer); } catch (e) { _swallow(e); } _lw.layer = null; }
  if (!lowWxOn || typeof leafMap === 'undefined') return 0;
  const sz = leafMap.getSize(), pts = lowWxGrid(leafMap.getBounds(), sz.x, sz.y), t = lowWxTime();
  const g = L.layerGroup();
  let n = 0;
  pts.forEach(p => {
    const c = _lw.pts.get(p.k), fc = c && fcstPick(c.h, t);
    if (!fc) return;
    L.marker([p.lat, p.lon], { icon: _lwGridIcon(fc), keyboard: false }).bindPopup(_lwPopup(p, fc), { maxWidth: 260 }).addTo(g);
    n++;
  });
  _lw.layer = g.addTo(leafMap);
  return n;
}
async function lowWxRefresh() {
  if (!lowWxOn || typeof leafMap === 'undefined') return;
  const gen = ++_lw.gen;
  const sz = leafMap.getSize(), pts = lowWxGrid(leafMap.getBounds(), sz.x, sz.y);
  _lw.busy = true; _lwTag();
  try { await lowWxFetch(pts); _lw.err = ''; } catch (e) { _lw.err = navigator.onLine === false ? '오프라인' : '받지 못함'; appErr('저고도 예보', e); }
  if (gen !== _lw.gen || !lowWxOn) return;
  _lw.busy = false;
  lowWxDrawGrid(); _lwTag();
}
function _lwMoved() { clearTimeout(_lw.tmo); _lw.tmo = setTimeout(lowWxRefresh, 600); }
function lowWxTagHtml() {
  const t = new Date(lowWxTime());
  const st = _lw.busy ? ' 받는 중…' : _lw.err ? ` <span class="wxr-bad">${escHtml(_lw.err)}</span>` : '';
  return `저고도 ${String(t.getHours()).padStart(2, '0')}시${_lw.off ? ` <small>(+${_lw.off}h)</small>` : ''}` +
    ` <button ${act('lowWxStep', -1)} aria-label="한 시간 앞">◀</button><button ${act('lowWxStep', 1)} aria-label="한 시간 뒤">▶</button>${st} <small>모델 · 참고용</small>`;
}
function _lwTag() { try { if (typeof _radTag === 'function') _radTag(); } catch (e) { _swallow(e); } }
function lowWxStep(d) {
  _lw.off = Math.max(0, Math.min(LW_MAX_H, _lw.off + (+d || 0)));
  lowWxDrawGrid(); _lwTag();
}
function lowWxToggle(on) {
  lowWxOn = typeof on === 'boolean' ? on : !lowWxOn;
  appStore.setFlag('lowWxOn', lowWxOn);
  if (typeof leafMap !== 'undefined') {
    leafMap.off('moveend', _lwMoved);
    if (lowWxOn) { leafMap.on('moveend', _lwMoved); lowWxRefresh(); lowWxDrawApts(); }
    else { clearTimeout(_lw.tmo); _lw.gen++; _lw.busy = false; lowWxDrawGrid(); lowWxDrawApts(); }
  }
  try { mapCredit('lowwx', lowWxOn ? `저고도 예보 <a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a>` : null); } catch (e) { _swallow(e); }
  _lwTag(); _lwBtn();
  try { _lyPanelSync(); } catch (e) { _swallow(e); }
}
// 지도 버튼 줄 '레이어 ▾' 의 '저고도' 단추(바람 옆) — 켜지면 색이 들어온다
function _lwBtn() { const b = document.getElementById('lowwx-btn'); if (b) b.classList.toggle('active', lowWxOn); }
// 켜 둔 채 다시 열면 이어서 — 10분마다 관측 · 예보를 새로
if (lowWxOn) setTimeout(() => { lowWxOn = false; lowWxToggle(true); }, 0);
appEvery('lowWx', 10 * 60e3, () => { if (lowWxOn && navigator.onLine !== false) { lowWxRefresh(); lowWxDrawApts(); } }, { visual: true });

appRegister({ lowWxToggle, lowWxStep });
