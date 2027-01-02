// 디자인 개선 — 토큰·글자·경보 띠·알림·상태 칩·축척·설명창·이름표·레이어 묶음·
//               CDU 홈·PLAN 시간·PFD 자세계·빈 화면·나눠 보기
export const name = '디자인 다듬기';

export async function run(page, t) {
  // 켜자마자 그린 첫 HOME 아래 줄에도 Help 가 있다(다른 화면에 다녀와야 생기던 일)
  const first = await page.evaluate(() => [...document.querySelectorAll('#footerNav .nav-btn')].map(b =>
    [...b.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim()).join(','));
  t.eq(first, '홈,설정,UBIKAIS,Help', '켜자마자 보이는 홈 아래 줄에 Help 가 있다');
  // ── 토큰 · 글자 ─────────────────────────────────────────────────
  const tok = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    return { accent: cs.getPropertyValue('--c-accent').trim(), alert: cs.getPropertyValue('--c-alert').trim(),
             tab: getComputedStyle(document.body).fontVariantNumeric };
  });
  t.ok(tok.accent === '#00e5ff' && tok.alert === '#ff5252', '색 토큰이 한 곳에 있다');
  t.eq(tok.tab, 'tabular-nums', '숫자는 자릿수 폭을 고정한다');
  // 지도 화면(확대 없음)의 글자는 11px 이상, 지도 기호 이름표는 10px 이상
  const fonts = await page.evaluate(async () => {
    setSolo('map'); toggleLayerGroup(true); toggleAwyLayer();
    await new Promise(r => setTimeout(r, 200));
    const bad = [];
    document.querySelectorAll('#map-lsk button, #awy-panel *, #inhib-menu *, #map-status *').forEach(el => {
      if (!el.getBoundingClientRect().width || !el.childNodes.length) return;
      const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
      if (!own) return;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 11) bad.push(`${el.tagName}.${el.className}:${fs}`);
    });
    toggleAwyLayer(); toggleLayerGroup(false);
    return bad;
  });
  t.eq(fonts.length, 0, `지도 버튼·하위 창 글자는 11px 이상 (${fonts.slice(0, 4).join(', ')})`);
  // INFO 창 — 휴대폰에서 처음부터 길게 열리고, 글씨는 묶음 이름과 같은 크기(14px)로 모두
  const vpI = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  const info = await page.evaluate(async () => {
    setSolo('map'); LY_SECS.forEach(([k]) => { _lySecOpen[k] = true; }); toggleAwyLayer();
    await new Promise(r => setTimeout(r, 300));
    const pn = document.getElementById('awy-panel'), grp = pn.querySelector('.aspc-grp');
    const sizes = new Set(); let n;
    const w = document.createTreeWalker(pn, NodeFilter.SHOW_TEXT);
    while ((n = w.nextNode())) { const el = n.parentElement;
      if (n.textContent.trim() && el.getBoundingClientRect().width && !el.closest('.lg-open')) sizes.add(getComputedStyle(el).fontSize); }
    const r = { size: pn.dataset.size, sizes: [...sizes], grp: getComputedStyle(grp).fontSize,
                over: [...pn.querySelectorAll('.aspc-grp, .aspc-item')].filter(e => e.scrollWidth > e.clientWidth + 1).length };
    toggleAwyLayer(); LY_SECS.forEach(([k]) => { _lySecOpen[k] = false; });
    return r;
  });
  await page.setViewportSize(vpI);
  t.eq(info.size, 'full', '휴대폰에서 INFO 창은 처음부터 길게 열린다');
  t.ok(info.grp === '14px' && info.sizes.join(',') === info.grp, `INFO 글씨는 모두 묶음 이름과 같은 크기 (${info.sizes.join(',')} · 묶음 ${info.grp})`);
  t.eq(info.over, 0, 'INFO 줄이 창 밖으로 넘치지 않는다');
  const cduFonts = await page.evaluate(async () => {
    setSolo('cdu'); switchMode('SETTINGS');
    await new Promise(r => setTimeout(r, 200));
    const scaler = document.getElementById('cdu-scaler');
    const sc = new DOMMatrix(getComputedStyle(scaler).transform).a;
    let min = 99;
    document.querySelectorAll('#mainContentArea *').forEach(el => {
      const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
      if (own && el.getBoundingClientRect().width) min = Math.min(min, parseFloat(getComputedStyle(el).fontSize) * sc);
    });
    return { min, sc };
  });
  t.ok(cduFonts.min >= 11, `CDU 화면 글자는 확대 후 11px 이상 (${cduFonts.min.toFixed(1)}px, ×${cduFonts.sc.toFixed(2)})`);

  // ── 경보 띠 — 한 자리, 위험한 것이 위 ───────────────────────────────
  const stack = await page.evaluate(async () => {
    setSolo('map');
    tawsCheck = () => false;     // 2초마다 도는 지형 판정이 시험 중에 띠를 걷지 않게
    const a = document.getElementById('aspc-alert'), v = document.getElementById('vnav-alert'), tr = document.getElementById('terrain-alert');
    v.className = 'pre'; v.textContent = 'VNAV — 강하 시작 10초 전';
    a.className = 'near'; a.textContent = 'P73 접근 2.0 NM';
    tr.classList.add('on');
    await new Promise(r => setTimeout(r, 50));
    const st = document.getElementById('alert-stack');
    const ys = ['terrain-alert', 'aspc-alert', 'vnav-alert'].map(id => document.getElementById(id).getBoundingClientRect());
    const colors = ['terrain-alert', 'aspc-alert', 'vnav-alert'].map(id => getComputedStyle(document.getElementById(id)).borderLeftColor);
    const toast = uiToast('겹치면 안 되는 알림');
    await new Promise(r => setTimeout(r, 50));
    const tb = toast.getBoundingClientRect(), sb = st.getBoundingClientRect();
    // 셋이 뜨면 가장 위험한 둘만 보이고 '+1' — 누르면 모두(13-polish.js)
    const vis1 = ['terrain-alert', 'aspc-alert', 'vnav-alert'].map(id => document.getElementById(id).getBoundingClientRect().height > 0);
    const more = document.getElementById('alert-more');
    const moreTxt = more.textContent, moreOn = more.classList.contains('on');
    more.click();
    await new Promise(r => setTimeout(r, 50));
    const ys2 = ['terrain-alert', 'aspc-alert', 'vnav-alert'].map(id => Math.round(document.getElementById(id).getBoundingClientRect().top));
    const r = { inStack: [...st.children].map(c => c.id), ys: ys2, xs: ys.map(q => Math.round(q.left + q.width / 2)),
                colors, toastTop: Math.round(tb.top), stackBottom: Math.round(sb.bottom), vis1, moreTxt, moreOn,
                icon: getComputedStyle(tr, '::before').content };
    tr.classList.remove('on'); a.className = ''; v.className = ''; toast.remove();
    await new Promise(r => setTimeout(r, 50));
    r.moreAfter = more.classList.contains('on');
    return r;
  });
  t.ok(['terrain-alert', 'aspc-alert', 'dr-alert', 'vnav-alert'].every(id => stack.inStack.includes(id)), '지형·공역·DR·VNAV 경보가 한 띠에 모였다');
  t.ok(stack.vis1[0] && stack.vis1[1] && !stack.vis1[2] && stack.moreOn && /\+1/.test(stack.moreTxt),
    `셋이면 가장 위험한 둘만 보이고 나머지는 '+1' (${stack.moreTxt})`);
  t.ok(stack.ys[0] < stack.ys[1] && stack.ys[1] < stack.ys[2], `펼치면 위험한 것부터 위로 (지형 ${stack.ys[0]} < 공역 ${stack.ys[1]} < VNAV ${stack.ys[2]})`);
  t.ok(!stack.moreAfter, '경보가 걷히면 +n 도 사라진다');
  t.ok(Math.abs(stack.xs[0] - stack.xs[1]) < 2, '모두 같은 가운데 줄에 선다');
  t.ok(stack.colors[0] === 'rgb(255, 82, 82)' && stack.colors[1] === 'rgb(255, 171, 64)' && stack.colors[2] === 'rgb(0, 229, 255)',
    `색은 위험도로만: 빨강 > 주황 > 청록 (${stack.colors.join(' · ')})`);
  // 앞머리에는 단계 이름표(경고 · 주의 · 안내) — 색만으로 가르지 않는다(15-mapui · 13-polish)
  t.ok(/경고/.test(stack.icon), `단계를 이름표로도 가른다 (${stack.icon})`);
  t.ok(stack.toastTop >= stack.stackBottom, `알림은 경보 띠 아래에 뜬다 (알림 ${stack.toastTop} ≥ 띠 ${stack.stackBottom})`);
  // DR — GPS 가 끊기면 띠에 뜬다
  const dr = await page.evaluate(() => {
    drActive = true; lastGpsMs = Date.now() - 75000; _drAlertTick();
    const a = document.getElementById('dr-alert'); const r1 = { cls: a.className, txt: a.textContent };
    drActive = false; drLost = true; _drAlertTick(); const r2 = { cls: a.className, txt: a.textContent };
    drLost = false; lastGpsMs = 0; _drAlertTick();
    return { r1, r2, after: a.className };
  });
  t.ok(dr.r1.cls === 'dr' && /GPS 두절 · 추측항법 1:1\d/.test(dr.r1.txt), `GPS 두절 → 주황 띠 (${dr.r1.txt})`);
  t.ok(dr.r2.cls === 'lost' && dr.after === '', '위치 상실 → 빨간 띠, 돌아오면 걷힌다');
  // 지도 화면의 1초 일 하나 — GPS 상태를 한 번 셈해 차례로 · 지도가 안 보이면 그리기는 쉰다(DR 경보는 늘)
  const mt = await page.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const names = appJobs().map(j => j.name);
    const gone = ['drAlert', 'uxGps', 'uxRail', 'databar', 'dock', 'railIcons'].filter(n => names.includes(n));
    let ticks = 0, gs = []; const fn = g => { ticks++; gs.push(g.st); }; appOn('map:tick', fn);
    navGo('map'); ticks = 0; mapTick(); const onMap = ticks;
    navGo('pfd'); await wait(50); ticks = 0;
    drActive = true; lastGpsMs = Date.now() - 20000; mapTick();
    const offMap = ticks, drOff = document.getElementById('dr-alert').className;
    drActive = false; lastGpsMs = 0;
    ticks = 0; navGo('map'); await wait(50); const back = ticks;
    appOff('map:tick', fn);
    // 경보 띠 자리 — 칩 줄이 커지면(두 줄) 매초 재지 않아도 그 아래로
    const st = document.getElementById('map-status'), al = document.getElementById('alert-stack');
    const t0 = al.style.top;
    st.style.height = '90px'; await wait(120);
    const t1 = al.style.top; st.style.height = ''; await wait(120);
    return { gone, onMap, offMap, drOff, back, st: gs[0], t0, t1, t2: al.style.top, job: appJobs().find(j => j.name === 'alertStack').ms };
  });
  t.ok(!mt.gone.length && mt.onMap === 1 && /^(off|search|stale|ok|dr|lost)$/.test(mt.st), `지도 화면의 1초 일은 하나 (남은 것: ${mt.gone.join(',') || '없음'})`);
  t.ok(mt.offMap === 0 && mt.drOff === 'dr' && mt.back >= 1, '지도가 안 보이면 그리기는 쉬고(DR 경보는 고친다) · 돌아오면 곧장 그린다');
  t.ok(parseInt(mt.t1) > parseInt(mt.t0) && mt.t2 === mt.t0, `칩 줄 크기가 바뀌면 경보 띠 자리를 다시 잰다 (${mt.t0} → ${mt.t1} → ${mt.t2})`);
  t.eq(mt.job, 5000, '경보 띠는 지켜보기로 고치고 주기 확인은 5초 안전망');

  // ── 알림 위로 · 되돌리기 ─────────────────────────────────────────
  const toastPos = await page.evaluate(async () => {
    const t1 = uiToast('위쪽'); await new Promise(r => setTimeout(r, 30));
    const r = t1.getBoundingClientRect(); t1.remove();
    return { top: r.top, h: innerHeight };
  });
  t.ok(toastPos.top < toastPos.h * 0.3, `알림은 화면 위쪽에 뜬다 (${Math.round(toastPos.top)}px) — 아래 버튼 줄을 가리지 않게`);
  const undo = await page.evaluate(async () => {
    setSolo('plan'); clearFP();
    pushWP({ ident: 'AAA', lat: 37.5, lon: 127.0 }); pushWP({ ident: 'BBB', lat: 37.6, lon: 127.1 });
    fpGo('LIST');
    document.querySelector('#fp-footer-nav [data-act="fpClearUndo"]').click();
    await new Promise(r => setTimeout(r, 50));
    const cleared = S.wps.length, dlg = !!document.querySelector('.ui-dlg-back');
    const btn = [...document.querySelectorAll('.ui-toast .ui-toast-act')].pop();
    btn.click();
    await new Promise(r => setTimeout(r, 50));
    return { cleared, dlg, back: S.wps.map(w => w.ident).join() };
  });
  t.ok(undo.cleared === 0 && !undo.dlg, 'PLAN Clr 는 확인 창 없이 지운다');
  t.eq(undo.back, 'AAA,BBB', '되돌리기를 누르면 계획이 돌아온다');

  // ── 상태 칩 · 축척 · 북쪽 ─────────────────────────────────────────
  const chips = await page.evaluate(() => {
    setSolo('map');
    const keep = { g: gpsMode, l: lastGpsMs, a: _gpsLastAcc };
    gpsMode = false; const off = mapStatusHtml();
    gpsMode = true; lastGpsMs = Date.now(); _gpsLastAcc = 7.6; const on = mapStatusHtml();
    _gpsLastAcc = 80; const poor = mapStatusHtml();
    lastGpsMs = Date.now() - 20000; const lost = mapStatusHtml();
    gpsMode = keep.g; lastGpsMs = keep.l; _gpsLastAcc = keep.a;
    _mapStatusTick();
    return { off, on, poor, lost, el: document.getElementById('map-status').innerText };
  });
  t.ok(/GPS 꺼짐/.test(chips.off) && /±8m/.test(chips.on) && /class="st-chip ok"/.test(chips.on), 'GPS 칩: 꺼짐 · 정확도(±m, 좋으면 초록)');
  t.ok(/st-chip warn/.test(chips.poor) && /두절/.test(chips.lost), 'GPS 칩: 정확도가 나쁘거나 끊기면 주황');
  const sc = await page.evaluate(async () => {
    leafMap.setView([37.5, 127.0], 10, { animate: false }); await new Promise(r => setTimeout(r, 150));
    const a = mapScaleBar();
    const m = leafMap.distance(leafMap.containerPointToLatLng([100, 200]), leafMap.containerPointToLatLng([200, 200])) / 100;
    leafMap.setView([37.5, 127.0], 7, { animate: false }); await new Promise(r => setTimeout(r, 150));
    const b = mapScaleBar();
    return { a, b, m, txt: document.querySelector('#map-scale .sc-lbl').textContent };
  });
  t.ok(sc.a.px <= 96 && sc.a.px > 30, `축척 막대 길이 (${sc.a.px}px = ${sc.a.label})`);
  t.ok(Math.abs(parseFloat(sc.a.label) * 1852 / sc.m - sc.a.px) < 2, '막대 길이가 실제 거리와 맞다');
  t.ok(parseFloat(sc.b.label) > parseFloat(sc.a.label) && sc.txt === sc.b.label, `줌을 빼면 큰 단위로 바뀐다 (${sc.a.label} → ${sc.b.label})`);
  const north = await page.evaluate(async () => {
    const off = getComputedStyle(document.getElementById('map-north')).display;
    S.hdg = 90; toggleMapOrient(); updateAcOnMap();
    await new Promise(r => setTimeout(r, 450));
    const on = getComputedStyle(document.getElementById('map-north')).display;
    const rot = document.querySelector('#map-north .nr-rose').style.transform;
    // HDG↑ 에서 설명창도 바로 선다
    leafMap.openPopup('<div>시험</div>', leafMap.getCenter());
    await new Promise(r => setTimeout(r, 450));
    const pw = document.querySelector('#map .leaflet-popup-content-wrapper').style.transform;
    leafMap.closePopup();
    toggleMapOrient(); S.hdg = 0; updateAcOnMap();
    return { off, on, rot, pw, deg: mapRotationDeg() };
  });
  t.ok(north.off === 'none' && north.on === 'block', '북쪽 화살표는 HDG↑ 일 때만 보인다');
  t.ok(/rotate\(-90/.test(north.rot), `기수 090° 면 북쪽은 왼쪽을 가리킨다 (${north.rot})`);
  t.ok(/rotate\(90/.test(north.pw), `HDG↑ 에서 설명창은 거꾸로 돌려 바로 세운다 (${north.pw})`);

  // ── 설명창 — 어두운 바탕, 버튼 줄을 비켜 연다 ────────────────────────
  const pop = await page.evaluate(async () => {
    leafMap.setView([37.5, 127.0], 9, { animate: false });
    leafMap.openPopup(_mapSymPopup({ title: 'X', color: '#00788a', name: 'X', lat: 37.5, lon: 127.0 }), [37.5, 127.0]);
    await new Promise(r => setTimeout(r, 300));
    const w = document.querySelector('.leaflet-popup-content-wrapper');
    const title = document.querySelector('.leaflet-popup-content [style*="color:#00788a"]');
    const r = { bg: getComputedStyle(w).backgroundColor, title: getComputedStyle(title).color,
                pad: L.Popup.prototype.options.autoPanPaddingTopLeft };
    leafMap.closePopup();
    return r;
  });
  t.eq(pop.bg, 'rgb(17, 26, 34)', '설명창 바탕이 어둡다(밤에 눈부시지 않게)');
  t.eq(pop.title, 'rgb(111, 216, 255)', '흰 바탕용 어두운 글자색은 밝게 바꿔 읽는다');
  t.ok(pop.pad && pop.pad.x >= 80, '설명창은 왼쪽 버튼 줄 폭만큼 비켜 연다');

  // ── 이름표 겹침 숨기기 ───────────────────────────────────────────
  const dc = await page.evaluate(async () => {
    if (!ndbLayerOn) ndbToggle(true);
    // NDB 이름표는 줌 10 부터 붙는다(12-layers NDB_LBL_Z)
    leafMap.setView([37.45, 126.85], 10, { animate: false });
    await new Promise(r => setTimeout(r, 400));
    const r = mapDeclutter();
    const W = document.getElementById('map-wrap').getBoundingClientRect();
    const vis = [...document.querySelectorAll('#map .ndb-lbl')].filter(e => e.style.visibility !== 'hidden').map(e => e.getBoundingClientRect())
      .filter(r => r.right > W.left && r.left < W.right && r.bottom > W.top && r.top < W.bottom);   // 화면 안에 있는 것만
    let overlap = 0;
    for (let i = 0; i < vis.length; i++) for (let j = i + 1; j < vis.length; j++) {
      const a = vis[i], b = vis[j];
      if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) overlap++;
    }
    leafMap.setView([37.45, 126.85], 13, { animate: false });
    await new Promise(r => setTimeout(r, 400));
    const near = mapDeclutter();
    return { r, overlap, near };
  });
  t.ok(dc.r.hidden > 0 && dc.overlap === 0, `줌을 빼면 겹치는 이름표를 숨긴다 (보임 ${dc.r.shown} · 숨김 ${dc.r.hidden}, 겹침 ${dc.overlap})`);
  t.ok(dc.near.hidden < dc.r.hidden, `확대하면 다시 나온다 (숨김 ${dc.r.hidden} → ${dc.near.hidden})`);

  // ── 버튼 줄 '레이어' + 자주 쓰는 셋 · 레이어 창 일곱 묶음(2026-12) ─────────────
  const ly = await page.evaluate(async () => {
    setSolo('map');
    const vis = id => { const x = document.getElementById(id); return !!(x && x.getBoundingClientRect().width); };
    const rail = { awy: vis('awy-btn'), wind: vis('wind-btn'), obst: vis('ds-obst-btn'), taws: vis('taws-btn'),
                   lowwx: vis('lowwx-btn'), notam: vis('notam-btn'), lyrBtn: !!document.getElementById('lyr-btn'),
                   label: document.getElementById('awy-btn').textContent.trim() };
    const keep = Object.assign({}, _lySecOpen);
    LY_SECS.forEach(([k]) => { _lySecOpen[k] = false; });
    toggleAwyLayer();
    await new Promise(r => setTimeout(r, 50));
    const p = document.getElementById('awy-panel');
    const heads = () => [...p.querySelectorAll('.ly-sec')].map(h => h.textContent.replace(/\s+/g, ' ').replace(/\d+$/, '').trim());
    const h0 = heads(), items0 = p.querySelectorAll('#awy-body > .aspc-item').length;
    // 머리를 누르면 펴진다 — 항로 · 무선시설 묶음에 VOR 줄, 켜면 머리 수가 하나 는다
    p.querySelector('.ly-sec[data-sec="nav"]').click();
    const navOpen = !!p.querySelector('[data-onchange="toggleAwyCat(\'vor\')"]');
    const num = () => +((p.querySelector('.ly-sec[data-sec="nav"] .ly-n') || {}).textContent || 0);
    const n0 = num();
    awyCat.vor = !awyCat.vor; _awyUpdateBtn(); _awyRenderPanel();
    const n1 = num();
    awyCat.vor = !awyCat.vor; _awyUpdateBtn(); _drawAwyLayer(); _awyRenderPanel();
    toggleAwyLayer();
    Object.keys(_lySecOpen).forEach(k => delete _lySecOpen[k]); Object.assign(_lySecOpen, keep);
    return { rail, h0, items0, navOpen, n0, n1 };
  });
  t.ok(ly.rail.awy && ly.rail.wind && /레이어/.test(ly.rail.label),
    `줄에 '레이어'와 자주 쓰는 바람 · NOTAM 이 늘 보인다 (${JSON.stringify(ly.rail)})`);
  t.ok(!ly.rail.obst && !ly.rail.taws, '장애물 · TAWS 는 줄에서 빼고 레이어 창 지형 묶음에서 켠다');
  t.ok(!ly.rail.lowwx && ly.rail.notam && !ly.rail.lyrBtn, '저고도는 레이어 창으로 옮겨 줄에서 빼고, NOTAM 은 줄에 둔다');
  t.eq(ly.h0.map(h => h.replace(/^[▶▼]\s*/, '')).join(' / '), '지도 / 기상 / 지형 · 장애물 / 공역 · NOTAM / 비행장 · 착륙장 / 항로 · 무선시설 / 교통 · 참고',
    '레이어 창은 일곱 묶음');
  t.eq(ly.items0, 0, '처음에는 묶음이 접혀 머리만 보인다');
  t.ok(ly.navOpen && ly.n1 === ly.n0 + (ly.n1 > ly.n0 ? 1 : -1) && Math.abs(ly.n1 - ly.n0) === 1, `머리를 누르면 펴지고, 켜면 머리의 수가 바뀐다 (${ly.n0} → ${ly.n1})`);

  // ── CDU 홈 ─────────────────────────────────────────────────────
  const home = await page.evaluate(() => {
    setSolo('cdu'); switchMode('HOME');
    const secs = document.querySelectorAll('#mainContentArea .home-sec-h').length;
    const labels = [...document.querySelectorAll('#mainContentArea .icon-label')].map(e => e.innerText.replace(/\s+/g, ''));
    const icons = [...document.querySelectorAll('#mainContentArea .icon-box > svg')];   // 바깥 링크 표시(.home-ext 안의 작은 아이콘)는 빼고
    const ext = document.querySelectorAll('#mainContentArea a.home-icon-wrapper .home-ext').length;
    const ids = [...document.querySelectorAll('#mainContentArea [data-home]')].map(e => e.dataset.home);
    return { secs, labels, ids, n: icons.length, line: icons.every(s => s.getAttribute('stroke') === 'currentColor'),
             ext, a: document.querySelectorAll('#mainContentArea a.home-icon-wrapper').length };
  });
  t.eq(home.secs, 0, '묶음 제목 글자는 없다(아이콘 색으로 묶음을 가른다)');
  t.eq(home.ids.join(','), 'fpl,proc,sys,emerg,map,navradio,vnav,afld,charts,nrst,weather,directTo,metar,notam,cctv,util,team',
    '순서는 비행 준비 · 비상 · 항법 · 기상 · 도구 그대로 · 맨 아래 넓은 띠는 위치 공유');
  t.ok(!['skyvector', 'tide', 'eravail', 'wildfire', 'serv'].some(id => home.ids.includes(id)), '도구 묶음은 도구 하나만 — 바깥 링크 바로가기(SkyVector · 조석 · 응급실 · 산불 · 서비스)는 뺐다');
  t.eq(home.n, 16, '키 16개');
  t.ok(home.line, '아이콘은 모두 같은 선 그림(묶음 색 하나)');
  t.ok(['비행계획', 'NAV무선', '지도', '차트', '도구'].every(l => home.labels.includes(l)) && !home.labels.includes('성능') &&
       !home.labels.some(l => /Flight|Tide|Wildfire|Checklist|Utilities/.test(l)), '이름은 한국어(항공 약어만 영어)');
  t.ok(home.ext === home.a && home.a === 2, '바깥 사이트로 나가는 2개(Windy · 저고도 날씨)는 ↗ 로 표시 — METAR · NOTAM 은 앱 안 브리핑을 먼저 연다');
  // CDU 키 — 폭은 같고 세로는 남는 높이만큼(정사각형~폭의 1.8배) · 도톰한 입체(윗면 그러데이션 · 아랫단 그림자) · 한 줄 네 칸 · 이름이 넘치지 않는다
  const card = await page.evaluate(() => {
    const ws = [...document.querySelectorAll('#mainContentArea .home-icon-wrapper')];
    const cs = getComputedStyle(ws[0]);
    const tops = new Map(); ws.forEach(w => { const k = Math.round(w.getBoundingClientRect().top); tops.set(k, (tops.get(k) || 0) + 1); });
    const over = ws.filter(w => { const r = w.getBoundingClientRect(), l = w.querySelector('.icon-label').getBoundingClientRect();
      return w.scrollHeight > w.clientHeight + 1 || w.scrollWidth > w.clientWidth + 1 || l.left < r.left - 0.5 || l.right > r.right + 0.5; }).map(w => w.dataset.home);
    const inside = ws.every(w => { const r = w.getBoundingClientRect(), l = w.querySelector('.icon-label').getBoundingClientRect();
      return l.top >= r.top && l.bottom <= r.bottom + 0.5; });
    const w0 = ws[0].getBoundingClientRect().width;
    const square = ws.every(w => { const r = w.getBoundingClientRect(); return Math.abs(r.width - w0) < 1 && r.height >= r.width - 1 && r.height <= r.width * 1.8 + 1; });
    return { bw: parseFloat(cs.borderTopWidth), rows: [...tops.values()], over, inside, square,
             grad: /linear-gradient/.test(cs.backgroundImage), shadow: (cs.boxShadow.match(/inset/g) || []).length >= 2 && /\b4px 0px/.test(cs.boxShadow) };
  });
  t.ok(card.bw >= 1 && card.inside, '키 안에 아이콘과 이름이 함께 있다');
  // 키 이름 글씨 = 아래 띠 '위치 공유' 글씨(크기 · 굵기 · 글꼴)
  const lblFont = await page.evaluate(() => {
    const f = el => { const c = getComputedStyle(el); return { size: c.fontSize, weight: c.fontWeight, family: c.fontFamily }; };
    const labels = [...document.querySelectorAll('#mainContentArea .icon-label')].map(f), hw = document.querySelector('#mainContentArea .home-wide .hw-t');
    return { labels, hw: hw ? f(hw) : null };
  });
  t.ok(lblFont.hw && lblFont.labels.every(l => l.size === lblFont.hw.size && l.weight === lblFont.hw.weight && l.family === lblFont.hw.family),
    `키 이름 글씨가 '위치 공유'와 같다 (${lblFont.labels[0] && lblFont.labels[0].size} · ${lblFont.hw && lblFont.hw.size})`);
  t.eq(card.over.join(','), '', '키 이름이 키 밖으로 넘치지 않는다');
  // 아래 줄(홈 · 설정 · UBIKAIS · Help) 글씨도 키 이름과 같고, 가장 좁은 화면에서도 단추 안에 든다
  const foot = [];
  const vpF = page.viewportSize();
  for (const [w, h] of [[320, 640], [360, 740], [1400, 900]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(150);
    foot.push(await page.evaluate(() => {
      switchMode('HOME');
      const lab = getComputedStyle(document.querySelector('#mainContentArea .icon-label'));
      const bs = [...document.querySelectorAll('#footerNav .nav-btn')];
      const names = bs.map(b => [...b.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim());
      const same = bs.every(b => { const c = getComputedStyle(b); return c.fontSize === lab.fontSize && c.fontWeight === lab.fontWeight && c.fontFamily === lab.fontFamily; });
      const over = bs.filter(b => { const tn = [...b.childNodes].find(n => n.nodeType === 3 && n.textContent.trim());
        const rg = document.createRange(); rg.selectNodeContents(tn); const t = rg.getBoundingClientRect(), r = b.getBoundingClientRect();
        return t.left < r.left || t.right > r.right || t.bottom > r.bottom + 0.5; }).map(b => b.textContent.trim());
      return { names, same, over };
    }));
  }
  await page.setViewportSize(vpF);
  t.eq(foot[0].names.join(','), '홈,설정,UBIKAIS,Help', `아래 줄은 홈 · 설정 · UBIKAIS · Help (${foot[0].names.join(',')})`);
  t.ok(foot.every(f => f.same), '아래 줄 글씨가 키 이름과 같다(크기 · 굵기 · 글꼴)');
  t.eq(foot.map(f => f.over.join('/')).join(''), '', '아래 줄 글씨가 단추 밖으로 넘치지 않는다(320 · 360 · 1400px)');
  t.ok(card.square, '키는 폭이 같고, 세로는 정사각형부터 남는 높이만큼 폭의 1.8배까지(화면 끝까지)');
  t.ok(card.grad && card.shadow, '입체감 — 윗면 그러데이션 · 윗모서리 빛 · 아랫단 그림자');
  t.eq(card.rows.join(','), '4,4,4,4', '네 칸 × 네 줄');
  // 스크롤 없이 한 화면에 — 폰 · 작은 폰 · 태블릿 세로/가로 · PC
  const fit = [];
  const vp0 = page.viewportSize();
  for (const [w, h] of [[360, 640], [390, 844], [768, 1024], [1024, 768], [1400, 900]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(150);
    fit.push(await page.evaluate(([w, h]) => {
      setSolo('cdu'); switchMode('HOME');
      const m = document.getElementById('mainContentArea'), mr = m.getBoundingClientRect();
      const ws = [...m.querySelectorAll('.home-icon-wrapper')];
      const bar = m.querySelector('.home-wide[data-home="team"]'), br = bar && bar.getBoundingClientRect(), last = ws[ws.length - 1].getBoundingClientRect();
      const barOk = !!bar && br.top >= last.bottom - 0.5 && Math.abs(br.left - ws[0].getBoundingClientRect().left) < 1 && Math.abs(br.right - ws[3].getBoundingClientRect().right) < 1;
      const out = [...ws, bar].filter(b => { const r = b.getBoundingClientRect(); return r.bottom > mr.bottom + 0.5 || r.top < mr.top - 0.5 || r.left < mr.left - 0.5 || r.right > mr.right + 0.5; }).length;
      const emerg = m.querySelector('[data-home="emerg"]').getBoundingClientRect(), fpl = m.querySelector('[data-home="fpl"]').getBoundingClientRect();
      const s = cduFrameRect('cdu-wrap').scale, bw = ws[0].getBoundingClientRect().width / s, bh = ws[0].getBoundingClientRect().height / s;
      return { vp: `${w}x${h}`, scroll: m.scrollHeight > m.clientHeight + 1, out, bw: Math.round(bw), bh: Math.round(bh), barOk, barH: Math.round(br.height / s),
               emergTop: Math.abs(emerg.top - fpl.top) < 1 };
    }, [w, h]));
  }
  await page.setViewportSize(vp0);
  await page.waitForTimeout(150);
  t.ok(fit.every(f => !f.scroll && !f.out), `CDU 홈은 스크롤 없이 한 화면에 다 보인다 (${fit.map(f => f.vp + (f.scroll || f.out ? '✗' : '')).join(' · ')})`);
  t.ok(fit.every(f => f.bw >= 56 && f.bw <= 120 && f.bh >= f.bw - 1 && f.bh <= f.bw * 1.8 + 1), `키 폭은 화면에 맞춰 56~120 · 세로는 폭~1.8배 (${fit.map(f => f.bw + '×' + f.bh).join(' · ')})`);
  t.ok(fit.every(f => f.emergTop), '비상 위치보고는 비행 준비 옆 첫 줄에');
  t.ok(fit.every(f => f.barOk && f.barH >= 44), `위치 공유 띠는 키 판 바로 아래 한 줄 전체(높이 ${fit.map(f => f.barH).join(' · ')})`);
  t.eq(card.over.length, 0, `이름이 키 밖으로 넘치지 않는다 (${card.over.join(',')})`);
  const homeAct = await page.evaluate(async () => {
    document.querySelector('#mainContentArea [data-home="sys"]').click();
    await new Promise(r => setTimeout(r, 100));
    return document.getElementById('modeTitle').innerText;
  });
  t.eq(homeAct, '포인트 · 트랙', '묶음 안 바로가기도 그대로 열린다');

  // ── PLAN 구간 시간 · 요약 ─────────────────────────────────────────
  const plan = await page.evaluate(async () => {
    localStorage.setItem('fplPlanKt', '120');
    gpsMode = false; S.running = false;
    S.lat = 37.0; S.lon = 127.0;
    clearFP();
    pushWP({ ident: 'P0', lat: 37.0, lon: 127.0 }); pushWP({ ident: 'P1', lat: 37.5, lon: 127.0 }); pushWP({ ident: 'P2', lat: 38.0, lon: 127.0 });
    selectWP(0); setSolo('plan'); fpGo('LIST');
    await new Promise(r => setTimeout(r, 100));
    const LT = fpLegTimes();
    const rows = [...document.querySelectorAll('#fp-content-area .fp-wp-sub')].map(e => e.innerText.replace(/\s+/g, ' '));
    const sum = document.querySelector('#fp-content-area .fp-sum').innerText.replace(/\s+/g, ' ');
    return { LT, rows, sum };
  });
  t.ok(Math.abs(plan.LT.totalNm - 60) < 0.2 && Math.abs(plan.LT.totalMin - 30) < 0.2, `총거리·총시간 (60NM · 120kt → ${plan.LT.totalMin.toFixed(1)}분)`);
  t.ok(/구간 00\d° 30\.0NM · 15분/.test(plan.rows[1]) && /ETA \d\d:\d\d/.test(plan.rows[1]), `구간 코스·거리·시간 · 도착 예정 (${plan.rows[1]})`);
  t.ok(/60\.0 총 NM/.test(plan.sum) && /30분 총 시간/.test(plan.sum) && /120kt 계획 TAS/.test(plan.sum), `요약 줄 (${plan.sum})`);
  const passed = await page.evaluate(() => { selectWP(2); fpGo('LIST'); return document.querySelector('#fp-content-area .fp-wp-row').className; });
  t.ok(/passed-wp/.test(passed), '지난 지점은 흐리게 "통과"');
  await page.evaluate(() => { clearFP(); localStorage.removeItem('fplPlanKt'); });
  const empty = await page.evaluate(() => { fpGo('LIST'); return document.getElementById('fp-content-area').innerText; });
  t.ok(/비행계획이 비어 있습니다/.test(empty) && /지도를 1초 길게 눌러/.test(empty), '빈 PLAN 은 할 일을 말로 알려 준다');

  // ── PFD — AHRS 꺼진 GPS 비행이면 자세계를 줄인다 ─────────────────────
  const pfd = await page.evaluate(async () => {
    setSolo('pfd'); await new Promise(r => setTimeout(r, 200));
    const keep = { g: gpsMode, a: ahrsOn };
    // 자세계와 나침반 사이 경계선(y)을 찾아 비교한다 — drawHSI 의 y 인자를 엿본다
    const spy = () => { let y = null; const o = drawHSI; drawHSI = function (x, yy) { y = yy; return o.apply(this, arguments); }; drawPFD(); drawHSI = o; return y; };
    gpsMode = false; ahrsOn = false; const sim = spy();
    gpsMode = true; ahrsOn = true; const withAhrs = spy();
    gpsMode = true; ahrsOn = false; const noAtt = spy();
    gpsMode = keep.g; ahrsOn = keep.a; drawPFD();
    return { sim, withAhrs, noAtt };
  });
  t.ok(pfd.noAtt < pfd.withAhrs - 30, `AHRS 가 꺼진 GPS 비행이면 자세계가 줄고 나침반이 커진다 (경계 ${pfd.withAhrs} → ${pfd.noAtt}px)`);
  t.eq(pfd.sim, pfd.withAhrs, '자세 정보가 있으면 종전 배치 그대로');

  // ── 빈 화면 안내 ────────────────────────────────────────────────
  const emp = await page.evaluate(() => {
    localStorage.setItem('tpFolders', '[]'); setSolo('cdu'); switchMode('TRACKPOINT'); tpSetTab('POINT');
    return document.getElementById('mainContentArea').innerText;
  });
  t.ok(/포인트 폴더가 없습니다/.test(emp) && /새 폴더/.test(emp), '빈 폴더 목록도 할 일을 안내한다');

  // ── 나눠 보기(가로 태블릿) ────────────────────────────────────────
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.waitForTimeout(300);
  const sp = await page.evaluate(async () => {
    navGo('map');
    const btnVis = getComputedStyle(document.getElementById('phone-split-btn')).display !== 'none';
    document.getElementById('phone-split-btn').click();
    navGo('plan');
    await new Promise(r => setTimeout(r, 300));
    const R = id => document.getElementById(id).getBoundingClientRect();
    const m = R('map-wrap'), f = R('fp-wrap');
    const act = [...document.querySelectorAll('#phone-bar [data-nav].active')].map(b => b.dataset.nav).sort().join(',');
    navGo('pfd');
    await new Promise(r => setTimeout(r, 200));
    const p = R('pfd-wrap'), f2 = R('fp-wrap');
    return { btnVis, m: [Math.round(m.left), Math.round(m.width)], f: [Math.round(f.left), Math.round(f.width)], act,
             mapHidden: document.getElementById('map-wrap').classList.contains('page-hidden'), p: Math.round(p.width), f2: Math.round(f2.width) };
  });
  t.ok(sp.btnVis, '넓은 가로 화면에서는 나눠 보기 단추가 보인다');
  t.ok(sp.m[1] > 600 && sp.f[0] >= sp.m[0] + sp.m[1] - 2 && sp.f[1] > 350, `지도(왼쪽 ${sp.m[1]}px)와 PLAN(오른쪽 ${sp.f[1]}px)이 나란히`);
  t.eq(sp.act, 'cdu,map', '탭에는 두 창이 모두 켜져 보인다(PLAN 은 CDU 탭으로)');
  t.ok(sp.mapHidden && sp.p > 600 && sp.f2 > 350, 'PFD 를 고르면 왼쪽 칸만 PFD 로 바뀐다(오른쪽 PLAN 은 그대로)');
  // PFD + 지도 조합(설정 → 화면) — 왼쪽 PFD 고정, 오른쪽에 지도 · CDU · PLAN
  const sp2 = await page.evaluate(async () => {
    SET_TOGGLES.splitpfd(); navGo('map');
    await new Promise(r => setTimeout(r, 300));
    const R = id => document.getElementById(id).getBoundingClientRect();
    const p = R('pfd-wrap'), m = R('map-wrap');
    const r = { p: [Math.round(p.left), Math.round(p.width)], m: [Math.round(m.left), Math.round(m.width)], cls: document.body.classList.contains('split-pfd'),
                mapR: document.getElementById('map-wrap').parentElement.id, shown: mapShown(), combo: appStore.str('splitCombo'),
                act: [...document.querySelectorAll('#phone-bar [data-nav].active')].map(b => b.dataset.nav).sort().join(',') };
    navGo('cdu'); await new Promise(r => setTimeout(r, 200));
    r.cduPfd = !document.getElementById('pfd-wrap').classList.contains('page-hidden') && document.getElementById('map-wrap').classList.contains('page-hidden') &&
               !document.getElementById('cdu-wrap').classList.contains('page-hidden');
    SET_TOGGLES.splitpfd(); navGo('map'); await new Promise(r => setTimeout(r, 200));
    r.back = document.getElementById('map-wrap').parentElement.id === 'left-panel' && !document.body.classList.contains('split-pfd') && appStore.str('splitCombo') === 'std';
    return r;
  });
  t.ok(sp2.cls && sp2.mapR === 'right-panel' && sp2.p[1] > 350 && sp2.m[0] >= sp2.p[0] + sp2.p[1] - 2 && sp2.m[1] > 500 && sp2.shown && sp2.act === 'map,pfd' && sp2.combo === 'pfd',
    `PFD + 지도 — PFD(왼쪽 ${sp2.p[1]}px) · 지도(오른쪽 ${sp2.m[1]}px)가 나란히 (${sp2.act})`);
  t.ok(sp2.cduPfd && sp2.back, 'PFD + 지도 조합에서 CDU 를 고르면 오른쪽만 바뀌고, 끄면 종전 조합으로');
  // 지도 + PFD 조합 — 왼쪽 지도 고정, 오른쪽에 PFD · CDU · PLAN
  const sp3 = await page.evaluate(async () => {
    SET_TOGGLES.splitmap(); navGo('pfd');
    await new Promise(r => setTimeout(r, 300));
    const R = id => document.getElementById(id).getBoundingClientRect();
    const p = R('pfd-wrap'), m = R('map-wrap'), cv = document.querySelector('#pfd-wrap canvas');
    const r = { p: [Math.round(p.left), Math.round(p.width)], m: [Math.round(m.left), Math.round(m.width)], cls: document.body.classList.contains('split-mappfd'),
                pfdR: document.getElementById('pfd-wrap').parentElement.id, shown: mapShown(), combo: appStore.str('splitCombo'), cvW: cv ? Math.round(cv.getBoundingClientRect().width) : 0,
                act: [...document.querySelectorAll('#phone-bar [data-nav].active')].map(b => b.dataset.nav).sort().join(',') };
    navGo('cdu'); await new Promise(r => setTimeout(r, 200));
    r.cduMap = !document.getElementById('map-wrap').classList.contains('page-hidden') && document.getElementById('pfd-wrap').classList.contains('page-hidden') &&
               !document.getElementById('cdu-wrap').classList.contains('page-hidden');
    SET_TOGGLES.splitpfd(); r.excl = splitCombo === 'pfd';
    splitComboSet('std'); navGo('map'); await new Promise(r => setTimeout(r, 200));
    r.back = document.getElementById('pfd-wrap').parentElement.id === 'left-panel' && !document.body.classList.contains('split-mappfd');
    return r;
  });
  t.ok(sp3.cls && sp3.pfdR === 'right-panel' && sp3.m[0] < sp3.p[0] && sp3.p[0] >= sp3.m[0] + sp3.m[1] - 2 && sp3.p[1] > 300 && sp3.cvW > 250 && sp3.shown && sp3.act === 'map,pfd' && sp3.combo === 'map',
    `지도 + PFD — 지도(왼쪽 ${sp3.m[1]}px) · PFD(오른쪽 ${sp3.p[1]}px)가 나란히 (${sp3.act})`);
  t.ok(sp3.cduMap && sp3.excl && sp3.back, '지도 + PFD 에서 CDU 를 고르면 오른쪽만 바뀌고, 두 조합은 하나만 · 끄면 PFD 는 왼쪽 칸으로');
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.waitForTimeout(400);
  const portrait = await page.evaluate(() => { const R = id => document.getElementById(id).getBoundingClientRect(), L = R('left-panel'), P = R('right-panel');
    return { split: document.body.classList.contains('split-mode'), vert: document.body.classList.contains('split-vert'),
      btn: getComputedStyle(document.getElementById('phone-split-btn')).display, L: [Math.round(L.top), Math.round(L.width), Math.round(L.height)], P: [Math.round(P.top), Math.round(P.width)] }; });
  t.ok(portrait.split && portrait.vert && portrait.btn !== 'none' && portrait.P[0] >= portrait.L[0] + portrait.L[2] - 2 && portrait.L[1] > 800 && portrait.P[1] > 800,
    `세로로 돌리면 위 · 아래로 나뉜다 (${JSON.stringify(portrait)})`);
  // 폰 — 세로(위 PFD · 아래 지도) · 가로(나란히) 모두
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  const ph = await page.evaluate(async () => {
    splitComboSet('pfd'); navGo('map'); await new Promise(r => setTimeout(r, 200));
    const R = id => document.getElementById(id).getBoundingClientRect(), p = R('pfd-wrap'), m = R('map-wrap');
    const r = { btn: getComputedStyle(document.getElementById('phone-split-btn')).display, vert: document.body.classList.contains('split-vert'),
      p: [Math.round(p.top), Math.round(p.height)], m: [Math.round(m.top), Math.round(m.height)] };
    splitComboSet('map'); navGo('pfd'); await new Promise(r => setTimeout(r, 200));
    const m2 = R('map-wrap'), p2 = R('pfd-wrap');
    r.mp = { mw: Math.round(m2.width), mh: Math.round(m2.height), pt: Math.round(p2.top), pw: Math.round(p2.width), mb: Math.round(m2.bottom) };
    // +− 단추가 왼쪽 단추 줄과 겹치지 않는다(지도 칸이 낮은 세로 나눠 보기)
    const zb = [...document.querySelectorAll('#ds-zoom button')].map(b => b.getBoundingClientRect());
    const rail = [...document.querySelectorAll('#map-wrap button, #map-wrap .map-lsk-btn')].filter(b => !b.closest('#ds-zoom') && b.offsetParent && getComputedStyle(b).visibility !== 'hidden')
      .map(b => [b, b.getBoundingClientRect()]).filter(([, q]) => q.width && q.height);
    r.zRight = zb.every(z => z.left > m2.left + m2.width / 2 && z.right <= m2.right);
    r.zHit = rail.filter(([, q]) => zb.some(z => z.left < q.right - 1 && z.right > q.left + 1 && z.top < q.bottom - 1 && z.bottom > q.top + 1)).map(([b]) => b.id || b.className || b.textContent.trim()).slice(0, 4);
    // ◫ 길게 누르기 — 조합이 차례로 바뀌고, 손을 떼도 나눠 보기는 그대로
    splitComboSet('std');
    const sb = document.getElementById('phone-split-btn'), o = { bubbles: true, clientX: 5, clientY: 5, pointerId: 1 };
    const hold = async () => { sb.dispatchEvent(new PointerEvent('pointerdown', o)); await new Promise(q => setTimeout(q, 700)); sb.dispatchEvent(new PointerEvent('pointerup', o)); sb.click(); await new Promise(q => setTimeout(q, 100)); return splitCombo + (splitActive() ? '+' : '-'); };
    r.lp = [await hold(), await hold(), await hold()];
    sb.click(); await new Promise(q => setTimeout(q, 100)); r.tap = splitActive(); toggleSplitView(true);
    splitComboSet('std'); return r;
  });
  t.eq(ph.zHit.join(','), '', '세로 나눠 보기 — +− 단추가 왼쪽 단추 줄과 겹치지 않는다');
  t.ok(ph.zRight, '나눠 보기 — +− 단추는 지도 창 오른쪽');
  t.ok(ph.lp.join(',') === 'map+,pfd+,std+' && ph.tap === false, `◫ 길게 누르면 조합이 지도 + PFD → PFD + 지도 → 기본, 짧게 누르면 끄기 (${ph.lp.join(',')} · ${ph.tap})`);
  // 가로 폰 나눠 보기(지도 + PFD) — 조작부 글자를 줄여 두 줄로, 자세계 · HSI 는 옆으로 나란히 크게
  await page.setViewportSize({ width: 932, height: 430 });
  await page.waitForTimeout(300);
  const lsp = await page.evaluate(async () => {
    splitComboSet('map'); navGo('pfd'); await new Promise(r => setTimeout(r, 300)); drawPFD();
    const cb = document.querySelector('.ctrl-bar'), btn = document.getElementById('crs-lbl-btn');
    const r = { ctrl: Math.round(cb.getBoundingClientRect().height), fs: parseFloat(getComputedStyle(btn).fontSize), L: pfdLastLayout,
      hit: (() => { const a = btn.getBoundingClientRect(), af = getComputedStyle(btn, '::after'); return [Math.round(a.height), af.height]; })() };
    splitComboSet('std'); toggleSplitView(false); navGo('pfd'); await new Promise(r => setTimeout(r, 200));
    r.soloFs = parseFloat(getComputedStyle(btn).fontSize); r.soloK = document.body.classList.contains('split-mode');
    toggleSplitView(true); navGo('map');
    return r;
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  t.ok(lsp.ctrl <= 80 && lsp.fs <= 12 && lsp.L.mode === 'side' && lsp.L.ai.h >= 280 && lsp.L.hsi.w >= 200,
    `가로 나눠 보기 PFD — 조작부 ${lsp.ctrl}px(글자 ${lsp.fs}px) · 자세계 ${lsp.L.ai.w}×${lsp.L.ai.h} · HSI ${lsp.L.hsi.w}×${lsp.L.hsi.h} 나란히`);
  t.ok(lsp.hit[1] === '44px' && lsp.soloFs >= 16 && !lsp.soloK, `작아진 단추도 누르는 자리는 44px (${lsp.hit.join(' · ')}) · 나눠 보기가 아니면 글자 그대로`);
  t.ok(ph.mp.mw >= 380 && ph.mp.pw >= 380 && ph.mp.pt >= ph.mp.mb - 2 && ph.mp.mh > 300, `폰 세로 — 지도 + PFD 는 위 지도 · 아래 PFD, 둘 다 폭을 다 쓴다 (${JSON.stringify(ph.mp)})`);
  t.ok(ph.btn !== 'none' && ph.vert && ph.p[1] > 250 && ph.m[0] >= ph.p[0] + ph.p[1] - 2 && ph.m[1] > 300, `폰 세로 — 위 PFD · 아래 지도 (${JSON.stringify(ph)})`);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(400);
  const pl = await page.evaluate(() => ({ split: document.body.classList.contains('split-mode'), vert: document.body.classList.contains('split-vert') }));
  t.ok(pl.split && !pl.vert, '폰 가로 — 나란히');
  await page.setViewportSize({ width: 500, height: 320 });
  await page.waitForTimeout(400);
  const tiny = await page.evaluate(() => ({ split: document.body.classList.contains('split-mode'), btn: getComputedStyle(document.getElementById('phone-split-btn')).display }));
  t.ok(!tiny.split && tiny.btn === 'none', '아주 작은 창(긴 변 560px 미만)은 한 창 · 단추도 숨는다');
  await page.evaluate(() => { toggleSplitView(false); navGo('map'); });
  // 가로 폰 한 창 — 지도를 가장 넓게(정보 줄 · 탭 줄 얇게 · 지도 그림은 양옆 안전영역까지 · 2026-12)
  await page.setViewportSize({ width: 932, height: 430 });
  await page.waitForTimeout(400);
  const wide = await page.evaluate(async () => {
    const solo = !document.body.classList.contains('split-mode');
    const r = { solo, db: Math.round(document.getElementById('map-databar').getBoundingClientRect().height),
      tab: Math.round(document.querySelector('#phone-bar button[data-nav]').getBoundingClientRect().height) };
    // 노치 흉내(양옆 59px) — 지도 그림만 화면 끝까지, 버튼 줄은 안쪽 그대로, 항공기는 가운데
    const a = document.getElementById('app'), B = document.body.style;
    B.setProperty('--sal', '59px'); B.setProperty('--sar', '59px'); a.style.left = a.style.right = '59px';
    fitAppViewport(); leafMap.setView([S.lat, S.lon], 9, { animate: false }); await new Promise(r => setTimeout(r, 300));
    const m = document.getElementById('map').getBoundingClientRect(), c = leafMap.latLngToContainerPoint([S.lat, S.lon]);
    r.mapL = Math.round(m.left); r.mapR = Math.round(innerWidth - m.right); r.acX = Math.round(m.left + c.x);
    r.lsk = Math.round(document.getElementById('map-lsk').getBoundingClientRect().left);
    B.removeProperty('--sal'); B.removeProperty('--sar'); a.style.left = a.style.right = ''; fitAppViewport();
    return r;
  });
  t.ok(wide.solo && wide.db === 32 && wide.tab === 34, `가로 폰 — 정보 줄 32px · 탭 단추 34px (${wide.db} · ${wide.tab})`);
  t.ok(wide.mapL === 0 && wide.mapR === 0 && Math.abs(wide.acX - 466) <= 1 && wide.lsk >= 59,
    `지도 그림은 양옆 안전영역까지 · 항공기는 가운데 · 버튼 줄은 안쪽 (지도 ${wide.mapL}~${wide.mapR} · 항공기 x${wide.acX} · 줄 ${wide.lsk})`);
  await page.setViewportSize({ width: 1400, height: 900 });
}
