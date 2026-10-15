fetch('http://211.233.192.254/api/openapi.json').then(r=>r.json()).then(j=>{
  const keys = Object.keys(j.paths).filter(p => /market/.test(p));
  console.log(keys.join('\n'));
  const blob = JSON.stringify(j);
  ['OUT_OF_STOCK','NOT_RECEIVED','REQUESTED','마트 전달','수령'].forEach(s => {
    console.log(s, blob.includes(s));
  });
});
