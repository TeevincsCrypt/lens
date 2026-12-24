// End-to-end check of SIWS sign-in, strategy creation and follow guards against a running
// server with a database. Usage: BASE=http://localhost:3101 node test/e2e-auth.mjs
import nacl from 'tweetnacl';
import bs58 from 'bs58';

const BASE = process.env.BASE ?? 'http://localhost:3000';
const origin = { origin: BASE, 'content-type': 'application/json' };
const kp = nacl.sign.keyPair();
const address = bs58.encode(kp.publicKey);
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exit(1); } console.log('ok  ', m); };

let r = await fetch(`${BASE}/api/auth/nonce`, { method: 'POST', headers: origin, body: JSON.stringify({ address }) });
assert(r.ok, 'nonce issued');
const { message, challenge } = await r.json();
assert(message.includes(address) && message.includes('does not create a transaction'), 'message names wallet and states no transaction');

const badSig = bs58.encode(nacl.sign.detached(new TextEncoder().encode(message + 'x'), kp.secretKey));
r = await fetch(`${BASE}/api/auth/verify`, { method: 'POST', headers: origin, body: JSON.stringify({ challenge, signature: badSig }) });
assert(r.status === 401, 'tampered signature rejected');

const sig = bs58.encode(nacl.sign.detached(new TextEncoder().encode(message), kp.secretKey));
r = await fetch(`${BASE}/api/auth/verify`, { method: 'POST', headers: origin, body: JSON.stringify({ challenge, signature: sig }) });
assert(r.ok, 'valid signature accepted');
const cookie = r.headers.get('set-cookie').split(';')[0];
assert(/HttpOnly/i.test(r.headers.get('set-cookie')), 'session cookie is HttpOnly');

r = await fetch(`${BASE}/api/auth/verify`, { method: 'POST', headers: origin, body: JSON.stringify({ challenge, signature: sig }) });
assert(r.status === 401, 'replayed challenge rejected (nonce single-use)');

r = await fetch(`${BASE}/api/auth/session`, { headers: { cookie } });
assert((await r.json()).wallet === address, 'session resolves to wallet');

r = await fetch(`${BASE}/api/strategies`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: 'x' }) });
assert(r.status === 403, 'cross-origin POST rejected');

const slug = `e2e-${Date.now().toString(36)}`;
r = await fetch(`${BASE}/api/strategies`, { method: 'POST', headers: { ...origin, cookie }, body: JSON.stringify({ name: 'E2E Strategy', slug, style: 'swing', description: 'test' }) });
assert(r.status === 201, 'strategy created for signed-in wallet');
r = await fetch(`${BASE}/api/strategies`, { method: 'POST', headers: { ...origin, cookie }, body: JSON.stringify({ name: 'Second', slug: slug + 'b', style: 'swing' }) });
assert(r.status === 409, 'second active strategy for same wallet rejected');
r = await fetch(`${BASE}/strategies/${slug}`, { headers: { cookie } });
const html = await r.text();
assert(r.ok && html.includes('Indexing on-chain history'), 'creator sees indexing progress, no metrics');
r = await fetch(`${BASE}/api/strategies`);
const list = (await r.json()).strategies;
assert(list.some((s) => s.slug === slug && s.metrics === null && s.verification === 'indexing'), 'listed as indexing with metrics hidden');
r = await fetch(`${BASE}/api/follows`, { method: 'POST', headers: { ...origin, cookie }, body: JSON.stringify({ slug, allocationUsd: 100, sizing: 'proportional', maxTradeUsd: 20 }) });
assert(r.status === 400, 'follow without accepting the profit share is rejected');
r = await fetch(`${BASE}/api/follows`, { method: 'POST', headers: { ...origin, cookie }, body: JSON.stringify({ slug, allocationUsd: 100, sizing: 'proportional', maxTradeUsd: 20, acceptedFees: true }) });
assert([409, 503].includes(r.status), 'cannot follow your own strategy (503 if the treasury is unset)');
r = await fetch(`${BASE}/api/strategies`, { method: 'POST', headers: origin, body: JSON.stringify({ name: 'x' }) });
assert(r.status === 401, 'unauthenticated create rejected');
console.log('all checks passed');
