import { OCPPValidator } from '../../ocpp/validation/ocppValidator.js';

const sharedAjv = OCPPValidator.createServerAjvInstance();
OCPPValidator.addOcppKeywords(sharedAjv);

function compileCached(schema) {
  if (!schema) return null;
  if (schema.$id) {
    const existing = sharedAjv.getSchema(schema.$id);
    if (existing) return existing;
  }
  return sharedAjv.compile(schema);
}

export function validateSchema({ body, query, params } = {}) {
  const bodyValidate = compileCached(body);
  const queryValidate = compileCached(query);
  const paramsValidate = compileCached(params);

  return (req, _res, next) => {
    const errors = [];
    const messages = [];
    if (bodyValidate && !bodyValidate(req.body || {})) {
      for (const e of bodyValidate.errors || []) {
        errors.push(e);
        messages.push(`body${e.instancePath || ''} ${e.message}`);
      }
    }
    if (queryValidate && !queryValidate(req.query || {})) {
      for (const e of queryValidate.errors || []) {
        errors.push(e);
        messages.push(`querystring${e.instancePath || ''} ${e.message}`);
      }
    }
    if (paramsValidate && !paramsValidate(req.params || {})) {
      for (const e of paramsValidate.errors || []) {
        errors.push(e);
        messages.push(`params${e.instancePath || ''} ${e.message}`);
      }
    }
    if (errors.length > 0) {
      const err = new Error(messages.join(', '));
      err.statusCode = 400;
      err.validation = errors;
      return next(err);
    }
    return next();
  };
}
