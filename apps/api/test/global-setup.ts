import { spawn, type ChildProcess } from 'node:child_process';
import { API_PORT, BASE, MAIL_LOG } from './helpers';

let child: ChildProcess | undefined;

export async function setup() {
  child = spawn('node', ['scripts/e2e-serve.mjs'], {
    env: { ...process.env, API_PORT: String(API_PORT), MAIL_LOG, D1_PERSIST: `.wrangler/test-${API_PORT}` },
    stdio: 'ignore',
    detached: true,
  });
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    try {
      await fetch(`${BASE}/v1/comments`);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error('API did not start');
}

export async function teardown() {
  // Kill the whole process group (node script, pnpm, wrangler, workerd).
  if (child?.pid) process.kill(-child.pid, 'SIGTERM');
}
