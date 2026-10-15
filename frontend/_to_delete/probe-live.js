const base = 'http://localhost:5173';
const paths = [
  '/api/health',
  '/api/idle-panel',
  '/api/market/visits?limit=5',
  '/api/market/products?limit=2',
  '/api/notices?limit=1',
  '/api/help-requests?limit=1',
  '/api/welfare-programs?limit=1',
];

(async () => {
  for (const path of paths) {
    try {
      const res = await fetch(base + path, { headers: { 'X-Kiosk-Key': 'dev-kiosk-key' } });
      const text = await res.text();
      let brief = text.slice(0, 280).replace(/\s+/g, ' ');
      console.log('\n', res.status, path, '\n', brief);
    } catch (err) {
      console.log('\n FAIL', path, err.message);
    }
  }
})();
