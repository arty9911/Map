#!/usr/bin/env node
// PR 전 빠른 점검 한 번에 — 브라우저 없이 몇 초.
//   node scripts/verify.mjs                       문법 · 묶음 · 지문 · 캐시 버전(origin/main 기준)
//   node scripts/verify.mjs --other=<폴더>        + 다른 사본과 앱 코드(index.html · js · css · vendor · tests)가 같은지
//
// 커밋 바로 전에 돌린다 — 전체 시험 뒤에 무엇이든 고쳤으면 지문 목록이 낡아 CI 가 떨어진다(CLAUDE.md '시험 · 점검 절차').
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const other = (process.argv.find(a => a.startsWith('--other=')) || '').slice(8);
const node = (rel, ...args) => spawnSync(process.execPath, [ROOT + rel, ...args], { cwd: ROOT, encoding: 'utf8' });
const steps = [
  ['문법', () => node('tests/check-syntax.mjs')],
  ['묶음 다시 묶기', () => node('scripts/bundle.mjs')],
  ['지문 적기', () => node('scripts/fingerprint.mjs', '--write')],
  ['캐시 버전(origin/main 기준) · 바뀌지 않는 파일 지문', () => node('tests/check-swver.mjs', 'origin/main', '--write-static')],
];
if (other) steps.push([`다른 저장소와 같은지(${other})`, () => node('scripts/fingerprint.mjs', '--compare', other)]);

let bad = 0;
for (const [name, run] of steps) {
  const r = run();
  const out = ((r.stdout || '') + (r.stderr || '')).trim().split('\n').filter(Boolean);
  const ok = r.status === 0;
  if (!ok) bad++;
  console.log(`${ok ? '✓' : '✗'} ${name}${out.length ? ' — ' + out[out.length - 1] : ''}`);
  if (!ok) out.slice(-6, -1).forEach(l => console.log('    ' + l));
}
console.log(bad ? `\n✗ 점검 ${bad}개 실패` : '\n✓ 빠른 점검 통과');
process.exit(bad ? 1 : 0);
