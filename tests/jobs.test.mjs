import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";
import { createRequire } from "node:module";

// Execute the real TypeScript handlers; replace only the external Supabase boundary.
function setup({ rights = [], role = 'user', signedIn = true, blocked = false, active = true, dbError = null, updateError = null } = {}) {
  const rows = [
    { jobcode: 'MGR', jobdesc: 'Manager', is_deleted: false, stamp: 'CREATED manager' },
    { jobcode: 'CLK1', jobdesc: 'Clerk 1', is_deleted: false, stamp: 'EDITED manager' },
    { jobcode: 'OLD', jobdesc: 'Archived', is_deleted: true, stamp: 'DELETED manager' },
  ];
  const mutations = [];
  const catalog = rights.map((right_code, i) => ({ right_id: i, right_code, is_active: true }));
  const tables = {
    job: rows,
    app_user: [{ id: 'u1', email: 'user@example.com', role_id: 1, account_status: active ? 'active' : 'pending', is_blocked: blocked }],
    app_role: [{ role_id: 1, role_code: role }],
    role_permission: catalog.map(({ right_id }) => ({ role_id: 1, right_id })),
    user_permission: [],
    rights_catalog: catalog,
  };
  function client(isSession) {
    return {
      auth: { getUser: async () => ({ data: { user: signedIn ? { id: 'u1', email: 'user@example.com' } : null }, error: null }) },
      from(table) {
        let fields, change, mode, one = false;
        const filters = [];
        const query = {
          select(value) {
            fields = value.split(',').map((v) => v.trim());
            if (isSession && table === 'job') assert.ok(fields.every((f) => ['jobcode', 'jobdesc'].includes(f)), 'session select must respect #266 column grants');
            return query;
          },
          eq(key, value) {
            if (isSession && table === 'job') assert.ok(['jobcode', 'jobdesc'].includes(key), 'session filter must respect #266 column grants');
            filters.push((row) => row[key] === value); return query;
          },
          in(key, values) { filters.push((row) => values.includes(row[key])); return query; },
          order() { return query; },
          insert(value) { mode = 'insert'; change = value; return query; },
          update(value) { mode = 'update'; change = value; return query; },
          maybeSingle() { one = true; return query; },
          single() { one = true; return query; },
          then(resolve, reject) {
            return Promise.resolve().then(() => {
              let result = tables[table].filter((row) => filters.every((f) => f(row)));
              if (table === 'job' && dbError) return { data: null, error: dbError };
              if (mode === 'update' && updateError) return { data: null, error: updateError };
              if (mode) {
                assert.ok(isSession, 'all Job mutations must use the authenticated session');
                if (mode === 'insert') {
                  if (rows.some((r) => r.jobcode === change.jobcode)) return { data: null, error: { code: '23505' } };
                  result = [{ ...change, is_deleted: false, stamp: 'CREATED test' }]; rows.push(...result);
                } else {
                  // Mirrors the database child trigger, including hidden active history.
                  if (change.is_deleted === true && result.some((r) => r.jobcode === 'MGR')) return { data: null, error: { code: 'P0001', message: 'private child details' } };
                  result.forEach((row) => Object.assign(row, change, { stamp: 'UPDATED test' }));
                }
                mutations.push({ mode, change });
              }
              const selected = result.map((row) => fields ? Object.fromEntries(fields.map((key) => [key, row[key]])) : { ...row });
              return { data: one ? selected[0] ?? null : selected, error: null };
            }).then(resolve, reject);
          },
        };
        return query;
      },
    };
  }
  const cache = new Map();
  function load(filename) {
    filename = path.resolve(filename);
    if (cache.has(filename)) return cache.get(filename).exports;
    const loadedModule = { exports: {} }; cache.set(filename, loadedModule);
    const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const nativeRequire = createRequire(filename);
    const localRequire = (id) => {
      if (id === '@/lib/supabase/server') return { createClient: async () => client(true) };
      if (id === '@/lib/supabase/admin') return { createAdminClient: () => client(false) };
      if (id.startsWith('@/')) return load(path.join(process.cwd(), id.slice(2) + '.ts'));
      return nativeRequire(id);
    };
    vm.runInThisContext(`(function(require,module,exports){${compiled}\n})`, { filename })(localRequire, loadedModule, loadedModule.exports);
    return loadedModule.exports;
  }
  return { load, rows, mutations };
}

async function call(fixture, method = 'GET', { body, code, query = '', raw } = {}) {
  const route = code === undefined ? 'app/api/jobs/route.ts' : 'app/api/jobs/[jobcode]/route.ts';
  const request = new Request(`http://localhost/api/jobs${code === undefined ? '' : '/' + code}${query}`, {
    method, ...(body !== undefined || raw !== undefined ? { body: raw ?? JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}),
  });
  const response = await fixture.load(route)[method](request, { params: Promise.resolve({ jobcode: code }) });
  assert.equal(response.headers.get('cache-control'), 'no-store');
  return { status: response.status, body: await response.json() };
}

