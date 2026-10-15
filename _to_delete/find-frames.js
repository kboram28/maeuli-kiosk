const fs = require('fs');
const t = fs.readFileSync(
  'C:/Users/sdyoo/.cursor/projects/c-projects-maeuli/agent-tools/a587f261-a6dd-4a42-9a15-29bb5a264d40.txt',
  'utf8',
);
const re = /<(frame|text|section) id="([^"]+)" name="([^"]+)"/g;
let m;
const hits = [];
while ((m = re.exec(t))) {
  const name = m[3];
  if (/v0\.5|S-18|결과|취소|잠금|겹침|다 참|교체|날짜 오류/.test(name)) {
    hits.push(`${m[1]}\t${m[2]}\t${name}`);
  }
}
console.log(hits.join('\n'));
