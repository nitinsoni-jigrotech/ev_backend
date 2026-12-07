const fs = require('fs');
let code = fs.readFileSync('packages/core/src/modules/Jakhar/src/module/DataApi.ts', 'utf8');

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

let target4 = `totalCommission += ((b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0) * (rate / 100);`;
let replacement4 = `const units = Number(b.energy) || 0;
      const sellingRate = Number(b.ratePerKwh) || (st ? Number((st as any).pricePerUnit) : 0) || 0;
      const profit = Math.max(0, (sellingRate - globalGovtRate) * units);
      totalCommission += profit * (rate / 100);`;

if (code.includes(target4)) {
  code = code.replace(target4, replacement4);
}

fs.writeFileSync('packages/core/src/modules/Jakhar/src/module/DataApi.ts', code);
console.log('DataApi.ts updated 2.');
