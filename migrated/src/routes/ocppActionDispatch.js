import crypto from 'node:crypto';
import { OCPP_CallAction, OCPPVersion } from '../config/constants.js';
import { CacheNamespace } from '../utils/cache.js';
import {
  validateChargingProfileType,
  validateLanguageTag,
  validateTariffConditionsTimeFields,
} from '../services/core-ocpp/validators.js';

function getSizeOfRequest(request) {
  return Buffer.byteLength(JSON.stringify(request || {}), 'utf8');
}

function getBatches(items, batchSize) {
  const size = batchSize && batchSize > 0 ? batchSize : Math.max(1, items.length);
  const out = [];
  for (let i = 0; i < items.length; i += size) {
    out.push([i, items.slice(i, i + size)]);
  }
  return out;
}

async function processBatches(mod, ocppConnectionName, tenantId, protocol, action, requestData, dataKey, itemsPerMessage, callbackUrl) {
  const confirmations = [];
  const allData = requestData[dataKey] || [];
  for (const [batchIndex, batch] of getBatches(allData, itemsPerMessage)) {
    const batchRequest = { ...requestData, [dataKey]: batch };
    try {
      const confirmation = await mod.sendCall(
        ocppConnectionName,
        tenantId,
        protocol,
        action,
        batchRequest,
        callbackUrl,
      );
      confirmations.push({
        success: confirmation.success,
        payload: `Batch [${batchIndex}]: ${confirmation.payload}`,
      });
    } catch (error) {
      confirmations.push({
        success: false,
        payload: `Batch [${batchIndex}]: ${error instanceof Error ? error.message : JSON.stringify(error)}`,
      });
    }
  }
  return confirmations;
}

async function getMaxBytes(mod, controller, action, tenantId, id) {
  return mod?._deviceModelService?.getBytesPerMessageByComponentAndVariableInstanceAndStationId?.(
    controller,
    action,
    tenantId,
    id,
  );
}

async function getItemsPerMessage(mod, controller, action, tenantId, id, fallback) {
  const v = await mod?._deviceModelService?.getItemsPerMessageByComponentAndVariableInstanceAndStationId?.(
    controller,
    action,
    tenantId,
    id,
  );
  return v == null ? fallback : v;
}

async function handleOcpp16ChangeConfiguration(repos, mod, identifiers, tenantId, body, callbackUrl) {
  return Promise.all(
    identifiers.map(async (id) => {
      if (repos.locationRepository?.readChargingStationByStationId) {
        const station = await repos.locationRepository.readChargingStationByStationId(tenantId, id);
        if (!station) {
          return { success: false, payload: `Charging station ${id} not found` };
        }
      }
      return mod.sendCall(id, tenantId, OCPPVersion.OCPP1_6, OCPP_CallAction.ChangeConfiguration, body, callbackUrl);
    }),
  );
}

async function handleOcpp16GetConfiguration(repos, mod, identifiers, tenantId, body, callbackUrl) {
  const confirmations = [];
  await Promise.all(
    identifiers.map(async (id) => {
      const station = repos.locationRepository?.readChargingStationByStationId
        ? await repos.locationRepository.readChargingStationByStationId(tenantId, id)
        : true;
      if (!station) {
        confirmations.push({
          success: false,
          // Preserve Fastify MessageConfirmationSchema (type: 'string') serialization of { batch, message, ocppConnectionName }
          payload: String({
            batch: `Station ${id}`,
            message: `Charging station ${id} not found`,
            ocppConnectionName: id,
          }),
        });
        return;
      }
      const maxKeysConfig = repos.changeConfigurationRepository?.readOnlyOneByQuery
        ? await repos.changeConfigurationRepository.readOnlyOneByQuery(tenantId, {
            where: { tenantId, ocppConnectionName: id, key: 'GetConfigurationMaxKeys' },
          })
        : null;
      const maxKeys = maxKeysConfig?.value ? parseInt(maxKeysConfig.value, 10) : Number.MAX_SAFE_INTEGER;
      const keys = body.key || [];
      const batches =
        keys.length === 0 || keys.length <= maxKeys
          ? [keys]
          : Array.from({ length: Math.ceil(keys.length / maxKeys) }, (_, idx) =>
              keys.slice(idx * maxKeys, (idx + 1) * maxKeys),
            );
      await Promise.all(
        batches.map(async (batch) => {
          try {
            const batchResult = await mod.sendCall(
              id,
              tenantId,
              OCPPVersion.OCPP1_6,
              OCPP_CallAction.GetConfiguration,
              { key: batch },
              callbackUrl,
            );
            confirmations.push({
              success: batchResult.success,
              payload: String({
                batch: `[0:${batch.length}]`,
                message: `${batchResult.payload}`,
                ocppConnectionName: id,
              }),
            });
          } catch (error) {
            confirmations.push({
              success: false,
              payload: String({
                batch: `[0:${batch.length}]`,
                message: `${error}`,
                ocppConnectionName: id,
              }),
            });
          }
        }),
      );
    }),
  );
  return confirmations;
}

