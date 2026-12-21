-- ============================================================================
-- CitrineOS + Jakhar EV Platform — Live PostgreSQL Schema (Sanitized pg_dump)
-- Regenerated from jakhar_ev_new (--schema-only --no-owner --no-privileges)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;

--
-- PostgreSQL database dump
--

-- Dumped from database version 16.9 (Debian 16.9-1.pgdg110+1)
-- Dumped by pg_dump version 16.9 (Debian 16.9-1.pgdg110+1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', 'public', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA IF NOT EXISTS public;
--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: -
--


--
-- Name: enum_GovernmentEnergyRates_status; Type: TYPE; Schema: public; Owner: -
--

DO $$ BEGIN
  CREATE TYPE "enum_GovernmentEnergyRates_status" AS ENUM (
'Active',
    'Inactive'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;


--
-- Name: populate_station_id(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE OR REPLACE FUNCTION populate_station_id() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
        BEGIN
          SELECT "id" INTO NEW."stationId"
          FROM "ChargingStations"
          WHERE "ocppConnectionName" = NEW."ocppConnectionName" AND "tenantId" = NEW."tenantId";

          IF NEW."stationId" IS NULL THEN
            RAISE EXCEPTION 'No ChargingStation found with ocppConnectionName=% and tenantId=%',
                           NEW."ocppConnectionName", NEW."tenantId";
          END IF;

          RETURN NEW;
        END;
        $$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: AccountDeleteRequests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "AccountDeleteRequests" (
    id uuid NOT NULL,
    "requestId" character varying(255) NOT NULL,
    email character varying(255) NOT NULL,
    phone character varying(255),
    reason text,
    "userId" character varying(255),
    status character varying(255) DEFAULT 'Pending'::character varying NOT NULL,
    "ipAddress" character varying(255),
    "createdAt" timestamp with time zone DEFAULT '2026-08-21 11:32:14.752+00'::timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT '2026-08-21 11:32:14.752+00'::timestamp with time zone NOT NULL
);


--
-- Name: ActivityLogs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "ActivityLogs" (
    id integer NOT NULL,
    "userId" character varying(255),
    type character varying(255),
    activity character varying(255),
    details character varying(255),
    ip character varying(255),
    location character varying(255),
    icon character varying(255),
    "iconColor" character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    device character varying(255),
    "ipAddress" character varying(255)
);


--
-- Name: ActivityLogs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "ActivityLogs_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: ActivityLogs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "ActivityLogs_id_seq" OWNED BY public."ActivityLogs".id;


--
-- Name: AppVersionConfigs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "AppVersionConfigs" (
    id character varying(255) NOT NULL,
    "androidMinVersion" character varying(255) DEFAULT '1.0.0'::character varying NOT NULL,
    "androidLatestVersion" character varying(255) DEFAULT '1.0.0'::character varying NOT NULL,
    "iosMinVersion" character varying(255) DEFAULT '1.0.0'::character varying NOT NULL,
    "iosLatestVersion" character varying(255) DEFAULT '1.0.0'::character varying NOT NULL,
    "isForceUpdate" boolean DEFAULT false NOT NULL,
    "playStoreUrl" character varying(255),
    "appStoreUrl" character varying(255),
    "updateMessage" character varying(255) DEFAULT 'Please update your app to the latest version to continue.'::character varying NOT NULL,
    "releaseNotes" text,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
    "androidLatestBuild" integer DEFAULT 0 NOT NULL,
    "androidForceMessage" text,
    "androidSoftMessage" text,
    "androidMaintenanceMode" boolean DEFAULT false NOT NULL,
    "iosLatestBuild" integer DEFAULT 0 NOT NULL,
    "iosForceMessage" text,
    "iosSoftMessage" text,
    "iosMaintenanceMode" boolean DEFAULT false NOT NULL
);


--
-- Name: ApprovalRequests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "ApprovalRequests" (
    id character varying(255) NOT NULL,
    title character varying(255) NOT NULL,
    type character varying(255) NOT NULL,
    "submittedBy" character varying(255) NOT NULL,
    city character varying(255),
    amount numeric,
    status character varying(255) DEFAULT 'Pending'::character varying NOT NULL,
    "forwardedBy" character varying(255),
    "submittedOn" timestamp with time zone NOT NULL,
    details jsonb,
    "tenantId" integer DEFAULT 1,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL
);


--
-- Name: AsyncJobStatuses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "AsyncJobStatuses" (
    "jobId" character varying(255) NOT NULL,
    "jobName" character varying(255) NOT NULL,
    "tenantPartnerId" integer NOT NULL,
    "finishedAt" timestamp with time zone,
    "stoppedAt" timestamp with time zone,
    "stopScheduled" boolean DEFAULT false NOT NULL,
    "isFailed" boolean DEFAULT false NOT NULL,
    "paginationParams" json NOT NULL,
    "totalObjects" integer,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL
);


--
-- Name: AuthAuditEvents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "AuthAuditEvents" (
    id uuid NOT NULL,
    "eventType" character varying(64) NOT NULL,
    "userId" character varying(255),
    "sessionId" uuid,
    "deviceId" character varying(255),
    "requestId" character varying(128),
    "reasonCode" character varying(64),
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: AuthChallenges; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "AuthChallenges" (
    id uuid NOT NULL,
    channel character varying(16) NOT NULL,
    purpose character varying(32) NOT NULL,
    "destinationNormalized" character varying(255) NOT NULL,
    verifier character varying(128) NOT NULL,
    "attemptCount" integer DEFAULT 0 NOT NULL,
    "maxAttempts" integer NOT NULL,
    "expiresAt" timestamp with time zone NOT NULL,
    "consumedAt" timestamp with time zone,
    "invalidatedAt" timestamp with time zone,
    "supersededAt" timestamp with time zone,
    "providerMessageId" character varying(255),
    "sendStatus" character varying(16) DEFAULT 'CREATED'::character varying NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "userId" character varying(255),
    CONSTRAINT "AuthChallenges_channel_check" CHECK (((channel)::text = ANY (ARRAY[('SMS'::character varying)::text, ('EMAIL'::character varying)::text]))),
    CONSTRAINT "AuthChallenges_purpose_check" CHECK (((purpose)::text = ANY (ARRAY[('LOGIN'::character varying)::text, ('MPIN_RESET'::character varying)::text, ('CONTACT_VERIFY'::character varying)::text]))),
    CONSTRAINT "AuthChallenges_sendStatus_check" CHECK ((("sendStatus")::text = ANY (ARRAY[('CREATED'::character varying)::text, ('SENT'::character varying)::text, ('FAILED'::character varying)::text, ('UNKNOWN'::character varying)::text])))
);


--
-- Name: AuthIdempotencyRecords; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "AuthIdempotencyRecords" (
    id uuid NOT NULL,
    scope character varying(64) NOT NULL,
    "keyHash" character varying(64) NOT NULL,
    "requestHash" character varying(64) NOT NULL,
    status character varying(16) NOT NULL,
    "responseStatus" integer,
    "responseBody" text,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "expiresAt" timestamp with time zone NOT NULL,
    CONSTRAINT "AuthIdempotencyRecords_status_check" CHECK (((status)::text = ANY (ARRAY[('PROCESSING'::character varying)::text, ('COMPLETED'::character varying)::text])))
);


--
-- Name: AuthIdentities; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "AuthIdentities" (
    id uuid NOT NULL,
    "userId" character varying(255) NOT NULL,
    type character varying(16) NOT NULL,
    "valueNormalized" character varying(255) NOT NULL,
    "verifiedAt" timestamp with time zone,
    "isPrimary" boolean DEFAULT false NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "AuthIdentities_type_check" CHECK (((type)::text = ANY (ARRAY[('PHONE'::character varying)::text, ('EMAIL'::character varying)::text, ('GOOGLE'::character varying)::text, ('APPLE'::character varying)::text])))
);


--
-- Name: AuthMpinCredentials; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "AuthMpinCredentials" (
    "userId" character varying(255) NOT NULL,
    hash text,
    "configuredAt" timestamp with time zone,
    "failCount" integer DEFAULT 0 NOT NULL,
    "lockedUntil" timestamp with time zone,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "AuthMpinCredentials_check" CHECK ((("configuredAt" IS NULL) OR (hash IS NOT NULL)))
);


--
-- Name: AuthRefreshTokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "AuthRefreshTokens" (
    id uuid NOT NULL,
    "sessionId" uuid NOT NULL,
    "tokenHash" character varying(64) NOT NULL,
    "rotatedFrom" uuid,
    "issuedAt" timestamp with time zone DEFAULT now() NOT NULL,
    "expiresAt" timestamp with time zone NOT NULL,
    "usedAt" timestamp with time zone,
    "revokedAt" timestamp with time zone
);


--
-- Name: AuthSessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "AuthSessions" (
    id uuid NOT NULL,
    "userId" character varying(255) NOT NULL,
    "deviceId" character varying(255) NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "lastSeenAt" timestamp with time zone DEFAULT now() NOT NULL,
    "expiresAt" timestamp with time zone NOT NULL,
    "revokedAt" timestamp with time zone,
    "revokedReason" character varying(64)
);


--
-- Name: AuthSetupTokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "AuthSetupTokens" (
    id uuid NOT NULL,
    "userId" character varying(255) NOT NULL,
    "tokenHash" character varying(64) NOT NULL,
    scope character varying(32) DEFAULT 'mpin:setup'::character varying NOT NULL,
    "expiresAt" timestamp with time zone NOT NULL,
    "consumedAt" timestamp with time zone,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: Authorizations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Authorizations" (
    id integer NOT NULL,
    "allowedConnectorTypes" character varying(255)[],
    "disallowedEvseIdPrefixes" character varying(255)[],
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL,
    "concurrentTransaction" boolean DEFAULT false,
    "realTimeAuth" character varying(255) DEFAULT 'Never'::character varying NOT NULL,
    "realTimeAuthUrl" character varying(255),
    "idToken" citext NOT NULL,
    "idTokenType" character varying(255),
    "additionalInfo" jsonb,
    status character varying(255) DEFAULT 'Accepted'::character varying NOT NULL,
    "cacheExpiryDateTime" timestamp with time zone,
    "chargingPriority" integer,
    language1 character varying(255),
    language2 character varying(255),
    "personalMessage" json,
    "customData" jsonb,
    "groupAuthorizationId" integer,
    "tenantPartnerId" integer,
    "realTimeAuthLastAttempt" jsonb,
    "realTimeAuthTimeout" integer,
    "tariffId" integer,
    "isPrepaid" boolean DEFAULT false NOT NULL,
    "prepaidBalance" numeric,
    note character varying(255)
);


--
-- Name: Authorizations_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "Authorizations_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: Authorizations_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "Authorizations_id_seq" OWNED BY public."Authorizations".id;


--
-- Name: Bookings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Bookings" (
    id character varying(255) NOT NULL,
    "userId" character varying(255),
    "stationId" character varying(255),
    "chargerId" character varying(255),
    "startTime" timestamp with time zone,
    "endTime" timestamp with time zone,
    status character varying(255) DEFAULT 'upcoming'::character varying,
    amount double precision DEFAULT '0'::double precision,
    energy double precision DEFAULT '0'::double precision,
    "tenantId" character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "connectorId" character varying(255),
    "limitAmount" double precision,
    "limitKwh" double precision,
    "connectorType" character varying(255),
    "vehicleId" character varying(255),
    "bookingCode" character varying(255),
    "energyCharge" double precision DEFAULT '0'::double precision,
    "sessionCharge" double precision DEFAULT '0'::double precision,
    "convenienceFee" double precision DEFAULT '0'::double precision,
    "ratePerKwh" double precision DEFAULT '0'::double precision,
    "reservedUntil" timestamp with time zone,
    "currentCost" double precision DEFAULT '0'::double precision,
    "connectorName" character varying(255),
    power double precision,
    "chargePercent" integer DEFAULT 0,
    "isLive" boolean DEFAULT false,
    "isPaused" boolean DEFAULT false,
    "initialBattery" integer,
    "finalBattery" integer,
    "avgPower" double precision,
    "maxPower" double precision,
    "durationMinutes" integer,
    efficiency integer,
    "amountReserved" double precision DEFAULT '0'::double precision,
    "actualAmount" double precision DEFAULT '0'::double precision,
    "refundedAmount" double precision DEFAULT '0'::double precision,
    "gstAmount" double precision DEFAULT '0'::double precision,
    "gstPercent" integer DEFAULT 18,
    "paidFrom" character varying(255) DEFAULT 'wallet'::character varying,
    "paymentStatus" character varying(255) DEFAULT 'pending'::character varying,
    "estimatedStayMinutes" integer,
    "confirmedAt" timestamp with time zone,
    rating integer,
    "ownerId" character varying(255),
    "cancelReason" character varying(255),
    "cancelRemarks" text,
    "transactionId" character varying(255),
    "paymentMethod" character varying(255),
    "slotDate" character varying(255),
    "slotTime" character varying(255),
    "chargingType" character varying(255),
    "customerName" character varying(255),
    "customerPhone" character varying(255),
    "customerEmail" character varying(255),
    "vehicleModel" character varying(255),
    "vehiclePlate" character varying(255),
    "currentPower" double precision,
    "linkedTxDbId" integer,
    "finalMeterReceived" boolean DEFAULT false NOT NULL,
    reversed boolean DEFAULT false NOT NULL,
    "adminId" character varying(255),
    "adminCommissionAmount" double precision,
    "ownerCommissionAmount" double precision,
    "adminCommissionRate" double precision,
    "ownerCommissionRate" double precision,
    "superAdminCommissionAmount" double precision,
    "gatewayFeeAmount" double precision,
    "superAdminCommissionRate" double precision,
    "gatewayRate" double precision,
    "commissionGstRate" double precision,
    "financialStatus" character varying(50) DEFAULT 'SETTLED'::character varying,
    "landOwnerCommissionAmount" double precision,
    "financialSnapshot" text
);


--
-- Name: COLUMN "Bookings"."linkedTxDbId"; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public."Bookings"."linkedTxDbId" IS 'Internal DB PK (integer) of the Transaction row bound to this booking. Prevents FIFO-based booking mismatch at finalization time.';


--
-- Name: COLUMN "Bookings"."finalMeterReceived"; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public."Bookings"."finalMeterReceived" IS 'Idempotency guard: true once confirmed hardware final meter reading applied and wallet ops completed.';


--
-- Name: COLUMN "Bookings".reversed; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public."Bookings".reversed IS 'Backfill-script idempotency marker: true after reversal script credits back a wrongly-debited amount.';


--
-- Name: Boots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Boots" (
    id character varying(255) NOT NULL,
    "lastBootTime" timestamp with time zone,
    "heartbeatInterval" integer,
    "bootRetryInterval" integer,
    status character varying(255),
    "statusInfo" json,
    "getBaseReportOnPending" boolean,
    "variablesRejectedOnLastBoot" json,
    "bootWithRejectedVariables" boolean,
    "changeConfigurationsOnPending" boolean,
    "getConfigurationsOnPending" boolean,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL
);


--
-- Name: Certificates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Certificates" (
    id integer NOT NULL,
    "serialNumber" bigint,
    "issuerName" character varying(255),
    "organizationName" character varying(255),
    "commonName" character varying(255),
    "keyLength" integer,
    "validBefore" timestamp with time zone,
    "signatureAlgorithm" character varying(255),
    "countryName" character varying(255),
    "isCA" boolean,
    "pathLen" integer,
    "certificateFileId" character varying(255),
    "privateKeyFileId" character varying(255),
    "signedBy" integer,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL,
    "certificateFileHash" character varying(255)
);


--
-- Name: Certificates_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "Certificates_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: Certificates_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "Certificates_id_seq" OWNED BY public."Certificates".id;


--
-- Name: ChangeConfigurations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "ChangeConfigurations" (
    id integer NOT NULL,
    "ocppConnectionName" character varying(255) NOT NULL,
    key character varying(50) NOT NULL,
    value character varying(500),
    readonly boolean,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL
);


--
-- Name: ChangeConfigurations_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "ChangeConfigurations_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: ChangeConfigurations_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "ChangeConfigurations_id_seq" OWNED BY public."ChangeConfigurations".id;


--
-- Name: ChargerTypes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "ChargerTypes" (
    id uuid NOT NULL,
    "stationId" character varying(255),
    "chargerId" character varying(255),
    "chargerType" character varying(255),
    status character varying(255) DEFAULT 'active'::character varying,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    capacity character varying(255)
);


--
-- Name: Chargers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Chargers" (
    id character varying(255) NOT NULL,
    "stationId" character varying(255),
    "ocppId" character varying(255),
    type character varying(255),
    status character varying(255) DEFAULT 'inactive'::character varying,
    uptime double precision DEFAULT '0'::double precision,
    power double precision,
    "tenantId" character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "connectorType" character varying(255),
    name character varying(255),
    "pricePerUnit" double precision,
    "totalSlots" integer DEFAULT 0,
    "availableSlots" integer DEFAULT 0,
    "powerLabel" character varying(255),
    image text,
    manufacturer character varying(255),
    model character varying(255),
    "serialNumber" character varying(255),
    "installationDate" character varying(255),
    description character varying(255),
    "outputType" character varying(255),
    "connectorStandard" character varying(255),
    "ipRating" character varying(255),
    "ikRating" character varying(255),
    "minTemp" double precision,
    "maxTemp" double precision,
    efficiency double precision,
    "coolingType" character varying(255),
    "noiseLevel" character varying(255),
    "additionalFeatures" character varying(255),
    "inputVoltage" double precision,
    frequency double precision,
    "phaseType" character varying(255),
    "powerFactor" double precision,
    "powerEfficiency" double precision,
    "baySpot" character varying(255),
    address character varying(255),
    "floorLevel" character varying(255),
    "pricingModel" character varying(255),
    currency character varying(255),
    "idleFee" double precision,
    "gracePeriod" double precision,
    "timeBasedPricing" boolean,
    "taxType" character varying(255),
    "taxValue" double precision,
    latitude double precision,
    longitude double precision,
    "numberOfConnectors" integer,
    connectors jsonb,
    "chargerType" character varying(100)
);


--
-- Name: ChargingNeeds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "ChargingNeeds" (
    id integer NOT NULL,
    "acChargingParameters" jsonb,
    "dcChargingParameters" jsonb,
    "departureTime" timestamp with time zone,
    "requestedEnergyTransfer" character varying(255),
    "maxScheduleTuples" integer,
    "evseId" integer,
    "transactionDatabaseId" integer,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL
);


--
-- Name: ChargingNeeds_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "ChargingNeeds_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: ChargingNeeds_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "ChargingNeeds_id_seq" OWNED BY public."ChargingNeeds".id;


--
-- Name: ChargingProfiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "ChargingProfiles" (
    "databaseId" integer NOT NULL,
    "ocppConnectionName" character varying(255),
    id integer,
    "chargingProfileKind" character varying(255),
    "chargingProfilePurpose" character varying(255),
    "recurrencyKind" character varying(255),
    "stackLevel" integer,
    "validFrom" timestamp with time zone,
    "validTo" timestamp with time zone,
    "evseId" integer,
    "isActive" boolean DEFAULT false,
    "chargingLimitSource" character varying(255) DEFAULT 'CSO'::character varying,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "transactionDatabaseId" integer,
    "tenantId" integer DEFAULT 1 NOT NULL
);


--
-- Name: ChargingProfiles_databaseId_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "ChargingProfiles_databaseId_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: ChargingProfiles_databaseId_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "ChargingProfiles_databaseId_seq" OWNED BY public."ChargingProfiles"."databaseId";


