import { Money } from '../../common/utils/decimal.js';
import { reportChargerFault } from '../utils/chargerFaultDetector.js';

export class CostCalculator {
  constructor(tariffRepository, transactionService, logger) {
    this._tariffRepository = tariffRepository;
    this._transactionService = transactionService;
    this._logger = logger?.getSubLogger ? logger.getSubLogger({ name: 'CostCalculator' }) : logger;
  }

  /**
   * Calculates the total cost for a transaction based on connectorId and totalKwh.
   */
  async calculateTotalCost(tenantId, connectorId, totalKwh, ocppConnectionName = null) {
    if (connectorId == null) {
      this._logger?.error?.('Cannot calculate cost: connectorId is not set on transaction');
      reportChargerFault(this._logger, ocppConnectionName || '_tariff', {
        severity: 'warn',
        code: 'TARIFF_COST_FAILURE',
        component: 'CostCalculator',
        message: 'Cannot calculate cost: connectorId is not set on transaction',
      });
      return 0;
    }
    this._logger?.debug?.(`Calculating total cost for connector ${connectorId} and ${totalKwh} kWh`);
    const tariff = await this._tariffRepository.findByConnectorId(tenantId, connectorId);
    if (tariff) {
      this._logger?.debug?.(`Tariff ${tariff.id} found for connector ${connectorId}`);
      return Money.of(tariff.pricePerKwh, tariff.currency)
        .multiply(totalKwh)
        .roundToCurrencyScale()
        .toNumber();
    }
    this._logger?.error?.(`Tariff not found for connector ${connectorId}`);
    reportChargerFault(this._logger, ocppConnectionName || '_tariff', {
      severity: 'warn',
      code: 'TARIFF_COST_FAILURE',
      component: 'CostCalculator',
      connectorId,
      message: `Tariff not found for connector ${connectorId}`,
    });
    return 0;
  }
}
