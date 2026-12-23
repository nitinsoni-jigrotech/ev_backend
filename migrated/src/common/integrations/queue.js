import EventEmitter from 'node:events';
import amqp from 'amqplib';

export class RetryMessageError extends Error {
  constructor(message = 'Retry message') {
    super(message);
    this.name = 'RetryMessageError';
  }
}

export class RabbitMQConnectionManager extends EventEmitter {
  constructor(maxReconnectDelaySeconds = 30, url, logger = console) {
    super();
    this._url = url;
    this._maxReconnectDelayMs = maxReconnectDelaySeconds * 1000;
    this._logger = logger;
    this._connection = null;
    this._connectPromise = null;
    this._reconnectTimer = null;
    this._connListeners = null;
    this._closing = false;
    this._reconnectAttempts = 0;
  }

  isConnected() {
    return Boolean(this._connection);
  }

  getConnection() {
    return this._connection;
  }

  _detachConnListeners() {
    if (!this._connListeners) return;
    const { conn, onError, onClose } = this._connListeners;
    try {
      conn?.off?.('error', onError);
      conn?.off?.('close', onClose);
    } catch {
      // ignore
    }
    this._connListeners = null;
  }

  async connect() {
    if (this._connection) return this._connection;
    if (this._connectPromise) return this._connectPromise;

    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }

    this._connectPromise = (async () => {
      try {
        const conn = await amqp.connect(this._url);
        if (this._closing) {
          await conn.close().catch(() => {});
          return null;
        }
        this._detachConnListeners();
        this._connection = conn;
        this._reconnectAttempts = 0;

        const onError = (err) => {
          this._logger.error?.('RabbitMQ connection error:', err?.message || err);
          if (this.listenerCount('error') > 0) this.emit('error', err);
        };

        const onClose = () => {
          if (this._connection === conn) {
            this._connection = null;
          }
          if (this._connListeners?.conn === conn) {
            this._detachConnListeners();
          }
          this.emit('disconnected');
          if (!this._closing) {
            this._scheduleReconnect();
          }
        };

        this._connListeners = { conn, onError, onClose };
        conn.on('error', onError);
        conn.on('close', onClose);

        this.emit('connected', conn);
        return conn;
      } catch (err) {
        this._logger.error?.('RabbitMQ connect failed:', err?.message || err);
        if (this.listenerCount('error') > 0) this.emit('error', err);
        if (!this._closing) {
          this._scheduleReconnect();
        }
        return null;
      } finally {
        this._connectPromise = null;
      }
    })();

    return this._connectPromise;
  }

  _scheduleReconnect() {
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    this._reconnectAttempts += 1;
    const base = Math.min(1000 * 2 ** (this._reconnectAttempts - 1), this._maxReconnectDelayMs);
    const delay = 1000 + Math.floor(Math.random() * base);
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      if (!this._closing) {
        this.connect().catch(() => {});
      }
    }, delay);
    this._reconnectTimer.unref?.();
  }

  async close() {
    this._closing = true;
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    const pendingConnect = this._connectPromise;
    if (pendingConnect) {
      await pendingConnect.catch(() => {});
    }
    const conn = this._connection;
    this._connection = null;
    this._detachConnListeners();
    if (conn) {
      try {
        await conn.close();
      } catch {
        // ignore close errors
      }
    }
  }
}

export class RabbitMQChannelManager {
  constructor(connectionManager, logger = console) {
    this._connectionManager = connectionManager;
    this._logger = logger;
    this._channels = new Map();
    this._pending = new Map();
    this._channelCleanups = new Map();
    this._connectedHooks = new Set();
    this._managerAttached = false;

    this._onConnected = (conn) => {
      for (const hook of [...this._connectedHooks]) {
        try {
          hook(conn);
        } catch (err) {
          this._logger.error?.('RabbitMQ connected hook failed:', err?.message || err);
        }
      }
    };
    this._onDisconnected = () => {
      this._channels.clear();
      this._pending.clear();
    };

    this._attachManagerListeners();
  }

  _attachManagerListeners() {
    if (this._managerAttached || !this._connectionManager) return;
    this._connectionManager.on?.('connected', this._onConnected);
    this._connectionManager.on?.('disconnected', this._onDisconnected);
    this._managerAttached = true;
  }

