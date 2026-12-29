const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const crypto = require('crypto');
const shortcutService = require('./shortcut-service');

const PORT = 3344;
const PUBLIC_DIR = path.join(__dirname, 'public');
const API_TOKEN = crypto.randomBytes(32).toString('hex');
const MAX_BODY_BYTES = 16 * 1024;
const ALLOWED_ORIGINS = new Set([
  `http://localhost:${PORT}`,
  `http://127.0.0.1:${PORT}`
]);

fs.mkdirSync(PUBLIC_DIR, { recursive: true });

// Idle timeout management (auto-shutdown if inactive for 3 minutes)
let idleTimer;
function resetIdleTimer() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    console.log('Shutting down server due to inactivity...');
    process.exit(0);
  }, 180000); // 3 minutes
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function sendServiceError(res, error) {
  const status = Number.isInteger(error.status) ? error.status : 500;
  const payload = { error: error.message };
  if (error.requiresOverwrite) payload.requiresOverwrite = true;
  sendJson(res, status, payload);
}

function isAuthorized(req) {
  const origin = req.headers.origin;
  const token = req.headers['x-shortcut-token'];
  if ((origin && !ALLOWED_ORIGINS.has(origin)) || typeof token !== 'string') return false;
  const expected = Buffer.from(API_TOKEN);
  const provided = Buffer.from(token);
  return expected.length === provided.length && crypto.timingSafeEqual(expected, provided);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', chunk => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        reject(Object.assign(new Error('Request body is too large.'), { status: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) return;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('Invalid JSON payload.'), { status: 400 }));
      }
    });
    req.on('error', err => {
      if (!tooLarge) reject(err);
    });
  });
}

const server = http.createServer((req, res) => {
  resetIdleTimer();

  if (req.method === 'GET' && req.url === '/') {
    fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (err, content) => {
      if (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('Error loading index.html');
      } else {
        const html = content.toString('utf8').replace('__SHORTCUT_API_TOKEN__', API_TOKEN);
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'X-Frame-Options': 'DENY',
          'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
        });
        res.end(html);
      }
    });
    return;
  }

  if (!req.url || !req.url.startsWith('/api/')) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  if (!isAuthorized(req)) {
    sendJson(res, 403, { error: 'Request is not authorized.' });
    return;
  }

  if (req.method === 'GET' && req.url === '/api/clipboard') {
    shortcutService.getClipboard().then(text => sendJson(res, 200, { text }))
      .catch(err => sendServiceError(res, err));
    return;
  }
  if (req.method === 'GET' && req.url === '/api/launchers') {
    shortcutService.getShortcutInventory().then(data => sendJson(res, 200, data))
      .catch(err => sendServiceError(res, err));
    return;
  }
  if (req.method === 'POST' && req.url === '/api/create') {
    readJsonBody(req).then(data => {
      shortcutService.createShortcut(data).then(({ name }) => {
        sendJson(res, 200, { success: true });
        setTimeout(() => {
          console.log(`Shortcut "${name}" created successfully. Shutting down...`);
          process.exit(0);
        }, 1500);
      }).catch(err => sendServiceError(res, err));
    }).catch(err => sendServiceError(res, err));
    return;
  }
  if (req.method === 'POST' && req.url === '/api/rename') {
    readJsonBody(req).then(data => {
      shortcutService.renameShortcut(data?.oldName, data?.newName)
        .then(result => sendJson(res, 200, result))
        .catch(err => sendServiceError(res, err));
    }).catch(err => sendServiceError(res, err));
    return;
  }
  if (req.method === 'POST' && req.url === '/api/delete') {
    readJsonBody(req).then(data => {
      shortcutService.deleteShortcut(data?.name)
        .then(result => sendJson(res, 200, result))
        .catch(err => sendServiceError(res, err));
    }).catch(err => sendServiceError(res, err));
    return;
  }
  if (req.method === 'POST' && req.url === '/api/shutdown') {
    sendJson(res, 200, { success: true });
    setTimeout(() => {
      console.log('Shutdown requested via client API. Exiting...');
      process.exit(0);
    }, 500);
    return;
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not Found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Shortcut Creator server is running at http://127.0.0.1:${PORT}`);
  // Open in default browser
  spawn('cmd.exe', ['/c', `start http://127.0.0.1:${PORT}`]);
  resetIdleTimer();
});
