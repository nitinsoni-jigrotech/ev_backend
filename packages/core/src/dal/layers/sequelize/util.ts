// SPDX-FileCopyrightText: 2025 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import { type BootstrapConfig } from '@citrineos/base';
import { type Dialect } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { type ILogObj, Logger } from 'tslog';
import { ComponentVariable } from './model/DeviceModel/ComponentVariable.js';
import { Authorization } from './model/Authorization/Authorization.js';
import { Boot } from './model/Boot.js';
import { AsyncJobStatus } from './model/AsyncJob/AsyncJobStatus.js';
import { Certificate } from './model/Certificate/Certificate.js';
import { ChangeConfiguration } from './model/ChangeConfiguration.js';
import { ChargingNeeds } from './model/ChargingProfile/ChargingNeeds.js';
import { ChargingProfile } from './model/ChargingProfile/ChargingProfile.js';
import { ChargingSchedule } from './model/ChargingProfile/ChargingSchedule.js';
import { ChargingStation } from './model/Location/ChargingStation.js';
import { ChargingStationNetworkProfile } from './model/Location/ChargingStationNetworkProfile.js';
import { ChargingStationSecurityInfo } from './model/ChargingStationSecurityInfo.js';
import { ChargingStationSequence } from './model/ChargingStationSequence/ChargingStationSequence.js';
import { Component } from './model/DeviceModel/Component.js';
import { CompositeSchedule } from './model/ChargingProfile/CompositeSchedule.js';
import { Connector } from './model/Location/Connector.js';
import { DeleteCertificateAttempt } from './model/Certificate/DeleteCertificateAttempt.js';
import { EventData } from './model/VariableMonitoring/EventData.js';
import { Evse } from './model/Location/Evse.js';
import { EvseType } from './model/DeviceModel/EvseType.js';
import { InstallCertificateAttempt } from './model/Certificate/InstallCertificateAttempt.js';
import { InstalledCertificate } from './model/Certificate/InstalledCertificate.js';
import { LatestStatusNotification } from './model/Location/LatestStatusNotification.js';
import { LocalListAuthorization } from './model/Authorization/LocalListAuthorization.js';
import { LocalListVersion } from './model/Authorization/LocalListVersion.js';
import { LocalListVersionAuthorization } from './model/Authorization/LocalListVersionAuthorization.js';
import { Location } from './model/Location/Location.js';
import { MessageInfo } from './model/MessageInfo/MessageInfo.js';
import { MeterValue } from './model/TransactionEvent/MeterValue.js';
import { OCPPMessage } from './model/OCPPMessage.js';
import { Reservation } from './model/Reservation.js';
import { SalesTariff } from './model/ChargingProfile/SalesTariff.js';
import { SecurityEvent } from './model/SecurityEvent.js';
import { SendLocalList } from './model/Authorization/SendLocalList.js';
import { SendLocalListAuthorization } from './model/Authorization/SendLocalListAuthorization.js';
import { ServerNetworkProfile } from './model/Location/ServerNetworkProfile.js';
import { SetNetworkProfile } from './model/Location/SetNetworkProfile.js';
import { StartTransaction } from './model/TransactionEvent/StartTransaction.js';
import { StatusNotification } from './model/Location/StatusNotification.js';
import { StopTransaction } from './model/TransactionEvent/StopTransaction.js';
import { Subscription } from './model/Subscription/Subscription.js';
import { Tariff } from './model/Tariff/Tariffs.js';
import { Tenant } from './model/Tenant.js';
import { TenantPartner } from './model/TenantPartner.js';
import { Transaction } from './model/TransactionEvent/Transaction.js';
import { TransactionEvent } from './model/TransactionEvent/TransactionEvent.js';
import { Variable } from './model/DeviceModel/Variable.js';
import { VariableAttribute } from './model/DeviceModel/VariableAttribute.js';
import { VariableCharacteristics } from './model/DeviceModel/VariableCharacteristics.js';
import { VariableMonitoring } from './model/VariableMonitoring/VariableMonitoring.js';
import { VariableMonitoringStatus } from './model/VariableMonitoring/VariableMonitoringStatus.js';
import { VariableStatus } from './model/DeviceModel/VariableStatus.js';
import { User } from './model/User.js';
import { ApprovalRequest } from './model/ApprovalRequest.js';
import { CrmOnboardingRequest } from './model/CrmOnboardingRequest.js';
import { Station } from './model/Station.js';
import { StationExpense } from './model/StationExpense.js';
import { Charger } from './model/Charger.js';
import { ChargerType } from './model/ChargerType.js';
import { ConnectorType } from './model/ConnectorType.js';
import { Booking } from './model/Booking.js';
import { Refund } from './model/Refund.js';
import { Settlement } from './model/Settlement.js';
import { Offer } from './model/Offer.js';
import { SupportTicket } from './model/SupportTicket.js';
import { SupportCategory } from './model/SupportCategory.js';
import { DocumentType } from './model/DocumentType.js';
import { OfferCategory } from './model/OfferCategory.js';
import { CommissionRule } from './model/CommissionRule.js';
import { NotificationTemplate } from './model/NotificationTemplate.js';
import { WalletTransaction } from './model/WalletTransaction.js';
import { Notification } from './model/AdminNotification.js';
import { Vehicle } from './model/Vehicle.js';
import { VehicleBrand } from './model/VehicleBrand.js';
import { VehicleModel } from './model/VehicleModel.js';
import { EvNotification } from './model/EvNotification.js';
import { LocationMaster } from './model/LocationMaster.js';
import { Invoice } from './model/Invoice.js';
import { Rating } from './model/Rating.js';
import { Favourite } from './model/Favourite.js';
import { SavedCard } from './model/SavedCard.js';
import { WalletTopUp } from './model/WalletTopUp.js';
import { PaymentGatewayConfig } from './model/PaymentGatewayConfig.js';
import { WebsiteContactInfo } from './model/WebsiteContactInfo.js';
import { WebsiteQuery } from './model/WebsiteQuery.js';
import { WebsitePartnerRequest } from './model/WebsitePartnerRequest.js';
import { AccountDeleteRequest } from './model/AccountDeleteRequest.js';
import { GovernmentEnergyRate } from './model/GovernmentEnergyRate.js';
import { AppVersionConfig } from './model/AppVersionConfig.js';
import { WebsiteBlog } from './model/WebsiteBlog.js';
import { RoleConfig } from './model/RoleConfig.js';
import { Role } from './model/Role.js';
import { StationSetting } from './model/StationSetting.js';
import { OtpVerification } from './model/OtpVerification.js';
import { ActivityLog } from './model/ActivityLog.js';
import { OrphanedTelemetry } from './model/OrphanedTelemetry.js';

