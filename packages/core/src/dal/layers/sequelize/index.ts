// SPDX-FileCopyrightText: 2025 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

// Sequelize Persistence Models
export { Boot } from './model/Boot.js';
export {
  VariableAttribute,
  VariableCharacteristics,
  Component,
  EvseType,
  Variable,
  VariableStatus,
} from './model/DeviceModel/index.js';
export {
  Authorization,
  LocalListAuthorization,
  LocalListVersion,
  SendLocalList,
  LocalListVersionAuthorization,
  SendLocalListAuthorization,
} from './model/Authorization/index.js';
export {
  StartTransaction,
  StopTransaction,
  Transaction,
  TransactionEvent,
  MeterValue,
} from './model/TransactionEvent/index.js';
export { SecurityEvent } from './model/SecurityEvent.js';
export {
  VariableMonitoring,
  EventData,
  VariableMonitoringStatus,
} from './model/VariableMonitoring/index.js';
export {
  ChargingStation,
  Evse,
  ChargingStationNetworkProfile,
  LatestStatusNotification,
  Location,
  ServerNetworkProfile,
  SetNetworkProfile,
  StatusNotification,
  Connector,
} from './model/Location/index.js';
export { ChargingStationSequence } from './model/ChargingStationSequence/index.js';
export { MessageInfo } from './model/MessageInfo/index.js';
export { Tariff } from './model/Tariff/index.js';
export { Subscription } from './model/Subscription/index.js';
export {
  Certificate,
  SignatureAlgorithmEnumType,
  CountryNameEnumType,
  InstalledCertificate,
} from './model/Certificate/index.js';
export {
  ChargingProfile,
  ChargingNeeds,
  ChargingSchedule,
  CompositeSchedule,
  SalesTariff,
} from './model/ChargingProfile/index.js';
export { OCPPMessage } from './model/OCPPMessage.js';
export { Reservation } from './model/Reservation.js';
export { ChargingStationSecurityInfo } from './model/ChargingStationSecurityInfo.js';
export { ChangeConfiguration } from './model/ChangeConfiguration.js';
export { Tenant } from './model/Tenant.js';
export { TenantPartner } from './model/TenantPartner.js';
export { User } from './model/User.js';
export { ActivityLog } from './model/ActivityLog.js';
export { OtpVerification } from './model/OtpVerification.js';
export { ApprovalRequest } from './model/ApprovalRequest.js';
export { Station } from './model/Station.js';
export { Charger } from './model/Charger.js';
export { ChargerType } from './model/ChargerType.js';
export { ConnectorType } from './model/ConnectorType.js';
export { Booking } from './model/Booking.js';
export { Refund } from './model/Refund.js';
export { Settlement } from './model/Settlement.js';
export { Offer } from './model/Offer.js';
export { SupportTicket } from './model/SupportTicket.js';
export { WalletTransaction } from './model/WalletTransaction.js';
export { Notification } from './model/AdminNotification.js';
export { Vehicle } from './model/Vehicle.js';
export type { VehicleAttributes } from './model/Vehicle.js';
export { VehicleBrand } from './model/VehicleBrand.js';
export type { VehicleBrandAttributes } from './model/VehicleBrand.js';
export { VehicleModel } from './model/VehicleModel.js';
export type { VehicleModelAttributes } from './model/VehicleModel.js';
export { SavedCard } from './model/SavedCard.js';
export type { SavedCardAttributes } from './model/SavedCard.js';
export { WalletTopUp, WalletTopUpStatus, TopUpPaymentMethod } from './model/WalletTopUp.js';
export type { WalletTopUpAttributes } from './model/WalletTopUp.js';
export { PaymentGatewayConfig } from './model/PaymentGatewayConfig.js';
export type { PaymentGatewayConfigAttributes } from './model/PaymentGatewayConfig.js';
export { Invoice } from './model/Invoice.js';
export { Rating } from './model/Rating.js';
export { Favourite } from './model/Favourite.js';
export { EvNotification } from './model/EvNotification.js';
export type { EvNotificationAttributes } from './model/EvNotification.js';
export { SupportCategory } from './model/SupportCategory.js';
export type { SupportCategoryAttributes } from './model/SupportCategory.js';
export { DocumentType } from './model/DocumentType.js';
export type { DocumentTypeAttributes } from './model/DocumentType.js';
export { OfferCategory } from './model/OfferCategory.js';
export type { OfferCategoryAttributes } from './model/OfferCategory.js';
export { CommissionRule } from './model/CommissionRule.js';
export type { CommissionRuleAttributes } from './model/CommissionRule.js';
export { NotificationTemplate } from './model/NotificationTemplate.js';
export type { NotificationTemplateAttributes } from './model/NotificationTemplate.js';
export type { PaginatedParams } from './model/AsyncJob/index.js';
export { AsyncJobStatus, AsyncJobStatusDTO, AsyncJobRequest } from './model/AsyncJob/index.js';
export { OrphanedTelemetry } from './model/OrphanedTelemetry.js';
export { DeleteCertificateAttempt, InstallCertificateAttempt } from './model/Certificate/index.js';

