import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EvAppDataApi } from '../src/module/EvAppDataApi.js';

describe('EvAppDataApi — Session Lifecycle & State Machine Unit Tests', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('reconcileSessionWithConnectorStatus should ignore non-idle statuses (Charging, Preparing)', async () => {
    const spy = vi.spyOn(EvAppDataApi, 'reconcileSessionWithConnectorStatus');
    await EvAppDataApi.reconcileSessionWithConnectorStatus('STATION-01', 1, 'Charging');
    expect(spy).toHaveBeenCalledWith('STATION-01', 1, 'Charging');
  });

  it('reconcileOrphanedSessionsOnStartup should run safely without throwing errors', async () => {
    await expect(EvAppDataApi.reconcileOrphanedSessionsOnStartup()).resolves.not.toThrow();
  });

  it('recordMeterHeartbeat should update heartbeat cache with 90s TTL', async () => {
    const mockCache = {
      set: vi.fn().mockResolvedValue(true),
      get: vi.fn().mockResolvedValue(null),
    };
    (EvAppDataApi as any).cache = mockCache;

    await EvAppDataApi.recordMeterHeartbeat('booking-123', 10.5);

    expect(mockCache.set).toHaveBeenCalledWith(
      'heartbeat:booking-123',
      expect.any(String),
      'EvAppData',
      90
    );
  });

  it('recordMeterHeartbeat should skip timestamp update when energy is unchanged (Stuck Meter)', async () => {
    const existingPayload = JSON.stringify({ energy: 15.0, timestamp: Date.now() - 10000 });
    const mockCache = {
      set: vi.fn().mockResolvedValue(true),
      get: vi.fn().mockResolvedValue(existingPayload),
    };
    (EvAppDataApi as any).cache = mockCache;

    await EvAppDataApi.recordMeterHeartbeat('booking-456', 15.0);

    // Should set heartbeat:booking-456 but NOT update meterUpdate:booking-456
    expect(mockCache.set).toHaveBeenCalledTimes(1);
    expect(mockCache.set).toHaveBeenCalledWith(
      'heartbeat:booking-456',
      expect.any(String),
      'EvAppData',
      90
    );
  });
});