import { User as TechnicianUser } from './model/Technician/User.js';
import { Fault } from './model/Technician/Fault.js';
import { InspectionChecklist } from './model/Technician/InspectionChecklist.js';
import { ServiceReport } from './model/Technician/ServiceReport.js';
import { InventoryPart } from './model/Technician/InventoryPart.js';
import { InventoryRequest } from './model/Technician/InventoryRequest.js';
import { InventoryUsage } from './model/Technician/InventoryUsage.js';
import { SupportTicket as TechnicianSupportTicket } from './model/Technician/SupportTicket.js';
import { Notification as TechnicianNotification } from './model/Technician/Notification.js';

import { StationRequest as StationOwnerRequest } from './model/StationOwner/StationRequest.js';
import { ChargerRequest as StationOwnerChargerRequest } from './model/StationOwner/ChargerRequest.js';
import { MaintenanceRequest as StationOwnerMaintenanceRequest } from './model/StationOwner/MaintenanceRequest.js';
import { StationOwnerUser } from './model/StationOwner/User.js';
import { Booking as StationOwnerBooking } from './model/StationOwner/Booking.js';
import { Settlement as StationOwnerSettlement } from './model/StationOwner/Settlement.js';
import { Ticket as StationOwnerTicket } from './model/StationOwner/Ticket.js';
import { StationOwnerNotification } from './model/StationOwner/Notification.js';

