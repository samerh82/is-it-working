// A made-up Hevy for tests: OAuth with single-use refresh tokens, profile, paged workouts.
import http from 'node:http';
import { sample, sampleRoutines, sampleBody, sampleMuscles } from '../web/sample.js';

export function fakeHevy({ unit = 'kg', count = null } = {}) {
  const st = { access: new Set(), refresh: new Set(), codes: new Set(), n: 0, fail: {}, calls: [], expires: 3600 };
  const base = sample().reverse();
  const all = count == null ? base : Array.from({ length: count }, (_, i) => ({ ...base[i % base.length], start: new Date(Date.now() - (i + 1) * 86400000).toISOString() }));
  const raw = all.map((w, i) => ({ id: 'secret-workout-id-' + i, title: w.title, routine_id: w.routine, description: 'PRIVATE description', start_time: w.start, end_time: w.start, media: [{ url: 'PRIVATE' }],
    exercises: w.exercises.map((x, k) => ({ index: k, title: x.title, notes: 'PRIVATE knee pain', pinned_notes: [{ content: 'PRIVATE' }], exercise_template_id: x.id, sets: x.sets.map((s, j) => ({ index: j, type: s.type, weight_kg: s.kg, reps: s.reps, rpe: s.rpe })) })) }));
  st.routines = sampleRoutines().map(r => ({ ...r, folder_id: 7, updated_at: '2026-12-01T00:00:00Z', created_at: '2026-01-01T00:00:00Z', exercises: r.exercises.map((x, i) => ({ index: i, title: x.title, rest_seconds: 90, notes: 'PRIVATE', pinned_notes: [{ id: 'n' + i, content: 'PRIVATE note', created_at: '2026-01-01' }],
    exercise_template_id: x.exercise_template_id, superset_id: i, sets: x.sets.map((s, j) => ({ index: j, type: s.type, weight_kg: s.weight_kg, reps: s.rep_range ? null : 8, rep_range: s.rep_range, distance_meters: null, duration_seconds: null, custom_metric: null })) })) }));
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
    if (url.pathname === '/v1/exercise_templates') return send(200, { page: 1, page_count: 1, exercise_templates: [...sampleMuscles()].map(([id, [m, h]]) => ({ id, title: id, type: 'weight_reps', primary_muscle_group: m, secondary_muscle_groups: h, is_custom: false })) });
    if (url.pathname === '/v1/body_measurements') { const all = sampleBody().map(m => ({ date: m.date, weight_kg: m.kg, waist: m.cm, fat_percent: 99, hips: null, picture_url: 'PRIVATE' })), p = +url.searchParams.get('page'), size = st.bodySize || 10; return send(200, { page: p, page_count: Math.ceil(all.length / size), body_measurements: all.slice((p - 1) * size, p * size) }); }
    if (url.pathname === '/v1/routines') { const p = +url.searchParams.get('page'); return send(200, { page: p, page_count: 1, routines: st.routines.slice((p - 1) * 10, p * 10) }); }
    const m = url.pathname.match(/^\/v1\/routines\/(.+)$/), i = m ? st.routines.findIndex(r => r.id === m[1]) : -1;
    if (i >= 0 && req.method === 'GET') { if (st.failReadBack && st.puts) return send(500, {}); return send(200, { routine: st.routines[i] }); }
    if (i >= 0 && req.method === 'PUT') {
      if (st.failPut) return send(st.failPut, {});
      const old = st.routines[i], b = JSON.parse(body).routine;
      if (b.exercises.some(x => x.sets.some(s => s.rep_range === null))) return send(400, { error: 'Expected object, received null' });
      st.puts = (st.puts || 0) + 1;
      st.routines[i] = { ...old, title: b.title, folder_id: b.folder_id, updated_at: new Date(Date.now() + st.puts).toISOString(), exercises: b.exercises.map((x, k) => ({ index: k, title: old.exercises.find(o => o.exercise_template_id === x.exercise_template_id).title, exercise_template_id: x.exercise_template_id, superset_id: x.superset_id, rest_seconds: st.spoil ? 0 : x.rest_seconds,
        notes: x.pinned_notes.map(n => n.content).join('\n') && 'PRIVATE', pinned_notes: x.pinned_notes.map((n, q) => ({ id: 'new' + st.puts + k + q, content: n.content, created_at: 'now' })), sets: x.sets.map((s, j) => ({ index: j, rep_range: null, ...s })) })) };
      return send(200, { routine: [st.routines[i]] });
    }
    send(404, {});
  });
  return new Promise(ok => server.listen(0, '127.0.0.1', () => { const u = `http://127.0.0.1:${server.address().port}`; ok({ st, url: u, close: () => { server.closeAllConnections(); server.close(); }, env: { HEVY_AUTHORIZE_URL: u + '/oauth/authorize', HEVY_TOKEN_URL: u + '/api/token', HEVY_API: u, HEVY_CLIENT_ID: 'id', HEVY_CLIENT_SECRET: 'shh', SEND: 'on', COOKIE_KEY: 'k'.repeat(40), CONTACT_NAME: 'Test <Person>', CONTACT_EMAIL: 'test@example.com' } }); }));
}
