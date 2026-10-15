const base = 'http://localhost:5173';
const key = { 'X-Kiosk-Key': 'dev-kiosk-key', 'Content-Type': 'application/json' };

async function main() {
  const s = await fetch(base + '/api/sessions', {
    method: 'POST', headers: key, body: JSON.stringify({ trigger: 'touch' }),
  }).then((r) => r.json());
  const h = { 'X-Kiosk-Key': 'dev-kiosk-key', Authorization: 'Bearer ' + s.session_token };
  const paths = [
    '/api/me/help-requests?limit=5',
    '/api/help-requests?limit=2',
  ];
  for (const p of paths) {
    const r = await fetch(base + p, { headers: h });
    const t = await r.text();
    console.log('\n==', r.status, p);
    console.log(t.slice(0, 900));
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
