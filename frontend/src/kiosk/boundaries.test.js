// 나눈 폴더가 다시 섞이지 않는지 본다. 화면 동작이 아니라 import 경로만 검사한다.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

function walk(dir) {
  const found = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) found.push(...walk(full));
    else if (name.endsWith('.js') || name.endsWith('.jsx')) found.push(full);
  }
  return found;
}

/** import 가 있는 줄만 고른다. 주석 속 단어는 실패로 보지 않는다. */
function importHits(source) {
  const hits = [];
  source.split(/\r?\n/).forEach((text, index) => {
    const found = text.match(/from\s+['"]([^'"]+)['"]/)
      || text.match(/import\s*\(\s*['"]([^'"]+)['"]\s*\)/)
      || text.match(/import\s+['"]([^'"]+)['"]/);
    if (found) hits.push({ line: index + 1, spec: found[1] });
  });
  return hits;
}

function posix(file) {
  return relative(srcRoot, file).replaceAll('\\', '/');
}

describe('키오스크 경계', () => {
  const files = walk(srcRoot);

  it('demo · operator 는 main.jsx 만 가져온다', () => {
    const bad = [];
    for (const file of files) {
      const rel = posix(file);
      if (rel === 'main.jsx') continue;
      if (rel.startsWith('demo/') || rel.startsWith('operator/')) continue;
      const text = readFileSync(file, 'utf8');
      for (const hit of importHits(text)) {
        if (hit.spec.includes('demo/') || hit.spec.includes('operator/')) {
          bad.push(`${rel}:${hit.line} ${hit.spec}`);
        }
      }
    }
    expect(bad, bad.join('\n')).toEqual([]);
  });

  it('읽기(speech)는 듣기(voice)를 가져오지 않는다', () => {
    const bad = [];
    for (const file of files) {
      const rel = posix(file);
      if (!rel.startsWith('kiosk/speech/')) continue;
      const text = readFileSync(file, 'utf8');
      for (const hit of importHits(text)) {
        if (hit.spec.includes('kiosk/voice') || hit.spec.includes('../voice')) {
          bad.push(`${rel}:${hit.line} ${hit.spec}`);
        }
      }
    }
    expect(bad, bad.join('\n')).toEqual([]);
  });

  it('화면(components)은 듣기(voice)를 가져오지 않는다', () => {
    const bad = [];
    for (const file of files) {
      const rel = posix(file);
      if (!rel.startsWith('components/')) continue;
      const text = readFileSync(file, 'utf8');
      for (const hit of importHits(text)) {
        if (hit.spec.includes('kiosk/voice')) {
          bad.push(`${rel}:${hit.line} ${hit.spec}`);
        }
      }
    }
    expect(bad, bad.join('\n')).toEqual([]);
  });
});
