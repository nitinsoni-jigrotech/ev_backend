const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function quoteIdent(ident) {
  if (typeof ident !== 'string' || !IDENT_RE.test(ident)) {
    throw new Error(`Unsafe SQL identifier: ${String(ident)}`);
  }
  return `"${ident}"`;
}

export function quoteQualified(ident) {
  const parts = String(ident).split('.');
  return parts.map(quoteIdent).join('.');
}

export const Op = Object.freeze({
  eq: Symbol('eq'),
  ne: Symbol('ne'),
  gt: Symbol('gt'),
  gte: Symbol('gte'),
  lt: Symbol('lt'),
  lte: Symbol('lte'),
  in: Symbol('in'),
  notIn: Symbol('notIn'),
  like: Symbol('like'),
  notLike: Symbol('notLike'),
  iLike: Symbol('iLike'),
  notILike: Symbol('notILike'),
  between: Symbol('between'),
  notBetween: Symbol('notBetween'),
  is: Symbol('is'),
  isNull: Symbol('isNull'),
  notNull: Symbol('notNull'),
  or: Symbol('or'),
  and: Symbol('and'),
});

export function buildWhere(where = {}, startIndex = 1) {
  const params = [];
  let idx = startIndex;

  function compileColVal(qCol, val) {
    if (val === null) return `${qCol} IS NULL`;
    if (Array.isArray(val)) {
      if (val.length === 0) return '1 = 0';
      const placeholders = val.map((item) => {
        params.push(item);
        return `$${idx++}`;
      });
      return `${qCol} IN (${placeholders.join(', ')})`;
    }
    if (typeof val === 'object' && !(val instanceof Date) && !Buffer.isBuffer(val)) {
      const opKeys = Object.getOwnPropertySymbols(val);
      if (opKeys.length > 0) {
        const subClauses = [];
        for (const sym of opKeys) {
          const v = val[sym];
          if (sym === Op.or && Array.isArray(v)) {
            const parts = v.map((item) => compileColVal(qCol, item)).filter(Boolean);
            if (parts.length > 0) subClauses.push(`(${parts.join(' OR ')})`);
          } else if (sym === Op.and && Array.isArray(v)) {
            const parts = v.map((item) => compileColVal(qCol, item)).filter(Boolean);
            if (parts.length > 0) subClauses.push(`(${parts.join(' AND ')})`);
          } else if (sym === Op.eq) {
            if (v === null) subClauses.push(`${qCol} IS NULL`);
            else {
              params.push(v);
              subClauses.push(`${qCol} = $${idx++}`);
            }
          } else if (sym === Op.ne) {
            if (v === null) subClauses.push(`${qCol} IS NOT NULL`);
            else {
              params.push(v);
              subClauses.push(`${qCol} <> $${idx++}`);
            }
          } else if (sym === Op.gt) {
            params.push(v);
            subClauses.push(`${qCol} > $${idx++}`);
          } else if (sym === Op.gte) {
            params.push(v);
            subClauses.push(`${qCol} >= $${idx++}`);
          } else if (sym === Op.lt) {
            params.push(v);
            subClauses.push(`${qCol} < $${idx++}`);
          } else if (sym === Op.lte) {
            params.push(v);
            subClauses.push(`${qCol} <= $${idx++}`);
          } else if (sym === Op.like) {
            params.push(v);
            subClauses.push(`${qCol} LIKE $${idx++}`);
          } else if (sym === Op.notLike) {
            params.push(v);
            subClauses.push(`${qCol} NOT LIKE $${idx++}`);
          } else if (sym === Op.iLike) {
            params.push(v);
            subClauses.push(`${qCol} ILIKE $${idx++}`);
          } else if (sym === Op.notILike) {
            params.push(v);
            subClauses.push(`${qCol} NOT ILIKE $${idx++}`);
          } else if (sym === Op.between && Array.isArray(v) && v.length >= 2) {
            params.push(v[0], v[1]);
            subClauses.push(`${qCol} BETWEEN $${idx++} AND $${idx++}`);
          } else if (sym === Op.notBetween && Array.isArray(v) && v.length >= 2) {
            params.push(v[0], v[1]);
            subClauses.push(`${qCol} NOT BETWEEN $${idx++} AND $${idx++}`);
          } else if (sym === Op.is) {
            if (v === null) subClauses.push(`${qCol} IS NULL`);
            else if (typeof v === 'boolean') subClauses.push(`${qCol} IS ${v ? 'TRUE' : 'FALSE'}`);
            else {
              params.push(v);
              subClauses.push(`${qCol} = $${idx++}`);
            }
          } else if (sym === Op.isNull) {
            subClauses.push(`${qCol} IS NULL`);
          } else if (sym === Op.notNull) {
            subClauses.push(`${qCol} IS NOT NULL`);
          } else if (sym === Op.in) {
            const arr = Array.isArray(v) ? v : [];
            if (arr.length === 0) {
              subClauses.push('1 = 0');
            } else {
              const placeholders = arr.map((item) => {
                params.push(item);
                return `$${idx++}`;
              });
              subClauses.push(`${qCol} IN (${placeholders.join(', ')})`);
            }
          } else if (sym === Op.notIn) {
            const arr = Array.isArray(v) ? v : [];
            if (arr.length === 0) {
              subClauses.push('1 = 1');
            } else {
              const placeholders = arr.map((item) => {
                params.push(item);
                return `$${idx++}`;
              });
              subClauses.push(`${qCol} NOT IN (${placeholders.join(', ')})`);
            }
          }
        }
        return subClauses.join(' AND ');
      }
    }
    params.push(val);
    return `${qCol} = $${idx++}`;
  }

  function compileCondition(obj, joiner = 'AND') {
    if (!obj || typeof obj !== 'object') return '';
    const clauses = [];

    if (Array.isArray(obj[Op.or])) {
      const sub = obj[Op.or].map((item) => compileCondition(item, 'AND')).filter(Boolean);
      if (sub.length > 0) clauses.push(`(${sub.join(' OR ')})`);
    }
    if (Array.isArray(obj[Op.and])) {
      const sub = obj[Op.and].map((item) => compileCondition(item, 'AND')).filter(Boolean);
      if (sub.length > 0) clauses.push(`(${sub.join(' AND ')})`);
    }

    for (const [col, val] of Object.entries(obj)) {
      if (val === undefined) continue;
      const compiled = compileColVal(quoteQualified(col), val);
      if (compiled) clauses.push(compiled);
    }

    return clauses.join(` ${joiner} `);
  }

  const sql = compileCondition(where, 'AND');
  return { sql, params, nextIndex: idx };
}

