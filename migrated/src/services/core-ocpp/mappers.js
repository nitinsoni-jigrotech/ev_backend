import { AuthorizationStatusEnum, IdTokenEnum } from './base.js';

export class Ocpp16AuthorizationMapper {
  static toIdTagInfoStatus(status) {
    switch (status) {
      case AuthorizationStatusEnum.Accepted: return 'Accepted';
      case AuthorizationStatusEnum.Blocked: return 'Blocked';
      case AuthorizationStatusEnum.Expired: return 'Expired';
      case AuthorizationStatusEnum.Invalid: return 'Invalid';
      default: throw new Error('Unknown IdTagInfoStatus status');
    }
  }

  static toStartTransactionResponseStatus(status) {
    switch (status) {
      case AuthorizationStatusEnum.Accepted: return 'Accepted';
      case AuthorizationStatusEnum.Blocked: return 'Blocked';
      case AuthorizationStatusEnum.ConcurrentTx: return 'ConcurrentTx';
      case AuthorizationStatusEnum.Expired: return 'Expired';
      case AuthorizationStatusEnum.Invalid: return 'Invalid';
      default: throw new Error('Unknown StartTransactionResponse status');
    }
  }
}

export class Ocpp16BootMapper {
  static toRegistrationStatusEnumType(status) {
    if (status === 'Accepted' || status === 'Pending' || status === 'Rejected') return status;
    throw new Error(`Invalid status: ${status}`);
  }
}

export class Ocpp16ChargingProfileMapper {
  static fromChargingProfilePurpose(purpose) {
    return purpose === 'ChargePointMaxProfile' ? 'ChargingStationMaxProfile' : purpose;
  }

  static fromChargingProfileKind(kind) { return kind; }
  static fromRecurrencyKind(kind) { return kind || undefined; }
  static fromChargingRateUnit(unit) { return unit; }

  static fromSetChargingProfileRequest(profile) {
    return {
      id: profile.chargingProfileId,
      stackLevel: profile.stackLevel,
      chargingProfilePurpose: Ocpp16ChargingProfileMapper.fromChargingProfilePurpose(profile.chargingProfilePurpose),
      chargingProfileKind: Ocpp16ChargingProfileMapper.fromChargingProfileKind(profile.chargingProfileKind),
      recurrencyKind: Ocpp16ChargingProfileMapper.fromRecurrencyKind(profile.recurrencyKind),
      validFrom: profile.validFrom,
      validTo: profile.validTo,
      transactionId: profile.transactionId?.toString(),
      chargingSchedule: [
        Ocpp16ChargingProfileMapper.fromChargingSchedule(profile.chargingProfileId, profile.chargingSchedule),
      ],
    };
  }

  static fromRemoteStartChargingProfile(profile) {
    return {
      id: profile.chargingProfileId ?? 0,
      stackLevel: profile.stackLevel,
      chargingProfilePurpose: Ocpp16ChargingProfileMapper.fromChargingProfilePurpose(profile.chargingProfilePurpose),
      chargingProfileKind: Ocpp16ChargingProfileMapper.fromChargingProfileKind(profile.chargingProfileKind),
      recurrencyKind: Ocpp16ChargingProfileMapper.fromRecurrencyKind(profile.recurrencyKind),
      validFrom: profile.validFrom,
      validTo: profile.validTo,
      transactionId: profile.transactionId?.toString(),
      chargingSchedule: [
        Ocpp16ChargingProfileMapper.fromChargingSchedule(profile.chargingProfileId ?? 0, profile.chargingSchedule),
      ],
    };
  }

  static fromChargingSchedule(scheduleId, schedule) {
    return {
      id: scheduleId,
      chargingRateUnit: Ocpp16ChargingProfileMapper.fromChargingRateUnit(schedule.chargingRateUnit),
      chargingSchedulePeriod: schedule.chargingSchedulePeriod.map((p) => ({
        startPeriod: p.startPeriod,
        limit: p.limit,
        numberPhases: p.numberPhases,
      })),
      duration: schedule.duration,
      startSchedule: schedule.startSchedule,
      minChargingRate: schedule.minChargingRate,
    };
  }
}

export class Ocpp16LocationMapper {
  static mapStatusNotificationRequestStatusToConnectorStatus(status) {
    const allowed = new Set([
      'Available', 'Preparing', 'Charging', 'SuspendedEVSE', 'SuspendedEV',
      'Finishing', 'Reserved', 'Unavailable', 'Faulted',
    ]);
    return allowed.has(status) ? status : 'Unknown';
  }