async function handleClearChargingProfile(mod, identifiers, tenantId, protocol, body, callbackUrl) {
  const responses = [];
  for (const id of identifiers) {
    const criteria = body.chargingProfileCriteria;
    if (!body.chargingProfileId) {
      if (!criteria) {
        responses.push({
          success: false,
          payload: 'Either chargingProfileId or chargingProfileCriteria must be provided',
        });
        continue;
      }
      if (!criteria.chargingProfilePurpose && !criteria.stackLevel && !criteria.evseId) {
        responses.push({
          success: false,
          payload:
            'At least one of chargingProfilePurpose, stackLevel, or evseId must be provided when chargingProfileId is not provided.',
        });
        continue;
      }
    } else if (criteria) {
      responses.push({
        success: false,
        payload: 'chargingProfileCriteria is not needed when chargingProfileId is provided.',
      });
      continue;
    }
    if (criteria?.chargingProfilePurpose === 'ChargingStationExternalConstraints') {
      responses.push({
        success: false,
        payload: 'The CSMS SHALL NOT set chargingProfilePurpose to ChargingStationExternalConstraints.',
      });
      continue;
    }
    responses.push(
      await mod.sendCall(id, tenantId, protocol, OCPP_CallAction.ClearChargingProfile, body, callbackUrl),
    );
  }
  return responses;
}

async function handleGetChargingProfiles(repos, mod, identifiers, tenantId, protocol, body, callbackUrl) {
  const cp = body.chargingProfile || {};
  if (cp.chargingProfileId) {
    if (cp.chargingProfilePurpose || cp.stackLevel || cp.chargingLimitSource) {
      return identifiers.map(() => ({
        success: false,
        payload:
          'chargingProfilePurpose, stackLevel, and chargingLimitSource are not needed when chargingProfileId is provided.',
      }));
    }
  } else if (!cp.chargingProfilePurpose && !cp.stackLevel && !cp.chargingLimitSource) {
    return identifiers.map(() => ({
      success: false,
      payload:
        'At least one of chargingProfilePurpose, stackLevel, or chargingLimitSource must be provided when chargingProfileId is not provided.',
    }));
  }
  if (cp.chargingProfileId && cp.chargingProfileId.length > 1 && repos.deviceModelRepository) {
    const entries = await repos.deviceModelRepository.findVariableCharacteristicsByVariableNameAndVariableInstance(
      tenantId,
      'Entries',
      'ChargingProfiles',
    );
    if (entries?.maxLimit && cp.chargingProfileId.length > entries.maxLimit) {
      return identifiers.map(() => ({
        success: false,
        payload: `The max length of chargingProfileId is ${entries.maxLimit}.`,
      }));
    }
  }
  return Promise.all(
    identifiers.map((id) =>
      mod.sendCall(id, tenantId, protocol, OCPP_CallAction.GetChargingProfiles, body, callbackUrl),
    ),
  );
}

async function getRateUnitMemberList(repos, tenantId) {
  const rateUnitChar =
    await repos.deviceModelRepository?.findVariableCharacteristicsByVariableNameAndVariableInstance?.(
      tenantId,
      'RateUnit',
      null,
    );
  if (
    rateUnitChar &&
    rateUnitChar.dataType === 'MemberList' &&
    rateUnitChar.valuesList
  ) {
    return new Set(
      String(rateUnitChar.valuesList)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    );
  }
  return undefined;
}

