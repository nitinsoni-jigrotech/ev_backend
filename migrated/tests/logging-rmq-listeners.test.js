import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import EventEmitter from 'node:events';
import amqp from 'amqplib';
import {
  BrokerAwareMessageSender,
  RabbitMQChannelManager,
  RabbitMQConnectionManager,
  RabbitMqReceiver,
  RabbitMqSender,
} from '../src/common/integrations/queue.js';

function createFakeAmqpConnection() {
  const conn = new EventEmitter();
  conn.channelsCreated = 0;
  conn.closed = false;
  conn.createChannel = async () => {
    conn.channelsCreated += 1;
    const ch = new EventEmitter();
    ch.exchanges = [];
    ch.queues = [];
    ch.bindings = [];
    ch.published = [];
    ch.assertExchange = async (name) => { ch.exchanges.push(name); return { exchange: name }; };
    ch.assertQueue = async (name) => { ch.queues.push(name); return { queue: name }; };
    ch.bindQueue = async (q, ex, rk, args) => { ch.bindings.push({ q, ex, rk, args }); };
    ch.unbindQueue = async () => {};
    ch.consume = async () => ({ consumerTag: 'ctag-1' });
    ch.cancel = async () => {};
    ch.deleteQueue = async () => {};
    ch.publish = (ex, rk, buf, opts) => { ch.published.push({ ex, rk, buf, opts }); return true; };
    ch.ack = () => {};
    ch.nack = () => {};
    ch.close = async () => {
      ch.emit('close');
    };
    return ch;
  };
  conn.close = async () => {
    if (conn.closed) return;
    conn.closed = true;
    conn.emit('close');
  };
  return conn;
}

