export const BRAND_DEFAULTS = Object.freeze({
  brandName: "Jakhar's Power Point",
  legalName: "JAKHAR'S POWER POINT",
  shortName: 'Jakhar Power Point',
  monogram: 'J',
  taglineSub: 'POWER POINT',
  footerText: "Jakhar's Power Point — Jigrotech Solutions",
  gstin: '08AAHCJ4532A1ZX',
  pan: '',
  address: '3/5 A, Indra Nagar Yojna, Kudi, Bhagtasni, Jodhpur, Rajasthan - 342005',
  state: 'Rajasthan',
  invoicePrefix: 'INV-',
  emailFromName: "Jakhar's Power Point",
  emailFrom: 'noreply@jakharpowerpoint.com',
  smsSenderId: 'JIGTEC',
  smsDltOtpTemplateId: '1777178592416379918',
  smsOtpTemplateLogin:
    'Dear customer, Your jakhars power point App login OTP is: {{otp}}  This OTP is valid for {{minutes}} minutes. Do not share it with anyone JIGROTECH SOLUTIONS',
  smsOtpTemplateGeneric:
    "{{otp}} is your OTP for Jakhar's Power Point verification. Valid for {{minutes}} minutes. Do not share it with anyone.",
  appName: 'CitrineOS Central System API',
  loggerName: 'CitrineOS Logger',
  publicApiUrl: 'https://api.jakharspowerpoint.com',
  websiteUrl: 'www.jakharspowerpoint.com',
  supportEmail: 'info@jakharspowerpoint.com',
  evSupportEmail: 'support@devcharge.in',
  supportPhone: '+91 9216075705',
  evSupportPhone: '1000-123-4567',
  supportHours: 'Mon-Sat, 9:00 AM - 7:00 PM',
  logoUrl: 'https://api.jakharspowerpoint.com/assets/logo.png',
  portalLogoUrl: 'https://cdn.jakharpower.in/logo.svg',
  portalSupportEmail: 'support@jakharpower.in',
  payuMerchantName: 'Jakhar Solutions UAT',
  legacyQrHosts: 'jakhar,jakharpowerpoint.com',
  playStoreUrl: 'https://play.google.com/store/apps/details?id=com.jigro.hrms',
  appStoreUrl: 'https://apps.apple.com/app/id6470000000',
  defaultStationLabel: 'Jakhar charger',
  defaultStationName: 'Jakhar EV Station',
  defaultStationHub: 'Renozix Hub',
  defaultStationCode: 'ST-JAKHAR-HUB-01',
  demoOwnerEmail: 'stationowner@jakhar.com',
  demoSuperAdminEmail: 'superadmin@jakhar.com',
});

