// A made-up Hevy for tests: OAuth with single-use refresh tokens, profile, paged workouts.
import http from 'node:http';
import { sample } from '../public/sample.js';

export function fakeHevy({ unit = 'kg', count = null } = {}) {
  const st = { access: new Set(), refresh: new Set(), codes: new Set(), n: 0, fail: {}, calls: [], expires: 3600 };
  const base = sample().reverse();
  const all = count == null ? base : Array.from({ length: count }, (_, i) => ({ ...base[i % base.length], start: new Date(Date.now() - (i + 1) * 86400000).toISOString() }));
  const raw = all.map((w, i) => ({ id: 'secret-workout-id-' + i, title: w.title, description: 'PRIVATE description', start_time: w.start, end_time: w.start, media: [{ url: 'PRIVATE' }],
    exercises: w.exercises.map((x, k) => ({ index: k, title: x.title, notes: 'PRIVATE knee pain', pinned_notes: [{ content: 'PRIVATE' }], exercise_template_id: x.id, sets: x.sets.map((s, j) => ({ index: j, type: s.type, weight_kg: s.kg, reps: s.reps, rpe: s.rpe })) })) }));
  const issue = () => { const a = 'access' + ++st.n, r = 'refresh' + st.n; st.access.add(a); st.refresh.add(r); return { access_token: a, token_type: 'Bearer', expires_in: st.expires, refresh_token: r, user_id: 'PRIVATE-user', username: 'PRIVATE', profile_pic: 'PRIVATE' }; };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'); let body = ''; for await (const c of req) body += c;
    const send = (s, d, h = {}) => { res.writeHead(s, { 'content-type': 'application/json', ...h }); res.end(d == null ? '' : JSON.stringify(d)); };
    st.calls.push(url.pathname + url.search);
    if (st.fail[url.pathname]) return send(st.fail[url.pathname], null);
    if (url.pathname === '/oauth/authorize') { const c = 'code' + ++st.n; st.codes.add(c); return send(303, null, { location: `${url.searchParams.get('redirect_uri')}?code=${c}&state=${url.searchParams.get('state')}` }); }
    if (url.pathname === '/api/token') {
      const p = new URLSearchParams(body);
      if (p.get('client_id') !== 'id' || p.get('client_secret') !== 'shh') return send(401, {});
      const pool = p.get('grant_type') === 'refresh_token' ? st.refresh : st.codes, v = p.get('refresh_token') || p.get('code');
      return pool.delete(v) ? send(200, issue()) : send(400, {});
    }
    if (!st.access.has((req.headers.authorization || '').replace('Bearer ', ''))) return send(401, {});
    if (url.pathname === '/v1/user/info') return send(200, { data: { username: 'PRIVATE', weight_unit: unit } });
    if (url.pathname === '/v1/workouts') { const p = +url.searchParams.get('page'); return send(200, { page: p, page_count: Math.ceil(raw.length / 10), workouts: raw.slice((p - 1) * 10, p * 10) }); }
    send(404, {});
  });
  return new Promise(ok => server.listen(0, '127.0.0.1', () => { const u = `http://127.0.0.1:${server.address().port}`; ok({ st, url: u, close: () => { server.closeAllConnections(); server.close(); }, env: { HEVY_AUTHORIZE_URL: u + '/oauth/authorize', HEVY_TOKEN_URL: u + '/api/token', HEVY_API: u, HEVY_CLIENT_ID: 'id', HEVY_CLIENT_SECRET: 'shh', COOKIE_KEY: 'k'.repeat(40), CONTACT_NAME: 'Test <Person>', CONTACT_EMAIL: 'test@example.com' } }); }));
}
