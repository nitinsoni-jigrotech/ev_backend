import { Server, Socket } from 'socket.io';
import { liveSessionEmitter } from '@citrineos/core';

export const initStationScreenSocket = (io: Server) => {
  const stationNamespace = io.of('/station-screen');

  // Middleware to extract station_id or stationId from query or auth
  stationNamespace.use((socket: Socket, next) => {
    const stationId =
      (socket.handshake.query?.station_id as string) ||
      (socket.handshake.query?.stationId as string) ||
      (socket.handshake.auth?.station_id as string) ||
      (socket.handshake.auth?.stationId as string) ||
      'all';
    socket.data.stationId = stationId;
    next();
  });

  stationNamespace.on('connection', (socket: Socket) => {
    const stationId = socket.data.stationId;
    console.log(`[StationScreen] Connected: ${socket.id} for station: ${stationId}`);

    // Join a room specific to this station to receive its events
    socket.join(`station:${stationId}`);

    // Emit initial connection status
    socket.emit('connected', { status: 'ok', stationId });

    socket.on('disconnect', () => {
      console.log(`[StationScreen] Disconnected: ${socket.id}`);
    });
  });

  // Listen to liveSessionEmitter and broadcast to specific station rooms
  liveSessionEmitter.on('session_start', (payload: any) => {
    if (payload?.stationId) {
      stationNamespace.to(`station:${payload.stationId}`).emit('charging_start', payload);
    }
  });

  liveSessionEmitter.on('session_update', (payload: any) => {
    if (payload?.stationId) {
      stationNamespace.to(`station:${payload.stationId}`).emit('charging_update', payload);
    }
  });

  liveSessionEmitter.on('session_end', (payload: any) => {
    if (payload?.stationId) {
      stationNamespace.to(`station:${payload.stationId}`).emit('charging_end', payload);
    }
  });

  liveSessionEmitter.on('booking_created', (payload: any) => {
    if (payload?.stationId) {
      // Broadcast Preparing status when a booking is created
      stationNamespace.to(`station:${payload.stationId}`).emit('status_update', {
        stationId: payload.stationId,
        chargerId: payload.chargerId,
        connectorId: payload.connectorId || 1,
        status: 'Preparing'
      });
    }
  });

  liveSessionEmitter.on('station_status_change', (payload: any) => {
    if (payload?.stationId) {
      stationNamespace.to(`station:${payload.stationId}`).emit('status_update', payload);
    }
  });

  return stationNamespace;
};
