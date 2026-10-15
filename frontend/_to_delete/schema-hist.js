fetch('http://211.233.192.254/api/openapi.json').then(r=>r.json()).then(j=>{
  const schemas = j.components.schemas;
  const path = j.paths['/api/me/market-requests'];
  console.log(JSON.stringify(path?.get?.responses?.['200'], null, 1).slice(0, 800));
  ['MyMarketRequestsOut','VisitGroupOut','MarketRequestOut'].forEach((name) => {
    console.log('\n==', name, '\n', JSON.stringify(schemas[name], null, 1).slice(0, 1800));
  });
});
