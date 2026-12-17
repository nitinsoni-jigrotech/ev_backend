export class MonitoringService {
  constructor(deviceModelRepository, variableMonitoringRepository, logger) {
    this._deviceModelRepository = deviceModelRepository;
    this._variableMonitoringRepository = variableMonitoringRepository;
    this._logger = logger?.getSubLogger ? logger.getSubLogger({ name: 'MonitoringService' }) : logger;
  }

  async processClearMonitoringResult(tenantId, ocppConnectionName, clearMonitoringResult) {
    for (const item of clearMonitoringResult || []) {
      const resultStatus = item.status;
      const monitorId = item.id;
      if (resultStatus === 'Accepted' || resultStatus === 'NotFound') {
        await this._variableMonitoringRepository.rejectVariableMonitoringByIdAndStationId(
          tenantId,
          'ClearVariableMonitoring',
          monitorId,
          ocppConnectionName,
        );
      } else {
        this._logger?.error?.(
          'Failed to clear variable monitoring.',
          monitorId,
          resultStatus,
          item.statusInfo?.reasonCode,
          item.statusInfo?.additionalInfo,
        );
      }
    }
  }

  /**
   * Processes SetMonitoringData items and filters out items referencing unknown Components or Variables.
   */
  async processSetMonitoringData(tenantId, setMonitoringData, stationId, _ocppVersion) {
    const componentToVariablePairs = await Promise.all(
      setMonitoringData.map(async (setMonitoringDataItem) => {
        const component = await this._deviceModelRepository.component.findFirst?.({
          where: {
            tenantId,
            name: setMonitoringDataItem.component.name,
            instance: setMonitoringDataItem.component.instance ?? null,
          },
        }) ?? await this._deviceModelRepository.component.findOne?.({
          where: {
            tenantId,
            name: setMonitoringDataItem.component.name,
            instance: setMonitoringDataItem.component.instance ?? null,
          },
        });

        const variable = await this._deviceModelRepository.variable.findFirst?.({
          where: {
            tenantId,
            name: setMonitoringDataItem.variable.name,
            instance: setMonitoringDataItem.variable.instance ?? null,
          },
        }) ?? await this._deviceModelRepository.variable.findOne?.({
          where: {
            tenantId,
            name: setMonitoringDataItem.variable.name,
            instance: setMonitoringDataItem.variable.instance ?? null,
          },
        });

        if (component && variable) {
          await this._variableMonitoringRepository.createOrUpdateByMonitoringDataTypeAndStationId(
            tenantId,
            setMonitoringDataItem,
            component.id,
            variable.id,
            stationId,
          );
          return [setMonitoringDataItem, [component, variable]];
        }
        return [setMonitoringDataItem, null];
      }),
    );

    return componentToVariablePairs.reduce((acc, [setMonitoringDataItem, componentVariablePair]) => {
      if (componentVariablePair === null) {
        const [component, variable] = [setMonitoringDataItem.component, setMonitoringDataItem.variable];
        this._logger?.error?.(
          `Cannot set variable monitoring: Component (${component.name}:${component.instance}) or Variable (${variable.name}:${variable.instance}) not found in database.`,
        );
      } else {
        acc.set(setMonitoringDataItem, componentVariablePair);
      }
      return acc;
    }, new Map());
  }
}
