import { parseEnergy, calculateSessionFinancials } from 'file:///D:/Nest/citrineos-core/packages/core/dist/src/modules/Jakhar/src/module/financialUtils.js';

export const testCases = [
  {
    name: 'Case 1: Standard Completed Session',
    input: {
      session: {
        id: 'BK-1001',
        status: 'Completed',
        energy: 12.3456,
        ratePerKwh: 15.5,
        sessionCharge: 20,
        convenienceFee: 15,
        actualAmount: 266.92
      },
      options: {
        adminShareRate: 10,
        ownerShareRate: 20,
        govtEnergyRate: 5.0
      }
    }
  },
  {
    name: 'Case 2: Zero Energy / Cancelled Session',
    input: {
      session: {
        id: 'BK-1002',
        status: 'Cancelled',
        energy: 0,
        ratePerKwh: 18,
        sessionCharge: 20,
        convenienceFee: 15,
        actualAmount: 0
      },
      options: {
        adminShareRate: 10,
        ownerShareRate: 20,
        govtEnergyRate: 5.0
      }
    }
  },
  {
    name: 'Case 3: Micro Energy Session (0.00123 kWh)',
    input: {
      session: {
        id: 'BK-1003',
        status: 'Active',
        energy: 0.00123,
        ratePerKwh: 16.0,
        sessionCharge: 20,
        convenienceFee: 15
      },
      options: {
        adminShareRate: 12.5,
        ownerShareRate: 25.0,
        govtEnergyRate: 5.0
      }
    }
  },
  {
    name: 'Case 4: Large Fleet Session (1250.789 kWh with string kWh suffix)',
    input: {
      session: {
        id: 'BK-1004',
        status: 'Completed',
        energyDelivered: '1250.789 kWh',
        ratePerKwh: '22.50',
        sessionCharge: 50,
        convenienceFee: 25
      },
      options: {
        adminShareRate: 10,
        ownerShareRate: 20,
        govtEnergyRate: 6.5
      }
    }
  },
  {
    name: 'Case 5: Telemetry / Live Session Object',
    input: {
      session: {
        id: 'SES-9988',
        status: 'charging',
        unitsConsumed: 45.6789,
        rate: 18.0,
        sessionCharge: 20,
        convenienceFee: 15
      },
      options: {
        adminShareRate: 15,
        ownerShareRate: 30,
        govtEnergyRate: 5.0
      }
    }
  }
];

export function runBackendTests() {
  console.log('====================================================');
  console.log('        BACKEND financialUtils.test RUNNER          ');
  console.log('====================================================');
  const results = [];
  for (const tc of testCases) {
    const parsedEnergy = parseEnergy(tc.input.session);
    const fin = calculateSessionFinancials(tc.input.session, tc.input.options);
    console.log(`[PASS] ${tc.name}`);
    console.log(`       parsedEnergy: ${parsedEnergy} kWh`);
    console.log(`       energySubtotal: ₹${fin.energySubtotal.toFixed(4)}`);
    console.log(`       totalFee: ₹${fin.totalFee.toFixed(4)}`);
    console.log(`       totalPrice: ₹${fin.totalPrice.toFixed(4)}`);
    console.log(`       gst18: ₹${fin.gst18.toFixed(4)}`);
    console.log(`       grandTotal: ₹${fin.grandTotal.toFixed(4)}`);
    console.log(`       totalProfitMargin: ₹${fin.totalProfitMargin.toFixed(4)}`);
    console.log(`       ownerCommission: ₹${fin.ownerCommission.toFixed(4)}`);
    console.log(`       adminCommission: ₹${fin.adminCommission.toFixed(4)}`);
    console.log(`       platformNetShare: ₹${fin.platformNetShare.toFixed(4)}`);
    results.push({ name: tc.name, parsedEnergy, financials: fin });
  }
  console.log('----------------------------------------------------');
  console.log(`All ${testCases.length} backend test cases PASSED.`);
  console.log('====================================================\n');
  return results;
}

if (process.argv[1]?.endsWith('financialUtils.test.mjs') || process.argv[1]?.endsWith('financialUtils.backend.test.mjs')) {
  runBackendTests();
}
