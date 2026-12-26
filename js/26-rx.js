// ══════════════════════════════════════════════════════════════════
//  26-rx — 수신기 연동(USB ADS-B · GDL90) · 주변 교통 목록
// ══════════════════════════════════════════════════════════════════
// 들어오는 길
//   · USB 수신기(Web Serial — 크롬 · 엣지): GDL90(ADS-B 수신기 — 0x7E 틀). 항공기는 20-traffic 의
//     ADS-B 표시 · 경고에 그대로 섞인다(수신기 우선).
//   · 주변 선박(AIS — USB 수신기 · 인터넷 Open Waters)은 2026-12 에 없앴다(산림항공에 쓰지 않음).
//   · 인터넷 ADS-B: 20-traffic(adsb.lol → airplanes.live) 그대로.
// 못 하는 것: Wi-Fi 수신기(Stratux · SkyEcho · pingStation)는 GDL90 을 UDP 로 뿌리는데, 웹앱(브라우저)은
//   UDP 를 받을 수 없고 https 페이지에서 장치의 ws:// 주소로도 붙지 못한다 — 설치형(네이티브) 앱이 있어야 한다.
// 모두 참고용 — 보는 눈과 관제를 대신하지 않는다.

const RX_BAUDS = { gdl90: 115200 };
const RX_AC_STALE_MS = 30e3;
const RX = { port: null, reader: null, kind: '', baud: 0, bytes: 0, gdl: 0, bad: 0, err: '', t: 0, ownHex: '' };
const RX_AC = new Map();                     // hex → 20-traffic 의 항공기 꼴 + t

// ══════════════════════════════════════════════════════════════════
//  GDL90 — 0x7E 틀 · 0x7D 이스케이프 · CRC-CCITT(낮은 바이트 먼저)
// ══════════════════════════════════════════════════════════════════
const _GDL_CRC = (() => { const t = new Uint16Array(256); for (let i = 0; i < 256; i++) { let c = i << 8; for (let b = 0; b < 8; b++) c = ((c << 1) ^ (c & 0x8000 ? 0x1021 : 0)) & 0xffff; t[i] = c; } return t; })();
function gdl90Crc(bytes) { let c = 0; for (const b of bytes) c = (_GDL_CRC[c >> 8] ^ ((c << 8) & 0xffff) ^ b) & 0xffff; return c; }
const _s24 = v => (v & 0x800000 ? v - 0x1000000 : v);
// 교통 보고(20) · 자기 보고(10) → { hex, cs, lat, lon, alt, gs, trk, vs, gnd, own }
function gdl90Traffic(m) {
  if (!m || m.length < 28 || (m[0] !== 20 && m[0] !== 10)) return null;
  const hex = ((m[2] << 16) | (m[3] << 8) | m[4]).toString(16).padStart(6, '0');
  const lat = _s24((m[5] << 16) | (m[6] << 8) | m[7]) * 180 / 0x800000;
  const lon = _s24((m[8] << 16) | (m[9] << 8) | m[10]) * 180 / 0x800000;
  const altRaw = (m[11] << 4) | (m[12] >> 4), misc = m[12] & 0x0f;
  const hv = (m[14] << 4) | (m[15] >> 4);
  let vv = ((m[15] & 0x0f) << 8) | m[16]; if (vv & 0x800) vv -= 0x1000;
  const cs = String.fromCharCode(...m.slice(19, 27)).replace(/[^\x20-\x7e]/g, '').trim();
  if (lat === 0 && lon === 0) return null;     // 위치 없음
  // GDL90 의 높이는 기압고도(1013.25hPa 기준)다 — 내 GPS 해면 고도와 견줄 수 있게 QNH 로 고친다(20-traffic tfcAltMsl)
  const pa = altRaw === 0xfff ? null : altRaw * 25 - 1000;
  const am = pa != null && typeof tfcAltMsl === 'function' ? tfcAltMsl(pa, NaN) : { alt: pa, src: pa != null ? 'baro' : '' };
  return { hex, cs: cs || hex, lat, lon, alt: am.alt, altSrc: am.src,
    gs: hv === 0xfff ? null : hv, trk: m[17] * 360 / 256, vs: vv === -2048 ? 0 : vv * 64, gnd: !(misc & 0x08),
    type: '', reg: '', age: 0, own: m[0] === 10 };
}
const _gdl = { buf: [], esc: false, inFrame: false };
function _gdlByte(b) {
  if (b === 0x7e) {
    if (_gdl.inFrame && _gdl.buf.length >= 3) _gdlFrame(Uint8Array.from(_gdl.buf));
    _gdl.buf = []; _gdl.esc = false; _gdl.inFrame = true; return;
  }
  if (!_gdl.inFrame) return;
  if (b === 0x7d) { _gdl.esc = true; return; }
  _gdl.buf.push(_gdl.esc ? b ^ 0x20 : b); _gdl.esc = false;
  if (_gdl.buf.length > 600) { _gdl.buf = []; _gdl.inFrame = false; }
}
function _gdlFrame(f) {
  const body = f.subarray(0, f.length - 2), crc = f[f.length - 2] | (f[f.length - 1] << 8);
  if (gdl90Crc(body) !== crc) { RX.bad++; return; }
  RX.gdl++; RX.t = Date.now();
  const a = gdl90Traffic(body);
  if (!a) return;
  if (a.own) { RX.ownHex = a.hex; RX_AC.delete(a.hex); return; }
  if (a.hex === RX.ownHex || a.hex === (typeof adsbOwnHex !== 'undefined' ? adsbOwnHex : '')) return;
  a.t = Date.now(); a.src = '수신기'; RX_AC.set(a.hex, a);
}

