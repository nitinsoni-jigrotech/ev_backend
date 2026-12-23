import crypto from 'node:crypto';
import {
  createIdentifier,
  getStationIdFromIdentifier,
  getTenantIdFromIdentifier,
  MessageOrigin,
} from '../base.js';
import { emitChargerStream } from '../utils/chargerFaultDetector.js';

export class WebhookDispatcher {
  static SUBSCRIPTION_REFRESH_INTERVAL_MS = 3 * 60 * 1000;

  constructor(ocppMessageRepository, subscriptionRepository, logger = console) {
    this._ocppMessageRepository = ocppMessageRepository;
    this._subscriptionRepository = subscriptionRepository;
    this._logger = logger?.getSubLogger ? logger.getSubLogger({ name: 'WebhookDispatcher' }) : logger;
    this._identifiers = new Set();
    this._onConnectionCallbacks = new Map();
    this._onCloseCallbacks = new Map();
    this._onMessageCallbacks = new Map();
    this._sentMessageCallbacks = new Map();

    this._refreshTimer = setInterval(async () => {
      await this._refreshSubscriptions();
    }, WebhookDispatcher.SUBSCRIPTION_REFRESH_INTERVAL_MS);
    this._refreshTimer.unref?.();
  }

  shutdown() {
    if (this._refreshTimer) {
      clearInterval(this._refreshTimer);
      this._refreshTimer = null;
    }
  }

  async register(tenantId, ocppConnectionName) {
    const identifier = createIdentifier(tenantId, ocppConnectionName);
    try {
      await this._loadSubscriptionsForConnection(tenantId, ocppConnectionName);
      await Promise.all(
        (this._onConnectionCallbacks.get(identifier) || []).map((cb) => cb()),
      );
      this._identifiers.add(identifier);
    } catch (error) {
      emitChargerStream(this._logger, ocppConnectionName, 'connection', 'error', `Failed to register ${identifier}: ${error?.message || error}`);
    }
  }

  async deregister(tenantId, ocppConnectionName) {
    const identifier = createIdentifier(tenantId, ocppConnectionName);
    try {
      await Promise.all(
        (this._onCloseCallbacks.get(identifier) || []).map((cb) => cb()),
      );
      this._identifiers.delete(identifier);
      this._onConnectionCallbacks.delete(identifier);
      this._onCloseCallbacks.delete(identifier);
      this._onMessageCallbacks.delete(identifier);
      this._sentMessageCallbacks.delete(identifier);
    } catch (error) {
      emitChargerStream(this._logger, ocppConnectionName, 'connection', 'error', `Failed to deregister ${identifier}: ${error?.message || error}`);
    }
  }

  async dispatchMessageReceivedUnparsed(
    tenantId,
    ocppConnectionName,
    message,
    timestamp,
    protocol,
    action,
    state,
  ) {
    const identifier = createIdentifier(tenantId, ocppConnectionName);
    try {
      const messageId = crypto.randomUUID();
      const origin = MessageOrigin.ChargingStation;
      const info = new Map([
        ['correlationId', messageId],
        ['origin', origin],
        ['timestamp', timestamp],
        ['protocol', protocol],
        ['action', action],
      ]);

      const messagePromise = this._ocppMessageRepository.createOCPPMessage(tenantId, {
        tenantId,
        ocppConnectionName,
        correlationId: messageId,
        origin,
        state,
        protocol,
        action,
        message,
        timestamp,
      });
      const callbacks = this._onMessageCallbacks.get(identifier) || [];
      const promises = callbacks.map((cb) => cb(message, info));
      promises.push(messagePromise);
      await Promise.all(promises);
    } catch (error) {
      emitChargerStream(this._logger, ocppConnectionName, 'connection', 'error', `Failed to dispatch message received for ${identifier}: ${error?.message || error}`);
    }
  }

  async dispatchMessageReceived(
    tenantId,
    ocppConnectionName,
    timestamp,
    protocol,
    action,
    state,
    rpcMessage,
  ) {
    const identifier = createIdentifier(tenantId, ocppConnectionName);
    const messageId = rpcMessage[1];
    const origin = MessageOrigin.ChargingStation;

    const messageRecord = await this._ocppMessageRepository.createOCPPMessage(tenantId, {
      tenantId,
      ocppConnectionName,
      correlationId: messageId,
      origin,
      state,
      action,
      protocol,
      message: rpcMessage,
      timestamp,
    });

    if (action === undefined && messageRecord) {
      action = messageRecord.action;
    }

    try {
      const info = new Map([
        ['correlationId', messageId],
        ['origin', origin],
        ['timestamp', timestamp],
        ['protocol', protocol],
        ['action', action || 'undefined'],
      ]);
      const rawMessage = JSON.stringify(rpcMessage);
      const callbacks = this._onMessageCallbacks.get(identifier) || [];
      await Promise.all(
        callbacks.map((cb) =>
          cb(rawMessage, info).catch((reason) => {
            this._logger.error?.(
              `Failed to execute onMessage callback for ${identifier} with messageId ${messageId}: ${reason}`,
            );
            return false;
          }),
        ),
      );
    } catch (err) {
      emitChargerStream(this._logger, ocppConnectionName, 'connection', 'error', `Failed to dispatch message received for ${identifier}: ${err?.message || err}`);
    }
  }

