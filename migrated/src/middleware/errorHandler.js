import { GlobalResponse } from '../utils/validation.js';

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
    const statusCode = err?.statusCode || err?.status || 500;
    const isProd = process.env.NODE_ENV === 'production' || process.env.APP_ENV === 'production';

    if (statusCode >= 500) {
      logger.error?.(`Unhandled error on ${req.method} ${url}:`, err?.message || err);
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

    if (statusCode >= 500) {
      return res.status(statusCode).json({
        statusCode,
        error: 'Internal Server Error',
        message: isProd ? 'Internal Server Error' : err?.message || 'Internal Server Error',
      });
    }

    if (statusCode === 400 && Array.isArray(err?.validation)) {
      return res.status(400).json({
        statusCode: 400,
        code: 'FST_ERR_VALIDATION',
        error: 'Bad Request',
        message: err?.message || 'Bad Request',
      });
    }

    return res.status(statusCode).json({
      success: false,
      statusCode,
      error: err?.name || 'Error',
      message: err?.message || 'Internal Server Error',
      ...(err?.details !== undefined ? { details: err.details } : {}),
    });
  };
}