--
-- Name: ChargingSchedules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "ChargingSchedules" (
    "databaseId" integer NOT NULL,
    id integer,
    "ocppConnectionName" character varying(255),
    "chargingRateUnit" character varying(255),
    "chargingSchedulePeriod" jsonb,
    duration integer,
    "minChargingRate" numeric,
    "startSchedule" character varying(255),
    "timeBase" timestamp with time zone,
    "chargingProfileDatabaseId" integer,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL,
    "salesTariffId" integer
);


--
-- Name: ChargingSchedules_databaseId_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "ChargingSchedules_databaseId_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: ChargingSchedules_databaseId_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "ChargingSchedules_databaseId_seq" OWNED BY public."ChargingSchedules"."databaseId";


--
-- Name: ChargingStationNetworkProfiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "ChargingStationNetworkProfiles" (
    "ocppConnectionName" character varying(36) NOT NULL,
    "configurationSlot" integer,
    "setNetworkProfileId" integer NOT NULL,
    "websocketServerConfigId" character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL,
    "stationId" integer
);


--
-- Name: ChargingStationSecurityInfos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "ChargingStationSecurityInfos" (
    id integer NOT NULL,
    "ocppConnectionName" character varying(255),
    "publicKeyFileId" character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL,
    "stationId" integer
);


--
-- Name: ChargingStationSecurityInfos_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "ChargingStationSecurityInfos_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: ChargingStationSecurityInfos_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "ChargingStationSecurityInfos_id_seq" OWNED BY public."ChargingStationSecurityInfos".id;


--
-- Name: ChargingStationSequences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "ChargingStationSequences" (
    id integer NOT NULL,
    "ocppConnectionName" character varying(36) NOT NULL,
    type character varying(255) NOT NULL,
    value bigint DEFAULT 0 NOT NULL,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL,
    "stationId" integer
);


--
-- Name: ChargingStationSequences_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "ChargingStationSequences_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: ChargingStationSequences_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "ChargingStationSequences_id_seq" OWNED BY public."ChargingStationSequences".id;


--
-- Name: ChargingStations_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "ChargingStations_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: ChargingStations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "ChargingStations" (
    "ocppConnectionName" character varying(36) NOT NULL,
    "isOnline" boolean,
    protocol character varying(255),
    "chargePointVendor" character varying(20),
    "chargePointModel" character varying(20),
    "chargePointSerialNumber" character varying(25),
    "chargeBoxSerialNumber" character varying(25),
    "firmwareVersion" character varying(50),
    iccid character varying(20),
    imsi character varying(20),
    "meterType" character varying(25),
    "meterSerialNumber" character varying(25),
    "locationId" integer,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL,
    coordinates geometry(Point),
    "floorLevel" character varying(255),
    "parkingRestrictions" jsonb,
    capabilities jsonb,
    "use16StatusNotification0" boolean DEFAULT true NOT NULL,
    "latestOcppMessageTimestamp" timestamp with time zone,
    id integer DEFAULT nextval('"ChargingStations_id_seq"'::regclass) NOT NULL,
    status character varying(255) DEFAULT 'Active'::character varying
);


--
-- Name: CommissionHistories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "CommissionHistories" (
    id uuid NOT NULL,
    "ruleId" character varying(255),
    action character varying(255),
    scope character varying(255),
    "fromRate" character varying(255),
    "toRate" character varying(255),
    "performedBy" character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL
);


--
-- Name: CommissionRules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "CommissionRules" (
    id uuid NOT NULL,
    name character varying(255) NOT NULL,
    "appliesTo" character varying(255) NOT NULL,
    type character varying(255) DEFAULT 'Percentage'::character varying NOT NULL,
    commission character varying(255) NOT NULL,
    effective character varying(255),
    "minAmount" double precision,
    "maxAmount" double precision,
    description text,
    status character varying(255) DEFAULT 'Active'::character varying NOT NULL,
    "createdAt" timestamp with time zone DEFAULT '2026-07-16 11:17:18.955+00'::timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT '2026-07-16 11:17:18.955+00'::timestamp with time zone NOT NULL,
    "stationId" character varying(255),
    region character varying(255)
);


--
-- Name: ComponentVariables; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "ComponentVariables" (
    "componentId" integer NOT NULL,
    "variableId" integer NOT NULL,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL
);


--
-- Name: Components; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Components" (
    id integer NOT NULL,
    name character varying(255),
    instance character varying(255),
    "evseDatabaseId" integer,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL
);


--
-- Name: Components_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "Components_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: Components_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "Components_id_seq" OWNED BY public."Components".id;


--
-- Name: CompositeSchedules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "CompositeSchedules" (
    id integer NOT NULL,
    "ocppConnectionName" character varying(255),
    "evseId" integer,
    duration integer,
    "scheduleStart" timestamp with time zone,
    "chargingRateUnit" character varying(255),
    "chargingSchedulePeriod" jsonb,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL
);


--
-- Name: CompositeSchedules_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "CompositeSchedules_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: CompositeSchedules_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "CompositeSchedules_id_seq" OWNED BY public."CompositeSchedules".id;


--
-- Name: ConnectorTypes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "ConnectorTypes" (
    id uuid NOT NULL,
    "stationId" character varying(255),
    "chargerId" character varying(255),
    "connectorType" character varying(255),
    status character varying(255) DEFAULT 'active'::character varying,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    capacity character varying(50)
);


--
-- Name: Connectors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Connectors" (
    id integer NOT NULL,
    "ocppConnectionName" character varying(255) NOT NULL,
    "connectorId" integer,
    status character varying(255) DEFAULT 'Unknown'::character varying,
    "errorCode" character varying(255) DEFAULT 'NoError'::character varying,
    "timestamp" timestamp with time zone,
    info character varying(255),
    "vendorId" character varying(255),
    "vendorErrorCode" character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL,
    "evseId" integer,
    "evseTypeConnectorId" integer,
    type character varying(255),
    format character varying(255),
    "powerType" character varying(255),
    "maximumAmperage" integer,
    "maximumVoltage" integer,
    "maximumPowerWatts" integer,
    "termsAndConditionsUrl" character varying(255),
    "tariffId" integer,
    "stationId" integer
);


--
-- Name: Connectors_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "Connectors_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: Connectors_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "Connectors_id_seq" OWNED BY public."Connectors".id;


--
-- Name: CrmOnboardingRequests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "CrmOnboardingRequests" (
    id character varying(255) NOT NULL,
    status character varying(255) DEFAULT 'Pending'::character varying NOT NULL,
    "ownerName" character varying(255),
    email character varying(255),
    mobile character varying(255),
    "businessName" character varying(255),
    "businessType" character varying(255),
    "stationName" character varying(255),
    city character varying(255),
    state character varying(255),
    "stationInfo" jsonb,
    "chargerInfo" jsonb,
    "ownerInfo" jsonb,
    "rejectionReason" text,
    "rejectionFeedback" text,
    "actionBy" character varying(255),
    "actionAt" timestamp with time zone,
    "createdStationId" character varying(255),
    "createdChargerId" character varying(255),
    "createdOwnerId" character varying(255),
    "tenantId" integer DEFAULT 1,
    "createdAt" timestamp with time zone DEFAULT '2026-11-27 05:36:45.986+00'::timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT '2026-11-27 05:36:45.986+00'::timestamp with time zone NOT NULL
);


--
-- Name: DeleteCertificateAttempts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "DeleteCertificateAttempts" (
    id integer NOT NULL,
    "ocppConnectionName" character varying(36) NOT NULL,
    "hashAlgorithm" character varying(255) NOT NULL,
    "issuerNameHash" character varying(255),
    "issuerKeyHash" character varying(255),
    "serialNumber" character varying(255),
    status character varying(255),
    "tenantId" integer NOT NULL,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "stationId" integer
);


--
-- Name: DeleteCertificateAttempts_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "DeleteCertificateAttempts_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: DeleteCertificateAttempts_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "DeleteCertificateAttempts_id_seq" OWNED BY public."DeleteCertificateAttempts".id;


--
-- Name: DocumentTypes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "DocumentTypes" (
    id uuid NOT NULL,
    name character varying(255) NOT NULL,
    code character varying(255) NOT NULL,
    category character varying(255) NOT NULL,
    "applicableFor" character varying(255) NOT NULL,
    mandatory character varying(255) DEFAULT 'No'::character varying NOT NULL,
    status character varying(255) DEFAULT 'Active'::character varying NOT NULL,
    description text,
    "createdAt" timestamp with time zone DEFAULT '2026-07-16 11:17:18.546+00'::timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT '2026-07-16 11:17:18.546+00'::timestamp with time zone NOT NULL
);


--
-- Name: EvNotifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "EvNotifications" (
    id character varying(255) NOT NULL,
    "userId" character varying(255) NOT NULL,
    type character varying(255),
    title character varying(255),
    message text,
    "isRead" boolean DEFAULT false,
    "actionLabel" character varying(255),
    "actionRef" character varying(255),
    "tenantId" character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL
);


--
-- Name: EventData; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "EventData" (
    id integer NOT NULL,
    "ocppConnectionName" character varying(255),
    "eventId" integer,
    trigger character varying(255),
    cause integer,
    "timestamp" timestamp with time zone,
    "actualValue" character varying(255),
    "techCode" character varying(255),
    "techInfo" character varying(255),
    cleared boolean,
    "transactionId" character varying(255),
    "variableMonitoringId" integer,
    "eventNotificationType" character varying(255),
    "variableId" integer,
    "componentId" integer,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL,
    "stationId" integer
);


--
-- Name: EventData_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "EventData_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: EventData_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "EventData_id_seq" OWNED BY public."EventData".id;


--
-- Name: EvseTypes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "EvseTypes" (
    "databaseId" integer NOT NULL,
    id integer,
    "connectorId" integer,
    "tenantId" integer NOT NULL,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL
);


--
-- Name: EvseTypes_databaseId_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "EvseTypes_databaseId_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: EvseTypes_databaseId_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "EvseTypes_databaseId_seq" OWNED BY public."EvseTypes"."databaseId";


--
-- Name: Evses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Evses" (
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL,
    "ocppConnectionName" character varying(36),
    "evseTypeId" integer,
    "evseId" character varying(255),
    "physicalReference" character varying(255),
    removed boolean,
    id integer NOT NULL,
    "stationId" integer
);


--
-- Name: Evses_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "Evses_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: Evses_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "Evses_id_seq" OWNED BY public."Evses".id;


--
-- Name: Favourites; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Favourites" (
    id character varying(255) NOT NULL,
    "userId" character varying(255),
    "stationId" character varying(255),
    "tenantId" character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL
);


--
-- Name: GovernmentEnergyRates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "GovernmentEnergyRates" (
    id uuid NOT NULL,
    name character varying(255) NOT NULL,
    "ratePerKwh" double precision DEFAULT '0'::double precision NOT NULL,
    status public."enum_GovernmentEnergyRates_status" DEFAULT 'Active'::public."enum_GovernmentEnergyRates_status",
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    state character varying(255),
    city character varying(255)
);


--
-- Name: InstallCertificateAttempts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "InstallCertificateAttempts" (
    id integer NOT NULL,
    "ocppConnectionName" character varying(36) NOT NULL,
    "certificateType" character varying(255) NOT NULL,
    "certificateId" integer,
    status character varying(255),
    "tenantId" integer NOT NULL,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "stationId" integer,
    "requestId" integer
);


--
-- Name: InstallCertificateAttempts_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "InstallCertificateAttempts_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: InstallCertificateAttempts_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "InstallCertificateAttempts_id_seq" OWNED BY public."InstallCertificateAttempts".id;


--
-- Name: InstalledCertificates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "InstalledCertificates" (
    id integer NOT NULL,
    "ocppConnectionName" character varying(36) NOT NULL,
    "hashAlgorithm" character varying(255) NOT NULL,
    "issuerNameHash" character varying(255) NOT NULL,
    "issuerKeyHash" character varying(255) NOT NULL,
    "serialNumber" character varying(255) NOT NULL,
    "certificateType" character varying(255) NOT NULL,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL,
    "certificateId" integer,
    "stationId" integer
);


--
-- Name: InstalledCertificates_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "InstalledCertificates_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: InstalledCertificates_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "InstalledCertificates_id_seq" OWNED BY public."InstalledCertificates".id;


--
-- Name: Invoices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Invoices" (
    id character varying(255) NOT NULL,
    "invoiceNumber" character varying(255) NOT NULL,
    "bookingId" character varying(255) NOT NULL,
    "userId" character varying(255) NOT NULL,
    "stationId" character varying(255),
    "businessName" character varying(255),
    "clientName" character varying(255),
    "companyLogo" character varying(255),
    items json,
    "subTotal" double precision DEFAULT '0'::double precision,
    "gstAmount" double precision DEFAULT '0'::double precision,
    "gstPercent" integer DEFAULT 18,
    "totalAmount" double precision DEFAULT '0'::double precision,
    currency character varying(255) DEFAULT 'INR'::character varying,
    status character varying(255) DEFAULT 'issued'::character varying,
    "issuedAt" timestamp with time zone,
    "tenantId" character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "refundAmount" double precision DEFAULT '0'::double precision,
    "chargingQuantity" double precision DEFAULT '0'::double precision,
    "supplierLegalName" character varying(255),
    "supplierGstin" character varying(50),
    "supplierAddress" character varying(500),
    "supplierState" character varying(100),
    "customerGstin" character varying(50),
    "placeOfSupply" character varying(100),
    "sacCode" character varying(50) DEFAULT '998714'::character varying,
    "isInterState" boolean DEFAULT false,
    "cgstAmount" double precision DEFAULT 0,
    "sgstAmount" double precision DEFAULT 0,
    "igstAmount" double precision DEFAULT 0,
    narration text,
    "ownershipModel" character varying(50) DEFAULT 'MODEL_A'::character varying,
    "invoiceType" character varying(50) DEFAULT 'CHARGING_INVOICE'::character varying
);


--
-- Name: LatestStatusNotifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "LatestStatusNotifications" (
    id integer NOT NULL,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "ocppConnectionName" character varying(36),
    "statusNotificationId" integer,
    "tenantId" integer DEFAULT 1 NOT NULL,
    "stationId" integer
);


--
-- Name: LatestStatusNotifications_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "LatestStatusNotifications_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: LatestStatusNotifications_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "LatestStatusNotifications_id_seq" OWNED BY public."LatestStatusNotifications".id;


--
-- Name: LocalListAuthorizations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "LocalListAuthorizations" (
    id integer NOT NULL,
    "allowedConnectorTypes" character varying(255)[],
    "disallowedEvseIdPrefixes" character varying(255)[],
    "authorizationId" integer,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL,
    "groupAuthorizationId" integer,
    "idToken" character varying(255) NOT NULL,
    "idTokenType" character varying(255),
    "additionalInfo" jsonb,
    status character varying(255) DEFAULT 'Accepted'::character varying NOT NULL,
    "cacheExpiryDateTime" timestamp with time zone,
    "chargingPriority" integer,
    language1 character varying(255),
    language2 character varying(255),
    "personalMessage" json,
    "customData" jsonb
);


--
-- Name: LocalListAuthorizations_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "LocalListAuthorizations_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: LocalListAuthorizations_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "LocalListAuthorizations_id_seq" OWNED BY public."LocalListAuthorizations".id;


--
-- Name: LocalListVersionAuthorizations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "LocalListVersionAuthorizations" (
    "localListVersionId" integer NOT NULL,
    "authorizationId" integer NOT NULL,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL
);


--
-- Name: LocalListVersions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "LocalListVersions" (
    id integer NOT NULL,
    "ocppConnectionName" character varying(255),
    "versionNumber" integer,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL
);


--
-- Name: LocalListVersions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "LocalListVersions_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: LocalListVersions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "LocalListVersions_id_seq" OWNED BY public."LocalListVersions".id;


--
-- Name: LocationMasters; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "LocationMasters" (
    id uuid NOT NULL,
    type character varying(255) NOT NULL,
    "stateName" character varying(255),
    "stateCode" character varying(255),
    "cityName" character varying(255),
    "cityCode" character varying(255),
    "areaName" character varying(255),
    pincode character varying(255),
    "zoneName" character varying(255),
    status character varying(255) DEFAULT 'Active'::character varying NOT NULL,
    "createdAt" timestamp with time zone DEFAULT '2026-07-16 10:31:15.499+00'::timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT '2026-07-16 10:31:15.499+00'::timestamp with time zone NOT NULL
);


--
-- Name: Locations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Locations" (
    id integer NOT NULL,
    name character varying(255),
    address character varying(255),
    city character varying(255),
    "postalCode" character varying(255),
    state character varying(255),
    country character varying(255),
    coordinates geometry(Point),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL,
    "publishUpstream" boolean DEFAULT true,
    "timeZone" character varying(255) DEFAULT 'UTC'::character varying,
    "parkingType" character varying(255),
    facilities jsonb,
    "openingHours" jsonb
);


--
-- Name: Locations_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "Locations_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: Locations_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "Locations_id_seq" OWNED BY public."Locations".id;


--
-- Name: LoginSessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "LoginSessions" (
    id character varying(255) NOT NULL,
    "userId" character varying(255) NOT NULL,
    device character varying(255),
    location character varying(255),
    "ipAddress" character varying(255),
    "loginAt" timestamp with time zone NOT NULL,
    "tenantId" integer,
    "createdAt" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: MessageInfos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "MessageInfos" (
    "databaseId" integer NOT NULL,
    "ocppConnectionName" character varying(255),
    id integer,
    priority character varying(255),
    state character varying(255),
    "startDateTime" timestamp with time zone,
    "endDateTime" timestamp with time zone,
    "transactionId" character varying(255),
    message json,
    active boolean,
    "displayComponentId" integer,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL
);


--
-- Name: MessageInfos_databaseId_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "MessageInfos_databaseId_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: MessageInfos_databaseId_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "MessageInfos_databaseId_seq" OWNED BY public."MessageInfos"."databaseId";


--
-- Name: MeterValues; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "MeterValues" (
    id integer NOT NULL,
    "transactionEventId" integer,
    "transactionDatabaseId" integer,
    "stopTransactionDatabaseId" integer,
    "sampledValue" json,
    "timestamp" timestamp with time zone,
    "connectorId" integer,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL,
    "customData" jsonb,
    "tariffId" integer,
    "transactionId" character varying(255)
);


--
-- Name: MeterValues_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "MeterValues_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: MeterValues_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "MeterValues_id_seq" OWNED BY public."MeterValues".id;


--
-- Name: NotificationTemplates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "NotificationTemplates" (
    id uuid NOT NULL,
    name character varying(255) NOT NULL,
    code character varying(255) NOT NULL,
    category character varying(255) NOT NULL,
    channel character varying(255) NOT NULL,
    language character varying(255) DEFAULT 'English'::character varying NOT NULL,
    status character varying(255) DEFAULT 'Active'::character varying NOT NULL,
    "emailSubject" character varying(255),
    "emailContent" text,
    "smsContent" text,
    "pushContent" text,
    description text,
    "createdAt" timestamp with time zone DEFAULT '2026-07-16 11:17:19.158+00'::timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT '2026-07-16 11:17:19.158+00'::timestamp with time zone NOT NULL
);


--
-- Name: Notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Notifications" (
    id character varying(255) NOT NULL,
    type character varying(255),
    title character varying(255),
    message text,
    "targetRole" character varying(255),
    "tenantId" character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    status character varying(255) DEFAULT 'sent'::character varying,
    "sentAt" timestamp with time zone,
    "campaignName" character varying(255),
    audience character varying(255),
    "scheduleDate" character varying(255),
    "scheduleTime" character varying(255),
    "createdByAdminId" character varying(255),
    subject character varying(255),
    preheader character varying(255),
    "templateStyle" character varying(255),
    "createdByRole" character varying(255)
);


