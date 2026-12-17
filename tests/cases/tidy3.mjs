// 남은 작은 정리 — 한 가지 일은 한 곳에서
//   1. 화면 글 속 호출(data-onclick · data-onchange)은 등록(appRegister)한 함수만 — 따로 둔 허용 목록이 없다
//   2. 지도 기호표(LEGEND)는 13-polish 한 곳에서 만든다(다른 파일이 칸을 더하거나 갈아 끼우지 않는다)
//   3. css/ — 같은 선택자 · 같은 조건에서 뒤 규칙이 다시 정해 한 번도 쓰이지 않는 선언이 없다
//   4. 여럿 고르기 창(uiChecklist)은 앱의 대화창 하나(_uiDialog)를 쓴다 — 장애물 차트 고르기도
//   5. 사용 안내 닫기(closeHelp)는 여는 쪽(09-cdu)과 함께 있다
//   6. 주소 찾기의 좌표 읽기는 앱의 좌표 읽기 하나(coordParse)만
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../lib/env.mjs';

export const name = '남은 정리 — 호출 등록 하나 · 기호표 · 죽은 CSS · 고르기 창 · 안내 닫기 · 좌표 읽기';

const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

// css 를 규칙(조건 · 선택자 · 선언)으로 — 주석은 걷고, @media · @supports 안은 조건을 붙여 들어간다
function cssRules(src) {
  const s = src.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '));
  const out = [];
  const block = (i, end, ctx) => {
    while (i < end) {
      const open = s.indexOf('{', i);
      if (open < 0 || open >= end) return;
      const semi = s.indexOf(';', i);
      if (semi >= 0 && semi < open && s.slice(i, semi).trim().startsWith('@')) { i = semi + 1; continue; }   // @import 등
      let d = 1, k = open + 1;
      while (k < end && d) { if (s[k] === '{') d++; else if (s[k] === '}') d--; k++; }
      const pre = s.slice(i, open).trim().replace(/\s+/g, ' ');
      if (/^@(media|supports|container)\b/.test(pre)) block(open + 1, k - 1, ctx + pre + ' | ');
      else if (!pre.startsWith('@')) {
        const body = s.slice(open + 1, k - 1);
        const decls = [];
        let depth = 0, st = 0;
        for (let j = 0; j <= body.length; j++) {
          const c = body[j];
          if (c === '(') depth++; else if (c === ')') depth--;
          else if ((c === ';' || j === body.length) && depth === 0) {
            const m = /^\s*([-\w]+)\s*:([\s\S]*)$/.exec(body.slice(st, j));
            if (m) decls.push({ p: m[1].toLowerCase(), v: m[2].trim(), imp: /!\s*important\s*$/i.test(m[2]) });
            st = j + 1;
          }
        }
        out.push({ ctx, sel: pre.replace(/\s*,\s*/g, ','), decls });
      }
      i = k;
    }
  };
  block(0, s.length, '');
  return out;
}