// 받은 바이트 — GDL90 틀만 본다
function rxFeed(bytes) {
  RX.bytes += bytes.length;
  for (const b of bytes) _gdlByte(b);
}

// ══════════════════════════════════════════════════════════════════
//  USB 수신기(Web Serial)
// ══════════════════════════════════════════════════════════════════
const rxSerialOk = () => typeof navigator !== 'undefined' && !!navigator.serial;
async function rxConnect(kind) {
  if (!rxSerialOk()) { uiAlert('이 브라우저는 USB 장치(Web Serial)를 열 수 없습니다.\nPC · 맥의 크롬 · 엣지에서 열어 주세요. 휴대폰은 기종 · 크롬 버전에 따라 됩니다.'); return false; }
  const baud = kind === 'other' ? Math.round(+(await uiPrompt('통신 속도(baud)', '115200')) || 0) : RX_BAUDS[kind] || 115200;
  if (!(baud >= 1200 && baud <= 921600)) return false;
  let port;
  try { port = await navigator.serial.requestPort(); } catch (e) { return false; }    // 고르지 않고 닫음
  try { await port.open({ baudRate: baud }); } catch (e) { uiAlert('장치를 열지 못했습니다 — 다른 앱이 쓰고 있거나 속도가 맞지 않습니다.'); return false; }
  await rxDisconnect(true);
  Object.assign(RX, { port, kind, baud, bytes: 0, gdl: 0, bad: 0, err: '', t: Date.now() });
  if (kind === 'gdl90' && typeof adsbOn !== 'undefined' && !adsbOn) adsbToggle(true);
  uiToast(`수신기 연결 — ${baud}bps`);
  _rxRead(port);
  _rxSheetRefresh();
  return true;
}
async function _rxRead(port) {
  while (port.readable && RX.port === port) {
    const reader = port.readable.getReader(); RX.reader = reader;
    try { for (;;) { const { value, done } = await reader.read(); if (done) break; if (value) rxFeed(value); } }
    catch (e) { RX.err = '읽기 오류 — 선을 확인하세요'; break; }
    finally { try { reader.releaseLock(); } catch (e) { _swallow(e); } }
  }
}
async function rxDisconnect(quiet) {
  const p = RX.port; if (!p) return;
  RX.port = null;
  try { if (RX.reader) await RX.reader.cancel(); } catch (e) { _swallow(e); }
  try { await p.close(); } catch (e) { _swallow(e); }
  RX.reader = null;
  if (!quiet) { uiToast('수신기 연결을 끊었습니다'); _rxSheetRefresh(); }
}
try { navigator.serial && navigator.serial.addEventListener('disconnect', e => { if (e.target === RX.port) { RX.port = null; uiToast('수신기가 빠졌습니다', 'warn'); _rxSheetRefresh(); } }); } catch (e) { _swallow(e); }
const rxLive = () => !!RX.port && Date.now() - RX.t < 15000;

