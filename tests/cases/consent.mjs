// 처음 켤 때 동의 · 약관 · 처리방침(00-consent.js · privacy.html · terms.html)
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, swHas } from '../lib/env.mjs';
export const name = '동의 · 약관';

export async function run(page, t) {
  await page.setViewportSize({ width: 390, height: 844 });
  const r = await page.evaluate(async () => {
    const out = { auto: !!document.getElementById('consent-ov') };
    localStorage.removeItem('consentV');
    out.ok0 = consentOk();
    consentShow();
    const ov = document.getElementById('consent-ov'), ok = document.getElementById('cs-ok');
    out.txt = ov.innerText; out.dis0 = ok.disabled;
    out.links = [...ov.querySelectorAll('a')].map(a => a.getAttribute('href') + '|' + a.target);
    out.rect = ov.querySelector('.cs-box').getBoundingClientRect().toJSON();
    document.getElementById('cs-no').click(); out.noMsg = document.getElementById('cs-msg').textContent;
    document.getElementById('cs-terms').click(); out.dis1 = ok.disabled;
    document.getElementById('cs-priv').click(); out.dis2 = ok.disabled; out.all = document.getElementById('cs-all').checked;
    ok.click();
    out.gone = !document.getElementById('consent-ov'); out.ok1 = consentOk(); out.at = consentAt() > Date.now() - 5000;
    legalOpen(); await new Promise(r => setTimeout(r, 150));
    const sh = document.querySelector('.cs-legal'); out.legal = sh ? sh.innerText : '';
    out.legalLinks = sh ? [...sh.querySelectorAll('a')].map(a => a.getAttribute('href')) : [];
    uiSheetClose('legal');
    const keep = uiConfirm; uiConfirm = async () => true;
    await consentWithdraw(); uiConfirm = keep;
    out.withdrawn = !consentOk() && !!document.getElementById('consent-ov');
    document.getElementById('cs-all').click(); document.getElementById('cs-ok').click();
    out.back = consentOk();
    out.skip = { b: BACKUP_SKIP.test('consentV'), s: SYNC_SKIP.test('consentAt') };
    return out;
  });
  t.ok(!r.auto, '자동 검사에서는 저절로 뜨지 않는다');
  t.ok(!r.ok0 && /보조 항법 도구/.test(r.txt) && /대신하지 않습니다/.test(r.txt) && /외부 서비스/.test(r.txt) && /14세/.test(r.txt), '동의 창 — 면책 · 위치정보 · 외부 전송 · 14세 미만 안내');
  t.ok(r.links.includes('terms.html|_blank') && r.links.includes('privacy.html|_blank'), '약관 · 처리방침 링크(새 창)');
  t.ok(r.rect.left >= 0 && r.rect.right <= 390 && r.rect.width > 300, `폰 폭에 맞는다 (${Math.round(r.rect.width)}px)`);
  t.ok(/쓸 수 없습니다/.test(r.noMsg), '동의하지 않으면 까닭을 알린다');
  t.ok(r.dis0 && r.dis1 && !r.dis2 && r.all, '필수 두 항목에 모두 동의해야 시작 단추가 켜진다');
  t.ok(r.gone && r.ok1 && r.at, '동의하면 창이 닫히고 판 · 시각이 남는다');
  t.ok(/동의한 판/.test(r.legal) && r.legalLinks.includes('terms.html') && r.legalLinks.includes('privacy.html'), '설정 → 약관 · 개인정보 · 면책');
  t.ok(r.withdrawn && r.back, '동의 철회 → 다시 묻는다');
  t.ok(r.skip.b && r.skip.s, '동의 기록은 백업 · 동기화로 옮기지 않는다(기기마다)');
  const priv = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8'), terms = fs.readFileSync(path.join(ROOT, 'terms.html'), 'utf8');
  const nav = fs.readFileSync(path.join(ROOT, 'js/14-navaid.js'), 'utf8'), sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  t.ok(['처리하는 정보', '보유 기간', '외부 서비스', '위치정보', '이용자의 권리', '보호 책임자', 'ntfy.sh', 'adsb.lol', 'Open-Meteo'].every(k => priv.includes(k)), '처리방침 — 필수 항목 · 실제 외부 전송 목록');
  t.ok(['보조 항법 도구', '자료의 한계', '책임의 제한', '준거법'].every(k => terms.includes(k)), '약관 — 면책 · 책임 제한');
  t.ok(!/\[(운영자 이름|이름|문의 이메일)\]/.test(priv + terms) && /arty99\b/.test(priv) && /arty99\b/.test(terms) &&
    /arty991@gmail\.com/.test(priv) && /arty991@gmail\.com/.test(terms) && !/Bradely|thdenfl@/.test(priv + terms), '운영자 · 책임자 · 연락처를 채웠다(자리 표시 없음)');
  t.ok(/consentOk\(\) && !navigator\.webdriver\) \{ _gpsAutoTried = false; return; \}/.test(nav), '동의 전에는 GPS 를 저절로 붙이지 않는다');
  t.ok(/'\.\/privacy\.html'/.test(sw) && /'\.\/terms\.html'/.test(sw) && swHas('js/00-consent.js'), '오프라인에서도 약관 · 처리방침이 열린다(캐시 목록)');
  // 앱 잠금(00-lock) — 암호 자체는 저장소에 없다. 틀린 암호 · 맞힌 뒤(lockAccept)만 본다
  const lk = await page.evaluate(async () => {
    const out = { auto: !!document.getElementById('lock-ov') };
    localStorage.removeItem('appLockV');
    out.ok0 = lockOk();
    lockShow();
    const ov = document.getElementById('lock-ov');
    out.top = +getComputedStyle(ov).zIndex > 10000;
    out.bad = await lockCheck('틀린-암호');
    out.norm = lockNorm(' ａｂ＠１\u200B ') === 'ab@1';
    const pwEl = document.getElementById('lk-pw'); document.getElementById('lk-show').click(); out.shown = pwEl.type === 'text';
    document.getElementById('lk-show').click(); out.hidden = pwEl.type === 'password'; out.ac = pwEl.getAttribute('autocomplete');
    document.getElementById('lk-pw').value = 'wrong-pw';
    document.getElementById('lk-form').requestSubmit();
    await new Promise(r => setTimeout(r, 2500));
    out.msg = document.getElementById('lk-msg').textContent;
    out.still = !!document.getElementById('lock-ov');
    lockAccept();
    out.gone = !document.getElementById('lock-ov'); out.ok1 = lockOk();
    out.dev = STORE_DEVICE.includes('appLockV');
    return out;
  });
  t.ok(!lk.auto && !lk.ok0 && lk.top, '앱 잠금 — 자동 검사에서는 띄우지 않고, 띄우면 시작 화면 위');
  t.ok(lk.bad === false && /맞지 않/.test(lk.msg) && lk.still, `틀린 암호는 들이지 않는다 (${lk.msg})`);
  t.ok(lk.norm && lk.shown && lk.hidden && lk.ac === 'off', '암호 다듬기(전각 · 빈칸) · 암호 보기 · 저장된 옛 암호 자동 채움 끔');
  t.ok(lk.gone && lk.ok1 && lk.dev, '맞히면 닫히고 이 기기는 다시 묻지 않는다(기기마다)');
  const lockSrc = fs.readFileSync(path.join(ROOT, 'js/00-lock.js'), 'utf8');
  t.ok(/LOCK_ITER = 200000/.test(lockSrc) && /deriveBits/.test(lockSrc) && swHas('js/00-lock.js'), '암호는 PBKDF2 결과만 둔다 · 오프라인 캐시에');
  t.ok(page.errors.length === 0, '페이지 오류 없음' + (page.errors.length ? ': ' + page.errors.join(' | ') : ''));
}
