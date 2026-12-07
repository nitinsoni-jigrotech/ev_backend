export class InternalSmartCharging {
  constructor(chargingProfileRepository, logger) {
    this._chargingProfileRepository = chargingProfileRepository;
    this._logger = logger?.getSubLogger ? logger.getSubLogger({ name: 'InternalSmartCharging' }) : logger;
  }

  /**
   * Generates a ChargingProfileType from the given NotifyEVChargingNeedsRequest.
   */
  async calculateChargingProfile(request, transaction, tenantId, ocppConnectionName) {
    const { chargingNeeds } = request;
    const acParams = chargingNeeds.acChargingParameters;
    const dcParams = chargingNeeds.dcChargingParameters;
    const transferMode = chargingNeeds.requestedEnergyTransfer;

    const profileId = await this._chargingProfileRepository.getNextChargingProfileId(
      tenantId,
      ocppConnectionName,
    );
    const nativePurpose = 'TxProfile';
    const stackLevel = await this._chargingProfileRepository.getNextStackLevel(
      tenantId,
      ocppConnectionName,
      transaction.id,
      nativePurpose,
    );
    const scheduleId = await this._chargingProfileRepository.getNextChargingScheduleId(
      tenantId,
      ocppConnectionName,
    );

    let limit = 0;
    let numberPhases;
    let minChargingRate;
    let chargingRateUnit = 'A';

    switch (transferMode) {
      case 'AC_single_phase':
      case 'AC_two_phase':
      case 'AC_three_phase':
        if (acParams) {
          const { evMinCurrent, evMaxCurrent } = acParams;
          numberPhases =
            transferMode === 'AC_single_phase'
              ? 1
              : transferMode === 'AC_two_phase'
                ? 2
                : 3;
          chargingRateUnit = 'A';
          limit = evMaxCurrent;
          minChargingRate = evMinCurrent;
        }
        break;
      case 'DC':
        if (dcParams) {
          const { evMaxPower, evMaxCurrent, evMaxVoltage } = dcParams;
          numberPhases = undefined;
          [chargingRateUnit, limit] = this._getChargingRateUnitAndLimit(
            evMaxCurrent,
            evMaxVoltage,
            evMaxPower,
          );
        }
        break;
      default:
        throw new Error('Unsupported energy transfer mode');
    }

    await this._validateLimitAgainstExistingProfile(
      limit,
      tenantId,
      ocppConnectionName,
      transaction.id,
    );

    const departureTime = chargingNeeds.departureTime
      ? new Date(chargingNeeds.departureTime)
      : undefined;
    const currentTime = new Date();
    const duration = departureTime ? departureTime.getTime() - currentTime.getTime() : undefined;

    const chargingSchedulePeriod = [
      {
        startPeriod: 0,
        limit,
        numberPhases,
      },
    ];

    const chargingSchedule = {
      id: scheduleId,
      duration,
      chargingRateUnit,
      chargingSchedulePeriod,
      minChargingRate,
    };

    return {
      id: profileId,
      stackLevel,
      chargingProfilePurpose: 'TxProfile',
      chargingProfileKind: 'Absolute',
      validFrom: currentTime.toISOString(),
      validTo: chargingNeeds.departureTime,
      chargingSchedule: [chargingSchedule],
      transactionId: transaction.transactionId,
    };
  }

  async checkLimitsOfChargingSchedule(request, tenantId, ocppConnectionName, transaction) {
    const givenChargingPeriods = request.chargingSchedule.chargingSchedulePeriod;
    const existingChargingProfile = await this._findExistingChargingProfileWithHighestStackLevel(
      tenantId,
      ocppConnectionName,
      transaction.id,
    );

    if (existingChargingProfile) {
      const schedules = existingChargingProfile.chargingSchedule ?? [];
      if (schedules.length === 1) {
        const existingChargingPeriods = schedules[0].chargingSchedulePeriod ?? [];
        if (givenChargingPeriods.length === existingChargingPeriods.length) {
          for (let i = 0; i < givenChargingPeriods.length; i++) {
            if (givenChargingPeriods[i].limit > existingChargingPeriods[i].limit) {
              throw new Error(
                `Given limits ${givenChargingPeriods[i].limit} exceeds existing limits ${existingChargingPeriods[i].limit} in charging profile ${existingChargingProfile.databaseId}.`,
              );
            }
          }
        } else {
          throw new Error(
            `Given charging periods and existing charging periods in charging profile ${existingChargingProfile.databaseId} are unmatched.`,
          );
        }
      } else {
        throw new Error(
          `Existing charging profile ${existingChargingProfile.databaseId} have more than one charging schedules.`,
        );
      }
    }
  }

  _getChargingRateUnitAndLimit(evMaxCurrent, evMaxVoltage, evMaxPower) {
    if (evMaxPower && evMaxPower < evMaxCurrent * evMaxVoltage) {
      // when charging rate unit is W, multiply by 1000 (OCPP 2.0.1 V3 Part 6 TC_K_57_CS)
      return ['W', evMaxPower * 1000];
    }
    return ['A', evMaxCurrent * evMaxVoltage];
  }

  async _findExistingChargingProfileWithHighestStackLevel(
    tenantId,
    ocppConnectionName,
    transactionDatabaseId,
  ) {
    const existingChargingProfiles = await this._chargingProfileRepository.readAllByQuery(
      tenantId,
      {
        where: {
          tenantId,
          ocppConnectionName,
          transactionDatabaseId,
          chargingProfilePurpose: 'TxProfile',
        },
        orderBy: [['stackLevel', 'DESC']],
        limit: 1,
      },
    );
    if (existingChargingProfiles.length > 0) {
      const profile = existingChargingProfiles[0];
      if (!profile.chargingSchedule && this._chargingProfileRepository.chargingSchedule) {
        profile.chargingSchedule = await this._chargingProfileRepository.chargingSchedule.findAll({
          where: {
            tenantId,
            chargingProfileDatabaseId: profile.databaseId,
          },
        });
      }
      return profile;
    }
    return undefined;
  }

  async _validateLimitAgainstExistingProfile(
    limit,
    tenantId,
    ocppConnectionName,
    transactionDatabaseId,
  ) {
    const existingChargingProfile = await this._findExistingChargingProfileWithHighestStackLevel(
      tenantId,
      ocppConnectionName,
      transactionDatabaseId,
    );

    if (existingChargingProfile) {
      this._logger?.info?.(`Found existing charging profile ${existingChargingProfile.databaseId}`);

      for (const schedule of existingChargingProfile.chargingSchedule ?? []) {
        for (const period of schedule.chargingSchedulePeriod ?? []) {
          if (period.limit < limit) {
            this._logger?.error?.(
              `Limit ${limit} is bigger than existing limit ${period.limit} in charging schedule ${schedule.id}`,
            );
            throw new Error(
              `Limit ${limit} is bigger than existing limit ${period.limit} in charging schedule ${schedule.id}`,
            );
          }
        }
      }
    }
  }
}