--
-- Name: OCPPMessages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "OCPPMessages" (
    id integer NOT NULL,
    "ocppConnectionName" character varying(255),
    "correlationId" character varying(255),
    origin character varying(255),
    protocol character varying(255),
    action character varying(255),
    message jsonb,
    "timestamp" timestamp with time zone,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL,
    state character varying(255),
    "requestMessageId" integer,
    "stationId" integer
);


--
-- Name: OCPPMessages_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "OCPPMessages_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: OCPPMessages_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "OCPPMessages_id_seq" OWNED BY public."OCPPMessages".id;


--
-- Name: OfferCategories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "OfferCategories" (
    id uuid NOT NULL,
    name character varying(255) NOT NULL,
    code character varying(255) NOT NULL,
    description text,
    "order" integer DEFAULT 1 NOT NULL,
    status character varying(255) DEFAULT 'Active'::character varying NOT NULL,
    "createdAt" timestamp with time zone DEFAULT '2026-07-16 11:17:18.749+00'::timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT '2026-07-16 11:17:18.749+00'::timestamp with time zone NOT NULL
);


--
-- Name: Offers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Offers" (
    id character varying(255) NOT NULL,
    code character varying(255),
    title character varying(255),
    "discountType" character varying(255),
    value double precision,
    "maxUses" integer DEFAULT 0,
    "usedCount" integer DEFAULT 0,
    "validFrom" timestamp with time zone,
    "validTo" timestamp with time zone,
    status character varying(255) DEFAULT 'active'::character varying,
    "tenantId" character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "basicInfo" json,
    discount json,
    eligibility json,
    schedule json
);


--
-- Name: OtpVerifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "OtpVerifications" (
    id character varying(255) NOT NULL,
    type character varying(255) NOT NULL,
    value character varying(255) NOT NULL,
    hash character varying(255) NOT NULL,
    "expiresAt" timestamp with time zone NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    "isVerified" boolean DEFAULT false NOT NULL,
    "isUsed" boolean DEFAULT false NOT NULL,
    "lastSentAt" timestamp with time zone,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL
);


--
-- Name: PaymentGatewayConfigs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "PaymentGatewayConfigs" (
    id character varying(255) NOT NULL,
    "displayName" character varying(255) NOT NULL,
    "isEnabled" boolean DEFAULT true NOT NULL,
    "displayOrder" integer DEFAULT 0 NOT NULL,
    "iconUrl" character varying(255),
    "modeConfig" jsonb,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    description character varying(255),
    "supportedMethods" jsonb,
    credentials jsonb,
    mode character varying(255) DEFAULT 'test'::character varying NOT NULL,
    "testCredentials" jsonb,
    "productionCredentials" jsonb
);


--
-- Name: Payments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Payments" (
    id character varying(255) NOT NULL,
    "bookingId" character varying(255) NOT NULL,
    "userId" character varying(255) NOT NULL,
    amount numeric(14,2) NOT NULL,
    status character varying(16) NOT NULL,
    "gatewayRef" text,
    "failureReason" text,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "Payments_amount_check" CHECK ((amount > (0)::numeric)),
    CONSTRAINT "Payments_status_check" CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'success'::character varying, 'failed'::character varying])::text[])))
);


--
-- Name: Ratings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Ratings" (
    id character varying(255) NOT NULL,
    "userId" character varying(255),
    "stationId" character varying(255),
    "bookingId" character varying(255),
    rating integer DEFAULT 5,
    comment text,
    "userName" character varying(255),
    "userAvatar" character varying(255),
    likes integer DEFAULT 0,
    dislikes integer DEFAULT 0,
    verified boolean DEFAULT true,
    "tenantId" character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL
);


--
-- Name: Refunds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Refunds" (
    id character varying(255) NOT NULL,
    "userId" character varying(255),
    "bookingId" character varying(255),
    amount double precision,
    status character varying(255) DEFAULT 'Pending'::character varying,
    reason character varying(255),
    "tenantId" character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    notes text
);


--
-- Name: Reservations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Reservations" (
    "databaseId" integer NOT NULL,
    id integer,
    "ocppConnectionName" character varying(255),
    "expiryDateTime" timestamp with time zone,
    "connectorType" character varying(255),
    "reserveStatus" character varying(255),
    "isActive" boolean DEFAULT false,
    "terminatedByTransaction" character varying(255),
    "idToken" jsonb,
    "groupIdToken" jsonb,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "evseId" integer,
    "tenantId" integer DEFAULT 1 NOT NULL
);


--
-- Name: Reservations_databaseId_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "Reservations_databaseId_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: Reservations_databaseId_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "Reservations_databaseId_seq" OWNED BY public."Reservations"."databaseId";


--
-- Name: RoleConfigs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "RoleConfigs" (
    "roleName" character varying(255) NOT NULL,
    "is2FAEnabled" boolean DEFAULT false NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: Roles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Roles" (
    id character varying(255) NOT NULL,
    name character varying(255),
    permissions jsonb DEFAULT '[]'::jsonb,
    "desc" character varying(255),
    members integer DEFAULT 0,
    "iconName" character varying(255) DEFAULT 'ShieldCheck'::character varying,
    color character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL
);


--
-- Name: SalesTariffs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "SalesTariffs" (
    "databaseId" integer NOT NULL,
    id integer,
    "numEPriceLevels" integer,
    "salesTariffDescription" character varying(255),
    "salesTariffEntry" jsonb,
    "chargingScheduleDatabaseId" integer,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL
);


--
-- Name: SalesTariffs_databaseId_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "SalesTariffs_databaseId_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: SalesTariffs_databaseId_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "SalesTariffs_databaseId_seq" OWNED BY public."SalesTariffs"."databaseId";


--
-- Name: SavedCards; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "SavedCards" (
    id character varying(255) NOT NULL,
    "userId" character varying(255),
    type character varying(255) DEFAULT 'card'::character varying,
    brand character varying(255),
    last4 character varying(255),
    "bankName" character varying(255),
    "cardType" character varying(255),
    "holderName" character varying(255),
    "expiryMonth" integer,
    "expiryYear" integer,
    token character varying(255),
    "upiId" character varying(255),
    "isDefault" boolean DEFAULT false,
    "tenantId" character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL
);


--
-- Name: SecurityEvents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "SecurityEvents" (
    id integer NOT NULL,
    "ocppConnectionName" character varying(255),
    type character varying(255),
    "timestamp" timestamp with time zone,
    "techInfo" character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL
);


--
-- Name: SecurityEvents_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "SecurityEvents_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: SecurityEvents_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "SecurityEvents_id_seq" OWNED BY public."SecurityEvents".id;


--
-- Name: SendLocalListAuthorizations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "SendLocalListAuthorizations" (
    "sendLocalListId" integer NOT NULL,
    "authorizationId" integer NOT NULL,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL
);


--
-- Name: SendLocalLists; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "SendLocalLists" (
    id integer NOT NULL,
    "ocppConnectionName" character varying(255),
    "correlationId" character varying(255),
    "versionNumber" integer,
    "updateType" character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL
);


--
-- Name: SendLocalLists_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "SendLocalLists_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: SendLocalLists_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "SendLocalLists_id_seq" OWNED BY public."SendLocalLists".id;


--
-- Name: SequelizeMeta; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "SequelizeMeta" (
    name character varying(255) NOT NULL
);


--
-- Name: ServerNetworkProfiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "ServerNetworkProfiles" (
    id character varying(255) NOT NULL,
    host character varying(255),
    port integer,
    "pingInterval" integer,
    "messageTimeout" integer,
    "securityProfile" integer,
    "allowUnknownChargingStations" boolean,
    "tlsKeyFilePath" character varying(255),
    "tlsCertificateChainFilePath" character varying(255),
    "mtlsCertificateAuthorityKeyFilePath" character varying(255),
    "rootCACertificateFilePath" character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer,
    "dynamicTenantResolution" boolean DEFAULT false NOT NULL,
    "tenantPathMapping" jsonb,
    protocols character varying(255)[]
);


--
-- Name: COLUMN "ServerNetworkProfiles"."dynamicTenantResolution"; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public."ServerNetworkProfiles"."dynamicTenantResolution" IS 'Enable dynamic tenant resolution at WebSocket upgrade time';


--
-- Name: COLUMN "ServerNetworkProfiles"."tenantPathMapping"; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public."ServerNetworkProfiles"."tenantPathMapping" IS 'Mapping of URL path segments to tenant IDs';


--
-- Name: SetNetworkProfiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "SetNetworkProfiles" (
    id integer NOT NULL,
    "ocppConnectionName" character varying(255),
    "correlationId" character varying(255),
    "websocketServerConfigId" character varying(255),
    "configurationSlot" integer,
    "ocppVersion" character varying(255),
    "ocppTransport" character varying(255),
    "ocppCsmsUrl" character varying(255),
    "messageTimeout" integer,
    "securityProfile" integer,
    "ocppInterface" character varying(255),
    apn character varying(255),
    vpn character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL,
    "stationId" integer
);


--
-- Name: SetNetworkProfiles_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "SetNetworkProfiles_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: SetNetworkProfiles_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "SetNetworkProfiles_id_seq" OWNED BY public."SetNetworkProfiles".id;


--
-- Name: Settlements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Settlements" (
    id character varying(255) NOT NULL,
    "ownerId" character varying(255),
    amount double precision,
    status character varying(255) DEFAULT 'pending'::character varying,
    "tenantId" character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "stationId" character varying(255),
    period character varying(255),
    "grossRevenue" numeric(10,2),
    "platformCommission" numeric(10,2),
    "netPayable" numeric(10,2),
    "commissionRate" character varying(255) DEFAULT '10%'::character varying,
    "utrNumber" character varying(255),
    "paidAt" timestamp with time zone,
    "issueRaised" boolean DEFAULT false NOT NULL,
    "issueDescription" text,
    "settlementType" character varying(50) DEFAULT 'STATION_OWNER'::character varying,
    "landOwnerId" character varying(255),
    "totalChargingUnits" double precision DEFAULT 0,
    "cmsCommissionAmount" double precision DEFAULT 0,
    "landRentDeduction" double precision DEFAULT 0,
    "operatingExpenseDeduction" double precision DEFAULT 0,
    "taxDeduction" double precision DEFAULT 0,
    "adminId" character varying(255),
    "payoutMethod" character varying(64) DEFAULT 'BANK_TRANSFER'::character varying,
    "periodStart" timestamp with time zone,
    "periodEnd" timestamp with time zone,
    "rejectionReason" text,
    "approvedBy" character varying(255),
    "approvedAt" timestamp with time zone,
    "payoutReference" character varying(255),
    notes text,
    "payoutGatewayFee" double precision DEFAULT 0,
    "payoutGatewayFeeGst" double precision DEFAULT 0,
    "payoutGatewayFeeTotal" double precision DEFAULT 0
);


--
-- Name: StartTransactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "StartTransactions" (
    id integer NOT NULL,
    "ocppConnectionName" character varying(255),
    "meterStart" integer,
    "timestamp" timestamp with time zone,
    "reservationId" integer,
    "transactionDatabaseId" integer,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "idTokenDatabaseId" integer,
    "connectorDatabaseId" integer,
    "tenantId" integer DEFAULT 1 NOT NULL
);


--
-- Name: StartTransactions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "StartTransactions_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: StartTransactions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "StartTransactions_id_seq" OWNED BY public."StartTransactions".id;


--
-- Name: StationExpenses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "StationExpenses" (
    id character varying(255) NOT NULL,
    "stationId" character varying(255) NOT NULL,
    category character varying(100) NOT NULL,
    amount double precision DEFAULT 0,
    "expenseDate" timestamp with time zone NOT NULL,
    "responsibleParty" character varying(50) DEFAULT 'JAKHAR'::character varying,
    "paidByParty" character varying(50) DEFAULT 'JAKHAR'::character varying,
    "receiptUrl" character varying(500),
    remarks text,
    status character varying(50) DEFAULT 'RECORDED'::character varying,
    "tenantId" character varying(100),
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: StationOwnerChargerRequests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "StationOwnerChargerRequests" (
    id integer NOT NULL,
    "ownerId" character varying(255) NOT NULL,
    "stationId" integer,
    "chargerType" character varying(255) NOT NULL,
    "connectorType" character varying(255) NOT NULL,
    manufacturer character varying(255) NOT NULL,
    "modelName" character varying(255) NOT NULL,
    "serialNumber" character varying(255) NOT NULL,
    "numGuns" integer DEFAULT 1 NOT NULL,
    "installationDate" character varying(255),
    capacity character varying(255) NOT NULL,
    "maxCurrent" character varying(255) NOT NULL,
    "firmwareVersion" character varying(255),
    "connectivityType" character varying(255) NOT NULL,
    "additionalNotes" text,
    status character varying(255) DEFAULT 'Pending'::character varying NOT NULL,
    "createdAt" timestamp with time zone DEFAULT '2026-07-16 10:31:11.721+00'::timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT '2026-07-16 10:31:11.721+00'::timestamp with time zone NOT NULL
);


--
-- Name: StationOwnerChargerRequests_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "StationOwnerChargerRequests_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: StationOwnerChargerRequests_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "StationOwnerChargerRequests_id_seq" OWNED BY public."StationOwnerChargerRequests".id;


--
-- Name: StationOwnerDismissedNotifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "StationOwnerDismissedNotifications" (
    "ownerId" character varying(255) NOT NULL,
    "notificationId" character varying(255) NOT NULL,
    "dismissedAt" timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: StationOwnerMaintenanceRequests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "StationOwnerMaintenanceRequests" (
    id integer NOT NULL,
    "ownerId" character varying(255) NOT NULL,
    "chargerId" character varying(255) NOT NULL,
    "maintenanceType" character varying(255) NOT NULL,
    priority character varying(255) NOT NULL,
    "issueCategory" character varying(255) NOT NULL,
    "preferredDate" character varying(255),
    description text NOT NULL,
    status character varying(255) DEFAULT 'Pending'::character varying NOT NULL,
    "createdAt" timestamp with time zone DEFAULT '2026-07-16 10:31:15.381+00'::timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT '2026-07-16 10:31:15.381+00'::timestamp with time zone NOT NULL
);


--
-- Name: StationOwnerMaintenanceRequests_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "StationOwnerMaintenanceRequests_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: StationOwnerMaintenanceRequests_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "StationOwnerMaintenanceRequests_id_seq" OWNED BY public."StationOwnerMaintenanceRequests".id;


--
-- Name: StationOwnerRequests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "StationOwnerRequests" (
    id integer NOT NULL,
    "ownerId" character varying(255) NOT NULL,
    name character varying(255) NOT NULL,
    "stationType" character varying(255) NOT NULL,
    "businessType" character varying(255) NOT NULL,
    "ownershipType" character varying(255) NOT NULL,
    "contactPersonName" character varying(255) NOT NULL,
    "mobileNumber" character varying(255) NOT NULL,
    "emailAddress" character varying(255) NOT NULL,
    "alternateContactNumber" character varying(255),
    description text,
    "addressLine1" character varying(255) NOT NULL,
    "addressLine2" character varying(255),
    landmark character varying(255),
    city character varying(255) NOT NULL,
    state character varying(255) NOT NULL,
    "pinCode" character varying(255) NOT NULL,
    latitude character varying(255),
    longitude character varying(255),
    "availableSpace" character varying(255),
    "powerAvailability" character varying(255),
    "powerConnectionType" character varying(255),
    "gridDistance" character varying(255),
    "backupAvailability" character varying(255),
    amenities jsonb DEFAULT '"[]"'::jsonb NOT NULL,
    "gstNumber" character varying(255),
    "panNumber" character varying(255),
    documents jsonb DEFAULT '"{}"'::jsonb NOT NULL,
    "accountHolderName" character varying(255),
    "bankName" character varying(255),
    "accountNumber" character varying(255),
    "ifscCode" character varying(255),
    "branchName" character varying(255),
    "upiId" character varying(255),
    status character varying(255) DEFAULT 'Pending'::character varying NOT NULL,
    "createdAt" timestamp with time zone DEFAULT '2026-07-16 10:31:11.721+00'::timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT '2026-07-16 10:31:11.721+00'::timestamp with time zone NOT NULL
);


--
-- Name: StationOwnerRequests_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "StationOwnerRequests_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: StationOwnerRequests_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "StationOwnerRequests_id_seq" OWNED BY public."StationOwnerRequests".id;


--
-- Name: StationSettings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "StationSettings" (
    id character varying(255) NOT NULL,
    settings jsonb DEFAULT '{}'::jsonb,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL
);


--
-- Name: Stations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Stations" (
    id character varying(255) NOT NULL,
    name character varying(255),
    "ownerId" character varying(255),
    address character varying(255),
    city character varying(255),
    state character varying(255),
    lat double precision,
    lng double precision,
    status character varying(255) DEFAULT 'pending'::character varying,
    facilities character varying(255),
    "totalChargers" integer DEFAULT 0,
    uptime double precision DEFAULT '0'::double precision,
    revenue double precision DEFAULT '0'::double precision,
    "rejectionReason" text,
    "changeRequestNote" text,
    "tenantId" character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    pincode character varying(255),
    "contactNumber" character varying(255),
    sector character varying(255),
    "isOpen" boolean DEFAULT true,
    "openTime" character varying(255),
    "closeTime" character varying(255),
    "reviewCount" integer DEFAULT 0,
    rating double precision DEFAULT '0'::double precision,
    "pricePerUnit" double precision DEFAULT '0'::double precision,
    currency character varying(255) DEFAULT 'INR'::character varying,
    "connectorTypes" character varying(255),
    "maxPower" double precision DEFAULT '0'::double precision,
    image text,
    "isFastCharging" boolean DEFAULT false,
    "priceDC" double precision DEFAULT '18'::double precision,
    "priceAC" double precision DEFAULT '12'::double precision,
    "parkingFeePerHour" double precision DEFAULT '20'::double precision,
    "sessionFee" double precision DEFAULT '20'::double precision,
    "convenienceFee" double precision DEFAULT '15'::double precision,
    "gstPercent" integer DEFAULT 18,
    "totalSlots" integer DEFAULT 20,
    "availableSlots" integer DEFAULT 0,
    "adminId" character varying(255),
    "panCard" text,
    "aadhaarCard" text,
    "addressProof" text,
    photo text,
    "identityProof" text,
    "gstCertificate" text,
    "incorporationCertificate" text,
    "tradeLicense" text,
    "cancelledCheque" text,
    photos jsonb,
    "basicDetails" jsonb,
    agreement jsonb,
    "commissionSet" jsonb,
    landmark character varying(255),
    timezone character varying(255),
    "businessName" character varying(255),
    "platformCommission" double precision,
    "tariffPlanId" character varying(255),
    "hasCustomCommission" boolean DEFAULT false,
    "customSuperAdminRate" double precision,
    "customAdminRate" double precision,
    "customGatewayRate" double precision,
    "stationOwnerShare" double precision,
    "sessionFeeType" character varying(20) DEFAULT 'fixed'::character varying,
    "convenienceFeeType" character varying(20) DEFAULT 'fixed'::character varying,
    "hasCustomSessionFee" boolean DEFAULT false,
    "customSessionFee" double precision,
    "customSessionFeeType" character varying(20) DEFAULT 'fixed'::character varying,
    "hasCustomConvenienceFee" boolean DEFAULT false,
    "customConvenienceFee" double precision,
    "customConvenienceFeeType" character varying(20) DEFAULT 'fixed'::character varying,
    "customSessionFeeBeneficiary" character varying(50),
    "customConvenienceFeeBeneficiary" character varying(50),
    "stationOwnerType" character varying(50) DEFAULT 'JAKHAR'::character varying,
    "landOwnerType" character varying(50) DEFAULT 'JAKHAR'::character varying,
    "landOwnerId" character varying(255),
    "ownershipModel" character varying(50) DEFAULT 'MODEL_A'::character varying,
    "agreementReference" character varying(255),
    "sacCode" character varying(50) DEFAULT '998714'::character varying,
    "cmsCommissionRate" double precision DEFAULT 5.00,
    "landRentAmount" double precision DEFAULT 0,
    "landRentBasis" character varying(50) DEFAULT 'FIXED_MONTHLY'::character varying,
    "landRentCollectionRole" character varying(50) DEFAULT 'AGENT'::character varying,
    "superAdminCommissionType" character varying(20),
    "superAdminPerKwhRate" double precision,
    "adminCommissionType" character varying(20),
    "adminPerKwhRate" double precision,
    "landRentTransitionDate" timestamp with time zone,
    location character varying(255)
);


--
-- Name: StatusNotifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "StatusNotifications" (
    id integer NOT NULL,
    "timestamp" timestamp with time zone,
    "connectorStatus" character varying(255),
    "evseId" integer,
    "connectorId" integer,
    "errorCode" character varying(255),
    info character varying(255),
    "vendorId" character varying(255),
    "vendorErrorCode" character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "ocppConnectionName" character varying(36),
    "tenantId" integer DEFAULT 1 NOT NULL,
    "stationId" integer
);


--
-- Name: StatusNotifications_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "StatusNotifications_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: StatusNotifications_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "StatusNotifications_id_seq" OWNED BY public."StatusNotifications".id;


--
-- Name: StopTransactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "StopTransactions" (
    id integer NOT NULL,
    "ocppConnectionName" character varying(255),
    "transactionDatabaseId" integer,
    "meterStop" integer,
    "timestamp" timestamp with time zone,
    reason character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL,
    "idTokenValue" character varying(255),
    "idTokenType" character varying(255)
);


--
-- Name: StopTransactions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "StopTransactions_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: StopTransactions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "StopTransactions_id_seq" OWNED BY public."StopTransactions".id;


--
-- Name: Subscriptions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Subscriptions" (
    id integer NOT NULL,
    "ocppConnectionName" character varying(255),
    "onConnect" boolean DEFAULT false,
    "onClose" boolean DEFAULT false,
    "onMessage" boolean DEFAULT false,
    "sentMessage" boolean DEFAULT false,
    "messageRegexFilter" character varying(255),
    url character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL
);


