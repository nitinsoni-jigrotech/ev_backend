import { BaseRepository } from '../../common/models/BaseRepository.js';
import { Op, queryAll, queryOne, withTransaction } from '../../common/db/index.js';
import { CryptoUtils } from '../../common/utils/crypto.js';

export class DeviceModelRepository extends BaseRepository {
  constructor(logger = console) {
    super({
      tableName: 'VariableAttributes',
      primaryKey: 'id',
      hasTenantId: true,
      resolveStationId: true,
      logger,
    });
    this.component = new BaseRepository({ tableName: 'Components', primaryKey: 'id', hasTenantId: true, logger });
    this.variable = new BaseRepository({ tableName: 'Variables', primaryKey: 'id', hasTenantId: true, logger });
    this.componentVariable = new BaseRepository({
      tableName: 'ComponentVariables',
      primaryKey: 'id',
      hasTenantId: true,
      logger,
    });
    this.evseType = new BaseRepository({
      tableName: 'EvseTypes',
      primaryKey: 'databaseId',
      hasTenantId: true,
      logger,
    });
    this.variableCharacteristics = new BaseRepository({
      tableName: 'VariableCharacteristics',
      primaryKey: 'id',
      hasTenantId: true,
      logger,
    });
    this.variableStatus = new BaseRepository({
      tableName: 'VariableStatuses',
      primaryKey: 'id',
      hasTenantId: true,
      logger,
    });
  }

  async findEvseByIdAndConnectorId(tenantId, id, connectorId) {
    const row = await queryOne(
      `SELECT * FROM "EvseTypes"
       WHERE "tenantId" = $1 AND "id" = $2
         AND "connectorId" IS NOT DISTINCT FROM $3
       LIMIT 1`,
      [tenantId, id, connectorId ?? null],
    );
    return row || undefined;
  }

  async findComponentAndVariable(tenantId, componentType, variableType) {
    let comp = null;
    if (componentType) {
      let evseDbId = null;
      if (componentType.evse) {
        const ev = await this.findEvseByIdAndConnectorId(
          tenantId,
          componentType.evse.id,
          componentType.evse.connectorId ?? null,
        );
        evseDbId = ev?.databaseId ?? null;
      }
      comp = await queryOne(
        `SELECT * FROM "Components"
         WHERE "tenantId" = $1 AND "name" = $2
           AND "instance" IS NOT DISTINCT FROM $3
           AND "evseDatabaseId" IS NOT DISTINCT FROM $4
         LIMIT 1`,
        [tenantId, componentType.name, componentType.instance ?? null, evseDbId],
      );
    }
    let variable = null;
    if (variableType) {
      variable = await queryOne(
        `SELECT * FROM "Variables"
         WHERE "tenantId" = $1 AND "name" = $2
           AND "instance" IS NOT DISTINCT FROM $3
         LIMIT 1`,
        [tenantId, variableType.name, variableType.instance ?? null],
      );
    }
    return [comp || undefined, variable || undefined];
  }

