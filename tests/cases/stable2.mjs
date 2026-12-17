// 저장 · 네트워크 안정 묶음 — 시간 한도가 있는 받기(fetchTo) · 팀 묻기 겹치지 않기 · eAIP 자료는 바뀔 때만 다시 적기 ·
// 녹화 백업 간격 · 화면 꺼짐 방지 잠금 겹치지 않기 · IndexedDB 연결이 닫히면 다시 열기
export const name = '안정 — 받기 시간 한도 · 팀 묻기 · eAIP 다시 적기 · 화면 잠금 · IDB';

export async function run(page, t) {
  const r = await page.evaluate(async () => {
    const out = {};
    const realFetch = window.fetch;
    // ① fetchTo — 대답이 없으면 한도에 끊는다 · 부른 쪽 신호도 따른다
    window.fetch = (u, init) => new Promise((res, rej) => {
      init.signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
    });
    try {
      const t0 = Date.now();
      out.toName = await fetchTo('https://x.invalid/a', {}, 60).then(() => 'ok', e => e.name);
      out.toMs = Date.now() - t0;
      const ac = new AbortController();
      const p = fetchTo('https://x.invalid/b', { signal: ac.signal }, 5000).then(() => 'ok', e => e.name);
      ac.abort();
      out.outerName = await p;
    } finally { window.fetch = realFetch; }
    out.ntfyMs = NTFY_TIMEOUT_MS;

    // ② 팀 묻기 — 묻는 중이면 또 묻지 않는다
    let polls = 0;
    const keepId = TEAM.id, keepNtfy = ntfyPoll;
    ntfyPoll = async () => { polls++; await new Promise(r => setTimeout(r, 50)); return []; };
    try {
      TEAM.id = TEAM.id || 'TESTGRP1';
      const a = teamPoll(), b = teamPoll();
      await Promise.all([a, b]);
      out.polls = polls;
      ntfyPoll = async () => { throw new DOMException('t', 'AbortError'); };
      await teamPoll();
      out.teamErr = TEAM.err;
      out.pollAfter = (ntfyPoll = async () => { polls++; return []; }, await teamPoll(), polls);
    } finally { ntfyPoll = keepNtfy; TEAM.id = keepId; TEAM.err = ''; }

    // ③ eAIP 자료 — 같으면 큰 자료를 다시 적지 않고 '확인한 때' 만 적는다
    const keepA = aipUpd, keepRec = localStorage.getItem('aipUpd'), keepChk = localStorage.getItem('aipUpdChk'), keepRJ = relayJson;
    try {
      const u = { format: 1, published: '2099-01-01', patches: { AIRFIELD_INFO: [{ icao: 'ZZZZ' }] } };
      aipUpd = JSON.parse(JSON.stringify(u));
      localStorage.setItem('aipUpd', JSON.stringify({ at: 1000, u }));
      localStorage.removeItem('aipUpdChk');
      relayJson = async () => ({ j: JSON.parse(JSON.stringify(u)) });
      const before = Date.now();
      await aipUpdFetch(false);
      out.aipSameAt = /^\{"at":1000,/.test(localStorage.getItem('aipUpd'));
      out.aipChk = +localStorage.getItem('aipUpdChk') >= before;
      out.aipRecAt = updRecAt('aipUpd') >= before;
      const u2 = JSON.parse(JSON.stringify(u)); u2.published = '2099-02-01';
      relayJson = async () => ({ j: u2 });
      await aipUpdFetch(false);
      out.aipNewWritten = /"published":"2099-02-01"/.test(localStorage.getItem('aipUpd')) && !/^\{"at":1000,/.test(localStorage.getItem('aipUpd'));
    } finally {
      relayJson = keepRJ; aipUpd = keepA;
      if (keepRec) localStorage.setItem('aipUpd', keepRec); else localStorage.removeItem('aipUpd');
      if (keepChk) localStorage.setItem('aipUpdChk', keepChk); else localStorage.removeItem('aipUpdChk');
      try { aipUpdApply(aipUpd); } catch (e) { /* 없음 */ }
    }

    // ④ 녹화 백업 간격 — 길어지면 드물게
    out.gap = [trkBackupGapMs(100), trkBackupGapMs(5000)];

    // ⑤ 화면 꺼짐 방지 — 청하는 중에 또 청하지 않는다 · 옛 잠금의 풀림이 새 잠금을 지우지 않는다
    const keepWant = _wakeWanted, keepLock = _wakeLock;
    let asks = 0;
    const mk = () => { const ls = []; return { released: false, addEventListener: (n, f) => ls.push(f), release() { this.released = true; ls.forEach(f => f()); return Promise.resolve(); } }; };
    const wl = { request: () => { asks++; return new Promise(res => setTimeout(() => res(mk()), 30)); } };
    const had = Object.getOwnPropertyDescriptor(navigator, 'wakeLock');
    Object.defineProperty(navigator, 'wakeLock', { value: wl, configurable: true });
    try {
      _wakeLock = null; _wakeWanted = () => true;
      await Promise.all([_wakeAcquire(), _wakeAcquire()]);
      out.wakeAsks = asks;
      const first = _wakeLock;
      _wakeRelease();
      await _wakeAcquire();
      const second = _wakeLock;
      first.release();                       // 옛 잠금이 늦게 풀려도
      out.wakeKeep = _wakeLock === second && second && second !== first;
      _wakeRelease();
    } finally {
      _wakeWanted = keepWant; _wakeLock = keepLock;
      if (had) Object.defineProperty(navigator, 'wakeLock', had); else delete navigator.wakeLock;
    }

    // ⑥ IndexedDB — 다른 판이 열려 닫으라 하거나 닫히면 쥔 것을 놓는다(다음에 다시 연다)
    let gone = 0, closed = 0;
    const db = { close() { closed++; } };
    idbWatch(db, () => { gone++; });
    db.onversionchange();
    db.onclose();
    out.idb = [closed, gone];
    return out;
  });

  t.ok(r.toName === 'AbortError' && r.toMs < 2000, `받기 시간 한도 — 대답이 없으면 끊는다 (${r.toName} · ${r.toMs}ms)`);
  t.eq(r.outerName, 'AbortError', '부른 쪽이 멈추면 함께 멈춘다');
  t.ok(r.ntfyMs > 0 && r.ntfyMs <= 15000, `중계(ntfy) 묻기에도 한도 (${r.ntfyMs}ms)`);
  t.eq(r.polls, 1, '팀 묻기 — 묻는 중에 또 부르면 겹쳐 묻지 않는다');
  t.ok(/시간 초과/.test(r.teamErr) && r.pollAfter === 2, `중계가 대답하지 않으면 그렇게 알리고 다음 묻기는 된다 (${r.teamErr})`);
  t.ok(r.aipSameAt && r.aipChk && r.aipRecAt, `eAIP 자료가 같으면 큰 자료를 다시 적지 않고 확인한 때만 (${r.aipSameAt} · ${r.aipChk} · ${r.aipRecAt})`);
  t.ok(r.aipNewWritten, 'eAIP 새 판이면 다시 적는다');
  t.eq(r.gap.join(','), '10000,30000', '녹화 백업 — 1500점 넘으면 30초마다');
  t.eq(r.wakeAsks, 1, '화면 꺼짐 방지 — 청하는 중에 또 청하지 않는다');
  t.ok(r.wakeKeep, '옛 잠금이 늦게 풀려도 새 잠금은 그대로');
  t.eq(r.idb.join(','), '1,2', 'IndexedDB 연결 — 다른 판이 닫으라 하면 닫고 놓는다 · 닫히면 놓는다');
}