export class DefaultSequelizeInstance {
  /**
   * Fields
   */
  private static readonly DEFAULT_RETRIES = 5;
  private static readonly DEFAULT_RETRY_DELAY = 5000;
  private static instance: Sequelize | null = null;
  private static logger: Logger<ILogObj>;
  private static config: BootstrapConfig;

  private constructor() {}

  public static getInstance(config: BootstrapConfig, logger?: Logger<ILogObj>): Sequelize {
    if (!DefaultSequelizeInstance.instance) {
      DefaultSequelizeInstance.config = config;
      DefaultSequelizeInstance.logger = logger
        ? logger.getSubLogger({ name: this.name })
        : new Logger<ILogObj>({ name: this.name });

      DefaultSequelizeInstance.instance = this.createSequelizeInstance();
    }
    return DefaultSequelizeInstance.instance;
  }

  public static async initializeSequelize(_sync: boolean = false): Promise<void> {
    let retryCount = 0;
    const maxRetries = this.config.database.maxRetries ?? this.DEFAULT_RETRIES;
    const retryDelay = this.config.database.retryDelay ?? this.DEFAULT_RETRY_DELAY;
    while (retryCount < maxRetries) {
      try {
        await this.instance!.authenticate();
        this.logger.info('Database connection has been established successfully');

        try {
          if (process.env.READ_ONLY_DB === 'true') {
            this.logger.warn('READ_ONLY_DB=true: skipping Users/Bookings auto-heal ALTER TABLE on connect.');
          } else {
            await this.instance!.query('ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "currentSessionId" VARCHAR(255);');
            await this.instance!.query('ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "currentPower" DOUBLE PRECISION;');
            await this.instance!.query('ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "linkedTxDbId" INTEGER;');
            await this.instance!.query('ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "finalMeterReceived" BOOLEAN DEFAULT false;');
            await this.instance!.query('ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "reversed" BOOLEAN DEFAULT false;');
            await this.instance!.query('ALTER TABLE "SupportTickets" ADD COLUMN IF NOT EXISTS "adminId" VARCHAR(255);');
            // Auto-heal BRD Ownership, Invoice, Settlement & Expense fields
            await this.instance!.query('ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "stationOwnerType" VARCHAR(50) DEFAULT \'JAKHAR\';');
            await this.instance!.query('ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "landOwnerType" VARCHAR(50) DEFAULT \'JAKHAR\';');
            await this.instance!.query('ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "landOwnerId" VARCHAR(255);');
            await this.instance!.query('ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "ownershipModel" VARCHAR(50) DEFAULT \'MODEL_A\';');
            await this.instance!.query('ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "agreementReference" VARCHAR(255);');
            await this.instance!.query('ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "sacCode" VARCHAR(50) DEFAULT \'998714\';');
            await this.instance!.query('ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "cmsCommissionRate" DOUBLE PRECISION DEFAULT 5.00;');
            await this.instance!.query('ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "landRentAmount" DOUBLE PRECISION DEFAULT 0;');
            await this.instance!.query('ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "landRentBasis" VARCHAR(50) DEFAULT \'FIXED_MONTHLY\';');
            await this.instance!.query('ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "landRentCollectionRole" VARCHAR(50) DEFAULT \'AGENT\';');
            await this.instance!.query('ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "defaultRentBasis" VARCHAR(50) DEFAULT \'FIXED_MONTHLY\';');
            await this.instance!.query('ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "defaultRentAmount" DOUBLE PRECISION DEFAULT 0.00;');
            await this.instance!.query('ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "defaultRentCollectionRole" VARCHAR(50) DEFAULT \'JAKHAR_COLLECTS\';');

            await this.instance!.query('ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "supplierLegalName" VARCHAR(255);');
            await this.instance!.query('ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "supplierGstin" VARCHAR(50);');
            await this.instance!.query('ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "supplierAddress" VARCHAR(500);');
            await this.instance!.query('ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "supplierState" VARCHAR(100);');
            await this.instance!.query('ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "customerGstin" VARCHAR(50);');
            await this.instance!.query('ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "placeOfSupply" VARCHAR(100);');
            await this.instance!.query('ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "sacCode" VARCHAR(50) DEFAULT \'998714\';');
            await this.instance!.query('ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "isInterState" BOOLEAN DEFAULT false;');
            await this.instance!.query('ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "cgstAmount" DOUBLE PRECISION DEFAULT 0;');
            await this.instance!.query('ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "sgstAmount" DOUBLE PRECISION DEFAULT 0;');
            await this.instance!.query('ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "igstAmount" DOUBLE PRECISION DEFAULT 0;');
            await this.instance!.query('ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "narration" TEXT;');
            await this.instance!.query('ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "ownershipModel" VARCHAR(50) DEFAULT \'MODEL_A\';');
            await this.instance!.query('ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "invoiceType" VARCHAR(50) DEFAULT \'CHARGING_INVOICE\';');

            await this.instance!.query('ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "settlementType" VARCHAR(50) DEFAULT \'STATION_OWNER\';');
            await this.instance!.query('ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "landOwnerId" VARCHAR(255);');
            await this.instance!.query('ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "totalChargingUnits" DOUBLE PRECISION DEFAULT 0;');
            await this.instance!.query('ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "cmsCommissionAmount" DOUBLE PRECISION DEFAULT 0;');
            await this.instance!.query('ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "landRentDeduction" DOUBLE PRECISION DEFAULT 0;');
            await this.instance!.query('ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "operatingExpenseDeduction" DOUBLE PRECISION DEFAULT 0;');
            await this.instance!.query('ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "taxDeduction" DOUBLE PRECISION DEFAULT 0;');
            await this.instance!.query('ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "adminId" VARCHAR(255);');
            await this.instance!.query('ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "adminCommissionAmount" DOUBLE PRECISION;');
            await this.instance!.query('ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "ownerCommissionAmount" DOUBLE PRECISION;');
            await this.instance!.query('ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "adminCommissionRate" DOUBLE PRECISION;');
            await this.instance!.query('ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "ownerCommissionRate" DOUBLE PRECISION;');
          }
        } catch (colErr) {
          this.logger.warn('Column currentSessionId/currentPower/linkedTxDbId check failed or already exists:', colErr);
        }

        await this.syncDb();

        break;
      } catch (error) {
        retryCount++;
        this.logger.error(
          `Failed to connect to the database (attempt ${retryCount}/${maxRetries}):`,
          error,
        );
        if (retryCount < maxRetries) {
          this.logger.info(`Retrying in ${retryDelay / 1000} seconds...`);
          await new Promise((resolve) => setTimeout(resolve, retryDelay));
        } else {
          this.logger.error('Max retries reached. Unable to establish database connection.');
        }
      }
    }
    this.logger.info(`Sequelize initialized: ${JSON.stringify(this.instance?.config || {})}`);
  }

