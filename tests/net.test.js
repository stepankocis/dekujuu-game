import test from 'node:test';
import assert from 'node:assert/strict';
import { Net, BusTransport, cleanName, normalizeCode, makeCode, CODE_CHARS } from '../src/net.js';
import { MAX_HUMANS } from '../src/config.js';

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
async function until(fn, ms = 2000) { const t = performance.now(); while (!fn()) { if (performance.now() - t > ms) throw new Error('timed out waiting for ' + fn); await sleep(4); } }

/** In-memory network: latency and jitter in ms; loss applies to state packets only; reliable ones stay in order. */
class Hub {
  constructor({ latency = 0, jitter = 0, loss = 0 } = {}) { Object.assign(this, { latency, jitter, loss, all: new Set(), raw: [] }); }
  transport = () => {
    const bus = { onmessage() {}, muted: false, close: () => this.all.delete(bus), post: (m, lossy) => {
      if (bus.muted) return;
      for (const o of this.all) if (o !== bus) {
        if (lossy && Math.random() < this.loss) continue;
        const q = lossy ? [m] : ((bus.q ||= new Map()).get(o) || bus.q.set(o, []).get(o));
        if (!lossy) q.push(m);
        setTimeout(() => { const x = q.shift(); if (!o.muted && this.all.has(o)) o.onmessage(x); }, this.latency + Math.random() * this.jitter);
      }
    } };
    this.all.add(bus); this.last = bus;
    return new BusTransport(bus, 30 + (this.latency + this.jitter) * 2);
  };
}
const nets = [];
function make(hub, opt = {}) {
  const n = new Net({ transport: hub.transport, pingEvery: 0.05, ...opt }); n.log = [];
  for (const t of ['msg', 'state', 'left', 'closed']) n.on(t, (...a) => n.log.push([t, ...a]));
  nets.push(n); return n;
}
const got = (n, t) => n.log.filter((e) => e[0] === t);
async function room(count, hub = new Hub(), opt) {
  const host = make(hub, opt), code = await host.host('Host'), out = [host];
  for (let i = 1; i < count; i++) { const c = make(hub, opt); await c.join(code, 'Guest ' + i); out.push(c); }
  await until(() => out.every((n) => n.players.length === count));
  return { hub, code, host, out };
}
test.afterEach(() => { for (const n of nets.splice(0)) n.leave(true); });

test('codes and names', () => {
  for (let i = 0; i < 200; i++) assert.match(makeCode(), new RegExp(`^[${CODE_CHARS}]{5}$`));
  assert.equal(normalizeCode(' ab-c d2 '), 'ABCD2');
  assert.equal(cleanName('  A\u0000B\n\u202eC  <b>D '), 'AB C bD');
  assert.equal(cleanName('x'.repeat(50)).length, 14); assert.ok(cleanName('\u{1F600}'.repeat(20)).length <= 14);
  for (const bad of [null, undefined, {}, 5, '', '\u200b\u0007']) assert.equal(cleanName(bad), 'Driver');
});

test('join, distinct paints, profiles, leaving', async () => {
  const { host, out: [, a, b] } = await room(3);
  assert.deepEqual(host.players, a.players); assert.equal(host.isHost, true); assert.equal(a.isHost, false);
  assert.equal(a.hostId, host.myId); assert.equal(new Set(host.players.map((p) => p.id)).size, 3);
  assert.equal(new Set(host.players.map((p) => p.paint)).size, 3, 'everyone asked for paint 0');
  a.setProfile({ paint: host.players[0].paint, name: 'Zed\u0001', ready: true });
  await until(() => b.players[1].ready);
  assert.equal(b.players[1].name, 'Zed'); assert.equal(new Set(b.players.map((p) => p.paint)).size, 3);
  host.setProfile({ paint: 3 }); await until(() => a.players[0].paint === 3);
  const id = b.myId; b.leave(); assert.equal(b.myId, null);
  await until(() => got(a, 'left').length && got(host, 'left').length);
  assert.equal(got(a, 'left')[0][1], id); assert.equal(got(a, 'left')[0][2].name, 'Guest 2'); assert.equal(a.players.length, 2);
  assert.equal(got(b, 'closed').length, 0, 'leaving yourself is not an error');
});

