export function validateLanguageTag(languageTag) {
  if (!languageTag || !String(languageTag).trim()) return false;
  return /^((?:(en-GB-oed|i-ami|i-bnn|i-default|i-enochian|i-hak|i-klingon|i-lux|i-mingo|i-navajo|i-pwn|i-tao|i-tay|i-tsu|sgn-BE-FR|sgn-BE-NL|sgn-CH-DE)|(art-lojban|cel-gaulish|no-bok|no-nyn|zh-guoyu|zh-hakka|zh-min|zh-min-nan|zh-xiang))|((?:([A-Za-z]{2,3}(-(?:[A-Za-z]{3}(-[A-Za-z]{3}){0,2}))?)|[A-Za-z]{4}|[A-Za-z]{5,8})(-(?:[A-Za-z]{4}))?(-(?:[A-Za-z]{2}|[0-9]{3}))?(-(?:[A-Za-z0-9]{5,8}|[0-9][A-Za-z0-9]{3}))*(-(?:[0-9A-WY-Za-wy-z](-[A-Za-z0-9]{2,8})+))*(-(?:x(-[A-Za-z0-9]{1,8})+))?)|(?:x(-[A-Za-z0-9]{1,8})+))$/.test(
    languageTag,
  );
}

export function validateASCIIContent(content) {
  if (!content) return true;
  return /^[\x20-\x7E]*$/.test(content);
}

