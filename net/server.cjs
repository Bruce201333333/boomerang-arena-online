const http = require('node:http');
const { randomInt } = require('node:crypto');
const path = require('node:path');
const { createReadStream } = require('node:fs');
const fs = require('node:fs/promises');
const { networkInterfaces } = require('node:os');
const { WebSocketServer, WebSocket } = require('ws');

const HOST_MESSAGES = new Set(['config', 'start', 'state', 'end']);
const GUEST_MESSAGES = new Set(['input', 'ready']);
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.avif': 'image/avif',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
};

function createCode(rooms) {
  let code;
  do {
    code = Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  } while (rooms.has(code));
  return code;
}

async function serve(root, req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  let url, requestPath;
  try {
    url = new URL(req.url, 'http://localhost');
    requestPath = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  if (['/', '/boomerang', '/boomerang/'].includes(requestPath)) {
    res.writeHead(302, { Location: '/ep11/play.html' + url.search }).end();
    return;
  }
  if (requestPath.endsWith('/')) requestPath += 'index.html';
  const file = path.resolve(root, '.' + requestPath);
  if (!file.startsWith(root + path.sep) || requestPath.includes('\0')) {
    res.writeHead(404).end();
    return;
  }
  try {
    const stat = await fs.stat(file);
    if (!stat.isFile()) throw new Error();
    res.writeHead(200, {
      'Content-Type': mime[path.extname(file)] || 'application/octet-stream',
      'Content-Length': stat.size,
      'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') res.end();
    else {
      const stream = createReadStream(file);
      stream.on('error', () => res.destroy());
      res.on('close', () => stream.destroy());
      stream.pipe(res);
    }
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('找不到游戏文件，请先构建游戏');
  }
}

function attachRooms(server) {
  const rooms = new Map();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024, perMessageDeflate: false });
  server.on('upgrade', (req, socket, head) => {
    if (req.url !== '/room-socket') return;
    let allowed = wss.clients.size < 512;
    if (req.headers.origin) {
      try { allowed &&= new URL(req.headers.origin).host === req.headers.host; }
      catch { allowed = false; }
    }
    if (!allowed) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
  });

  function closeWith(ws, type, message) {
    if (ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ type, message }));
    ws.close(1000);
  }

  wss.on('connection', (ws) => {
    let room = null;
    let isHost = false;
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    const handshake = setTimeout(() => ws.terminate(), 10000);
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      clearTimeout(handshake);
      if (!room || rooms.get(room.code) !== room) return;
      rooms.delete(room.code);
      const peer = isHost ? room.guest : room.host;
      if (peer) closeWith(peer, 'closed', isHost ? '房主已离开，房间已关闭' : '另一位玩家已离开，房间已关闭');
    });
    ws.on('message', (data, binary) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      let msg;
      try { if (!binary) msg = JSON.parse(data.toString()); } catch {}
      if (!msg || typeof msg.type !== 'string') {
        closeWith(ws, 'error', '收到无效消息，请重新进入房间');
        return;
      }
      if (!room) {
        if (msg.type === 'create') {
          isHost = true;
          room = { code: createCode(rooms), host: ws, guest: null };
          rooms.set(room.code, room);
        } else if (msg.type === 'join') {
          const requested = rooms.get(msg.code);
          if (!requested || requested.host.readyState !== WebSocket.OPEN || requested.guest) {
            closeWith(ws, 'error', requested?.guest ? '房间已满，请加入其他房间' : '找不到房间，请核对房间码');
            return;
          }
          room = requested;
          room.guest = ws;
        } else {
          closeWith(ws, 'error', '请先创建或加入房间');
          return;
        }
        clearTimeout(handshake);
        ws.send(JSON.stringify({ type: 'joined', code: room.code, role: isHost ? 'host' : 'guest', paired: !!room.guest }));
        if (!isHost) room.host.send(JSON.stringify({ type: 'paired' }));
        return;
      }
      if (!(isHost ? HOST_MESSAGES : GUEST_MESSAGES).has(msg.type)) return;
      const peer = isHost ? room.guest : room.host;
      if (!peer || peer.readyState !== WebSocket.OPEN) return;
      if (peer.bufferedAmount > 1024 * 1024) {
        closeWith(peer, 'closed', '网络积压，请重新加入房间');
        return;
      }
      peer.send(data, { binary: false });
    });
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) ws.terminate();
      else {
        ws.alive = false;
        ws.ping();
      }
    }
  }, 15000);
  heartbeat.unref();
  server.on('close', () => {
    clearInterval(heartbeat);
    for (const ws of wss.clients) ws.terminate();
    wss.close();
  });
}

function createRoomServer(root = path.resolve(__dirname, '../dist')) {
  const server = http.createServer((req, res) => void serve(root, req, res));
  server.on('upgrade', (req, socket) => {
    if (req.url !== '/room-socket') socket.destroy();
  });
  attachRooms(server);
  return server;
}

module.exports = { createRoomServer, attachRooms };
if (require.main === module) {
  const port = Number(process.env.PORT || 4177);
  const host = process.env.HOST || '0.0.0.0';
  const server = createRoomServer();
  server.on('error', (err) => {
    console.error(err.code === 'EADDRINUSE' ? '端口已占用，可通过 PORT 选择其他端口' : err.message);
    process.exitCode = 1;
  });
  server.listen(port, host, () => {
    const addresses = host === '0.0.0.0'
      ? ['localhost', ...Object.values(networkInterfaces()).flat().filter(ip => ip?.family === 'IPv4' && !ip.internal).map(ip => ip.address)]
      : [host];
    for (const address of addresses) console.log('回旋镖大作战  http://' + address + ':' + server.address().port + '/ep11/play.html');
  });
}