export async function run(page, t) {
  // ── 3. 죽은 CSS 선언 ──────────────────────────────────────────────
  // index.html 이 읽는 차례대로 — 앞 파일 · 앞 줄의 선언이 같은 조건 · 같은 선택자 · 같은 속성으로 뒤에서 다시
  // 정해지면(뒤 것이 !important 가 아닌데 앞 것만 !important 인 때는 빼고) 앞 것은 어떤 화면에서도 쓰이지 않는다.
  const html = read('index.html');
  const order = [...html.matchAll(/<link rel="stylesheet" href="(css\/[^"]+)"/g)].map(m => m[1]);
  const rules = order.flatMap(f => cssRules(read(f)).map(r => Object.assign(r, { f })));
  const seen = new Map(), dead = [];
  for (let i = rules.length - 1; i >= 0; i--) {
    const r = rules[i];
    for (let j = r.decls.length - 1; j >= 0; j--) {
      const d = r.decls[j], key = `${r.ctx}${r.sel}{${d.p}`;
      const later = seen.get(key);
      const fallback = /^-(webkit|moz)-/.test(d.p) || (later && /-webkit-|-moz-|env\(|[sdl]vh|min\(|max\(|clamp\(|color-mix/.test(later.v) && !/-webkit-|-moz-|env\(|[sdl]vh|min\(|max\(|clamp\(|color-mix/.test(d.v));
      if (later && (later.imp || !d.imp) && !fallback) dead.push(`${r.f} ${r.ctx}${r.sel} { ${d.p} } ← ${later.f}`);
      else if (!later) seen.set(key, { f: r.f, v: d.v, imp: d.imp });
    }
  }
  t.ok(order.length >= 8 && order[order.length - 1] === 'css/theme.css' && rules.length > 800,
    `꾸미기 파일 ${order.length}개 · 규칙 ${rules.length}개를 읽는 차례대로 본다(theme.css 가 맨 끝)`);
  t.ok(dead.length === 0, `뒤에서 같은 선택자가 다시 정해 쓰이지 않는 CSS 선언이 없다${dead.length ? ' — ' + dead.slice(0, 8).join(' · ') : ''}`);

  // ── 2 · 5 · 1(소스) ───────────────────────────────────────────────
  const src = f => read('js/' + f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
  const jsFiles = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js') && f !== 'app.bundle.js');
  const legendTouch = jsFiles.filter(f => f !== '13-polish.js' && /\bLEGEND\b/.test(src(f)));
  t.ok(legendTouch.length === 0, `지도 기호표(LEGEND)를 13-polish 밖에서 건드리지 않는다${legendTouch.length ? ' — ' + legendTouch.join(', ') : ''}`);
  const helpAt = jsFiles.filter(f => /^function closeHelp\(/m.test(src(f)));
  t.eq(helpAt.join(), '09-cdu.js', '사용 안내 닫기(closeHelp)는 여는 쪽(09-cdu showHelpOverlay)과 같은 파일');
  t.ok(!/INLINE_FNS/.test(src('00-app.js')), '화면 글 속 호출의 따로 둔 허용 목록(INLINE_FNS)이 없다 — 등록(appRegister) 하나');
  t.ok(!/\.match\(\/\^\(-\?\\d/.test(src('10-geo.js')) && /function geoParseLatLon\(q\) \{\s*const c = coordParse\(q\);/.test(src('10-geo.js')),
    '주소 찾기 좌표 읽기는 coordParse 하나(십진 좌표를 따로 정규식으로 다시 읽지 않는다)');
  t.ok(!/createElement\('div'\); back\.className = 'ui-dlg-back'/.test(src('11c-charts-relay.js')) && /uiChecklist\(/.test(src('11c-charts-relay.js')),
    '장애물 차트 고르기는 앱의 고르기 창(uiChecklist)을 쓴다 — 대화창을 따로 만들지 않는다');

  // ── 화면에서 ─────────────────────────────────────────────────────
  const r = await page.evaluate(async () => {
    const out = {};
    const wait = ms => new Promise(res => setTimeout(res, ms));
    // 1. 예전 허용 목록에 있던 이름도 등록에서 풀린다 · 등록하지 않은 전역 함수는 풀리지 않는다
    const was = ['ppAddWaypoint', 'loadNotamFile', 'handleZipFile', 'fpRefPick', 'loadSids', 'fixCopyCoord', '_mapOpenAirfield',
      'toggleFixLayer', '_aspcTmaSet', 'tpMapHide', 'tpMapDirect', 'ndbToggle', 'rwyToggle', 'openChart', 'uiOpenExternal', 'closeNotamPanel'];
    out.resolved = was.filter(n => inlineResolve(n) !== window[n]);
    out.blocked = ['backupApply', 'fetch', 'eval', 'legendHtml', 'coordParse'].filter(n => inlineResolve(n) !== null);
    out.noList = typeof INLINE_FNS === 'undefined';

    // 2. 기호표 — 칸 다섯 · 첫 칸은 내 위치 · 경보 세 단계는 아이콘과 함께
    legendOpen(); await wait(50);
    const sh = document.getElementById('legend-sheet');
    out.lgSecs = [...sh.querySelectorAll('.lg-h')].map(h => h.textContent);
    out.lgAc = !!sh.querySelector('.lg-sec .lg-sym svg') && /내 항공기/.test(sh.textContent);
    out.lgAl = sh.querySelectorAll('.lg-al svg.ic').length;
    legendClose();

    // 4. 고르기 창 — 요약 · 모두 고르기 · 적용 / 취소 · Esc · 바깥 누르기
    const items = [{ label: 'A', note: '1 MB', checked: true, key: 'a' }, { label: 'B', key: 'b' }, { label: 'C', note: '3 MB', key: 'c' }];
    const opts = { id: '__ck', sumId: '__ck-sum', okText: '적용', allText: '모두', summary: ck => `고른 것 ${ck.filter(Boolean).length}` };
    let p = uiChecklist('고르기', items, opts); await wait(30);
    const back = document.getElementById('__ck');
    out.ckRows = back && back.querySelectorAll('label.ui-dlg-row').length;
    out.ckKey = back && back.querySelector('input[data-key="c"]') !== null;
    out.ckNote = back && [...back.querySelectorAll('.ui-dlg-row .sz')].map(x => x.textContent).join('|');
    out.sum0 = document.getElementById('__ck-sum').textContent;
    const cb = back.querySelector('input[data-key="b"]'); cb.checked = true; cb.dispatchEvent(new Event('change'));
    out.sum1 = document.getElementById('__ck-sum').textContent;
    back.querySelector('.ui-dlg-extra').click();                  // 하나라도 비었으면 → 모두 고름
    out.sum2 = document.getElementById('__ck-sum').textContent;
    back.querySelector('.ui-dlg-extra').click();                  // 모두 골라 있으면 → 모두 풂
    out.sum3 = document.getElementById('__ck-sum').textContent;
    back.querySelector('input[data-key="a"]').checked = true;
    back.querySelector('.ui-dlg-ok').click();
    out.ok = JSON.stringify(await p);
    out.gone = !document.getElementById('__ck');
    p = uiChecklist('고르기', items, opts); await wait(30);
    [...document.querySelectorAll('#__ck .ui-dlg-btns button')].find(b => b.textContent === '취소').click();
    out.cancel = await p;
    p = uiChecklist('고르기', items, opts); await wait(30);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    out.esc = await p;
    p = uiChecklist('고르기', items, opts); await wait(30);
    document.getElementById('__ck').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    out.backClick = await p;
    // 다른 대화창의 닫기 값은 그대로(확인 false · 입력 null · 알림 undefined)
    p = uiConfirm('확인?'); await wait(30);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); out.cfEsc = await p;
    p = uiPrompt('입력?', 'x'); await wait(30);
    document.querySelector('.ui-dlg-back').dispatchEvent(new MouseEvent('click', { bubbles: true })); out.prBack = await p;
    p = uiAlert('알림'); await wait(30);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); out.alEsc = await p;

    // 5. 사용 안내 열기 · 닫기
    CDU_ACT.showHelpOverlay();
    const ov = document.getElementById('help-overlay');
    out.helpOpen = ov.style.display === 'flex';
    document.querySelector('#help-overlay [data-act="closeHelp"]').click(); await wait(20);
    out.helpClosed = ov.style.display === 'none';

    // 6. 좌표 읽기 하나 — 이름은 고른 좌표 체계로, 값은 그대로
    const g = geoParseLatLon('37.5665, 126.978');
    out.geo = g && { lat: g.lat, lon: g.lon, name: g.name === coordFmt(37.5665, 126.978), detail: g.detail };
    out.geoNeg = (x => x && [x.lat, x.lon].join())(geoParseLatLon('-33.9 151.2'));
    out.geoNot = ['06236', '테헤란로 152', '서울시청', '91, 200'].filter(q => geoParseLatLon(q) !== null);
    return out;
  });

  t.ok(r.resolved.length === 0 && r.noList, `예전 허용 목록의 이름도 등록에서 같은 함수로 풀린다${r.resolved.length ? ' — 못 푼 것: ' + r.resolved.join(', ') : ''}`);
  t.ok(r.blocked.length === 0, `등록하지 않은 함수(백업 적용 · fetch · eval 등)는 화면 글에서 부르지 못한다${r.blocked.length ? ' — 풀린 것: ' + r.blocked.join(', ') : ''}`);
  t.ok(r.lgSecs.length === 5 && r.lgSecs[0] === '내 위치 · 지도 가운데' && /경보 세 단계/.test(r.lgSecs[4]) && r.lgAc && r.lgAl === 3,
    `기호표 한 장 — ${r.lgSecs.join(' / ')} · 내 항공기 그림 · 경보 아이콘 ${r.lgAl}`);
  t.ok(r.ckRows === 3 && r.ckKey && r.ckNote === '1 MB|3 MB', `고르기 창 — 줄 ${r.ckRows}개 · 열쇠 · 덧말(${r.ckNote})`);
  t.ok(r.sum0 === '고른 것 1' && r.sum1 === '고른 것 2' && r.sum2 === '고른 것 3' && r.sum3 === '고른 것 0',
    `요약이 체크를 따라간다(${r.sum0} → ${r.sum1} → 모두 고름 ${r.sum2} → 모두 풂 ${r.sum3})`);
  t.ok(r.ok === '[true,false,false]' && r.gone, `적용하면 줄마다 체크 여부를 돌려주고 창이 닫힌다(${r.ok})`);
  t.ok(r.cancel === null && r.esc === null && r.backClick === null, '취소 · Esc · 바깥 누르기는 null');
  t.ok(r.cfEsc === false && r.prBack === null && r.alEsc === undefined, '다른 대화창의 닫기 값은 그대로(확인 false · 입력 null · 알림 undefined)');
  t.ok(r.helpOpen && r.helpClosed, '사용 안내 — 설정에서 열고 ✕ 로 닫는다');
  t.ok(r.geo && r.geo.lat === 37.5665 && r.geo.lon === 126.978 && r.geo.name && r.geo.detail === '좌표 입력' && r.geoNeg === '-33.9,151.2',
    `주소 찾기에 넣은 십진 좌표 — 값은 그대로, 이름은 고른 좌표 체계로(${JSON.stringify(r.geo)})`);
  t.ok(r.geoNot.length === 0, `우편번호 · 도로명 · 지명 · 범위 밖은 좌표로 읽지 않는다${r.geoNot.length ? ' — ' + r.geoNot.join(', ') : ''}`);
}