--
-- Name: Subscriptions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "Subscriptions_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: Subscriptions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "Subscriptions_id_seq" OWNED BY public."Subscriptions".id;


--
-- Name: SupportCategories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "SupportCategories" (
    id uuid NOT NULL,
    name character varying(255) NOT NULL,
    code character varying(255) NOT NULL,
    description text,
    "order" integer DEFAULT 1 NOT NULL,
    status character varying(255) DEFAULT 'Active'::character varying NOT NULL,
    "createdAt" timestamp with time zone DEFAULT '2026-07-16 11:17:18.39+00'::timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT '2026-07-16 11:17:18.39+00'::timestamp with time zone NOT NULL
);


--
-- Name: SupportTickets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "SupportTickets" (
    id character varying(255) NOT NULL,
    "userId" character varying(255),
    subject text,
    category character varying(255),
    "subCategory" character varying(255),
    "stationId" character varying(255),
    "chargerId" character varying(255),
    "transactionId" character varying(255),
    description text,
    attachment text,
    "contactEmail" character varying(255),
    "contactPhone" character varying(255),
    status character varying(255) DEFAULT 'open'::character varying,
    priority character varying(255) DEFAULT 'medium'::character varying,
    "assignedTo" character varying(255),
    messages jsonb DEFAULT '[]'::jsonb,
    "tenantId" character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "adminId" character varying(255)
);


--
-- Name: Tariffs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Tariffs" (
    id integer NOT NULL,
    currency character(3) NOT NULL,
    "pricePerKwh" numeric NOT NULL,
    "pricePerMin" numeric,
    "pricePerSession" numeric,
    "authorizationAmount" numeric,
    "paymentFee" numeric,
    "taxRate" numeric,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL,
    "tariffAltText" character varying(255),
    "tariffId" character varying(255),
    "validFrom" timestamp with time zone,
    description jsonb,
    energy jsonb,
    "chargingTime" jsonb,
    "idleTime" jsonb,
    "fixedFee" jsonb,
    "reservationTime" jsonb,
    "reservationFixed" jsonb,
    "minCost" jsonb,
    "maxCost" jsonb,
    "deletedAt" timestamp with time zone
);


--
-- Name: Tariffs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "Tariffs_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: Tariffs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "Tariffs_id_seq" OWNED BY public."Tariffs".id;


--
-- Name: TechnicianFaults; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "TechnicianFaults" (
    id character varying(255) NOT NULL,
    "chargerId" character varying(255) NOT NULL,
    "stationId" integer NOT NULL,
    "technicianId" character varying(255),
    "errorCode" character varying(255) NOT NULL,
    priority character varying(255) NOT NULL,
    status character varying(255) DEFAULT 'Open'::character varying NOT NULL,
    "reportedAt" timestamp with time zone NOT NULL,
    description text NOT NULL,
    "escalationReason" character varying(255),
    "escalationComments" text,
    "createdAt" timestamp with time zone DEFAULT '2026-07-16 10:31:10.854+00'::timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT '2026-07-16 10:31:10.854+00'::timestamp with time zone NOT NULL
);


--
-- Name: TechnicianInspectionChecklists; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "TechnicianInspectionChecklists" (
    id integer NOT NULL,
    "faultId" character varying(255) NOT NULL,
    "technicianId" character varying(255) NOT NULL,
    items jsonb NOT NULL,
    "technicianRemarks" text,
    photos jsonb DEFAULT '"[]"'::jsonb NOT NULL,
    "completedAt" timestamp with time zone NOT NULL,
    "createdAt" timestamp with time zone DEFAULT '2026-07-16 10:31:10.854+00'::timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT '2026-07-16 10:31:10.854+00'::timestamp with time zone NOT NULL
);


--
-- Name: TechnicianInspectionChecklists_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "TechnicianInspectionChecklists_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: TechnicianInspectionChecklists_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "TechnicianInspectionChecklists_id_seq" OWNED BY public."TechnicianInspectionChecklists".id;


--
-- Name: TechnicianInventoryParts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "TechnicianInventoryParts" (
    id integer NOT NULL,
    "partName" character varying(255) NOT NULL,
    quantity integer DEFAULT 0 NOT NULL,
    location character varying(255) NOT NULL,
    "minStock" integer DEFAULT 0 NOT NULL,
    "createdAt" timestamp with time zone DEFAULT '2026-07-16 10:31:10.854+00'::timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT '2026-07-16 10:31:10.854+00'::timestamp with time zone NOT NULL
);


--
-- Name: TechnicianInventoryParts_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "TechnicianInventoryParts_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: TechnicianInventoryParts_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "TechnicianInventoryParts_id_seq" OWNED BY public."TechnicianInventoryParts".id;


--
-- Name: TechnicianInventoryRequests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "TechnicianInventoryRequests" (
    id integer NOT NULL,
    "partName" character varying(255) NOT NULL,
    quantity integer NOT NULL,
    priority character varying(255) NOT NULL,
    reason text NOT NULL,
    "technicianId" character varying(255) NOT NULL,
    status character varying(255) DEFAULT 'Pending'::character varying NOT NULL,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL
);


--
-- Name: TechnicianInventoryRequests_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "TechnicianInventoryRequests_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: TechnicianInventoryRequests_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "TechnicianInventoryRequests_id_seq" OWNED BY public."TechnicianInventoryRequests".id;


--
-- Name: TechnicianInventoryUsages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "TechnicianInventoryUsages" (
    id integer NOT NULL,
    "partName" character varying(255) NOT NULL,
    "quantityUsed" integer NOT NULL,
    "ticketId" character varying(255) NOT NULL,
    notes text,
    "technicianId" character varying(255) NOT NULL,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL
);


--
-- Name: TechnicianInventoryUsages_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "TechnicianInventoryUsages_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: TechnicianInventoryUsages_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "TechnicianInventoryUsages_id_seq" OWNED BY public."TechnicianInventoryUsages".id;


--
-- Name: TechnicianServiceReports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "TechnicianServiceReports" (
    id character varying(255) NOT NULL,
    "faultId" character varying(255),
    "stationId" integer NOT NULL,
    "chargerId" character varying(255) NOT NULL,
    issue text NOT NULL,
    resolution text NOT NULL,
    "partsReplaced" character varying(255) NOT NULL,
    notes text,
    "beforePhotos" jsonb DEFAULT '"[]"'::jsonb NOT NULL,
    "afterPhotos" jsonb DEFAULT '"[]"'::jsonb NOT NULL,
    "responseTime" character varying(255) NOT NULL,
    "repairTime" character varying(255) NOT NULL,
    downtime character varying(255) NOT NULL,
    "slaStatus" character varying(255) NOT NULL,
    "jobRating" integer,
    "customerFeedback" text,
    timeline jsonb DEFAULT '"[]"'::jsonb NOT NULL,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL
);


--
-- Name: TenantPartners; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "TenantPartners" (
    id integer NOT NULL,
    "partyId" character varying(255) NOT NULL,
    "countryCode" character varying(255) NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL,
    "partnerProfileOCPI" jsonb,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL
);


--
-- Name: TenantPartners_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "TenantPartners_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: TenantPartners_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "TenantPartners_id_seq" OWNED BY public."TenantPartners".id;


--
-- Name: Tenants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Tenants" (
    id integer NOT NULL,
    name character varying(255) NOT NULL,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "partyId" character varying(255),
    "countryCode" character varying(255),
    url character varying(255),
    "serverProfileOCPI" jsonb,
    "isUserTenant" boolean DEFAULT false NOT NULL,
    "maxChargingStations" integer,
    "commissionRate" double precision DEFAULT '10'::double precision,
    "ownerShareRate" double precision DEFAULT 20,
    "superAdminCommissionRate" double precision DEFAULT 10,
    "adminCommissionRate" double precision DEFAULT 5,
    "gatewayCommissionRate" double precision DEFAULT 2,
    "commissionGstRate" double precision DEFAULT 18,
    "sessionFee" double precision DEFAULT 20.0,
    "sessionFeeType" character varying(20) DEFAULT 'fixed'::character varying,
    "convenienceFee" double precision DEFAULT 15.0,
    "convenienceFeeType" character varying(20) DEFAULT 'fixed'::character varying,
    "sessionFeeBeneficiary" character varying(50) DEFAULT 'superadmin'::character varying,
    "convenienceFeeBeneficiary" character varying(50) DEFAULT 'superadmin'::character varying,
    "defaultCmsCommissionRate" double precision DEFAULT 5.00,
    "superAdminCommissionType" character varying(20) DEFAULT 'PERCENTAGE'::character varying,
    "superAdminPerKwhRate" double precision DEFAULT 0.00,
    "adminCommissionType" character varying(20) DEFAULT 'PERCENTAGE'::character varying,
    "adminPerKwhRate" double precision DEFAULT 0.00,
    "payoutGatewayFee" double precision DEFAULT 5,
    "payoutGatewayFeeType" character varying(20) DEFAULT 'fixed'::character varying,
    "payoutGatewayGstRate" double precision DEFAULT 18
);


--
-- Name: COLUMN "Tenants"."isUserTenant"; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public."Tenants"."isUserTenant" IS 'Indicates if this tenant is a user tenant';


--
-- Name: COLUMN "Tenants"."maxChargingStations"; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public."Tenants"."maxChargingStations" IS 'Maximum number of charging stations allowed for this tenant';


--
-- Name: Tenants_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "Tenants_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: Tenants_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "Tenants_id_seq" OWNED BY public."Tenants".id;


--
-- Name: TransactionEvents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "TransactionEvents" (
    id integer NOT NULL,
    "ocppConnectionName" character varying(255),
    "eventType" character varying(255),
    "timestamp" timestamp with time zone,
    "triggerReason" character varying(255),
    "seqNo" integer,
    offline boolean DEFAULT false,
    "numberOfPhasesUsed" integer,
    "cableMaxCurrent" numeric,
    "reservationId" integer,
    "transactionInfo" json,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "transactionDatabaseId" integer,
    "evseId" integer,
    "tenantId" integer DEFAULT 1 NOT NULL,
    "idTokenValue" character varying(255),
    "idTokenType" character varying(255)
);


--
-- Name: TransactionEvents_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "TransactionEvents_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: TransactionEvents_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "TransactionEvents_id_seq" OWNED BY public."TransactionEvents".id;


--
-- Name: Transactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Transactions" (
    id integer NOT NULL,
    "ocppConnectionName" character varying(255),
    "transactionId" character varying(255),
    "isActive" boolean,
    "chargingState" character varying(255),
    "timeSpentCharging" bigint,
    "totalKwh" numeric,
    "stoppedReason" character varying(255),
    "remoteStartId" integer,
    "totalCost" numeric,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL,
    "locationId" integer,
    "evseId" integer,
    "connectorId" integer,
    "authorizationId" integer,
    "tariffId" integer,
    "startTime" timestamp with time zone,
    "endTime" timestamp with time zone,
    "customData" jsonb,
    "meterStart" numeric,
    "stationId" integer,
    "transactionLimit" jsonb
);


--
-- Name: Transactions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "Transactions_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: Transactions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "Transactions_id_seq" OWNED BY public."Transactions".id;


--
-- Name: Users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Users" (
    id character varying(255) NOT NULL,
    name character varying(255),
    email character varying(255),
    mobile character varying(255),
    password character varying(255),
    role character varying(255),
    avatar text,
    status character varying(255),
    "walletBalance" numeric DEFAULT 0,
    city character varying(255),
    state character varying(255),
    "businessName" character varying(255),
    vehicles integer,
    "tenantId" integer,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    otp character varying(255),
    "otpExpiresAt" timestamp with time zone,
    mpin character varying(255),
    "biometricEnabled" boolean DEFAULT false,
    address character varying(255),
    "accountType" character varying(255),
    "countryCode" character varying(255),
    "referralCode" character varying(255),
    latitude double precision,
    longitude double precision,
    "fcmToken" character varying(255),
    "permissionsMatrix" jsonb,
    company character varying(255),
    gstin character varying(255),
    pan character varying(255),
    "accountHolder" character varying(255),
    "bankName" character varying(255),
    "accountNumber" character varying(255),
    ifsc character varying(255),
    "bookingEvents" boolean DEFAULT true,
    "chargingEvents" boolean DEFAULT true,
    "settlementUpdates" boolean DEFAULT true,
    "chargerFaults" boolean DEFAULT true,
    "customerReviews" boolean DEFAULT true,
    "lastLogin" timestamp with time zone,
    "passwordUpdatedAt" timestamp with time zone,
    "altPhone" character varying(255),
    "is2FAEnabled" boolean DEFAULT false,
    "loginAlerts" boolean DEFAULT true,
    "sessionTimeout" integer DEFAULT 1440,
    "currentSessionId" character varying(255),
    "createdBy" character varying(255),
    "assignedAdminId" character varying(255),
    "panCard" text,
    "aadhaarCard" text,
    "addressProof" text,
    photo text,
    "identityProof" text,
    "gstCertificate" text,
    "incorporationCertificate" text,
    "tradeLicense" text,
    "cancelledCheque" text,
    "businessType" character varying(255),
    "cinNumber" character varying(255),
    "industryType" character varying(255),
    pincode character varying(255),
    "accountName" character varying(255),
    "branchName" character varying(255),
    "micrCode" character varying(255),
    "upiId" character varying(255),
    contacts jsonb,
    "agreementAccepted" boolean DEFAULT false,
    "adminId" character varying(255),
    "parentAdminId" character varying(255),
    designation character varying(255),
    department character varying(255),
    language character varying(255),
    "timeZone" character varying(255),
    "userId" character varying(255),
    "stationId" character varying(255),
    "contactPersons" jsonb,
    "isMobileVerified" boolean DEFAULT false,
    "isEmailVerified" boolean DEFAULT false,
    "defaultRentBasis" character varying(50) DEFAULT 'FIXED_MONTHLY'::character varying,
    "defaultRentAmount" double precision DEFAULT 0.00,
    "defaultRentCollectionRole" character varying(50) DEFAULT 'JAKHAR_COLLECTS'::character varying,
    phone character varying(50),
    remarks text
);


--
-- Name: VariableAttributes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "VariableAttributes" (
    id integer NOT NULL,
    "ocppConnectionName" character varying(255) NOT NULL,
    type character varying(255) DEFAULT 'Actual'::character varying,
    "dataType" character varying(255) DEFAULT 'string'::character varying,
    value character varying(4000),
    mutability character varying(255) DEFAULT 'ReadWrite'::character varying,
    persistent boolean DEFAULT false,
    constant boolean DEFAULT false,
    "generatedAt" timestamp with time zone,
    "variableId" integer,
    "componentId" integer,
    "evseDatabaseId" integer,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "bootConfigId" character varying(255),
    "tenantId" integer DEFAULT 1 NOT NULL,
    "stationId" integer
);


--
-- Name: VariableAttributes_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "VariableAttributes_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: VariableAttributes_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "VariableAttributes_id_seq" OWNED BY public."VariableAttributes".id;


--
-- Name: VariableCharacteristics; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "VariableCharacteristics" (
    id integer NOT NULL,
    unit character varying(255),
    "dataType" character varying(255),
    "minLimit" numeric,
    "maxLimit" numeric,
    "valuesList" character varying(4000),
    "supportsMonitoring" boolean,
    "variableId" integer,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL
);


--
-- Name: VariableCharacteristics_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "VariableCharacteristics_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: VariableCharacteristics_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "VariableCharacteristics_id_seq" OWNED BY public."VariableCharacteristics".id;


--
-- Name: VariableMonitoringStatuses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "VariableMonitoringStatuses" (
    id integer NOT NULL,
    status character varying(255),
    "statusInfo" json,
    "variableMonitoringId" integer,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL
);


--
-- Name: VariableMonitoringStatuses_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "VariableMonitoringStatuses_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: VariableMonitoringStatuses_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "VariableMonitoringStatuses_id_seq" OWNED BY public."VariableMonitoringStatuses".id;


--
-- Name: VariableMonitorings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "VariableMonitorings" (
    "databaseId" integer NOT NULL,
    "ocppConnectionName" character varying(255),
    id integer,
    transaction boolean,
    value integer,
    type character varying(255),
    severity integer,
    "variableId" integer,
    "componentId" integer,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL,
    "eventNotificationType" character varying(255),
    "stationId" integer
);


--
-- Name: VariableMonitorings_databaseId_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "VariableMonitorings_databaseId_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: VariableMonitorings_databaseId_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "VariableMonitorings_databaseId_seq" OWNED BY public."VariableMonitorings"."databaseId";


--
-- Name: VariableStatuses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "VariableStatuses" (
    id integer NOT NULL,
    value character varying(4000),
    status character varying(255),
    "statusInfo" json,
    "variableAttributeId" integer,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL
);


--
-- Name: VariableStatuses_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "VariableStatuses_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: VariableStatuses_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "VariableStatuses_id_seq" OWNED BY public."VariableStatuses".id;


--
-- Name: Variables; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Variables" (
    id integer NOT NULL,
    name character varying(255),
    instance character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "tenantId" integer DEFAULT 1 NOT NULL
);


--
-- Name: Variables_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE IF NOT EXISTS "Variables_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: Variables_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "Variables_id_seq" OWNED BY public."Variables".id;