export function validateHTMLContent(content) {
  if (!content) return true;
  const tagPattern = /<\/?([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/g;
  const tags = [];
  let hasTags = false;
  const voidElements = new Set([
    'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
  ]);
  let match;
  while ((match = tagPattern.exec(content)) !== null) {
    const tag = match[0];
    const tagName = match[1].toLowerCase();
    hasTags = true;
    if (tag.endsWith('/>') || voidElements.has(tagName)) continue;
    if (tag.startsWith('</')) {
      if (tags.length === 0 || tags[tags.length - 1] !== tagName) return false;
      tags.pop();
    } else {
      tags.push(tagName);
    }
  }
  if (!hasTags) return false;
  return tags.length === 0;
}

export function validateURIContent(content) {
  if (!content) return false;
  try {
    new URL(content);
    return true;
  } catch {
    return /^[a-zA-Z][a-zA-Z0-9+.-]*:|^\/|^[a-zA-Z0-9._~:/?#[\]@!$&'()*+,;=-]+$/.test(content);
  }
}

export function validateUTF8Content(content) {
  if (!content) return true;
  for (let i = 0; i < content.length; i++) {
    const code = content.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 >= content.length) return false;
      const next = content.charCodeAt(i + 1);
      if (next < 0xdc00 || next > 0xdfff) return false;
      i++;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false;
    }
  }
  return true;
}

export function validateMessageContent(format, content) {
  switch (format) {
    case 'ASCII':
      return validateASCIIContent(content)
        ? { isValid: true }
        : { isValid: false, errorMessage: 'ASCII format requires printable ASCII characters' };
    case 'HTML':
      return validateHTMLContent(content)
        ? { isValid: true }
        : { isValid: false, errorMessage: 'HTML format requires properly matched tags' };
    case 'URI':
      return validateURIContent(content)
        ? { isValid: true }
        : { isValid: false, errorMessage: 'URI format requires a valid URI' };
    case 'UTF8':
      return validateUTF8Content(content)
        ? { isValid: true }
        : { isValid: false, errorMessage: 'UTF8 format requires valid UTF-8 content' };
    default:
      return { isValid: false, errorMessage: `Unknown message format: ${format}` };
  }
}

export function validateMessageContentType(messageContent) {
  if (messageContent?.language != null && !validateLanguageTag(messageContent.language)) {
    return {
      isValid: false,
      errorMessage: `Invalid language tag: ${messageContent.language}. Must be an RFC-5646 language tag (e.g., "en-US")`,
    };
  }
  return validateMessageContent(messageContent?.format, messageContent?.content);
}

export function validateTimeOfDay(time) {
  return /^([0-1][0-9]|2[0-3]):[0-5][0-9]$/.test(String(time || ''));
}

export function validateTariffConditionsTimeFields(tariff) {
  const conditions = [
    ...(tariff?.energy?.prices?.map((p) => p.conditions) ?? []),
    ...(tariff?.chargingTime?.prices?.map((p) => p.conditions) ?? []),
    ...(tariff?.idleTime?.prices?.map((p) => p.conditions) ?? []),
    ...(tariff?.reservationTime?.prices?.map((p) => p.conditions) ?? []),
    ...(tariff?.fixedFee?.prices?.map((p) => p.conditions) ?? []),
    ...(tariff?.reservationFixed?.prices?.map((p) => p.conditions) ?? []),
  ];
  for (const condition of conditions) {
    if (!condition) continue;
    if (condition.startTimeOfDay != null && !validateTimeOfDay(condition.startTimeOfDay)) {
      return {
        isValid: false,
        errorMessage: `Invalid startTimeOfDay "${condition.startTimeOfDay}": must be in "hh:mm" format (RFC 3339 time-hour ":" time-minute, e.g. "08:30")`,
      };
    }
    if (condition.endTimeOfDay != null && !validateTimeOfDay(condition.endTimeOfDay)) {
      return {
        isValid: false,
        errorMessage: `Invalid endTimeOfDay "${condition.endTimeOfDay}": must be in "hh:mm" format (RFC 3339 time-hour ":" time-minute, e.g. "20:00")`,
      };
    }
  }
  return { isValid: true };
}

export function calculateCheckDigit(emaidWithoutCheckDigit) {
  const input = emaidWithoutCheckDigit.toUpperCase();
  if (input.length !== 14) throw new Error('Input must be exactly 14 characters');
  if (!/^[A-Z0-9]+$/.test(input)) throw new Error('Input must contain only alphanumeric characters');

  const lookupTable = {
    '0': { q1: 0, q2: 0, r1: 0, r2: 0 }, '1': { q1: 0, q2: 0, r1: 0, r2: 1 },
    '2': { q1: 0, q2: 0, r1: 0, r2: 2 }, '3': { q1: 0, q2: 0, r1: 1, r2: 0 },
    '4': { q1: 0, q2: 0, r1: 1, r2: 1 }, '5': { q1: 0, q2: 0, r1: 1, r2: 2 },
    '6': { q1: 0, q2: 0, r1: 2, r2: 0 }, '7': { q1: 0, q2: 0, r1: 2, r2: 1 },
    '8': { q1: 0, q2: 0, r1: 2, r2: 2 }, '9': { q1: 0, q2: 1, r1: 0, r2: 0 },
    A: { q1: 0, q2: 1, r1: 0, r2: 1 }, B: { q1: 0, q2: 1, r1: 0, r2: 2 },
    C: { q1: 0, q2: 1, r1: 1, r2: 0 }, D: { q1: 0, q2: 1, r1: 1, r2: 1 },
    E: { q1: 0, q2: 1, r1: 1, r2: 2 }, F: { q1: 0, q2: 1, r1: 2, r2: 0 },
    G: { q1: 0, q2: 1, r1: 2, r2: 1 }, H: { q1: 0, q2: 1, r1: 2, r2: 2 },
    I: { q1: 1, q2: 0, r1: 0, r2: 0 }, J: { q1: 1, q2: 0, r1: 0, r2: 1 },
    K: { q1: 1, q2: 0, r1: 0, r2: 2 }, L: { q1: 1, q2: 0, r1: 1, r2: 0 },
    M: { q1: 1, q2: 0, r1: 1, r2: 1 }, N: { q1: 1, q2: 0, r1: 1, r2: 2 },
    O: { q1: 1, q2: 0, r1: 2, r2: 0 }, P: { q1: 1, q2: 0, r1: 2, r2: 1 },
    Q: { q1: 1, q2: 0, r1: 2, r2: 2 }, R: { q1: 1, q2: 1, r1: 0, r2: 0 },
    S: { q1: 1, q2: 1, r1: 0, r2: 1 }, T: { q1: 1, q2: 1, r1: 0, r2: 2 },
    U: { q1: 1, q2: 1, r1: 1, r2: 0 }, V: { q1: 1, q2: 1, r1: 1, r2: 1 },
    W: { q1: 1, q2: 1, r1: 1, r2: 2 }, X: { q1: 1, q2: 1, r1: 2, r2: 0 },
    Y: { q1: 1, q2: 1, r1: 2, r2: 1 }, Z: { q1: 1, q2: 1, r1: 2, r2: 2 },
  };

  const getP1Power = (idx) => {
    const pos = (idx % 3) + 1;
    if (pos === 3) return [[1, 0], [0, 1]];
    if (pos === 1) return [[0, 1], [1, 1]];
    return [[1, 1], [1, 0]];
  };

  const P2_powers = [
    [[0, 1], [1, 2]], [[1, 2], [2, 2]], [[2, 2], [2, 0]], [[2, 0], [0, 2]],
    [[0, 2], [2, 1]], [[2, 1], [1, 1]], [[1, 1], [1, 0]], [[1, 0], [0, 1]],
  ];

  const qSum = [0, 0];
  const rSum = [0, 0];
  for (let i = 0; i < 14; i++) {
    const val = lookupTable[input[i]];
    if (!val) throw new Error(`Invalid character '${input[i]}' at position ${i}`);
    const P1 = getP1Power(i);
    qSum[0] = (qSum[0] + P1[0][0] * val.q1 + P1[0][1] * val.q2) % 2;
    qSum[1] = (qSum[1] + P1[1][0] * val.q1 + P1[1][1] * val.q2) % 2;
    const P2 = P2_powers[i % 8];
    rSum[0] = (rSum[0] + P2[0][0] * val.r1 + P2[0][1] * val.r2) % 3;
    rSum[1] = (rSum[1] + P2[1][0] * val.r1 + P2[1][1] * val.r2) % 3;
  }

  const q15 = [(2 - qSum[0]) % 2, (2 - qSum[1]) % 2];
  const r15 = [(3 - rSum[1]) % 3, (((3 - rSum[0]) % 3) + rSum[1]) % 3];
  const checkValue = (q15[0] * 2 + q15[1]) * 9 + (r15[0] * 3 + r15[1]);
  const charset = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  return charset[checkValue];
}

export function validateISO15693IdToken(idToken) {
  return !!idToken && idToken.length === 16 && /^[0-9A-Fa-f]+$/.test(idToken);
}

export function validateISO14443IdToken(idToken) {
  return !!idToken && (idToken.length === 8 || idToken.length === 14) && /^[0-9A-Fa-f]+$/.test(idToken);
}

export function validateIdentifierStringIdToken(idToken) {
  return !!idToken && /^[a-zA-Z0-9*\-_=:+|@.]+$/.test(idToken);
}

export function validateNoAuthorizationIdToken(idToken) {
  return !idToken || idToken.length === 0;
}

export function validateVINIdToken(idToken) {
  return /^[A-Z0-9]{17}$/.test(String(idToken || '').toUpperCase());
}

export function validateEVCCIDIdToken(idToken) {
  if (!idToken) return false;
  return /^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test(idToken) || idToken.length <= 255;
}

export function validateEMAIDIdToken(emaid) {
  const errors = [];
  let cleaned = String(emaid || '').replace(/-/g, '').toUpperCase();
  if (cleaned.length === 13) {
    cleaned = `${cleaned.slice(0, 5)}C${cleaned.slice(5)}`;
  } else if (cleaned.length === 14 && cleaned.slice(5, 6) !== 'C') {
    cleaned = `${cleaned.slice(0, 5)}C${cleaned.slice(5, 13)}`;
  }
  if (cleaned.length < 14 || cleaned.length > 15) {
    errors.push(`Invalid length: ${cleaned.length} characters (expected 14 or 15)`);
    return errors;
  }
  if (!/^[A-Z0-9]+$/.test(cleaned)) {
    errors.push('eMAID must contain only alphanumeric characters');
    return errors;
  }
  if (!/^[A-Z]{2}$/.test(cleaned.slice(0, 2))) errors.push('Country code must be 2 letters');
  if (!/^[A-Z0-9]{3}$/.test(cleaned.slice(2, 5))) errors.push('Provider ID must be 3 alphanumeric');
  if (cleaned.slice(5, 6) !== 'C') errors.push(`ID Type must be 'C'`);
  if (!/^[A-Z0-9]{8}$/.test(cleaned.slice(6, 14))) errors.push('Instance must be 8 alphanumeric');
  if (cleaned.length === 15) {
    try {
      const expected = calculateCheckDigit(cleaned.slice(0, 14));
      if (cleaned.slice(14, 15) !== expected) {
        errors.push(`Invalid check digit: expected '${expected}', found '${cleaned.slice(14, 15)}'`);
      }
    } catch (e) {
      errors.push(`Check digit calculation error: ${e.message}`);
    }
  }
  return errors;
}

export function validateIdToken(idTokenType, idToken) {
  switch (idTokenType) {
    case 'ISO15693':
      return validateISO15693IdToken(idToken)
        ? { isValid: true }
        : { isValid: false, errorMessage: 'ISO15693 tokens must be exactly 16 hex characters' };
    case 'ISO14443':
      return validateISO14443IdToken(idToken)
        ? { isValid: true }
        : { isValid: false, errorMessage: 'ISO14443 tokens must be 8 or 14 hex characters' };
    case 'NoAuthorization':
      return validateNoAuthorizationIdToken(idToken)
        ? { isValid: true }
        : { isValid: false, errorMessage: 'NoAuthorization tokens must be empty' };
    case 'KeyCode':
    case 'Local':
    case 'MacAddress':
    case 'Central':
      return validateIdentifierStringIdToken(idToken)
        ? { isValid: true }
        : { isValid: false, errorMessage: `${idTokenType} tokens contain invalid characters` };
    case 'eMAID': {
      const errs = validateEMAIDIdToken(idToken);
      return errs.length === 0
        ? { isValid: true }
        : { isValid: false, errorMessage: `eMAID tokens must follow the eMI3 format: ${errs.join(', ')}` };
    }
    default:
      return { isValid: true };
  }
}

export function validateOcpp21IdToken(idTokenType, idToken) {
  switch (idTokenType) {
    case 'VIN':
      return validateVINIdToken(idToken)
        ? { isValid: true }
        : { isValid: false, errorMessage: 'VIN must be exactly 17 alphanumeric characters' };
    case 'EVCCID':
      return validateEVCCIDIdToken(idToken)
        ? { isValid: true }
        : { isValid: false, errorMessage: 'EVCCID must be non-empty and at most 255 characters' };
    case 'DirectPayment':
      return idToken && idToken.length > 0
        ? { isValid: true }
        : { isValid: false, errorMessage: 'DirectPayment tokens must be non-empty' };
    default:
      return validateIdToken(idTokenType, idToken);
  }
}

export function getSizeOfRequest(request) {
  return new TextEncoder().encode(JSON.stringify(request)).length;
}

export function getBatches(array, size) {
  let remaining = array;
  let batchSize = size;
  if (!Number.isInteger(batchSize) || batchSize <= 0) {
    batchSize = remaining.length || 1;
  }
  const batchMap = new Map();
  let lastIndex = 0;
  while (remaining.length > 0) {
    const batch = remaining.slice(0, batchSize);
    batchMap.set(lastIndex, batch);
    lastIndex += batch.length;
    remaining = remaining.slice(batchSize);
  }
  return batchMap;
}

export function getNumberOfFractionDigit(num) {
  const numString = num.toString();
  const match = numString.match(/\.(\d+)/);
  return match ? match[1].length : 0;
}

export function stringToSet(input) {
  return new Set(String(input || '').split(',').map((item) => item.trim()));
}

export async function validateChargingProfileType(
  chargingProfileType,
  tenantId,
  ocppConnectionName,
  deviceModelRepository,
  chargingProfileRepository,
  transactionEventRepository,
  logger,
  evseId,
) {
  if (chargingProfileType.stackLevel < 0) {
    throw new Error('Lowest Stack level is 0');
  }

  if (
    chargingProfileType.chargingProfilePurpose === 'ChargingStationMaxProfile' &&
    evseId !== 0
  ) {
    throw new Error('When chargingProfilePurpose is ChargingStationMaxProfile, evseId SHALL be 0');
  }

  if (
    chargingProfileType.chargingProfilePurpose !== 'TxProfile' &&
    chargingProfileType.transactionId
  ) {
    throw new Error(
      'transactionId SHALL only be included when ChargingProfilePurpose is set to TxProfile.',
    );
  }

  let receivedChargingNeeds;
  if (chargingProfileType.transactionId && evseId) {
    const transaction = await transactionEventRepository.readTransactionByStationIdAndTransactionId(
      tenantId,
      ocppConnectionName,
      chargingProfileType.transactionId,
    );
    if (!transaction) {
      throw new Error(
        `Transaction ${chargingProfileType.transactionId} not found on station ${ocppConnectionName}.`,
      );
    }
    const evse = await deviceModelRepository.findEvseByIdAndConnectorId(tenantId, evseId, null);
    if (!evse) {
      throw new Error(`Evse ${evseId} not found.`);
    }
    logger?.info?.(`Found evse: ${JSON.stringify(evse)}`);
    receivedChargingNeeds =
      await chargingProfileRepository.findChargingNeedsByEvseDBIdAndTransactionDBId(
        tenantId,
        evse.databaseId,
        transaction.id,
      );
    logger?.info?.(`Found ChargingNeeds: ${JSON.stringify(receivedChargingNeeds)}`);
  }

  const periodsPerSchedules = await deviceModelRepository.readAllByQuerystring(tenantId, {
    tenantId,
    ocppConnectionName,
    component_name: 'SmartChargingCtrlr',
    variable_name: 'PeriodsPerSchedule',
    type: 'Actual',
  });
  logger?.info?.(`Found PeriodsPerSchedule: ${JSON.stringify(periodsPerSchedules)}`);
  let periodsPerSchedule;
  if (periodsPerSchedules.length > 0 && periodsPerSchedules[0].value) {
    periodsPerSchedule = Number(periodsPerSchedules[0].value);
  }

  for (const chargingSchedule of chargingProfileType.chargingSchedule) {
    if (
      chargingSchedule.minChargingRate &&
      getNumberOfFractionDigit(chargingSchedule.minChargingRate) > 1
    ) {
      throw new Error(
        `chargingSchedule ${chargingSchedule.id}: minChargingRate accepts at most one digit fraction (e.g. 8.1).`,
      );
    }
    if (periodsPerSchedule && chargingSchedule.chargingSchedulePeriod.length > periodsPerSchedule) {
      throw new Error(
        `ChargingSchedule ${chargingSchedule.id}: The number of chargingSchedulePeriod SHALL not exceed ${periodsPerSchedule}.`,
      );
    }

    for (const chargingSchedulePeriod of chargingSchedule.chargingSchedulePeriod) {
      if (getNumberOfFractionDigit(chargingSchedulePeriod.limit ?? 0) > 1) {
        throw new Error(
          `ChargingSchedule ${chargingSchedule.id}: chargingSchedulePeriod limit accepts at most one digit fraction (e.g. 8.1).`,
        );
      }

      if (receivedChargingNeeds) {
        if (receivedChargingNeeds.acChargingParameters) {
          if (!chargingSchedulePeriod.numberPhases) {
            chargingSchedulePeriod.numberPhases = 3;
          }
        } else if (receivedChargingNeeds.dcChargingParameters) {
          chargingSchedulePeriod.numberPhases = undefined;
        }
      }
    }

    if (chargingSchedule.salesTariff) {
      if (
        receivedChargingNeeds &&
        receivedChargingNeeds.maxScheduleTuples &&
        chargingSchedule.salesTariff.salesTariffEntry.length >
          receivedChargingNeeds.maxScheduleTuples
      ) {
        throw new Error(
          `ChargingSchedule ${chargingSchedule.id}: The number of SalesTariffEntry elements (${chargingSchedule.salesTariff.salesTariffEntry.length}) SHALL not exceed maxScheduleTuples (${receivedChargingNeeds.maxScheduleTuples}).`,
        );
      }

      for (const salesTariffEntry of chargingSchedule.salesTariff.salesTariffEntry) {
        if (salesTariffEntry.consumptionCost) {
          for (const consumptionCost of salesTariffEntry.consumptionCost) {
            if (consumptionCost.cost) {
              for (const cost of consumptionCost.cost) {
                if (
                  cost.amountMultiplier &&
                  (cost.amountMultiplier > 3 || cost.amountMultiplier < -3)
                ) {
                  throw new Error(
                    `ChargingSchedule ${chargingSchedule.id}: amountMultiplier SHALL be in [-3, 3].`,
                  );
                }
              }
            }
          }
        }
      }
    }
  }
}