export function buildSelect(table, options = {}) {
  const qTable = quoteQualified(table);
  const cols =
    Array.isArray(options.columns) && options.columns.length > 0
      ? options.columns
          .map((c) => (Array.isArray(c) ? `${quoteQualified(c[0])} AS ${quoteIdent(c[1])}` : quoteQualified(c)))
          .join(', ')
      : '*';

  const { sql: whereSql, params, nextIndex } = buildWhere(options.where || {}, 1);
  let idx = nextIndex;
  let sql = `SELECT ${cols} FROM ${qTable}`;
  if (whereSql) {
    sql += ` WHERE ${whereSql}`;
  }
  if (Array.isArray(options.orderBy) && options.orderBy.length > 0) {
    const orderParts = options.orderBy.map(([col, dir = 'ASC']) => {
      const safeDir = String(dir).toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
      return `${quoteQualified(col)} ${safeDir}`;
    });
    sql += ` ORDER BY ${orderParts.join(', ')}`;
  }
  if (options.limit !== undefined && options.limit !== null) {
    params.push(Number(options.limit));
    sql += ` LIMIT $${idx++}`;
  }
  if (options.offset !== undefined && options.offset !== null) {
    params.push(Number(options.offset));
    sql += ` OFFSET $${idx++}`;
  }
  if (options.forUpdate) {
    sql += ' FOR UPDATE';
  }
  return { sql, params };
}

