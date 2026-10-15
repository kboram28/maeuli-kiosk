const fs = require('fs');
const t = fs.readFileSync(
  'C:/Users/sdyoo/.cursor/projects/c-projects-maeuli/agent-tools/a587f261-a6dd-4a42-9a15-29bb5a264d40.txt',
  'utf8',
);
const ids = ['89:1391', '89:1675', '89:1814', '85:1352', '85:1606', '85:1734', '85:1862', '85:1962'];
for (const id of ids) {
  const start = t.indexOf(`id="${id}"`);
  if (start < 0) { console.log('\nMISSING', id); continue; }
  const slice = t.slice(start, start + 8000);
  const texts = [...slice.matchAll(/<text id="[^"]+" name="([^"]+)"/g)].map((m) => m[1]);
  console.log('\n==', id);
  console.log(texts.slice(0, 40).join('\n'));
}
