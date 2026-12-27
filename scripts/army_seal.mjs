#!/usr/bin/env node
// 육군 비행장 자료 봉하기 — AlpineQuest 지점 파일(.ldk)을 읽어 관리자 열쇠로 암호화한 data/army.sealed.json 을 쓴다
//
//   node scripts/army_seal.mjs <파일.ldk> [--kml 원본.kml] [--out data/army.sealed.json] [--src "이름"]
//
// · --kml: 같은 자료의 Google Earth 원본(.kml). .ldk 로 옮기며 빠진 설명(활주로 · 장주 · 주파수 · 전화)을
//   비행장은 식별(G-103 …)로, 보고 지점은 이름 + 1km 안으로 맞춰 덧붙인다. 좌표 · 목록은 .ldk(새 판) 그대로.
//
// · 원본 파일은 저장소에 두지 않는다(공개 저장소) — 봉한 파일만 올린다. 앱은 관리자 비밀번호로 풀어 그 기기에만 둔다(js/34-army.js).
// · 봉하기는 건의사항과 같은 관리자 공개 열쇠(js/33-feedback.js FB_KEYS.pub · ECDH P-256 → SHA-256 → AES-256-GCM)로 한다.
//   비밀번호는 여기 필요 없다(공개 열쇠로 잠그고, 비밀번호로 잠근 개인 열쇠로만 푼다).
// · .ldk 읽기: 지점(waypoint)마다 'ePP\n\x01' 뒤에 [개수][이름 길이 · 이름 · 값 꼴 · 값]… 메타가 오고, 경로(선)는 메타 첫 키가 name 이다.
//   좌표는 -1 · 점 개수 · [크기(8+) · 경도×1e7 · 위도×1e7 · 덧붙은 값] 꼴(빅엔디안 int32).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv.splice(i, 2)[1] : d; };
const OUT = path.resolve(ROOT, opt('--out', 'data/army.sealed.json'));
const SRC = opt('--src', '');
const KML = opt('--kml', '');
const IN = argv[0];
if (!IN) { console.error('쓰는 법: node scripts/army_seal.mjs <파일.ldk> [--out …] [--src "이름"]'); process.exit(2); }

// ── .ldk 읽기 ──
export function ldkRead(buf) {
  const d = Buffer.from(buf), I = o => (o + 4 <= d.length ? d.readInt32BE(o) : 0);
  const inKr = (lon, lat) => lon > 1200000000 && lon < 1330000000 && lat > 330000000 && lat < 390000000;
  const r5 = v => Math.round(v / 100) / 1e5;
  const ptsAt = q => {
    const cnt = I(q + 4), out = []; let p = q + 8;
    for (let k = 0; k < cnt; k++) {
      const s = I(p); if (s < 8 || s > 64) return null;
      const lon = I(p + 4), lat = I(p + 8); if (!inKr(lon, lat)) return null;
      out.push([r5(lat), r5(lon)]); p += 4 + s;
    }
    return out;
  };
  const starts = new Set();
  for (let i = d.indexOf('ePP\n\x01', 0, 'latin1'); i >= 0; i = d.indexOf('ePP\n\x01', i + 1, 'latin1')) starts.add(i + 5 + 4);
  const NAME = Buffer.from([0, 0, 0, 4, 0x6e, 0x61, 0x6d, 0x65]);
  for (let i = d.indexOf(NAME); i >= 0; i = d.indexOf(NAME, i + 1)) starts.add(i - 4);
  const feats = [], seen = new Set();
  [...starts].sort((a, b) => a - b).forEach(o0 => {
    let o = o0; const n = I(o); o += 4;
    if (n < 1 || n >= 40) return;
    const md = {};
    for (let k = 0; k < n; k++) {
      const kl = I(o); if (kl <= 0 || kl >= 64) return;
      const key = d.toString('utf8', o + 4, o + 4 + kl); o += 4 + kl;
      const t = I(o); o += 4;
      if (t >= 0) { md[key] = d.toString('utf8', o, o + t); o += t; }
      else if (t === -1) o += 1;
      else if (t >= -4) o += 8;
      else return;
    }
    let got = null;
    for (let q = o; q < o + 80 && !got; q++) {
      if (I(q) !== -1) continue;
      const c = I(q + 4);
      if (c >= 1 && c < 5000) { const ps = ptsAt(q); if (ps) { got = ps; break; } }
      if (c >= 8 && c <= 64 && inKr(I(q + 8), I(q + 12))) got = [[r5(I(q + 12)), r5(I(q + 8))]];
    }
    if (!got) return;
    const name = String(md.name || '').trim(), key = `${name}@${got[0]}@${got.length}`;
    if (seen.has(key)) return;
    seen.add(key);
    feats.push({ line: got.length > 1, name, desc: String(md.desc || '').trim(), icon: String(md.icon || '').split('/').pop(), color: md.color || '', pts: got });
  });
  return feats;
}

