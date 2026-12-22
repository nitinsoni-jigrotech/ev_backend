import fs from 'node:fs';
import path from 'node:path';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { OCPPVersion } from '../../common/config/constants.js';

const SCHEMAS_ROOT = path.resolve(import.meta.dirname, '../schemas/ocpp');

function loadSchemasForVersion(verDir) {
  const dir = path.join(SCHEMAS_ROOT, verDir);
  const requests = {};
  const responses = {};
  if (!fs.existsSync(dir)) return { requests, responses };
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.json')) continue;
    const raw = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    if (file.endsWith('Request.json')) {
      const action = file.replace(/Request\.json$/, '');
      requests[action] = raw;
    } else if (file.endsWith('Response.json')) {
      const action = file.replace(/Response\.json$/, '');
      responses[action] = raw;
    }
  }
  return { requests, responses };
}

const SCHEMAS_16 = loadSchemasForVersion('1.6');
const SCHEMAS_201 = loadSchemasForVersion('2.0.1');
const SCHEMAS_21 = loadSchemasForVersion('2.1');

export function getOcppSchema(version, action, kind = 'Request') {
  const bucket =
    version === OCPPVersion.OCPP1_6
      ? SCHEMAS_16
      : version === OCPPVersion.OCPP2_0_1
        ? SCHEMAS_201
        : version === OCPPVersion.OCPP2_1
          ? SCHEMAS_21
          : null;
  if (!bucket) return null;
  return kind === 'Request' ? bucket.requests[action] || null : bucket.responses[action] || null;
}

export class OCPPValidator {
  constructor(logger = console, ajv) {
    this._ajv = ajv || OCPPValidator.createValidatorAjvInstance();
    this._logger = logger?.getSubLogger ? logger.getSubLogger({ name: 'OCPPValidator' }) : logger;
  }

  static createServerAjvInstance(ajv) {
    const instance =
      ajv ||
      new Ajv({
        removeAdditional: 'failing',
        useDefaults: true,
        coerceTypes: true,
        strict: false,
        allErrors: true,
      });
    OCPPValidator.addFormats(instance);
    return instance;
  }

  static createValidatorAjvInstance(ajv) {
    const instance =
      ajv ||
      new Ajv({
        useDefaults: true,
        strict: false,
        strictNumbers: true,
        validateFormats: true,
        allErrors: true,
      });
    OCPPValidator.addOcppKeywords(instance);
    OCPPValidator.addFormats(instance);
    return instance;
  }

  static addOcppKeywords(ajv) {
    for (const keyword of ['comment', 'javaType', 'tsEnumNames']) {
      if (!ajv.getKeyword(keyword)) {
        ajv.addKeyword({ keyword, compile: () => () => true });
      }
    }
  }

  static addFormats(ajv) {
    addFormats(ajv, { mode: 'fast', formats: ['date-time', 'uri'] });
  }

  _fixRefs(schema) {
    if (!schema || typeof schema !== 'object') return;
    if (schema.properties && typeof schema.properties === 'object') {
      for (const property of Object.values(schema.properties)) {
        if (property && typeof property === 'object') {
          if (typeof property.$ref === 'string') {
            property.$ref = property.$ref.replace('#/definitions/', '');
          }
          if (property.items && typeof property.items.$ref === 'string') {
            property.items.$ref = property.items.$ref.replace('#/definitions/', '');
          }
        }
      }
    }
    if (schema.definitions && typeof schema.definitions === 'object') {
      for (const [key, definition] of Object.entries(schema.definitions)) {
        if (definition && typeof definition === 'object') {
          if (!definition.$id) {
            definition.$id = key;
          }
          this._fixRefs(definition);
        }
      }
    }
  }

  _compileAndValidate(schema, payload, protocol, kind, action) {
    if (!schema) {
      this._logger.error?.(
        `No schema found for ${kind} action=${action} protocol=${protocol}`,
      );
      return { isValid: false };
    }
    const baseId = schema.$id || schema.title || `${kind}-${action}`;
    const schemaId = `${protocol}-${kind}-${action}-${baseId}`;
    let validate = this._ajv.getSchema(schemaId);
    if (!validate) {
      const clone = structuredClone(schema);
      clone.$id = schemaId;
      this._fixRefs(clone);
      validate = this._ajv.compile(clone);
    }
    const isValid = validate(payload);
    if (!isValid) {
      return { isValid: false, errors: JSON.parse(JSON.stringify(validate.errors || [])) };
    }
    if (kind === 'Request' && action === 'DataTransfer' && payload) {
      const dtSchema = this._ajv.getSchema(
        `${protocol}-${payload.vendorId}${payload.messageId ? `-${payload.messageId}` : ''}`,
      );
      if (dtSchema) {
        try {
          const dtValid = dtSchema(
            typeof payload.data === 'string' ? JSON.parse(payload.data) : payload.data,
          );
          if (!dtValid) {
            return { isValid: false, errors: JSON.parse(JSON.stringify(dtSchema.errors || [])) };
          }
        } catch (err) {
          return {
            isValid: false,
            errors: [{ message: `Invalid DataTransfer JSON data: ${err?.message || err}` }],
          };
        }
      }
    }
    return { isValid: true };
  }

  validateOCPPRequest(action, payload, protocol) {
    if (
      protocol !== OCPPVersion.OCPP1_6 &&
      protocol !== OCPPVersion.OCPP2_0_1 &&
      protocol !== OCPPVersion.OCPP2_1
    ) {
      this._logger.error?.(`Unknown subprotocol ${protocol} for request action ${action}`);
      return { isValid: false };
    }
    const schema = getOcppSchema(protocol, action, 'Request');
    return this._compileAndValidate(schema, payload, protocol, 'Request', action);
  }

  validateOCPPResponse(action, payload, protocol) {
    if (payload?.name === 'OcppError') {
      return { isValid: true };
    }
    if (
      protocol !== OCPPVersion.OCPP1_6 &&
      protocol !== OCPPVersion.OCPP2_0_1 &&
      protocol !== OCPPVersion.OCPP2_1
    ) {
      this._logger.error?.(`Unknown subprotocol ${protocol} for response action ${action}`);
      return { isValid: false };
    }
    const schema = getOcppSchema(protocol, action, 'Response');
    return this._compileAndValidate(schema, payload, protocol, 'Response', action);
  }
}

export function extractBasicCredentials(authHeader) {
  if (!authHeader || !String(authHeader).startsWith('Basic ')) return null;
  const decoded = Buffer.from(String(authHeader).slice(6).trim(), 'base64').toString('utf8');
  const idx = decoded.indexOf(':');
  if (idx === -1) return null;
  return { username: decoded.slice(0, idx), password: decoded.slice(idx + 1) };
}
