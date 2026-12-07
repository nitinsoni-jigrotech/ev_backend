import { describe, expect, it } from 'vitest';
import { EvAppDataApi } from '../src/module/EvAppDataApi.js';

describe('Station Availability Parity (List Stations vs Detail API)', () => {
  const station = {
    id: 'STN-JIGRO-240',
    name: 'Jigro 240kW EV Station',
    address: 'Tonk Road',
    city: 'Jaipur',
    state: 'Rajasthan',
    pincode: '302018',
    status: 'approved',
    pricePerUnit: 18,
    isFastCharging: true,
    maxPower: 240,
    totalSlots: 2,
    availableSlots: 2,
  };

  const chargers = [
    {
      id: 'CHG-240-01',
      stationId: 'STN-JIGRO-240',
      ocppId: 'CHG-240-01',
      status: 'online',
      power: 240,
      type: 'DC',
      updatedAt: new Date(),
    },
  ];

  const connectorRecords = [
    {
      id: 'conn-uuid-1',
      stationId: 'STN-JIGRO-240',
      chargerId: 'CHG-240-01',
      connectorType: 'CCS2',
      status: 'active',
    },
    {
      id: 'conn-uuid-2',
      stationId: 'STN-JIGRO-240',
      chargerId: 'CHG-240-01',
      connectorType: 'CCS2',
      status: 'active',
    },
  ];

  const csMap = new Map([
    ['CHG-240-01', { isOnline: true, latestOcppMessageTimestamp: new Date() }],
  ]);

  it('correctly calculates 1/2 Available when Gun 1 is Available and Gun 2 is Faulted', () => {
    const ocppConnectors = [
      { ocppConnectionName: 'CHG-240-01', connectorId: 1, status: 'Available' },
      { ocppConnectionName: 'CHG-240-01', connectorId: 2, status: 'Faulted' },
    ];

    const card = (EvAppDataApi as any).toStationCard(
      station,
      chargers,
      undefined,
      connectorRecords,
      undefined,
      csMap,
      [],
      ocppConnectors
    );

    expect(card.totalConnectors).toBe(2);
    expect(card.availableConnectors).toBe(1);
    expect(card.connectorAvailabilityLabel).toBe('1/2 Guns Available');
    expect(card.availabilityLabel).toBe('1/2 Available');
    expect(card.isAvailable).toBe(true);
  });

  it('correctly calculates 0/2 Available and isAvailable: false when Gun 1 is in-use/charging and Gun 2 is Faulted', () => {
    const ocppConnectors = [
      { ocppConnectionName: 'CHG-240-01', connectorId: 1, status: 'Charging' },
      { ocppConnectionName: 'CHG-240-01', connectorId: 2, status: 'Faulted' },
    ];

    const activeBookings = [
      {
        id: 'bk-1',
        stationId: 'STN-JIGRO-240',
        chargerId: 'CHG-240-01',
        connectorId: '1',
        status: 'active',
        isLive: true,
      },
    ];

    const card = (EvAppDataApi as any).toStationCard(
      station,
      chargers,
      undefined,
      connectorRecords,
      undefined,
      csMap,
      activeBookings,
      ocppConnectors
    );

    expect(card.totalConnectors).toBe(2);
    expect(card.availableConnectors).toBe(0);
    expect(card.connectorAvailabilityLabel).toBe('0/2 Guns Available');
    expect(card.availabilityLabel).toBe('0/2 Available');
    expect(card.isAvailable).toBe(false);
  });

  it('correctly calculates 0/2 Available and isAvailable: false when charger is offline', () => {
    const ocppConnectors = [
      { ocppConnectionName: 'CHG-240-01', connectorId: 1, status: 'Available' },
      { ocppConnectionName: 'CHG-240-01', connectorId: 2, status: 'Available' },
    ];

    const offlineCsMap = new Map([
      ['CHG-240-01', { isOnline: false, latestOcppMessageTimestamp: null }],
    ]);

    const card = (EvAppDataApi as any).toStationCard(
      station,
      chargers,
      undefined,
      connectorRecords,
      undefined,
      offlineCsMap,
      [],
      ocppConnectors
    );

    expect(card.totalConnectors).toBe(2);
    expect(card.availableConnectors).toBe(0);
    expect(card.connectorAvailabilityLabel).toBe('0/2 Guns Available');
    expect(card.availabilityLabel).toBe('0/2 Available');
    expect(card.isAvailable).toBe(false);
  });

  it('correctly calculates 2/2 Available when both guns are Available and charger is online', () => {
    const ocppConnectors = [
      { ocppConnectionName: 'CHG-240-01', connectorId: 1, status: 'Available' },
      { ocppConnectionName: 'CHG-240-01', connectorId: 2, status: 'Available' },
    ];

    const card = (EvAppDataApi as any).toStationCard(
      station,
      chargers,
      undefined,
      connectorRecords,
      undefined,
      csMap,
      [],
      ocppConnectors
    );

    expect(card.totalConnectors).toBe(2);
    expect(card.availableConnectors).toBe(2);
    expect(card.connectorAvailabilityLabel).toBe('2/2 Guns Available');
    expect(card.availabilityLabel).toBe('2/2 Available');
    expect(card.isAvailable).toBe(true);
  });
});
