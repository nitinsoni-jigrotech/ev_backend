const fs = require('fs');
let code = fs.readFileSync('packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts', 'utf8');

const importStmt = "import { GovernmentEnergyRate } from '../../../../dal/layers/sequelize/model/GovernmentEnergyRate.js';\n";
if (!code.includes('GovernmentEnergyRate')) {
  code = importStmt + code;
}

const crudRoutes = `
  // ---- GOVERNMENT ENERGY RATES MANAGEMENT -----------------------------------------

  @AsDataEndpoint('government-rates' as unknown as Namespace, HttpMethod.Get)
  async getGovernmentRates(request: FastifyRequest): Promise<any> {
    return await GovernmentEnergyRate.findAll({ order: [['createdAt', 'DESC']] });
  }

  @AsDataEndpoint('government-rates' as unknown as Namespace, HttpMethod.Post)
  async createGovernmentRate(request: FastifyRequest): Promise<any> {
    const body = request.body as any;
    // Set all others to Inactive if making this one Active
    if (body.status === 'Active') {
      await GovernmentEnergyRate.update({ status: 'Inactive' }, { where: { status: 'Active' } });
    }
    return await GovernmentEnergyRate.create({
      name: body.name,
      ratePerKwh: Number(body.ratePerKwh) || 0,
      status: body.status || 'Active'
    });
  }

  @AsDataEndpoint('government-rates/:id' as unknown as Namespace, HttpMethod.Put)
  async updateGovernmentRate(request: FastifyRequest): Promise<any> {
    const { id } = request.params as any;
    const body = request.body as any;
    const rate = await GovernmentEnergyRate.findByPk(id);
    if (!rate) throw new Error('Not found');

    if (body.status === 'Active' && rate.status !== 'Active') {
      await GovernmentEnergyRate.update({ status: 'Inactive' }, { where: { status: 'Active' } });
    }
    
    if (body.name !== undefined) rate.name = body.name;
    if (body.ratePerKwh !== undefined) rate.ratePerKwh = Number(body.ratePerKwh);
    if (body.status !== undefined) rate.status = body.status;
    
    await rate.save();
    return rate;
  }

  @AsDataEndpoint('government-rates/:id' as unknown as Namespace, HttpMethod.Delete)
  async deleteGovernmentRate(request: FastifyRequest): Promise<any> {
    const { id } = request.params as any;
    await GovernmentEnergyRate.destroy({ where: { id } });
    return { success: true };
  }
`;

const target = "// ---- STATION MANAGEMENT -----------------------------------------";
if (code.includes(target) && !code.includes('government-rates')) {
  code = code.replace(target, crudRoutes + '\n' + target);
  fs.writeFileSync('packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts', code);
  console.log('AdminDataApi updated.');
} else {
  console.log('Target not found or already added.');
}