// Sequelize Repositories
export { SequelizeRepository } from './repository/Base.js';
export { SequelizeAuthorizationRepository } from './repository/Authorization.js';
export { SequelizeBootRepository } from './repository/Boot.js';
export { SequelizeDeviceModelRepository } from './repository/DeviceModel.js';
export { SequelizeLocalAuthListRepository } from './repository/LocalAuthList.js';
export { SequelizeLocationRepository } from './repository/Location.js';
export { SequelizeTransactionEventRepository } from './repository/TransactionEvent.js';
export { SequelizeSecurityEventRepository } from './repository/SecurityEvent.js';
export { SequelizeVariableMonitoringRepository } from './repository/VariableMonitoring.js';
export { SequelizeMessageInfoRepository } from './repository/MessageInfo.js';
export { SequelizeTariffRepository } from './repository/Tariff.js';
export { SequelizeSubscriptionRepository } from './repository/Subscription.js';
export { SequelizeCertificateRepository } from './repository/Certificate.js';
export { SequelizeInstalledCertificateRepository } from './repository/InstalledCertificate.js';
export { SequelizeChargingProfileRepository } from './repository/ChargingProfile.js';
export { SequelizeOCPPMessageRepository } from './repository/OCPPMessage.js';
export { SequelizeReservationRepository } from './repository/Reservation.js';
export { SequelizeChargingStationSecurityInfoRepository } from './repository/ChargingStationSecurityInfo.js';
export { SequelizeChargingStationSequenceRepository } from './repository/ChargingStationSequence.js';
export { SequelizeChangeConfigurationRepository } from './repository/ChangeConfiguration.js';
export { SequelizeTenantRepository } from './repository/Tenant.js';
export { SequelizeAsyncJobStatusRepository } from './repository/AsyncJobStatus.js';
export { SequelizeServerNetworkProfileRepository } from './repository/ServerNetworkProfile.js';
export { SequelizeInstallCertificateAttemptRepository } from './repository/InstallCertificateAttempt.js';
export { SequelizeDeleteCertificateAttemptRepository } from './repository/DeleteCertificateAttempt.js';
export { SequelizeOtpVerificationRepository } from './repository/OtpVerification.js';
// Sequelize Utilities
export { DefaultSequelizeInstance } from './util.js';

// Sequelize Mappers
export * as OCPP2_0_1_Mapper from './mapper/2.0.1/index.js';
export * as OCPP1_6_Mapper from './mapper/1.6/index.js';
export * as OCPP2_1_Mapper from './mapper/2.1/index.js';

// Technician Panel Models
export { User as TechnicianUser } from './model/Technician/User.js';
export { Fault as TechnicianFault } from './model/Technician/Fault.js';
export { InspectionChecklist as TechnicianInspectionChecklist } from './model/Technician/InspectionChecklist.js';
export { ServiceReport as TechnicianServiceReport } from './model/Technician/ServiceReport.js';
export { InventoryPart as TechnicianInventoryPart } from './model/Technician/InventoryPart.js';
export { InventoryRequest as TechnicianInventoryRequest } from './model/Technician/InventoryRequest.js';
export { InventoryUsage as TechnicianInventoryUsage } from './model/Technician/InventoryUsage.js';
export { SupportTicket as TechnicianSupportTicket } from './model/Technician/SupportTicket.js';
export { Notification as TechnicianNotification } from './model/Technician/Notification.js';

// Station Owner Panel Models (active tables)
export { StationRequest as StationOwnerRequest } from './model/StationOwner/StationRequest.js';
export { ChargerRequest as StationOwnerChargerRequest } from './model/StationOwner/ChargerRequest.js';
export { MaintenanceRequest as StationOwnerMaintenanceRequest } from './model/StationOwner/MaintenanceRequest.js';
export { Booking as StationOwnerBooking } from './model/StationOwner/Booking.js';
export { GovernmentEnergyRate } from "./model/GovernmentEnergyRate.js";
export { AppVersionConfig } from "./model/AppVersionConfig.js";
export { CrmOnboardingRequest } from "./model/CrmOnboardingRequest.js";

export { StationExpense } from './model/StationExpense.js';
