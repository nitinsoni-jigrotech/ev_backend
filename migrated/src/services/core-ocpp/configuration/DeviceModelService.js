export class DeviceModelService {
  constructor(deviceModelRepository) {
    this._deviceModelRepository = deviceModelRepository;
  }

  async getItemsPerMessageSetVariablesByStationId(tenantId, ocppConnectionName) {
    const attrs = await this._deviceModelRepository.readAllByQuerystring(tenantId, {
      tenantId,
      ocppConnectionName,
      component_name: 'DeviceDataCtrlr',
      variable_name: 'ItemsPerMessage',
      variable_instance: 'SetVariables',
      type: 'Actual',
    });
    return attrs.length === 0 ? null : Number(attrs[0].value);
  }

  async getItemsPerMessageGetVariablesByStationId(tenantId, ocppConnectionName) {
    const attrs = await this._deviceModelRepository.readAllByQuerystring(tenantId, {
      tenantId,
      ocppConnectionName,
      component_name: 'DeviceDataCtrlr',
      variable_name: 'ItemsPerMessage',
      variable_instance: 'GetVariables',
      type: 'Actual',
    });
    return attrs.length === 0 ? null : Number(attrs[0].value);
  }

  async getItemsPerMessageByComponentAndVariableInstanceAndStationId(
    componentName,
    variableInstance,
    tenantId,
    ocppConnectionName,
  ) {
    const attrs = await this._deviceModelRepository.readAllByQuerystring(tenantId, {
      tenantId,
      ocppConnectionName,
      component_name: componentName,
      variable_name: 'ItemsPerMessage',
      variable_instance: variableInstance,
      type: 'Actual',
    });
    return attrs.length === 0 ? null : Number(attrs[0].value);
  }

  async getBytesPerMessageByComponentAndVariableInstanceAndStationId(
    componentName,
    variableInstance,
    tenantId,
    ocppConnectionName,
  ) {
    const attrs = await this._deviceModelRepository.readAllByQuerystring(tenantId, {
      tenantId,
      ocppConnectionName,
      component_name: componentName,
      variable_name: 'BytesPerMessage',
      variable_instance: variableInstance,
      type: 'Actual',
    });
    return attrs.length === 0 ? null : Number(attrs[0].value);
  }

  async updateDeviceModel(chargingStation, tenantId, ocppConnectionName, timestamp) {
    const attributes = [
      { component: 'ChargingStation', variable: 'Model', value: chargingStation?.model },
      { component: 'ChargingStation', variable: 'VendorName', value: chargingStation?.vendorName },
      { component: 'Controller', variable: 'FirmwareVersion', value: chargingStation?.firmwareVersion },
      { component: 'ChargingStation', variable: 'SerialNumber', value: chargingStation?.serialNumber },
      { component: 'DataLink', variable: 'IMSI', value: chargingStation?.modem?.imsi },
      { component: 'DataLink', variable: 'ICCID', value: chargingStation?.modem?.iccid },
    ];
    await Promise.all(
      attributes
        .filter((attr) => attr.value !== undefined)
        .map((attr) =>
          this._deviceModelRepository.createOrUpdateDeviceModelByStationId(
            tenantId,
            {
              component: { name: attr.component },
              variable: { name: attr.variable },
              variableAttribute: [
                {
                  type: 'Actual',
                  value: attr.value,
                  mutability: 'ReadOnly',
                  persistent: true,
                  constant: true,
                },
              ],
            },
            ocppConnectionName,
            timestamp,
          ),
        ),
    );
  }
}