async function handleSetChargingProfile(repos, mod, identifiers, tenantId, protocol, body, callbackUrl) {
  return Promise.all(
    identifiers.map(async (id) => {
      const cp = body.chargingProfile;
      try {
        await validateChargingProfileType(
          cp,
          tenantId,
          id,
          repos.deviceModelRepository,
          repos.chargingProfileRepository,
          repos.transactionEventRepository,
          console,
          body.evseId,
        );
      } catch (error) {
        return {
          success: false,
          payload: error instanceof Error ? error.message : JSON.stringify(error),
        };
      }
      const now = new Date();
      const validFrom = cp.validFrom ? new Date(cp.validFrom) : null;
      const validTo = cp.validTo ? new Date(cp.validTo) : null;
      if (validFrom && validFrom.getTime() > now.getTime()) {
        return {
          success: false,
          payload: `chargingProfile validFrom ${cp.validFrom} should not be in the future.`,
        };
      }
      if (validTo && validTo.getTime() <= now.getTime()) {
        return {
          success: false,
          payload: `chargingProfile validTo ${cp.validTo} should be in the future.`,
        };
      }
      if (cp.chargingProfilePurpose === 'TxProfile') {
        if (!cp.transactionId) {
          return {
            success: false,
            payload: 'Missing transactionId for chargingProfilePurpose TxProfile.',
          };
        }
        const tx = await repos.transactionEventRepository?.readTransactionByStationIdAndTransactionId?.(
          tenantId,
          id,
          cp.transactionId,
        );
        if (!tx) {
          return {
            success: false,
            payload: `Transaction ${cp.transactionId} not found on station ${id}.`,
          };
        }
        if (body.evseId <= 0) {
          return {
            success: false,
            payload: 'TxProfile SHALL only be used with evseId > 0.',
          };
        }
        const evse = await repos.deviceModelRepository?.findEvseByIdAndConnectorId?.(tenantId, body.evseId, null);
        if (!evse) {
          return {
            success: false,
            payload: `Evse ${body.evseId} not found.`,
          };
        }
        const receivedChargingNeeds =
          await repos.chargingProfileRepository?.findChargingNeedsByEvseDBIdAndTransactionDBId?.(
            tenantId,
            evse.databaseId,
            tx.id,
          );
        if (!receivedChargingNeeds && (cp.chargingSchedule || []).length > 1) {
          return {
            success: false,
            payload: `No prior NotifyEVChargingNeedsReq found for this transaction ${tx.id}. Only one ChargingScheduleType allowed without it.`,
          };
        }
        const numExisted = await repos.chargingProfileRepository?.existByQuery?.(tenantId, {
          where: {
            stackLevel: cp.stackLevel,
            transactionDatabaseId: tx.id,
            chargingProfilePurpose: cp.chargingProfilePurpose,
            isActive: true,
            tenantId,
          },
        });
        if (numExisted > 0) {
          return {
            success: false,
            payload: `${numExisted} ChargingProfile with stackLevel ${cp.stackLevel} and transactionId ${cp.transactionId} already exists.`,
          };
        }
      } else if (cp.chargingProfilePurpose === 'ChargingStationExternalConstraints') {
        return {
          success: false,
          payload: 'The CSMS SHALL NOT set chargingProfilePurpose to ChargingStationExternalConstraints.',
        };
      } else {
        if (cp.chargingProfilePurpose === 'ChargingStationMaxProfile' && cp.chargingProfileKind === 'Relative') {
          return {
            success: false,
            payload:
              'When chargingProfilePurpose is ChargingStationMaxProfile, chargingProfileKind SHALL NOT be Relative.',
          };
        }
        const existedProfiles =
          (await repos.chargingProfileRepository?.readAllByQuery?.(tenantId, {
            where: {
              ocppConnectionName: id,
              stackLevel: cp.stackLevel,
              chargingProfilePurpose: cp.chargingProfilePurpose,
              evseId: body.evseId,
              isActive: true,
              tenantId,
            },
          })) || [];
        if (existedProfiles.length > 0) {
          if (!validTo) {
            return {
              success: false,
              payload: 'No two charging profiles with the same stack level and purpose can be valid at the same time.',
            };
          }
          for (const ep of existedProfiles) {
            const epValidTo = ep.validTo ? new Date(ep.validTo) : null;
            if (!epValidTo || epValidTo.getTime() >= validTo.getTime()) {
              return {
                success: false,
                payload: 'No two charging profiles with the same stack level and purpose can be valid at the same time.',
              };
            }
          }
        }
      }

      const acPhaseSwitchingSupported =
        (await repos.deviceModelRepository?.readAllByQuerystring?.(tenantId, {
          tenantId,
          ocppConnectionName: id,
          component_evse_id: body.evseId,
          component_name: 'SmartChargingCtrlr',
          variable_name: 'ACPhaseSwitchingSupported',
          type: 'Actual',
        })) || [];
      const rateUnitMemberList = await getRateUnitMemberList(repos, tenantId);

      if (Array.isArray(cp.chargingSchedule)) {
        for (const chargingSchedule of cp.chargingSchedule) {
          if (
            Array.isArray(chargingSchedule.chargingSchedulePeriod) &&
            chargingSchedule.chargingSchedulePeriod[0]?.startPeriod !== 0
          ) {
            return {
              success: false,
              payload:
                `ChargingSchedule ${chargingSchedule.id}: ` +
                `The startPeriod of the first chargingSchedulePeriod SHALL be 0.`,
            };
          }
          if (cp.chargingProfileKind === 'Absolute' || cp.chargingProfileKind === 'Recurring') {
            if (!chargingSchedule.startSchedule) {
              return {
                success: false,
                payload:
                  `ChargingSchedule ${chargingSchedule.id}: ` +
                  `startSchedule SHALL be set when chargingProfileKind is Absolute or Recurring.`,
              };
            }
          } else if (cp.chargingProfileKind === 'Relative') {
            if (chargingSchedule.startSchedule) {
              return {
                success: false,
                payload:
                  `ChargingSchedule ${chargingSchedule.id}: ` +
                  `startSchedule SHALL be absent when chargingProfileKind is Relative.`,
              };
            }
          }
          if (rateUnitMemberList && !rateUnitMemberList.has(chargingSchedule.chargingRateUnit)) {
            return {
              success: false,
              payload:
                `ChargingSchedule ${chargingSchedule.id}: ` +
                `chargingRateUnit SHALL be one of ${JSON.stringify(Array.from(rateUnitMemberList))}.`,
            };
          }
          if (Array.isArray(chargingSchedule.chargingSchedulePeriod)) {
            chargingSchedule.chargingSchedulePeriod.sort((p1, p2) => p1.startPeriod - p2.startPeriod);
            for (const period of chargingSchedule.chargingSchedulePeriod) {
              if (period.phaseToUse) {
                if (period.numberPhases !== 1) {
                  return {
                    success: false,
                    payload: 'chargingSchedulePeriod with phaseToUse requires numberPhases=1',
                  };
                }
                if (!acPhaseSwitchingSupported.length) {
                  return {
                    success: false,
                    payload: `phaseToUse not allowed if AC phase switching is not supported by station ${id}.`,
                  };
                }
              }
            }
          }
        }
      }
      await repos.chargingProfileRepository?.createOrUpdateChargingProfile?.(
        tenantId,
        cp,
        id,
        body.evseId,
        'CSO',
      );
      return mod.sendCall(id, tenantId, protocol, OCPP_CallAction.SetChargingProfile, body, callbackUrl);
    }),
  );
}