  registerConnectedHook(fn) {
    if (typeof fn !== 'function') return;
    this._attachManagerListeners();
    this._connectedHooks.add(fn);
  }

  unregisterConnectedHook(fn) {
    this._connectedHooks.delete(fn);
  }

  async getChannel(channelId = 'default') {
    if (this._channels.has(channelId)) {
      return this._channels.get(channelId);
    }
    if (this._pending.has(channelId)) {
      return this._pending.get(channelId);
    }
    const conn = this._connectionManager.getConnection();
    if (!conn) return null;

    const createPromise = conn
      .createChannel()
      .then((ch) => {
        const cleanup = () => {
          ch.off?.('close', onClose);
          ch.off?.('error', onError);
          this._channelCleanups.delete(channelId);
        };
        const onClose = () => {
          cleanup();
          this._channels.delete(channelId);
        };
        const onError = (err) => {
          this._logger.error?.(`RabbitMQ channel ${channelId} error:`, err?.message || err);
          cleanup();
          this._channels.delete(channelId);
        };
        ch.on('close', onClose);
        ch.on('error', onError);
        this._channelCleanups.set(channelId, cleanup);
        this._channels.set(channelId, ch);
        return ch;
      })
      .finally(() => {
        this._pending.delete(channelId);
      });

    this._pending.set(channelId, createPromise);
    return createPromise;
  }

  async closeAll() {
    for (const [channelId, ch] of this._channels.entries()) {
      this._channelCleanups.get(channelId)?.();
      await ch.close().catch(() => {});
    }
    this._channelCleanups.clear();
    this._channels.clear();
    this._pending.clear();
    this._connectedHooks.clear();
    if (this._managerAttached && this._connectionManager) {
      this._connectionManager.off?.('connected', this._onConnected);
      this._connectionManager.off?.('disconnected', this._onDisconnected);
      this._managerAttached = false;
    }
  }
}

export class RabbitMqSender {
  constructor(exchange, connectionManager, channelManager, logger = console) {
    this._exchange = exchange;
    this._connectionManager = connectionManager;
    this._channelManager = channelManager;
    this._logger = logger;
    this._assertedChannels = new WeakSet();
  }

  async sendRequest(message, payload) {
    return this.send(message, payload, 1);
  }

  async sendResponse(message, payload) {
    return this.send(message, payload, 2);
  }

  async send(message, payload, stateOverride) {
    const ch = await this._channelManager.getChannel('sender');
    if (!ch) {
      this._logger.error?.(
        `[OCPP RMQ ERROR] RabbitMQ channel unavailable for action=${message?.action || 'unknown'} station=${message?.context?.ocppConnectionName || 'unknown'}`,
      );
      return { success: false, payload: 'RabbitMQ channel unavailable' };
    }
    if (!this._assertedChannels.has(ch)) {
      await ch.assertExchange(this._exchange, 'headers', { durable: false });
      this._assertedChannels.add(ch);
    }

    const finalMsg = {
      ...message,
      ...(payload !== undefined ? { payload } : {}),
      state: stateOverride ?? message.state,
    };

    const headers = {
      origin: String(finalMsg.origin || ''),
      eventGroup: String(finalMsg.eventGroup || ''),
      action: String(finalMsg.action || ''),
      state: String(finalMsg.state ?? ''),
      ...(finalMsg.context || {}),
      tenantId: String(finalMsg.context?.tenantId ?? 1),
    };

    const buf = Buffer.from(JSON.stringify(finalMsg), 'utf8');
    const published = ch.publish(this._exchange, '', buf, {
      contentEncoding: 'utf-8',
      contentType: 'application/json',
      headers,
    });
    return { success: Boolean(published) };
  }

  async shutdown() {}
}

export class BrokerAwareMessageSender {
  constructor(innerSender, connectionManager, maxCallLengthSeconds = 30, logger = console, channelManager = null) {
    this._inner = innerSender;
    this._connectionManager = connectionManager;
    this._channelManager = channelManager;
    this._maxCallLengthSeconds = maxCallLengthSeconds;
    this._logger = logger;
    this._buffer = [];
    this._callTimeouts = new Map();
    this.onCallTimeout = null;

    this._onConnected = () => {
      this._flushBuffer().catch((err) => {
        this._logger.error?.('Error flushing buffered RabbitMQ messages:', err);
      });
    };

    if (typeof this._channelManager?.registerConnectedHook === 'function') {
      this._channelManager.registerConnectedHook(this._onConnected);
    } else {
      this._connectionManager?.on?.('connected', this._onConnected);
    }
  }

