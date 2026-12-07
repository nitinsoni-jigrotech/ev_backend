-- ============================================================================
-- CitrineOS + Jakhar EV Platform — Consolidated PostgreSQL Schema (New DB Only)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Core OCPP & Tenant Tables
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "Tenants" (
  "id" SERIAL PRIMARY KEY,
  "name" VARCHAR(255) NOT NULL DEFAULT 'Default Tenant',
  "isUserTenant" BOOLEAN DEFAULT FALSE,
  "maxChargingStations" INTEGER,
  "cmsCommissionRate" DOUBLE PRECISION DEFAULT 5.00,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "TenantPartners" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1 REFERENCES "Tenants"("id") ON DELETE CASCADE,
  "partnerProfileOCPI" JSONB,
  "countryCode" VARCHAR(16),
  "partyId" VARCHAR(32),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "Locations" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "name" VARCHAR(255),
  "address" VARCHAR(512),
  "city" VARCHAR(255),
  "postalCode" VARCHAR(64),
  "state" VARCHAR(255),
  "country" VARCHAR(255),
  "coordinates" GEOMETRY(Point, 4326),
  "publishUpstream" BOOLEAN DEFAULT TRUE,
  "timeZone" VARCHAR(128) DEFAULT 'Asia/Kolkata',
  "parkingType" VARCHAR(64),
  "facilities" JSONB,
  "openingHours" JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "ChargingStations" (
  "id" VARCHAR(255) PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "locationId" INTEGER REFERENCES "Locations"("id") ON DELETE SET NULL,
  "isOnline" BOOLEAN NOT NULL DEFAULT FALSE,
  "protocol" VARCHAR(64),
  "chargePointVendor" VARCHAR(255),
  "chargePointModel" VARCHAR(255),
  "floorLevel" VARCHAR(64),
  "parkingRestrictions" JSONB,
  "capabilities" JSONB,
  "coordinates" GEOMETRY(Point, 4326),
  "use16StatusNotification0" BOOLEAN DEFAULT FALSE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "ChargingStationSequences" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255) NOT NULL,
  "type" VARCHAR(64) NOT NULL,
  "value" BIGINT NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("tenantId", "ocppConnectionName", "type")
);

CREATE TABLE IF NOT EXISTS "EvseTypes" (
  "databaseId" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "id" INTEGER NOT NULL,
  "connectorId" INTEGER,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "Evses" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255),
  "evseTypeId" INTEGER,
  "evseId" VARCHAR(255),
  "stationId" VARCHAR(255),
  "physicalReference" VARCHAR(255),
  "removed" BOOLEAN DEFAULT FALSE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "Connectors" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255),
  "stationId" VARCHAR(255),
  "evseId" INTEGER,
  "evseTypeConnectorId" INTEGER,
  "connectorId" INTEGER NOT NULL,
  "status" VARCHAR(64) DEFAULT 'Available',
  "errorCode" VARCHAR(64) DEFAULT 'NoError',
  "timestamp" TIMESTAMPTZ DEFAULT NOW(),
  "info" TEXT,
  "vendorId" VARCHAR(255),
  "vendorErrorCode" VARCHAR(255),
  "type" VARCHAR(64),
  "format" VARCHAR(64),
  "powerType" VARCHAR(64),
  "maximumAmperage" INTEGER,
  "maximumVoltage" INTEGER,
  "maximumPowerWatts" INTEGER,
  "termsAndConditionsUrl" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "Tariffs" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "currency" VARCHAR(16) NOT NULL DEFAULT 'INR',
  "pricePerKwh" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "pricePerMin" DOUBLE PRECISION,
  "pricePerSession" DOUBLE PRECISION,
  "authorizationAmount" DOUBLE PRECISION,
  "paymentFee" DOUBLE PRECISION,
  "taxRate" DOUBLE PRECISION DEFAULT 18,
  "tariffAltText" JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "Authorizations" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "idToken" VARCHAR(255) NOT NULL,
  "idTokenType" VARCHAR(64),
  "status" VARCHAR(64) DEFAULT 'Accepted',
  "cacheExpiryDateTime" TIMESTAMPTZ,
  "chargingPriority" INTEGER,
  "language1" VARCHAR(16),
  "language2" VARCHAR(16),
  "personalMessage" JSONB,
  "groupAuthorizationId" INTEGER,
  "allowedConnectorTypes" JSONB,
  "disallowedEvseIdPrefixes" JSONB,
  "concurrentTransaction" BOOLEAN DEFAULT FALSE,
  "realTimeAuth" VARCHAR(32) DEFAULT 'Never',
  "realTimeAuthUrl" TEXT,
  "realTimeAuthTimeout" INTEGER,
  "tariffId" INTEGER,
  "additionalInfo" JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "Boots" (
  "id" VARCHAR(255) PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "lastBootTime" TIMESTAMPTZ,
  "heartbeatInterval" INTEGER,
  "bootRetryInterval" INTEGER,
  "status" VARCHAR(64),
  "statusInfo" JSONB,
  "getBaseReportOnPending" BOOLEAN DEFAULT FALSE,
  "variablesRejectedOnLastBoot" JSONB,
  "bootWithRejectedVariables" BOOLEAN DEFAULT FALSE,
  "changeConfigurationsOnPending" BOOLEAN DEFAULT FALSE,
  "getConfigurationsOnPending" BOOLEAN DEFAULT FALSE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "ChangeConfigurations" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255) NOT NULL,
  "key" VARCHAR(255) NOT NULL,
  "value" TEXT,
  "readonly" BOOLEAN DEFAULT FALSE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "Transactions" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "transactionId" VARCHAR(255) NOT NULL,
  "ocppConnectionName" VARCHAR(255) NOT NULL,
  "stationId" VARCHAR(255),
  "evseId" INTEGER,
  "connectorId" INTEGER,
  "authorizationId" INTEGER,
  "tariffId" INTEGER,
  "isActive" BOOLEAN DEFAULT TRUE,
  "chargingState" VARCHAR(64),
  "timeSpentCharging" INTEGER,
  "totalKwh" DOUBLE PRECISION DEFAULT 0,
  "meterStart" DOUBLE PRECISION DEFAULT 0,
  "stoppedReason" VARCHAR(64),
  "remoteStartId" INTEGER,
  "totalCost" DOUBLE PRECISION DEFAULT 0,
  "startTime" TIMESTAMPTZ,
  "endTime" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "TransactionEvents" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255),
  "eventType" VARCHAR(64),
  "meterValue" JSONB,
  "timestamp" TIMESTAMPTZ,
  "triggerReason" VARCHAR(64),
  "seqNo" INTEGER,
  "offline" BOOLEAN,
  "numberOfPhasesUsed" INTEGER,
  "cableMaxCurrent" INTEGER,
  "reservationId" INTEGER,
  "transactionDatabaseId" INTEGER REFERENCES "Transactions"("id") ON DELETE CASCADE,
  "transactionInfo" JSONB,
  "evseId" INTEGER,
  "idTokenValue" VARCHAR(255),
  "idTokenType" VARCHAR(64),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "StartTransactions" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255),
  "meterStart" INTEGER,
  "timestamp" TIMESTAMPTZ,
  "connectorDatabaseId" INTEGER,
  "connectorId" INTEGER,
  "transactionDatabaseId" INTEGER,
  "reservationId" INTEGER,
  "idTokenDatabaseId" INTEGER,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "StopTransactions" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255),
  "meterStop" INTEGER,
  "timestamp" TIMESTAMPTZ,
  "reason" VARCHAR(64),
  "transactionDatabaseId" INTEGER,
  "idTokenDatabaseId" INTEGER,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "MeterValues" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "transactionEventId" INTEGER,
  "transactionDatabaseId" INTEGER,
  "connectorId" INTEGER,
  "sampledValue" JSONB,
  "timestamp" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "Components" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "name" VARCHAR(255) NOT NULL,
  "instance" VARCHAR(255),
  "evseDatabaseId" INTEGER,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "Variables" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "name" VARCHAR(255) NOT NULL,
  "instance" VARCHAR(255),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "ComponentVariables" (
  "componentId" INTEGER NOT NULL REFERENCES "Components"("id") ON DELETE CASCADE,
  "variableId" INTEGER NOT NULL REFERENCES "Variables"("id") ON DELETE CASCADE,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY ("componentId", "variableId")
);