export function buildInsert(table, data, options = {}) {
  const qTable = quoteQualified(table);
  const entries = Object.entries(data).filter(([, v]) => v !== undefined);
  if (entries.length === 0) {
    throw new Error(`buildInsert(${table}): no columns to insert`);
  }

  const cols = [];
  const placeholders = [];
  const params = [];
  let idx = 1;

  for (const [col, val] of entries) {
    cols.push(quoteIdent(col));
    if (val && typeof val === 'object' && val.__geoPoint) {
      params.push(Number(val.lng), Number(val.lat));
      placeholders.push(`ST_SetSRID(ST_MakePoint($${idx++}, $${idx++}), 4326)`);
    } else if (val !== null && typeof val === 'object' && !(val instanceof Date) && !Buffer.isBuffer(val)) {
      params.push(JSON.stringify(val));
      placeholders.push(`$${idx++}::jsonb`);
    } else {
      params.push(val);
      placeholders.push(`$${idx++}`);
    }
  }

  let sql = `INSERT INTO ${qTable} (${cols.join(', ')}) VALUES (${placeholders.join(', ')})`;

  if (options.onConflict) {
    const { target, action = 'DO NOTHING', updateColumns } = options.onConflict;
    const conflictCols = Array.isArray(target) ? target.map(quoteIdent).join(', ') : quoteIdent(target);
    if (action === 'DO UPDATE') {
      const updCols = (updateColumns || entries.map(([c]) => c).filter((c) => !target.includes(c)))
        .map((c) => `${quoteIdent(c)} = EXCLUDED.${quoteIdent(c)}`)
        .join(', ');
      sql += ` ON CONFLICT (${conflictCols}) DO UPDATE SET ${updCols}`;
    } else {
      sql += ` ON CONFLICT (${conflictCols}) DO NOTHING`;
    }
  }

  if (options.returning !== false) {
    sql += ' RETURNING *';
  }
  return { sql, params };
}

export function buildUpdate(table, data, where, options = {}) {
  const qTable = quoteQualified(table);
  const entries = Object.entries(data).filter(([, v]) => v !== undefined);
  if (entries.length === 0) {
    throw new Error(`buildUpdate(${table}): no columns to update`);
  }

  const sets = [];
  const params = [];
  let idx = 1;

  for (const [col, val] of entries) {
    const qCol = quoteIdent(col);
    if (val && typeof val === 'object' && val.__geoPoint) {
      params.push(Number(val.lng), Number(val.lat));
      sets.push(`${qCol} = ST_SetSRID(ST_MakePoint($${idx++}, $${idx++}), 4326)`);
    } else if (val !== null && typeof val === 'object' && !(val instanceof Date) && !Buffer.isBuffer(val)) {
      params.push(JSON.stringify(val));
      sets.push(`${qCol} = $${idx++}::jsonb`);
    } else {
      params.push(val);
      sets.push(`${qCol} = $${idx++}`);
    }
  }

  const { sql: whereSql, params: whereParams } = buildWhere(where || {}, idx);
  if (!whereSql) {
    throw new Error(`buildUpdate(${table}): refusing unconditional UPDATE without WHERE clause`);
  }
  params.push(...whereParams);

  let sql = `UPDATE ${qTable} SET ${sets.join(', ')} WHERE ${whereSql}`;
  if (options.returning !== false) {
    sql += ' RETURNING *';
  }
  return { sql, params };
}

export function buildDelete(table, where, options = {}) {
  const qTable = quoteQualified(table);
  const { sql: whereSql, params } = buildWhere(where || {}, 1);
  if (!whereSql) {
    throw new Error(`buildDelete(${table}): refusing unconditional DELETE without WHERE clause`);
  }
  let sql = `DELETE FROM ${qTable} WHERE ${whereSql}`;
  if (options.returning) {
    sql += ' RETURNING *';
  }
  return { sql, params };
}

export function geoPoint(lng, lat) {
  return { __geoPoint: true, lng, lat };
}