  async findOrCreateEvseAndComponent(tenantId, componentType, ocppConnectionName = null, tx = null) {
    let evseDbId = null;
    if (componentType?.evse) {
      let ev = await queryOne(
        `SELECT * FROM "EvseTypes" WHERE "tenantId" = $1 AND "id" = $2 AND "connectorId" IS NOT DISTINCT FROM $3 LIMIT 1`,
        [tenantId, componentType.evse.id, componentType.evse.connectorId ?? null],
        tx,
      );
      if (!ev) {
        ev = await this.evseType.create(
          { tenantId, id: componentType.evse.id, connectorId: componentType.evse.connectorId ?? null },
          tx ? { transaction: tx } : {},
        );
      }
      evseDbId = ev.databaseId;
    }

    let comp = await queryOne(
      `SELECT * FROM "Components"
       WHERE "tenantId" = $1 AND "name" = $2
         AND "instance" IS NOT DISTINCT FROM $3
         AND "evseDatabaseId" IS NOT DISTINCT FROM $4
       LIMIT 1`,
      [tenantId, componentType.name, componentType.instance ?? null, evseDbId],
      tx,
    );
    let compCreated = false;
    if (!comp) {
      comp = await this.component.create(
        {
          tenantId,
          name: componentType.name,
          instance: componentType.instance ?? null,
          evseDatabaseId: evseDbId,
        },
        tx ? { transaction: tx } : {},
      );
      compCreated = true;
    }

    if (compCreated && ocppConnectionName) {
      for (const defaultVarName of ['Present', 'Available', 'Enabled']) {
        let defVar = await queryOne(
          `SELECT * FROM "Variables" WHERE "tenantId" = $1 AND "name" = $2 AND "instance" IS NULL LIMIT 1`,
          [tenantId, defaultVarName],
          tx,
        );
        if (!defVar) {
          defVar = await this.variable.create(
            { tenantId, name: defaultVarName, instance: null },
            tx ? { transaction: tx } : {},
          );
        }
        const defLink = await queryOne(
          `SELECT 1 FROM "ComponentVariables" WHERE "componentId" = $1 AND "variableId" = $2 LIMIT 1`,
          [comp.id, defVar.id],
          tx,
        );
        if (!defLink) {
          await this.componentVariable.create(
            { tenantId, componentId: comp.id, variableId: defVar.id },
            tx ? { transaction: tx } : {},
          );
        }
        await this.create(
          {
            tenantId,
            ocppConnectionName,
            variableId: defVar.id,
            componentId: comp.id,
            evseDatabaseId: evseDbId,
            dataType: 'boolean',
            value: 'true',
            mutability: 'ReadOnly',
          },
          tx ? { transaction: tx } : {},
        );
      }
    }

    return comp;
  }

  async findOrCreateEvseAndComponentAndVariable(
    tenantId,
    componentType,
    variableType,
    ocppConnectionName = null,
  ) {
    return withTransaction(async (tx) => {
      const comp = await this.findOrCreateEvseAndComponent(
        tenantId,
        componentType,
        ocppConnectionName,
        tx,
      );

      let variable = await queryOne(
        `SELECT * FROM "Variables" WHERE "tenantId" = $1 AND "name" = $2 AND "instance" IS NOT DISTINCT FROM $3 LIMIT 1`,
        [tenantId, variableType.name, variableType.instance ?? null],
        tx,
      );
      if (!variable) {
        variable = await this.variable.create(
          { tenantId, name: variableType.name, instance: variableType.instance ?? null },
          { transaction: tx },
        );
      }

      const link = await queryOne(
        `SELECT 1 FROM "ComponentVariables" WHERE "componentId" = $1 AND "variableId" = $2 LIMIT 1`,
        [comp.id, variable.id],
        tx,
      );
      if (!link) {
        await this.componentVariable.create(
          { tenantId, componentId: comp.id, variableId: variable.id },
          { transaction: tx },
        );
      }

      return [comp, variable];
    });
  }