  private static async syncDb(): Promise<void> {
    if (this.config.database.sync) {
      const alter = this.config.database.alter;
      const force = this.config.database.force;
      if (force) {
        this.logger.info('Database force synchronizing');
        await this.instance!.sync({ force: true });
        this.logger.info('Database force synchronized');
      } else if (alter) {
        this.logger.info('Database altering');
        await this.instance!.sync({ alter: true });
        this.logger.info('Database altered');
      } else {
        this.logger.info('Database synchronizing');
        await this.instance!.sync();
        this.logger.info('Database synchronized');
      }

      // Ensure core tables (User, Charger, Station, OtpVerification) match model definitions to prevent missing column errors
      try {
        this.logger.info('Checking core tables (User, Charger, Station, OtpVerification) for schema updates...');
        await User.sync({ alter: true });
        await Booking.sync({ alter: true });
        await Charger.sync({ alter: true });
        await Station.sync({ alter: true });
        await Offer.sync({ alter: true });
        await OtpVerification.sync({ alter: true });
        await ActivityLog.sync({ alter: true });
        await PaymentGatewayConfig.sync({ alter: true });
        await CrmOnboardingRequest.sync({ alter: true });
        this.logger.info('Core table schemas verified successfully.');
      } catch (schemaSyncErr) {
        this.logger.warn('Non-fatal warning while syncing core tables:', schemaSyncErr);
      }
    }
  }

