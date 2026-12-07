export const DEFAULT_TENANT_ID = 1;

export const EventGroup = Object.freeze({
  All: 'all',
  General: 'general',
  Certificates: 'certificates',
  Configuration: 'configuration',
  EVDriver: 'evdriver',
  Monitoring: 'monitoring',
  Reporting: 'reporting',
  SmartCharging: 'smartcharging',
  Tenant: 'tenant',
  Transactions: 'transactions',
  Router: 'router',
  Modules: 'modules',
});

export function eventGroupFromString(value) {
  const normalized = String(value || 'all').toLowerCase();
  const match = Object.values(EventGroup).find((v) => v === normalized);
  if (!match) {
    throw new Error(`Invalid EventGroup: ${value}`);
  }
  return match;
}

export const OCPPVersion = Object.freeze({
  OCPP1_6: 'ocpp1.6',
  OCPP2_0_1: 'ocpp2.0.1',
  OCPP2_1: 'ocpp2.1',
});

export const OCPP_VERSION_LIST = [
  OCPPVersion.OCPP2_1,
  OCPPVersion.OCPP2_0_1,
  OCPPVersion.OCPP1_6,
];

export const OCPP_2_VER_LIST = [
  OCPPVersion.OCPP2_0_1,
  OCPPVersion.OCPP2_1,
];

