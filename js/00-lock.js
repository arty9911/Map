// ══════════════════════════════════════════════════════════════════
//  00-lock — 앱 잠금(공동 암호). 그 기기에서 한 번 맞히면 다시 묻지 않는다.
// ══════════════════════════════════════════════════════════════════
// 암호 그 자체는 코드에 두지 않는다 — PBKDF2-SHA-256(20만 번) 결과만 두고 넣은 말을 같은 식으로 맞춰 본다.
// 공개 저장소의 정적 사이트라 이것은 '모르는 사람이 그냥 쓰지 못하게' 하는 문이다 — 코드 · 자료를 숨기지는 못한다.
// 암호를 바꾸면(LOCK_HASH 가 바뀌면) 모든 기기에서 다시 묻는다. 맞힌 기록은 기기마다다(00-storage STORE_DEVICE).
// 자동 검사(navigator.webdriver)에서는 띄우지 않는다 — 검사는 lockShow() 로 직접 본다.
const LOCK_SALT = 'buYhnME6kiLy4xgQZgqKPA==', LOCK_ITER = 200000, LOCK_HASH = 'hjT4kDI0/CGrVBUH9/safVNs8Yn6ZvmbOH1+eswrSnQ=';
function lockOk() {
  try { return localStorage.getItem('appLockV') === LOCK_HASH.slice(0, 12); } catch (e) { return false; }
}
async function lockCheck(pw) {
  const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(pw)), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: b64(LOCK_SALT), iterations: LOCK_ITER }, key, 256));
  const want = b64(LOCK_HASH);
  let d = bits.length ^ want.length;
  for (let i = 0; i < want.length; i++) d |= bits[i] ^ want[i];
  return d === 0;
}
function lockShow() {
  if (document.getElementById('lock-ov')) return;
  const ov = document.createElement('div');
  ov.id = 'lock-ov';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.setAttribute('aria-labelledby', 'lk-title');
  ov.innerHTML = `<form class="lk-box" id="lk-form" autocomplete="off">
    <img class="lk-mark" src="splash-mark.png" alt="">
    <h2 id="lk-title">VFR Mate</h2>
    <p>암호를 넣어 주십시오. 이 기기에서 한 번 맞히면 다시 묻지 않습니다.</p>
    <input id="lk-pw" type="password" inputmode="text" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false" placeholder="암호" aria-label="암호">
    <label class="lk-show"><input type="checkbox" id="lk-show"> 암호 보기</label>
    <div class="lk-msg" id="lk-msg" aria-live="polite"></div>
    <button type="submit" id="lk-ok">열기</button>
    <div class="lk-ver" id="lk-ver"></div>
  </form>`;
  document.body.appendChild(ov);
  const pw = document.getElementById('lk-pw'), msg = document.getElementById('lk-msg'), ok = document.getElementById('lk-ok');
  document.getElementById('lk-show').addEventListener('change', e => { pw.type = e.target.checked ? 'text' : 'password'; });
  try { appVersionLabel().then(v => { const el = document.getElementById('lk-ver'); if (el) el.textContent = '버전 ' + v; }).catch(() => {}); } catch (e) { /* 없어도 된다 */ }
  lockSwUpdate();
  document.getElementById('lk-form').addEventListener('submit', async e => {
    e.preventDefault();
    if (!pw.value) { msg.textContent = '암호를 넣어 주십시오.'; return; }
    ok.disabled = true; msg.textContent = '확인 중…';
    let good = false;
    try { good = await lockCheck(lockNorm(pw.value)); } catch (err) { msg.textContent = '확인하지 못했습니다 — https 주소로 여십시오.'; ok.disabled = false; return; }
    if (good) { lockAccept(); return; }
    await new Promise(r => setTimeout(r, 800));   // 연달아 넣어 보기를 늦춘다
    ok.disabled = false; pw.value = ''; pw.focus();
    msg.textContent = '암호가 맞지 않습니다.';
    lockSwUpdate();   // 옛 판(옛 암호)이 남아 있으면 새 판을 받아 다시 연다
  });
  setTimeout(() => { try { pw.focus(); } catch (e) { /* 손으로 누르면 된다 */ } }, 50);
}
// 넣은 말 다듬기 — 앞뒤 빈칸 · 전각 글자(＠ ０ 등) · 보이지 않는 글자를 걷어 낸다
function lockNorm(v) {
  return String(v || '').normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
}
// 잠금 화면이 떠 있는 동안 새 판이 있는지 묻고, 받으면 바로 다시 연다
// (잠금 화면에서는 비행 중일 수 없다 — 20-ops2 의 '새 버전' 띠는 이 화면에 가려 보이지 않는다)
let _lkSwHooked = false;
function lockSwUpdate() {
  try {
    if (!('serviceWorker' in navigator) || navigator.webdriver) return;
    if (!_lkSwHooked) {
      _lkSwHooked = true;
      const had = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && document.getElementById('lock-ov')) location.reload(); });
    }
    navigator.serviceWorker.getRegistration().then(r => r && r.update()).catch(() => {});
  } catch (e) { /* 다음에 연다 */ }
}
function lockAccept() {
  try { localStorage.setItem('appLockV', LOCK_HASH.slice(0, 12)); } catch (e) { /* 이번엔 그대로 들어간다 */ }
  const ov = document.getElementById('lock-ov'); if (ov) ov.remove();
  return true;
}
if (!lockOk() && !navigator.webdriver) lockShow();