test('messages are relayed with the real sender; state skips the sender', async () => {
  const { host, out: [, a, b] } = await room(3);
  a.send({ t: 'use', n: 1 }); await until(() => got(b, 'msg').length && got(host, 'msg').length);
  assert.deepEqual(got(b, 'msg')[0], ['msg', a.myId, { t: 'use', n: 1 }]); assert.deepEqual(got(host, 'msg')[0], ['msg', a.myId, { t: 'use', n: 1 }]);
  a.sendTo(b.myId, { t: 'bump' }); host.sendTo(a.myId, { t: 'x' }); b.sendTo(host.myId, { t: 'y' });
  await until(() => got(b, 'msg').length === 2 && got(a, 'msg').length && got(host, 'msg').length === 2);
  assert.deepEqual(got(a, 'msg'), [['msg', host.myId, { t: 'x' }]]); assert.equal(got(host, 'msg')[1][1], b.myId);
  // forged sender
  a._up.link.send(JSON.stringify({ t: 'm', f: host.myId, m: { t: 'start' } })); await until(() => got(b, 'msg').length === 3);
  assert.equal(got(b, 'msg')[2][1], a.myId);
  a._up.link.sendState(new Uint8Array([1, 42]).buffer); a.sendState(new Uint8Array([7, 8, 9]));
  await until(() => got(b, 'state').length === 2 && got(host, 'state').length === 2);
  for (const e of [...got(b, 'state'), ...got(host, 'state')]) assert.equal(e[1], a.myId);
  assert.ok(got(b, 'state')[1][2] instanceof ArrayBuffer); assert.deepEqual([...new Uint8Array(got(b, 'state')[1][2])], [7, 8, 9]);
  host.sendState(new Uint8Array([1])); await until(() => got(a, 'state').length); assert.equal(got(a, 'state')[0][1], host.myId);
  assert.equal(got(a, 'state').length, 1, 'no echo');
});

test('reliable order survives jitter', async () => {
  const { host, out: [, a, b] } = await room(3, new Hub({ latency: 5, jitter: 30 }));
  for (let i = 0; i < 100; i++) a.send({ i }); await until(() => got(b, 'msg').length === 100);
  assert.deepEqual(got(b, 'msg').map((e) => e[2].i), [...Array(100).keys()]); assert.equal(got(host, 'msg').length, 100);
});

test('friendly errors: code, missing, locked, version, full, cancelled, unsupported', async () => {
  const { hub, code, host } = await room(1);
  const fails = async (c, want, opt) => { const n = make(hub, opt); await assert.rejects(n.join(c, 'Q'), (e) => e instanceof Error && e.code === want && e.message.length > 5); assert.equal(n.connected, false); };
  await fails('AB', 'bad-code'); await fails('AB0OI', 'bad-code'); await fails(code === 'AAAAA' ? 'BBBBB' : 'AAAAA', 'not-found');
  await fails(code, 'version', { version: 999 });
  host.hostLocked = true; await fails(code, 'in-progress'); host.hostLocked = false;
  const all = []; for (let i = 1; i < MAX_HUMANS; i++) { const n = make(hub); all.push(n); await n.join(code.toLowerCase(), 'N'); }
  assert.equal(new Set(host.players.map((p) => p.paint)).size, MAX_HUMANS);
  await fails(code, 'full'); all[0].leave(); await until(() => host.players.length === MAX_HUMANS - 1);
  const again = make(hub); await again.join(code); assert.equal(again.connected, true);
  const c = make(hub), p = c.join(code); c.leave(); await assert.rejects(p, { code: 'cancelled' });
  await assert.rejects(new Net().host('x'), { code: 'unsupported' });
  await sleep(500); assert.equal(host.players.length, MAX_HUMANS, 'rejected and cancelled joins leave nothing behind');
});

