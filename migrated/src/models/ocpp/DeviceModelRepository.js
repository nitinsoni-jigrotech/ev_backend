import { BaseRepository } from '../BaseRepository.js';
import { Op, queryAll, queryOne, withTransaction } from '../../db/index.js';
import { CryptoUtils } from '../../utils/crypto.js';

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
      hasTimestamps: false,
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

  async findOrCreateEvseAndComponentAndVariable(tenantId, componentType, variableType) {
    return withTransaction(async (tx) => {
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
            { transaction: tx },
          );
        }
        evseDbId = ev.databaseId;
      }

      let comp = await queryOne(
        `SELECT * FROM "Components" WHERE "tenantId" = $1 AND "name" = $2 AND "instance" IS NOT DISTINCT FROM $3 LIMIT 1`,
        [tenantId, componentType.name, componentType.instance ?? null],
        tx,
      );
      if (!comp) {
        comp = await this.component.create(
          { tenantId, name: componentType.name, instance: componentType.instance ?? null, evseDatabaseId: evseDbId },
          { transaction: tx },
        );
      }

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
      params.push(q.type);
      conds.push(`va."type" = $${params.length}`);
    }
    if (q.value !== undefined) {
      params.push(q.value);
      conds.push(`va."value" = $${params.length}`);
    }
    if (q.component_name) {
      params.push(q.component_name);
      conds.push(`c."name" = $${params.length}`);
    }
    if (q.component_instance) {
      params.push(q.component_instance);
      conds.push(`c."instance" = $${params.length}`);
    }
    if (q.variable_name) {
      params.push(q.variable_name);
      conds.push(`v."name" = $${params.length}`);
    }
    if (q.variable_instance) {
      params.push(q.variable_instance);
      conds.push(`v."instance" = $${params.length}`);
    }
    if (q.component_evse_id !== undefined) {
      params.push(Number(q.component_evse_id));
      conds.push(`et."id" = $${params.length}`);
    }
    if (q.component_evse_connectorId !== undefined) {
      params.push(Number(q.component_evse_connectorId));
      conds.push(`et."connectorId" = $${params.length}`);
    }

    const rows = await queryAll(
      `SELECT va.*,
              c."name" AS "componentName", c."instance" AS "componentInstance",
              v."name" AS "variableName", v."instance" AS "variableInstance",
              et."id" AS "evseId", et."connectorId" AS "evseConnectorId"
       FROM "VariableAttributes" va
       LEFT JOIN "Components" c ON c."id" = va."componentId"
       LEFT JOIN "Variables" v ON v."id" = va."variableId"
       LEFT JOIN "EvseTypes" et ON et."databaseId" = va."evseDatabaseId"
       WHERE ${conds.join(' AND ')}`,
      params,
    );

    return rows.map((r) => ({
      ...r,
      component: r.componentName ? { id: r.componentId, name: r.componentName, instance: r.componentInstance } : undefined,
      variable: r.variableName ? { id: r.variableId, name: r.variableName, instance: r.variableInstance } : undefined,
    }));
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
    const [comp, variable] = await this.findOrCreateEvseAndComponentAndVariable(
      tenantId,
      value.component,
      value.variable,
    );
    const saved = [];
    for (const attr of value.variableAttribute || []) {
      const type = attr.type || 'Actual';
      const dataType = value.variableCharacteristics?.dataType || 'string';
      const rawVal = attr.value;
      const storedVal =
        dataType === 'passwordString' && rawVal ? CryptoUtils.getPasswordHash(rawVal) : rawVal;

      const existing = await this.readOnlyOneByQuery(tenantId, {
        where: {
          ocppConnectionName,
          componentId: comp.id,
          variableId: variable.id,
          type,
        },
      });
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
      if (res.attributeStatus !== 'Accepted') continue;
      const rows = await this.createOrUpdateDeviceModelByStationId(
        tenantId,
        {
          component: res.component,
          variable: res.variable,
          variableAttribute: [{ type: res.attributeType || 'Actual', value: res.attributeValue }],
        },
        ocppConnectionName,
        isoTimestamp,
      );
      saved.push(...rows);
    }
    return saved;
  }

  async createOrUpdateBySetVariablesDataAndStationId(tenantId, data, ocppConnectionName, isoTimestamp) {
    const saved = [];
    for (const item of data || []) {
      const rows = await this.createOrUpdateDeviceModelByStationId(
        tenantId,
        {
          component: item.component,
          variable: item.variable,
          variableAttribute: [{ type: item.attributeType || 'Actual', value: item.attributeValue }],
        },
        ocppConnectionName,
        isoTimestamp,
      );
      saved.push(...rows);
    }
    return saved;
  }

  async readAllSetVariableByStationId(tenantId, ocppConnectionName) {
    const rows = await this.readAllByQuerystring(tenantId, { ocppConnectionName });
    return rows
      .filter((r) => r.component && r.variable)
      .map((r) => ({
        attributeType: r.type,
        attributeValue: r.value,
        component: { name: r.component.name, instance: r.component.instance ?? undefined },
        variable: { name: r.variable.name, instance: r.variable.instance ?? undefined },
      }));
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
