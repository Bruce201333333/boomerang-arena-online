const http = require('node:http');
const { randomInt, randomUUID } = require('node:crypto');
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

  function members(room) {
    return Array.from(room.players.values(), p => ({id:p.id, name:p.name}));
  }
  function publish(room) {
    const packet = JSON.stringify({type:'roster', members:members(room), title:room.title});
    for (const player of room.players.keys()) if (player.readyState === WebSocket.OPEN) player.send(packet);
  }
  function label(text, fallback) {
    return String(text ?? '').normalize('NFKC').replace(/[^\p{L}\p{N}_ ·-]/gu, '').trim().slice(0,16) || fallback;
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
      room.players.delete(ws);
      if (isHost) {
        rooms.delete(room.code);
        for (const guest of room.players.keys()) closeWith(guest, 'closed', '房主已离开，房间已关闭');
      } else {
        if (room.locked && room.host.readyState === WebSocket.OPEN) room.host.send(JSON.stringify({type:'interrupted',payload:'有玩家离开，本局结束'}));
        publish(room);
      }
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
          room = { code: createCode(rooms), host: ws, players: new Map(), title:label(msg.title, label(msg.name,"房主")+"的房间"), locked:false };
          rooms.set(room.code, room);
        } else if (msg.type === 'join') {
          const requested = rooms.get(msg.code);
          if (!requested || requested.host.readyState !== WebSocket.OPEN || requested.locked || requested.players.size >= 10) {
            closeWith(ws, 'error', requested?.locked ? '比赛正在进行，请稍后加入' : requested?.players.size >= 10 ? '房间已满，请加入其他房间' : '找不到房间，请核对房间码');
            return;
          }
          room = requested;

        } else {
          closeWith(ws, 'error', '请先创建或加入房间');
          return;
        }
        clearTimeout(handshake);
        room.players.set(ws, {id:randomUUID(), name:label(msg.name,isHost?'房主':'玩家')});
        ws.send(JSON.stringify({type:'joined',code:room.code,role:isHost?'host':'guest',paired:room.players.size>1,title:room.title,members:members(room)}));
        publish(room);
        return;
      }
      if (isHost && msg.type === 'lock') { room.locked = msg.value === true; return; }
      if (!(isHost ? HOST_MESSAGES : GUEST_MESSAGES).has(msg.type)) return;
      const payload = isHost ? msg.payload : {...msg.payload, sender:room.players.get(ws).id};
      const packet = JSON.stringify({type:msg.type,payload});
      for (const [peer, player] of room.players) {
        if (peer === ws || (!isHost && peer !== room.host) || (isHost && msg.target && msg.target !== player.id)) continue;
        if (peer.readyState !== WebSocket.OPEN) continue;
        if (peer.bufferedAmount > 1024*1024) closeWith(peer,'closed','网络积压，请重新加入房间');
        else peer.send(packet);
      }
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