// 20-traffic 에 섞이는 수신기 항공기(30초 안에 받은 것)
function rxAircraft() {
  const now = Date.now(), out = [];
  RX_AC.forEach((a, k) => { if (now - a.t > RX_AC_STALE_MS) RX_AC.delete(k); else out.push(Object.assign({}, a, { age: (now - a.t) / 1000 })); });
  return out;
}
if (typeof adsbExtra !== 'undefined') adsbExtra = rxAircraft;
// 수신기가 살아 있으면 1초마다 지도 · 경고를 갱신한다(인터넷 10초를 기다리지 않는다)
appEvery('rxTraffic', 1000, () => {
  if (!RX.port || typeof adsbOn === 'undefined' || !adsbOn || !RX_AC.size) return;
  try { _adsbDraw(); trafficAlertsCheck(); } catch (e) { _swallow(e); }
});

// 지도 오른쪽 아래 교통 칩 — 누르면 주변 교통 목록(20-traffic _adsbTag 가 부른다)
function _rxTagSync() {
  const el = document.getElementById('tfc-tag');
  if (el) el.setAttribute('data-act', 'trafficListOpen');
}
function trafficListOpen() {
  const rows = [];
  const ac = adsbList();
  ac.forEach(a => { const r = trafficRel(a, S.lat, S.lon, S.alt); rows.push({ d: r.d, html:
    `<div class="tl-row ${r.lv}"><span class="tl-k" style="color:#4fc3f7">✈</span><b>${escHtml(a.cs || a.hex)}</b>` +
    `<span>${Math.round(r.brg)}° ${r.d.toFixed(1)}NM${r.dAlt != null ? ` · ${r.dAlt >= 0 ? '+' : '−'}${Math.abs(r.dAlt).toLocaleString()}ft` : ''}${a.gs != null ? ` · ${a.gs}kt` : ''}${a.trk != null ? ` · ${Math.round(a.trk)}°` : ''}</span><i>${escHtml(a.src || '')}</i></div>` }); });
  rows.sort((a, b) => a.d - b.d);
  uiSheetOpen('tfclist', '주변 교통 — 항공기', `<div class="sh-sub">가까운 순 · 방위/거리는 내 위치 기준 · 참고용(보는 눈을 대신하지 않습니다)</div>` +
    (rows.length ? rows.map(r => r.html).join('') : `<div class="sh-sub">받은 교통이 없습니다.</div>`) +
    `<div class="ui-btns mt8"><div class="ui-btn block" ${act('rxOpen')}>수신기 · 자료 받기</div></div>`);
  return rows.length;
}

