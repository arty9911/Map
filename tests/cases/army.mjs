// 육군 비행장(js/34-army.js) — 봉한 자료를 관리자 비밀번호로 풀어 그 기기에만 두고, 지도 · 찾기 · NRST 에 보인다
//   관리자 비밀번호는 시험에 적지 않는다 — 시험용 열쇠(시험 비밀번호)를 FB_KEYS 에 끼우고, 시험 자료를 그 열쇠로 봉해 돌려준다.
//   진짜 봉한 파일(data/army.sealed.json)은 암호문 꼴인지 · 평문이 없는지만 본다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const name = '육군 비행장 — 관리자 자료(암호화)';

const TPW = 'army!test9';   // 시험 비밀번호(진짜와 무관)
const SAMPLE = {
  v: 1, src: '시험', t: '2026-12-26',
  b: [['G-999', '시험비행장', 'RKZZ', 37.40, 127.10, 'RWY 01-19\nTFC PAT E 900\n시험TWR 122.3 346.725 34.0'], ['N-998', '둘째', '', 37.60, 127.40, '']],
  r: [['G-999 "N"', 37.45, 127.10, ''], ['G-999 "S"', 37.35, 127.10, '연못']],
  l: [['pat', 'G-999 장주', [[37.41, 127.09], [37.41, 127.11], [37.39, 127.11], [37.39, 127.09], [37.41, 127.09]]],
      ['rt', '진입 · 출입로', [[37.45, 127.10], [37.41, 127.10]]], ['ring', '시험비행장(G-999) 3마일', [[37.45, 127.10], [37.40, 127.16], [37.35, 127.10]]]],
};