  static mapStatusNotificationRequestErrorCodeToConnectorErrorCode(errorCode) {
    const allowed = new Set([
      'ConnectorLockFailure', 'EVCommunicationError', 'GroundFailure', 'HighTemperature',
      'InternalError', 'LocalListConflict', 'NoError', 'OtherError', 'OverCurrentFailure',
      'PowerMeterFailure', 'PowerSwitchFailure', 'ReaderFailure', 'ResetFailure',
      'UnderVoltage', 'OverVoltage', 'WeakSignal',
    ]);
    if (allowed.has(errorCode)) return errorCode;
    throw new Error(`Unknown StatusNotificationRequestErrorCode: ${errorCode}`);
  }
}

export class Ocpp16MeterValueMapper {
  static fromReadingContextEnumType(context) {
    if (!context) return undefined;
    const valid = new Set([
      'Interruption.Begin', 'Interruption.End', 'Other', 'Sample.Clock',
      'Sample.Periodic', 'Transaction.Begin', 'Transaction.End', 'Trigger',
    ]);
    return valid.has(context) ? context : 'Sample.Periodic';
  }

  static fromMeasurandEnumType(measurand) {
    if (!measurand) return undefined;
    const valid = new Set([
      'Current.Export', 'Current.Import', 'Current.Offered',
      'Energy.Active.Export.Register', 'Energy.Active.Import.Register',
      'Energy.Reactive.Export.Register', 'Energy.Reactive.Import.Register',
      'Energy.Active.Export.Interval', 'Energy.Active.Import.Interval',
      'Energy.Reactive.Export.Interval', 'Energy.Reactive.Import.Interval',
      'Frequency', 'Power.Active.Export', 'Power.Active.Import', 'Power.Factor',
      'Power.Offered', 'Power.Reactive.Export', 'Power.Reactive.Import',
      'RPM', 'SoC', 'Temperature', 'Voltage',
    ]);
    return valid.has(measurand) ? measurand : 'Energy.Active.Import.Register';
  }

  static fromLocationEnumType(location) {
    if (!location) return undefined;
    const valid = new Set(['Body', 'Cable', 'EV', 'Inlet', 'Outlet']);
    return valid.has(location) ? location : 'Outlet';
  }

  static fromPhaseEnumType(phase) {
    if (!phase) return undefined;
    const valid = new Set(['L1', 'L2', 'L3', 'N', 'L1-N', 'L2-N', 'L3-N', 'L1-L2', 'L2-L3', 'L3-L1']);
    return valid.has(phase) ? phase : undefined;
  }

  static fromUnitEnumType(unit) {
    if (!unit) return undefined;
    if (unit === 'Celcius' || unit === 'Celsius') return 'Celsius';
    const valid = new Set([
      'Wh', 'kWh', 'varh', 'kvarh', 'W', 'kW', 'VA', 'kVA', 'var', 'kvar',
      'A', 'V', 'K', 'Fahrenheit', 'Percent',
    ]);
    return valid.has(unit) ? unit : undefined;
  }

  static validateFormat(format) {
    return format === undefined || format === 'Raw';
  }

  static fromSampledValueType(svt) {
    if (!Ocpp16MeterValueMapper.validateFormat(svt.format)) {
      return undefined;
    }
    const sampledValue = {
      value: parseFloat(svt.value),
      context: Ocpp16MeterValueMapper.fromReadingContextEnumType(svt.context),
      measurand: Ocpp16MeterValueMapper.fromMeasurandEnumType(svt.measurand),
      phase: Ocpp16MeterValueMapper.fromPhaseEnumType(svt.phase),
      location: Ocpp16MeterValueMapper.fromLocationEnumType(svt.location),
    };
    const unit = Ocpp16MeterValueMapper.fromUnitEnumType(svt.unit);
    if (unit) {
      sampledValue.unitOfMeasure = { unit, multiplier: 0 };
    }
    return sampledValue;
  }

  static fromSampledValueTypes(svts) {
    return (svts || []).map((svt) => Ocpp16MeterValueMapper.fromSampledValueType(svt));
  }

  static fromMeterValueType(mv) {
    return {
      timestamp: mv.timestamp,
      sampledValue: Ocpp16MeterValueMapper.fromSampledValueTypes(mv.sampledValue),
    };
  }
}

export const OCPP1_6_Mapper = {
  AuthorizationMapper: Ocpp16AuthorizationMapper,
  BootMapper: Ocpp16BootMapper,
  ChargingProfileMapper: Ocpp16ChargingProfileMapper,
  LocationMapper: Ocpp16LocationMapper,
  MeterValueMapper: Ocpp16MeterValueMapper,
};