  private static createSequelizeInstance() {
    const sequelize = new Sequelize({
      host: this.config.database.host,
      port: this.config.database.port,
      database: this.config.database.database,
      dialect: this.config.database.dialect as Dialect,
      username: this.config.database.username,
      password: this.config.database.password,
      models: [
        AsyncJobStatus,
        Authorization,
        Boot,
        Certificate,
        Role,
        InstalledCertificate,
        InstallCertificateAttempt,
        DeleteCertificateAttempt,
        ChangeConfiguration,
        ChargingNeeds,
        ChargingProfile,
        ChargingSchedule,
        ChargingStation,
        ChargingStationNetworkProfile,
        ChargingStationSecurityInfo,
        ChargingStationSequence,
        Component,
        ComponentVariable,
        CompositeSchedule,
        Connector,
        Evse,
        EvseType,
        EventData,
        Location,
        MeterValue,
        MessageInfo,
        OCPPMessage,
        Reservation,
        SalesTariff,
        SecurityEvent,
        SetNetworkProfile,
        ServerNetworkProfile,
        Transaction,
        StartTransaction,
        StatusNotification,
        StopTransaction,
        LatestStatusNotification,
        Subscription,
        TransactionEvent,
        Tariff,
        VariableAttribute,
        VariableCharacteristics,
        VariableMonitoring,
        VariableMonitoringStatus,
        VariableStatus,
        Variable,
        LocalListAuthorization,
        LocalListVersion,
        LocalListVersionAuthorization,
        SendLocalList,
        SendLocalListAuthorization,
        Tenant,
        TenantPartner,
        User,
        ApprovalRequest,
        CrmOnboardingRequest,
        Station,
        StationExpense,
        StationSetting,
        Charger,
        ChargerType,
        ConnectorType,
        Booking,
        Refund,
        Settlement,
        Offer,
        SupportTicket,
        SupportCategory,
        DocumentType,
        OfferCategory,
        CommissionRule,
        NotificationTemplate,
        WalletTransaction,
        Notification,
        Vehicle,
        VehicleBrand,
        VehicleModel,
        Invoice,
        Rating,
        Favourite,
        SavedCard,
        WalletTopUp,
        PaymentGatewayConfig,
        EvNotification,
        TechnicianUser,
        Fault,
        InspectionChecklist,
        ServiceReport,
        InventoryPart,
        InventoryRequest,
        InventoryUsage,
        TechnicianSupportTicket,
        TechnicianNotification,
        StationOwnerRequest,
        StationOwnerChargerRequest,
        StationOwnerMaintenanceRequest,
        StationOwnerUser,
        StationOwnerBooking,
        StationOwnerSettlement,
        StationOwnerTicket,
        StationOwnerNotification,
        WebsiteContactInfo,
        WebsiteQuery,
        WebsitePartnerRequest,
        AccountDeleteRequest,
        GovernmentEnergyRate,
        AppVersionConfig,
        WebsiteBlog,
        RoleConfig,
        LocationMaster,
        OtpVerification,
        ActivityLog,
        OrphanedTelemetry,
      ],
      pool: this.config.database.pool,
      ...(this.config.database.ssl && {
        dialectOptions: {
          ssl: this.config.database.ssl,
        },
      }),
      logging: (_sql: string, _timing?: number) => {},
    });

    return sequelize;
  }
}