  async readAllByQuerystring(tenantId, q = {}) {
    const params = [tenantId];
    const conds = ['va."tenantId" = $1'];
    if (q.ocppConnectionName) {
      params.push(q.ocppConnectionName);
      conds.push(`va."ocppConnectionName" = $${params.length}`);
    }
    if (q.type) {
      if (String(q.type).toUpperCase() === 'NULL') {
        conds.push('va."type" IS NULL');
      } else {
        params.push(q.type);
        conds.push(`va."type" = $${params.length}`);
      }
    }
    if (q.value !== undefined) {
      params.push(q.value);
      conds.push(`va."value" = $${params.length}`);
    }
    if (q.component_name) {
      params.push(q.component_name);
      conds.push(`c."name" = $${params.length}`);
    }
    if (q.component_instance !== undefined) {
      if (q.component_instance === null) {
        conds.push('c."instance" IS NULL');
      } else {
        params.push(q.component_instance);
        conds.push(`c."instance" = $${params.length}`);
      }
    }
    if (q.variable_name) {
      params.push(q.variable_name);
      conds.push(`v."name" = $${params.length}`);
    }
    if (q.variable_instance !== undefined) {
      if (q.variable_instance === null) {
        conds.push('v."instance" IS NULL');
      } else {
        params.push(q.variable_instance);
        conds.push(`v."instance" = $${params.length}`);
      }
    }
    if (q.component_evse_id !== undefined) {
      params.push(Number(q.component_evse_id));
      conds.push(`et."id" = $${params.length}`);
    }
    if (q.component_evse_connectorId !== undefined) {
      params.push(Number(q.component_evse_connectorId));
      conds.push(`et."connectorId" = $${params.length}`);
    }
    if (q.status) {
      params.push(q.status);
      conds.push(
        `EXISTS (SELECT 1 FROM "VariableStatuses" vsf WHERE vsf."variableAttributeId" = va."id" AND vsf."status" = $${params.length})`,
      );
    }

    const rows = await queryAll(
      `SELECT va.*,
              c."name" AS "componentName", c."instance" AS "componentInstance",
              v."name" AS "variableName", v."instance" AS "variableInstance",
              et."id" AS "evseId", et."connectorId" AS "evseConnectorId",
              vc."id" AS "vcId", vc."unit" AS "vcUnit", vc."dataType" AS "vcDataType",
              vc."minLimit" AS "vcMinLimit", vc."maxLimit" AS "vcMaxLimit",
              vc."valuesList" AS "vcValuesList", vc."supportsMonitoring" AS "vcSupportsMonitoring"
       FROM "VariableAttributes" va
       LEFT JOIN "Components" c ON c."id" = va."componentId"
       LEFT JOIN "Variables" v ON v."id" = va."variableId"
       LEFT JOIN "EvseTypes" et ON et."databaseId" = va."evseDatabaseId"
       LEFT JOIN "VariableCharacteristics" vc ON vc."variableId" = v."id"
       WHERE ${conds.join(' AND ')}`,
      params,
    );

    const attrIds = rows.map((r) => r.id).filter(Boolean);
    const statusesByAttr = new Map();
    if (attrIds.length > 0) {
      const statusRows = await queryAll(
        `SELECT * FROM "VariableStatuses" WHERE "variableAttributeId" = ANY($1::int[]) ORDER BY "createdAt" DESC`,
        [attrIds],
      ).catch(() => []);
      for (const s of statusRows) {
        if (!statusesByAttr.has(s.variableAttributeId)) {
          statusesByAttr.set(s.variableAttributeId, []);
        }
        statusesByAttr.get(s.variableAttributeId).push(s);
      }
    }

    return rows.map((r) => {
      const vc = r.vcId
        ? {
            id: r.vcId,
            unit: r.vcUnit,
            dataType: r.vcDataType,
            minLimit: r.vcMinLimit,
            maxLimit: r.vcMaxLimit,
            valuesList: r.vcValuesList,
            supportsMonitoring: r.vcSupportsMonitoring,
          }
        : undefined;
      return {
        ...r,
        component: r.componentName
          ? {
              id: r.componentId,
              name: r.componentName,
              instance: r.componentInstance,
              ...(r.evseId !== null && r.evseId !== undefined
                ? {
                    evse: {
                      id: r.evseId,
                      ...(r.evseConnectorId !== null && r.evseConnectorId !== undefined
                        ? { connectorId: r.evseConnectorId }
                        : {}),
                    },
                  }
                : {}),
            }
          : undefined,
        variable: r.variableName
          ? {
              id: r.variableId,
              name: r.variableName,
              instance: r.variableInstance,
              ...(vc ? { variableCharacteristics: vc } : {}),
            }
          : undefined,
        statuses: statusesByAttr.get(r.id) || [],
      };
    });
  }

  async existByQuerystring(tenantId, q) {
    const rows = await this.readAllByQuerystring(tenantId, q);
    return rows.length;
  }

  async deleteAllByQuerystring(tenantId, q) {
    const rows = await this.readAllByQuerystring(tenantId, q);
    const ids = rows.map((r) => r.id);
    if (ids.length === 0) return [];
    return this.deleteAllByQuery(tenantId, { where: { id: { [Op.in]: ids } } });
  }

