fetch('http://211.233.192.254/api/openapi.json').then(r=>r.json()).then(j=>{
  const post = j.paths['/api/ai/chat'].post;
  console.log(JSON.stringify(post, null, 1).slice(0, 1800));
  const schemas = j.components.schemas;
  const names = Object.keys(schemas).filter(n => /Chat|Ai|Tts/i.test(n));
  console.log('names', names.join(', '));
  names.forEach(n => console.log('\n==', n, '\n', JSON.stringify(schemas[n], null, 1).slice(0, 900)));
});
