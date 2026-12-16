import EventEmitter from 'node:events';
import {
  Op,
  buildSelect,
  buildInsert,
  buildUpdate,
  buildDelete,
  hasDbPool,
  query,
  queryOne,
  queryAll,
  quoteIdent,
} from '../db/index.js';

const TABLE_SCHEMA_CACHE = new Map();
const INT_DATA_TYPES = new Set(['integer', 'bigint', 'smallint']);

export class BaseRepository extends EventEmitter {
  constructor({
    tableName,
    primaryKey = 'id',
    hasTenantId = true,
    hasTimestamps = true,
    resolveStationId = false,
    softDeleteWhere = null,
    defaultColumns = null,
    logger = console,
  }) {
    super();
    this.tableName = tableName;
    this.primaryKey = primaryKey;
    this.hasTenantId = hasTenantId;
    this.hasTimestamps = hasTimestamps;
    this.resolveStationId = resolveStationId;
    this.softDeleteWhere = softDeleteWhere;
    this.defaultColumns = defaultColumns;
    this.logger = logger;
  }

  _resolveColumns(options = {}) {
    if (Array.isArray(options.columns) && options.columns.length > 0) return options.columns;
    if (Array.isArray(options.attributes) && options.attributes.length > 0) return options.attributes;
    return this.defaultColumns || undefined;
  }

  _mergeDefaultScope(where = {}, unscoped = false) {
    if (unscoped || !this.softDeleteWhere) return { ...where };
    return { [Op.and]: [this.softDeleteWhere, where] };
  }

  async _getTableSchema(tx = null) {
    if (!hasDbPool()) return null;
    if (TABLE_SCHEMA_CACHE.has(this.tableName)) {
      return TABLE_SCHEMA_CACHE.get(this.tableName);
    }
    try {
      const rows = await queryAll(
        `SELECT column_name, data_type
           FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = $1`,
        [this.tableName],
        tx,
      );
      const validRows = (rows || []).filter(
        (r) => typeof r?.column_name === 'string' && r.column_name.length > 0 && typeof r?.data_type === 'string',
      );
      if (validRows.length === 0) return null;
      const columns = new Map(validRows.map((r) => [r.column_name, r.data_type]));
      const pkType = columns.get(this.primaryKey) || null;
      const entry = { columns, pkType };
      TABLE_SCHEMA_CACHE.set(this.tableName, entry);
      return entry;
    } catch {
      return null;
    }
  }

  _filterKnownColumns(obj, schema) {
    if (!schema || !schema.columns || schema.columns.size === 0) return { ...obj };
    const filtered = {};
    for (const [k, v] of Object.entries(obj)) {
      if (schema.columns.has(k)) filtered[k] = v;
    }
    return filtered;
  }

  _isInvalidIntPk(id, schema) {
    if (!schema || !INT_DATA_TYPES.has(schema.pkType)) return false;
    return !/^-?\d+$/.test(String(id ?? ''));
  }

  async _applyBeforeCreate(data, tx) {
    const row = { ...data };
    if (this.hasTenantId && (row.tenantId === undefined || row.tenantId === null)) {
      row.tenantId = 1;
    }
    if (this.hasTimestamps) {
      const now = new Date();
      if (row.createdAt === undefined) row.createdAt = now;
      if (row.updatedAt === undefined) row.updatedAt = now;
    }
    if (this.resolveStationId && !row.stationId && row.ocppConnectionName) {
      const st = await queryOne(
        'SELECT "id" FROM "ChargingStations" WHERE "ocppConnectionName" = $1 AND "tenantId" = $2 LIMIT 1',
        [row.ocppConnectionName, row.tenantId ?? 1],
        tx,
      );
      if (st) row.stationId = st.id;
    }
    const schema = await this._getTableSchema(tx);
    return this._filterKnownColumns(row, schema);
  }

  async findByPk(id, options = {}) {
    if (id === undefined || id === null || id === '') return null;
    const schema = await this._getTableSchema(options.transaction || null);
    if (this._isInvalidIntPk(id, schema)) return null;
    const where = this._mergeDefaultScope({ [this.primaryKey]: id }, options.unscoped);
    const { sql, params } = buildSelect(this.tableName, {
      where,
      columns: this._resolveColumns(options),
      limit: 1,
      forUpdate: options.forUpdate,
    });
    return queryOne(sql, params, options.transaction || null);
  }