export const OCPP_CallAction = Object.freeze({
  AFRRSignal: 'AFRRSignal',
  AdjustPeriodicEventStream: 'AdjustPeriodicEventStream',
  Authorize: 'Authorize',
  BatterySwap: 'BatterySwap',
  BootNotification: 'BootNotification',
  CancelReservation: 'CancelReservation',
  CertificateSigned: 'CertificateSigned',
  ChangeAvailability: 'ChangeAvailability',
  ChangeConfiguration: 'ChangeConfiguration',
  ChangeTransactionTariff: 'ChangeTransactionTariff',
  ClearCache: 'ClearCache',
  ClearChargingProfile: 'ClearChargingProfile',
  ClearDERControl: 'ClearDERControl',
  ClearDisplayMessage: 'ClearDisplayMessage',
  ClearTariffs: 'ClearTariffs',
  ClearVariableMonitoring: 'ClearVariableMonitoring',
  ClearedChargingLimit: 'ClearedChargingLimit',
  ClosePeriodicEventStream: 'ClosePeriodicEventStream',
  CostUpdated: 'CostUpdated',
  CustomerInformation: 'CustomerInformation',
  DataTransfer: 'DataTransfer',
  DeleteCertificate: 'DeleteCertificate',
  DiagnosticsStatusNotification: 'DiagnosticsStatusNotification',
  FirmwareStatusNotification: 'FirmwareStatusNotification',
  Get15118EVCertificate: 'Get15118EVCertificate',
  GetBaseReport: 'GetBaseReport',
  GetCertificateChainStatus: 'GetCertificateChainStatus',
  GetCertificateStatus: 'GetCertificateStatus',
  GetChargingProfiles: 'GetChargingProfiles',
  GetCompositeSchedule: 'GetCompositeSchedule',
  GetConfiguration: 'GetConfiguration',
  GetDERControl: 'GetDERControl',
  GetDiagnostics: 'GetDiagnostics',
  GetDisplayMessages: 'GetDisplayMessages',
  GetInstalledCertificateIds: 'GetInstalledCertificateIds',
  GetLocalListVersion: 'GetLocalListVersion',
  GetLog: 'GetLog',
  GetMonitoringReport: 'GetMonitoringReport',
  GetPeriodicEventStream: 'GetPeriodicEventStream',
  GetReport: 'GetReport',
  GetTariffs: 'GetTariffs',
  GetTransactionStatus: 'GetTransactionStatus',
  GetVariables: 'GetVariables',
  Heartbeat: 'Heartbeat',
  InstallCertificate: 'InstallCertificate',
  LogStatusNotification: 'LogStatusNotification',
  MeterValues: 'MeterValues',
  NotifyAllowedEnergyTransfer: 'NotifyAllowedEnergyTransfer',
  NotifyChargingLimit: 'NotifyChargingLimit',
  NotifyCustomerInformation: 'NotifyCustomerInformation',
  NotifyDERAlarm: 'NotifyDERAlarm',
  NotifyDERStartStop: 'NotifyDERStartStop',
  NotifyDisplayMessages: 'NotifyDisplayMessages',
  NotifyEVChargingNeeds: 'NotifyEVChargingNeeds',
  NotifyEVChargingSchedule: 'NotifyEVChargingSchedule',
  NotifyEvent: 'NotifyEvent',
  NotifyMonitoringReport: 'NotifyMonitoringReport',
  NotifyPeriodicEventStream: 'NotifyPeriodicEventStream',
  NotifyPriorityCharging: 'NotifyPriorityCharging',
  NotifyReport: 'NotifyReport',
  NotifySettlement: 'NotifySettlement',
  NotifyWebPaymentStarted: 'NotifyWebPaymentStarted',
  OpenPeriodicEventStream: 'OpenPeriodicEventStream',
  PublishFirmware: 'PublishFirmware',
  PublishFirmwareStatusNotification: 'PublishFirmwareStatusNotification',
  PullDynamicScheduleUpdate: 'PullDynamicScheduleUpdate',
  RemoteStartTransaction: 'RemoteStartTransaction',
  RemoteStopTransaction: 'RemoteStopTransaction',
  ReportChargingProfiles: 'ReportChargingProfiles',
  ReportDERControl: 'ReportDERControl',
  RequestBatterySwap: 'RequestBatterySwap',
  RequestStartTransaction: 'RequestStartTransaction',
  RequestStopTransaction: 'RequestStopTransaction',
  ReservationStatusUpdate: 'ReservationStatusUpdate',
  ReserveNow: 'ReserveNow',
  Reset: 'Reset',
  SecurityEventNotification: 'SecurityEventNotification',
  SendLocalList: 'SendLocalList',
  SetChargingProfile: 'SetChargingProfile',
  SetDERControl: 'SetDERControl',
  SetDefaultTariff: 'SetDefaultTariff',
  SetDisplayMessage: 'SetDisplayMessage',
  SetMonitoringBase: 'SetMonitoringBase',
  SetMonitoringLevel: 'SetMonitoringLevel',
  SetNetworkProfile: 'SetNetworkProfile',
  SetVariableMonitoring: 'SetVariableMonitoring',
  SetVariables: 'SetVariables',
  SignCertificate: 'SignCertificate',
  SignedFirmwareStatusNotification: 'SignedFirmwareStatusNotification',
  SignedUpdateFirmware: 'SignedUpdateFirmware',
  StartTransaction: 'StartTransaction',
  StatusNotification: 'StatusNotification',
  StopTransaction: 'StopTransaction',
  TransactionEvent: 'TransactionEvent',
  TriggerMessage: 'TriggerMessage',
  UnlockConnector: 'UnlockConnector',
  UnpublishFirmware: 'UnpublishFirmware',
  UpdateDynamicSchedule: 'UpdateDynamicSchedule',
  UpdateFirmware: 'UpdateFirmware',
  UsePriorityCharging: 'UsePriorityCharging',
  VatNumberValidation: 'VatNumberValidation',
});

export const RegistrationStatusEnum = Object.freeze({
  Accepted: 'Accepted',
  Pending: 'Pending',
  Rejected: 'Rejected',
});

export const HUBJECT_DEFAULT_BASEURL = 'https://open.plugncharge-test.hubject.com';
export const HUBJECT_DEFAULT_TOKENURL =
  'https://hubject.stoplight.io/api/v1/projects/cHJqOjk0NTg5/nodes/6bb8b3bc79c2e-authorization-token';
export const HUBJECT_DEFAULT_CLIENTID = process.env.HUBJECT_CLIENT_ID || 'HUBJECT_CLIENT_ID_NOT_SET';
export const HUBJECT_DEFAULT_CLIENTSECRET =
  process.env.HUBJECT_CLIENT_SECRET || 'HUBJECT_CLIENT_SECRET_NOT_SET';
