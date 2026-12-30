// ════════════════════════════════════════════════════════════════
//  34-army — 육군 비행장(관리자 자료): 비행장 · 보고 지점 · 장주 · 진입 · 출입로 · 반경 원
//    · 자료는 공개 저장소에 암호문으로만 둔다 — data/army.sealed.json(scripts/army_seal.mjs 가 관리자 공개 열쇠로 봉한다)
//    · 관리자 비밀번호(💡 건의사항 관리자와 같은 것)를 넣은 기기에서만 풀어 그 기기에 둔다(armyData · 백업 · 동기화에서 뺀다)
//    · 지도 기호(비행장 줌 7+, 선 · 보고 지점 줌 9+) · 찾기 · D→ · NRST '육군 비행장'
// ════════════════════════════════════════════════════════════════
const ARMY_URL = 'data/army.sealed.json', ARMY_Z = 7, ARMY_DET_Z = 9, ARMY_RP_LBL_Z = 11, ARMY_NRST_NM = 50;
const ARMY_LINE = {   // 선 종류 → 모양
  ring: { color: '#ab47bc', weight: 1.4, dashArray: '6 5', opacity: 0.9, label: '반경' },
  pat: { color: '#7e57c2', weight: 2.4, opacity: 0.95, label: '장주' },
  rt: { color: '#43a047', weight: 2, dashArray: '8 4', opacity: 0.95, label: '진입 · 출입로' },
  area: { color: '#e53935', weight: 1.5, opacity: 0.9, fill: true, fillOpacity: 0.12, label: '구역' },
  x: { color: '#00acc1', weight: 1.8, opacity: 0.9, label: '' },
};
let ARMY = null;   // { b: 비행장[], r: 보고 지점[], l: 선[], src, t }
let armyOn = appStore.flag('armyOn', true);
let _armyGroup = null, _armyDrawn = null;

