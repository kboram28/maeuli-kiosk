const fs = require('fs');
const t = fs.readFileSync(
  'C:/Users/sdyoo/.cursor/projects/c-projects-maeuli/agent-tools/a587f261-a6dd-4a42-9a15-29bb5a264d40.txt',
  'utf8',
);
for (const id of ['89:1675', '89:1814']) {
  const start = t.indexOf(`id="${id}"`);
  const slice = t.slice(start, start + 25000);
  const texts = [...slice.matchAll(/name="([^"]*(?:팝업|인원|참|바꾸|실패|그대로|확인|닫기|다른)[^"]*)"/g)].map((m) => m[1]);
  console.log('\n==', id);
  console.log([...new Set(texts)].join('\n'));
}
