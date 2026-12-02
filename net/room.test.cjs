const assert = require('node:assert/strict');
const { once } = require('node:events');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { runInNewContext } = require('node:vm');
const test = require('node:test');
const { WebSocket } = require('ws');
const { createRoomServer } = require('./server.cjs');

const browserScript = readFileSync(resolve(__dirname, 'room.js'), 'utf8');
function browser(href) {
  const window = {};
  runInNewContext(browserScript, {
    window, location: new URL(href), URL, WebSocket, EventTarget, CustomEvent, setTimeout, clearTimeout,
  });
  return window.ArenaRoom;
}
function next(client, type) {
  return new Promise(resolve => client.addEventListener(type, e => resolve(e.detail), { once: true }));
}
async function start(t, root) {
  const server = createRoomServer(root);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

test('配对、席位权限、状态顺序以及断线清房', { timeout: 6000 }, async t => {
  const url = await start(t);
  const host = browser(url), guest = browser(url), other = browser(url);
  t.after(() => { host.leave(); guest.leave(); other.leave(); });
  const code = await host.create();
  assert.match(code, /^[A-Z2-9]{6}$/);
  assert.equal(host.role, 'host');
  assert.equal(host.paired, false);
  assert.equal(host.send('start', {}), false);
  const paired = next(host, 'change');
  await guest.join(' ' + code.toLowerCase() + ' ');
  assert.equal((await paired).paired, true);
  assert.equal(guest.role, 'guest');
  await other.join(code, '玩家三');
  assert.equal(other.members.length, 3);

  const inputs = next(host, 'input');
  let forged = false;
  host.addEventListener('end', () => { forged = true; });
  guest.send('end', { winner: 1 });
  guest.send('input', { move: 0.75 });
  assert.equal((await inputs).move, 0.75);
  assert.equal(forged, false);
  const types = [];
  for (const type of ['config', 'start', 'state', 'end']) {
    guest.addEventListener(type, event => types.push([type, event.detail]));
  }
  const end = next(guest, 'end');
  const expected = [['config', { king: 2 }], ['start', { seed: 100 }], ['state', { tick: 4 }], ['end', { winner: 0 }]];
  for (const [type, payload] of expected) assert.equal(host.send(type, payload), true);
  await end;
  assert.deepEqual(JSON.parse(JSON.stringify(types)), expected);

  const closed = next(host, 'change');
  guest.leave();
  await closed;
  assert.equal(host.members.length, 2);
  const otherClosed = next(other, 'disconnect');
  host.leave();
  await otherClosed;
  await assert.rejects(other.join(code), /找不到/);
  const newCode = await guest.create();
  await host.join(newCode);
  const hostLeft = next(host, 'disconnect');
  guest.leave();
  await hostLeft;
});

test('入口重定向保留房间邀请参数', async t => {
  const url = await start(t);
  const response = await fetch(url + '/?room=ABCDEF', { redirect: 'manual' });
  assert.equal(response.headers.get('Location'), '/ep11/play.html?room=ABCDEF');
});

test('目录链接提供 index.html', async t => {
  const fs = require('node:fs/promises');
  const { tmpdir } = require('node:os');
  const root = await fs.mkdtemp(resolve(tmpdir(), 'room-static-'));
  t.after(() => fs.rm(root, { recursive: true }));
  await fs.mkdir(resolve(root, 'ep11'));
  await fs.writeFile(resolve(root, 'ep11/index.html'), '<title>回旋镖</title>');
  const url = await start(t, root);
  const response = await fetch(url + '/ep11/');
  assert.equal(response.status, 200);
  assert.equal(await response.text(), '<title>回旋镖</title>');
});