--
-- Name: VehicleBrands; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "VehicleBrands" (
    id uuid NOT NULL,
    name character varying(255) NOT NULL,
    logo text,
    "evFocus" character varying(255) DEFAULT 'EV Only'::character varying NOT NULL,
    status character varying(255) DEFAULT 'Active'::character varying NOT NULL,
    "createdAt" timestamp with time zone DEFAULT '2026-07-16 11:17:18.08+00'::timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT '2026-07-16 11:17:18.08+00'::timestamp with time zone NOT NULL
);


--
-- Name: VehicleModels; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "VehicleModels" (
    id uuid NOT NULL,
    "brandId" uuid NOT NULL,
    name character varying(255) NOT NULL,
    "vehicleType" character varying(255) NOT NULL,
    "evFocus" character varying(255) DEFAULT 'EV Only'::character varying NOT NULL,
    status character varying(255) DEFAULT 'Active'::character varying NOT NULL,
    description text,
    "createdAt" timestamp with time zone DEFAULT '2026-07-16 11:17:18.08+00'::timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT '2026-07-16 11:17:18.08+00'::timestamp with time zone NOT NULL
);


--
-- Name: Vehicles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "Vehicles" (
    id character varying(255) NOT NULL,
    "userId" character varying(255),
    "ownerName" character varying(255),
    "vehicleNumber" character varying(255),
    brand character varying(255),
    "vehicleType" character varying(255),
    model character varying(255),
    "chargingType" character varying(255),
    "batteryCapacity" character varying(255),
    range double precision DEFAULT '0'::double precision,
    image text,
    description character varying(255),
    status character varying(255) DEFAULT 'Active'::character varying,
    "tenantId" character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL
);


--
-- Name: WalletTopUps; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "WalletTopUps" (
    id character varying(255) NOT NULL,
    "userId" character varying(255),
    amount double precision,
    status character varying(255) DEFAULT 'processing'::character varying,
    "paymentMethod" character varying(255),
    "paymentMethodId" character varying(255),
    "paymentMethodLabel" character varying(255),
    "upiId" character varying(255),
    "gatewayRef" character varying(255),
    "failureReason" character varying(255),
    "walletTransactionId" character varying(255),
    "completedAt" timestamp with time zone,
    "tenantId" character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    "paymentGateway" character varying(255) DEFAULT NULL::character varying
);


--
-- Name: COLUMN "WalletTopUps"."paymentGateway"; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public."WalletTopUps"."paymentGateway" IS 'Payment gateway provider: payu | mock | null (legacy)';


--
-- Name: WalletTransactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "WalletTransactions" (
    id character varying(255) NOT NULL,
    "userId" character varying(255),
    type character varying(255),
    amount double precision,
    description character varying(255),
    reference character varying(255),
    "tenantId" character varying(255),
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL,
    status character varying(255) DEFAULT 'Success'::character varying,
    title character varying(255),
    category character varying(255) DEFAULT 'topup'::character varying,
    "paymentMode" character varying(255)
);


--
-- Name: WebsiteBlogs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "WebsiteBlogs" (
    id uuid NOT NULL,
    title character varying(255),
    slug character varying(255),
    content text,
    categories json,
    faqs json,
    status character varying(255),
    "publishDate" character varying(255),
    "cardImage" text,
    "bannerImage" text,
    "featureImage" text,
    "metaTitle" character varying(255),
    "metaDescription" text,
    canonical character varying(255),
    type character varying(255),
    "structuredData" text,
    "faqSchema" text,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL
);


--
-- Name: WebsiteContactInfo; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "WebsiteContactInfo" (
    id character varying(255) NOT NULL,
    phone character varying(255),
    email character varying(255),
    location character varying(255),
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
    "termsConditions" json,
    "privacyPolicy" json,
    "refundPolicy" json
);


--
-- Name: WebsiteQueries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS "WebsiteQueries" (
    id uuid NOT NULL,
    name character varying(255) NOT NULL,
    email character varying(255) NOT NULL,
    subject character varying(255) NOT NULL,
    message text NOT NULL,
    status character varying(255) DEFAULT 'open'::character varying NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
    phone character varying(50)
);


--
-- Name: orphaned_telemetry; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE IF NOT EXISTS orphaned_telemetry (
    id uuid NOT NULL,
    "stationId" character varying(255) NOT NULL,
    "connectorId" integer,
    "reportedTransactionId" character varying(255),
    reason character varying(255) NOT NULL,
    "rawPayload" jsonb,
    "createdAt" timestamp with time zone NOT NULL,
    "updatedAt" timestamp with time zone NOT NULL
);


--
-- Name: ActivityLogs id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ActivityLogs" ALTER COLUMN id SET DEFAULT nextval('"ActivityLogs_id_seq"'::regclass);


--
-- Name: Authorizations id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Authorizations" ALTER COLUMN id SET DEFAULT nextval('"Authorizations_id_seq"'::regclass);


--
-- Name: Certificates id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Certificates" ALTER COLUMN id SET DEFAULT nextval('"Certificates_id_seq"'::regclass);


--
-- Name: ChangeConfigurations id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChangeConfigurations" ALTER COLUMN id SET DEFAULT nextval('"ChangeConfigurations_id_seq"'::regclass);


--
-- Name: ChargingNeeds id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingNeeds" ALTER COLUMN id SET DEFAULT nextval('"ChargingNeeds_id_seq"'::regclass);


--
-- Name: ChargingProfiles databaseId; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingProfiles" ALTER COLUMN "databaseId" SET DEFAULT nextval('"ChargingProfiles_databaseId_seq"'::regclass);


--
-- Name: ChargingSchedules databaseId; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingSchedules" ALTER COLUMN "databaseId" SET DEFAULT nextval('"ChargingSchedules_databaseId_seq"'::regclass);


--
-- Name: ChargingStationSecurityInfos id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingStationSecurityInfos" ALTER COLUMN id SET DEFAULT nextval('"ChargingStationSecurityInfos_id_seq"'::regclass);


--
-- Name: ChargingStationSequences id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingStationSequences" ALTER COLUMN id SET DEFAULT nextval('"ChargingStationSequences_id_seq"'::regclass);


--
-- Name: Components id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Components" ALTER COLUMN id SET DEFAULT nextval('"Components_id_seq"'::regclass);


--
-- Name: CompositeSchedules id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "CompositeSchedules" ALTER COLUMN id SET DEFAULT nextval('"CompositeSchedules_id_seq"'::regclass);


--
-- Name: Connectors id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Connectors" ALTER COLUMN id SET DEFAULT nextval('"Connectors_id_seq"'::regclass);


--
-- Name: DeleteCertificateAttempts id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "DeleteCertificateAttempts" ALTER COLUMN id SET DEFAULT nextval('"DeleteCertificateAttempts_id_seq"'::regclass);


--
-- Name: EventData id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "EventData" ALTER COLUMN id SET DEFAULT nextval('"EventData_id_seq"'::regclass);


--
-- Name: EvseTypes databaseId; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "EvseTypes" ALTER COLUMN "databaseId" SET DEFAULT nextval('"EvseTypes_databaseId_seq"'::regclass);


--
-- Name: Evses id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Evses" ALTER COLUMN id SET DEFAULT nextval('"Evses_id_seq"'::regclass);


--
-- Name: InstallCertificateAttempts id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "InstallCertificateAttempts" ALTER COLUMN id SET DEFAULT nextval('"InstallCertificateAttempts_id_seq"'::regclass);


--
-- Name: InstalledCertificates id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "InstalledCertificates" ALTER COLUMN id SET DEFAULT nextval('"InstalledCertificates_id_seq"'::regclass);


--
-- Name: LatestStatusNotifications id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "LatestStatusNotifications" ALTER COLUMN id SET DEFAULT nextval('"LatestStatusNotifications_id_seq"'::regclass);


--
-- Name: LocalListAuthorizations id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "LocalListAuthorizations" ALTER COLUMN id SET DEFAULT nextval('"LocalListAuthorizations_id_seq"'::regclass);


--
-- Name: LocalListVersions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "LocalListVersions" ALTER COLUMN id SET DEFAULT nextval('"LocalListVersions_id_seq"'::regclass);


--
-- Name: Locations id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Locations" ALTER COLUMN id SET DEFAULT nextval('"Locations_id_seq"'::regclass);


--
-- Name: MessageInfos databaseId; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "MessageInfos" ALTER COLUMN "databaseId" SET DEFAULT nextval('"MessageInfos_databaseId_seq"'::regclass);


--
-- Name: MeterValues id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "MeterValues" ALTER COLUMN id SET DEFAULT nextval('"MeterValues_id_seq"'::regclass);


--
-- Name: OCPPMessages id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "OCPPMessages" ALTER COLUMN id SET DEFAULT nextval('"OCPPMessages_id_seq"'::regclass);


--
-- Name: Reservations databaseId; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Reservations" ALTER COLUMN "databaseId" SET DEFAULT nextval('"Reservations_databaseId_seq"'::regclass);


--
-- Name: SalesTariffs databaseId; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "SalesTariffs" ALTER COLUMN "databaseId" SET DEFAULT nextval('"SalesTariffs_databaseId_seq"'::regclass);


--
-- Name: SecurityEvents id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "SecurityEvents" ALTER COLUMN id SET DEFAULT nextval('"SecurityEvents_id_seq"'::regclass);


--
-- Name: SendLocalLists id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "SendLocalLists" ALTER COLUMN id SET DEFAULT nextval('"SendLocalLists_id_seq"'::regclass);


--
-- Name: SetNetworkProfiles id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "SetNetworkProfiles" ALTER COLUMN id SET DEFAULT nextval('"SetNetworkProfiles_id_seq"'::regclass);


--
-- Name: StartTransactions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "StartTransactions" ALTER COLUMN id SET DEFAULT nextval('"StartTransactions_id_seq"'::regclass);


--
-- Name: StationOwnerChargerRequests id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "StationOwnerChargerRequests" ALTER COLUMN id SET DEFAULT nextval('"StationOwnerChargerRequests_id_seq"'::regclass);


--
-- Name: StationOwnerMaintenanceRequests id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "StationOwnerMaintenanceRequests" ALTER COLUMN id SET DEFAULT nextval('"StationOwnerMaintenanceRequests_id_seq"'::regclass);


--
-- Name: StationOwnerRequests id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "StationOwnerRequests" ALTER COLUMN id SET DEFAULT nextval('"StationOwnerRequests_id_seq"'::regclass);


--
-- Name: StatusNotifications id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "StatusNotifications" ALTER COLUMN id SET DEFAULT nextval('"StatusNotifications_id_seq"'::regclass);


--
-- Name: StopTransactions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "StopTransactions" ALTER COLUMN id SET DEFAULT nextval('"StopTransactions_id_seq"'::regclass);


--
-- Name: Subscriptions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Subscriptions" ALTER COLUMN id SET DEFAULT nextval('"Subscriptions_id_seq"'::regclass);


--
-- Name: Tariffs id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Tariffs" ALTER COLUMN id SET DEFAULT nextval('"Tariffs_id_seq"'::regclass);


--
-- Name: TechnicianInspectionChecklists id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "TechnicianInspectionChecklists" ALTER COLUMN id SET DEFAULT nextval('"TechnicianInspectionChecklists_id_seq"'::regclass);


--
-- Name: TechnicianInventoryParts id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "TechnicianInventoryParts" ALTER COLUMN id SET DEFAULT nextval('"TechnicianInventoryParts_id_seq"'::regclass);


--
-- Name: TechnicianInventoryRequests id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "TechnicianInventoryRequests" ALTER COLUMN id SET DEFAULT nextval('"TechnicianInventoryRequests_id_seq"'::regclass);


--
-- Name: TechnicianInventoryUsages id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "TechnicianInventoryUsages" ALTER COLUMN id SET DEFAULT nextval('"TechnicianInventoryUsages_id_seq"'::regclass);


--
-- Name: TenantPartners id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "TenantPartners" ALTER COLUMN id SET DEFAULT nextval('"TenantPartners_id_seq"'::regclass);


--
-- Name: Tenants id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Tenants" ALTER COLUMN id SET DEFAULT nextval('"Tenants_id_seq"'::regclass);


--
-- Name: TransactionEvents id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "TransactionEvents" ALTER COLUMN id SET DEFAULT nextval('"TransactionEvents_id_seq"'::regclass);


--
-- Name: Transactions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Transactions" ALTER COLUMN id SET DEFAULT nextval('"Transactions_id_seq"'::regclass);


--
-- Name: VariableAttributes id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableAttributes" ALTER COLUMN id SET DEFAULT nextval('"VariableAttributes_id_seq"'::regclass);


--
-- Name: VariableCharacteristics id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableCharacteristics" ALTER COLUMN id SET DEFAULT nextval('"VariableCharacteristics_id_seq"'::regclass);


--
-- Name: VariableMonitoringStatuses id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableMonitoringStatuses" ALTER COLUMN id SET DEFAULT nextval('"VariableMonitoringStatuses_id_seq"'::regclass);


--
-- Name: VariableMonitorings databaseId; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableMonitorings" ALTER COLUMN "databaseId" SET DEFAULT nextval('"VariableMonitorings_databaseId_seq"'::regclass);


--
-- Name: VariableStatuses id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableStatuses" ALTER COLUMN id SET DEFAULT nextval('"VariableStatuses_id_seq"'::regclass);


--
-- Name: Variables id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Variables" ALTER COLUMN id SET DEFAULT nextval('"Variables_id_seq"'::regclass);


--
-- Name: AccountDeleteRequests AccountDeleteRequests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "AccountDeleteRequests"
    ADD CONSTRAINT "AccountDeleteRequests_pkey" PRIMARY KEY (id);


--
-- Name: ActivityLogs ActivityLogs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ActivityLogs"
    ADD CONSTRAINT "ActivityLogs_pkey" PRIMARY KEY (id);


--
-- Name: Notifications AdminNotifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Notifications"
    ADD CONSTRAINT "AdminNotifications_pkey" PRIMARY KEY (id);


--
-- Name: AppVersionConfigs AppVersionConfigs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "AppVersionConfigs"
    ADD CONSTRAINT "AppVersionConfigs_pkey" PRIMARY KEY (id);


--
-- Name: ApprovalRequests ApprovalRequests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ApprovalRequests"
    ADD CONSTRAINT "ApprovalRequests_pkey" PRIMARY KEY (id);


--
-- Name: AsyncJobStatuses AsyncJobStatuses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "AsyncJobStatuses"
    ADD CONSTRAINT "AsyncJobStatuses_pkey" PRIMARY KEY ("jobId");


--
-- Name: AuthAuditEvents AuthAuditEvents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "AuthAuditEvents"
    ADD CONSTRAINT "AuthAuditEvents_pkey" PRIMARY KEY (id);


--
-- Name: AuthChallenges AuthChallenges_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "AuthChallenges"
    ADD CONSTRAINT "AuthChallenges_pkey" PRIMARY KEY (id);


--
-- Name: AuthIdempotencyRecords AuthIdempotencyRecords_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "AuthIdempotencyRecords"
    ADD CONSTRAINT "AuthIdempotencyRecords_pkey" PRIMARY KEY (id);


--
-- Name: AuthIdentities AuthIdentities_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "AuthIdentities"
    ADD CONSTRAINT "AuthIdentities_pkey" PRIMARY KEY (id);


--
-- Name: AuthMpinCredentials AuthMpinCredentials_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "AuthMpinCredentials"
    ADD CONSTRAINT "AuthMpinCredentials_pkey" PRIMARY KEY ("userId");


--
-- Name: AuthRefreshTokens AuthRefreshTokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "AuthRefreshTokens"
    ADD CONSTRAINT "AuthRefreshTokens_pkey" PRIMARY KEY (id);


--
-- Name: AuthSessions AuthSessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "AuthSessions"
    ADD CONSTRAINT "AuthSessions_pkey" PRIMARY KEY (id);


--
-- Name: AuthSetupTokens AuthSetupTokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "AuthSetupTokens"
    ADD CONSTRAINT "AuthSetupTokens_pkey" PRIMARY KEY (id);


--
-- Name: Authorizations Authorizations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Authorizations"
    ADD CONSTRAINT "Authorizations_pkey" PRIMARY KEY (id);


--
-- Name: Bookings Bookings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Bookings"
    ADD CONSTRAINT "Bookings_pkey" PRIMARY KEY (id);


--
-- Name: Boots Boots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Boots"
    ADD CONSTRAINT "Boots_pkey" PRIMARY KEY (id);


--
-- Name: ChargingStationNetworkProfiles CSNP_stationId_websocketServerConfigId_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingStationNetworkProfiles"
    ADD CONSTRAINT "CSNP_stationId_websocketServerConfigId_key" UNIQUE ("stationId", "websocketServerConfigId");


--
-- Name: Certificates Certificates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Certificates"
    ADD CONSTRAINT "Certificates_pkey" PRIMARY KEY (id);


--
-- Name: Certificates Certificates_serialNumber_issuerName_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Certificates"
    ADD CONSTRAINT "Certificates_serialNumber_issuerName_key" UNIQUE ("serialNumber", "issuerName");


--
-- Name: ChangeConfigurations ChangeConfigurations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChangeConfigurations"
    ADD CONSTRAINT "ChangeConfigurations_pkey" PRIMARY KEY (id);


--
-- Name: ChangeConfigurations ChangeConfigurations_stationId_tenantId_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChangeConfigurations"
    ADD CONSTRAINT "ChangeConfigurations_stationId_tenantId_key" UNIQUE ("ocppConnectionName", "tenantId", key);


--
-- Name: ChargerTypes ChargerTypes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargerTypes"
    ADD CONSTRAINT "ChargerTypes_pkey" PRIMARY KEY (id);


--
-- Name: Chargers Chargers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Chargers"
    ADD CONSTRAINT "Chargers_pkey" PRIMARY KEY (id);


--
-- Name: ChargingNeeds ChargingNeeds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingNeeds"
    ADD CONSTRAINT "ChargingNeeds_pkey" PRIMARY KEY (id);


--
-- Name: ChargingProfiles ChargingProfiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingProfiles"
    ADD CONSTRAINT "ChargingProfiles_pkey" PRIMARY KEY ("databaseId");


--
-- Name: ChargingProfiles ChargingProfiles_stationId_tenantId_id; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingProfiles"
    ADD CONSTRAINT "ChargingProfiles_stationId_tenantId_id" UNIQUE ("ocppConnectionName", "tenantId", id);


--
-- Name: ChargingSchedules ChargingSchedules_id_stationId_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingSchedules"
    ADD CONSTRAINT "ChargingSchedules_id_stationId_key" UNIQUE (id, "ocppConnectionName");


--
-- Name: ChargingSchedules ChargingSchedules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingSchedules"
    ADD CONSTRAINT "ChargingSchedules_pkey" PRIMARY KEY ("databaseId");


--
-- Name: ChargingSchedules ChargingSchedules_stationId_tenantId_id; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingSchedules"
    ADD CONSTRAINT "ChargingSchedules_stationId_tenantId_id" UNIQUE ("ocppConnectionName", "tenantId", id);


--
-- Name: ChargingStationNetworkProfiles ChargingStationNetworkProfiles_configurationSlot_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingStationNetworkProfiles"
    ADD CONSTRAINT "ChargingStationNetworkProfiles_configurationSlot_key" UNIQUE ("configurationSlot");


--
-- Name: ChargingStationSecurityInfos ChargingStationSecurityInfos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingStationSecurityInfos"
    ADD CONSTRAINT "ChargingStationSecurityInfos_pkey" PRIMARY KEY (id);


--
-- Name: ChargingStationSecurityInfos ChargingStationSecurityInfos_stationName_tenantId; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingStationSecurityInfos"
    ADD CONSTRAINT "ChargingStationSecurityInfos_stationName_tenantId" UNIQUE ("ocppConnectionName", "tenantId");