test('any Job right admits active search, without User audit metadata', async () => {
  for (const right of ['add_job', 'edit_job', 'delete_job']) {
    const fixture = setup({ rights: [right] });
    const result = await call(fixture);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.jobs, [{ jobcode: 'MGR', jobdesc: 'Manager' }, { jobcode: 'CLK1', jobdesc: 'Clerk 1' }]);
    assert.equal(result.body.permissions.canViewMetadata, false);
    assert.equal(result.body.permissions.canViewDeleted, false);
    assert.equal(result.body.permissions.canRestore, false);
    assert.deepEqual((await call(fixture, 'GET', { query: '?q=CLERK' })).body.jobs, [{ jobcode: 'CLK1', jobdesc: 'Clerk 1' }]);
    assert.equal((await call(fixture, 'GET', { query: '?q=absent' })).body.jobs.length, 0);
  }
});

test('direct handlers reject missing action rights before touching Job rows', async () => {
  for (const rights of [[], ['add_product']]) {
    const fixture = setup({ rights });
    for (const [method, options] of [['GET', {}], ['POST', { body: { jobcode: 'NEW', jobdesc: 'New' } }], ['PATCH', { code: 'CLK1', body: { jobdesc: 'Changed' } }], ['DELETE', { code: 'CLK1' }], ['POST', { code: 'OLD' }]]) {
      assert.equal((await call(fixture, method, options)).status, 403);
    }
    assert.equal(fixture.mutations.length, 0);
  }
  assert.equal((await call(setup({ rights: ['edit_job'] }), 'POST', { body: { jobcode: 'NEW', jobdesc: 'New' } })).status, 403);
  assert.equal((await call(setup({ rights: ['add_job'] }), 'PATCH', { code: 'CLK1', body: { jobdesc: 'New' } })).status, 403);
  assert.equal((await call(setup({ rights: ['edit_job'] }), 'DELETE', { code: 'CLK1' })).status, 403);
});

test('unauthenticated, pending and blocked accounts cannot read or mutate', async () => {
  for (const options of [{ signedIn: false }, { blocked: true }, { active: false }]) {
    const fixture = setup({ rights: ['add_job', 'edit_job', 'delete_job'], ...options });
    for (const [method, args] of [['GET', {}], ['POST', { body: { jobcode: 'NEW', jobdesc: 'New' } }], ['PATCH', { code: 'CLK1', body: { jobdesc: 'New' } }], ['DELETE', { code: 'CLK1' }], ['POST', { code: 'OLD' }]]) {
      assert.equal((await call(fixture, method, args)).status, options.signedIn === false ? 401 : 403);
    }
    assert.equal(fixture.mutations.length, 0);
  }
});

test('inactive/all listings and restore require both administrative role and delete_job', async () => {
  for (const role of ['user', 'admin', 'superadmin']) {
    for (const right of ['edit_job', 'delete_job']) {
      const fixture = setup({ role, rights: [right] });
      const allowed = role !== 'user' && right === 'delete_job';
      for (const status of ['inactive', 'all']) {
        const response = await call(fixture, 'GET', { query: `?status=${status}` });
        assert.equal(response.status, allowed ? 200 : 403);
        if (allowed) {
          assert.equal(response.body.jobs.length, status === 'inactive' ? 1 : 3);
          assert.ok(response.body.jobs.every((row) => 'stamp' in row && 'is_deleted' in row));
        }
      }
      assert.equal((await call(fixture, 'POST', { code: 'OLD' })).status, allowed ? 200 : 403);
    }
  }
});

test('create/edit validate schema limits, immutable code and extra/malformed input', async () => {
  const fixture = setup({ rights: ['add_job', 'edit_job'] });
  for (const body of [null, [], {}, { jobcode: 'ABCDE', jobdesc: 'New' }, { jobcode: 'N', jobdesc: 'x'.repeat(21) }, { jobcode: 123, jobdesc: 'New' }, { jobcode: 'N', jobdesc: ' ' }, { jobcode: 'N', jobdesc: 'New', stamp: 'forged' }, { jobcode: 'N', jobdesc: 'New', is_deleted: true }]) {
    assert.equal((await call(fixture, 'POST', { body })).status, 400);
  }
  assert.equal((await call(fixture, 'POST', { raw: '{' })).status, 400);
  for (const body of [{ jobcode: 'NEW', jobdesc: 'Changed' }, { jobdesc: '' }, { jobdesc: 'x'.repeat(21) }, { jobdesc: 'New', is_deleted: true }]) {
    assert.equal((await call(fixture, 'PATCH', { code: 'CLK1', body })).status, 400);
  }
  assert.equal((await call(fixture, 'PATCH', { code: 'CLK1', raw: '{' })).status, 400);
  assert.equal(fixture.mutations.length, 0);
  const created = await call(fixture, 'POST', { body: { jobcode: ' NEW ', jobdesc: ' New job ' } });
  assert.equal(created.status, 201);
  assert.deepEqual(created.body.job, { jobcode: 'NEW', jobdesc: 'New job' });
  const updated = await call(fixture, 'PATCH', { code: 'NEW', body: { jobdesc: 'x'.repeat(20) } });
  assert.equal(updated.status, 200);
  assert.deepEqual(updated.body.job, { jobcode: 'NEW', jobdesc: 'x'.repeat(20) });
  assert.equal((await call(fixture, 'POST', { body: { jobcode: 'NEW', jobdesc: 'Duplicate' } })).status, 409);
  assert.equal((await call(fixture, 'PATCH', { code: 'OLD', body: { jobdesc: 'Changed' } })).status, 404);
});

