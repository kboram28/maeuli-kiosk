fetch('http://211.233.192.254/api/openapi.json').then(r=>r.json()).then(j=>{
  const post = j.paths['/api/market/requests'].post;
  console.log(post.summary);
  console.log(post.description || '');
  console.log(JSON.stringify(post, null, 1).slice(0, 2000));
});