  async sendRequest(message, payload) {
    return this.send(message, payload, 1);
  }

  async sendResponse(message, payload) {
    return this.send(message, payload, 2);
  }

  async send(message, payload, stateOverride) {
    const effectiveState = stateOverride ?? message?.state;
    if (this._connectionManager.isConnected()) {
      return this._inner.send(message, payload, stateOverride);
    }

    if (effectiveState === 1) {
      const connName = message?.context?.ocppConnectionName;
      const tenantId = message?.context?.tenantId ?? 1;
      const timeoutKey = `${tenantId}:${connName}`;
      if (this._callTimeouts.has(timeoutKey)) {
        clearTimeout(this._callTimeouts.get(timeoutKey));
        this._callTimeouts.delete(timeoutKey);
      }
      const timer = setTimeout(() => {
        this._callTimeouts.delete(timeoutKey);
        if (typeof this.onCallTimeout === 'function' && connName) {
          this.onCallTimeout(connName, tenantId).catch(() => {});
        }
      }, this._maxCallLengthSeconds * 1000);
      timer.unref?.();
      if (connName) {
        this._callTimeouts.set(timeoutKey, timer);
      }
      return { success: true };
    }

    this._buffer.push({ message, payload, stateOverride });
    return { success: true };
  }

  async _flushBuffer() {
    while (this._buffer.length > 0 && this._connectionManager.isConnected()) {
      const next = this._buffer.shift();
      await this._inner.send(next.message, next.payload, next.stateOverride);
    }
  }

  async shutdown() {
    this._channelManager?.unregisterConnectedHook?.(this._onConnected);
    this._connectionManager?.off?.('connected', this._onConnected);
    for (const timer of this._callTimeouts.values()) {
      clearTimeout(timer);
    }
    this._callTimeouts.clear();
    await this._inner.shutdown();
  }
}

export class RabbitMqReceiver {
  constructor(config, channelManager, logger = console, routerMode = false) {
    this._config = config;
    this._channelManager = channelManager;
    this._logger = logger;
    this._routerMode = routerMode;
    this._exchange = config.util.messageBroker.amqp.exchange;
    this._subscriptions = [];
    this._module = null;
    this._routerQueue = null;
    this._consumedQueues = new Map();
    this._queueLocks = new Map();
    this._trackedChannel = null;
    this._onChannelClose = null;

    this._onConnected = () => {
      if (this._subscriptions.length > 0) {
        this._reestablishSubscriptions().catch((err) => {
          this._logger.error?.('Failed to re-establish RabbitMQ subscriptions:', err);
        });
      }
    };

    if (typeof this._channelManager?.registerConnectedHook === 'function') {
      this._channelManager.registerConnectedHook(this._onConnected);
    } else {
      this._channelManager?._connectionManager?.on?.('connected', this._onConnected);
    }
  }

  async _reestablishSubscriptions() {
    const subs = [...this._subscriptions];
    this._subscriptions = [];
    this._routerQueue = null;
    this._consumedQueues.clear();
    for (const sub of subs) {
      await this.subscribe(sub.identifier, sub.actions, sub.filter);
    }
  }

  get module() {
    return this._module;
  }

  set module(mod) {
    this._module = mod;
  }

  _withQueueLock(queueName, fn) {
    const prev = this._queueLocks.get(queueName) || Promise.resolve();
    const next = prev.then(fn, fn);
    const cleanup = next.finally(() => {
      if (this._queueLocks.get(queueName) === cleanup) {
        this._queueLocks.delete(queueName);
      }
    });
    this._queueLocks.set(queueName, cleanup);
    return next;
  }

  async _getReceiverChannel() {
    const ch = await this._channelManager.getChannel('receiver');
    if (!ch) return null;
    if (this._trackedChannel !== ch) {
      if (this._trackedChannel && this._onChannelClose) {
        this._trackedChannel.off?.('close', this._onChannelClose);
      }
      this._trackedChannel = ch;
      this._consumedQueues.clear();
      this._routerQueue = null;
      this._onChannelClose = () => {
        if (this._trackedChannel === ch) {
          this._consumedQueues.clear();
          this._routerQueue = null;
          this._trackedChannel = null;
        }
      };
      ch.once('close', this._onChannelClose);
    }
    return ch;
  }