describe('RabbitMQConnectionManager listener lifecycle (Phase 10 Item 1)', () => {
  it('attaches <= 1 EventEmitter listeners even with 10+ OCPP module senders/receivers and zero MaxListenersExceededWarning', async () => {
    const warnings = [];
    const onWarn = (w) => warnings.push(w);
    process.on('warning', onWarn);

    const silentLogger = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };
    const origConnect = amqp.connect;
    const fakeConns = [];
    amqp.connect = async () => {
      const c = createFakeAmqpConnection();
      fakeConns.push(c);
      return c;
    };

    try {
      const connMgr = new RabbitMQConnectionManager(30, 'amqp://127.0.0.1:5672/test', silentLogger);
      const chanMgr = new RabbitMQChannelManager(connMgr, silentLogger);

      // Must NOT work around leak by bumping setMaxListeners()
      assert.equal(connMgr.getMaxListeners(), 10, 'MaxListeners must stay default 10, not be bumped');

      await connMgr.connect();

      const senders = [];
      const receivers = [];
      for (let i = 0; i < 10; i++) {
        const inner = new RabbitMqSender('ex', connMgr, chanMgr, silentLogger);
        senders.push(new BrokerAwareMessageSender(inner, connMgr, 30, silentLogger, chanMgr));
        receivers.push(new RabbitMqReceiver({ util: { messageBroker: { amqp: { exchange: 'ex' } } } }, chanMgr, silentLogger));
      }

      // Trigger microtask tick for Node warning emission if >10 listeners were added
      await new Promise((r) => setImmediate(r));

      assert.equal(
        warnings.filter((w) => w?.name === 'MaxListenersExceededWarning').length,
        0,
        `Expected zero MaxListenersExceededWarning, got: ${warnings.map((w) => w?.message).join('; ')}`,
      );
      assert.ok(connMgr.listenerCount('connected') <= 1, `connected listeners=${connMgr.listenerCount('connected')}`);
      assert.ok(connMgr.listenerCount('disconnected') <= 1, `disconnected listeners=${connMgr.listenerCount('disconnected')}`);

      for (const s of senders) await s.shutdown();
      for (const r of receivers) await r.shutdown();
      await chanMgr.closeAll();
      await connMgr.close();

      assert.equal(connMgr.listenerCount('connected'), 0);
      assert.equal(connMgr.listenerCount('disconnected'), 0);
      assert.equal(connMgr.listenerCount('error'), 0);
    } finally {
      amqp.connect = origConnect;
      process.off('warning', onWarn);
    }
  });

  it('keeps listener counts flat across 50 connect/disconnect cycles while preserving reconnect buffer flush & resubscribe', async () => {
    const warnings = [];
    const onWarn = (w) => warnings.push(w);
    process.on('warning', onWarn);

    const silentLogger = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };
    const origConnect = amqp.connect;
    const createdConns = [];
    amqp.connect = async () => {
      const c = createFakeAmqpConnection();
      createdConns.push(c);
      return c;
    };

    try {
      const connMgr = new RabbitMQConnectionManager(30, 'amqp://127.0.0.1:5672/test', silentLogger);
      const chanMgr = new RabbitMQChannelManager(connMgr, silentLogger);

      const senders = [];
      const receivers = [];
      for (let i = 0; i < 12; i++) {
        const inner = new RabbitMqSender('ex', connMgr, chanMgr, silentLogger);
        senders.push(new BrokerAwareMessageSender(inner, connMgr, 30, silentLogger, chanMgr));
        receivers.push(new RabbitMqReceiver({ util: { messageBroker: { amqp: { exchange: 'ex' } } } }, chanMgr, silentLogger));
      }

      // Subscribe on first receiver & buffer a response while disconnected
      await connMgr.connect();
      assert.equal(await receivers[0].subscribe('CP001', ['BootNotification'], { station: 'CP001' }), true);

      const snapshots = [];
      for (let cycle = 1; cycle <= 50; cycle++) {
        const activeConn = createdConns[createdConns.length - 1];
        // Drop active connection abruptly (simulating broker disconnect) without auto-reconnect timer racing test
        connMgr._closing = true;
        activeConn.emit('close');
        connMgr._closing = false;

        // While disconnected on cycle 1, queue a response to verify reconnect buffer flush works cleanly
        if (cycle === 1) {
          await senders[0].sendResponse({ origin: 'csms', eventGroup: 'ocpp', action: 'BootNotification', context: { ocppConnectionName: 'CP001' } }, { ok: true });
        }

        const nextConn = await connMgr.connect();
        assert.ok(nextConn);
        await new Promise((r) => setTimeout(r, 2));

        snapshots.push({
          cycle,
          connected: connMgr.listenerCount('connected'),
          disconnected: connMgr.listenerCount('disconnected'),
          error: connMgr.listenerCount('error'),
          connClose: nextConn.listenerCount('close'),
          connError: nextConn.listenerCount('error'),
        });
      }

      await new Promise((r) => setImmediate(r));
      assert.equal(
        warnings.filter((w) => w?.name === 'MaxListenersExceededWarning').length,
        0,
        'Zero MaxListenersExceededWarning across 50 connect/disconnect cycles',
      );

      for (const snap of snapshots) {
        assert.ok(snap.connected <= 1, `Cycle ${snap.cycle} connected count=${snap.connected}`);
        assert.ok(snap.disconnected <= 1, `Cycle ${snap.cycle} disconnected count=${snap.disconnected}`);
        assert.ok(snap.error <= 1, `Cycle ${snap.cycle} error count=${snap.error}`);
        assert.equal(snap.connClose, 1, `Cycle ${snap.cycle} conn.close listener count=${snap.connClose}`);
        assert.equal(snap.connError, 1, `Cycle ${snap.cycle} conn.error listener count=${snap.connError}`);
      }
      assert.deepEqual(snapshots[0].connected, snapshots[49].connected);
      assert.deepEqual(snapshots[0].disconnected, snapshots[49].disconnected);
      assert.ok(receivers[0].hasConsumer('CP001'), 'Receiver must re-establish subscription on reconnect');

      for (const s of senders) await s.shutdown();
      for (const r of receivers) await r.shutdown();
      await chanMgr.closeAll();
      await connMgr.close();
      assert.equal(connMgr.listenerCount('connected'), 0);
      assert.equal(connMgr.listenerCount('disconnected'), 0);
    } finally {
      amqp.connect = origConnect;
      process.off('warning', onWarn);
    }
  });

  it('keeps listener counts flat when standalone senders/receivers are constructed and shut down 50 times', async () => {
    const warnings = [];
    const onWarn = (w) => warnings.push(w);
    process.on('warning', onWarn);

    const silentLogger = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };
    const connMgr = new RabbitMQConnectionManager(30, 'amqp://127.0.0.1:5672/test', silentLogger);
    const chanMgr = new RabbitMQChannelManager(connMgr, silentLogger);

    try {
      for (let i = 0; i < 50; i++) {
        const inner = new RabbitMqSender('ex', connMgr, chanMgr, silentLogger);
        const s = new BrokerAwareMessageSender(inner, connMgr, 30, silentLogger);
        const r = new RabbitMqReceiver({ util: { messageBroker: { amqp: { exchange: 'ex' } } } }, chanMgr, silentLogger);
        await s.shutdown();
        await r.shutdown();
      }
      await new Promise((r) => setImmediate(r));
      assert.equal(warnings.filter((w) => w?.name === 'MaxListenersExceededWarning').length, 0);
      assert.equal(connMgr.listenerCount('connected'), 1);
      assert.equal(connMgr.listenerCount('disconnected'), 1);

      await chanMgr.closeAll();
      await connMgr.close();
      assert.equal(connMgr.listenerCount('connected'), 0);
      assert.equal(connMgr.listenerCount('disconnected'), 0);
    } finally {
      process.off('warning', onWarn);
    }
  });
});