export class Ocpp201AuthorizationMapper {
  static toAuthorizationData(authorization) {
    return {
      customData: authorization.customData,
      idToken: Ocpp201AuthorizationMapper.toIdToken(authorization),
      idTokenInfo: Ocpp201AuthorizationMapper.toIdTokenInfo(authorization),
    };
  }

  static toIdToken(authorization) {
    if (!authorization.idTokenType) throw new Error('IdToken type is missing.');
    return {
      customData: authorization.customData,
      additionalInfo: authorization.additionalInfo ?? null,
      idToken: authorization.idToken,
      type: Ocpp201AuthorizationMapper.toIdTokenEnumType(authorization.idTokenType),
    };
  }

  static toIdTokenInfo(authorization) {
    return {
      status: Ocpp201AuthorizationMapper.fromAuthorizationStatusEnumType(authorization.status),
      cacheExpiryDateTime: authorization.cacheExpiryDateTime,
      chargingPriority: authorization.chargingPriority,
      language1: authorization.language1,
      language2: authorization.language2,
      personalMessage: authorization.personalMessage,
      customData: authorization.customData,
    };
  }

  static fromAuthorizationStatusEnumType(status) {
    if (Object.values(AuthorizationStatusEnum).includes(status)) return status;
    throw new Error(`Unknown authorization status: ${status}`);
  }

  static toAuthorizationStatusEnumType(status) {
    if (Object.values(AuthorizationStatusEnum).includes(status)) return status;
    throw new Error('Unknown authorization status');
  }

  static toIdTokenEnumType(type) {
    if (type === IdTokenEnum.Other) return IdTokenEnum.Central;
    if (['Central', 'eMAID', 'ISO14443', 'ISO15693', 'KeyCode', 'Local', 'MacAddress', 'NoAuthorization'].includes(type)) {
      return type;
    }
    throw new Error(`Unknown idToken type: ${type}`);
  }

  static fromIdTokenEnumType(type) {
    if (['Central', 'eMAID', 'ISO14443', 'ISO15693', 'KeyCode', 'Local', 'MacAddress', 'NoAuthorization'].includes(type)) {
      return type;
    }
    throw new Error(`Unknown OCPP 2.0.1 idToken type: ${type}`);
  }
}

export class Ocpp201BootMapper {
  static toRegistrationStatusEnumType(status) {
    if (status === 'Accepted' || status === 'Pending' || status === 'Rejected') return status;
    throw new Error(`Invalid status: ${status}`);
  }

  static toStatusInfo(statusInfo) {
    if (!statusInfo) return statusInfo;
    return {
      customData: statusInfo.customData,
      reasonCode: statusInfo.reasonCode,
      additionalInfo: statusInfo.additionalInfo,
    };
  }
}

export class Ocpp201ChargingProfileMapper {
  static fromChargingProfileType(chargingProfile) {
    return {
      id: chargingProfile.id,
      stackLevel: chargingProfile.stackLevel,
      chargingProfilePurpose: chargingProfile.chargingProfilePurpose,
      chargingProfileKind: chargingProfile.chargingProfileKind,
      recurrencyKind: chargingProfile.recurrencyKind || undefined,
      validFrom: chargingProfile.validFrom,
      validTo: chargingProfile.validTo,
      chargingSchedule: chargingProfile.chargingSchedule.map((s) =>
        Ocpp201ChargingProfileMapper.fromChargingScheduleType(s),
      ),
      transactionId: chargingProfile.transactionId,
    };
  }

  static fromChargingScheduleType(schedule) {
    return {
      id: schedule.id,
      startSchedule: schedule.startSchedule,
      duration: schedule.duration,
      chargingRateUnit: schedule.chargingRateUnit,
      chargingSchedulePeriod: schedule.chargingSchedulePeriod.map((p) => ({
        startPeriod: p.startPeriod,
        limit: p.limit,
        numberPhases: p.numberPhases,
        phaseToUse: p.phaseToUse,
      })),
      minChargingRate: schedule.minChargingRate,
      salesTariff: schedule.salesTariff
        ? {
            id: schedule.salesTariff.id,
            salesTariffDescription: schedule.salesTariff.salesTariffDescription,
            numEPriceLevels: schedule.salesTariff.numEPriceLevels,
            salesTariffEntry: schedule.salesTariff.salesTariffEntry,
          }
        : undefined,
    };
  }