  async createOrUpdateDeviceModelByStationId(tenantId, value, ocppConnectionName, isoTimestamp) {
    const attrs = value.variableAttribute || [];
    const attrTypes = attrs.map((a) => a.type ?? 'Actual');
    if (attrTypes.length !== new Set(attrTypes).size) {
      throw new Error('All variable attributes in ReportData must have different types.');
    }

    const [comp, variable] = await this.findOrCreateEvseAndComponentAndVariable(
      tenantId,
      value.component,
      value.variable,
      ocppConnectionName,
    );

    let characteristicsDataType = null;
    if (value.variableCharacteristics) {
      const vcIn = value.variableCharacteristics;
      characteristicsDataType = vcIn.dataType ?? null;
      const vcPayload = {
        tenantId,
        unit: vcIn.unit ?? null,
        dataType: vcIn.dataType,
        minLimit: vcIn.minLimit ?? null,
        maxLimit: vcIn.maxLimit ?? null,
        valuesList: vcIn.valuesList ?? null,
        supportsMonitoring: vcIn.supportsMonitoring ?? false,
        variableId: variable.id,
      };
      const existingVc = await this.variableCharacteristics.readOnlyOneByQuery(tenantId, {
        where: { variableId: variable.id },
      });
      if (existingVc) {
        await this.variableCharacteristics.updateByKey(tenantId, vcPayload, existingVc.id);
      } else {
        await this.variableCharacteristics.create(vcPayload);
      }
    }

    const saved = [];
    for (const attr of attrs) {
      const type = attr.type ?? 'Actual';
      const existing = await this.readOnlyOneByQuery(tenantId, {
        where: {
          ocppConnectionName,
          componentId: comp.id,
          variableId: variable.id,
          type,
        },
      });
      const dataType = characteristicsDataType || existing?.dataType || 'string';
      const rawVal = attr.value;
      const storedVal =
        dataType === 'passwordString' && rawVal ? CryptoUtils.getPasswordHash(rawVal) : rawVal;

      if (existing) {
        saved.push(
          await this.updateByKey(
            tenantId,
            {
              value: storedVal,
              dataType,
              mutability: attr.mutability ?? existing.mutability,
              persistent: attr.persistent ?? existing.persistent,
              constant: attr.constant ?? existing.constant,
              generatedAt: isoTimestamp,
            },
            existing.id,
          ),
        );
      } else {
        saved.push(
          await this.create({
            tenantId,
            ocppConnectionName,
            componentId: comp.id,
            variableId: variable.id,
            evseDatabaseId: comp.evseDatabaseId,
            type,
            dataType,
            value: storedVal,
            mutability: attr.mutability || 'ReadWrite',
            persistent: attr.persistent ?? false,
            constant: attr.constant ?? false,
            generatedAt: isoTimestamp,
          }),
        );
      }
    }
    return saved;
  }

  async createOrUpdateByGetVariablesResultAndStationId(tenantId, results, ocppConnectionName, isoTimestamp) {
    const saved = [];
    for (const res of results || []) {
      const rows = await this.createOrUpdateDeviceModelByStationId(
        tenantId,
        {
          component: { ...res.component },
          variable: { ...res.variable },
          variableAttribute: [{ type: res.attributeType, value: res.attributeValue }],
        },
        ocppConnectionName,
        isoTimestamp,
      );
      const savedAttr = rows[0];
      if (savedAttr) {
        await this.variableStatus.create({
          tenantId,
          value: res.attributeValue ?? null,
          status: res.attributeStatus,
          statusInfo: res.attributeStatusInfo ?? null,
          variableAttributeId: savedAttr.id,
        });
        saved.push(savedAttr);
      }
    }
    return saved;
  }

  async createOrUpdateBySetVariablesDataAndStationId(tenantId, data, ocppConnectionName, isoTimestamp) {
    const saved = [];
    for (const item of data || []) {
      const rows = await this.createOrUpdateDeviceModelByStationId(
        tenantId,
        {
          component: { ...item.component },
          variable: { ...item.variable },
          variableAttribute: [{ type: item.attributeType || 'Actual', value: item.attributeValue }],
        },
        ocppConnectionName,
        isoTimestamp,
      );
      saved.push(...rows);
    }
    return saved;
  }