  async findOne(options = {}) {
    const where = this._mergeDefaultScope(options.where || {}, options.unscoped);
    const { sql, params } = buildSelect(this.tableName, {
      where,
      columns: this._resolveColumns(options),
      orderBy: options.orderBy ?? options.order,
      limit: 1,
      forUpdate: options.forUpdate,
    });
    return queryOne(sql, params, options.transaction || null);
  }

  async findAll(options = {}) {
    const where = this._mergeDefaultScope(options.where || {}, options.unscoped);
    const { sql, params } = buildSelect(this.tableName, {
      where,
      columns: this._resolveColumns(options),
      orderBy: options.orderBy ?? options.order,
      limit: options.limit,
      offset: options.offset,
      forUpdate: options.forUpdate,
    });
    return queryAll(sql, params, options.transaction || null);
  }

  async findAndCountAll(options = {}) {
    const countOpts = {
      where: options.where || {},
      unscoped: options.unscoped,
      transaction: options.transaction,
    };
    if (options.transaction) {
      const rows = await this.findAll(options);
      const count = await this.count(countOpts);
      return { rows, count };
    }
    const [rows, count] = await Promise.all([this.findAll(options), this.count(countOpts)]);
    return { rows, count };
  }

  async count(options = {}) {
    const where = this._mergeDefaultScope(options.where || {}, options.unscoped);
    const built = buildSelect(this.tableName, { where });
    const countExpr =
      options.distinct && options.col
        ? `COUNT(DISTINCT ${quoteIdent(options.col)})::int AS cnt`
        : 'COUNT(*)::int AS cnt';
    const hasWhere = built.sql.includes(' WHERE ');
    const whereSql = hasWhere
      ? built.sql.replace(/^SELECT \* FROM/, `SELECT ${countExpr} FROM`)
      : `SELECT ${countExpr} FROM ${quoteIdent(this.tableName)}`;
    const params = hasWhere ? built.params : [];
    const row = await queryOne(whereSql, params, options.transaction || null);
    return Number(row?.cnt ?? 0);
  }

  async max(column, options = {}) {
    const where = this._mergeDefaultScope(options.where || {}, options.unscoped);
    const built = buildSelect(this.tableName, { where });
    const sql = built.sql.replace(/^SELECT \* FROM/, `SELECT MAX(${quoteIdent(column)}) AS max_val FROM`);
    const row = await queryOne(sql, built.params, options.transaction || null);
    return row?.max_val ?? null;
  }

  async create(data, options = {}) {
    const prepared = await this._applyBeforeCreate(data, options.transaction || null);
    const { sql, params } = buildInsert(this.tableName, prepared, {
      onConflict: options.onConflict,
    });
    const row = await queryOne(sql, params, options.transaction || null);
    if (row) this.emit('created', [row]);
    return row;
  }

  async updateByPk(id, data, options = {}) {
    const schema = await this._getTableSchema(options.transaction || null);
    if (this._isInvalidIntPk(id, schema)) return undefined;
    const rawPatch = { ...data };
    if (this.hasTimestamps && rawPatch.updatedAt === undefined) {
      rawPatch.updatedAt = new Date();
    }
    const patch = this._filterKnownColumns(rawPatch, schema);
    if (Object.keys(patch).length === 0) return this.findByPk(id, options);
    const where = { [this.primaryKey]: id };
    if (options.tenantId !== undefined && this.hasTenantId) {
      where.tenantId = options.tenantId;
    }
    const { sql, params } = buildUpdate(this.tableName, patch, where);
    const row = await queryOne(sql, params, options.transaction || null);
    if (row) this.emit('updated', [row]);
    return row || undefined;
  }