--
-- Name: ChargingStationSequences ChargingStationSequences_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingStationSequences"
    ADD CONSTRAINT "ChargingStationSequences_pkey" PRIMARY KEY (id);


--
-- Name: ChargingStations ChargingStations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingStations"
    ADD CONSTRAINT "ChargingStations_pkey" PRIMARY KEY (id);


--
-- Name: ChargingStations ChargingStations_stationName_tenantId_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingStations"
    ADD CONSTRAINT "ChargingStations_stationName_tenantId_key" UNIQUE ("ocppConnectionName", "tenantId");


--
-- Name: CommissionHistories CommissionHistories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "CommissionHistories"
    ADD CONSTRAINT "CommissionHistories_pkey" PRIMARY KEY (id);


--
-- Name: CommissionRules CommissionRules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "CommissionRules"
    ADD CONSTRAINT "CommissionRules_pkey" PRIMARY KEY (id);


--
-- Name: ComponentVariables ComponentVariables_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ComponentVariables"
    ADD CONSTRAINT "ComponentVariables_pkey" PRIMARY KEY ("componentId", "variableId");


--
-- Name: Components Components_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Components"
    ADD CONSTRAINT "Components_pkey" PRIMARY KEY (id);


--
-- Name: CompositeSchedules CompositeSchedules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "CompositeSchedules"
    ADD CONSTRAINT "CompositeSchedules_pkey" PRIMARY KEY (id);


--
-- Name: ConnectorTypes ConnectorTypes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ConnectorTypes"
    ADD CONSTRAINT "ConnectorTypes_pkey" PRIMARY KEY (id);


--
-- Name: Connectors Connectors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Connectors"
    ADD CONSTRAINT "Connectors_pkey" PRIMARY KEY (id);


--
-- Name: CrmOnboardingRequests CrmOnboardingRequests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "CrmOnboardingRequests"
    ADD CONSTRAINT "CrmOnboardingRequests_pkey" PRIMARY KEY (id);


--
-- Name: DeleteCertificateAttempts DeleteCertificateAttempts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "DeleteCertificateAttempts"
    ADD CONSTRAINT "DeleteCertificateAttempts_pkey" PRIMARY KEY (id);


--
-- Name: DocumentTypes DocumentTypes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "DocumentTypes"
    ADD CONSTRAINT "DocumentTypes_pkey" PRIMARY KEY (id);


--
-- Name: EvNotifications EvNotifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "EvNotifications"
    ADD CONSTRAINT "EvNotifications_pkey" PRIMARY KEY (id);


--
-- Name: EventData EventData_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "EventData"
    ADD CONSTRAINT "EventData_pkey" PRIMARY KEY (id);


--
-- Name: EventData EventData_stationName_tenantId_eventId; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "EventData"
    ADD CONSTRAINT "EventData_stationName_tenantId_eventId" UNIQUE ("ocppConnectionName", "tenantId", "eventId");


--
-- Name: EvseTypes EvseTypes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "EvseTypes"
    ADD CONSTRAINT "EvseTypes_pkey" PRIMARY KEY ("databaseId");


--
-- Name: Evses Evses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Evses"
    ADD CONSTRAINT "Evses_pkey" PRIMARY KEY (id);


--
-- Name: Favourites Favourites_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Favourites"
    ADD CONSTRAINT "Favourites_pkey" PRIMARY KEY (id);


--
-- Name: GovernmentEnergyRates GovernmentEnergyRates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "GovernmentEnergyRates"
    ADD CONSTRAINT "GovernmentEnergyRates_pkey" PRIMARY KEY (id);


--
-- Name: InstallCertificateAttempts InstallCertificateAttempts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "InstallCertificateAttempts"
    ADD CONSTRAINT "InstallCertificateAttempts_pkey" PRIMARY KEY (id);


--
-- Name: InstalledCertificates InstalledCertificates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "InstalledCertificates"
    ADD CONSTRAINT "InstalledCertificates_pkey" PRIMARY KEY (id);


--
-- Name: Invoices Invoices_invoiceNumber_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Invoices"
    ADD CONSTRAINT "Invoices_invoiceNumber_key" UNIQUE ("invoiceNumber");


--
-- Name: Invoices Invoices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Invoices"
    ADD CONSTRAINT "Invoices_pkey" PRIMARY KEY (id);


--
-- Name: LatestStatusNotifications LatestStatusNotifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "LatestStatusNotifications"
    ADD CONSTRAINT "LatestStatusNotifications_pkey" PRIMARY KEY (id);


--
-- Name: LocalListAuthorizations LocalListAuthorizations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "LocalListAuthorizations"
    ADD CONSTRAINT "LocalListAuthorizations_pkey" PRIMARY KEY (id);


--
-- Name: LocalListVersionAuthorizations LocalListVersionAuthorizations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "LocalListVersionAuthorizations"
    ADD CONSTRAINT "LocalListVersionAuthorizations_pkey" PRIMARY KEY ("localListVersionId", "authorizationId");


--
-- Name: LocalListVersions LocalListVersions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "LocalListVersions"
    ADD CONSTRAINT "LocalListVersions_pkey" PRIMARY KEY (id);


--
-- Name: LocalListVersions LocalListVersions_stationId_tenantId; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "LocalListVersions"
    ADD CONSTRAINT "LocalListVersions_stationId_tenantId" UNIQUE ("ocppConnectionName", "tenantId");


--
-- Name: LocationMasters LocationMasters_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "LocationMasters"
    ADD CONSTRAINT "LocationMasters_pkey" PRIMARY KEY (id);


--
-- Name: Locations Locations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Locations"
    ADD CONSTRAINT "Locations_pkey" PRIMARY KEY (id);


--
-- Name: LoginSessions LoginSessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "LoginSessions"
    ADD CONSTRAINT "LoginSessions_pkey" PRIMARY KEY (id);


--
-- Name: MessageInfos MessageInfos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "MessageInfos"
    ADD CONSTRAINT "MessageInfos_pkey" PRIMARY KEY ("databaseId");


--
-- Name: MessageInfos MessageInfos_stationId_tenantId_id; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "MessageInfos"
    ADD CONSTRAINT "MessageInfos_stationId_tenantId_id" UNIQUE ("ocppConnectionName", "tenantId", id);


--
-- Name: MeterValues MeterValues_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "MeterValues"
    ADD CONSTRAINT "MeterValues_pkey" PRIMARY KEY (id);


--
-- Name: NotificationTemplates NotificationTemplates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "NotificationTemplates"
    ADD CONSTRAINT "NotificationTemplates_pkey" PRIMARY KEY (id);


--
-- Name: OCPPMessages OCPPMessages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "OCPPMessages"
    ADD CONSTRAINT "OCPPMessages_pkey" PRIMARY KEY (id);


--
-- Name: OfferCategories OfferCategories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "OfferCategories"
    ADD CONSTRAINT "OfferCategories_pkey" PRIMARY KEY (id);


--
-- Name: Offers Offers_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Offers"
    ADD CONSTRAINT "Offers_code_key" UNIQUE (code);


--
-- Name: Offers Offers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Offers"
    ADD CONSTRAINT "Offers_pkey" PRIMARY KEY (id);


--
-- Name: OtpVerifications OtpVerifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "OtpVerifications"
    ADD CONSTRAINT "OtpVerifications_pkey" PRIMARY KEY (id);


--
-- Name: PaymentGatewayConfigs PaymentGatewayConfigs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "PaymentGatewayConfigs"
    ADD CONSTRAINT "PaymentGatewayConfigs_pkey" PRIMARY KEY (id);


--
-- Name: Payments Payments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Payments"
    ADD CONSTRAINT "Payments_pkey" PRIMARY KEY (id);


--
-- Name: Ratings Ratings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Ratings"
    ADD CONSTRAINT "Ratings_pkey" PRIMARY KEY (id);


--
-- Name: Refunds Refunds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Refunds"
    ADD CONSTRAINT "Refunds_pkey" PRIMARY KEY (id);


--
-- Name: Reservations Reservations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Reservations"
    ADD CONSTRAINT "Reservations_pkey" PRIMARY KEY ("databaseId");


--
-- Name: Reservations Reservations_stationId_tenantId_id; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Reservations"
    ADD CONSTRAINT "Reservations_stationId_tenantId_id" UNIQUE ("ocppConnectionName", "tenantId", id);


--
-- Name: RoleConfigs RoleConfigs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "RoleConfigs"
    ADD CONSTRAINT "RoleConfigs_pkey" PRIMARY KEY ("roleName");


--
-- Name: Roles Roles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Roles"
    ADD CONSTRAINT "Roles_pkey" PRIMARY KEY (id);


--
-- Name: SalesTariffs SalesTariffs_id_chargingScheduleDatabaseId_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "SalesTariffs"
    ADD CONSTRAINT "SalesTariffs_id_chargingScheduleDatabaseId_key" UNIQUE (id, "chargingScheduleDatabaseId");


--
-- Name: SalesTariffs SalesTariffs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "SalesTariffs"
    ADD CONSTRAINT "SalesTariffs_pkey" PRIMARY KEY ("databaseId");


--
-- Name: SavedCards SavedCards_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "SavedCards"
    ADD CONSTRAINT "SavedCards_pkey" PRIMARY KEY (id);


--
-- Name: SecurityEvents SecurityEvents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "SecurityEvents"
    ADD CONSTRAINT "SecurityEvents_pkey" PRIMARY KEY (id);


--
-- Name: SendLocalListAuthorizations SendLocalListAuthorizations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "SendLocalListAuthorizations"
    ADD CONSTRAINT "SendLocalListAuthorizations_pkey" PRIMARY KEY ("sendLocalListId", "authorizationId");


--
-- Name: SendLocalLists SendLocalLists_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "SendLocalLists"
    ADD CONSTRAINT "SendLocalLists_pkey" PRIMARY KEY (id);


--
-- Name: SequelizeMeta SequelizeMeta_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "SequelizeMeta"
    ADD CONSTRAINT "SequelizeMeta_pkey" PRIMARY KEY (name);


--
-- Name: ServerNetworkProfiles ServerNetworkProfiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ServerNetworkProfiles"
    ADD CONSTRAINT "ServerNetworkProfiles_pkey" PRIMARY KEY (id);


--
-- Name: SetNetworkProfiles SetNetworkProfiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "SetNetworkProfiles"
    ADD CONSTRAINT "SetNetworkProfiles_pkey" PRIMARY KEY (id);


--
-- Name: Settlements Settlements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Settlements"
    ADD CONSTRAINT "Settlements_pkey" PRIMARY KEY (id);


--
-- Name: StartTransactions StartTransactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "StartTransactions"
    ADD CONSTRAINT "StartTransactions_pkey" PRIMARY KEY (id);


--
-- Name: StartTransactions StartTransactions_transactionDatabaseId_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "StartTransactions"
    ADD CONSTRAINT "StartTransactions_transactionDatabaseId_key" UNIQUE ("transactionDatabaseId");


--
-- Name: StationExpenses StationExpenses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "StationExpenses"
    ADD CONSTRAINT "StationExpenses_pkey" PRIMARY KEY (id);


--
-- Name: StationOwnerChargerRequests StationOwnerChargerRequests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "StationOwnerChargerRequests"
    ADD CONSTRAINT "StationOwnerChargerRequests_pkey" PRIMARY KEY (id);


--
-- Name: StationOwnerDismissedNotifications StationOwnerDismissedNotifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "StationOwnerDismissedNotifications"
    ADD CONSTRAINT "StationOwnerDismissedNotifications_pkey" PRIMARY KEY ("ownerId", "notificationId");


--
-- Name: StationOwnerMaintenanceRequests StationOwnerMaintenanceRequests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "StationOwnerMaintenanceRequests"
    ADD CONSTRAINT "StationOwnerMaintenanceRequests_pkey" PRIMARY KEY (id);


--
-- Name: StationOwnerRequests StationOwnerRequests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "StationOwnerRequests"
    ADD CONSTRAINT "StationOwnerRequests_pkey" PRIMARY KEY (id);


--
-- Name: StationSettings StationSettings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "StationSettings"
    ADD CONSTRAINT "StationSettings_pkey" PRIMARY KEY (id);


--
-- Name: Stations Stations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Stations"
    ADD CONSTRAINT "Stations_pkey" PRIMARY KEY (id);


--
-- Name: StatusNotifications StatusNotifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "StatusNotifications"
    ADD CONSTRAINT "StatusNotifications_pkey" PRIMARY KEY (id);


--
-- Name: StopTransactions StopTransactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "StopTransactions"
    ADD CONSTRAINT "StopTransactions_pkey" PRIMARY KEY (id);


--
-- Name: StopTransactions StopTransactions_transactionDatabaseId_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "StopTransactions"
    ADD CONSTRAINT "StopTransactions_transactionDatabaseId_key" UNIQUE ("transactionDatabaseId");


--
-- Name: Subscriptions Subscriptions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Subscriptions"
    ADD CONSTRAINT "Subscriptions_pkey" PRIMARY KEY (id);


--
-- Name: SupportCategories SupportCategories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "SupportCategories"
    ADD CONSTRAINT "SupportCategories_pkey" PRIMARY KEY (id);


--
-- Name: SupportTickets SupportTickets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "SupportTickets"
    ADD CONSTRAINT "SupportTickets_pkey" PRIMARY KEY (id);


--
-- Name: Tariffs Tariffs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Tariffs"
    ADD CONSTRAINT "Tariffs_pkey" PRIMARY KEY (id);


--
-- Name: TechnicianFaults TechnicianFaults_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "TechnicianFaults"
    ADD CONSTRAINT "TechnicianFaults_pkey" PRIMARY KEY (id);


--
-- Name: TechnicianInspectionChecklists TechnicianInspectionChecklists_faultId_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "TechnicianInspectionChecklists"
    ADD CONSTRAINT "TechnicianInspectionChecklists_faultId_key" UNIQUE ("faultId");


--
-- Name: TechnicianInspectionChecklists TechnicianInspectionChecklists_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "TechnicianInspectionChecklists"
    ADD CONSTRAINT "TechnicianInspectionChecklists_pkey" PRIMARY KEY (id);


--
-- Name: TechnicianInventoryParts TechnicianInventoryParts_partName_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "TechnicianInventoryParts"
    ADD CONSTRAINT "TechnicianInventoryParts_partName_key" UNIQUE ("partName");


--
-- Name: TechnicianInventoryParts TechnicianInventoryParts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "TechnicianInventoryParts"
    ADD CONSTRAINT "TechnicianInventoryParts_pkey" PRIMARY KEY (id);


--
-- Name: TechnicianInventoryRequests TechnicianInventoryRequests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "TechnicianInventoryRequests"
    ADD CONSTRAINT "TechnicianInventoryRequests_pkey" PRIMARY KEY (id);


--
-- Name: TechnicianInventoryUsages TechnicianInventoryUsages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "TechnicianInventoryUsages"
    ADD CONSTRAINT "TechnicianInventoryUsages_pkey" PRIMARY KEY (id);


--
-- Name: TechnicianServiceReports TechnicianServiceReports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "TechnicianServiceReports"
    ADD CONSTRAINT "TechnicianServiceReports_pkey" PRIMARY KEY (id);


--
-- Name: TenantPartners TenantPartners_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "TenantPartners"
    ADD CONSTRAINT "TenantPartners_pkey" PRIMARY KEY (id);


--
-- Name: Tenants Tenants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Tenants"
    ADD CONSTRAINT "Tenants_pkey" PRIMARY KEY (id);


--
-- Name: TransactionEvents TransactionEvents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "TransactionEvents"
    ADD CONSTRAINT "TransactionEvents_pkey" PRIMARY KEY (id);


--
-- Name: Transactions Transactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Transactions"
    ADD CONSTRAINT "Transactions_pkey" PRIMARY KEY (id);


--
-- Name: Users Users_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Users"
    ADD CONSTRAINT "Users_email_key" UNIQUE (email);


--
-- Name: Users Users_mobile_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Users"
    ADD CONSTRAINT "Users_mobile_key" UNIQUE (mobile);


--
-- Name: Users Users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Users"
    ADD CONSTRAINT "Users_pkey" PRIMARY KEY (id);


--
-- Name: VariableAttributes VariableAttributes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableAttributes"
    ADD CONSTRAINT "VariableAttributes_pkey" PRIMARY KEY (id);


--
-- Name: VariableCharacteristics VariableCharacteristics_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableCharacteristics"
    ADD CONSTRAINT "VariableCharacteristics_pkey" PRIMARY KEY (id);


--
-- Name: VariableCharacteristics VariableCharacteristics_variableId_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableCharacteristics"
    ADD CONSTRAINT "VariableCharacteristics_variableId_key" UNIQUE ("variableId");


--
-- Name: VariableMonitoringStatuses VariableMonitoringStatuses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableMonitoringStatuses"
    ADD CONSTRAINT "VariableMonitoringStatuses_pkey" PRIMARY KEY (id);


--
-- Name: VariableMonitorings VariableMonitorings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableMonitorings"
    ADD CONSTRAINT "VariableMonitorings_pkey" PRIMARY KEY ("databaseId");


--
-- Name: VariableMonitorings VariableMonitorings_stationName_tenantId_id; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableMonitorings"
    ADD CONSTRAINT "VariableMonitorings_stationName_tenantId_id" UNIQUE ("ocppConnectionName", "tenantId", id);


--
-- Name: VariableStatuses VariableStatuses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableStatuses"
    ADD CONSTRAINT "VariableStatuses_pkey" PRIMARY KEY (id);


--
-- Name: Variables Variables_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Variables"
    ADD CONSTRAINT "Variables_pkey" PRIMARY KEY (id);


--
-- Name: VehicleBrands VehicleBrands_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VehicleBrands"
    ADD CONSTRAINT "VehicleBrands_pkey" PRIMARY KEY (id);


--
-- Name: VehicleModels VehicleModels_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VehicleModels"
    ADD CONSTRAINT "VehicleModels_pkey" PRIMARY KEY (id);


--
-- Name: Vehicles Vehicles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Vehicles"
    ADD CONSTRAINT "Vehicles_pkey" PRIMARY KEY (id);


--
-- Name: WalletTopUps WalletTopUps_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "WalletTopUps"
    ADD CONSTRAINT "WalletTopUps_pkey" PRIMARY KEY (id);


--
-- Name: WalletTransactions WalletTransactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "WalletTransactions"
    ADD CONSTRAINT "WalletTransactions_pkey" PRIMARY KEY (id);


--
-- Name: WebsiteBlogs WebsiteBlogs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "WebsiteBlogs"
    ADD CONSTRAINT "WebsiteBlogs_pkey" PRIMARY KEY (id);


--
-- Name: WebsiteContactInfo WebsiteContactInfo_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "WebsiteContactInfo"
    ADD CONSTRAINT "WebsiteContactInfo_pkey" PRIMARY KEY (id);


--
-- Name: WebsiteQueries WebsiteQueries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "WebsiteQueries"
    ADD CONSTRAINT "WebsiteQueries_pkey" PRIMARY KEY (id);


--
-- Name: Components components_tenantId_name_instance; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Components"
    ADD CONSTRAINT "components_tenantId_name_instance" UNIQUE ("tenantId", name, instance);


--
-- Name: EvseTypes evse_types_tenantId_id_connectorId; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "EvseTypes"
    ADD CONSTRAINT "evse_types_tenantId_id_connectorId" UNIQUE ("tenantId", id, "connectorId");


--
-- Name: orphaned_telemetry orphaned_telemetry_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY orphaned_telemetry
    ADD CONSTRAINT orphaned_telemetry_pkey PRIMARY KEY (id);


