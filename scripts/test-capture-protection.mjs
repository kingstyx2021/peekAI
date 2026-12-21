import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../', import.meta.url));
const userData = await mkdtemp(path.join(tmpdir(), 'peekai-capture-test-'));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

function run(phase) {
  return new Promise((resolve, reject) => {
    const child = spawn(require('electron'), [path.join(root, 'tests/capture-protection.electron.cjs'), userData, phase], {
      cwd: root, env, stdio: 'inherit',
    });
    const timeout = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`Desktop tests timed out during ${phase}.`));
    }, 30000);
    child.on('error', (error) => { clearTimeout(timeout); reject(error); });
    child.on('exit', (code, signal) => {
      clearTimeout(timeout);
      if (code === 0) resolve();
      else reject(new Error(`Desktop tests failed during ${phase}: ${signal || code}.`));
    });
  });
}

try {
  await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ model: 'gemini-4-hydrogen', backgroundMaterial: 'acrylic' }));
  await run('initial');
  await run('restart');
  await run('locked-restart');
} finally {
  await rm(userData, { recursive: true, force: true });
}