test('a taken room id is retried, a silent host times out', async () => {
  let tries = 0; const hub = new Hub();
  const n = new Net({ transport: () => { const t = hub.transport(), open = t.open.bind(t); t.open = async (id) => { if (++tries < 3) throw Object.assign(new Error(), { code: 'taken' }); return open(id); }; return t; } });
  nets.push(n); await n.host('H'); assert.equal(tries, 3);
  const { code, host } = await room(1, hub); host._hostData = () => {};
  await assert.rejects(make(hub, { joinTimeout: 0.3 }).join(code), { code: 'timeout' });
});

test('malformed and abusive input', async () => {
  const { host, out: [, a, b] } = await room(3); const raw = a._up.link;
  for (const d of ['', '{', 'null', '[]', '5', '"x"', '{"t":"nope"}', '{"t":"m"}', '{"t":"m","m":[1]}', '{"t":"m","m":"s"}', '{"t":"hello"}', 'z'.repeat(20000), {}, null, 7, [], new ArrayBuffer(0), new ArrayBuffer(1), new ArrayBuffer(5000)]) raw.send(d);
  raw.send('{"t":"prof","name":{"a":1},"paint":"x","ready":"yes"}'); raw.send('{"t":"prof","paint":1e9}'); raw.send('{"t":"pong","c":{}}');
  raw.send('{"t":"m","m":{"ok":1}}'); await until(() => got(b, 'msg').length);
  assert.equal(got(b, 'msg').length, 1); assert.equal(got(b, 'state').length, 0); assert.equal(host.players.length, 3);
  assert.equal(new Set(host.players.map((p) => p.paint)).size, 3); assert.equal(host.players[1].ready, false);
  assert.equal(a.send('text'), false); assert.equal(a.send({ s: 'x'.repeat(20000) }), false); assert.equal(a.sendState(new ArrayBuffer(3000)), false); assert.equal(a.sendState('x'), false);
  // a hostile host cannot crash a client either
  const c = [...host._conns].find((x) => x.id === b.myId).link;
  for (const d of ['{', 'null', '{"t":"players","l":5}', '{"t":"players","l":[null,{"id":"__proto__"},5]}', '{"t":"m","f":1,"m":{}}', '{"t":"pong","c":"x","h":null}', '{"t":"ping","p":null}', new ArrayBuffer(0)]) c.send(d);
  await sleep(20); assert.equal(b.connected, true); assert.ok(Number.isFinite(b.hostTime()));
  // flooding: capped, then disconnected
  for (let i = 0; i < 2000; i++) raw.send('{"t":"m","m":{"f":1}}');
  await until(() => got(a, 'closed').length); assert.equal(got(a, 'closed')[0][1], 'kicked');
  assert.ok(got(host, 'msg').length < 300); assert.equal(host.players.length, 2);
});

test('a normal game rate is never throttled', async () => {
  const { host, out: [, a] } = await room(2);
  for (let i = 0; i < 60; i++) { a.sendState(new Uint8Array(200)); a.send({ t: 'bump' }); a.send({ t: 'bump' }); await sleep(16); }
  await until(() => got(host, 'msg').length === 120); assert.ok(got(host, 'state').length >= 55);
});

test('heartbeat: ping values, silent client dropped, silent host reported, suspended tab forgiven', async () => {
  const hub = new Hub({ latency: 15 }), { host, out: [, a, b] } = await room(3, hub, { silence: 0.4 });
  await until(() => a.players[1].ping >= 25 && b.players[1].ping >= 25); assert.ok(a.players[1].ping < 80, a.players[1].ping); assert.equal(a.players[0].ping, 0);
  const gone = b.myId; b._tr.bus.muted = true;
  await until(() => got(host, 'left').length && got(b, 'closed').length && got(a, 'left').length);
  assert.equal(got(host, 'left')[0][1], gone); assert.equal(got(b, 'closed')[0][1], 'lost');
  host._lastTick -= 60; for (const c of host._conns) c.seen -= 60; await sleep(120); assert.equal(host.players.length, 2, 'woke from sleep');
  host.leave(); await until(() => got(a, 'closed').length); assert.equal(got(a, 'closed')[0][1], 'host-left'); assert.equal(got(a, 'closed').length, 1);
});