  async subscribe(identifier, actions, filter = {}) {
    if (Array.isArray(actions) && actions.length === 0) {
      return true;
    }
    const queueName = this._routerMode
      ? `rabbit_queue_router_${this._config.util.messageBroker.amqp.instanceIdentifier || 'default'}`
      : `rabbit_queue_${identifier}`;

    return this._withQueueLock(queueName, async () => {
      const ch = await this._getReceiverChannel();
      if (!ch) return false;
      await ch.assertExchange(this._exchange, 'headers', { durable: false });

      if (!this._routerMode || !this._routerQueue) {
        const existing = this._consumedQueues.get(queueName);
        if (!existing || existing.ch !== ch) {
          await ch.assertQueue(queueName, { durable: true, autoDelete: true, exclusive: false });
          const consumed = await ch.consume(queueName, (msg) => this._onMessage(ch, msg), { noAck: false });
          this._consumedQueues.set(queueName, { ch, consumerTag: consumed?.consumerTag });
        }
        if (this._routerMode) this._routerQueue = queueName;
      }

      const baseFilter = { 'x-match': 'all', ...filter };
      if (Array.isArray(actions) && actions.length > 0) {
        for (const action of actions) {
          await ch.bindQueue(queueName, this._exchange, '', { ...baseFilter, action: String(action) });
        }
      } else {
        await ch.bindQueue(queueName, this._exchange, '', baseFilter);
      }

      this._subscriptions.push({ identifier, actions, filter, queueName });
      return true;
    });
  }

  hasConsumer(identifier) {
    return this._subscriptions.some((sub) =>
      sub.identifier === identifier && this._consumedQueues.has(sub.queueName),
    );
  }

  async unsubscribe(identifier) {
    const matching = this._subscriptions.filter((sub) => sub.identifier === identifier);
    const remaining = this._subscriptions.filter((sub) => sub.identifier !== identifier);
    this._subscriptions = remaining;

    if (matching.length === 0) return true;

    const queueNames = [...new Set(matching.map((sub) => sub.queueName))];
    for (const queueName of queueNames) {
      await this._withQueueLock(queueName, async () => {
        const ch = await this._getReceiverChannel();
        if (!ch) return;
        const subsForQueue = matching.filter((sub) => sub.queueName === queueName);
        if (this._routerMode) {
          for (const sub of subsForQueue) {
            const baseFilter = { 'x-match': 'all', ...sub.filter };
            await ch.unbindQueue(sub.queueName, this._exchange, '', baseFilter).catch(() => {});
          }
        } else {
          const entry = this._consumedQueues.get(queueName);
          if (entry?.consumerTag && entry.ch === ch) {
            await ch.cancel(entry.consumerTag).catch(() => {});
          }
          this._consumedQueues.delete(queueName);
          await ch.deleteQueue(queueName).catch(() => {});
        }
      });
    }
    return true;
  }

  async handle(message, props) {
    if (this._module && typeof this._module.handle === 'function') {
      return this._module.handle(message, props);
    }
  }

  async _onMessage(ch, rawMsg) {
    if (!rawMsg) return;
    try {
      const parsed = JSON.parse(rawMsg.content.toString('utf8'));
      await this.handle(parsed, rawMsg.properties);
      ch.ack(rawMsg);
    } catch (err) {
      if (err instanceof RetryMessageError || err?.name === 'RetryMessageError') {
        ch.nack(rawMsg, false, true);
      } else {
        this._logger.error?.('Error processing RabbitMQ message:', err?.message || err);
        ch.ack(rawMsg);
      }
    }
  }

  async shutdown() {
    this._channelManager?.unregisterConnectedHook?.(this._onConnected);
    this._channelManager?._connectionManager?.off?.('connected', this._onConnected);
    if (this._trackedChannel && this._onChannelClose) {
      this._trackedChannel.off?.('close', this._onChannelClose);
    }
    this._onChannelClose = null;
    this._trackedChannel = null;
    this._consumedQueues.clear();
    this._routerQueue = null;
  }
}
