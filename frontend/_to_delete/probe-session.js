const base = 'http://localhost:5173';
const headers = { 'Content-Type': 'application/json', 'X-Kiosk-Key': 'dev-kiosk-key' };

(async () => {
  const started = await fetch(base + '/api/sessions', {
    method: 'POST',
    headers,
    body: JSON.stringify({ trigger: 'touch' }),
  });
  const session = await started.json();
  console.log('session', started.status, session.identity_status, Boolean(session.session_token));
  const auth = { ...headers, Authorization: `Bearer ${session.session_token}` };
  const paths = [
    '/api/market/visits?limit=1',
    '/api/market/products?limit=1',
    '/api/notices?limit=1',
    '/api/welfare-programs?limit=1',
    '/api/me/market-requests',
    '/api/me/help-applications?limit=1',
    '/api/market/cart',
  ];
  for (const path of paths) {
    const res = await fetch(base + path, { headers: auth });
    const text = await res.text();
    console.log(res.status, path, text.slice(0, 220).replace(/\s+/g, ' '));
  }
})();