export async function run(page, t) {
  // ── 1 진짜 봉한 파일 — 암호문뿐(이름 · 좌표 평문이 없다) ──
  const real = fs.readFileSync(path.join(ROOT, 'data/army.sealed.json'), 'utf8'), box = JSON.parse(real);
  t.ok(box.v === 1 && box.e && box.i && box.c && Object.keys(box).sort().join() === 'c,e,i,v' && !/[가-힣]|G-\d{3}|37\.\d|"b"/.test(real),
    `봉한 파일은 암호문 꼴(e · i · c)만 — 평문 이름 · 좌표가 없다 (${real.length}자)`);
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  t.ok(!/army\.sealed/.test(sw), '봉한 파일은 미리 받아 두지 않는다(켤 때 한 번만 받는다)');

  // 시험 열쇠를 끼우고 시험 자료를 봉해 그 주소로 돌려준다
  const K = await page.evaluate(async ([pw, sample]) => {
    window.__fbReal = JSON.parse(JSON.stringify(FB_KEYS));
    const S2 = crypto.subtle, b64 = u => btoa(String.fromCharCode(...new Uint8Array(u)));
    const e = await S2.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const g2 = await S2.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const priv = { e: b64(await S2.exportKey('pkcs8', e.privateKey)), g: b64(await S2.exportKey('pkcs8', g2.privateKey)) };
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const base = await S2.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
    const k2 = await S2.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 2000 }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
    const c = await S2.encrypt({ name: 'AES-GCM', iv }, k2, new TextEncoder().encode(JSON.stringify(priv)));
    Object.assign(FB_KEYS, { pub: b64(await S2.exportKey('raw', e.publicKey)), sig: b64(await S2.exportKey('raw', g2.publicKey)), lock: { s: b64(salt), i: b64(iv), n: 2000, c: b64(c) } });
    return { sealed: await fbSeal(sample), had: armyHas(), row: appCollect('layers:rows').join('') };
  }, [TPW, SAMPLE]);
  // 봉한 파일 받기는 페이지의 fetch 를 바꿔 낀다(서비스 워커가 받으면 page.route 가 보지 못한다)
  await page.evaluate(sealed => {
    const f0 = window.fetch; window.__armyServed = 0; window.__armyFetch0 = f0;
    window.fetch = (u, o) => /data\/army\.sealed\.json$/.test(String(u)) ? (window.__armyServed++, Promise.resolve(new Response(JSON.stringify(sealed), { headers: { 'Content-Type': 'application/json' } }))) : f0(u, o);
  }, K.sealed);
  t.ok(!K.had && /armyUnlockOpen/.test(K.row) && /육군 비행장 켜기/.test(K.row), '켜기 전 — 층 패널에 "🔒 육군 비행장 켜기"만');

  // ── 2 틀린 비밀번호 · 맞는 비밀번호 ──
  const u = await page.evaluate(async pw => {
    fb.adm = null;
    const bad = await armyUnlock('wrong-pass');
    const ok = await armyUnlock(pw);
    return { served: window.__armyServed, bad, ok, adm: fb.adm, n: ARMY && ARMY.b.length, stored: !!appStore.get('armyData', null),
      dev: _storeKeyRe(STORE_DEVICE).test('armyData'), preset: LY_PRESET_KEYS.includes('armyOn'), row: appCollect('layers:rows').join('') };
  }, TPW);
  t.ok(u.bad === 'pw' && u.ok === 'ok' && u.n === 2 && u.stored && u.adm === null && u.served === 1,
    `틀린 비밀번호는 'pw', 맞으면 풀어 이 기기에 둔다 — 건의사항 관리자 상태는 그대로 (${JSON.stringify({ bad: u.bad, ok: u.ok, n: u.n, served: u.served })})`);
  t.ok(u.dev && u.preset && /armyToggle/.test(u.row) && /armyForget/.test(u.row) && /2곳/.test(u.row),
    '푼 자료는 백업 · 동기화에서 뺀다 · 켜고 끄기는 레이어 묶음에 든다 · 층 패널에 켜기 칸과 지우기');

  // ── 3 지도 · 찾기 · NRST ──
  const m = await page.evaluate(async () => {
    navGo('map'); leafMap.invalidateSize(false);
    leafMap.setView([37.40, 127.10], 10, { animate: false });
    await new Promise(r => setTimeout(r, 300));
    armyDraw(true);
    const ls = _armyGroup ? _armyGroup.getLayers() : [];
    const bases = ls.filter(l => l._army && l._army.id).length, rps = ls.filter(l => l._armyRp).length, lines = ls.filter(l => l._army && l._army.pts).length;
    const pop = _armyBasePopup(ARMY.b[0]);
    leafMap.setView([37.40, 127.10], 8, { animate: false }); armyDraw(true);
    const far = _armyGroup ? _armyGroup.getLayers().length : 0;
    _idIdx = null;
    const f1 = identFind('RKZZ'), f2 = identFind('N-998'), f3 = identFind('G-999N');
    S.lat = 37.42; S.lon = 127.10;
    const box = document.createElement('div'); appEmit('cdu:screen', 'NRST', box);
    return { bases, rps, lines, far, pop, f1: f1 && f1.kind, f2: f2 && f2.kind, f3: f3 && f3.kind, nrst: box.innerText };
  });
  t.ok(m.bases === 2 && m.rps === 2 && m.lines === 3 && m.far === 2, `줌 10 — 비행장 · 보고 지점 · 선 모두, 줌 8 — 비행장만 (${JSON.stringify({ b: m.bases, r: m.rps, l: m.lines, far: m.far })})`);
  t.ok(/시험비행장/.test(m.pop) && /RKZZ/.test(m.pop) && /RWY 01-19/.test(m.pop) && /mapDirectToPoint\('RKZZ'/.test(m.pop) && /divertTo\('RKZZ'/.test(m.pop),
    '비행장 설명창 — 이름 · ICAO · 덧말 · D→ · 회항');
  t.ok(m.f1 === 'heli' && m.f2 === 'heli' && m.f3 === 'vrp', `찾기 — ICAO · 식별(ICAO 없을 때) · 보고 지점 (${m.f1} · ${m.f2} · ${m.f3})`);
  t.ok(/육군 비행장/.test(m.nrst) && /시험비행장 G-999/.test(m.nrst), 'NRST 에 "육군 비행장" 묶음');
  t.ok(/RWY 01-19<br>TFC PAT E 900<br><b[^>]*>시험TWR 122\.3 346\.725 34\.0<\/b>/.test(m.pop) && /시험TWR 122\.3/.test(m.nrst) && !/TFC PAT/.test(m.nrst),
    '덧말은 여러 줄 · 주파수 줄은 굵게 — NRST 에는 주파수 줄만');

  // ── 4 끄기 · 지우기 ──
  const off = await page.evaluate(async () => {
    armyToggle(); const hidden = !_armyGroup; armyToggle();
    const kc = uiConfirm; uiConfirm = async () => true;
    try { await armyForget(); } finally { uiConfirm = kc; }
    _idIdx = null;
    const r = { hidden, gone: !armyHas() && appStore.get('armyData', null) === null && !_armyGroup, find: identFind('RKZZ') };
    Object.assign(FB_KEYS, window.__fbReal); window.fetch = window.__armyFetch0;
    return r;
  });
  t.ok(off.hidden && off.gone && !off.find, '끄면 지도에서 빠지고, 지우면 자료 · 찾기에서 모두 빠진다');
  t.ok(page.errors.length === 0, '페이지 오류 없음' + (page.errors.length ? ': ' + page.errors.join(' | ') : ''));
}
