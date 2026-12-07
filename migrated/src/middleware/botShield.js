const BOT_PATTERNS = [
  '.env',
  'phpmyadmin',
  'cgi-bin',
  'wp-admin',
  'setup.php',
  '.git',
  'config.json',
  'eval-using-main-module',
  'actuator',
];

export function botShieldMiddleware(req, res, next) {
  const url = String(req.originalUrl || req.url || '').toLowerCase();
  if (BOT_PATTERNS.some((p) => url.includes(p))) {
    return res.status(403).json({
      success: false,
      statusCode: 403,
      error: 'Forbidden',
      message: 'Forbidden',
    });
  }
  return next();
}
