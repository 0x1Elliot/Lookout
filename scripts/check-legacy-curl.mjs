import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDemoServer } from '../server.mjs';
import { apiFixtures } from './check-agent-api.mjs';
const run=promisify(execFile);
const server = process.argv[2] ? null : createDemoServer();
const directory = await mkdtemp(join(tmpdir(), 'lookout-legacy-curl-'));
try {
  if (server) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
  }
  const base = process.argv[2] ?? `http://127.0.0.1:${server.address().port}`;
  const { stdout: config } = await run('curl', ['-fsS', '--max-time', '10', base + '/api/config']);
  assert.equal(JSON.parse(config).mode, 'demo', 'Run this compatibility check only against explicit demo mode.');
  const endpoint = base + '/api/agent/workflow';
  let count = 0;
  async function writeFixtures() {
    for (const [name, value] of Object.entries(apiFixtures())) {
      await writeFile(join(directory, name + '.json'), JSON.stringify(value));
    }
  }
  await writeFixtures();
  async function check(expected, name, args = []) {
    const { stdout } = await run('curl', ['-sS', '--max-time', '10', '-o', '/dev/null', '-w', '%{http_code}', ...args, endpoint]);
    assert.equal(Number(stdout), expected, name);
    count++;
    console.log(`${expected} ${name}`);
  }
  const post = name => ['-H', 'Content-Type: application/json', '--data-binary', '@' + join(directory, name + '.json')];
  await check(200, 'read workflow');
  await check(400, 'malformed JSON', ['-H', 'Content-Type: application/json', '--data-binary', '{']);
  await check(415, 'invalid media', ['-H', 'Content-Type: text/plain', '--data', '{}']);
  for (const [name, status] of [
    ['forged-action',400], ['intake',200], ['reconcile',200], ['action',403], ['unsupported-outcome',400],
    ['unknown-intake',200], ['unknown-reconcile',200], ['unsupported-approval',400], ['review',200],
    ['stale-action',409], ['action',200], ['action',200], ['new-action',409],
  ]) await check(status, name, post(name));
  await writeFixtures();
  for (const [name, status] of [['intake',200], ['reconcile',200], ['reject',200], ['action',403]]) {
    await check(status, name, post(name));
  }
  console.log(`All ${count} documented legacy curl requests passed.`);
} finally {
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  await rm(directory, { recursive: true, force: true });
}