--
-- Name: ChargingStationNetworkProfiles stationId_configurationSlot; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingStationNetworkProfiles"
    ADD CONSTRAINT "stationId_configurationSlot" UNIQUE ("stationId", "configurationSlot");


--
-- Name: Connectors stationId_connectorId; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Connectors"
    ADD CONSTRAINT "stationId_connectorId" UNIQUE ("stationId", "connectorId");


--
-- Name: Evses stationId_evseTypeId; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Evses"
    ADD CONSTRAINT "stationId_evseTypeId" UNIQUE ("stationId", "evseTypeId");


--
-- Name: Transactions stationId_transactionId; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Transactions"
    ADD CONSTRAINT "stationId_transactionId" UNIQUE ("stationId", "transactionId");


--
-- Name: ChargingStationSequences stationId_type; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingStationSequences"
    ADD CONSTRAINT "stationId_type" UNIQUE ("stationId", type);


--
-- Name: VariableAttributes stationId_type_variableId_componentId; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableAttributes"
    ADD CONSTRAINT "stationId_type_variableId_componentId" UNIQUE ("stationId", type, "variableId", "componentId");


--
-- Name: Tariffs tariffId_tenantId; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Tariffs"
    ADD CONSTRAINT "tariffId_tenantId" UNIQUE ("tariffId", "tenantId");


--
-- Name: Certificates tenantId_certificateFileHash; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Certificates"
    ADD CONSTRAINT "tenantId_certificateFileHash" UNIQUE ("tenantId", "certificateFileHash");


--
-- Name: Certificates tenantId_serialNumber_issuerName; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Certificates"
    ADD CONSTRAINT "tenantId_serialNumber_issuerName" UNIQUE ("tenantId", "serialNumber", "issuerName");


--
-- Name: Variables variables_tenantId_name_instance; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Variables"
    ADD CONSTRAINT "variables_tenantId_name_instance" UNIQUE ("tenantId", name, instance);


--
-- Name: AuthAuditEvents_user_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX IF NOT EXISTS "AuthAuditEvents_user_created_idx" ON "AuthAuditEvents" USING btree ("userId", "createdAt" DESC);


--
-- Name: AuthChallenges_dest_purpose_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX IF NOT EXISTS "AuthChallenges_dest_purpose_created_idx" ON "AuthChallenges" USING btree ("destinationNormalized", purpose, "createdAt" DESC);


--
-- Name: AuthChallenges_expiresAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX IF NOT EXISTS "AuthChallenges_expiresAt_idx" ON "AuthChallenges" USING btree ("expiresAt");


--
-- Name: AuthChallenges_userId_purpose_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX IF NOT EXISTS "AuthChallenges_userId_purpose_idx" ON "AuthChallenges" USING btree ("userId", purpose);


--
-- Name: AuthIdempotencyRecords_expiresAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX IF NOT EXISTS "AuthIdempotencyRecords_expiresAt_idx" ON "AuthIdempotencyRecords" USING btree ("expiresAt");


--
-- Name: AuthIdempotencyRecords_scope_key_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX IF NOT EXISTS "AuthIdempotencyRecords_scope_key_uq" ON "AuthIdempotencyRecords" USING btree (scope, "keyHash");


--
-- Name: AuthIdentities_type_value_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX IF NOT EXISTS "AuthIdentities_type_value_uq" ON "AuthIdentities" USING btree (type, "valueNormalized");


--
-- Name: AuthIdentities_userId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX IF NOT EXISTS "AuthIdentities_userId_idx" ON "AuthIdentities" USING btree ("userId");


--
-- Name: AuthRefreshTokens_sessionId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX IF NOT EXISTS "AuthRefreshTokens_sessionId_idx" ON "AuthRefreshTokens" USING btree ("sessionId");


--
-- Name: AuthRefreshTokens_tokenHash_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX IF NOT EXISTS "AuthRefreshTokens_tokenHash_uq" ON "AuthRefreshTokens" USING btree ("tokenHash");


--
-- Name: AuthSessions_one_active_per_user_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX IF NOT EXISTS "AuthSessions_one_active_per_user_uq" ON "AuthSessions" USING btree ("userId") WHERE ("revokedAt" IS NULL);


--
-- Name: AuthSetupTokens_tokenHash_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX IF NOT EXISTS "AuthSetupTokens_tokenHash_uq" ON "AuthSetupTokens" USING btree ("tokenHash");


--
-- Name: AuthSetupTokens_userId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX IF NOT EXISTS "AuthSetupTokens_userId_idx" ON "AuthSetupTokens" USING btree ("userId");


--
-- Name: components_tenantId_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX IF NOT EXISTS "components_tenantId_name" ON "Components" USING btree ("tenantId", name) WHERE (instance IS NULL);


--
-- Name: ev_notifications_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX IF NOT EXISTS ev_notifications_user_id ON "EvNotifications" USING btree ("userId");


--
-- Name: ev_notifications_user_id_is_read; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX IF NOT EXISTS ev_notifications_user_id_is_read ON "EvNotifications" USING btree ("userId", "isRead");


--
-- Name: event_data_station_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX IF NOT EXISTS event_data_station_id ON "EventData" USING btree ("ocppConnectionName");


--
-- Name: evse_types_tenantId_id; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX IF NOT EXISTS "evse_types_tenantId_id" ON "EvseTypes" USING btree ("tenantId", id) WHERE ("connectorId" IS NULL);


--
-- Name: idToken_type; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX IF NOT EXISTS "idToken_type" ON "Authorizations" USING btree ("tenantId", "idToken", "idTokenType");


--
-- Name: idx_bookings_linked_tx_db_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX IF NOT EXISTS idx_bookings_linked_tx_db_id ON "Bookings" USING btree ("linkedTxDbId") WHERE ("linkedTxDbId" IS NOT NULL);


--
-- Name: idx_bookings_snapshot_admin_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX IF NOT EXISTS idx_bookings_snapshot_admin_id ON "Bookings" USING btree ("adminId") WHERE ("adminId" IS NOT NULL);


--
-- Name: idx_charging_stations_latest_ocpp_message_timestamp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX IF NOT EXISTS idx_charging_stations_latest_ocpp_message_timestamp ON "ChargingStations" USING btree ("latestOcppMessageTimestamp");


--
-- Name: idx_ocpp_messages_request_message_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX IF NOT EXISTS idx_ocpp_messages_request_message_id ON "OCPPMessages" USING btree ("requestMessageId");


--
-- Name: message_infos_station_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX IF NOT EXISTS message_infos_station_id ON "MessageInfos" USING btree ("ocppConnectionName");


--
-- Name: o_c_p_p_messages_correlation_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX IF NOT EXISTS o_c_p_p_messages_correlation_id ON "OCPPMessages" USING btree ("correlationId");


--
-- Name: o_c_p_p_messages_station_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX IF NOT EXISTS o_c_p_p_messages_station_id ON "OCPPMessages" USING btree ("ocppConnectionName");


--
-- Name: payments_one_pending_per_booking; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX IF NOT EXISTS payments_one_pending_per_booking ON "Payments" USING btree ("bookingId") WHERE ((status)::text = 'pending'::text);


--
-- Name: security_events_station_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX IF NOT EXISTS security_events_station_id ON "SecurityEvents" USING btree ("ocppConnectionName");


--
-- Name: set_network_profiles_stationPkId_correlationId; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX IF NOT EXISTS "set_network_profiles_stationPkId_correlationId" ON "SetNetworkProfiles" USING btree ("stationId", "correlationId");


--
-- Name: subscriptions_station_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX IF NOT EXISTS subscriptions_station_id ON "Subscriptions" USING btree ("ocppConnectionName");


--
-- Name: users_mobile_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX IF NOT EXISTS users_mobile_unique ON "Users" USING btree (mobile);


--
-- Name: variable_attributes_stationId; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX IF NOT EXISTS "variable_attributes_stationId" ON "VariableAttributes" USING btree ("stationId") WHERE ((type IS NULL) AND ("variableId" IS NULL) AND ("componentId" IS NULL));


--
-- Name: variable_attributes_stationId_componentId; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX IF NOT EXISTS "variable_attributes_stationId_componentId" ON "VariableAttributes" USING btree ("stationId", "componentId") WHERE ((type IS NULL) AND ("variableId" IS NULL));


--
-- Name: variable_attributes_stationId_type; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX IF NOT EXISTS "variable_attributes_stationId_type" ON "VariableAttributes" USING btree ("stationId", type) WHERE (("variableId" IS NULL) AND ("componentId" IS NULL));


--
-- Name: variable_attributes_stationId_type_componentId; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX IF NOT EXISTS "variable_attributes_stationId_type_componentId" ON "VariableAttributes" USING btree ("stationId", type, "componentId") WHERE ("variableId" IS NULL);


--
-- Name: variable_attributes_stationId_type_variableId; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX IF NOT EXISTS "variable_attributes_stationId_type_variableId" ON "VariableAttributes" USING btree ("stationId", type, "variableId") WHERE ("componentId" IS NULL);


--
-- Name: variable_attributes_stationId_variableId; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX IF NOT EXISTS "variable_attributes_stationId_variableId" ON "VariableAttributes" USING btree ("stationId", "variableId") WHERE ((type IS NULL) AND ("componentId" IS NULL));


--
-- Name: variable_attributes_stationId_variableId_componentId; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX IF NOT EXISTS "variable_attributes_stationId_variableId_componentId" ON "VariableAttributes" USING btree ("stationId", "variableId", "componentId") WHERE (type IS NULL);


--
-- Name: variable_monitorings_station_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX IF NOT EXISTS variable_monitorings_station_id ON "VariableMonitorings" USING btree ("ocppConnectionName");


--
-- Name: variables_tenantId_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX IF NOT EXISTS "variables_tenantId_name" ON "Variables" USING btree ("tenantId", name) WHERE (instance IS NULL);


--
-- Name: ChargingStationNetworkProfiles trigger_populate_chargingstationnetworkprofiles_station_id; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trigger_populate_chargingstationnetworkprofiles_station_id BEFORE INSERT OR UPDATE ON "ChargingStationNetworkProfiles" FOR EACH ROW WHEN ((new."stationId" IS NULL)) EXECUTE FUNCTION populate_station_id();


--
-- Name: ChargingStationSecurityInfos trigger_populate_chargingstationsecurityinfos_station_id; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trigger_populate_chargingstationsecurityinfos_station_id BEFORE INSERT OR UPDATE ON "ChargingStationSecurityInfos" FOR EACH ROW WHEN ((new."stationId" IS NULL)) EXECUTE FUNCTION populate_station_id();


--
-- Name: ChargingStationSequences trigger_populate_chargingstationsequences_station_id; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trigger_populate_chargingstationsequences_station_id BEFORE INSERT OR UPDATE ON "ChargingStationSequences" FOR EACH ROW WHEN ((new."stationId" IS NULL)) EXECUTE FUNCTION populate_station_id();


--
-- Name: Connectors trigger_populate_connectors_station_id; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trigger_populate_connectors_station_id BEFORE INSERT OR UPDATE ON "Connectors" FOR EACH ROW WHEN ((new."stationId" IS NULL)) EXECUTE FUNCTION populate_station_id();


--
-- Name: DeleteCertificateAttempts trigger_populate_deletecertificateattempts_station_id; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trigger_populate_deletecertificateattempts_station_id BEFORE INSERT OR UPDATE ON "DeleteCertificateAttempts" FOR EACH ROW WHEN ((new."stationId" IS NULL)) EXECUTE FUNCTION populate_station_id();


--
-- Name: EventData trigger_populate_eventdata_station_id; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trigger_populate_eventdata_station_id BEFORE INSERT OR UPDATE ON "EventData" FOR EACH ROW WHEN ((new."stationId" IS NULL)) EXECUTE FUNCTION populate_station_id();


--
-- Name: Evses trigger_populate_evses_station_id; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trigger_populate_evses_station_id BEFORE INSERT OR UPDATE ON "Evses" FOR EACH ROW WHEN ((new."stationId" IS NULL)) EXECUTE FUNCTION populate_station_id();


--
-- Name: InstallCertificateAttempts trigger_populate_installcertificateattempts_station_id; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trigger_populate_installcertificateattempts_station_id BEFORE INSERT OR UPDATE ON "InstallCertificateAttempts" FOR EACH ROW WHEN ((new."stationId" IS NULL)) EXECUTE FUNCTION populate_station_id();


--
-- Name: InstalledCertificates trigger_populate_installedcertificates_station_id; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trigger_populate_installedcertificates_station_id BEFORE INSERT OR UPDATE ON "InstalledCertificates" FOR EACH ROW WHEN ((new."stationId" IS NULL)) EXECUTE FUNCTION populate_station_id();


--
-- Name: LatestStatusNotifications trigger_populate_lateststatusnotifications_station_id; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trigger_populate_lateststatusnotifications_station_id BEFORE INSERT OR UPDATE ON "LatestStatusNotifications" FOR EACH ROW WHEN ((new."stationId" IS NULL)) EXECUTE FUNCTION populate_station_id();


--
-- Name: OCPPMessages trigger_populate_ocppmessages_station_id; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trigger_populate_ocppmessages_station_id BEFORE INSERT OR UPDATE ON "OCPPMessages" FOR EACH ROW WHEN ((new."stationId" IS NULL)) EXECUTE FUNCTION populate_station_id();


--
-- Name: SetNetworkProfiles trigger_populate_setnetworkprofiles_station_id; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trigger_populate_setnetworkprofiles_station_id BEFORE INSERT OR UPDATE ON "SetNetworkProfiles" FOR EACH ROW WHEN ((new."stationId" IS NULL)) EXECUTE FUNCTION populate_station_id();


--
-- Name: StatusNotifications trigger_populate_statusnotifications_station_id; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trigger_populate_statusnotifications_station_id BEFORE INSERT OR UPDATE ON "StatusNotifications" FOR EACH ROW WHEN ((new."stationId" IS NULL)) EXECUTE FUNCTION populate_station_id();


--
-- Name: Transactions trigger_populate_transactions_station_id; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trigger_populate_transactions_station_id BEFORE INSERT OR UPDATE ON "Transactions" FOR EACH ROW WHEN ((new."stationId" IS NULL)) EXECUTE FUNCTION populate_station_id();


--
-- Name: VariableAttributes trigger_populate_variableattributes_station_id; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trigger_populate_variableattributes_station_id BEFORE INSERT OR UPDATE ON "VariableAttributes" FOR EACH ROW WHEN ((new."stationId" IS NULL)) EXECUTE FUNCTION populate_station_id();


--
-- Name: VariableMonitorings trigger_populate_variablemonitorings_station_id; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trigger_populate_variablemonitorings_station_id BEFORE INSERT OR UPDATE ON "VariableMonitorings" FOR EACH ROW WHEN ((new."stationId" IS NULL)) EXECUTE FUNCTION populate_station_id();


--
-- Name: ApprovalRequests ApprovalRequests_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ApprovalRequests"
    ADD CONSTRAINT "ApprovalRequests_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: AsyncJobStatuses AsyncJobStatuses_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "AsyncJobStatuses"
    ADD CONSTRAINT "AsyncJobStatuses_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: AsyncJobStatuses AsyncJobStatuses_tenantPartnerId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "AsyncJobStatuses"
    ADD CONSTRAINT "AsyncJobStatuses_tenantPartnerId_fkey" FOREIGN KEY ("tenantPartnerId") REFERENCES "TenantPartners"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: AuthChallenges AuthChallenges_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "AuthChallenges"
    ADD CONSTRAINT "AuthChallenges_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Users"(id) ON DELETE CASCADE;


--
-- Name: AuthIdentities AuthIdentities_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "AuthIdentities"
    ADD CONSTRAINT "AuthIdentities_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Users"(id) ON DELETE CASCADE;


--
-- Name: AuthMpinCredentials AuthMpinCredentials_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "AuthMpinCredentials"
    ADD CONSTRAINT "AuthMpinCredentials_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Users"(id) ON DELETE CASCADE;


--
-- Name: AuthRefreshTokens AuthRefreshTokens_sessionId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "AuthRefreshTokens"
    ADD CONSTRAINT "AuthRefreshTokens_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "AuthSessions"(id) ON DELETE CASCADE;


--
-- Name: AuthSessions AuthSessions_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "AuthSessions"
    ADD CONSTRAINT "AuthSessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Users"(id) ON DELETE CASCADE;


--
-- Name: AuthSetupTokens AuthSetupTokens_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "AuthSetupTokens"
    ADD CONSTRAINT "AuthSetupTokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Users"(id) ON DELETE CASCADE;


--
-- Name: Authorizations Authorizations_groupAuthorizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Authorizations"
    ADD CONSTRAINT "Authorizations_groupAuthorizationId_fkey" FOREIGN KEY ("groupAuthorizationId") REFERENCES "Authorizations"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Authorizations Authorizations_tariffId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Authorizations"
    ADD CONSTRAINT "Authorizations_tariffId_fkey" FOREIGN KEY ("tariffId") REFERENCES "Tariffs"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Authorizations Authorizations_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Authorizations"
    ADD CONSTRAINT "Authorizations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: Authorizations Authorizations_tenantPartnerId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Authorizations"
    ADD CONSTRAINT "Authorizations_tenantPartnerId_fkey" FOREIGN KEY ("tenantPartnerId") REFERENCES "TenantPartners"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Boots Boots_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Boots"
    ADD CONSTRAINT "Boots_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: Certificates Certificates_signedBy_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Certificates"
    ADD CONSTRAINT "Certificates_signedBy_fkey" FOREIGN KEY ("signedBy") REFERENCES "Certificates"(id) ON UPDATE CASCADE;


--
-- Name: Certificates Certificates_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Certificates"
    ADD CONSTRAINT "Certificates_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: ChangeConfigurations ChangeConfigurations_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChangeConfigurations"
    ADD CONSTRAINT "ChangeConfigurations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: ChargingNeeds ChargingNeeds_evseId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingNeeds"
    ADD CONSTRAINT "ChargingNeeds_evseId_fkey" FOREIGN KEY ("evseId") REFERENCES "Evses"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: ChargingNeeds ChargingNeeds_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingNeeds"
    ADD CONSTRAINT "ChargingNeeds_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: ChargingNeeds ChargingNeeds_transactionDatabaseId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingNeeds"
    ADD CONSTRAINT "ChargingNeeds_transactionDatabaseId_fkey" FOREIGN KEY ("transactionDatabaseId") REFERENCES "Transactions"(id) ON UPDATE CASCADE;


--
-- Name: ChargingProfiles ChargingProfiles_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingProfiles"
    ADD CONSTRAINT "ChargingProfiles_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: ChargingProfiles ChargingProfiles_transactionDatabaseId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingProfiles"
    ADD CONSTRAINT "ChargingProfiles_transactionDatabaseId_fkey" FOREIGN KEY ("transactionDatabaseId") REFERENCES "Transactions"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: ChargingSchedules ChargingSchedules_chargingProfileDatabaseId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingSchedules"
    ADD CONSTRAINT "ChargingSchedules_chargingProfileDatabaseId_fkey" FOREIGN KEY ("chargingProfileDatabaseId") REFERENCES "ChargingProfiles"("databaseId") ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: ChargingSchedules ChargingSchedules_salesTariffId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingSchedules"
    ADD CONSTRAINT "ChargingSchedules_salesTariffId_fkey" FOREIGN KEY ("salesTariffId") REFERENCES "SalesTariffs"("databaseId") ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: ChargingSchedules ChargingSchedules_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingSchedules"
    ADD CONSTRAINT "ChargingSchedules_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: ChargingStationNetworkProfiles ChargingStationNetworkProfiles_setNetworkProfileId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingStationNetworkProfiles"
    ADD CONSTRAINT "ChargingStationNetworkProfiles_setNetworkProfileId_fkey" FOREIGN KEY ("setNetworkProfileId") REFERENCES "SetNetworkProfiles"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: ChargingStationNetworkProfiles ChargingStationNetworkProfiles_stationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingStationNetworkProfiles"
    ADD CONSTRAINT "ChargingStationNetworkProfiles_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "ChargingStations"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: ChargingStationNetworkProfiles ChargingStationNetworkProfiles_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingStationNetworkProfiles"
    ADD CONSTRAINT "ChargingStationNetworkProfiles_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: ChargingStationNetworkProfiles ChargingStationNetworkProfiles_websocketServerConfigId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingStationNetworkProfiles"
    ADD CONSTRAINT "ChargingStationNetworkProfiles_websocketServerConfigId_fkey" FOREIGN KEY ("websocketServerConfigId") REFERENCES "ServerNetworkProfiles"(id) ON UPDATE CASCADE;


