const { spawn } = require('node:child_process');
const { join } = require('node:path');
const { createInterface } = require('node:readline');
const { pathToFileURL } = require('node:url');

async function startWxDaemon({ port, dataDir, onReady }) {
  // Use the pinned CLI's verifier, but spawn wx directly so its parent is Nest.
  const modulePath =
    require.resolve('@agent-wechat/cli/scripts/native-runtime.mjs');
  const { resolveNative } = await import(pathToFileURL(modulePath).href);
  const address = `127.0.0.1:${port}`;
  const child = spawn(
    await resolveNative(),
    [
      'serve',
      '--exit-with-parent',
      '--listen',
      address,
      '--data-dir',
      dataDir,
      '--server-config',
      join(__dirname, 'config', 'server.toml'),
    ],
    {
      stdio: onReady ? ['ignore', 'ignore', 'pipe'] : 'ignore',
      windowsHide: true,
      env: {
        ...process.env,
        // The managed daemon uses its own default <data-dir>/api-token.
        AGENT_WECHAT_TOKEN: undefined,
        AGENT_WECHAT_TOKEN_FILE: undefined,
        WX_API_TOKEN: undefined,
      },
    },
  );

  if (onReady && child.stderr) {
    const lines = createInterface({ input: child.stderr });
    // Drain stderr without logging it or keeping Nest alive after shutdown.
    child.stderr.unref();
    const readyPrefix = `Daemon ready on ${address} (server ID `;
    const checkReady = (line) => {
      if (!line.startsWith(readyPrefix) || !line.endsWith(').')) return;
      lines.removeListener('line', checkReady);
      onReady();
    };
    lines.on('line', checkReady);
  }

  return child;
}

module.exports = { startWxDaemon };
