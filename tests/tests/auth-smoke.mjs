import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'panel-auth-'));
const cases = [
  { name: 'named', env: { AGENT_PANEL_TOKENS: 'owner:alpha-test,agent-b:beta-test', AGENT_PANEL_TOKEN: 'obsolete-test' }, allowed: [['alpha-test','owner'], ['beta-test','agent-b']], denied: ['obsolete-test'] },
  { name: 'legacy', env: { AGENT_PANEL_TOKEN: 'old-test' }, allowed: [['old-test','legacy']], denied: ['beta-test'] },
  { name: 'temporary', env: {}, allowed: [], denied: ['old-test'] },
];

async function wsAuth(port, token, sessionId) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const timeout = setTimeout(() => { ws.terminate(); reject(new Error('WS timeout')); }, 2000);
    ws.on('open', () => ws.send(JSON.stringify({ type: 'auth', token, sessionId })));
    ws.on('error', reject);
    ws.on('close', (code) => { clearTimeout(timeout); resolve(code); });
  });
}

try {
  for (const [i, testCase] of cases.entries()) {
    const port = 39000 + process.pid % 10000 + i;
    const auditLog = path.join(temp, `${testCase.name}.jsonl`);
    const child = spawn(process.execPath, ['dist/server/index.js'], { env: { ...process.env, AGENT_PANEL_TOKENS: '', AGENT_PANEL_TOKEN: '', ...testCase.env, PROJECTS_ROOT: temp, AUDIT_LOG: auditLog, HOST: '127.0.0.1', PORT: String(port), NODE_ENV: 'production' }, stdio: ['ignore','pipe','pipe'] });
    let output = '';
    child.stdout.on('data', (data) => { output += data; });
    child.stderr.on('data', (data) => { output += data; });
    try {
      let ready = false;
      for (let n = 0; n < 100; n++) {
        if (output.includes(`127.0.0.1:${port}`)) { ready = true; break; }
        if (child.exitCode !== null) break;
        await delay(30);
      }
      assert.ok(ready, `server did not start: ${output}`);
      if (testCase.name === 'temporary') {
        const token = output.match(/  ([a-f0-9]{48})/)?.[1];
        assert.ok(token, 'temporary token printed');
        testCase.allowed.push([token, 'temporary']);
      }
      for (const [token, actor] of testCase.allowed) {
        const response = await fetch(`http://127.0.0.1:${port}/api/ping`, { headers: { authorization: `Bearer ${token}` } });
        assert.equal(response.status, 200);
        assert.equal(await wsAuth(port, token, 'no-such-session'), 4004);
        const action = await fetch(`http://127.0.0.1:${port}/api/files`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({path: `${actor}.txt`,kind:'file'}) });
        assert.equal(action.status, 200);
      }
      for (const token of testCase.denied) {
        assert.equal((await fetch(`http://127.0.0.1:${port}/api/ping`, { headers: { authorization: `Bearer ${token}` } })).status, 401);
        assert.equal(await wsAuth(port, token, 'no-such-session'), 4001);
      }
      await delay(100);
      const audit = fs.readFileSync(auditLog, 'utf8').trim().split('\n').map(JSON.parse);
      for (const [, actor] of testCase.allowed) {
        assert.ok(audit.some((e) => e.action === 'file.create' && e.actor === actor), `file action missing ${actor}`);
      }
      assert.ok(audit.some((e) => e.action === 'auth.fail' && e.actor === 'unknown'));
      assert.ok(audit.some((e) => e.action === 'ws.auth.fail' && e.actor === 'unknown'));
      for (const [token] of testCase.allowed) assert.ok(!fs.readFileSync(auditLog, 'utf8').includes(token), 'secret leaked in audit');
      console.log(`${testCase.name}: API, WS, attribution and audit redaction OK`);
    } finally {
      child.kill('SIGTERM');
      await new Promise((resolve) => child.once('exit', resolve));
    }
  }
} finally {
  fs.rmSync(temp, { recursive:true, force:true });
}
