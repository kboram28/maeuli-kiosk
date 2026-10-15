fetch('http://211.233.192.254/api/openapi.json').then(r=>r.json()).then(j=>{
  const keys = Object.keys(j.paths).filter(p => /completion|help-requests/.test(p));
  console.log(keys.join('\n'));
  const path = Object.keys(j.paths).find(p => p.endsWith('/completion'));
  if (!path) return;
  const post = j.paths[path].post;
  console.log('\nPATH', path, post?.summary);
  const ref = post?.requestBody?.content?.['application/json']?.schema?.$ref || '';
  const name = ref.split('/').pop();
  console.log(JSON.stringify(j.components.schemas[name] || {}, null, 1).slice(0, 1200));
});