  async updateResultByStationId(
    tenantId,
    result,
    ocppConnectionName,
    isoTimestamp,
    existingVariableAttribute = null,
  ) {
    let attr = existingVariableAttribute;
    if (!attr) {
      const matches = await this.readAllByQuerystring(tenantId, {
        ocppConnectionName,
        component_name: result.component?.name,
        component_instance: result.component?.instance ?? null,
        variable_name: result.variable?.name,
        variable_instance: result.variable?.instance ?? null,
        type: result.attributeType || 'Actual',
        ...(result.component?.evse?.id !== undefined ? { component_evse_id: result.component.evse.id } : {}),
        ...(result.component?.evse?.connectorId !== undefined
          ? { component_evse_connectorId: result.component.evse.connectorId }
          : {}),
      });
      attr = matches[0];
    }
    if (!attr) {
      throw new Error('Unable to update variable attribute status...');
    }

    await this.variableStatus.create({
      tenantId,
      value: attr.value ?? null,
      status: result.attributeStatus,
      statusInfo: result.attributeStatusInfo ?? null,
      variableAttributeId: attr.id,
    });

    const patch = { generatedAt: isoTimestamp };
    if (result.attributeStatus === 'Accepted') {
      if (attr.value !== undefined) patch.value = attr.value;
    } else {
      const latestAccepted = await queryOne(
        `SELECT * FROM "VariableStatuses"
         WHERE "tenantId" = $1 AND "variableAttributeId" = $2 AND "status" = 'Accepted'
         ORDER BY "createdAt" DESC
         LIMIT 1`,
        [tenantId, attr.id],
      );
      patch.value = latestAccepted?.value ?? null;
    }

    const updated = await this.updateByKey(tenantId, patch, attr.id);
    const statuses = await queryAll(
      `SELECT * FROM "VariableStatuses" WHERE "variableAttributeId" = $1 ORDER BY "createdAt" DESC`,
      [attr.id],
    ).catch(() => []);
    return { ...updated, statuses };
  }

  async readAllSetVariableByStationId(tenantId, ocppConnectionName) {
    const rows = await queryAll(
      `SELECT va.*,
              c."name" AS "componentName", c."instance" AS "componentInstance",
              v."name" AS "variableName", v."instance" AS "variableInstance",
              et."id" AS "evseId", et."connectorId" AS "evseConnectorId"
       FROM "VariableAttributes" va
       LEFT JOIN "Components" c ON c."id" = va."componentId"
       LEFT JOIN "Variables" v ON v."id" = va."variableId"
       LEFT JOIN "EvseTypes" et ON et."databaseId" = va."evseDatabaseId"
       WHERE va."tenantId" = $1
         AND va."ocppConnectionName" = $2
         AND va."bootConfigSetId" IS NOT NULL`,
      [tenantId, ocppConnectionName],
    );
    return rows.map((r) => {
      if (!r.value) {
        throw new Error('Value must be present to generate SetVariableDataType from VariableAttribute');
      }
      return {
        attributeType: r.type,
        attributeValue: r.value,
        component: {
          name: r.componentName,
          instance: r.componentInstance ?? undefined,
          ...(r.evseId !== null && r.evseId !== undefined
            ? {
                evse: {
                  id: r.evseId,
                  ...(r.evseConnectorId !== null && r.evseConnectorId !== undefined
                    ? { connectorId: r.evseConnectorId }
                    : {}),
                },
              }
            : {}),
        },
        variable: {
          name: r.variableName,
          instance: r.variableInstance ?? undefined,
        },
      };
    });
  }

  async findVariableCharacteristicsByVariableNameAndVariableInstance(tenantId, variableName, variableInstance) {
    const row = await queryOne(
      `SELECT vc.*
       FROM "VariableCharacteristics" vc
       INNER JOIN "Variables" v ON v."id" = vc."variableId"
       WHERE vc."tenantId" = $1 AND v."name" = $2
         AND v."instance" IS NOT DISTINCT FROM $3
       LIMIT 1`,
      [tenantId, variableName, variableInstance ?? null],
    );
    return row || undefined;
  }
}
