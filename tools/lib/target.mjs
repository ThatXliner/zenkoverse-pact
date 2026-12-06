// What every check script needs to know before it opens a browser: which
// build to test and which options it was given. A URL may come as a bare
// argument or as --url. Without one the script serves dist/ itself, so a
// check never silently tests something other than the build it was pointed at.
// Options are --name value, or --name alone for a flag. A check that needs the
// realtime rooms asks for `{ realtime: true }`: it then serves dist/ through
// server/index.mjs (passing --latency on), and gets `restart` to bounce it.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

export function parseArgs(argv) {
  const args = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { positional.push(a); continue; }
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) args[a.slice(2)] = 'true';
    else { args[a.slice(2)] = next; i++; }
  }
  return { args, positional };
}

// The most recently changed file under `dir`.
function newest(dir) {
  let best = { at: 0, file: dir };
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = `${dir}/${e.name}`;
    const n = e.isDirectory() ? newest(p) : { at: statSync(p).mtimeMs, file: p };
    if (n.at > best.at) best = n;
  }
  return best;
}

async function listening(port) {
  try { await fetch(`http://localhost:${port}/`, { signal: AbortSignal.timeout(400) }); return true; } catch { return false; }
}

export async function resolveTarget(argv = process.argv.slice(2), { realtime = false } = {}) {
  const { args, positional } = parseArgs(argv);
  const bare = positional.find((p) => /^https?:\/\//.test(p));
  const stray = positional.filter((p) => p !== bare);
  if (stray.length) throw new Error(`unexpected argument ${stray[0]}: pass a URL as http(s)://... or use --url`);
  let url = args.url ?? bare;
  let server = null;
  const stop = () => { if (server && !server.killed) server.kill(); server = null; };
  let restart = null;
  if (!url) {
    if (!existsSync('dist/index.html')) throw new Error('dist/ missing: run npm run build first');
    // A build older than the source tests code that is no longer there: after a
    // pull or a merge the checks would pass or fail on the old game. --stale-ok
    // allows it on purpose.
    const built = statSync('dist/index.html').mtimeMs, changed = newest('src');
    if (changed.at > built && args['stale-ok'] !== 'true') throw new Error(`dist/ is older than ${changed.file}: run npm run build first (or pass --stale-ok)`);
    const port = args.port ?? (realtime ? '4181' : '4173');
    // Another server on the port would answer in place of ours and the check
    // would test a build it was never pointed at.
    if (await listening(port)) throw new Error(`port ${port} is already in use: stop that server or pass --port`);
    const cmd = realtime
      ? [resolve('server/index.mjs'), '--port', port, '--latency', args.latency ?? '0']
      : [resolve('node_modules/vite/bin/vite.js'), 'preview', '--port', port, '--strictPort'];
    url = `http://localhost:${port}/`;
    const start = async () => {
      server = spawn(process.execPath, cmd, { stdio: 'ignore' });
      for (let i = 0; i < 100; i++) {
        if (server.exitCode !== null) throw new Error(`${realtime ? 'server/index.mjs' : 'vite preview'} exited: is port ${port} taken?`);
        try { if ((await fetch(url)).ok) return; } catch { /* not up yet */ }
        await new Promise((r) => setTimeout(r, 100));
      }
    };
    await start();
    if (realtime) restart = async () => { const old = server; old.kill(); await new Promise((r) => old.once('exit', r)); await start(); };
    process.on('exit', stop);
  }
  if (!url.endsWith('/')) url += '/';
  return { url, args, stop, restart };
}
