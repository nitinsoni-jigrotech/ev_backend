// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { EventEmitter } from 'events';

export interface SessionStartPayload {
  sessionId: string;
  userName: string;
  stationId: string;
  location: string;
  energy: number;
  power: number;
  startTime: string | Date;
  status: string;
}

export interface SessionUpdatePayload {
  sessionId: string;
  energy?: number;
  power?: number;
  duration?: number;
  [key: string]: any;
}

export interface SessionEndPayload {
  sessionId: string;
  endTime: string | Date;
  finalEnergy: number;
  status: string;
}

export interface StationStatusChangePayload {
  stationId: string;
  connectorId: number;
  status: string;
}

export interface BookingCreatedPayload {
  bookingId: string;
  userId?: string;
  customerName?: string;
  stationId?: string;
  stationName?: string;
  chargerId?: string;
  connectorId?: string | number;
  startTime?: string;
  amount?: number;
  status?: string;
}

class LiveSessionEmitter extends EventEmitter {
  emitSessionStart(payload: SessionStartPayload) {
    this.emit('session_start', {
      ...payload,
      startTime: typeof payload.startTime === 'string' ? payload.startTime : payload.startTime.toISOString(),
    });
  }

  emitSessionUpdate(payload: SessionUpdatePayload) {
    this.emit('session_update', payload);
  }

  emitSessionEnd(payload: SessionEndPayload) {
    this.emit('session_end', {
      ...payload,
      endTime: typeof payload.endTime === 'string' ? payload.endTime : payload.endTime.toISOString(),
    });
  }

  emitStationStatusChange(payload: StationStatusChangePayload) {
    this.emit('station_status_change', payload);
  }

  emitBookingCreated(payload: BookingCreatedPayload) {
    this.emit('booking_created', payload);
  }

  emitOfferNotification(payload: any) {
    this.emit('offer_notification', payload);
  }

  emitOfferCreated(payload: any) {
    this.emit('offer_created', payload);
  }

  emitChargerDisconnected(payload: { tenantId: number; stationId: string }) {
    this.emit('charger_disconnected', payload);
  }

  emitChargerConnected(payload: { tenantId?: number; stationId: string }) {
    this.emit('charger_connected', payload);
  }
}

export const liveSessionEmitter = new LiveSessionEmitter();
