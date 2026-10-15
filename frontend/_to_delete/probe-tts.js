fetch('http://211.233.192.254/api/openapi.json').then(r=>r.json()).then(j=>{
  for (const path of ['/api/tts','/api/ai/chat','/api/notices/{notice_id}/playback-events','/api/notices/{noticeId}/playback-events']) {
    console.log(path, Boolean(j.paths[path]), j.paths[path] ? Object.keys(j.paths[path]).join(',') : '');
  }
  const keys = Object.keys(j.paths).filter(p => /tts|chat|playback/.test(p));
  console.log('matches', keys.join(' | '));
  const tts = j.paths['/api/tts'];
  if (tts?.post) {
    const ref = tts.post.requestBody?.content?.['application/json']?.schema?.$ref || '';
    const name = ref.split('/').pop();
    console.log('tts schema', name, JSON.stringify(j.components.schemas[name]||{}, null, 0).slice(0, 500));
    const outRef = tts.post.responses?.['200']?.content?.['application/json']?.schema?.$ref || '';
    const outName = outRef.split('/').pop();
    console.log('tts out', outName, JSON.stringify(j.components.schemas[outName]||{}, null, 0).slice(0, 500));
  }
  const play = j.paths['/api/notices/{notice_id}/playback-events'] || j.paths['/api/notices/{noticeId}/playback-events'];
  const playPath = Object.keys(j.paths).find(p => p.includes('playback'));
  console.log('play path', playPath);
  if (playPath) {
    const post = j.paths[playPath].post;
    const ref = post?.requestBody?.content?.['application/json']?.schema?.$ref || '';
    const name = ref.split('/').pop();
    console.log('play schema', name, JSON.stringify(j.components.schemas[name]||{}, null, 0).slice(0, 700));
  }
});
