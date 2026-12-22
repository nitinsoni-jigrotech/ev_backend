const VALID_CONTEXTS = new Set([
  'Transaction.Begin',
  'Sample.Periodic',
  'Transaction.End',
]);

export class MeterValueUtils {
  static getTotalKwh(meterValues, currentTotal, meterStart) {
    const filteredValues = this.filterValidMeterValues(meterValues || []);
    if (filteredValues.length === 0) return 0;

    const registerMap = this.getRegisterValuesMap(filteredValues);
    if (registerMap.size > 0) {
      const sorted = this.getSortedKwhByTimestampAscending(registerMap);
      if (meterStart === undefined) {
        return sorted[sorted.length - 1] - sorted[0];
      }
      return sorted[sorted.length - 1] - meterStart;
    }

    const intervalMap = this.getIntervalValuesMap(filteredValues);
    if (intervalMap.size > 0) {
      const sorted = this.getSortedKwhByTimestampAscending(intervalMap);
      return sorted.reduce((sum, v) => sum + v, currentTotal);
    }

    const netMap = this.getNetValuesMap(filteredValues);
    if (netMap.size > 0) {
      const latestTimestamp = Math.max(...Array.from(netMap.keys()));
      return netMap.get(latestTimestamp);
    }

    return 0;
  }

  static getMeterStart(meterValues) {
    const filteredValues = this.filterValidMeterValues(meterValues || []);
    if (filteredValues.length === 0) return null;

    const registerMap = this.getRegisterValuesMap(filteredValues);
    if (registerMap.size > 0) {
      const sorted = this.getSortedKwhByTimestampAscending(registerMap);
      return sorted[0];
    }
    return null;
  }

  static filterValidMeterValues(meterValues) {
    return meterValues.filter(
      (mv) =>
        Array.isArray(mv.sampledValue) &&
        mv.sampledValue.length > 0 &&
        (!mv.sampledValue[0].context || VALID_CONTEXTS.has(mv.sampledValue[0].context)),
    );
  }

  static getRegisterValuesMap(meterValues) {
    const valuesMap = new Map();
    for (const mv of meterValues) {
      const ts = Date.parse(mv.timestamp);
      let val = this.findMeasurandValue(mv.sampledValue, 'Energy.Active.Import.Register', false);
      if (val === null) {
        val = this.sumPhasedValues(mv.sampledValue, 'Energy.Active.Import.Register');
      }
      if (val !== null) {
        valuesMap.set(ts, val);
      }
    }
    return valuesMap;
  }

  static getIntervalValuesMap(meterValues) {
    const valuesMap = new Map();
    for (const mv of meterValues) {
      const ts = Date.parse(mv.timestamp);
      let val = this.findMeasurandValue(mv.sampledValue, 'Energy.Active.Import.Interval', false);
      if (val === null) {
        val = this.sumPhasedValues(mv.sampledValue, 'Energy.Active.Import.Interval');
      }
      if (val !== null) {
        valuesMap.set(ts, val);
      }
    }
    return valuesMap;
  }

  static getNetValuesMap(meterValues) {
    const valuesMap = new Map();
    for (const mv of meterValues) {
      const ts = Date.parse(mv.timestamp);
      const val = this.findMeasurandValue(mv.sampledValue, 'Energy.Active.Net', false);
      if (val !== null) {
        valuesMap.set(ts, val);
      }
    }
    return valuesMap;
  }

  static findMeasurandValue(sampledValues, measurand, phased) {
    const value = sampledValues.find(
      (sv) =>
        (sv.measurand === measurand ||
          (!sv.measurand && measurand === 'Energy.Active.Import.Register')) &&
        !phased === !sv.phase,
    );
    return value ? this.normalizeToKwh(value) : null;
  }

  static sumPhasedValues(sampledValues, measurand) {
    const phaseValues = sampledValues.filter(
      (sv) =>
        sv.measurand === measurand &&
        sv.phase &&
        (sv.phase === 'L1' || sv.phase === 'L2' || sv.phase === 'L3'),
    );

    if (phaseValues.length === 0) {
      const phaseNeutralValues = sampledValues.filter(
        (sv) =>
          sv.measurand === measurand &&
          sv.phase &&
          (sv.phase === 'L1-N' || sv.phase === 'L2-N' || sv.phase === 'L3-N'),
      );
      if (phaseNeutralValues.length === 0) return null;
      let sum = 0;
      for (const value of phaseNeutralValues) {
        const normalized = this.normalizeToKwh(value);
        if (normalized !== null) sum += normalized;
      }
      return sum;
    }

    let sum = 0;
    for (const value of phaseValues) {
      const normalized = this.normalizeToKwh(value);
      if (normalized !== null) sum += normalized;
    }
    return sum;
  }

  static normalizeToKwh(value) {
    let powerOfTen = value.unitOfMeasure?.multiplier ?? 0;
    const unit = value.unitOfMeasure?.unit?.toUpperCase();

    switch (unit) {
      case 'KWH':
      case 'KVARH':
      case 'KVAH':
        break;
      case 'WH':
      case 'VARH':
      case 'VAH':
      case undefined:
        powerOfTen -= 3;
        break;
      default:
        throw new Error(`Unknown unit for energy measurement: ${unit}`);
    }

    return value.value * 10 ** powerOfTen;
  }

  static getSortedKwhByTimestampAscending(valuesMap) {
    return Array.from(valuesMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, v]) => v);
  }
}
