// 비행 안전 묶음 — 조용히 멈춘 GPS 다시 걸기 · 비행 중 GPS 끄기는 묻기 · GPS 중 아이콘 끌기 막기 ·
// 원터치 MARK · 장애물 · MSA 층은 바뀔 때만 다시 그리기 · MSA 타일 조각 기억
export const name = '비행 안전 — GPS 다시 걸기 · MARK · 장애물 다시 그리기';

export async function run(page, t) {
  const r = await page.evaluate(async () => {
    const out = {};
    const geo = navigator.geolocation, real = { w: geo.watchPosition, c: geo.clearWatch, g: geo.getCurrentPosition };
    let watches = 0, clears = 0;
    geo.watchPosition = () => { watches++; return 100 + watches; };
    geo.clearWatch = () => { clears++; };
    geo.getCurrentPosition = () => {};
    const realConfirm = uiConfirm, realUndo = uiUndoToast;
    try {
      // ① 조용히 멈춘 GPS — 20초 넘게 위치가 없으면 watch 를 새로 건다(한 번 걸면 다시 20초 기다린다)
      startGPS();
      const w0 = watches, now = Date.now();
      out.fresh = gpsRearmCheck(now + 5000);                 // 막 켰다 — 아직 기다린다
      out.stale = gpsRearmCheck(now + 25000);                // 25초 동안 위치 없음 — 다시 건다
      out.again = gpsRearmCheck(now + 26000);                // 방금 다시 걸었다 — 또 걸지 않는다
      out.watchAdded = watches - w0; out.cleared = clears > 0; out.stillOn = gpsMode;
      lastGpsMs = now + 40000;
      out.liveNoRearm = gpsRearmCheck(now + 45000);          // 위치가 오고 있으면 그대로

      // ② 아이콘 끌기 — GPS 중에는 막고, 끄면 다시 된다
      out.dragOnGps = acMarker.dragging.enabled();

      // ③ 비행 중(살아 있는 GPS · 30kt 이상) 끄기는 묻는다
      lastGpsMs = Date.now(); S.spd = 90;
      let asked = 0;
      uiConfirm = async () => { asked++; return false; };
      await toggleGPS();
      out.keptOnCancel = gpsMode && asked === 1;
      uiConfirm = async () => { asked++; return true; };
      await toggleGPS();
      out.offOnOk = !gpsMode && asked === 2;
      out.dragOff = acMarker.dragging.enabled();
      // 서 있으면 묻지 않고 바로 끈다
      startGPS(); lastGpsMs = Date.now(); S.spd = 0;
      await toggleGPS();
      out.groundNoAsk = !gpsMode && asked === 2;
      S.spd = 0;

      // ④ MARK — 이름 묻지 않고 '표시' 폴더에, 지도에 보이게, 되돌리기
      let undoFn = null, undoMsg = '';
      uiUndoToast = (m, fn) => { undoMsg = m; undoFn = fn; };
      S.lat = 35.1; S.lon = 129.05;
      const m1 = markHere(), m2 = markHere();
      const fd = tpFolders().find(f => f.name === '표시');
      out.mark = { n1: m1 && m1.name, n2: m2 && m2.name, cnt: fd ? fd.pts.length : -1,
                   shown: !!fd && fd.pts.every(p => p.show), msg: undoMsg };
      undoFn && undoFn();
      out.markUndo = tpFolders().find(f => f.name === '표시').pts.length;

      // ⑤ 장애물 층 — 같은 자료 · 같은 화면이면 다시 만들지 않는다(열어 둔 팝업이 닫히지 않게)
      const wasObst = obstLayerOn;
      obstLayerOn = true;
      leafMap.setView([35.1, 129.05], HZ_OBST_Z, { animate: false });
      hzDraw(true);
      const g1 = _hzGroup;
      hzDraw(); hzDraw();
      out.hzKept = !!g1 && _hzGroup === g1;
      leafMap.panBy([5, 5], { animate: false }); hzDraw();
      out.hzSmallPan = _hzGroup === g1;
      _hzVer++; hzDraw();
      out.hzNewData = _hzGroup !== g1;
      obstLayerOn = wasObst; hzDraw(true);

      // ⑥ MSA — 같은 그림이면 그대로 · 고도가 100ft 단을 넘으면 다시
      const wasMsa = msaGridOn;
      msaGridOn = true;
      leafMap.setView([35.1, 129.05], 10, { animate: false });
      msaDraw(true);
      const m1g = _msaGroup;
      msaDraw();
      out.msaKept = !!m1g && _msaGroup === m1g;
      S.alt = (S.alt || 0) + 250; msaDraw();
      out.msaAlt = _msaGroup !== m1g;
      msaGridOn = wasMsa; msaDraw(true);

      // ⑦ MSA 타일 조각은 타일마다 한 번만 훑는다
      const tile = new Int16Array(256 * 256); tile[10 * 256 + 10] = 700;
      const a = _msaTileMax(tile, 0, 50, 0, 50);
      tile[20 * 256 + 20] = 900;                          // 바꿔도 기억한 값을 낸다(다시 훑지 않았다)
      out.msaPart = [a, _msaTileMax(tile, 0, 50, 0, 50), _msaTileMax(tile, 0, 30, 0, 30)];
    } finally {
      try { stopGPS(); } catch (e) { /* */ }
      geo.watchPosition = real.w; geo.clearWatch = real.c; geo.getCurrentPosition = real.g;
      uiConfirm = realConfirm; uiUndoToast = realUndo;
    }
    return out;
  });

  t.ok(r.fresh === false && r.stale === true && r.again === false && r.watchAdded === 1 && r.cleared && r.stillOn,
    `GPS 가 20초 넘게 조용하면 watch 를 다시 건다(한 번 — ${r.watchAdded}) · 곧바로 또 걸지 않는다`);
  t.eq(r.liveNoRearm, false, '위치가 오고 있으면 다시 걸지 않는다');
  t.ok(r.dragOnGps === false && r.dragOff === true, `GPS 를 쓰는 동안 내 항공기 아이콘은 끌리지 않는다(끄면 다시 끌 수 있다) (${r.dragOnGps} · ${r.dragOff})`);
  t.ok(r.keptOnCancel && r.offOnOk, '비행 중(30kt 이상) GPS 를 끄면 한 번 묻는다 — 취소하면 그대로');
  t.ok(r.groundNoAsk, '서 있으면 묻지 않고 바로 끈다');
  t.ok(/^MOB-\d{4}Z$/.test(r.mark.n1 || '') && r.mark.n2 === r.mark.n1 + '-2' && r.mark.cnt === 2 && r.mark.shown && /MOB-/.test(r.mark.msg),
    `MARK — 이름 묻지 않고 '표시' 폴더에 지도에 보이게 (${r.mark.n1} · ${r.mark.n2})`);
  t.eq(r.markUndo, 1, 'MARK 되돌리기는 마지막 표시만 지운다');
  t.ok(r.hzKept && r.hzSmallPan && r.hzNewData, `장애물 층 — 같은 자료 · 그린 넓이 안이면 그대로, 자료가 바뀌면 다시 (${r.hzKept} · ${r.hzSmallPan} · ${r.hzNewData})`);
  t.ok(r.msaKept && r.msaAlt, `MSA 격자 — 같은 그림이면 그대로, 고도 단이 바뀌면 다시 (${r.msaKept} · ${r.msaAlt})`);
  t.eq(r.msaPart.join(','), '700,700,900', 'MSA 타일 조각 최고 높이는 한 번만 훑어 기억한다(다른 조각은 새로 훑는다)');
}
