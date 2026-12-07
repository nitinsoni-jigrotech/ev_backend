import { OCPPValidator } from '../utils/ocppValidator.js';

const sharedAjv = OCPPValidator.createServerAjvInstance();

export function validateSchema({ body, query, params } = {}) {
  const bodyValidate = body ? sharedAjv.compile(body) : null;
  const queryValidate = query ? sharedAjv.compile(query) : null;
  const paramsValidate = params ? sharedAjv.compile(params) : null;

  return (req, _res, next) => {
    const errors = [];
    if (bodyValidate && !bodyValidate(req.body || {})) {
      errors.push(...(bodyValidate.errors || []));
    }
    if (queryValidate && !queryValidate(req.query || {})) {
      errors.push(...(queryValidate.errors || []));
    }
    if (paramsValidate && !paramsValidate(req.params || {})) {
      errors.push(...(paramsValidate.errors || []));
    }
    if (errors.length > 0) {
      const err = new Error(errors.map((e) => `${e.instancePath || '/'} ${e.message}`).join('; '));
      err.statusCode = 400;
      err.validation = errors;
      return next(err);
    }
    return next();
  };
}