  async updateAll(data, where, options = {}) {
    const schema = await this._getTableSchema(options.transaction || null);
    const rawPatch = { ...data };
    if (this.hasTimestamps && rawPatch.updatedAt === undefined) {
      rawPatch.updatedAt = new Date();
    }
    const patch = this._filterKnownColumns(rawPatch, schema);
    if (Object.keys(patch).length === 0) return [];
    const { sql, params } = buildUpdate(this.tableName, patch, where);
    const rows = await queryAll(sql, params, options.transaction || null);
    if (rows.length > 0) this.emit('updated', rows);
    return rows;
  }

  async deleteAll(where, options = {}) {
    const { sql, params } = buildDelete(this.tableName, where, { returning: true });
    const rows = await queryAll(sql, params, options.transaction || null);
    if (rows.length > 0) this.emit('deleted', rows);
    return rows;
  }

  // CitrineOS CrudRepository compatible methods
  async readByKey(_tenantId, key, options = {}) {
    const row = await this.findByPk(key, options);
    return row || undefined;
  }

  async readAllByQuery(tenantId, queryOpts = {}) {
    const where = { ...(queryOpts.where || {}) };
    if (this.hasTenantId && tenantId !== undefined && where.tenantId === undefined) {
      where.tenantId = tenantId;
    }
    return this.findAll({ ...queryOpts, where });
  }

  async readOnlyOneByQuery(tenantId, queryOpts = {}) {
    const where = { ...(queryOpts.where || {}) };
    if (this.hasTenantId && tenantId !== undefined && where.tenantId === undefined) {
      where.tenantId = tenantId;
    }
    const row = await this.findOne({ ...queryOpts, where });
    return row || undefined;
  }

  async readOrCreateByQuery(tenantId, queryOpts = {}) {
    const existing = await this.readOnlyOneByQuery(tenantId, queryOpts);
    if (existing) return [existing, false];
    const defaults = { ...(queryOpts.where || {}), ...(queryOpts.defaults || {}) };
    if (this.hasTenantId && defaults.tenantId === undefined) {
      defaults.tenantId = tenantId;
    }
    const created = await this.create(defaults, { transaction: queryOpts.transaction });
    return [created, true];
  }

  async existsByKey(_tenantId, key, options = {}) {
    const row = await this.findByPk(key, options);
    return row !== null;
  }

  async existByQuery(tenantId, queryOpts = {}) {
    const where = { ...(queryOpts.where || {}) };
    if (this.hasTenantId && tenantId !== undefined && where.tenantId === undefined) {
      where.tenantId = tenantId;
    }
    return this.count({ where, transaction: queryOpts.transaction });
  }

  async updateByKey(tenantId, value, key, options = {}) {
    const safeValue = { ...value };
    delete safeValue.tenantId;
    return this.updateByPk(key, safeValue, { ...options, tenantId });
  }

  async updateAllByQuery(tenantId, value, queryOpts = {}) {
    const safeValue = { ...value };
    delete safeValue.tenantId;
    const where = { ...(queryOpts.where || {}) };
    if (this.hasTenantId && tenantId !== undefined && where.tenantId === undefined) {
      where.tenantId = tenantId;
    }
    return this.updateAll(safeValue, where, { transaction: queryOpts.transaction });
  }

  async deleteByKey(tenantId, key, options = {}) {
    const where = { [this.primaryKey]: key };
    if (this.hasTenantId && tenantId !== undefined) where.tenantId = tenantId;
    const rows = await this.deleteAll(where, options);
    return rows[0] || undefined;
  }

  async deleteAllByQuery(tenantId, queryOpts = {}) {
    const where = { ...(queryOpts.where || {}) };
    if (this.hasTenantId && tenantId !== undefined && where.tenantId === undefined) {
      where.tenantId = tenantId;
    }
    return this.deleteAll(where, { transaction: queryOpts.transaction });
  }

  async readNextValue(_tenantId, columnName, queryOpts = {}, startValue = 1) {
    const maxVal = await this.max(columnName, queryOpts);
    if (maxVal === null || maxVal === undefined) return startValue;
    return Number(maxVal) + 1;
  }

  async rawSelect(sql, params = [], client = null) {
    return queryAll(sql, params, client);
  }

  async rawQuery(sql, params = [], client = null) {
    return query(sql, params, client);
  }
}
