import { GlobalResponse } from '../utils/validation.js';
import { sanitizeUrlPathAndQuery } from '../utils/logger.js';

export function notFoundHandler(req, res) {
  res.removeHeader('Cache-Control');
  return res.status(404).json({
    message: `Route ${req.method}:${req.originalUrl || req.url} not found`,
    error: 'Not Found',
    statusCode: 404,
  });
}

export function createErrorHandler(logger = console) {
  return function globalErrorHandler(err, req, res, _next) {
    const url = req.originalUrl || req.url || '';
    const cleanUrl = sanitizeUrlPathAndQuery(url).split('?')[0];
    const statusCode =
      err?.code === 'LIMIT_FILE_SIZE' ? 413 : err?.statusCode || err?.status || 500;
    const isProd = process.env.NODE_ENV === 'production' || process.env.APP_ENV === 'production';

    if (statusCode >= 500) {
      if (typeof logger?.logTo === 'function') {
        logger.logTo('error', 'error', `Unhandled error on ${req.method} ${cleanUrl}: ${err?.message || err}`, { error: err });
      } else {
        logger.error?.(`Unhandled error on ${req.method} ${cleanUrl}:`, err?.message || err);
      }
    } else if (
      statusCode === 401 ||
      statusCode === 403 ||
      cleanUrl.includes('/auth/') ||
      cleanUrl.includes('/mpin') ||
      cleanUrl.includes('/biometric')
    ) {
      const authWarn = `[AUTH FAILURE] ${req.method} ${cleanUrl} status=${statusCode} code=${err?.code || 'ERR'} reason=${err?.message || 'Rejected'}`;
      if (typeof logger?.logTo === 'function') {
        logger.logTo('auth', 'warn', authWarn);
      } else {
        logger.warn?.(authWarn);
      }
    }

    if (url.startsWith('/data/ev/')) {
      const msg =
        statusCode >= 500 && isProd ? 'Internal Server Error' : err?.message || 'Internal Server Error';
      return res
        .status(statusCode)
        .json(GlobalResponse.error(msg, statusCode, err?.validation || err?.details));
    }

    if (url.startsWith('/v1/')) {
      return res.status(statusCode).json(
        GlobalResponse.error(
          statusCode >= 500 && isProd ? 'Internal Server Error' : err?.message || 'Error',
          statusCode,
        ),
      );
    }

    if (statusCode === 400 && Array.isArray(err?.validation)) {
      return res.status(400).json({
        statusCode: 400,
        code: 'FST_ERR_VALIDATION',
        error: 'Bad Request',
        message: err?.message || 'Bad Request',
      });
    }

    const mode = res.locals?.errorEnvelopeMode;
    if (mode === 'admin') {
      const msg =
        statusCode >= 500 && isProd ? 'Internal Server Error' : err?.message || 'Server error';
      return res.status(statusCode).json({
        success: false,
        message: msg,
        error: msg,
        statusCode,
      });
    }

    if (mode === 'messageOnly') {
      return res.status(statusCode).json({
        message:
          statusCode >= 500 && isProd
            ? 'Internal Server Error'
            : err?.message || 'Internal Server Error',
      });
    }

    if (statusCode >= 500) {
      return res.status(statusCode).json({
        statusCode,
        error: 'Internal Server Error',
        message: isProd ? 'Internal Server Error' : err?.message || 'Internal Server Error',
      });
    }

    const HTTP_ERRORS = {
      400: 'Bad Request',
      401: 'Unauthorized',
      403: 'Forbidden',
      404: 'Not Found',
      409: 'Conflict',
      410: 'Gone',
      422: 'Unprocessable Entity',
      429: 'Too Many Requests',
    };
    return res.status(statusCode).json({
      ...(err?.success !== undefined ? { success: err.success } : {}),
      statusCode,
      error: HTTP_ERRORS[statusCode] || err?.name || 'Error',
      message: err?.message || 'Internal Server Error',
      ...(err?.details !== undefined ? { details: err.details } : {}),
    });
  };
}
