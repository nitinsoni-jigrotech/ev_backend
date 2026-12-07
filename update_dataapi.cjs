const fs = require('fs');
let code = fs.readFileSync('packages/core/src/modules/Jakhar/src/module/DataApi.ts', 'utf8');

const importStmt = "import { GovernmentEnergyRate } from '../../../../dal/layers/sequelize/model/GovernmentEnergyRate.js';\n";
if (!code.includes('GovernmentEnergyRate')) {
  // find a good place to insert import, like after "import { CommissionRule }"
  code = code.replace("import { CommissionRule } from '../../../../dal/layers/sequelize/model/CommissionRule.js';", "import { CommissionRule } from '../../../../dal/layers/sequelize/model/CommissionRule.js';\n" + importStmt);
}

// 1. Update getCommissionDetails
let target1 = "const activeRules = await CommissionRule.findAll({ where: { status: 'Active' } });";
let replacement1 = `const activeRules = await CommissionRule.findAll({ where: { status: 'Active' } });
    const activeGovtRates = await GovernmentEnergyRate.findAll({ where: { status: 'Active' } });
    const globalGovtRate = activeGovtRates.length > 0 ? activeGovtRates[0].ratePerKwh : 0;`;

if (code.includes(target1) && !code.includes('activeGovtRates')) {
  code = code.replace(target1, replacement1);
}

// update the trendMap loop for getCommissionDetails
let target2 = `trendMap[monthLabel] += ((b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0) * (rate / 100);`;
let replacement2 = `const units = Number(b.energy) || 0;
          const s = stations.find((st: any) => st.id === b.stationId);
          const sellingRate = Number(b.ratePerKwh) || (s ? Number((s as any).pricePerUnit) : 0) || 0;
          const profit = Math.max(0, (sellingRate - globalGovtRate) * units);
          trendMap[monthLabel] += profit * (rate / 100);`;

if (code.includes(target2)) {
  code = code.replace(target2, replacement2);
}

// 2. Update dashboard (Station Owner)
let target3 = `const activeRules = await CommissionRule.findAll({ where: { status: 'Active' } });
    const tenant = await Tenant.findOne();
    const defaultRate = tenant ? (tenant.commissionRate ?? 10) : 10;`;
let replacement3 = `const activeRules = await CommissionRule.findAll({ where: { status: 'Active' } });
    const tenant = await Tenant.findOne();
    const defaultRate = tenant ? (tenant.commissionRate ?? 10) : 10;
    
    const activeGovtRates = await GovernmentEnergyRate.findAll({ where: { status: 'Active' } });
    const globalGovtRate = activeGovtRates.length > 0 ? activeGovtRates[0].ratePerKwh : 0;`;
    
if (code.includes(target3) && code.split('activeGovtRates').length < 3) {
  code = code.replace(target3, replacement3);
}

let target4 = `let commissionForBooking = ((b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0) * (rate / 100);
      totalCommission += commissionForBooking;`;
let replacement4 = `const units = Number(b.energy) || 0;
      const sellingRate = Number(b.ratePerKwh) || (st ? Number((st as any).pricePerUnit) : 0) || 0;
      const profit = Math.max(0, (sellingRate - globalGovtRate) * units);
      let commissionForBooking = profit * (rate / 100);
      totalCommission += commissionForBooking;`;

if (code.includes(target4)) {
  code = code.replace(target4, replacement4);
}

fs.writeFileSync('packages/core/src/modules/Jakhar/src/module/DataApi.ts', code);
console.log('DataApi.ts updated.');