test('soft delete preserves active history and returns safe conflicts; restore preserves keys', async () => {
  const fixture = setup({ role: 'admin', rights: ['delete_job', 'edit_job', 'add_job'] });
  const denied = await call(fixture, 'DELETE', { code: 'MGR' });
  assert.equal(denied.status, 409);
  assert.ok(!JSON.stringify(denied.body).includes('private child'));
  assert.equal(fixture.rows[0].is_deleted, false);
  assert.equal((await call(fixture, 'DELETE', { code: 'CLK1' })).status, 200);
  assert.equal(fixture.rows.find((row) => row.jobcode === 'CLK1').is_deleted, true);
  assert.equal((await call(fixture, 'DELETE', { code: 'CLK1' })).status, 409);
  assert.equal((await call(fixture, 'POST', { code: 'CLK1' })).status, 200);
  assert.equal(fixture.rows.find((row) => row.jobcode === 'CLK1').is_deleted, false);
  assert.equal((await call(fixture, 'POST', { code: 'CLK1' })).status, 409);
  assert.equal(fixture.rows.length, 3);
  const created = await call(fixture, 'POST', { body: { jobcode: 'TEST', jobdesc: 'Test' } });
  assert.equal(created.status, 201);
  assert.equal(created.body.job.stamp, 'CREATED test');
  assert.equal(created.body.job.is_deleted, false);
});

test('User delete responses never expose audit metadata', async () => {
  const result = await call(setup({ rights: ['delete_job'] }), 'DELETE', { code: 'CLK1' });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.job, { jobcode: 'CLK1', jobdesc: 'Clerk 1' });
});

test('invalid filters, route keys and unexpected mutation bodies are rejected', async () => {
  const fixture = setup({ role: 'admin', rights: ['add_job', 'edit_job', 'delete_job'] });
  for (const query of ['?status=bad', '?status=all&status=active', '?includeDeleted=true', '?q=one&q=two', '?stamp=true']) {
    assert.equal((await call(fixture, 'GET', { query })).status, 400);
  }
  for (const code of ['', 'ABCDE']) assert.equal((await call(fixture, 'DELETE', { code })).status, 400);
  assert.equal((await call(fixture, 'DELETE', { code: 'CLK1', body: { jobdesc: 'forged' } })).status, 400);
  assert.equal((await call(fixture, 'POST', { code: 'OLD', raw: '{' })).status, 400);
  for (const method of ['DELETE', 'POST', 'PATCH']) assert.equal((await call(fixture, method, { code: 'MISS', ...(method === 'PATCH' ? { body: { jobdesc: 'New' } } : {}) })).status, 404);
  assert.equal(fixture.mutations.length, 0);
});

test('database permission, duplicate and deployment failures use safe status responses', async () => {
  for (const [code, status] of [['42501', 403], ['23505', 409], ['23503', 409], ['PGRST205', 503]]) {
    const result = await call(setup({ rights: ['add_job'], dbError: { code, message: 'private DB details' } }), 'POST', { body: { jobcode: 'NEW', jobdesc: 'New' } });
    assert.equal(result.status, status);
    assert.ok(!JSON.stringify(result.body).includes('private DB details'));
  }
});

test('PATCH maps the locked-row inactive guard to a safe conflict after an active lookup', async () => {
  const fixture = setup({
    role: 'admin', rights: ['edit_job', 'delete_job'],
    updateError: { code: '55000', message: 'private inactive row details' },
  });
  const result = await call(fixture, 'PATCH', { code: 'CLK1', body: { jobdesc: 'Changed' } });
  assert.equal(result.status, 409);
  assert.ok(!JSON.stringify(result.body).includes('private inactive row details'));
  assert.equal(fixture.rows.find((row) => row.jobcode === 'CLK1').jobdesc, 'Clerk 1');
  assert.equal(fixture.mutations.length, 0);
});
