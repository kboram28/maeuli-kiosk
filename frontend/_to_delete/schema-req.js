fetch('http://211.233.192.254/api/openapi.json').then(r=>r.json()).then(j=>{
  const schemas = j.components.schemas;
  const show = (name) => console.log('\n==', name, '\n', JSON.stringify(schemas[name], null, 1));
  show('MarketRequestIn');
  const keys = Object.keys(schemas).filter(k => /RequestItem|MarketRequest|CartItem/.test(k));
  console.log('\nKEYS', keys.join(', '));
  keys.forEach(show);
});