CREATE TABLE IF NOT EXISTS "VariableAttributes" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255),
  "type" VARCHAR(64) DEFAULT 'Actual',
  "dataType" VARCHAR(64) DEFAULT 'string',
  "value" TEXT,
  "mutability" VARCHAR(64) DEFAULT 'ReadWrite',
  "persistent" BOOLEAN DEFAULT FALSE,
  "constant" BOOLEAN DEFAULT FALSE,
  "generatedAt" TIMESTAMPTZ DEFAULT NOW(),
  "componentId" INTEGER REFERENCES "Components"("id") ON DELETE CASCADE,
  "variableId" INTEGER REFERENCES "Variables"("id") ON DELETE CASCADE,
  "evseDatabaseId" INTEGER,
  "bootConfigId" VARCHAR(255),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "VariableCharacteristics" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "unit" VARCHAR(64),
  "dataType" VARCHAR(64),
  "minLimit" DOUBLE PRECISION,
  "maxLimit" DOUBLE PRECISION,
  "valuesList" TEXT,
  "supportsMonitoring" BOOLEAN DEFAULT FALSE,
  "variableId" INTEGER,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "VariableStatuses" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "value" TEXT,
  "status" VARCHAR(64),
  "statusInfo" JSONB,
  "variableAttributeId" INTEGER,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "StatusNotifications" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255),
  "stationId" VARCHAR(255),
  "evseId" INTEGER,
  "connectorId" INTEGER,
  "connectorStatus" VARCHAR(64),
  "timestamp" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "LatestStatusNotifications" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255),
  "stationId" VARCHAR(255),
  "evseId" INTEGER,
  "connectorId" INTEGER,
  "statusNotificationId" INTEGER,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "OCPPMessages" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255),
  "stationId" VARCHAR(255),
  "correlationId" VARCHAR(255),
  "origin" VARCHAR(64),
  "state" VARCHAR(64),
  "protocol" VARCHAR(32),
  "action" VARCHAR(128),
  "message" JSONB,
  "timestamp" TIMESTAMPTZ DEFAULT NOW(),
  "requestMessageId" VARCHAR(255),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "ServerNetworkProfiles" (
  "id" VARCHAR(255) PRIMARY KEY,
  "host" VARCHAR(255),
  "port" INTEGER,
  "pingInterval" INTEGER,
  "protocols" JSONB,
  "messageTimeout" INTEGER,
  "securityProfile" INTEGER,
  "allowUnknownChargingStations" BOOLEAN,
  "tlsKeyFilePath" TEXT,
  "tlsCertificateChainFilePath" TEXT,
  "mtlsCertificateAuthorityKeyFilePath" TEXT,
  "rootCACertificateFilePath" TEXT,
  "tenantPathMapping" JSONB,
  "dynamicTenantResolution" BOOLEAN,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "SetNetworkProfiles" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255),
  "correlationId" VARCHAR(255),
  "websocketServerConfigId" VARCHAR(255),
  "configurationSlot" INTEGER,
  "ocppVersion" VARCHAR(32),
  "ocppTransport" VARCHAR(32),
  "ocppCsmsUrl" TEXT,
  "messageTimeout" INTEGER,
  "securityProfile" INTEGER,
  "ocppInterface" VARCHAR(64),
  "apn" JSONB,
  "vpn" JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "ChargingStationNetworkProfiles" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255),
  "configurationSlot" INTEGER,
  "websocketServerConfigId" VARCHAR(255),
  "setNetworkProfileId" INTEGER,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "Subscriptions" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255),
  "onConnect" BOOLEAN DEFAULT FALSE,
  "onClose" BOOLEAN DEFAULT FALSE,
  "onMessage" BOOLEAN DEFAULT FALSE,
  "sentMessage" BOOLEAN DEFAULT FALSE,
  "messageRegexFilter" TEXT,
  "url" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "SecurityEvents" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255),
  "type" VARCHAR(128),
  "timestamp" TIMESTAMPTZ,
  "techInfo" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "Certificates" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "serialNumber" BIGINT,
  "issuerName" VARCHAR(512),
  "organizationName" VARCHAR(255),
  "commonName" VARCHAR(255),
  "keyLength" INTEGER,
  "validBefore" TIMESTAMPTZ,
  "signatureAlgorithm" VARCHAR(128),
  "countryName" VARCHAR(16),
  "isCA" BOOLEAN DEFAULT FALSE,
  "pathLen" INTEGER,
  "certificateFileId" TEXT,
  "certificateFileHash" TEXT,
  "privateKeyFileId" TEXT,
  "signedBy" VARCHAR(255),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "InstalledCertificates" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255),
  "hashAlgorithm" VARCHAR(64),
  "issuerNameHash" VARCHAR(255),
  "issuerKeyHash" VARCHAR(255),
  "serialNumber" VARCHAR(255),
  "certificateType" VARCHAR(64),
  "certificateId" INTEGER,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "InstallCertificateAttempts" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255),
  "certificateType" VARCHAR(64),
  "status" VARCHAR(64),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "DeleteCertificateAttempts" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255),
  "status" VARCHAR(64),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "ChargingProfiles" (
  "databaseId" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255),
  "id" INTEGER,
  "stackLevel" INTEGER,
  "chargingProfilePurpose" VARCHAR(64),
  "chargingProfileKind" VARCHAR(64),
  "recurrencyKind" VARCHAR(64),
  "validFrom" TIMESTAMPTZ,
  "validTo" TIMESTAMPTZ,
  "evseId" INTEGER,
  "isActive" BOOLEAN DEFAULT FALSE,
  "chargingLimitSource" VARCHAR(64),
  "transactionDatabaseId" INTEGER,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "ChargingSchedules" (
  "databaseId" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255),
  "id" INTEGER,
  "startSchedule" TIMESTAMPTZ,
  "duration" INTEGER,
  "chargingRateUnit" VARCHAR(16),
  "minChargingRate" DOUBLE PRECISION,
  "chargingSchedulePeriod" JSONB,
  "chargingProfileDatabaseId" INTEGER,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "SalesTariffs" (
  "databaseId" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "id" INTEGER,
  "salesTariffDescription" TEXT,
  "numEPriceLevels" INTEGER,
  "salesTariffEntry" JSONB,
  "chargingScheduleDatabaseId" INTEGER,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "ChargingNeeds" (
  "databaseId" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "acChargingParameters" JSONB,
  "dcChargingParameters" JSONB,
  "requestedEnergyTransfer" VARCHAR(64),
  "maxScheduleTuples" INTEGER,
  "departureTime" TIMESTAMPTZ,
  "evseDatabaseId" INTEGER,
  "transactionDatabaseId" INTEGER,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "CompositeSchedules" (
  "databaseId" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255),
  "evseId" INTEGER,
  "duration" INTEGER,
  "scheduleStart" TIMESTAMPTZ,
  "chargingRateUnit" VARCHAR(16),
  "chargingSchedulePeriod" JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "ChargingStationSecurityInfos" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255),
  "publicKeyFileId" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "LocalListVersions" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255),
  "versionNumber" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "SendLocalLists" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255),
  "correlationId" VARCHAR(255),
  "versionNumber" INTEGER,
  "updateType" VARCHAR(32),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "LocalListAuthorizations" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "authorizationId" INTEGER,
  "idToken" VARCHAR(255),
  "idTokenType" VARCHAR(64),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "LocalListVersionAuthorizations" (
  "localListVersionId" INTEGER NOT NULL,
  "authorizationId" INTEGER NOT NULL,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY ("localListVersionId", "authorizationId")
);