export function getBrandConfig(env = process.env) {
  const legacyQrHostsRaw = env.LEGACY_QR_HOSTS ?? BRAND_DEFAULTS.legacyQrHosts;
  const legacyQrHosts = String(legacyQrHostsRaw)
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  return {
    brandName: env.BRAND_NAME || BRAND_DEFAULTS.brandName,
    legalName: env.BRAND_LEGAL_NAME || BRAND_DEFAULTS.legalName,
    shortName: env.BRAND_SHORT_NAME || BRAND_DEFAULTS.shortName,
    monogram: env.BRAND_MONOGRAM || BRAND_DEFAULTS.monogram,
    taglineSub: env.BRAND_TAGLINE_SUB || BRAND_DEFAULTS.taglineSub,
    footerText: env.BRAND_FOOTER_TEXT || BRAND_DEFAULTS.footerText,
    gstin: env.BRAND_GSTIN || BRAND_DEFAULTS.gstin,
    pan: env.BRAND_PAN ?? BRAND_DEFAULTS.pan,
    address: env.BRAND_ADDRESS || BRAND_DEFAULTS.address,
    state: env.BRAND_STATE || BRAND_DEFAULTS.state,
    invoicePrefix: env.INVOICE_PREFIX || BRAND_DEFAULTS.invoicePrefix,
    emailFromName: env.EMAIL_FROM_NAME || BRAND_DEFAULTS.emailFromName,
    emailFrom: env.EMAIL_FROM || BRAND_DEFAULTS.emailFrom,
    smsSenderId: env.SMS_SENDER_ID || BRAND_DEFAULTS.smsSenderId,
    smsDltOtpTemplateId:
      env.SMS_DLT_OTP_TEMPLATE_ID || env.SMS_TEMPLATE_ID || BRAND_DEFAULTS.smsDltOtpTemplateId,
    smsOtpTemplateLogin: env.SMS_OTP_TEMPLATE_LOGIN || BRAND_DEFAULTS.smsOtpTemplateLogin,
    smsOtpTemplateGeneric: env.SMS_OTP_TEMPLATE_GENERIC || BRAND_DEFAULTS.smsOtpTemplateGeneric,
    appName: env.SWAGGER_TITLE || env.BRAND_APP_NAME || BRAND_DEFAULTS.appName,
    loggerName: env.LOG_APP_NAME || BRAND_DEFAULTS.loggerName,
    publicApiUrl: env.PUBLIC_API_URL || BRAND_DEFAULTS.publicApiUrl,
    websiteUrl: env.WEBSITE_URL || BRAND_DEFAULTS.websiteUrl,
    supportEmail: env.SUPPORT_EMAIL || BRAND_DEFAULTS.supportEmail,
    evSupportEmail: env.EV_SUPPORT_EMAIL || BRAND_DEFAULTS.evSupportEmail,
    supportPhone: env.SUPPORT_PHONE || BRAND_DEFAULTS.supportPhone,
    evSupportPhone: env.EV_SUPPORT_PHONE || BRAND_DEFAULTS.evSupportPhone,
    supportHours: env.SUPPORT_HOURS || BRAND_DEFAULTS.supportHours,
    logoUrl: env.BRAND_LOGO_URL || BRAND_DEFAULTS.logoUrl,
    portalLogoUrl: env.PORTAL_LOGO_URL || BRAND_DEFAULTS.portalLogoUrl,
    portalSupportEmail: env.PORTAL_SUPPORT_EMAIL || BRAND_DEFAULTS.portalSupportEmail,
    payuMerchantName: env.PAYU_MERCHANT_NAME || BRAND_DEFAULTS.payuMerchantName,
    legacyQrHosts,
    playStoreUrl: env.PLAY_STORE_URL || BRAND_DEFAULTS.playStoreUrl,
    appStoreUrl: env.APP_STORE_URL || BRAND_DEFAULTS.appStoreUrl,
    defaultStationLabel: env.BRAND_DEFAULT_STATION_LABEL || BRAND_DEFAULTS.defaultStationLabel,
    defaultStationName: env.BRAND_DEFAULT_STATION_NAME || BRAND_DEFAULTS.defaultStationName,
    defaultStationHub: env.BRAND_DEFAULT_STATION_HUB || BRAND_DEFAULTS.defaultStationHub,
    defaultStationCode: env.BRAND_DEFAULT_STATION_CODE || BRAND_DEFAULTS.defaultStationCode,
    demoOwnerEmail: env.DEMO_OWNER_EMAIL || BRAND_DEFAULTS.demoOwnerEmail,
    demoSuperAdminEmail: env.DEMO_SUPERADMIN_EMAIL || BRAND_DEFAULTS.demoSuperAdminEmail,
  };
}

export function formatSmsTemplate(template, vars = {}) {
  let out = String(template || '');
  for (const [k, v] of Object.entries(vars)) {
    out = out.replaceAll(`{{${k}}}`, String(v ?? ''));
  }
  return out;
}

export async function resolveRuntimeBrandConfig({ models = null, env = process.env } = {}) {
  const base = getBrandConfig(env);
  if (!models) return base;

  let contactRow = null;
  let appVerRow = null;
  try {
    if (models.WebsiteContactInfo) {
      contactRow =
        (await models.WebsiteContactInfo.findByPk('1').catch(() => null)) ||
        (await models.WebsiteContactInfo.findOne().catch(() => null));
    }
    if (models.AppVersionConfig) {
      appVerRow =
        (await models.AppVersionConfig.findByPk('default').catch(() => null)) ||
        (await models.AppVersionConfig.findOne().catch(() => null));
    }
  } catch {
    // Fall back silently to env-backed defaults
  }

  return {
    ...base,
    supportEmail: contactRow?.email || contactRow?.supportEmail || base.supportEmail,
    supportPhone: contactRow?.phone || contactRow?.supportPhone || base.supportPhone,
    supportHours: contactRow?.workingHours || contactRow?.supportHours || base.supportHours,
    termsConditions: contactRow?.termsConditions || null,
    privacyPolicy: contactRow?.privacyPolicy || null,
    refundPolicy: contactRow?.refundPolicy || null,
    playStoreUrl: appVerRow?.playStoreUrl || base.playStoreUrl,
    appStoreUrl: appVerRow?.appStoreUrl || base.appStoreUrl,
  };
}