  async dispatchMessageSent(identifier, action, state, timestamp, protocol, rpcMessage) {
    const tenantId = getTenantIdFromIdentifier(identifier);
    const ocppConnectionName = getStationIdFromIdentifier(identifier);
    const messageId = rpcMessage[1];
    const origin = MessageOrigin.ChargingStationManagementSystem;

    const messageRecordPromise = this._ocppMessageRepository.createOCPPMessage(tenantId, {
      tenantId,
      ocppConnectionName,
      correlationId: messageId,
      origin,
      state,
      action,
      protocol,
      message: rpcMessage,
      timestamp,
    });

    try {
      const info = new Map([
        ['correlationId', messageId],
        ['origin', origin],
        ['timestamp', timestamp],
        ['protocol', protocol],
        ['action', action || 'undefined'],
      ]);
      const rawMessage = JSON.stringify(rpcMessage);
      const callbacks = this._sentMessageCallbacks.get(identifier) || [];
      const promises = callbacks.map((cb) =>
        cb(rawMessage, info).catch((reason) => {
          this._logger.error?.(
            `Failed to execute sentMessage callback for ${identifier} with messageId ${messageId}: ${reason}`,
          );
          return false;
        }),
      );
      await Promise.all([...promises, messageRecordPromise]);
    } catch (err) {
      emitChargerStream(this._logger, ocppConnectionName, 'connection', 'error', `Failed to dispatch message sent for ${identifier}: ${err?.message || err}`);
    }
  }

  async _refreshSubscriptions() {
    if (this._identifiers.size === 0) return;
    this._logger.debug?.(`Refreshing subscriptions for ${this._identifiers.size} identifiers`);
    for (const identifier of this._identifiers) {
      await this._loadSubscriptionsForConnection(
        getTenantIdFromIdentifier(identifier),
        getStationIdFromIdentifier(identifier),
      ).catch(() => {});
    }
  }

  async _loadSubscriptionsForConnection(tenantId, ocppConnectionName) {
    const onConnectionCallbacks = [];
    const onCloseCallbacks = [];
    const onMessageCallbacks = [];
    const sentMessageCallbacks = [];

    const subscriptions = await this._subscriptionRepository.readAllByStationId(
      tenantId,
      ocppConnectionName,
    );

    for (const sub of subscriptions || []) {
      if (sub.onConnect) onConnectionCallbacks.push(this._onConnectionCallback(sub));
      if (sub.onClose) onCloseCallbacks.push(this._onCloseCallback(sub));
      if (sub.onMessage) onMessageCallbacks.push(this._onMessageReceivedCallback(sub));
      if (sub.sentMessage) sentMessageCallbacks.push(this._onMessageSentCallback(sub));
    }

    const connectionIdentifier = createIdentifier(tenantId, ocppConnectionName);
    this._onConnectionCallbacks.set(connectionIdentifier, onConnectionCallbacks);
    this._onCloseCallbacks.set(connectionIdentifier, onCloseCallbacks);
    this._onMessageCallbacks.set(connectionIdentifier, onMessageCallbacks);
    this._sentMessageCallbacks.set(connectionIdentifier, sentMessageCallbacks);
  }

  _onConnectionCallback(sub) {
    return (info) =>
      this._subscriptionCallback(
        {
          ocppConnectionName: sub.ocppConnectionName,
          event: 'connected',
          info: info ? Object.fromEntries(info) : info,
        },
        sub.url,
      );
  }

  _onCloseCallback(sub) {
    return (info) =>
      this._subscriptionCallback(
        {
          ocppConnectionName: sub.ocppConnectionName,
          event: 'closed',
          info: info ? Object.fromEntries(info) : info,
        },
        sub.url,
      );
  }

  _onMessageReceivedCallback(sub) {
    return async (message, info) => {
      if (!sub.messageRegexFilter || new RegExp(sub.messageRegexFilter).test(message)) {
        return this._subscriptionCallback(
          {
            ocppConnectionName: sub.ocppConnectionName,
            event: 'message',
            origin: MessageOrigin.ChargingStation,
            message,
            info: info ? Object.fromEntries(info) : info,
          },
          sub.url,
        );
      }
      return true;
    };
  }

  _onMessageSentCallback(sub) {
    return async (message, info) => {
      if (!sub.messageRegexFilter || new RegExp(sub.messageRegexFilter).test(message)) {
        return this._subscriptionCallback(
          {
            ocppConnectionName: sub.ocppConnectionName,
            event: 'message',
            origin: MessageOrigin.ChargingStationManagementSystem,
            message,
            info: info ? Object.fromEntries(info) : info,
          },
          sub.url,
        );
      }
      return true;
    };
  }

  async _subscriptionCallback(requestBody, url) {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
      });
      if (!response.ok) {
        const errorText = await response.text();
        emitChargerStream(
          this._logger,
          requestBody.ocppConnectionName,
          'connection',
          'error',
          `Route to subscription ${url} on charging station ${requestBody.ocppConnectionName} failed. Event: ${requestBody.event}, ${response.status} ${response.statusText} - ${errorText}`,
        );
      }
      return response.ok;
    } catch (error) {
      emitChargerStream(
        this._logger,
        requestBody.ocppConnectionName,
        'connection',
        'error',
        `Route to subscription ${url} on charging station ${requestBody.ocppConnectionName} failed. Event: ${requestBody.event}, ${error?.message || error}`,
      );
      return false;
    }
  }
}