CREATE TABLE IF NOT EXISTS "SendLocalListAuthorizations" (
  "sendLocalListId" INTEGER NOT NULL,
  "authorizationId" INTEGER NOT NULL,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY ("sendLocalListId", "authorizationId")
);

CREATE TABLE IF NOT EXISTS "MessageInfos" (
  "databaseId" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255),
  "id" INTEGER,
  "priority" VARCHAR(64),
  "state" VARCHAR(64),
  "startDateTime" TIMESTAMPTZ,
  "endDateTime" TIMESTAMPTZ,
  "transactionId" VARCHAR(255),
  "message" JSONB,
  "active" BOOLEAN DEFAULT TRUE,
  "displayComponentId" INTEGER,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "Reservations" (
  "databaseId" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255),
  "id" INTEGER,
  "expiryDateTime" TIMESTAMPTZ,
  "connectorType" VARCHAR(64),
  "reserveStatus" VARCHAR(64),
  "isActive" BOOLEAN DEFAULT TRUE,
  "terminatedByTransaction" VARCHAR(255),
  "idToken" JSONB,
  "groupIdToken" JSONB,
  "evseId" INTEGER,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "VariableMonitorings" (
  "databaseId" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255),
  "id" INTEGER,
  "transaction" BOOLEAN,
  "value" DOUBLE PRECISION,
  "type" VARCHAR(64),
  "severity" INTEGER,
  "variableId" INTEGER,
  "componentId" INTEGER,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "VariableMonitoringStatuses" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "status" VARCHAR(64),
  "statusInfo" JSONB,
  "variableMonitoringId" INTEGER,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "EventData" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL DEFAULT 1,
  "ocppConnectionName" VARCHAR(255),
  "eventId" INTEGER,
  "timestamp" TIMESTAMPTZ,
  "trigger" VARCHAR(64),
  "cause" INTEGER,
  "actualValue" TEXT,
  "techCode" TEXT,
  "techInfo" TEXT,
  "cleared" BOOLEAN,
  "transactionId" VARCHAR(255),
  "variableMonitoringId" INTEGER,
  "eventNotificationType" VARCHAR(64),
  "variableId" INTEGER,
  "componentId" INTEGER,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 2. Jakhar EV, Portal, Admin, Finance, CRM, Owner & Technician Tables
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "Users" (
  "id" VARCHAR(255) PRIMARY KEY,
  "name" VARCHAR(255),
  "fullName" VARCHAR(255),
  "email" VARCHAR(255),
  "mobile" VARCHAR(64),
  "phone" VARCHAR(64),
  "phoneNumber" VARCHAR(64),
  "countryCode" VARCHAR(16) DEFAULT '+91',
  "password" VARCHAR(255),
  "role" VARCHAR(64) DEFAULT 'EV_USER',
  "accountType" VARCHAR(64),
  "status" VARCHAR(64) DEFAULT 'Active',
  "walletBalance" NUMERIC(14, 2) DEFAULT 0,
  "mpin" VARCHAR(255),
  "mpinHash" VARCHAR(255),
  "biometricEnabled" BOOLEAN DEFAULT FALSE,
  "fcmToken" TEXT,
  "address" TEXT,
  "city" VARCHAR(255),
  "state" VARCHAR(255),
  "pincode" VARCHAR(32),
  "latitude" DOUBLE PRECISION,
  "longitude" DOUBLE PRECISION,
  "profileImage" TEXT,
  "currentSessionId" VARCHAR(255),
  "userCode" VARCHAR(64),
  "assignedAdminId" VARCHAR(255),
  "adminId" VARCHAR(255),
  "createdBy" VARCHAR(255),
  "parentAdminId" VARCHAR(255),
  "assignedStations" JSONB,
  "assignedOwners" JSONB,
  "permissions" JSONB,
  "bankDetails" JSONB,
  "defaultRentBasis" VARCHAR(50) DEFAULT 'FIXED_MONTHLY',
  "defaultRentAmount" DOUBLE PRECISION DEFAULT 0.00,
  "defaultRentCollectionRole" VARCHAR(50) DEFAULT 'JAKHAR_COLLECTS',
  "isMobileVerified" BOOLEAN DEFAULT FALSE,
  "isEmailVerified" BOOLEAN DEFAULT FALSE,
  "deletedAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "Stations" (
  "id" VARCHAR(255) PRIMARY KEY,
  "name" VARCHAR(255) NOT NULL,
  "ocppConnectionName" VARCHAR(255),
  "ownerId" VARCHAR(255),
  "ownerName" VARCHAR(255),
  "adminId" VARCHAR(255),
  "landOwnerId" VARCHAR(255),
  "status" VARCHAR(64) DEFAULT 'pending',
  "address" TEXT,
  "city" VARCHAR(255),
  "state" VARCHAR(255),
  "pincode" VARCHAR(32),
  "latitude" DOUBLE PRECISION,
  "longitude" DOUBLE PRECISION,
  "image" TEXT,
  "images" JSONB,
  "pricePerUnit" DOUBLE PRECISION DEFAULT 15,
  "gstPercent" DOUBLE PRECISION DEFAULT 18,
  "maxPower" DOUBLE PRECISION DEFAULT 60,
  "rating" DOUBLE PRECISION DEFAULT 0,
  "reviewCount" INTEGER DEFAULT 0,
  "contactNumber" VARCHAR(32),
  "amenities" JSONB,
  "openingHours" JSONB,
  "tariffPlanId" VARCHAR(255),
  "stationOwnerType" VARCHAR(50) DEFAULT 'JAKHAR',
  "landOwnerType" VARCHAR(50) DEFAULT 'JAKHAR',
  "ownershipModel" VARCHAR(50) DEFAULT 'MODEL_A',
  "platformCommission" DOUBLE PRECISION,
  "hasCustomCommission" BOOLEAN DEFAULT FALSE,
  "agreementReference" VARCHAR(255),
  "sacCode" VARCHAR(50) DEFAULT '998714',
  "cmsCommissionRate" DOUBLE PRECISION DEFAULT 5.00,
  "landRentAmount" DOUBLE PRECISION DEFAULT 0,
  "landRentBasis" VARCHAR(50) DEFAULT 'FIXED_MONTHLY',
  "landRentCollectionRole" VARCHAR(50) DEFAULT 'AGENT',
  "deletedAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "Chargers" (
  "id" VARCHAR(255) PRIMARY KEY,
  "ocppId" VARCHAR(255),
  "stationId" VARCHAR(255),
  "manufacturer" VARCHAR(255),
  "model" VARCHAR(255),
  "serialNumber" VARCHAR(255),
  "connectorType" VARCHAR(64),
  "outputType" VARCHAR(32),
  "type" VARCHAR(64),
  "power" DOUBLE PRECISION DEFAULT 60,
  "voltage" DOUBLE PRECISION,
  "current" DOUBLE PRECISION,
  "status" VARCHAR(64) DEFAULT 'Offline',
  "latitude" DOUBLE PRECISION,
  "longitude" DOUBLE PRECISION,
  "numberOfConnectors" INTEGER DEFAULT 1,
  "connectors" JSONB,
  "taxType" VARCHAR(255),
  "taxValue" DOUBLE PRECISION,
  "idleFee" DOUBLE PRECISION,
  "gracePeriod" INTEGER,
  "timeBasedPricing" BOOLEAN,
  "pricingModel" VARCHAR(255),
  "currency" VARCHAR(255) DEFAULT 'INR',
  "installationDate" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "Bookings" (
  "id" VARCHAR(255) PRIMARY KEY,
  "bookingCode" VARCHAR(64),
  "transactionId" VARCHAR(255),
  "userId" VARCHAR(255),
  "stationId" VARCHAR(255),
  "stationName" VARCHAR(255),
  "chargerId" VARCHAR(255),
  "connectorId" VARCHAR(64),
  "connectorName" VARCHAR(64),
  "gunId" VARCHAR(64),
  "vehicleId" VARCHAR(255),
  "ownerId" VARCHAR(255),
  "adminId" VARCHAR(255),
  "status" VARCHAR(64) DEFAULT 'confirmed',
  "isLive" BOOLEAN DEFAULT FALSE,
  "isPaused" BOOLEAN DEFAULT FALSE,
  "startTime" TIMESTAMPTZ,
  "endTime" TIMESTAMPTZ,
  "confirmedAt" TIMESTAMPTZ,
  "completedAt" TIMESTAMPTZ,
  "cancelledAt" TIMESTAMPTZ,
  "amount" NUMERIC(14, 2) DEFAULT 0,
  "amountReserved" NUMERIC(14, 2) DEFAULT 0,
  "limitAmount" NUMERIC(14, 2) DEFAULT 0,
  "actualAmount" NUMERIC(14, 2) DEFAULT 0,
  "refundedAmount" NUMERIC(14, 2) DEFAULT 0,
  "energy" DOUBLE PRECISION DEFAULT 0,
  "ratePerKwh" DOUBLE PRECISION DEFAULT 15,
  "sessionCharge" NUMERIC(14, 2) DEFAULT 0,
  "convenienceFee" NUMERIC(14, 2) DEFAULT 0,
  "gstPercent" DOUBLE PRECISION DEFAULT 18,
  "chargePercent" DOUBLE PRECISION DEFAULT 0,
  "percentComplete" DOUBLE PRECISION DEFAULT 0,
  "currentPower" DOUBLE PRECISION DEFAULT 0,
  "durationMinutes" INTEGER DEFAULT 0,
  "paidFrom" VARCHAR(64) DEFAULT 'wallet',
  "linkedTxDbId" INTEGER,
  "finalMeterReceived" BOOLEAN DEFAULT FALSE,
  "reversed" BOOLEAN DEFAULT FALSE,
  "adminCommissionAmount" DOUBLE PRECISION,
  "ownerCommissionAmount" DOUBLE PRECISION,
  "adminCommissionRate" DOUBLE PRECISION,
  "ownerCommissionRate" DOUBLE PRECISION,
  "financialSnapshot" JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "PaymentGatewayConfigs" (
  "id" VARCHAR(64) PRIMARY KEY,
  "displayName" VARCHAR(255) NOT NULL,
  "iconUrl" TEXT,
  "description" TEXT,
  "supportedMethods" JSONB,
  "isEnabled" BOOLEAN DEFAULT TRUE,
  "displayOrder" INTEGER DEFAULT 1,
  "credentials" JSONB,
  "config" JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "WalletTopUps" (
  "id" VARCHAR(255) PRIMARY KEY,
  "userId" VARCHAR(255) NOT NULL,
  "amount" NUMERIC(14, 2) NOT NULL,
  "status" VARCHAR(32) DEFAULT 'pending',
  "gateway" VARCHAR(64) DEFAULT 'payu',
  "paymentMethod" VARCHAR(64),
  "paymentMethodLabel" VARCHAR(255),
  "gatewayRef" VARCHAR(255),
  "failureReason" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "WalletTransactions" (
  "id" VARCHAR(255) PRIMARY KEY,
  "userId" VARCHAR(255) NOT NULL,
  "type" VARCHAR(32) NOT NULL,
  "amount" NUMERIC(14, 2) NOT NULL,
  "balanceAfter" NUMERIC(14, 2),
  "title" VARCHAR(255),
  "description" TEXT,
  "status" VARCHAR(32) DEFAULT 'completed',
  "reference" VARCHAR(255),
  "paymentMode" VARCHAR(64),
  "bookingId" VARCHAR(255),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "SavedCards" (
  "id" VARCHAR(255) PRIMARY KEY,
  "userId" VARCHAR(255) NOT NULL,
  "brand" VARCHAR(64),
  "last4" VARCHAR(8),
  "expiryMonth" VARCHAR(4),
  "expiryYear" VARCHAR(8),
  "cardholderName" VARCHAR(255),
  "token" TEXT,
  "isDefault" BOOLEAN DEFAULT FALSE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "Invoices" (
  "id" VARCHAR(255) PRIMARY KEY,
  "invoiceNumber" VARCHAR(128) UNIQUE,
  "bookingId" VARCHAR(255),
  "userId" VARCHAR(255),
  "stationId" VARCHAR(255),
  "amount" NUMERIC(14, 2) DEFAULT 0,
  "taxAmount" NUMERIC(14, 2) DEFAULT 0,
  "totalAmount" NUMERIC(14, 2) DEFAULT 0,
  "status" VARCHAR(64) DEFAULT 'paid',
  "supplierLegalName" VARCHAR(255),
  "supplierGstin" VARCHAR(50),
  "supplierAddress" VARCHAR(500),
  "supplierState" VARCHAR(100),
  "customerGstin" VARCHAR(50),
  "placeOfSupply" VARCHAR(100),
  "sacCode" VARCHAR(50) DEFAULT '998714',
  "isInterState" BOOLEAN DEFAULT FALSE,
  "cgstAmount" DOUBLE PRECISION DEFAULT 0,
  "sgstAmount" DOUBLE PRECISION DEFAULT 0,
  "igstAmount" DOUBLE PRECISION DEFAULT 0,
  "narration" TEXT,
  "ownershipModel" VARCHAR(50) DEFAULT 'MODEL_A',
  "invoiceType" VARCHAR(50) DEFAULT 'CHARGING_INVOICE',
  "payload" JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "Settlements" (
  "id" VARCHAR(255) PRIMARY KEY,
  "userId" VARCHAR(255),
  "ownerId" VARCHAR(255),
  "landOwnerId" VARCHAR(255),
  "stationId" VARCHAR(255),
  "settlementType" VARCHAR(50) DEFAULT 'STATION_OWNER',
  "amount" NUMERIC(14, 2) DEFAULT 0,
  "netAmount" NUMERIC(14, 2) DEFAULT 0,
  "feeAmount" NUMERIC(14, 2) DEFAULT 0,
  "totalChargingUnits" DOUBLE PRECISION DEFAULT 0,
  "cmsCommissionAmount" DOUBLE PRECISION DEFAULT 0,
  "landRentDeduction" DOUBLE PRECISION DEFAULT 0,
  "operatingExpenseDeduction" DOUBLE PRECISION DEFAULT 0,
  "taxDeduction" DOUBLE PRECISION DEFAULT 0,
  "status" VARCHAR(64) DEFAULT 'pending',
  "payoutId" VARCHAR(255),
  "paymentReference" VARCHAR(255),
  "remarks" TEXT,
  "bankSnapshot" JSONB,
  "paidAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "Refunds" (
  "id" VARCHAR(255) PRIMARY KEY,
  "bookingId" VARCHAR(255),
  "userId" VARCHAR(255),
  "amount" NUMERIC(14, 2) DEFAULT 0,
  "reason" TEXT,
  "status" VARCHAR(64) DEFAULT 'pending',
  "processedBy" VARCHAR(255),
  "processedAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "Offers" (
  "id" VARCHAR(255) PRIMARY KEY,
  "title" VARCHAR(255),
  "code" VARCHAR(64) UNIQUE,
  "description" TEXT,
  "discountType" VARCHAR(32) DEFAULT 'percentage',
  "discountValue" DOUBLE PRECISION DEFAULT 0,
  "maxDiscount" DOUBLE PRECISION,
  "minOrderAmount" DOUBLE PRECISION DEFAULT 0,
  "maxUses" INTEGER,
  "usedCount" INTEGER DEFAULT 0,
  "status" VARCHAR(32) DEFAULT 'active',
  "validFrom" TIMESTAMPTZ,
  "validUntil" TIMESTAMPTZ,
  "scheduleDate" VARCHAR(64),
  "scheduleTime" VARCHAR(64),
  "stationId" VARCHAR(255),
  "ownerId" VARCHAR(255),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "OfferCategories" (
  "id" VARCHAR(255) PRIMARY KEY,
  "name" VARCHAR(255) NOT NULL,
  "status" VARCHAR(32) DEFAULT 'Active',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "CommissionRules" (
  "id" VARCHAR(255) PRIMARY KEY,
  "name" VARCHAR(255),
  "govtRate" DOUBLE PRECISION DEFAULT 0,
  "superAdminRate" DOUBLE PRECISION DEFAULT 10,
  "adminShareRate" DOUBLE PRECISION DEFAULT 5,
  "pgRate" DOUBLE PRECISION DEFAULT 2,
  "ownerShareRate" DOUBLE PRECISION DEFAULT 83,
  "status" VARCHAR(32) DEFAULT 'Active',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "StationExpenses" (
  "id" VARCHAR(255) PRIMARY KEY,
  "stationId" VARCHAR(255) NOT NULL,
  "title" VARCHAR(255),
  "category" VARCHAR(128),
  "amount" NUMERIC(14, 2) DEFAULT 0,
  "expenseDate" TIMESTAMPTZ DEFAULT NOW(),
  "notes" TEXT,
  "createdBy" VARCHAR(255),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "StationSettings" (
  "id" VARCHAR(255) PRIMARY KEY,
  "settings" JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "SupportTickets" (
  "id" VARCHAR(255) PRIMARY KEY,
  "ticketNumber" VARCHAR(64),
  "userId" VARCHAR(255),
  "adminId" VARCHAR(255),
  "stationId" VARCHAR(255),
  "chargerId" VARCHAR(255),
  "assignedTo" VARCHAR(255),
  "category" VARCHAR(128),
  "subCategory" VARCHAR(128),
  "subject" VARCHAR(255),
  "description" TEXT,
  "priority" VARCHAR(32) DEFAULT 'medium',
  "status" VARCHAR(64) DEFAULT 'open',
  "messages" JSONB,
  "resolutionNote" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "SupportCategories" (
  "id" VARCHAR(255) PRIMARY KEY,
  "name" VARCHAR(255) NOT NULL,
  "status" VARCHAR(32) DEFAULT 'Active',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "DocumentTypes" (
  "id" VARCHAR(255) PRIMARY KEY,
  "name" VARCHAR(255) NOT NULL,
  "status" VARCHAR(32) DEFAULT 'Active',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "Notifications" (
  "id" VARCHAR(255) PRIMARY KEY,
  "userId" VARCHAR(255),
  "title" VARCHAR(255),
  "message" TEXT,
  "type" VARCHAR(64),
  "isRead" BOOLEAN DEFAULT FALSE,
  "campaignName" VARCHAR(255),
  "audience" VARCHAR(255),
  "scheduleDate" VARCHAR(255),
  "scheduleTime" VARCHAR(255),
  "createdByAdminId" VARCHAR(255),
  "createdByRole" VARCHAR(255),
  "tenantId" VARCHAR(255),
  "subject" VARCHAR(255),
  "preheader" VARCHAR(255),
  "templateStyle" VARCHAR(255),
  "status" VARCHAR(255) DEFAULT 'sent',
  "sentAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "EvNotifications" (
  "id" VARCHAR(255) PRIMARY KEY,
  "userId" VARCHAR(255) NOT NULL,
  "type" VARCHAR(64) DEFAULT 'general',
  "title" VARCHAR(255),
  "message" TEXT,
  "actionLabel" VARCHAR(128),
  "actionRef" VARCHAR(255),
  "isRead" BOOLEAN DEFAULT FALSE,
  "metadata" JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "NotificationTemplates" (
  "id" VARCHAR(255) PRIMARY KEY,
  "name" VARCHAR(255),
  "subject" VARCHAR(255),
  "body" TEXT,
  "channel" VARCHAR(64),
  "status" VARCHAR(32) DEFAULT 'Active',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "Vehicles" (
  "id" VARCHAR(255) PRIMARY KEY,
  "userId" VARCHAR(255) NOT NULL,
  "name" VARCHAR(255),
  "brand" VARCHAR(128),
  "model" VARCHAR(128),
  "vehicleType" VARCHAR(64),
  "chargingType" VARCHAR(64),
  "batteryCapacity" VARCHAR(64),
  "vehicleNumber" VARCHAR(64),
  "registrationNumber" VARCHAR(64),
  "isActive" BOOLEAN DEFAULT FALSE,
  "image" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "VehicleBrands" (
  "id" VARCHAR(255) PRIMARY KEY,
  "name" VARCHAR(255) NOT NULL,
  "vehicleType" VARCHAR(64),
  "status" VARCHAR(32) DEFAULT 'Active',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "VehicleModels" (
  "id" VARCHAR(255) PRIMARY KEY,
  "brandId" VARCHAR(255),
  "brandName" VARCHAR(255),
  "name" VARCHAR(255) NOT NULL,
  "vehicleType" VARCHAR(64),
  "status" VARCHAR(32) DEFAULT 'Active',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "Ratings" (
  "id" VARCHAR(255) PRIMARY KEY,
  "userId" VARCHAR(255) NOT NULL,
  "stationId" VARCHAR(255) NOT NULL,
  "bookingId" VARCHAR(255),
  "rating" INTEGER NOT NULL,
  "comment" TEXT,
  "likes" INTEGER DEFAULT 0,
  "dislikes" INTEGER DEFAULT 0,
  "userName" VARCHAR(255),
  "userAvatar" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "Favourites" (
  "id" VARCHAR(255) PRIMARY KEY,
  "userId" VARCHAR(255) NOT NULL,
  "stationId" VARCHAR(255) NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "ApprovalRequests" (
  "id" VARCHAR(255) PRIMARY KEY,
  "type" VARCHAR(64),
  "status" VARCHAR(32) DEFAULT 'Pending',
  "requestedBy" VARCHAR(255),
  "details" JSONB,
  "remarks" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "CrmOnboardingRequests" (
  "id" VARCHAR(255) PRIMARY KEY,
  "requestType" VARCHAR(64) DEFAULT 'ONBOARDING',
  "status" VARCHAR(64) DEFAULT 'Pending',
  "stationName" VARCHAR(255),
  "ownerName" VARCHAR(255),
  "ownerEmail" VARCHAR(255),
  "ownerPhone" VARCHAR(64),
  "stationInfo" JSONB,
  "ownerInfo" JSONB,
  "chargerInfo" JSONB,
  "documents" JSONB,
  "createdStationId" VARCHAR(255),
  "createdOwnerId" VARCHAR(255),
  "rejectionReason" TEXT,
  "rejectionFeedback" TEXT,
  "actionBy" VARCHAR(255),
  "actionAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "ActivityLogs" (
  "id" VARCHAR(255) PRIMARY KEY,
  "action" VARCHAR(255),
  "description" TEXT,
  "module" VARCHAR(128),
  "userId" VARCHAR(255),
  "userName" VARCHAR(255),
  "userEmail" VARCHAR(255),
  "role" VARCHAR(64),
  "targetId" VARCHAR(255),
  "targetType" VARCHAR(64),
  "ipAddress" VARCHAR(128),
  "status" VARCHAR(64) DEFAULT 'SUCCESS',
  "icon" VARCHAR(64),
  "iconColor" VARCHAR(64),
  "metadata" JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "OtpVerifications" (
  "id" VARCHAR(255) PRIMARY KEY,
  "identifier" VARCHAR(255) NOT NULL,
  "type" VARCHAR(32) NOT NULL,
  "purpose" VARCHAR(64),
  "otpHash" VARCHAR(255) NOT NULL,
  "attempts" INTEGER DEFAULT 0,
  "maxAttempts" INTEGER DEFAULT 3,
  "verified" BOOLEAN DEFAULT FALSE,
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "AppVersionConfigs" (
  "id" VARCHAR(64) PRIMARY KEY,
  "iosLatestVersion" VARCHAR(32) DEFAULT '1.0.0',
  "iosMinVersion" VARCHAR(32) DEFAULT '1.0.0',
  "iosLatestBuild" INTEGER DEFAULT 1,
  "iosForceMessage" TEXT,
  "iosSoftMessage" TEXT,
  "iosMaintenanceMode" BOOLEAN DEFAULT FALSE,
  "appStoreUrl" TEXT,
  "androidLatestVersion" VARCHAR(32) DEFAULT '1.0.0',
  "androidMinVersion" VARCHAR(32) DEFAULT '1.0.0',
  "androidLatestBuild" INTEGER DEFAULT 1,
  "androidForceMessage" TEXT,
  "androidSoftMessage" TEXT,
  "androidMaintenanceMode" BOOLEAN DEFAULT FALSE,
  "playStoreUrl" TEXT,
  "isForceUpdate" BOOLEAN DEFAULT FALSE,
  "updateMessage" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "GovernmentEnergyRates" (
  "id" VARCHAR(255) PRIMARY KEY,
  "state" VARCHAR(128),
  "city" VARCHAR(128),
  "ratePerKwh" DOUBLE PRECISION DEFAULT 0,
  "effectiveFrom" TIMESTAMPTZ,
  "status" VARCHAR(32) DEFAULT 'Active',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "LocationMasters" (
  "id" VARCHAR(255) PRIMARY KEY,
  "state" VARCHAR(128),
  "city" VARCHAR(128),
  "status" VARCHAR(32) DEFAULT 'Active',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "Roles" (
  "id" VARCHAR(255) PRIMARY KEY,
  "name" VARCHAR(128) NOT NULL UNIQUE,
  "description" TEXT,
  "permissions" JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "RoleConfigs" (
  "roleName" VARCHAR(64) PRIMARY KEY,
  "twoFactorEnabled" BOOLEAN DEFAULT FALSE,
  "enable2FA" BOOLEAN DEFAULT FALSE,
  "is2faEnabled" BOOLEAN DEFAULT FALSE,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "AccountDeleteRequests" (
  "id" VARCHAR(255) PRIMARY KEY,
  "userId" VARCHAR(255),
  "email" VARCHAR(255),
  "mobile" VARCHAR(64),
  "reason" TEXT,
  "status" VARCHAR(32) DEFAULT 'Pending',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "orphaned_telemetry" (
  "id" SERIAL PRIMARY KEY,
  "ocppConnectionName" VARCHAR(255),
  "payload" JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "WebsiteBlogs" (
  "id" VARCHAR(255) PRIMARY KEY,
  "title" VARCHAR(255),
  "slug" VARCHAR(255) UNIQUE,
  "content" TEXT,
  "excerpt" TEXT,
  "coverImage" TEXT,
  "author" VARCHAR(128),
  "published" BOOLEAN DEFAULT TRUE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "WebsiteContactInfo" (
  "id" VARCHAR(64) PRIMARY KEY,
  "email" VARCHAR(255),
  "phone" VARCHAR(64),
  "address" TEXT,
  "socialLinks" JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "WebsitePartnerRequests" (
  "id" VARCHAR(255) PRIMARY KEY,
  "name" VARCHAR(255),
  "email" VARCHAR(255),
  "phone" VARCHAR(64),
  "company" VARCHAR(255),
  "city" VARCHAR(128),
  "message" TEXT,
  "status" VARCHAR(32) DEFAULT 'Pending',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "WebsiteQueries" (
  "id" VARCHAR(255) PRIMARY KEY,
  "name" VARCHAR(255),
  "email" VARCHAR(255),
  "phone" VARCHAR(64),
  "subject" VARCHAR(255),
  "message" TEXT,
  "status" VARCHAR(32) DEFAULT 'Open',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "LoginSessions" (
  "id" VARCHAR(255) PRIMARY KEY,
  "userId" VARCHAR(255) NOT NULL,
  "token" TEXT,
  "ipAddress" VARCHAR(128),
  "userAgent" TEXT,
  "device" VARCHAR(255),
  "active" BOOLEAN DEFAULT TRUE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Technician & StationOwner Tables
CREATE TABLE IF NOT EXISTS "TechnicianFaults" (
  "id" VARCHAR(255) PRIMARY KEY,
  "stationId" VARCHAR(255),
  "chargerId" VARCHAR(255),
  "technicianId" VARCHAR(255),
  "title" VARCHAR(255),
  "description" TEXT,
  "severity" VARCHAR(32) DEFAULT 'medium',
  "status" VARCHAR(64) DEFAULT 'Open',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "TechnicianInspectionChecklists" (
  "id" VARCHAR(255) PRIMARY KEY,
  "stationId" VARCHAR(255),
  "chargerId" VARCHAR(255),
  "technicianId" VARCHAR(255),
  "items" JSONB,
  "notes" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "TechnicianInventoryParts" (
  "id" VARCHAR(255) PRIMARY KEY,
  "name" VARCHAR(255) NOT NULL,
  "sku" VARCHAR(128),
  "quantity" INTEGER DEFAULT 0,
  "unit" VARCHAR(32),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "TechnicianInventoryRequests" (
  "id" VARCHAR(255) PRIMARY KEY,
  "technicianId" VARCHAR(255),
  "partId" VARCHAR(255),
  "partName" VARCHAR(255),
  "quantity" INTEGER DEFAULT 1,
  "status" VARCHAR(32) DEFAULT 'Pending',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "TechnicianInventoryUsages" (
  "id" VARCHAR(255) PRIMARY KEY,
  "technicianId" VARCHAR(255),
  "faultId" VARCHAR(255),
  "partId" VARCHAR(255),
  "quantity" INTEGER DEFAULT 1,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "TechnicianServiceReports" (
  "id" VARCHAR(255) PRIMARY KEY,
  "technicianId" VARCHAR(255),
  "faultId" VARCHAR(255),
  "stationId" VARCHAR(255),
  "chargerId" VARCHAR(255),
  "summary" TEXT,
  "details" JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "StationOwnerChargerRequests" (
  "id" VARCHAR(255) PRIMARY KEY,
  "ownerId" VARCHAR(255),
  "stationId" VARCHAR(255),
  "details" JSONB,
  "status" VARCHAR(32) DEFAULT 'Pending',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "StationOwnerMaintenanceRequests" (
  "id" VARCHAR(255) PRIMARY KEY,
  "ownerId" VARCHAR(255),
  "stationId" VARCHAR(255),
  "chargerId" VARCHAR(255),
  "issue" TEXT,
  "priority" VARCHAR(32) DEFAULT 'medium',
  "status" VARCHAR(32) DEFAULT 'Open',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "StationOwnerRequests" (
  "id" VARCHAR(255) PRIMARY KEY,
  "ownerId" VARCHAR(255),
  "stationName" VARCHAR(255),
  "details" JSONB,
  "status" VARCHAR(32) DEFAULT 'Pending',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 3. Auth V1 Tables (/v1/auth Core)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "AuthIdentities" (
  "id" UUID PRIMARY KEY,
  "userId" VARCHAR(255) NOT NULL REFERENCES "Users"("id") ON DELETE CASCADE,
  "type" VARCHAR(16) NOT NULL CHECK ("type" IN ('PHONE', 'EMAIL', 'GOOGLE', 'APPLE')),
  "valueNormalized" VARCHAR(255) NOT NULL,
  "verifiedAt" TIMESTAMPTZ,
  "isPrimary" BOOLEAN NOT NULL DEFAULT FALSE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS "AuthIdentities_type_value_uq"
  ON "AuthIdentities" ("type", "valueNormalized");
CREATE INDEX IF NOT EXISTS "AuthIdentities_userId_idx" ON "AuthIdentities" ("userId");

CREATE TABLE IF NOT EXISTS "AuthChallenges" (
  "id" UUID PRIMARY KEY,
  "channel" VARCHAR(16) NOT NULL CHECK ("channel" IN ('SMS', 'EMAIL')),
  "purpose" VARCHAR(32) NOT NULL CHECK ("purpose" IN ('LOGIN', 'MPIN_RESET', 'CONTACT_VERIFY')),
  "destinationNormalized" VARCHAR(255) NOT NULL,
  "verifier" VARCHAR(128) NOT NULL,
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL,
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "consumedAt" TIMESTAMPTZ,
  "invalidatedAt" TIMESTAMPTZ,
  "supersededAt" TIMESTAMPTZ,
  "providerMessageId" VARCHAR(255),
  "sendStatus" VARCHAR(16) NOT NULL DEFAULT 'CREATED'
    CHECK ("sendStatus" IN ('CREATED', 'SENT', 'FAILED', 'UNKNOWN')),
  "userId" VARCHAR(255) REFERENCES "Users"("id") ON DELETE CASCADE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "AuthChallenges_dest_purpose_created_idx"
  ON "AuthChallenges" ("destinationNormalized", "purpose", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "AuthChallenges_userId_purpose_idx"
  ON "AuthChallenges" ("userId", "purpose");
CREATE INDEX IF NOT EXISTS "AuthChallenges_expiresAt_idx" ON "AuthChallenges" ("expiresAt");

CREATE TABLE IF NOT EXISTS "AuthSessions" (
  "id" UUID PRIMARY KEY,
  "userId" VARCHAR(255) NOT NULL REFERENCES "Users"("id") ON DELETE CASCADE,
  "deviceId" VARCHAR(255) NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "lastSeenAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "revokedAt" TIMESTAMPTZ,
  "revokedReason" VARCHAR(64)
);
CREATE UNIQUE INDEX IF NOT EXISTS "AuthSessions_one_active_per_user_uq"
  ON "AuthSessions" ("userId") WHERE "revokedAt" IS NULL;

CREATE TABLE IF NOT EXISTS "AuthRefreshTokens" (
  "id" UUID PRIMARY KEY,
  "sessionId" UUID NOT NULL REFERENCES "AuthSessions"("id") ON DELETE CASCADE,
  "tokenHash" VARCHAR(64) NOT NULL,
  "rotatedFrom" UUID,
  "issuedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "usedAt" TIMESTAMPTZ,
  "revokedAt" TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS "AuthRefreshTokens_tokenHash_uq"
  ON "AuthRefreshTokens" ("tokenHash");
CREATE INDEX IF NOT EXISTS "AuthRefreshTokens_sessionId_idx" ON "AuthRefreshTokens" ("sessionId");

CREATE TABLE IF NOT EXISTS "AuthSetupTokens" (
  "id" UUID PRIMARY KEY,
  "userId" VARCHAR(255) NOT NULL REFERENCES "Users"("id") ON DELETE CASCADE,
  "tokenHash" VARCHAR(64) NOT NULL,
  "scope" VARCHAR(32) NOT NULL DEFAULT 'mpin:setup',
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "consumedAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS "AuthSetupTokens_tokenHash_uq"
  ON "AuthSetupTokens" ("tokenHash");
CREATE INDEX IF NOT EXISTS "AuthSetupTokens_userId_idx" ON "AuthSetupTokens" ("userId");

CREATE TABLE IF NOT EXISTS "AuthIdempotencyRecords" (
  "id" UUID PRIMARY KEY,
  "scope" VARCHAR(64) NOT NULL,
  "keyHash" VARCHAR(64) NOT NULL,
  "requestHash" VARCHAR(64) NOT NULL,
  "status" VARCHAR(16) NOT NULL CHECK ("status" IN ('PROCESSING', 'COMPLETED')),
  "responseStatus" INTEGER,
  "responseBody" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "expiresAt" TIMESTAMPTZ NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "AuthIdempotencyRecords_scope_key_uq"
  ON "AuthIdempotencyRecords" ("scope", "keyHash");
CREATE INDEX IF NOT EXISTS "AuthIdempotencyRecords_expiresAt_idx" ON "AuthIdempotencyRecords" ("expiresAt");

CREATE TABLE IF NOT EXISTS "AuthAuditEvents" (
  "id" UUID PRIMARY KEY,
  "eventType" VARCHAR(64) NOT NULL,
  "userId" VARCHAR(255),
  "sessionId" UUID,
  "deviceId" VARCHAR(255),
  "requestId" VARCHAR(128),
  "reasonCode" VARCHAR(64),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "AuthAuditEvents_user_created_idx"
  ON "AuthAuditEvents" ("userId", "createdAt" DESC);

CREATE TABLE IF NOT EXISTS "AuthMpinCredentials" (
  "userId" VARCHAR(255) PRIMARY KEY REFERENCES "Users"("id") ON DELETE CASCADE,
  "hash" TEXT,
  "configuredAt" TIMESTAMPTZ,
  "failCount" INTEGER NOT NULL DEFAULT 0,
  "lockedUntil" TIMESTAMPTZ,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ("configuredAt" IS NULL OR "hash" IS NOT NULL)
);