async function handleGetCompositeSchedule(repos, mod, identifiers, tenantId, protocol, body, callbackUrl) {
  return Promise.all(
    identifiers.map(async (id) => {
      if (body.evseId !== 0) {
        const evse = await repos.deviceModelRepository?.findEvseByIdAndConnectorId?.(
          tenantId,
          body.evseId,
          null,
        );
        if (!evse) {
          return {
            success: false,
            payload: `EVSE ${body.evseId} not found for station ${id}.`,
          };
        }
      }
      if (body.chargingRateUnit) {
        const rateUnitMemberList = await getRateUnitMemberList(repos, tenantId);
        if (rateUnitMemberList && !rateUnitMemberList.has(body.chargingRateUnit)) {
          return {
            success: false,
            payload: `chargingRateUnit SHALL be one of [${Array.from(rateUnitMemberList)}].`,
          };
        }
      }
      return mod.sendCall(id, tenantId, protocol, OCPP_CallAction.GetCompositeSchedule, body, callbackUrl);
    }),
  );
}

export async function dispatchOcppAction({
  repos,
  modules,
  moduleKey,
  protocol,
  action,
  identifiers,
  tenantId,
  body,
  query,
  callbackUrl,
}) {
  const mod = modules[moduleKey];
  const isV2 = protocol === OCPPVersion.OCPP2_0_1 || protocol === OCPPVersion.OCPP2_1;

  if (protocol === OCPPVersion.OCPP1_6) {
    if (action === OCPP_CallAction.TriggerMessage) {
      if (body.connectorId !== undefined && body.connectorId !== null && Number(body.connectorId) <= 0) {
        return [{ success: false, payload: 'connectorId should be either omitted or greater than 0.' }];
      }
    }
    if (action === OCPP_CallAction.ChangeConfiguration) {
      return handleOcpp16ChangeConfiguration(repos, mod, identifiers, tenantId, body, callbackUrl);
    }
    if (action === OCPP_CallAction.GetConfiguration) {
      return handleOcpp16GetConfiguration(repos, mod, identifiers, tenantId, body, callbackUrl);
    }
    if (action === OCPP_CallAction.SignedUpdateFirmware) {
      // Preserve Old @citrineos/base OCPPValidator omission of SignedUpdateFirmware from OCPP1_6_CALL_SCHEMA_RECORD
      throw new Error('Invalid message format');
    }
  }

  if (isV2 && moduleKey === 'certificates') {
    if (action === OCPP_CallAction.InstallCertificate) {
      return Promise.all(
        identifiers.map(async (id) => {
          await mod.installCertificateHelperService?.prepareToInstallCertificate?.(
            tenantId,
            id,
            body.certificate,
            body.certificateType,
          );
          return mod.sendCall(id, tenantId, protocol, action, body, callbackUrl);
        }),
      );
    }
    if (action === OCPP_CallAction.DeleteCertificate) {
      return Promise.all(
        identifiers.map(async (id) => {
          const h = body.certificateHashData;
          if (repos.deleteCertificateAttemptRepository) {
            const existing = await repos.deleteCertificateAttemptRepository.readOnlyOneByQuery(tenantId, {
              where: {
                ocppConnectionName: id,
                hashAlgorithm: h.hashAlgorithm,
                issuerNameHash: h.issuerNameHash,
                issuerKeyHash: h.issuerKeyHash,
                serialNumber: h.serialNumber,
                status: null,
              },
            });
            if (!existing) {
              await repos.deleteCertificateAttemptRepository.create({
                tenantId,
                ocppConnectionName: id,
                hashAlgorithm: h.hashAlgorithm,
                issuerNameHash: h.issuerNameHash,
                issuerKeyHash: h.issuerKeyHash,
                serialNumber: h.serialNumber,
              });
            }
          }
          return mod.sendCall(id, tenantId, protocol, action, body, callbackUrl);
        }),
      );
    }
  }

  if (isV2 && action === OCPP_CallAction.SetNetworkProfile) {
    const correlationId = crypto.randomUUID();
    if (repos.setNetworkProfileRepository) {
      await Promise.all(
        identifiers.map((id) =>
          repos.setNetworkProfileRepository.create({
            tenantId,
            ocppConnectionName: id,
            correlationId,
            configurationSlot: body.configurationSlot,
            websocketServerConfigId: query?.websocketServerConfigId || null,
            apn: body.connectionData?.apn ? JSON.stringify(body.connectionData.apn) : null,
            vpn: body.connectionData?.vpn ? JSON.stringify(body.connectionData.vpn) : null,
            ocppVersion: body.connectionData?.ocppVersion || null,
            ocppTransport: body.connectionData?.ocppTransport || null,
            ocppCsmsUrl: body.connectionData?.ocppCsmsUrl || null,
            messageTimeout: body.connectionData?.messageTimeout ?? null,
            securityProfile: body.connectionData?.securityProfile ?? null,
            ocppInterface: body.connectionData?.ocppInterface || null,
          }),
        ),
      );
    }
    return Promise.all(
      identifiers.map((id) => mod.sendCall(id, tenantId, protocol, action, body, callbackUrl, correlationId)),
    );
  }

  if (isV2 && action === OCPP_CallAction.SetDisplayMessage) {
    const languageTag = body?.message?.message?.language;
    if (languageTag && !validateLanguageTag(languageTag)) {
      return [{ success: false, payload: 'Language shall be specified as RFC-5646 tags, example: en-US for US English.' }];
    }
    const payload = body?.message && !body.message.startDateTime
      ? { ...body, message: { ...body.message, startDateTime: new Date().toISOString() } }
      : body;
    return Promise.all(
      identifiers.map((id) => mod.sendCall(id, tenantId, protocol, action, payload, callbackUrl)),
    );
  }

  if (isV2 && moduleKey === 'evdriver') {
    if (action === OCPP_CallAction.RequestStartTransaction) {
      const results = [];
      for (const id of identifiers) {
        if (protocol === OCPPVersion.OCPP2_1 && body.customData?.transactionLimit) {
          await mod?._cache?.set?.(
            `remotestart:${tenantId}:${id}:${body.remoteStartId}`,
            JSON.stringify(body.customData.transactionLimit),
            CacheNamespace.Other,
            300,
          ).catch(() => {});
        }
        let payloadMessage;
        if (body.chargingProfile) {
          const chargingProfile = { ...body.chargingProfile };
          if (chargingProfile.chargingProfilePurpose !== 'TxProfile') {
            results.push({
              success: false,
              payload: 'The Purpose of the ChargingProfile SHALL always be TxProfile.',
            });
            continue;
          }
          if (chargingProfile.transactionId) {
            chargingProfile.transactionId = undefined;
          }
          try {
            await validateChargingProfileType(
              chargingProfile,
              tenantId,
              id,
              repos.deviceModelRepository,
              repos.chargingProfileRepository,
              repos.transactionEventRepository,
              console,
              body.evseId,
            );
            const smartEnabled =
              (await repos.deviceModelRepository?.readAllByQuerystring?.(tenantId, {
                component_name: 'SmartChargingCtrlr',
                variable_name: 'Enabled',
                tenantId,
                ocppConnectionName: id,
              })) || [];
            if (smartEnabled.length > 0 && smartEnabled[0].value === 'false') {
              payloadMessage = `SmartCharging is not enabled on charger ${id}. The charging profile will be ignored.`;
            } else {
              await repos.chargingProfileRepository?.createOrUpdateChargingProfile?.(
                tenantId,
                chargingProfile,
                id,
                body.evseId,
              );
            }
          } catch (error) {
            results.push({
              success: false,
              payload: error instanceof Error ? error.message : JSON.stringify(error),
            });
            continue;
          }
        }
        try {
          const confirmation = await mod.sendCall(id, tenantId, protocol, action, body, callbackUrl);
          results.push({
            success: confirmation.success,
            payload: payloadMessage || confirmation.payload,
          });
        } catch (error) {
          results.push({
            success: false,
            payload: error instanceof Error ? error.message : JSON.stringify(error),
          });
        }
      }
      return results;
    }
    if (action === OCPP_CallAction.CancelReservation) {
      try {
        if (repos.reservationRepository) {
          const rows = await Promise.all(
            identifiers.map((id) =>
              repos.reservationRepository.readOnlyOneByQuery(tenantId, {
                where: { id: body.reservationId, ocppConnectionName: id, tenantId },
              }),
            ),
          );
          const missing = identifiers.filter((_, idx) => !rows[idx]);
          if (missing.length > 0) {
            throw new Error(`Reservation ${body.reservationId} not found for station IDs: ${missing.join(', ')}.`);
          }
        }
        return await Promise.all(
          identifiers.map((id) => mod.sendCall(id, tenantId, protocol, action, body, callbackUrl)),
        );
      } catch (error) {
        const msg = error instanceof Error ? error.message : JSON.stringify(error);
        return identifiers.map(() => ({ success: false, payload: msg }));
      }
    }
    if (action === OCPP_CallAction.ReserveNow) {
      const results = [];
      for (const id of identifiers) {
        try {
          if (repos.reservationRepository?.createOrUpdateReservation) {
            const stored = await repos.reservationRepository.createOrUpdateReservation(tenantId, body, id, false);
            if (!stored) {
              results.push({ success: false, payload: `Reservation could not be stored for station: ${id}.` });
              continue;
            }
          }
          results.push(await mod.sendCall(id, tenantId, protocol, action, body, callbackUrl));
        } catch (error) {
          results.push({
            success: false,
            payload: error instanceof Error ? error.message : JSON.stringify(error),
          });
        }
      }
      return results;
    }
    if (action === OCPP_CallAction.SendLocalList) {
      const results = [];
      for (const id of identifiers) {
        try {
          const correlationId = crypto.randomUUID();
          if (mod?.localAuthListService?.persistSendLocalListForStationIdAndCorrelationIdAndSendLocalListRequest) {
            await mod.localAuthListService.persistSendLocalListForStationIdAndCorrelationIdAndSendLocalListRequest(
              tenantId,
              id,
              correlationId,
              body,
            );
          } else if (repos.localAuthListRepository?.createSendLocalListFromRequestData) {
            await repos.localAuthListRepository.createSendLocalListFromRequestData(
              tenantId,
              id,
              correlationId,
              body.updateType,
              body.versionNumber,
              body.localAuthorizationList ?? [],
            );
          }
          results.push(await mod.sendCall(id, tenantId, protocol, action, body, callbackUrl, correlationId));
        } catch (error) {
          results.push({
            success: false,
            payload: error instanceof Error ? error.message : JSON.stringify(error),
          });
        }
      }
      return results;
    }
  }

  if (isV2 && moduleKey === 'monitoring') {
    if (action === OCPP_CallAction.SetVariables) {
      const confirmations = [];
      for (const id of identifiers) {
        try {
          const list = body.setVariableData || [];
          await repos.deviceModelRepository.createOrUpdateBySetVariablesDataAndStationId(
            tenantId,
            list,
            id,
            new Date().toISOString(),
          );
          const itemsPerMessage = await getItemsPerMessage(
            mod,
            'DeviceDataCtrlr',
            OCPP_CallAction.SetVariables,
            tenantId,
            id,
            list.length,
          );
          confirmations.push(
            ...(await processBatches(mod, id, tenantId, protocol, action, { setVariableData: list }, 'setVariableData', itemsPerMessage, callbackUrl)),
          );
        } catch (error) {
          confirmations.push({ success: false, payload: error instanceof Error ? error.message : String(error) });
        }
      }
      return confirmations;
    }
    const batchMap = {
      [OCPP_CallAction.ClearVariableMonitoring]: ['MonitoringCtrlr', 'id', () => body.id || []],
      [OCPP_CallAction.GetVariables]: ['DeviceDataCtrlr', 'getVariableData', () => body.getVariableData || []],
      [OCPP_CallAction.SetVariableMonitoring]: ['MonitoringCtrlr', 'setMonitoringData', () => body.setMonitoringData || []],
    };
    if (batchMap[action]) {
      const [controller, dataKey, getList] = batchMap[action];
      const confirmations = [];
      for (const id of identifiers) {
        try {
          const maxBytes = await getMaxBytes(mod, controller, action, tenantId, id);
          if (maxBytes && getSizeOfRequest(body) > maxBytes) {
            throw new Error(`The request size exceeds the limit of ${maxBytes} bytes for identifier ${id}.`);
          }
          const list = getList();
          if (action === OCPP_CallAction.SetVariableMonitoring && repos.deviceModelRepository && repos.variableMonitoringRepository) {
            for (const data of list) {
              const [component, variable] = await repos.deviceModelRepository.findComponentAndVariable(
                tenantId,
                data.component,
                data.variable,
              );
              const varChars = await repos.deviceModelRepository.findVariableCharacteristicsByVariableNameAndVariableInstance(
                tenantId,
                data.variable?.name,
                data.variable?.instance ?? null,
              );
              if (
                data.type === 'Delta' &&
                varChars?.dataType !== 'decimal' &&
                varChars?.dataType !== 'integer'
              ) {
                data.value = 1;
              }
              if (component && variable) {
                await repos.variableMonitoringRepository.createOrUpdateBySetMonitoringDataTypeAndStationId(
                  tenantId,
                  data,
                  component.id,
                  variable.id,
                  id,
                );
              }
            }
          }
          const itemsPerMessage = await getItemsPerMessage(mod, controller, action, tenantId, id, list.length);
          confirmations.push(
            ...(await processBatches(mod, id, tenantId, protocol, action, { [dataKey]: list }, dataKey, itemsPerMessage, callbackUrl)),
          );
        } catch (error) {
          confirmations.push({ success: false, payload: error instanceof Error ? error.message : String(error) });
        }
      }
      return confirmations;
    }
  }

  if (isV2 && moduleKey === 'reporting') {
    if (action === OCPP_CallAction.GetReport) {
      const id = identifiers[0];
      const maxBytes = await getMaxBytes(mod, 'DeviceDataCtrlr', OCPP_CallAction.GetReport, tenantId, id);
      if (maxBytes && getSizeOfRequest(body) > maxBytes) {
        return { success: false, payload: `The request is too big. The max size is ${maxBytes} bytes.` };
      }
      const componentVariables = body.componentVariable;
      // Preserve Old TypeError when componentVariable is undefined + single-object return shape
      if (componentVariables.length === 0) {
        return mod.sendCall(id, tenantId, protocol, action, body, callbackUrl);
      }
      const itemsPerMessage = await getItemsPerMessage(mod, 'DeviceDataCtrlr', OCPP_CallAction.GetReport, tenantId, id, componentVariables.length);
      const confirmations = [];
      for (const [idx, batch] of getBatches(componentVariables, itemsPerMessage)) {
        try {
          const r = await mod.sendCall(id, tenantId, protocol, action, { ...body, componentVariable: batch }, callbackUrl);
          confirmations.push({ success: r.success, batch: `[${idx}:${idx + batch.length}]`, message: `${r.payload}` });
        } catch (error) {
          confirmations.push({ success: false, batch: `[${idx}:${idx + batch.length}]`, message: `${error}` });
        }
      }
      return { success: true, payload: confirmations };
    }
    if (action === OCPP_CallAction.GetMonitoringReport) {
      const id = identifiers[0];
      const componentVariable = body.componentVariable;
      const monitoringCriteria = body.monitoringCriteria;
      // Preserve Old TypeError when arrays are undefined + single-object return shape
      if (componentVariable.length === 0 && monitoringCriteria.length === 0) {
        return mod.sendCall(id, tenantId, protocol, action, body, callbackUrl);
      }
      const itemsPerMessage = await getItemsPerMessage(mod, 'DeviceDataCtrlr', OCPP_CallAction.GetReport, tenantId, id, componentVariable.length);
      const confirmations = [];
      for (const [idx, batch] of getBatches(componentVariable, itemsPerMessage)) {
        try {
          const r = await mod.sendCall(id, tenantId, protocol, action, { ...body, componentVariable: batch }, callbackUrl);
          confirmations.push({ success: r.success, batch: `[${idx}:${idx + batch.length}]`, message: `${r.payload}` });
        } catch (error) {
          confirmations.push({ success: false, batch: `[${idx}:${idx + batch.length}]`, message: `${error}` });
        }
      }
      return { success: true, payload: confirmations };
    }
  }

  if (isV2 && moduleKey === 'smartcharging') {
    if (action === OCPP_CallAction.ClearChargingProfile) {
      return handleClearChargingProfile(mod, identifiers, tenantId, protocol, body, callbackUrl);
    }
    if (action === OCPP_CallAction.GetChargingProfiles) {
      return handleGetChargingProfiles(repos, mod, identifiers, tenantId, protocol, body, callbackUrl);
    }
    if (action === OCPP_CallAction.SetChargingProfile) {
      return handleSetChargingProfile(repos, mod, identifiers, tenantId, protocol, body, callbackUrl);
    }
    if (action === OCPP_CallAction.GetCompositeSchedule) {
      return handleGetCompositeSchedule(repos, mod, identifiers, tenantId, protocol, body, callbackUrl);
    }
  }

  if (protocol === OCPPVersion.OCPP2_1 && moduleKey === 'transactions' && action === OCPP_CallAction.SetDefaultTariff) {
    const validation = validateTariffConditionsTimeFields(body.tariff);
    if (!validation.isValid) {
      return [{ success: false, payload: validation.errorMessage }];
    }
  }

  return Promise.all(
    identifiers.map((id) => mod.sendCall(id, tenantId, protocol, action, body, callbackUrl)),
  );
}