--
-- Name: ChargingStationSecurityInfos ChargingStationSecurityInfos_stationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingStationSecurityInfos"
    ADD CONSTRAINT "ChargingStationSecurityInfos_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "ChargingStations"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: ChargingStationSecurityInfos ChargingStationSecurityInfos_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingStationSecurityInfos"
    ADD CONSTRAINT "ChargingStationSecurityInfos_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: ChargingStationSequences ChargingStationSequences_stationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingStationSequences"
    ADD CONSTRAINT "ChargingStationSequences_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "ChargingStations"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: ChargingStationSequences ChargingStationSequences_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingStationSequences"
    ADD CONSTRAINT "ChargingStationSequences_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: ChargingStations ChargingStations_locationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingStations"
    ADD CONSTRAINT "ChargingStations_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Locations"(id) ON UPDATE CASCADE;


--
-- Name: ChargingStations ChargingStations_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ChargingStations"
    ADD CONSTRAINT "ChargingStations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: ComponentVariables ComponentVariables_componentId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ComponentVariables"
    ADD CONSTRAINT "ComponentVariables_componentId_fkey" FOREIGN KEY ("componentId") REFERENCES "Components"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: ComponentVariables ComponentVariables_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ComponentVariables"
    ADD CONSTRAINT "ComponentVariables_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: ComponentVariables ComponentVariables_variableId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ComponentVariables"
    ADD CONSTRAINT "ComponentVariables_variableId_fkey" FOREIGN KEY ("variableId") REFERENCES "Variables"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Components Components_evseTypeId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Components"
    ADD CONSTRAINT "Components_evseTypeId_fkey" FOREIGN KEY ("evseDatabaseId") REFERENCES "EvseTypes"("databaseId") ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Components Components_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Components"
    ADD CONSTRAINT "Components_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: CompositeSchedules CompositeSchedules_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "CompositeSchedules"
    ADD CONSTRAINT "CompositeSchedules_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: Connectors Connectors_evseId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Connectors"
    ADD CONSTRAINT "Connectors_evseId_fkey" FOREIGN KEY ("evseId") REFERENCES "Evses"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Connectors Connectors_stationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Connectors"
    ADD CONSTRAINT "Connectors_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "ChargingStations"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Connectors Connectors_tariffId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Connectors"
    ADD CONSTRAINT "Connectors_tariffId_fkey" FOREIGN KEY ("tariffId") REFERENCES "Tariffs"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Connectors Connectors_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Connectors"
    ADD CONSTRAINT "Connectors_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: DeleteCertificateAttempts DeleteCertificateAttempts_stationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "DeleteCertificateAttempts"
    ADD CONSTRAINT "DeleteCertificateAttempts_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "ChargingStations"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: DeleteCertificateAttempts DeleteCertificateAttempts_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "DeleteCertificateAttempts"
    ADD CONSTRAINT "DeleteCertificateAttempts_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: EventData EventData_componentId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "EventData"
    ADD CONSTRAINT "EventData_componentId_fkey" FOREIGN KEY ("componentId") REFERENCES "Components"(id) ON UPDATE CASCADE;


--
-- Name: EventData EventData_stationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "EventData"
    ADD CONSTRAINT "EventData_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "ChargingStations"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: EventData EventData_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "EventData"
    ADD CONSTRAINT "EventData_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: EventData EventData_variableId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "EventData"
    ADD CONSTRAINT "EventData_variableId_fkey" FOREIGN KEY ("variableId") REFERENCES "Variables"(id) ON UPDATE CASCADE;


--
-- Name: EvseTypes EvseTypes_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "EvseTypes"
    ADD CONSTRAINT "EvseTypes_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: Evses Evses_stationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Evses"
    ADD CONSTRAINT "Evses_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "ChargingStations"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Evses Evses_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Evses"
    ADD CONSTRAINT "Evses_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: InstallCertificateAttempts InstallCertificateAttempts_certificateId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "InstallCertificateAttempts"
    ADD CONSTRAINT "InstallCertificateAttempts_certificateId_fkey" FOREIGN KEY ("certificateId") REFERENCES "Certificates"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: InstallCertificateAttempts InstallCertificateAttempts_stationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "InstallCertificateAttempts"
    ADD CONSTRAINT "InstallCertificateAttempts_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "ChargingStations"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: InstallCertificateAttempts InstallCertificateAttempts_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "InstallCertificateAttempts"
    ADD CONSTRAINT "InstallCertificateAttempts_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: InstalledCertificates InstalledCertificates_certificateId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "InstalledCertificates"
    ADD CONSTRAINT "InstalledCertificates_certificateId_fkey" FOREIGN KEY ("certificateId") REFERENCES "Certificates"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: InstalledCertificates InstalledCertificates_stationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "InstalledCertificates"
    ADD CONSTRAINT "InstalledCertificates_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "ChargingStations"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: InstalledCertificates InstalledCertificates_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "InstalledCertificates"
    ADD CONSTRAINT "InstalledCertificates_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: LatestStatusNotifications LatestStatusNotifications_stationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "LatestStatusNotifications"
    ADD CONSTRAINT "LatestStatusNotifications_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "ChargingStations"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: LatestStatusNotifications LatestStatusNotifications_statusNotificationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "LatestStatusNotifications"
    ADD CONSTRAINT "LatestStatusNotifications_statusNotificationId_fkey" FOREIGN KEY ("statusNotificationId") REFERENCES "StatusNotifications"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: LatestStatusNotifications LatestStatusNotifications_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "LatestStatusNotifications"
    ADD CONSTRAINT "LatestStatusNotifications_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: LocalListAuthorizations LocalListAuthorizations_authorizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "LocalListAuthorizations"
    ADD CONSTRAINT "LocalListAuthorizations_authorizationId_fkey" FOREIGN KEY ("authorizationId") REFERENCES "Authorizations"(id) ON UPDATE CASCADE;


--
-- Name: LocalListAuthorizations LocalListAuthorizations_groupAuthorizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "LocalListAuthorizations"
    ADD CONSTRAINT "LocalListAuthorizations_groupAuthorizationId_fkey" FOREIGN KEY ("groupAuthorizationId") REFERENCES "Authorizations"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: LocalListAuthorizations LocalListAuthorizations_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "LocalListAuthorizations"
    ADD CONSTRAINT "LocalListAuthorizations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: LocalListVersionAuthorizations LocalListVersionAuthorizations_authorizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "LocalListVersionAuthorizations"
    ADD CONSTRAINT "LocalListVersionAuthorizations_authorizationId_fkey" FOREIGN KEY ("authorizationId") REFERENCES "LocalListAuthorizations"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: LocalListVersionAuthorizations LocalListVersionAuthorizations_localListVersionId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "LocalListVersionAuthorizations"
    ADD CONSTRAINT "LocalListVersionAuthorizations_localListVersionId_fkey" FOREIGN KEY ("localListVersionId") REFERENCES "LocalListVersions"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: LocalListVersionAuthorizations LocalListVersionAuthorizations_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "LocalListVersionAuthorizations"
    ADD CONSTRAINT "LocalListVersionAuthorizations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: LocalListVersions LocalListVersions_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "LocalListVersions"
    ADD CONSTRAINT "LocalListVersions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: Locations Locations_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Locations"
    ADD CONSTRAINT "Locations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: MessageInfos MessageInfos_displayComponentId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "MessageInfos"
    ADD CONSTRAINT "MessageInfos_displayComponentId_fkey" FOREIGN KEY ("displayComponentId") REFERENCES "Components"(id) ON UPDATE CASCADE;


--
-- Name: MessageInfos MessageInfos_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "MessageInfos"
    ADD CONSTRAINT "MessageInfos_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: MeterValues MeterValues_stopTransactionDatabaseId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "MeterValues"
    ADD CONSTRAINT "MeterValues_stopTransactionDatabaseId_fkey" FOREIGN KEY ("stopTransactionDatabaseId") REFERENCES "StopTransactions"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: MeterValues MeterValues_tariffId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "MeterValues"
    ADD CONSTRAINT "MeterValues_tariffId_fkey" FOREIGN KEY ("tariffId") REFERENCES "Tariffs"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: MeterValues MeterValues_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "MeterValues"
    ADD CONSTRAINT "MeterValues_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: MeterValues MeterValues_transactionDatabaseId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "MeterValues"
    ADD CONSTRAINT "MeterValues_transactionDatabaseId_fkey" FOREIGN KEY ("transactionDatabaseId") REFERENCES "Transactions"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: MeterValues MeterValues_transactionEventId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "MeterValues"
    ADD CONSTRAINT "MeterValues_transactionEventId_fkey" FOREIGN KEY ("transactionEventId") REFERENCES "TransactionEvents"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: OCPPMessages OCPPMessages_requestMessageId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "OCPPMessages"
    ADD CONSTRAINT "OCPPMessages_requestMessageId_fkey" FOREIGN KEY ("requestMessageId") REFERENCES "OCPPMessages"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: OCPPMessages OCPPMessages_stationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "OCPPMessages"
    ADD CONSTRAINT "OCPPMessages_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "ChargingStations"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: OCPPMessages OCPPMessages_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "OCPPMessages"
    ADD CONSTRAINT "OCPPMessages_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: Payments Payments_bookingId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Payments"
    ADD CONSTRAINT "Payments_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Bookings"(id);


--
-- Name: Payments Payments_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Payments"
    ADD CONSTRAINT "Payments_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Users"(id);


--
-- Name: Reservations Reservations_evseTypeId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Reservations"
    ADD CONSTRAINT "Reservations_evseTypeId_fkey" FOREIGN KEY ("evseId") REFERENCES "EvseTypes"("databaseId") ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Reservations Reservations_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Reservations"
    ADD CONSTRAINT "Reservations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: SalesTariffs SalesTariffs_chargingScheduleDatabaseId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "SalesTariffs"
    ADD CONSTRAINT "SalesTariffs_chargingScheduleDatabaseId_fkey" FOREIGN KEY ("chargingScheduleDatabaseId") REFERENCES "ChargingSchedules"("databaseId") ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: SalesTariffs SalesTariffs_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "SalesTariffs"
    ADD CONSTRAINT "SalesTariffs_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: SecurityEvents SecurityEvents_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "SecurityEvents"
    ADD CONSTRAINT "SecurityEvents_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: SendLocalListAuthorizations SendLocalListAuthorizations_authorizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "SendLocalListAuthorizations"
    ADD CONSTRAINT "SendLocalListAuthorizations_authorizationId_fkey" FOREIGN KEY ("authorizationId") REFERENCES "LocalListAuthorizations"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: SendLocalListAuthorizations SendLocalListAuthorizations_sendLocalListId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "SendLocalListAuthorizations"
    ADD CONSTRAINT "SendLocalListAuthorizations_sendLocalListId_fkey" FOREIGN KEY ("sendLocalListId") REFERENCES "SendLocalLists"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: SendLocalListAuthorizations SendLocalListAuthorizations_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "SendLocalListAuthorizations"
    ADD CONSTRAINT "SendLocalListAuthorizations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: SendLocalLists SendLocalLists_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "SendLocalLists"
    ADD CONSTRAINT "SendLocalLists_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: ServerNetworkProfiles ServerNetworkProfiles_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "ServerNetworkProfiles"
    ADD CONSTRAINT "ServerNetworkProfiles_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: SetNetworkProfiles SetNetworkProfiles_stationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "SetNetworkProfiles"
    ADD CONSTRAINT "SetNetworkProfiles_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "ChargingStations"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: SetNetworkProfiles SetNetworkProfiles_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "SetNetworkProfiles"
    ADD CONSTRAINT "SetNetworkProfiles_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: SetNetworkProfiles SetNetworkProfiles_websocketServerConfigId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "SetNetworkProfiles"
    ADD CONSTRAINT "SetNetworkProfiles_websocketServerConfigId_fkey" FOREIGN KEY ("websocketServerConfigId") REFERENCES "ServerNetworkProfiles"(id) ON UPDATE CASCADE;


--
-- Name: StartTransactions StartTransactions_connectorDatabaseId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "StartTransactions"
    ADD CONSTRAINT "StartTransactions_connectorDatabaseId_fkey" FOREIGN KEY ("connectorDatabaseId") REFERENCES "Connectors"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: StartTransactions StartTransactions_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "StartTransactions"
    ADD CONSTRAINT "StartTransactions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: StartTransactions StartTransactions_transactionDatabaseId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "StartTransactions"
    ADD CONSTRAINT "StartTransactions_transactionDatabaseId_fkey" FOREIGN KEY ("transactionDatabaseId") REFERENCES "Transactions"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: StatusNotifications StatusNotifications_stationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "StatusNotifications"
    ADD CONSTRAINT "StatusNotifications_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "ChargingStations"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: StatusNotifications StatusNotifications_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "StatusNotifications"
    ADD CONSTRAINT "StatusNotifications_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: StopTransactions StopTransactions_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "StopTransactions"
    ADD CONSTRAINT "StopTransactions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: StopTransactions StopTransactions_transactionDatabaseId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "StopTransactions"
    ADD CONSTRAINT "StopTransactions_transactionDatabaseId_fkey" FOREIGN KEY ("transactionDatabaseId") REFERENCES "Transactions"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Subscriptions Subscriptions_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Subscriptions"
    ADD CONSTRAINT "Subscriptions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: Tariffs Tariffs_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Tariffs"
    ADD CONSTRAINT "Tariffs_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: TenantPartners TenantPartners_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "TenantPartners"
    ADD CONSTRAINT "TenantPartners_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: TransactionEvents TransactionEvents_evseTypeId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "TransactionEvents"
    ADD CONSTRAINT "TransactionEvents_evseTypeId_fkey" FOREIGN KEY ("evseId") REFERENCES "EvseTypes"("databaseId") ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: TransactionEvents TransactionEvents_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "TransactionEvents"
    ADD CONSTRAINT "TransactionEvents_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: TransactionEvents TransactionEvents_transactionDatabaseId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "TransactionEvents"
    ADD CONSTRAINT "TransactionEvents_transactionDatabaseId_fkey" FOREIGN KEY ("transactionDatabaseId") REFERENCES "Transactions"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Transactions Transactions_authorizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Transactions"
    ADD CONSTRAINT "Transactions_authorizationId_fkey" FOREIGN KEY ("authorizationId") REFERENCES "Authorizations"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Transactions Transactions_connectorId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Transactions"
    ADD CONSTRAINT "Transactions_connectorId_fkey" FOREIGN KEY ("connectorId") REFERENCES "Connectors"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Transactions Transactions_evseId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Transactions"
    ADD CONSTRAINT "Transactions_evseId_fkey" FOREIGN KEY ("evseId") REFERENCES "Evses"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Transactions Transactions_locationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Transactions"
    ADD CONSTRAINT "Transactions_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Locations"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Transactions Transactions_stationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Transactions"
    ADD CONSTRAINT "Transactions_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "ChargingStations"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Transactions Transactions_tariffId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Transactions"
    ADD CONSTRAINT "Transactions_tariffId_fkey" FOREIGN KEY ("tariffId") REFERENCES "Tariffs"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Transactions Transactions_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Transactions"
    ADD CONSTRAINT "Transactions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: Users Users_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Users"
    ADD CONSTRAINT "Users_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: VariableAttributes VariableAttributes_bootConfigId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableAttributes"
    ADD CONSTRAINT "VariableAttributes_bootConfigId_fkey" FOREIGN KEY ("bootConfigId") REFERENCES "Boots"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: VariableAttributes VariableAttributes_componentId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableAttributes"
    ADD CONSTRAINT "VariableAttributes_componentId_fkey" FOREIGN KEY ("componentId") REFERENCES "Components"(id) ON UPDATE CASCADE;


--
-- Name: VariableAttributes VariableAttributes_evseTypeId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableAttributes"
    ADD CONSTRAINT "VariableAttributes_evseTypeId_fkey" FOREIGN KEY ("evseDatabaseId") REFERENCES "EvseTypes"("databaseId") ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: VariableAttributes VariableAttributes_stationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableAttributes"
    ADD CONSTRAINT "VariableAttributes_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "ChargingStations"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: VariableAttributes VariableAttributes_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableAttributes"
    ADD CONSTRAINT "VariableAttributes_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: VariableAttributes VariableAttributes_variableId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableAttributes"
    ADD CONSTRAINT "VariableAttributes_variableId_fkey" FOREIGN KEY ("variableId") REFERENCES "Variables"(id) ON UPDATE CASCADE;


--
-- Name: VariableCharacteristics VariableCharacteristics_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableCharacteristics"
    ADD CONSTRAINT "VariableCharacteristics_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: VariableCharacteristics VariableCharacteristics_variableId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableCharacteristics"
    ADD CONSTRAINT "VariableCharacteristics_variableId_fkey" FOREIGN KEY ("variableId") REFERENCES "Variables"(id) ON UPDATE CASCADE;


--
-- Name: VariableMonitoringStatuses VariableMonitoringStatuses_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableMonitoringStatuses"
    ADD CONSTRAINT "VariableMonitoringStatuses_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: VariableMonitoringStatuses VariableMonitoringStatuses_variableMonitoringId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableMonitoringStatuses"
    ADD CONSTRAINT "VariableMonitoringStatuses_variableMonitoringId_fkey" FOREIGN KEY ("variableMonitoringId") REFERENCES "VariableMonitorings"("databaseId") ON UPDATE CASCADE;


--
-- Name: VariableMonitorings VariableMonitorings_componentId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableMonitorings"
    ADD CONSTRAINT "VariableMonitorings_componentId_fkey" FOREIGN KEY ("componentId") REFERENCES "Components"(id) ON UPDATE CASCADE;


--
-- Name: VariableMonitorings VariableMonitorings_stationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableMonitorings"
    ADD CONSTRAINT "VariableMonitorings_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "ChargingStations"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: VariableMonitorings VariableMonitorings_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableMonitorings"
    ADD CONSTRAINT "VariableMonitorings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: VariableMonitorings VariableMonitorings_variableId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableMonitorings"
    ADD CONSTRAINT "VariableMonitorings_variableId_fkey" FOREIGN KEY ("variableId") REFERENCES "Variables"(id) ON UPDATE CASCADE;


--
-- Name: VariableStatuses VariableStatuses_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableStatuses"
    ADD CONSTRAINT "VariableStatuses_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: VariableStatuses VariableStatuses_variableAttributeId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VariableStatuses"
    ADD CONSTRAINT "VariableStatuses_variableAttributeId_fkey" FOREIGN KEY ("variableAttributeId") REFERENCES "VariableAttributes"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Variables Variables_tenantId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "Variables"
    ADD CONSTRAINT "Variables_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenants"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: VehicleModels VehicleModels_brandId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY "VehicleModels"
    ADD CONSTRAINT "VehicleModels_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "VehicleBrands"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--

