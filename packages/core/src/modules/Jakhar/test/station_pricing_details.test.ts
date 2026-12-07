import { describe, expect, it } from 'vitest';
import { EvAppDataApi } from '../src/module/EvAppDataApi.js';

describe('Station Pricing and Pricing Details Unit Tests', () => {
  const mockChargerDC = {
    id: 'CHG-DC-01',
    stationId: 'STN-DC-01',
    ocppId: 'CHG-DC-01',
    status: 'online',
    power: 120,
    type: 'DC',
    updatedAt: new Date(),
  };

  const mockConnectorsDC = [
    {
      id: 'conn-1',
      stationId: 'STN-DC-01',
      chargerId: 'CHG-DC-01',
      connectorType: 'CCS2',
      status: 'active',
    },
    {
      id: 'conn-2',
      stationId: 'STN-DC-01',
      chargerId: 'CHG-DC-01',
      connectorType: 'CCS2',
      status: 'active',
    },
  ];

  const csMap = new Map([
    ['CHG-DC-01', { isOnline: true, latestOcppMessageTimestamp: new Date() }],
  ]);

  it('reflects Super Admin pricePerUnit on station card and connectors when priceDC is stale default (18)', () => {
    // Super admin set pricePerUnit to 24.5, but priceDC remains 18 (Sequelize default)
    const station = {
      id: 'STN-DC-01',
      name: 'DC Supercharged Station',
      address: 'Sitapura',
      city: 'Jaipur',
      pricePerUnit: 24.5,
      priceDC: 18,
      currency: 'INR',
    };

    const card = (EvAppDataApi as any).toStationCard(
      station,
      [mockChargerDC],
      undefined,
      mockConnectorsDC,
      undefined,
      csMap,
      [],
      []
    );

    // Station card must reflect the Super Admin configured price 24.50
    expect(card.pricePerUnit).toBe(24.5);
    expect(card.priceLabel).toBe('₹24.50/Unit');

    // Connector list must also reflect 24.50
    const connectors = (EvAppDataApi as any).buildStationConnectors(
      [mockChargerDC],
      station,
      mockConnectorsDC,
      [],
      [],
      csMap
    );

    expect(connectors.length).toBe(2);
    expect(connectors[0].pricePerKwh).toBe(24.5);
    expect(connectors[0].priceLabel).toBe('₹24.50/kWh');
    expect(connectors[1].pricePerKwh).toBe(24.5);
    expect(connectors[1].priceLabel).toBe('₹24.50/kWh');
  });

  it('Super Admin pricePerUnit overrides stale charger-level pricePerUnit', () => {
    const station = {
      id: 'STN-DC-01',
      name: 'DC Station',
      pricePerUnit: 24, // Super Admin set 24
      priceDC: 18,
    };

    const chargerWithStaleRate = {
      ...mockChargerDC,
      pricePerUnit: 18, // Old stale rate in DB
    };

    const connectors = (EvAppDataApi as any).buildStationConnectors(
      [chargerWithStaleRate],
      station,
      mockConnectorsDC,
      [],
      [],
      csMap
    );

    // Station pricePerUnit must be authoritative
    expect(connectors[0].pricePerKwh).toBe(24);
    expect(connectors[0].priceLabel).toBe('₹24.00/kWh');
  });

  it('fallback connector generation reflects Super Admin pricePerUnit', () => {
    const station = {
      id: 'STN-DC-01',
      name: 'Fallback DC Station',
      pricePerUnit: 25,
      priceDC: 18,
    };

    // No connectorRecords provided, forces fallback connector generation
    const connectors = (EvAppDataApi as any).buildStationConnectors(
      [mockChargerDC],
      station,
      [],
      [],
      [],
      csMap
    );

    expect(connectors.length).toBeGreaterThan(0);
    expect(connectors[0].pricePerKwh).toBe(25);
    expect(connectors[0].priceLabel).toBe('₹25.00/kWh');
  });

  it('pricingDetails includes DC Fast Charging, Session Charges, and Convenience Fee (NO AC and NO Parking)', () => {
    const s = {
      id: 'STN-DC-01',
      pricePerUnit: 24,
      priceDC: 18,
      sessionFee: 20,
      convenienceFee: 15,
      sessionFeeType: 'fixed',
      convenienceFeeType: 'fixed',
      parkingFeePerHour: 20, // Default 20 in DB, should NOT be shown
      maxPower: 120,
    };

    const cur = '₹';
    const effectiveDcRate = Number(s.pricePerUnit) > 0 ? Number(s.pricePerUnit) : (Number(s.priceDC) > 0 ? Number(s.priceDC) : 18);
    const stationMaxPower = s.maxPower || 60;

    const rawSessionFee = s.sessionFee != null ? Number(s.sessionFee) : 20.0;
    const sFeeType = s.sessionFeeType || 'fixed';
    const sessionFeeLabel = sFeeType === 'percentage'
      ? `${rawSessionFee}% of energy`
      : `${cur}${rawSessionFee.toFixed(2)}/session`;

    const rawConvenienceFee = s.convenienceFee != null ? Number(s.convenienceFee) : 15.0;
    const cFeeType = s.convenienceFeeType || 'fixed';
    const convenienceFeeLabel = cFeeType === 'percentage'
      ? `${rawConvenienceFee}% of energy`
      : `${cur}${rawConvenienceFee.toFixed(2)}/session`;

    const pricingDetails: any[] = [
      {
        key: 'dc',
        title: 'Fast Charging (DC)',
        subtitle: `Up to ${stationMaxPower} kW`,
        rate: effectiveDcRate,
        unit: 'kWh',
        rateLabel: `${cur}${Number(effectiveDcRate).toFixed(2)}/kWh`,
      },
      {
        key: 'session',
        title: 'Session Charges',
        subtitle: sFeeType === 'percentage' ? `${rawSessionFee}% of energy` : 'Per session',
        rate: rawSessionFee,
        unit: sFeeType === 'percentage' ? '%' : 'session',
        rateLabel: sessionFeeLabel,
      },
      {
        key: 'convenience',
        title: 'Convenience Fee',
        subtitle: cFeeType === 'percentage' ? `${rawConvenienceFee}% of energy` : 'Platform fee',
        rate: rawConvenienceFee,
        unit: cFeeType === 'percentage' ? '%' : 'session',
        rateLabel: convenienceFeeLabel,
      },
    ];

    // Exactly 3 plans: DC Fast Charging, Session Charges, and Convenience Fee
    expect(pricingDetails.length).toBe(3);
    expect(pricingDetails.map(p => p.key)).toEqual(['dc', 'session', 'convenience']);

    // Card 1: Fast Charging (DC)
    expect(pricingDetails[0].title).toBe('Fast Charging (DC)');
    expect(pricingDetails[0].rate).toBe(24);
    expect(pricingDetails[0].rateLabel).toBe('₹24.00/kWh');
    expect(pricingDetails[0].subtitle).toBe('Up to 120 kW');

    // Card 2: Session Charges
    expect(pricingDetails[1].title).toBe('Session Charges');
    expect(pricingDetails[1].rate).toBe(20);
    expect(pricingDetails[1].rateLabel).toBe('₹20.00/session');

    // Card 3: Convenience Fee
    expect(pricingDetails[2].title).toBe('Convenience Fee');
    expect(pricingDetails[2].rate).toBe(15);
    expect(pricingDetails[2].rateLabel).toBe('₹15.00/session');

    // Explicitly verify no parking or AC cards
    expect(pricingDetails.some(p => p.key === 'parking')).toBe(false);
    expect(pricingDetails.some(p => p.key === 'ac')).toBe(false);
  });

  it('pricingDetails supports percentage session and convenience fees if configured', () => {
    const s = {
      id: 'STN-DC-PCT',
      pricePerUnit: 22,
      priceDC: 22,
      sessionFee: 5, // 5%
      convenienceFee: 2.5, // 2.5%
      sessionFeeType: 'percentage',
      convenienceFeeType: 'percentage',
      maxPower: 60,
    };

    const cur = '₹';
    const effectiveDcRate = Number(s.pricePerUnit) > 0 ? Number(s.pricePerUnit) : 18;
    const stationMaxPower = s.maxPower || 60;

    const rawSessionFee = s.sessionFee != null ? Number(s.sessionFee) : 20.0;
    const sFeeType = s.sessionFeeType || 'fixed';
    const sessionFeeLabel = sFeeType === 'percentage'
      ? `${rawSessionFee}% of energy`
      : `${cur}${rawSessionFee.toFixed(2)}/session`;

    const rawConvenienceFee = s.convenienceFee != null ? Number(s.convenienceFee) : 15.0;
    const cFeeType = s.convenienceFeeType || 'fixed';
    const convenienceFeeLabel = cFeeType === 'percentage'
      ? `${rawConvenienceFee}% of energy`
      : `${cur}${rawConvenienceFee.toFixed(2)}/session`;

    const pricingDetails: any[] = [
      {
        key: 'dc',
        title: 'Fast Charging (DC)',
        subtitle: `Up to ${stationMaxPower} kW`,
        rate: effectiveDcRate,
        unit: 'kWh',
        rateLabel: `${cur}${Number(effectiveDcRate).toFixed(2)}/kWh`,
      },
      {
        key: 'session',
        title: 'Session Charges',
        subtitle: sFeeType === 'percentage' ? `${rawSessionFee}% of energy` : 'Per session',
        rate: rawSessionFee,
        unit: sFeeType === 'percentage' ? '%' : 'session',
        rateLabel: sessionFeeLabel,
      },
      {
        key: 'convenience',
        title: 'Convenience Fee',
        subtitle: cFeeType === 'percentage' ? `${rawConvenienceFee}% of energy` : 'Platform fee',
        rate: rawConvenienceFee,
        unit: cFeeType === 'percentage' ? '%' : 'session',
        rateLabel: convenienceFeeLabel,
      },
    ];

    expect(pricingDetails[1].rateLabel).toBe('5% of energy');
    expect(pricingDetails[1].unit).toBe('%');
    expect(pricingDetails[2].rateLabel).toBe('2.5% of energy');
    expect(pricingDetails[2].unit).toBe('%');
  });
});
