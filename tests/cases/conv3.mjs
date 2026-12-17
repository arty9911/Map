// 편의 묶음 — 길게 누른 자리 D→ · 포인트 저장 · 포인트 참 D→ · 스톱워치 · D→/RNP 이어가기 · 비행 중 시작 화면 건너뛰기 ·
// NRST 헬기장 · TWR 메모 · CRS 숫자로 넣기 · 바람/연료 잘못 넣으면 그대로 · 홈 METAR/NOTAM 은 앱 안 먼저 · 손가락 크기
export const name = '편의 — 길게 누르기 D→ · 스톱워치 · NRST 헬기장 · CRS 숫자 · 입력 오류';

export async function run(page, t) {
  const r = await page.evaluate(async () => {
    const out = {};
    const keepPrompt = uiPrompt;
    const keepW = JSON.parse(JSON.stringify(S.wps)), keepA = S.awp, keepF = S.fwp, keepLat = S.lat, keepLon = S.lon;
    const keepFolders = localStorage.getItem('tpFolders');
    try {
      S.lat = 37.0; S.lon = 126.5;
      // ① 길게 누른 자리 — D→ 단추 · 포인트 저장 단추
      mapLongPressAt(37.2, 126.7);
      out.lpBtns = ['.map-lp-dto', '.map-lp-save', '.map-lp-add', '.map-lp-copy', '.map-lp-sar'].map(s => !!document.querySelector('.map-lp-pop ' + s));
      document.querySelector('.map-lp-pop .map-lp-dto').click();
      const w = S.wps[S.awp];
      out.lpDto = !!(S.dtoLive && w && /^WP\d+$/.test(w.ident) && Math.abs(w.lat - 37.2) < 1e-6);
      uiPrompt = async () => 'LZ1';
      const sp = await mapLpSavePoint(37.3, 126.8);
      const fd = tpFolders().find(f => f.name === MARK_FOLDER);
      out.lpSave = !!(sp && fd && fd.pts.some(p => p.name === 'LZ1' && p.show));
      uiPrompt = async () => null;
      out.lpCancel = await mapLpSavePoint(37.4, 126.9) === null;

      // ② 포인트에서 D→ — 참 Direct-To(dtoLive) · 같은 점이면 다시 넣지 않는다
      const fi = tpFolders().findIndex(f => f.name === MARK_FOLDER), pi = tpFolders()[fi].pts.findIndex(p => p.name === 'LZ1');
      S.dtoLive = false;
      tpMapDirect(fi, pi);
      const n1 = S.wps.length;
      tpMapDirect(fi, pi);
      out.tpDto = S.dtoLive && S.wps[S.awp].ident === 'LZ1' && S.wps.length === n1;

      // ③ D→ · RNP 를 세션에 남긴다
      setRnp(0.3);
      saveSession(true);
      const ss = JSON.parse(localStorage.getItem('flightSession'));
      out.sess = [ss.nav.dto, ss.nav.rnp];
      setRnp(1);
    } finally {
      uiPrompt = keepPrompt; S.wps = keepW; S.awp = keepA; S.fwp = keepF; S.dtoLive = false; S.lat = keepLat; S.lon = keepLon;
      if (keepFolders) localStorage.setItem('tpFolders', keepFolders); else localStorage.removeItem('tpFolders');
      try { leafMap.closePopup(); updateWpMarkers(); _tpRenderMapPoints(); } catch (e) { /* 없음 */ }
    }

    // ④ 스톱워치 — 시작한 때로 셈한다(화면이 꺼져 있던 동안도) · 기기에 남는다
    swReset();
    swToggle();
    SW.startAt -= 5000;                         // 5초 전에 시작한 것처럼
    out.swRun = swElapsedMs() >= 5000 && JSON.parse(localStorage.getItem('swState')).r === true;
    swToggle();
    const stopped = swElapsedMs();
    await new Promise(r => setTimeout(r, 60));
    out.swStop = swElapsedMs() === stopped && JSON.parse(localStorage.getItem('swState')).a === stopped;
    swReset();
    out.swReset = swElapsedMs() === 0 && localStorage.getItem('swState') === null;

    // ⑤ 비행 중이면 시작 화면을 건너뛴다
    const keepFlag = localStorage.getItem('uxFlightOn');
    localStorage.setItem('uxFlightOn', '1');
    out.splashFly = splashInFlight();
    localStorage.setItem('uxFlightOn', '0');
    out.splashGround = splashInFlight() === !!(JSON.parse(localStorage.getItem('flightSession') || 'null') || {}).gps;
    if (keepFlag != null) localStorage.setItem('uxFlightOn', keepFlag); else localStorage.removeItem('uxFlightOn');

    // ⑥ NRST — 가까운 헬기장 · TWR 주파수 메모
    const keepIdx = identIndex;
    try {
      identIndex = () => [{ kind: 'heli', ident: 'H-TEST', name: '시험 헬기장', lat: S.lat + 0.05, lon: S.lon }, { kind: 'apt', ident: 'RKSI', lat: 37.46, lon: 126.44 }];
      setSolo('cdu'); switchMode('NRST');
      out.heliRow = !!document.querySelector('#mainContentArea .nrst-heli [data-act="nrstHeliDirect"]');
      out.heliOnly = nrstHeliList(5).every(x => x.id === 'H-TEST');
      out.twrTap = document.querySelectorAll('#mainContentArea .nrst-twr[data-act="nrstTwrMemo"]').length;
    } finally { identIndex = keepIdx; }
    const keepMemo = JSON.parse(JSON.stringify(comMemo));
    nrstTwrMemo('118.25', 'RKXX');
    out.memo = comMemo[0] && comMemo[0].f === '118.25' && /RKXX TWR/.test(comMemo[0].l);
    comMemo = keepMemo; _comMemoSave();
    switchMode('HOME');

    // ⑦ CRS 숫자로 넣기 — OBS 를 켠 FMS 코스
    const keepObs = obsOn, keepSrc = navSrc, keepCrs = S.crs;
    try {
      navSrc = 'FMS'; obsOn = true;
      uiPrompt = async () => '095';
      out.crsSet = await crsAsk();
      out.crsShown = Math.round(toMag(activeCrs()));
      uiPrompt = async () => 'abc';
      out.crsBad = await crsAsk();
      out.crsKept = Math.round(toMag(activeCrs()));
    } finally { uiPrompt = keepPrompt; obsOn = keepObs; navSrc = keepSrc; S.crs = keepCrs; updateNav(); }

    // ⑧ 바람 · 연료 — 잘못 넣으면 알리고 그대로 · 0 이면 지운다
    const keepWind = localStorage.getItem('fplWind'), keepFuel = localStorage.getItem('fplFuel');
    const keepToast = uiToast; let toasts = [];
    try {
      uiToast = (m, k) => { toasts.push(String(m)); return null; };
      appStore.set('fplWind', { dir: 270, kt: 15 });
      uiPrompt = async () => '27015kt?';
      await fpSetWind();
      out.windKept = !!localStorage.getItem('fplWind') && toasts.some(m => /읽지 못했습니다/.test(m));
      uiPrompt = async () => '0';
      await fpSetWind();
      out.windDel = localStorage.getItem('fplWind') === null;
      appStore.set('fplFuel', { fob: 400, fob0: 400, burn: 180, reserveMin: 30, unit: 'L', used: 0 });
      toasts = [];
      uiPrompt = async () => 'abc';
      await fpSetFuel();
      out.fuelKept = !!localStorage.getItem('fplFuel') && toasts.some(m => /읽지 못했습니다/.test(m));
    } finally {
      uiToast = keepToast; uiPrompt = keepPrompt;
      if (keepWind) localStorage.setItem('fplWind', keepWind); else localStorage.removeItem('fplWind');
      if (keepFuel) localStorage.setItem('fplFuel', keepFuel); else localStorage.removeItem('fplFuel');
    }

    // ⑨ 홈 METAR — 앱 안 브리핑 먼저
    setSolo('cdu'); switchMode('HOME');
    const mk = document.querySelector('#mainContentArea [data-home="metar"]');
    out.homeMetar = mk && mk.tagName !== 'A' && mk.dataset.act === 'homeWxOpen';
    homeWxOpen('notam');
    out.wxSheet = !!document.querySelector('#ui-sheet [data-act="homeWxBrief"]') && !!document.querySelector('#ui-sheet [data-act="homeWxExt"]');
    uiSheetClose();

    // ⑩ 손가락 크기 — 비상 화면 칩
    const chip = document.createElement('span'); chip.className = 'em-ref-chip'; chip.textContent = 'D→ RKSI'; document.body.appendChild(chip);
    out.chipH = chip.getBoundingClientRect().height; chip.remove();
    return out;
  });

  t.ok(r.lpBtns.every(Boolean), `길게 누른 자리 창 — D→ · 포인트 저장 · PLAN · 복사 · 수색 (${r.lpBtns})`);
  t.ok(r.lpDto, '길게 누른 자리로 곧장 D→ (WPn · D→ 중)');
  t.ok(r.lpSave && r.lpCancel, '길게 누른 자리를 포인트로 저장(이름 묻기 · 취소하면 넣지 않는다)');
  t.ok(r.tpDto, '포인트에서 D→ 는 참 Direct-To — 같은 점은 계획에 두 번 넣지 않는다');
  t.eq(r.sess.join(','), 'true,0.3', '세션에 D→ 중인지와 RNP 를 남긴다');
  t.ok(r.swRun && r.swStop && r.swReset, `스톱워치 — 시작한 때로 셈 · 멈추면 그대로 · 기기에 남고 0 이면 지운다 (${r.swRun} · ${r.swStop} · ${r.swReset})`);
  t.ok(r.splashFly && r.splashGround, '비행 시작을 켜 둔 채 다시 열면 시작 화면을 건너뛴다');
  t.ok(r.heliRow && r.heliOnly, 'NRST 에 가까운 헬기장(D→)');
  t.ok(r.twrTap >= 1 && r.memo, `TWR 주파수를 누르면 주파수 메모에 (${r.twrTap})`);
  t.ok(r.crsSet === 95 && r.crsShown === 95, `CRS 숫자로 넣기 095 → ${r.crsShown}`);
  t.ok(r.crsBad === null && r.crsKept === 95, '숫자가 아니면 알리고 그대로');
  t.ok(r.windKept && r.windDel && r.fuelKept, `바람 · 연료 — 잘못 넣으면 알리고 있던 값을 그대로 · 0 이면 지운다 (${r.windKept} · ${r.windDel} · ${r.fuelKept})`);
  t.ok(r.homeMetar && r.wxSheet, '홈 METAR · NOTAM — 앱 안 브리핑을 먼저, 바깥 사이트는 고를 때');
  t.ok(r.chipH >= 36, `비상 화면 칩은 손가락 크기 (${Math.round(r.chipH)}px)`);
}