// ── 앱이 쓰는 꼴로 — b 비행장 · r 보고 지점 · l 선 ──
//   b: [식별(G-103 · RKRE …), 이름(부천), ICAO, 위도, 경도, 덧말]   r: [이름, 위도, 경도, 덧말]   l: [종류, 이름, [[위도, 경도]…]]
//   선 종류: ring(반경 원 'N마일') · pat(장주) · rt(진입 · 출입로) · area(구역) · x(그 밖)
export function armyPack(feats, src) {
  const b = [], r = [], l = [], ids = new Set();
  feats.forEach(f => {
    if (f.line) {
      const kind = /마일/.test(f.name) ? 'ring' : /장주/.test(f.name) ? 'pat' : /다각형/.test(f.name) ? 'area'
        : (/출입로|경로/.test(f.name) || /^#80?55ff00$/i.test(f.color)) ? 'rt' : 'x';
      const nm = kind === 'rt' ? '진입 · 출입로' : f.name.replace(/\s*\[[^\]]*\]/g, '').trim();
      l.push([kind, nm, f.pts]);
      return;
    }
    const [lat, lon] = f.pts[0];
    const base = /helicopter|hospital/.test(f.icon) || (/\(([GN])-\d+/.test(f.name) && !/"/.test(f.name));
    if (!base) { r.push([f.name.replace(/\s+/g, ' '), lat, lon, f.desc]); return; }
    const m = f.name.match(/^(.*?)\s*\(([A-Z]-\d+)[^)]*\)\s*(.*)$/);
    const icao = (f.name.match(/\bRK[A-Z]{2}\b/) || [''])[0];
    let id, name, extra = f.desc;
    if (m) { id = m[2]; name = m[1].trim(); const rest = m[3].replace(icao, '').trim(); if (rest) extra = [rest, extra].filter(Boolean).join(' · '); }
    else { id = f.name.replace(/\s+/g, ''); name = f.name.trim(); }
    if (ids.has(id)) return;
    ids.add(id);
    b.push([id, name, icao, lat, lon, extra]);
  });
  return { v: 1, src: src || '', t: new Date().toISOString().slice(0, 10), b, r, l };
}

// ── KML 설명 덧붙이기 ──
const _x = t => String(t || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
export function kmlRead(txt) {
  const out = [];
  for (const m of txt.matchAll(/<Placemark\b[\s\S]*?<\/Placemark>/g)) {
    const pm = m[0], tag = k => (pm.match(new RegExp(`<${k}>([\\s\\S]*?)</${k}>`)) || [])[1] || '';
    const pt = tag('coordinates').trim().split(/[\s,]+/);   // 첫 좌표(점 · 선 모두)
    const desc = _x(tag('description')).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
      .split('\n').map(l => l.replace(/[ \t\u00a0]+/g, ' ').trim()).filter(Boolean).join('\n');
    out.push({ name: _x(tag('name')).trim(), desc, lat: +pt[1], lon: +pt[0] });
  }
  return out;
}
export function kmlMerge(data, pms) {
  const near = (a, b) => Math.hypot(a.lat - b[0], (a.lon - b[1]) * 0.8) < 0.01;   // 약 1km
  let nb = 0, nr = 0;
  data.b.forEach(b => {
    const k = pms.find(p => p.desc && isFinite(p.lat) && !/마일/.test(p.name) && /\(([A-Z]-\d+)/.test(p.name) && p.name.match(/\(([A-Z]-\d+)/)[1] === b[0] && Math.hypot(p.lat - b[3], (p.lon - b[4]) * 0.8) < 0.05);   // 5km 안 · 반경 원('3마일')은 뺀다
    if (!k) return;
    const left = String(b[5] || '').split(' · ').filter(x => x && !k.desc.includes(x)), extra = left.length ? '\n' + left.join(' · ') : '';
    b[5] = k.desc + extra; nb++;
  });
  data.r.forEach(r => {
    if (r[3]) return;
    const k = pms.find(p => p.desc && p.name.replace(/\s+/g, ' ') === r[0] && near(p, [r[1], r[2]]));
    if (k) { r[3] = k.desc.replace(/\n/g, ' · '); nr++; }
  });
  return { nb, nr };
}

// ── 봉하기(js/33-feedback.js fbSeal 과 같은 꼴) ──
async function seal(obj, pubB64) {
  const S = globalThis.crypto.subtle, P = { name: 'ECDH', namedCurve: 'P-256' };
  const b64 = u => Buffer.from(u).toString('base64');
  const pub = await S.importKey('raw', Buffer.from(pubB64, 'base64'), P, false, []);
  const eph = await S.generateKey(P, true, ['deriveBits']), ephRaw = new Uint8Array(await S.exportKey('raw', eph.publicKey));
  const bits = new Uint8Array(await S.deriveBits({ name: 'ECDH', public: pub }, eph.privateKey, 256));
  const u = new Uint8Array(bits.length + ephRaw.length); u.set(bits); u.set(ephRaw, bits.length);
  const k = await S.importKey('raw', await S.digest('SHA-256', u), 'AES-GCM', false, ['encrypt']);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const c = await S.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(JSON.stringify(obj)));
  return { v: 1, e: b64(ephRaw), i: b64(iv), c: b64(new Uint8Array(c)) };
}

const fbSrc = fs.readFileSync(path.join(ROOT, 'js/33-feedback.js'), 'utf8');
const PUB = (fbSrc.match(/pub:\s*'([^']+)'/) || [])[1];
if (!PUB) { console.error('js/33-feedback.js 에서 관리자 공개 열쇠(FB_KEYS.pub)를 찾지 못했습니다'); process.exit(1); }
const data = armyPack(ldkRead(fs.readFileSync(IN)), SRC || path.basename(IN).replace(/\.(kmz\.)?ldk$/i, ''));
if (KML) { const m = kmlMerge(data, kmlRead(fs.readFileSync(KML, 'utf8'))); console.log(`KML 설명 — 비행장 ${m.nb} · 보고 지점 ${m.nr}`); }
if (process.env.ARMY_DUMP) fs.writeFileSync(process.env.ARMY_DUMP, JSON.stringify(data, null, 1));   // 풀어 본 꼴(저장소 밖에 둔다)
const box = await seal(data, PUB);
fs.writeFileSync(OUT, JSON.stringify(box) + '\n');
const kinds = data.l.reduce((m, x) => (m[x[0]] = (m[x[0]] || 0) + 1, m), {});
console.log(`봉함 → ${path.relative(ROOT, OUT)} · 비행장 ${data.b.length} · 보고 지점 ${data.r.length} · 선 ${data.l.length} ${JSON.stringify(kinds)}`);
