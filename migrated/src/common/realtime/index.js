import { EvLiveChargingWsManager } from '../../ev-app/charging/evLiveChargingWs.js';
import { initSocketIO, initStationScreenSocket } from './socketIoServer.js';

export function attachHttpUpgrades({ httpServer, evLiveWs = null }) {
  if (!httpServer) return;
  const upgradeHandler = (req, socket, head) => {
    const url = String(req.url || '');
    if (url.startsWith('/socket.io')) return; // handled by Socket.IO
    if (evLiveWs && evLiveWs.handleUpgrade(req, socket, head)) return;
  };
  httpServer.on('upgrade', upgradeHandler);
  return () => httpServer.off('upgrade', upgradeHandler);
}

export function registerWebsockets({ httpServer, app, models, logger = console, liveSessionEmitter }) {
  const socketIoHandle = httpServer
    ? initSocketIO(httpServer, { app, models, logger, liveSessionEmitter })
    : null;
  const evLiveWs = new EvLiveChargingWsManager({ models, logger, liveSessionEmitter });
  const detachUpgrades = attachHttpUpgrades({ httpServer, evLiveWs });

  return {
    io: socketIoHandle?.io || null,
    evLiveWs,
    shutdown: async () => {
      detachUpgrades?.();
      await evLiveWs.shutdown();
      if (socketIoHandle) await socketIoHandle.shutdown();
    },
  };
}

export * from '../../ocpp/transport/authenticator.js';
export * from '../../ocpp/transport/TlsCertificateManager.js';
export * from '../../ocpp/transport/WebsocketNetworkConnection.js';
export * from './socketIoServer.js';
export * from '../../ev-app/charging/evLiveChargingWs.js';
export { initStationScreenSocket };
