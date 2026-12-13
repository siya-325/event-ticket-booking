import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(currentDir, '..');
const vitestEntry = path.join(
  frontendRoot,
  'node_modules',
  'vitest',
  'vitest.mjs',
);

const rawArgs = process.argv.slice(2);
let timezone = 'Asia/Kolkata';
const vitestArgs = [];

for (let i = 0; i < rawArgs.length; i += 1) {
  const arg = rawArgs[i];
  if (arg === '--tz') {
    const nextArg = rawArgs[i + 1];
    if (!nextArg) {
      console.error('Missing timezone value after --tz');
      process.exit(1);
    }
    timezone = nextArg;
    i += 1;
    continue;
  }
  vitestArgs.push(arg);
}

const child = spawn(process.execPath, [vitestEntry, ...vitestArgs], {
  cwd: frontendRoot,
  stdio: 'inherit',
  env: {
    ...process.env,
    TZ: timezone,
  },
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});
