// ═══════════════════════════════════════════════════════════════════
//  13-polish — 지도 기호 보기(범례 한 장) · T-CUT [전방 | 경로] 전환 단추
//  (상태 칩 접기 · 경보 띠 순위는 같은 것을 그리는 12-design.js 로 옮겼다)
// ═══════════════════════════════════════════════════════════════════

// ── 지도 기호 보기 ──────────────────────────────────────────────────
const _lgSvg = (w, h, body) => `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="display:block">${body}</svg>`;
// 내 항공기 — 지도에 그리는 아이콘(04-map makeAircraftIcon)을 그대로 작게. 열 때 그린다.
function _lgAircraft() {
  try { const h = makeAircraftIcon(0).options.html; const m = h.match(/<svg[\s\S]*<\/svg>/); return m ? m[0].replace(/width="\d+" height="\d+"/, 'width="30" height="30"') : ''; }
  catch (e) { return ''; }
}
// 기호표 한 장 — [칸 제목, [[기호(글 또는 그리는 함수), 설명] …]]. (예전에는 16-iconui 가 앞 칸을 더하고 경보 칸을 갈아 끼웠다)
const LEGEND = [
  ['내 위치 · 지도 가운데', [
    [_lgAircraft, '내 항공기 — 흰 헬기 · 청록 점이 기수'],
    [_lgSvg(46, 22, '<circle cx="23" cy="11" r="5" fill="none" stroke="#00e5ff" stroke-dasharray="2 2.5"/><circle cx="23" cy="11" r="10" fill="none" stroke="#00e5ff" stroke-dasharray="2 2.5"/><circle cx="33" cy="11" r="1.5" fill="#00e5ff"/>'), '거리 링 — 축척에 맞춰 반지름을 저절로 고른다(이름표가 반지름)'],
    [_lgSvg(46, 22, '<path d="M23 3v16M15 11h16" stroke="#000" stroke-width="4"/><path d="M23 3v16M15 11h16" stroke="#fff" stroke-width="2"/>'), '지도 가운데(십자) — 지도를 손으로 옮겼을 때만 보인다'],
    [_lgSvg(46, 14, '<line x1="4" y1="7" x2="42" y2="7" stroke="#ff1744" stroke-width="2.5"/><path d="M42 7l-6-4v8z" fill="#ff1744"/>'), '속도 벡터 — 1분 뒤 자리'],
  ]],
  ['경로 · 항법', [
    [_lgSvg(46, 14, '<line x1="2" y1="7" x2="44" y2="7" stroke="#000" stroke-opacity=".35" stroke-width="4.5"/><line x1="2" y1="7" x2="44" y2="7" stroke="#ffee00" stroke-width="2.5" stroke-dasharray="8 5"/>'), '비행계획 경로(노랑 점선)'],
    [_lgSvg(46, 22, '<path d="M2 20 L18 20 Q30 20 30 8 L30 2" fill="none" stroke="#ffee00" stroke-width="2.5" stroke-dasharray="8 5"/>'), '선회 호 — 지금 속도의 선회 반경'],
    [_lgSvg(46, 14, '<circle cx="12" cy="7" r="5" fill="#ffee00" stroke="#000" stroke-width="2"/><circle cx="34" cy="7" r="5" fill="#ff5a1f" stroke="#000" stroke-width="2"/>'), '웨이포인트 · 활성 지점(주홍)'],
    [_lgSvg(46, 14, '<line x1="2" y1="7" x2="44" y2="7" stroke="#ff6e6e" stroke-width="1.5" stroke-dasharray="3 5"/><circle cx="16" cy="7" r="3" fill="#ff6e6e" stroke="#000"/><circle cx="38" cy="7" r="3" fill="#ff6e6e" stroke="#000"/>'), '진행 예측선 — 1·2·5분 뒤 위치'],
    [_lgSvg(46, 22, '<circle cx="23" cy="11" r="9" fill="#00e5ff" fill-opacity=".1" stroke="#00e5ff"/><circle cx="23" cy="11" r="2" fill="#00e5ff"/>'), 'GPS 오차 원(정확도 반경)'],
  ]],
  ['장애물 · 안전', [
    [_lgSvg(46, 14, '<line x1="2" y1="7" x2="44" y2="7" stroke="#ff7043" stroke-width="2.2"/><path d="M10 10 L14 4 L18 10 M28 10 L32 4 L36 10" fill="none" stroke="#ff7043" stroke-width="2"/>'), '송전선 — 실선 + 철탑 ㅅ 눈금'],
    [_lgSvg(46, 14, '<line x1="4" y1="7" x2="42" y2="7" stroke="#e040fb" stroke-width="4.5" stroke-linecap="round" stroke-dasharray="0.1 7"/>'), '삭도 · 케이블카(굵은 점)'],
    [_lgSvg(46, 18, '<path d="M23 2 L28.5 16 M23 2 L17.5 16 M19.6 10.5 H26.4" stroke="#ff7043" stroke-width="1.8" fill="none" stroke-linecap="round"/><circle cx="23" cy="3" r="1.6" fill="#ffccbc"/>'), '안테나 · 철탑 · 굴뚝 (394′ = 높이 ft, ? = 추정)'],
    ['<div class="msa-lbl lg"><b>2</b><small>3</small></div>', 'MSA 격자 2,300ft — 옅으면 먼 칸, 주황은 지금 고도보다 높은 칸, 빨강은 지금 칸보다 낮게 남'],
  ]],
  ['시설', [
    ['<div class="heli-sym lg">H</div>', '헬기장 · 헬리패드(OSM)'],
    ['<div class="heli-sym hosp lg">H</div>', '병원 헬리패드'],
    ['<div class="heli-sym kfs lg">H</div>', '산림항공 관리소'],
    [_lgSvg(46, 16, '<circle cx="23" cy="8" r="6" fill="none" stroke="#c77dff" stroke-dasharray="1.5 2"/><circle cx="23" cy="8" r="2.5" fill="#c77dff"/>'), 'NDB'],
  ]],
  ['경보 세 단계 — 색 · 모양 · 이름표', [
    [() => `<span class="lg-al red">${icon('warn', 's')} 경고</span>`, '지금 바로: 지형 · 장애물 · 공역 진입 · 위치 상실 (깜빡임)'],
    [() => `<span class="lg-al amber">${icon('caution', 's')} 주의</span>`, '곧 문제: 공역 접근 · 여유 부족 · DR · GPS 정확도'],
    [() => `<span class="lg-al cyan">${icon('info', 's')} 안내</span>`, 'VNAV · 선회 예고 · 공역 위/아래 통과 — 누르면 확인(작게)'],
  ]],
];
function legendHtml() {
  return `<div class="lg-head">지도 기호<span data-act="legendClose">✕</span></div>` +
    LEGEND.map(([h, rows]) => `<div class="lg-sec"><div class="lg-h">${h}</div>` +
      rows.map(([sym, txt]) => `<div class="lg-row"><div class="lg-sym">${typeof sym === 'function' ? sym() : sym}</div><div class="lg-t">${txt}</div></div>`).join('') + `</div>`).join('') +
    `<div class="lg-note">장애물 · 헬기장은 OpenStreetMap 자료(참고용)입니다.</div>`;
}
function legendOpen() {
  let bg = document.getElementById('legend-back');
  if (!bg) {
    bg = document.createElement('div'); bg.id = 'legend-back';
    bg.innerHTML = '<div id="legend-sheet" role="dialog" aria-label="지도 기호"></div>';
    bg.addEventListener('click', e => { if (e.target === bg) legendClose(); });
    document.body.appendChild(bg);
  }
  bg.querySelector('#legend-sheet').innerHTML = legendHtml();
  bg.classList.add('open');
}
function legendClose() { const bg = document.getElementById('legend-back'); if (bg) bg.classList.remove('open'); }
appOn('layers:rows', () => `<!--ly:map--><div class="lg-open" data-act="legendOpen">🔣 지도 기호 보기</div>`);
if (typeof _SETTINGS_EXTRA !== 'undefined')
  _SETTINGS_EXTRA.push({ grp: 'display', fn: (TOG, ACT) => ACT(act('legendOpen'), '🔣 지도 기호 보기', '경로 · 장애물 · 헬기장 · MSA · 경보 색이 무엇인지 한 장에') });

// ── T-CUT [전방 | 경로] ─────────────────────────────────────────────
// 종전에는 제목을 눌러야 바뀌어 알기 어려웠다 — 패널 왼쪽 위에 두 칸 단추
(function tcutSeg() {
  const tc = document.getElementById('terrain-cut');
  if (!tc || document.getElementById('tcut-seg')) return;
  const seg = document.createElement('div');
  seg.id = 'tcut-seg';
  seg.innerHTML = `<button data-act="vsdSetMode" data-arg='["fwd"]'>전방</button><button data-act="vsdSetMode" data-arg='["route"]'>경로</button>`;
  tc.appendChild(seg);
  const t = document.getElementById('tcut-title');
  if (t) { t.removeAttribute('data-act'); t.removeAttribute('title'); }
  _tcutSegSync();
})();
function _tcutSegSync() {
  document.querySelectorAll('#tcut-seg button').forEach(b => b.classList.toggle('on', b.getAttribute('data-arg').includes(vsdMode)));
}
function vsdSetMode(m) {
  if (m !== vsdMode) vsdToggleMode();
  _tcutSegSync();
}
appOn('tcut:drawn', _tcutSegSync);

appRegister({ legendOpen, legendClose, vsdSetMode });