test('clock sync under latency and jitter, and after a clock pause', async () => {
  const real = () => performance.now() / 1000, hub = new Hub({ latency: 20, jitter: 40 });
  const host = make(hub, { clock: () => real() + 500 }), code = await host.host('H');
  let shift = -77; const a = make(hub, { clock: () => real() + shift }); await a.join(code);
  assert.ok(Math.abs(a.hostTime() - host.hostTime()) < 0.045, 'usable straight after join');
  await sleep(1200); const err = Math.abs(a.hostTime() - host.hostTime()); assert.ok(err < 0.02, 'error ' + err);
  let last = 0; for (let i = 0; i < 200; i++) { const t = a.hostTime(); assert.ok(t >= last); last = t; if (i % 20 === 0) await sleep(5); }
  shift -= 3; await sleep(400); assert.ok(Math.abs(a.hostTime() - host.hostTime()) < 0.045);
});

test('congested links skip state', async () => {
  const { out: [, a] } = await room(2); a._up.link.buffered = () => 1e6; assert.equal(a.sendState(new Uint8Array(4)), false);
});

test('state loss does not touch reliable traffic', async () => {
  const { host, out: [, a] } = await room(2, new Hub({ loss: 0.5 }));
  for (let i = 0; i < 50; i++) { a.sendState(new Uint8Array(4)); a.send({ i }); } await until(() => got(host, 'msg').length === 50);
  assert.ok(got(host, 'state').length > 5 && got(host, 'state').length < 45);
});

test('BroadcastChannel transport works end to end', async () => {
  const h = new Net({ transport: 'broadcast' }), c = new Net({ transport: 'broadcast' }); nets.push(h, c);
  await c.join(await h.host('H'), 'C'); let m; h.on('msg', (f, x) => { m = [f, x]; }); c.send({ hi: 1 }); await until(() => m); assert.deepEqual(m, [c.myId, { hi: 1 }]);
  let s; c.on('state', (f, d) => { s = d; }); h.sendState(new Uint8Array([3])); await until(() => s); assert.deepEqual([...new Uint8Array(s)], [3]);
});

test('a tab that said it is hidden gets longer before being dropped', async () => {
  const listeners = new Set();
  globalThis.document = { visibilityState: 'visible', addEventListener: (_, f) => listeners.add(f), removeEventListener: (_, f) => listeners.delete(f) };
  const flip = (n, v) => { document.visibilityState = v; n._onVis(); document.visibilityState = 'visible'; };
  try {
    const { host, out: [, a] } = await room(2, new Hub(), { silence: 0.3, hiddenSilence: 1.2 });
    assert.equal(listeners.size, 2);
    flip(a, 'hidden'); await sleep(20); a._tr.bus.muted = true;
    await sleep(700); assert.equal(host.players.length, 2, 'patient');
    await until(() => host.players.length === 1);
    const b = make({ transport: a._make }, { silence: 0.3, hiddenSilence: 1.2 });
    await b.join(host.code); flip(host, 'hidden'); await sleep(20); host._tr.bus.muted = true;
    await sleep(700); assert.equal(b.connected, true, 'patient with a hidden host');
    await until(() => got(b, 'closed').length);
    b.leave(); host.leave(); assert.equal(listeners.size, 0);
  } finally { delete globalThis.document; }
});

test('a burst of queued state packets is capped, not punished', async () => {
  const { host, out: [, a] } = await room(2);
  for (let i = 0; i < 500; i++) a.sendState(new Uint8Array(4));
  await sleep(50); assert.equal(host.players.length, 2); assert.ok(got(host, 'state').length <= 65);
});
