const WebSocket = require('ws');

async function openWxSocket(url, headers, timeoutMs, signal, id, ApiError) {
  signal?.throwIfAborted();
  url.protocol = 'ws:';
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, {
      headers: Object.fromEntries(headers),
      handshakeTimeout: timeoutMs,
      followRedirects: false,
    });
    function abort() {
      reject(signal.reason);
      socket.terminate();
    }
    signal?.addEventListener('abort', abort, { once: true });
    socket.once('close', () => signal?.removeEventListener('abort', abort));
    // Keep an error listener after upgrading; consumers may add their own.
    socket.on('error', (error) => reject(error));
    socket.once('unexpected-response', (_request, response) => {
      response.resume();
      reject(new ApiError(id, response.statusCode));
      socket.terminate();
    });
    socket.once('open', () => resolve(socket));
  });
}

module.exports = { openWxSocket };
