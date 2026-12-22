import { stringToArrayBuffer } from 'pvutils';

export class SignedMeterValuesUtil {
  constructor(fileStorage, config, logger, chargingStationSecurityInfoRepository) {
    this._fileStorage = fileStorage;
    this._logger = logger;
    this._chargingStationSecurityInfoRepository = chargingStationSecurityInfoRepository;
    this._signedMeterValuesConfiguration =
      config?.modules?.transactions?.signedMeterValuesConfiguration;
  }

  async validateMeterValues(tenantId, ocppConnectionName, meterValues) {
    for (const meterValue of meterValues) {
      for (const sampledValue of meterValue.sampledValue) {
        if (sampledValue.signedMeterValue) {
          const valid = await this.validateSignedSampledValue(
            tenantId,
            ocppConnectionName,
            sampledValue.signedMeterValue,
          );
          if (!valid) return false;
        }
      }
    }
    return true;
  }

  async validateSignedSampledValue(tenantId, ocppConnectionName, signedMeterValue) {
    if (signedMeterValue.publicKey && signedMeterValue.publicKey.length > 0) {
      const incomingPublicKeyIsValid = await this.validateSignedMeterValueSignature(signedMeterValue);
      if (this._signedMeterValuesConfiguration && incomingPublicKeyIsValid) {
        await this._chargingStationSecurityInfoRepository?.readOrCreateChargingStationInfo?.(
          tenantId,
          ocppConnectionName,
          this._signedMeterValuesConfiguration.publicKeyFileId,
        );
        return true;
      }
      return false;
    }

    const chargingStationPublicKeyFileId =
      await this._chargingStationSecurityInfoRepository?.readChargingStationPublicKeyFileId?.(
        tenantId,
        ocppConnectionName,
      );
    return this.validateSignedMeterValueSignature(
      signedMeterValue,
      chargingStationPublicKeyFileId,
    );
  }

  async validateSignedMeterValueSignature(signedMeterValue, publicKeyFileId) {
    const incomingPublicKeyString = signedMeterValue.publicKey;
    const signingMethod = signedMeterValue.signingMethod;

    if (this._signedMeterValuesConfiguration?.signingMethod !== signingMethod) {
      this._logger?.warn?.(
        'Invalid signature because incoming signing method does not match configured signing method.',
      );
      return this._signedMeterValuesConfiguration?.rejectUnsupportedSignedMeterValues
        ? false
        : true;
    }

    if (!this._signedMeterValuesConfiguration?.publicKeyFileId) {
      this._logger?.warn?.('Invalid signature because public key is missing from system config.');
      return false;
    }

    if (
      publicKeyFileId &&
      publicKeyFileId !== this._signedMeterValuesConfiguration?.publicKeyFileId
    ) {
      this._logger?.warn?.(
        'Invalid signature because incoming public key does not match configured public key.',
      );
      return false;
    }

    if (
      !publicKeyFileId &&
      (incomingPublicKeyString === undefined || incomingPublicKeyString?.length === 0)
    ) {
      this._logger?.warn?.(
        'Invalid signature because no configured public key and incoming signed meter values has no public key.',
      );
      return false;
    }

    const configuredPublicKey = this.formatKey(
      await this._fileStorage.getFile(this._signedMeterValuesConfiguration.publicKeyFileId),
    );

    if (
      incomingPublicKeyString?.length !== undefined &&
      incomingPublicKeyString.length > 0 &&
      signedMeterValue.publicKey
    ) {
      const signedMeterValuePublicKey = Buffer.from(
        signedMeterValue.publicKey,
        'base64',
      ).toString();
      if (configuredPublicKey !== signedMeterValuePublicKey) {
        return false;
      }
    }

    switch (signingMethod) {
      case 'RSASSA-PKCS1-v1_5':
        return this.validateRsaSignature(
          configuredPublicKey,
          signingMethod,
          signedMeterValue.encodingMethod,
          signedMeterValue.signedMeterData,
        );
      default:
        this._logger?.warn?.(`${signingMethod} is not supported for Signed Meter Values.`);
        return false;
    }
  }

  async validateRsaSignature(configuredPublicKey, signingMethod, encodingMethod, signatureData) {
    try {
      const cryptoPublicKey = await globalThis.crypto.subtle.importKey(
        'spki',
        stringToArrayBuffer(atob(configuredPublicKey)),
        { name: signingMethod, hash: encodingMethod },
        true,
        ['verify'],
      );
      const signatureBuffer = Buffer.from(signatureData, 'base64');
      await globalThis.crypto.subtle.verify(
        signingMethod,
        cryptoPublicKey,
        signatureBuffer,
        signatureBuffer,
      );
      return true;
    } catch (e) {
      const errorMessage = e instanceof Error ? e.message : JSON.stringify(e);
      this._logger?.warn?.(
        `Error decrypting public key or verifying signature from Signed Meter Value. Error: ${errorMessage}`,
      );
      return false;
    }
  }

  formatKey(rawKey) {
    if (!rawKey) {
      throw new Error('Public key file is missing.');
    }
    const key = Buffer.isBuffer(rawKey) ? rawKey.toString('utf8') : String(rawKey);
    return key
      .replace('-----BEGIN PUBLIC KEY-----', '')
      .replace('-----END PUBLIC KEY-----', '')
      .replace(/(\r\n|\n|\r)/gm, '');
  }
}
