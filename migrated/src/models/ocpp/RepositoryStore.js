import { BaseRepository } from '../BaseRepository.js';
import {
  AuthorizationRepository,
  BootRepository,
  ChargingStationSequenceRepository,
  OCPPMessageRepository,
  OtpVerificationRepository,
  SecurityEventRepository,
  ServerNetworkProfileRepository,
  SubscriptionRepository,
  TariffRepository,
} from './CoreRepositories.js';
import {
  CertificateRepository,
  ChangeConfigurationRepository,
  ChargingProfileRepository,
  ChargingStationSecurityInfoRepository,
  LocalAuthListRepository,
  MessageInfoRepository,
  ReservationRepository,
  TenantRepository,
  VariableMonitoringRepository,
} from './ExtendedRepositories.js';
import { DeviceModelRepository } from './DeviceModelRepository.js';
import { LocationRepository } from './LocationRepository.js';
import { TransactionEventRepository } from './TransactionEventRepository.js';

export class RepositoryStore {
  constructor(logger = console) {
    this.authorizationRepository = new AuthorizationRepository(logger);
    this.bootRepository = new BootRepository(logger);
    this.certificateRepository = new CertificateRepository(logger);
    this.installedCertificateRepository = new BaseRepository({
      tableName: 'InstalledCertificates',
      primaryKey: 'id',
      hasTenantId: true,
      resolveStationId: true,
      logger,
    });
    this.installCertificateAttemptRepository = new BaseRepository({
      tableName: 'InstallCertificateAttempts',
      primaryKey: 'id',
      hasTenantId: true,
      resolveStationId: true,
      logger,
    });
    this.deleteCertificateAttemptRepository = new BaseRepository({
      tableName: 'DeleteCertificateAttempts',
      primaryKey: 'id',
      hasTenantId: true,
      resolveStationId: true,
      logger,
    });
    this.changeConfigurationRepository = new ChangeConfigurationRepository(logger);
    this.chargingProfileRepository = new ChargingProfileRepository(logger);
    this.chargingStationSecurityInfoRepository = new ChargingStationSecurityInfoRepository(logger);
    this.chargingStationSequenceRepository = new ChargingStationSequenceRepository(logger);
    this.componentRepository = new BaseRepository({
      tableName: 'Components',
      primaryKey: 'id',
      hasTenantId: true,
      logger,
    });
    this.deviceModelRepository = new DeviceModelRepository(logger);
    this.localAuthListRepository = new LocalAuthListRepository(logger);
    this.locationRepository = new LocationRepository(logger);
    this.messageInfoRepository = new MessageInfoRepository(logger);
    this.ocppMessageRepository = new OCPPMessageRepository(logger);
    this.reservationRepository = new ReservationRepository(logger);
    this.securityEventRepository = new SecurityEventRepository(logger);
    this.subscriptionRepository = new SubscriptionRepository(logger);
    this.tariffRepository = new TariffRepository(logger);
    this.transactionEventRepository = new TransactionEventRepository(
      this.chargingStationSequenceRepository,
      logger,
    );
    this.variableMonitoringRepository = new VariableMonitoringRepository(logger);
    this.tenantRepository = new TenantRepository(logger);
    this.serverNetworkProfileRepository = new ServerNetworkProfileRepository(logger);
    this.setNetworkProfileRepository = new BaseRepository({
      tableName: 'SetNetworkProfiles',
      primaryKey: 'id',
      hasTenantId: true,
      resolveStationId: true,
      logger,
    });
    this.otpVerificationRepository = new OtpVerificationRepository(logger);
    this.asyncJobStatusRepository = new BaseRepository({
      tableName: 'AsyncJobStatuses',
      primaryKey: 'jobId',
      hasTenantId: true,
      logger,
    });

    // Convenience uppercase aliases expected by legacy CitrineOS/Jakhar admin services
    this.Authorization = this.authorizationRepository;
    this.Connector = this.locationRepository.connector;
    this.ChargingStation = this.locationRepository.chargingStation;
    this.Evse = this.locationRepository.evse;
    this.Location = this.locationRepository;
    this.Tariff = this.tariffRepository;
    this.Tenant = this.tenantRepository;
    this.Transaction = this.transactionEventRepository.transaction;
  }
}
