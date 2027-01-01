import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { checkCandidate, checkHistory } from './verify-release.mjs';

test('the local guest preview has both installs and a test database before Chrome starts', () => {
  const [verify] = readFileSync('.github/workflows/frontend.yml', 'utf8').split('\n  publish:');
  const preview = verify.indexOf('node frontend/scripts/verify-public.mjs "$project"');
  assert.ok(preview >= 0, 'Missing local guest preview check');
  // preview-guest imports backend/scripts/local-guest.mjs, which resolves
  // esbuild and postgres from backend/node_modules, even on a frontend build.
  const setup = verify.slice(0, preview);
  assert.match(setup, /- run: npm ci --prefix backend\s/);
  assert.match(setup, /- run: npm ci --prefix frontend\s/);
  assert.match(setup, /export NEXUS_TEST_DATABASE_URL\s/);
  assert.match(setup, /export NEXUS_TEST_DATABASE_URL[\s\S]+showcase-data\.mjs seed --mock[\s\S]+showcase\.test\.mjs/);
  assert.doesNotMatch(setup, /SHOWCASE_OPENAI_KEY|seed --live/);
});

test('only a verified push can release the guest build', () => {
  assert.equal(JSON.parse(readFileSync('vercel.json')).git.deploymentEnabled, false);
  const yaml = readFileSync('.github/workflows/frontend.yml', 'utf8');
  const [verify, publish] = yaml.split('\n  publish:');
  assert.doesNotMatch(verify, /secrets\./);
  assert.match(publish, /needs: verify\s+if: github.event_name == 'push' && github.ref == 'refs\/heads\/main'/);
  let position = -1;
  for (const step of ['release-guest.sh stage', 'release-guest.sh backend', 'verify-release.mjs stage',
    'release-guest.sh promote', 'verify-public.mjs', 'release-guest.sh recover']) {
    const next = publish.indexOf(step);
    assert.ok(next > position, step);
    position = next;
  }
});

test('accept only the reviewed guest baseline and ordered upgrades before Edge deploys', () => {
  const rows = readdirSync('supabase/migrations').filter(f => f.endsWith('.sql')).sort()
    .map(f => ({ local: f.slice(0, 14), remote: f.slice(0, 14) }));
  checkHistory(rows, true);
  assert.throws(() => checkHistory([...rows, { local: '', remote: 'unknown' }], false));
  rows.at(-1).remote = '';
  checkHistory(rows, false);
  assert.throws(() => checkHistory(rows, true));
  rows.at(-2).remote = '';
  checkHistory(rows, false);
  assert.throws(() => checkHistory(rows, true));
  rows.at(-1).remote = rows.at(-1).local;
  assert.throws(() => checkHistory(rows, false), /Unexpected migration history/);
  rows.at(-1).remote = '';
  rows[1].remote = '';
  assert.throws(() => checkHistory(rows, false), /Unexpected migration history/);
  rows[0].remote = '';
  assert.throws(() => checkHistory(rows, false));
});

test('the staged site must serve the tested files and a matching backend with automatic AI disabled', async () => {
  const revision = 'a'.repeat(40);
  const files = new Map([['/index.html', Buffer.from('home')], ['/assets/main.js', Buffer.from('app')]]);
  const get = async (path, headers, options) => {
    if (path === '/api/ping') return Response.json({ status: 'ok', database: 'supabase', aiEnabled: false },
      { headers: { 'x-nexusdesk-revision': revision } });
    if (path === '/api/tickets' || path === '/api/showcase') {
      if (path === '/api/showcase') assert.deepEqual(options, {method:'POST', body:'{}'});
      assert.equal(headers['x-nexusdesk'], 'workspace');
      return Response.json({ message: 'Open a workspace first.' }, { status: 401 });
    }
    return new Response(files.get(path) ?? 'home');
  };
  await checkCandidate(get, files, revision);
  await checkCandidate((path, ...args) => path === '/api/ping'
    ? Response.json({status:'ok', database:'supabase', aiEnabled:true, aiMode:'manual'},
      {headers:{'x-nexusdesk-revision':revision}}) : get(path, ...args), files, revision);
  await assert.rejects(checkCandidate(get, files, 'b'.repeat(40)), /revision mismatch/);
  for (const [path, result] of [
    ['/', new Response('NOT_FOUND', { status: 404 })],
    ['/try/tickets', new Response('wrong page')],
    ['/try/showcase', new Response('wrong page')],
    ['/api/showcase', Response.json({mode:'live'})],
    ['/assets/main.js', new Response('old')],
    ['/api/ping', new Response('paused', { status: 502 })],
    ['/api/ping', Response.json({ status: 'ok', database: 'supabase', aiEnabled: true })],
    ['/api/tickets', Response.json([])],
  ]) {
    await assert.rejects(checkCandidate((p, h, options) => p === path ? result : get(p, h, options), files, revision));
  }
});