// ══════════════════════════════════════════════════════════════════
//  수신기 창(설정 → 수신기 · 레이어 · 교통 목록에서)
// ══════════════════════════════════════════════════════════════════
function _rxStatusHtml() {
  const ago = t => t ? `${Math.max(0, Math.round((Date.now() - t) / 1000))}초 전` : '—';
  return RX.port
    ? `<b style="color:#5cf0a8">연결됨</b> · ${RX.kind === 'wifi' ? 'Wi-Fi UDP' : RX.baud + 'bps'} · 받은 ${RX.bytes.toLocaleString()}B · ADS-B ${RX.gdl}${RX.bad ? ` · 깨짐 ${RX.bad}` : ''} · 마지막 ${ago(RX.t)}${RX.err ? `<br><span style="color:#ff8a80">${escHtml(RX.err)}</span>` : ''}`
    : '연결 안 됨';
}
function rxOpen() {
  uiSheetOpen('rx', '수신기 · 주변 교통 자료', `<div class="sh-sec">USB 수신기</div>` +
    `<div class="sh-sub" id="rx-st">${_rxStatusHtml()}</div>` +
    (rxSerialOk()
      ? (RX.port
        ? `<div class="ui-btns"><div class="ui-btn block danger" ${act('rxDisconnect')}>연결 끊기</div></div>`
        : `<div class="ui-btns"><div class="ui-btn block primary" ${act('rxConnect', 'gdl90')}>ADS-B 수신기 GDL90(115200)</div></div>` +
          `<div class="ui-btns"><div class="ui-btn block sm" ${act('rxConnect', 'other')}>다른 속도로 연결</div></div>`)
      : `<div class="sh-sub" style="color:#ffcc80">이 브라우저는 USB 장치를 열 수 없습니다(Web Serial). PC · 맥의 크롬 · 엣지에서 됩니다.</div>`) +
    `<div class="rm-note">ADS-B: GDL90 을 USB 로 내보내는 수신기. 받은 항공기는 지도 · TRAFFIC 경고에 그대로 섞입니다(수신기 우선, 1초마다).</div>` +
    `<div class="sh-sec">인터넷</div>` +
    `<div class="sh-row" ${act('adsbToggle')}><span class="rm-chk${typeof adsbOn !== 'undefined' && adsbOn ? ' on' : ''}"></span><span><b>주변 항공기 ADS-B</b><small>공개 수신망(adsb.lol) · 10초마다 · 지연 · 누락 있음</small></span></div>` +
    `<div class="ui-btns"><div class="ui-btn block sm" ${act('trafficListOpen')}>주변 교통 목록</div></div>` +
    `<div class="sh-sec">Wi-Fi 수신기(Stratux · SkyEcho · pingStation 등)</div>` +
    (typeof nativeRxHtml === 'function' && nativeRxHtml() ? nativeRxHtml() +
      `<div class="rm-note">휴대폰을 수신기의 Wi-Fi 에 붙인 뒤 누르세요. 수신기는 붙은 기기의 UDP ${typeof NATIVE_GDL90_PORT !== 'undefined' ? NATIVE_GDL90_PORT : 4000} 으로 GDL90 을 보냅니다.</div>`
      : `<div class="rm-note">이 수신기들은 GDL90 을 Wi-Fi(UDP)로 뿌립니다. 웹앱(브라우저)은 UDP 를 받을 수 없고, https 로 열린 앱은 장치의 http/ws 주소에도 붙지 못합니다 — 설치형 앱에서 받을 수 있습니다.</div>`));
}
function _rxSheetRefresh() { try { if (uiSheetIsOpen('rx')) rxOpen(); } catch (e) { _swallow(e); } }
appEvery('rxStatus', 1000, () => { const el = document.getElementById('rx-st'); if (el) el.innerHTML = _rxStatusHtml(); }, { visual: true });

// ── 설정 ────────────────────────────────────────────────────────
_SETTINGS_EXTRA.push({ grp: 'alert', fn: (TOG, ACT) => ACT(act('rxOpen'), `수신기 · 주변 교통 ${RX.port ? '(연결됨)' : ''}`, 'USB ADS-B(GDL90) 수신기 연결 · 주변 항공기 목록') });

appRegister({ rxOpen, rxConnect, rxDisconnect, trafficListOpen });