// 저장 꼴(배열) → 쓰기 좋은 꼴
function _armyLoad(d) {
  if (!d || d.v !== 1 || !Array.isArray(d.b)) return null;
  return {
    src: d.src || '', t: d.t || '',
    b: d.b.map(([id, name, icao, lat, lon, note]) => ({ id, name, icao, lat, lon, note: note || '', ident: (icao || id).slice(0, 12) })),
    r: (d.r || []).map(([name, lat, lon, note]) => ({ name, lat, lon, note: note || '', ident: String(name).replace(/["\s]+/g, '').slice(0, 12) })),
    l: (d.l || []).map(([k, name, pts]) => ({ k: ARMY_LINE[k] ? k : 'x', name, pts })),
  };
}
function armyHas() { return !!(ARMY && ARMY.b.length); }

// 관리자 비밀번호로 풀기 — 'ok' · 'pw'(비밀번호 다름) · 'net'(봉한 파일을 못 받음) · 'bad'(풀리지 않음)
async function armyUnlock(pw) {
  if (!(window.crypto && crypto.subtle)) return 'bad';
  const prev = fb.adm;   // 건의사항 관리자 상태는 그대로 둔다(열쇠만 잠깐 빌린다)
  let key = null;
  try { if (await fbAdminUnlock(pw)) key = fb.adm.e; } finally { fb.adm = prev; }
  if (!key) return 'pw';
  let box;
  try { const r = await fetch(ARMY_URL, { cache: 'no-cache' }); if (!r.ok) return 'net'; box = await r.json(); }
  catch (e) { _swallow(e); return 'net'; }
  let d;
  try { d = await fbUnseal(box, key); } catch (e) { _swallow(e); return 'bad'; }
  const a = _armyLoad(d);
  if (!a) return 'bad';
  appStore.set('armyData', d);
  ARMY = a; armyOn = true; appStore.setFlag('armyOn', true);
  _armyChanged();
  return 'ok';
}
async function armyUnlockOpen() {
  const pw = await uiPrompt('육군 비행장 자료 켜기\n관리자 비밀번호를 넣으십시오(💡 건의사항 관리자와 같은 비밀번호)', '', { password: true, okText: '켜기' });
  if (!pw) return;
  if (typeof uiToast === 'function') uiToast('푸는 중…');
  const r = await armyUnlock(pw);
  const say = { ok: `육군 비행장 ${ARMY && ARMY.b.length}곳을 켰습니다 — 이 기기에만 둡니다`, pw: '비밀번호가 다릅니다',
    net: '자료 파일을 받지 못했습니다 — 인터넷에 이어진 곳에서 다시 하십시오', bad: '자료를 풀지 못했습니다' }[r];
  if (r === 'ok') { if (typeof uiToast === 'function') uiToast(say); } else uiAlert(say);
}
async function armyForget() {
  if (!(await uiConfirm('이 기기에서 육군 비행장 자료를 지울까요?\n다시 켜려면 관리자 비밀번호가 필요합니다.', { okText: '지우기', danger: true }))) return;
  appStore.del('armyData'); ARMY = null;
  _armyChanged();
}
function armyToggle() {
  armyOn = !armyOn; appStore.setFlag('armyOn', armyOn);
  _armyChanged();
}
function _armyChanged() {
  try { if (typeof _idIdx !== 'undefined') _idIdx = null; } catch (e) { _swallow(e); }   // 찾기 색인을 새로
  armyDraw(true);
  try { _lyPanelSync(); } catch (e) { _swallow(e); }
}

// ── 지도 ──
// 덧말(KML 설명: 활주로 · 장주 · 주파수 · 전화)은 여러 줄 — 주파수 줄(TWR · GND · GCA …)은 굵게
const ARMY_FREQ_RE = /TWR|GND|GCA|APP|RDO|OPS|COPTER|VOR|ILS/i;
function _armyNoteHtml(note) {
  return String(note || '').split('\n').filter(Boolean)
    .map(l => ARMY_FREQ_RE.test(l) ? `<b style="color:#33691e">${escHtml(l)}</b>` : escHtml(l)).join('<br>');
}
function _armyFreq(note) {   // NRST 한 줄 — 주파수 줄 하나(없으면 첫 줄)
  const ls = String(note || '').split('\n').filter(Boolean);
  return ls.find(l => ARMY_FREQ_RE.test(l)) || ls[0] || '';
}
function _armyBasePopup(h) {
  const nm = escHtml(h.name), ident = h.ident.replace(/['"\\]/g, '');
  const extra = typeof divertTo === 'function' ? [{ label: '↪ 회항', onclick: `divertTo('${ident}',${h.lat},${h.lon})`, fg: '#c62828', bg: '#ffebee' }] : [];
  return _mapSymPopup({
    title: `Ⓗ ${nm}${h.name !== h.id ? ` <span style="font-weight:normal">${escHtml(h.id)}</span>` : ''}`, color: '#558b2f', name: ident, lat: h.lat, lon: h.lon,
    sub: `육군 비행장${h.icao && h.icao !== h.id ? ` · ${escHtml(h.icao)}` : ''}${h.note ? `<div class="army-note" style="color:#333;font-size:11px;margin-top:2px;">${_armyNoteHtml(h.note)}</div>` : ''}`,
    note: (_lyFromAc(h.lat, h.lon) || '') + ' — 관리자 자료: 사용 전 해당 부대 허가 · 관제를 확인하십시오', extra,
  });
}
function _armyRpPopup(p) {
  return _mapSymPopup({
    title: `◆ ${escHtml(p.name)}`, color: '#558b2f', name: p.ident.replace(/['"\\]/g, ''), lat: p.lat, lon: p.lon,
    sub: `육군 비행장 보고 지점${p.note ? ` · ${escHtml(p.note)}` : ''}`, note: _lyFromAc(p.lat, p.lon) || '',
  });
}
function armyDraw(force) {
  if (typeof leafMap === 'undefined' || !leafMap) return;
  const z = leafMap.getZoom(), view = leafMap.getBounds();
  const sig = [z, armyOn, ARMY ? ARMY.b.length + ARMY.l.length : 0].join();
  if (!force && _armyDrawn && _armyDrawn.sig === sig && _armyDrawn.b.contains(view)) return;
  if (_armyGroup) { leafMap.removeLayer(_armyGroup); _armyGroup = null; }
  const vb = view.pad(0.5);
  _armyDrawn = { sig, b: vb };
  if (!armyOn || !armyHas() || z < ARMY_Z) return;
  _armyGroup = L.layerGroup();
  if (z >= ARMY_DET_Z) {
    ARMY.l.forEach(l => {
      if (!l.pts.some(p => vb.contains(p))) return;
      const st = ARMY_LINE[l.k], o = { color: st.color, weight: st.weight, opacity: st.opacity, dashArray: st.dashArray, interactive: true, className: 'army-line' };
      const g = st.fill ? L.polygon(l.pts, Object.assign(o, { fillColor: st.color, fillOpacity: st.fillOpacity })) : L.polyline(l.pts, o);
      g.bindTooltip(escHtml(l.name || st.label), { sticky: true, direction: 'top', className: 'army-tip' });
      g._army = l;
      _armyGroup.addLayer(g);
    });
    ARMY.r.forEach(p => {
      if (!vb.contains([p.lat, p.lon])) return;
      const lbl = z >= ARMY_RP_LBL_Z ? `<span class="army-rp-lbl">${escHtml(p.name)}</span>` : '';
      const mk = L.marker([p.lat, p.lon], { keyboard: false, icon: L.divIcon({ className: '', iconSize: [12, 12], iconAnchor: [6, 6], html: `<div class="army-rp">${lbl}</div>` }) });
      mk.bindPopup(() => _armyRpPopup(p), { maxWidth: 280 });
      mk._armyRp = p;
      _armyGroup.addLayer(mk);
    });
  }
  ARMY.b.forEach(h => {
    if (!vb.contains([h.lat, h.lon])) return;
    const lbl = `<span class="heli-lbl">${escHtml(h.name === h.id ? h.id : `${h.name} ${h.id}`)}</span>`;
    const mk = L.marker([h.lat, h.lon], { keyboard: false, zIndexOffset: 300, icon: L.divIcon({ className: '', iconSize: [18, 18], iconAnchor: [9, 9],
      html: `<div class="heli-sym army">H${lbl}</div>` }) });
    mk.bindPopup(() => _armyBasePopup(h), { maxWidth: 280 });
    mk._army = h;
    _armyGroup.addLayer(mk);
  });
  _armyGroup.addTo(leafMap);
}
function armyNearest(n, lat, lon) {
  if (!armyHas()) return [];
  lat = lat == null ? S.lat : lat; lon = lon == null ? S.lon : lon;
  return ARMY.b.map(h => Object.assign({}, h, { d: distance(lat, lon, h.lat, h.lon), brg: toMag(bearing(lat, lon, h.lat, h.lon)) }))
    .sort((a, b) => a.d - b.d).slice(0, n || 5);
}
// 찾기 색인(13-search identIndex)이 부른다 — 비행장은 헬기장(heli), 보고 지점은 VFR 보고 지점(vrp)으로
function armyIndex(add) {
  if (!armyOn || !armyHas()) return;
  ARMY.b.forEach(h => add('heli', h.ident, h.lat, h.lon, `육군 ${h.name} ${h.id}${h.icao && h.icao !== h.id ? ' ' + h.icao : ''}`));
  ARMY.r.forEach(p => add('vrp', p.ident, p.lat, p.lon, `육군 보고 지점 ${p.name}`));
}

appOn('map:view', () => armyDraw());
appOn('layers:rows', () => '<!--ly:apt-->' + (armyHas()
  ? `<label class="aspc-item"><input type="checkbox" ${armyOn ? 'checked' : ''} data-onchange="armyToggle()">` +
      `<span style="color:#558b2f;">■</span> 육군 비행장 <span class="aspc-sub">관리자 자료 · ${ARMY.b.length}곳 · 줌 ${ARMY_Z}+ · 장주 · 보고 지점 줌 ${ARMY_DET_Z}+</span></label>` +
      `<div class="aspc-item lm-kind"><span ${act('armyForget')} class="ui-btn sm">이 기기에서 지우기</span></div>`
  : `<div class="aspc-item"><span ${act('armyUnlockOpen')} class="ui-btn sm">🔒 육군 비행장 켜기 (관리자 비밀번호)</span></div>`));
appOn('cdu:screen', (mode, container) => {
  if (mode !== 'NRST' || !armyOn || !armyHas()) return;
  const rows = armyNearest(5).filter(h => h.d <= ARMY_NRST_NM).map(h =>
    `<div class="nrst-row heli">` +
      `<div class="nrst-main"><div class="nrst-id">Ⓗ <span>${escHtml(h.name === h.id ? h.id : `${h.name} ${h.id}`)}</span></div>` +
      `<div class="nrst-sub">육군 비행장${h.icao && h.icao !== h.id ? ` · ${escHtml(h.icao)}` : ''}${h.note ? ` · ${escHtml(_armyFreq(h.note))}` : ''}</div></div>` +
      `<div class="nrst-nav"><b>${brg3(h.brg)}°</b><span>${uDistC(h.d)}</span></div>` +
      `<div class="nrst-acts"><div ${act('divertTo', h.ident, h.lat, h.lon)} class="ui-btn danger sm" title="회항">↪</div>` +
      `<div ${act('mapDirectToPoint', h.ident, h.lat, h.lon)} class="ui-btn primary sm">D→</div></div></div>`).join('');
  container.insertAdjacentHTML('beforeend',
    `<div class="nrst-sec">육군 비행장 <span>관리자 자료 · ${ARMY_NRST_NM}NM 안</span></div>` +
    (rows ? `<div class="nrst-list">${rows}</div>` : `<div class="ui-empty-d" style="padding:6px 4px;">${ARMY_NRST_NM}NM 안에 육군 비행장이 없습니다</div>`));
});

appRegister({ armyToggle, armyUnlockOpen, armyForget });
ARMY = _armyLoad(appStore.get('armyData', null));
