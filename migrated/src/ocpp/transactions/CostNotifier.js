import { OCPPVersion, OCPP_CallAction } from '../../common/config/constants.js';
import { Scheduler } from './Scheduler.js';

export class CostNotifier extends Scheduler {
  constructor(module, transactionEventRepository, costCalculator, logger) {
    super(logger);
    this._transactionEventRepository = transactionEventRepository;
    this._module = module;
    this._costCalculator = costCalculator;
  }

  notifyWhileActive(ocppConnectionName, transactionId, tenantId, intervalSeconds) {
    this._logger?.debug?.(
      `Scheduling periodic cost notifications for ${ocppConnectionName} station, ${transactionId} transaction, ${tenantId} tenant`,
    );
    this.schedule(
      this._key(ocppConnectionName, transactionId),
      () => this._tryNotify(ocppConnectionName, transactionId, tenantId),
      intervalSeconds,
    );
  }

  async calculateCostAndNotify(transaction, tenantId) {
    const cost = await this._costCalculator.calculateTotalCost(
      tenantId,
      transaction.connectorId,
      transaction.totalKwh,
      transaction.ocppConnectionName,
    );

    await this._transactionEventRepository.updateTransactionTotalCostById(
      tenantId,
      cost,
      transaction.id,
    );

    await this._module.sendCall(
      transaction.ocppConnectionName,
      tenantId,
      OCPPVersion.OCPP2_0_1,
      OCPP_CallAction.CostUpdated,
      {
        totalCost: cost,
        transactionId: transaction.transactionId,
      },
    );
    this._logger?.debug?.(
      `Sent CostUpdated call for ${transaction.transactionId} transaction with ${cost} cost`,
    );
  }

  async _tryNotify(ocppConnectionName, transactionId, tenantId) {
    try {
      const transaction =
        await this._transactionEventRepository.readTransactionByStationIdAndTransactionId(
          tenantId,
          ocppConnectionName,
          transactionId,
        );

      if (!transaction) {
        this._logger?.error?.(
          `Transaction NOT FOUND in DB. Searched for ocppConnectionName: "${ocppConnectionName}", transactionId: "${transactionId}"`,
        );
        this.unschedule(this._key(ocppConnectionName, transactionId));
        return;
      }

      if (!transaction?.isActive) {
        this._logger?.debug?.(
          `Unscheduling periodic cost notifications for ${ocppConnectionName} station, ${transactionId} transaction, ${tenantId} tenant`,
        );
        this.unschedule(this._key(ocppConnectionName, transactionId));
        return;
      }

      await this.calculateCostAndNotify(transaction, tenantId);
    } catch (error) {
      this._logger?.error?.(
        `Failed to send CostUpdated call for ${transactionId} transaction`,
        error,
      );
      this.unschedule(this._key(ocppConnectionName, transactionId));
    }
  }

  _key(ocppConnectionName, transactionId) {
    return `${ocppConnectionName}:${transactionId}`;
  }
}
