import fs from 'node:fs';
import path from 'node:path';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { OCPPVersion } from '../config/constants.js';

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

  _compileAndValidate(schema, payload, protocol) {
    if (!schema) return { isValid: true };
    const clone = structuredClone(schema);
    const schemaId = `${protocol}-${clone.$id || clone.title || Math.random()}`;
    clone.$id = schemaId;
    let validate = this._ajv.getSchema(schemaId);
    if (!validate) {
      validate = this._ajv.compile(clone);
    }
    const isValid = validate(payload);
    if (!isValid) {
      return { isValid: false, errors: JSON.parse(JSON.stringify(validate.errors || [])) };
    }
    return { isValid: true };
  }

  validateOCPPRequest(action, payload, protocol) {
    const schema = getOcppSchema(protocol, action, 'Request');
    return this._compileAndValidate(schema, payload, protocol);
  }

  validateOCPPResponse(action, payload, protocol) {
    const schema = getOcppSchema(protocol, action, 'Response');
    return this._compileAndValidate(schema, payload, protocol);
  }
}

export function extractBasicCredentials(authHeader) {
  if (!authHeader || !String(authHeader).startsWith('Basic ')) return null;
  const decoded = Buffer.from(String(authHeader).slice(6).trim(), 'base64').toString('utf8');
  const idx = decoded.indexOf(':');
  if (idx === -1) return null;
  return { username: decoded.slice(0, idx), password: decoded.slice(idx + 1) };
}
