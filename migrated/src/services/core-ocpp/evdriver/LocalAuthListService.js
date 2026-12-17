import { queryAll } from '../../../db/index.js';

export class LocalAuthListService {
  constructor(localAuthListRepository, deviceModelRepository) {
    this._localAuthListRepository = localAuthListRepository;
    this._deviceModelRepository = deviceModelRepository;
  }

  async persistSendLocalListForStationIdAndCorrelationIdAndSendLocalListRequest(
    tenantId,
    ocppConnectionName,
    correlationId,
    sendLocalListRequest,
  ) {
    const localListVersion = await this._localAuthListRepository.readOnlyOneByQuery(tenantId, {
      where: { ocppConnectionName },
    });
    if (localListVersion && !localListVersion.localAuthorizationList) {
      localListVersion.localAuthorizationList = await queryAll(
        `SELECT * FROM "LocalListVersionAuthorizations" WHERE "localListVersionId" = $1`,
        [localListVersion.id],
      ).catch(() => []);
    }

    const sendLocalList = await this._createSendLocalListFromRequest(
      tenantId,
      ocppConnectionName,
      correlationId,
      sendLocalListRequest,
      localListVersion,
    );
    if (sendLocalList && !sendLocalList.localAuthorizationList) {
      sendLocalList.localAuthorizationList = await queryAll(
        `SELECT * FROM "SendLocalListAuthorizations" WHERE "sendLocalListId" = $1`,
        [sendLocalList.id],
      ).catch(() => []);
    }

    const newLocalAuthListLength = await this._countUpdatedAuthList(sendLocalList, localListVersion);
    const maxEntries = await this._getMaxLocalAuthListEntries(tenantId);
    if (!maxEntries) {
      throw new Error('Could not get max local auth list entries, required by D01.FR.12');
    }
    if (newLocalAuthListLength > maxEntries) {
      throw new Error(
        `Updated local auth list length (${newLocalAuthListLength}) will exceed max local auth list entries (${maxEntries})`,
      );
    }

    const itemsPerMessage =
      (await this._getItemsPerMessageSendLocalList(tenantId, ocppConnectionName)) ||
      (sendLocalListRequest.localAuthorizationList?.length ?? 0);

    if (
      itemsPerMessage &&
      sendLocalListRequest.localAuthorizationList &&
      itemsPerMessage < sendLocalListRequest.localAuthorizationList.length
    ) {
      throw new Error(
        `Number of authorizations (${sendLocalListRequest.localAuthorizationList.length}) in SendLocalListRequest exceeds itemsPerMessageSendLocalList (${itemsPerMessage})`,
      );
    }

    return sendLocalList;
  }

  async _createSendLocalListFromRequest(
    tenantId,
    ocppConnectionName,
    correlationId,
    sendLocalListRequest,
    localListVersion,
  ) {
    if (sendLocalListRequest.versionNumber <= 0) {
      throw new Error(
        `Version number ${sendLocalListRequest.versionNumber} must be greater than 0, see D01.FR.18`,
      );
    }
    if (localListVersion && localListVersion.versionNumber >= sendLocalListRequest.versionNumber) {
      throw new Error(
        `Current LocalListVersion for ${ocppConnectionName} is ${localListVersion.versionNumber}, cannot send LocalListVersion ${sendLocalListRequest.versionNumber}`,
      );
    }
    if (sendLocalListRequest.localAuthorizationList?.length > 1) {
      const idTokens = sendLocalListRequest.localAuthorizationList.map(
        (auth) => auth.idToken.idToken + auth.idToken.type,
      );
      if (new Set(idTokens).size !== idTokens.length) {
        throw new Error(`Duplicated idToken in SendLocalList ${JSON.stringify(idTokens)}`);
      }
    }
    return this._localAuthListRepository.createSendLocalListFromRequestData(
      tenantId,
      ocppConnectionName,
      correlationId,
      sendLocalListRequest.updateType,
      sendLocalListRequest.versionNumber,
      sendLocalListRequest.localAuthorizationList ?? undefined,
    );
  }

  async _countUpdatedAuthList(sendLocalList, localListVersion) {
    switch (sendLocalList?.updateType) {
      case 'Full':
        return sendLocalList?.localAuthorizationList?.length ?? 0;
      case 'Differential': {
        const uniqueAuths = new Set(
          [
            ...(sendLocalList.localAuthorizationList ?? []),
            ...(localListVersion?.localAuthorizationList ?? []),
          ].map((auth) => auth.authorizationId),
        );
        return uniqueAuths.size;
      }
      default:
        throw new Error(`Unknown update type ${sendLocalList?.updateType}`);
    }
  }

  async _getItemsPerMessageSendLocalList(tenantId, ocppConnectionName) {
    const attrs = await this._deviceModelRepository.readAllByQuerystring(tenantId, {
      tenantId,
      ocppConnectionName,
      component_name: 'LocalAuthListCtrlr',
      component_instance: null,
      variable_name: 'ItemsPerMessage',
      variable_instance: null,
      type: 'Actual',
    });
    return attrs.length === 0 ? null : Number(attrs[0].value);
  }

  async _getMaxLocalAuthListEntries(tenantId) {
    const char = await this._deviceModelRepository.findVariableCharacteristicsByVariableNameAndVariableInstance(
      tenantId,
      'Entries',
      null,
    );
    return !char || !char.maxLimit ? null : Number(char.maxLimit);
  }
}