  static fromCompositeScheduleType(compositeSchedule) {
    return {
      chargingSchedulePeriod: compositeSchedule.chargingSchedulePeriod.map((p) => ({
        startPeriod: p.startPeriod,
        limit: p.limit,
        numberPhases: p.numberPhases,
        phaseToUse: p.phaseToUse,
      })),
      evseId: compositeSchedule.evseId,
      duration: compositeSchedule.duration,
      scheduleStart: compositeSchedule.scheduleStart,
      chargingRateUnit: compositeSchedule.chargingRateUnit,
    };
  }

  static toChargingProfileType(chargingProfile, transactionId) {
    return {
      id: chargingProfile.id,
      stackLevel: chargingProfile.stackLevel,
      chargingProfilePurpose: chargingProfile.chargingProfilePurpose,
      chargingProfileKind: chargingProfile.chargingProfileKind,
      recurrencyKind: chargingProfile.recurrencyKind || undefined,
      validFrom: chargingProfile.validFrom,
      validTo: chargingProfile.validTo,
      chargingSchedule: (chargingProfile.chargingSchedule || []).map((s) =>
        Ocpp201ChargingProfileMapper.toChargingScheduleType(s),
      ),
      transactionId,
    };
  }

  static toChargingScheduleType(schedule) {
    return {
      id: schedule.id,
      startSchedule: schedule.startSchedule,
      duration: schedule.duration,
      chargingRateUnit: schedule.chargingRateUnit,
      chargingSchedulePeriod: schedule.chargingSchedulePeriod,
      minChargingRate: schedule.minChargingRate,
      salesTariff: schedule.salesTariff
        ? {
            id: schedule.salesTariff.id,
            salesTariffDescription: schedule.salesTariff.salesTariffDescription,
            numEPriceLevels: schedule.salesTariff.numEPriceLevels,
            salesTariffEntry: schedule.salesTariff.salesTariffEntry,
          }
        : undefined,
    };
  }
}

export class Ocpp201LocationMapper {
  static mapConnectorStatus(status) {
    const allowed = new Set(['Available', 'Occupied', 'Reserved', 'Unavailable', 'Faulted']);
    return allowed.has(status) ? status : 'Unknown';
  }
}

export const OCPP2_0_1_Mapper = {
  AuthorizationMapper: Ocpp201AuthorizationMapper,
  BootMapper: Ocpp201BootMapper,
  ChargingProfileMapper: Ocpp201ChargingProfileMapper,
  LocationMapper: Ocpp201LocationMapper,
};

export class Ocpp21AuthorizationMapper {
  static toIdTokenInfo(authorization) {
    return {
      status: Ocpp21AuthorizationMapper.fromAuthorizationStatusEnumType(authorization.status),
      cacheExpiryDateTime: authorization.cacheExpiryDateTime,
      chargingPriority: authorization.chargingPriority,
      language1: authorization.language1,
      language2: authorization.language2,
      personalMessage: authorization.personalMessage,
      customData: authorization.customData,
    };
  }

  static fromAuthorizationStatusEnumType(status) {
    if (Object.values(AuthorizationStatusEnum).includes(status)) return status;
    throw new Error(`Unknown authorization status: ${status}`);
  }

  static fromIdTokenEnumType(type) {
    if (
      [
        'Central', 'DirectPayment', 'eMAID', 'EVCCID', 'ISO14443',
        'ISO15693', 'KeyCode', 'Local', 'MacAddress', 'NoAuthorization', 'VIN',
      ].includes(type)
    ) {
      return type;
    }
    throw new Error(`Unknown OCPP 2.1 idToken type: ${type}`);
  }
}

export class Ocpp21TariffMapper {
  static toTariffType(tariff) {
    if (!tariff.currency) {
      throw new Error(`Tariff id=${tariff.id} is missing required field: currency`);
    }
    return {
      tariffId: tariff.tariffId ?? String(tariff.id),
      currency: tariff.currency,
      validFrom: tariff.validFrom ?? undefined,
      description: tariff.description ?? undefined,
      energy: tariff.energy ?? undefined,
      chargingTime: tariff.chargingTime ?? undefined,
      idleTime: tariff.idleTime ?? undefined,
      fixedFee: tariff.fixedFee ?? undefined,
      reservationTime: tariff.reservationTime ?? undefined,
      reservationFixed: tariff.reservationFixed ?? undefined,
      minCost: tariff.minCost ?? undefined,
      maxCost: tariff.maxCost ?? undefined,
    };
  }
}

export const OCPP2_1_Mapper = {
  AuthorizationMapper: Ocpp21AuthorizationMapper,
  TariffMapper: Ocpp21TariffMapper,
};