// Exercise the real shell branches with local substitutes for every remote operation.
function rehearse(action, live, head = 'current', post = 'ok') {
  const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
  const stub = `
    gh() { echo "$HEAD_TEST"; }
    curl() {
      if [[ "$*" == *candidate.vercel.app* ]]; then echo dpl_new; return; fi
      if [[ "$*" == *nexusdesk-ebon.vercel.app* ]]; then echo "$LIVE"; return; fi
      [[ "$*" == *"--request POST"* && "$*" == *"Authorization: Bearer test"* && "$*" == *"--fail"* ]] || return 1
      [[ "$*" == *"Content-Type: application/json"* && "$*" == *"--data {}"* ]] || return 1
      local url="\${!#}"
      echo "$url" >&2
      if [[ "$POST_TEST" == denied ]]; then return 22; fi
      if [[ "$POST_TEST" == pending ]]; then return 0; fi
      case "$url" in
        "https://api.vercel.com/v10/projects/prj_test/promote/dpl_new?teamId=team_test") LIVE=dpl_new ;;
        "https://api.vercel.com/v1/projects/prj_test/rollback/dpl_old?teamId=team_test") LIVE=dpl_old ;;
        *) return 1 ;;
      esac
    }
    jq() { cat; }
    sleep() { :; }
    vercel() {
      if [[ "$1" == deploy ]]; then echo "$STAGED_URL"; return; fi
      # The pinned CLI requests /v2/user before promoting or rolling back.
      echo 'Error: User not found. (404)' >&2
      return 1
    }
    source scripts/release-guest.sh "$1"
  `;
  const result = spawnSync(bash, ['-c', stub, 'test', action], { encoding: 'utf8', env: {
    PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HEAD_TEST: head, LIVE: live,
    GITHUB_REF: 'refs/heads/main', GITHUB_SHA: 'current', GITHUB_EVENT_NAME: 'push',
    GITHUB_OUTPUT: '/dev/null', GITHUB_STEP_SUMMARY: '/dev/null', GITHUB_REPOSITORY: 'test/example',
    PUBLIC_URL: 'https://nexusdesk-ebon.vercel.app', STAGED_URL: 'https://candidate.vercel.app',
    CANDIDATE: 'dpl_new', PREVIOUS: 'dpl_old', VERCEL_ORG_ID: 'team_test', VERCEL_PROJECT_ID: 'prj_test',
    VERCEL_TOKEN: 'test', POST_TEST: post,
  } });
  if (result.error) throw result.error;
  return result;
}

test('use project-scoped promotion and rollback without a user lookup', () => {
  for (const action of ['stage', 'promote']) {
    const result = rehearse(action, 'dpl_old');
    assert.equal(result.status, 0, result.stderr);
    if (action === 'promote') assert.match(result.stderr, /promote\/dpl_new/);
  }
  const restored = rehearse('recover', 'dpl_new');
  assert.equal(restored.status, 0, restored.stderr);
  assert.match(restored.stderr, /rollback\/dpl_old/);
  assert.notEqual(rehearse('promote', 'dpl_old', 'current', 'denied').status, 0);
  assert.notEqual(rehearse('promote', 'dpl_old', 'current', 'pending').status, 0);
});

test('stop stale promotions and roll back only when the failed release owns the domain', () => {
  for (const action of ['stage', 'promote']) {
    const stale = rehearse(action, 'dpl_old', 'newer');
    assert.notEqual(stale.status, 0);
    assert.doesNotMatch(stale.stderr, /promote/);
  }
  const unrelated = rehearse('promote', 'dpl_other');
  assert.notEqual(unrelated.status, 0);
  assert.doesNotMatch(unrelated.stderr, /promote/);
  assert.doesNotMatch(rehearse('recover', 'dpl_other').stderr, /rollback/);
  assert.doesNotMatch(rehearse('recover', 'dpl_old').stderr, /rollback/);
});
