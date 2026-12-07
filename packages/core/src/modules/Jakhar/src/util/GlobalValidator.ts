/**
 * Global Helper for HTTP Standard Responses and Input Validation
 * Translated from standard Dart extensions for consistent end-to-end validation.
 */
import { HttpError } from '../module/EvAppDataApi.js';

export class GlobalValidator {
  // ─── Regex patterns ──────────────────────────────────────────────────
  static readonly _emailRegex = /^[a-zA-Z0-9_%+\-]+(\.[a-zA-Z0-9_%+\-]+)*@[a-zA-Z0-9]([a-zA-Z0-9\-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9\-]{0,61}[a-zA-Z0-9])?)*\.[a-zA-Z]{2,6}$/;
  static readonly _indianPhoneRegex = /^[6-9]\d{9}$/;
  static readonly _generalPhoneRegex = /^\+?[1-9]\d{0,3}[\s.\-]?(\(?\d{1,4}\)?[\s.\-]?)?\d{1,4}[\s.\-]?\d{1,4}[\s.\-]?\d{1,9}$/;
  static readonly _urlRegex = /^(https?:\/\/)?(www\.)?[a-zA-Z0-9\-]+(\.[a-zA-Z]{2,})+(:\d{1,5})?(\/[^\s]*)?$/;
  static readonly _digitsOnly = /^\d+$/;

  // ─── Blocked Disposable Domains ────────────────────────────────────────
  static readonly _disposableDomains = new Set([
    'mailinator.com', 'guerrillamail.com', 'guerrillamail.info', 'guerrillamail.net',
    'guerrillamail.org', 'guerrillamail.de', 'guerrillamail.biz', 'tempmail.com',
    'temp-mail.org', 'temp-mail.io', 'throwaway.email', 'yopmail.com', 'yopmail.fr',
    'sharklasers.com', 'guerrillamailblock.com', 'grr.la', '10minutemail.com',
    '10minutemail.de', 'trashmail.com', 'dispostable.com', 'mailnull.com',
    'spamgourmet.com', 'getairmail.com', 'fakeinbox.com', 'maildrop.cc',
    'mailnesia.com', 'nowmymail.com', 'spambox.us', 'spambox.info', 'spamevader.com',
    'spaml.de', 'spaml.com', 'spam4.me', 'tempr.email', 'discard.email',
    'crazymailing.com', 'ezztt.com', 'mailsac.com', 'mohmal.com', 'tempinbox.com',
    'throwam.com', 'wegwerfemailadresse.de', 'wegwerfadresse.de', 'emailondeck.com',
    'mytemp.email', 'fakemailgenerator.com', 'spamhero.com', 'mailme.ir', 'crap.guru',
    'spam.la', 'antiquerose.com', 'drop.mail.me', 'safetymail.info', 'trbvn.com',
    'filzmail.com', 'sofimail.com', '0-mail.com',
  ]);

  // ─── Valid TLDs ──────────────────────────────────────────────────────
  static readonly _validTlds = new Set([
    'com', 'net', 'org', 'edu', 'gov', 'mil', 'int', 'io', 'co', 'ai', 'app', 'dev',
    'web', 'tech', 'info', 'biz', 'name', 'pro', 'shop', 'store', 'blog', 'site',
    'online', 'club', 'xyz', 'live', 'media', 'news', 'email', 'cloud', 'digital',
    'global', 'work', 'mobi', 'travel', 'museum', 'coop', 'aero', 'jobs', 'tel', 'cat',
    'me', 'tv', 'in', 'us', 'uk', 'au', 'ca', 'de', 'fr', 'jp', 'cn', 'br', 'ru', 'it',
    'es', 'nl', 'se', 'no', 'fi', 'dk', 'ch', 'at', 'nz', 'sg', 'hk', 'ae', 'sa', 'za',
    'ng', 'ke', 'eg', 'pk', 'bd', 'lk', 'np', 'my', 'id', 'ph', 'th', 'vn', 'kr', 'tw',
    'mx', 'ar', 'cl', 'pe', 've', 'tr', 'pl', 'cz', 'hu', 'ro', 'bg', 'hr', 'sk', 'si',
    'ee', 'lv', 'lt', 'ie', 'pt', 'gr', 'cy', 'mt', 'is', 'lu', 'be',
  ]);

  static readonly _validGstStateCodes = new Set([
    '01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14',
    '15', '16', '17', '18', '19', '20', '21', '22', '23', '24', '25', '26', '27', '28',
    '29', '30', '31', '32', '33', '34', '35', '36', '37', '38',
  ]);

  static readonly _validPanEntityTypes = new Set(['P', 'C', 'H', 'F', 'A', 'T', 'B', 'L', 'J', 'G']);

  // ─── Validations returning Error message string or null ────────────────

  static validateEmail(input?: string): string | null {
    if (!input || input.trim() === '') return 'Email is required';
    return this._validateEmailDetailed(input.trim());
  }

  static validateIndianPhone(input?: string): string | null {
    if (!input || input.trim() === '') return 'Mobile number is required';
    return this._validateIndianPhoneDetailed(input.trim());
  }

  static validateEmailOrPhone(input?: string): string | null {
    if (!input || input.trim() === '') return 'Email or mobile number is required';
    const val = input.trim();
    if (val.includes('@')) return this._validateEmailDetailed(val);
    return this._validateIndianPhoneDetailed(val);
  }

  static validatePassword(input?: string): string | null {
    if (!input || input === '') return 'Password is required';
    if (input.length < 8) return 'Password must be at least 8 characters';
    if (input.length > 128) return 'Password must not exceed 128 characters';
    if (input.includes(' ')) return 'Password must not contain spaces';
    if (!/[A-Z]/.test(input)) return 'Add at least one uppercase letter';
    if (!/[a-z]/.test(input)) return 'Add at least one lowercase letter';
    if (!/[0-9]/.test(input)) return 'Add at least one number';
    if (!/[!@#$%^&*(),.?":{}|<>\-_=+[\]\\;'/`~]/.test(input)) return 'Add at least one special character';
    if (/(.)\1{3,}/.test(input)) return 'Avoid repeating the same character 4+ times';
    return null;
  }

  static validateName(input?: string, minLength = 2, maxLength = 50): string | null {
    if (!input || input.trim() === '') return 'Name is required';
    const val = input.trim();
    if (val.length < minLength) return `Name must be at least ${minLength} characters`;
    if (val.length > maxLength) return `Name must not exceed ${maxLength} characters`;
    if (!/^[a-zA-Z]/.test(val)) return 'Name must start with a letter';
    if (/\s{2,}/.test(val)) return 'Name must not have consecutive spaces';
    if (/[-']{2,}/.test(val)) return "Name must not have consecutive - or '";
    if (val.endsWith('-') || val.endsWith("'")) return "Name must not end with - or '";
    if (!/^[a-zA-Z\s'\-]+$/.test(val)) return "Name can only have letters, spaces, - or '";
    return null;
  }

  static validatePinCode(input?: string): string | null {
    if (!input || input.trim() === '') return 'PIN code is required';
    const val = input.trim();
    if (!this._digitsOnly.test(val)) return 'PIN code must be digits only';
    if (val.length !== 6) return 'PIN code must be exactly 6 digits';
    if (val[0] === '0') return 'PIN code cannot start with 0';
    if (/^(\d)\1{5}$/.test(val)) return 'Enter a valid PIN code';
    return null;
  }

  static validateAadhaar(input?: string): string | null {
    if (!input || input.trim() === '') return 'Aadhaar number is required';
    const val = input.replace(/[\s-]/g, '').trim();
    if (!this._digitsOnly.test(val)) return 'Aadhaar must contain digits only';
    if (val.length !== 12) return 'Aadhaar must be exactly 12 digits';
    if (val.startsWith('0') || val.startsWith('1')) return 'Aadhaar cannot start with 0 or 1';
    if (/^(\d)\1{11}$/.test(val)) return 'Enter a valid Aadhaar number';
    return null;
  }

  static validatePAN(input?: string): string | null {
    if (!input || input.trim() === '') return 'PAN number is required';
    const val = input.trim().toUpperCase();
    if (val.length !== 10) return 'PAN must be exactly 10 characters';
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(val)) return 'Invalid PAN format (e.g. ABCDE1234F)';
    if (!this._validPanEntityTypes.has(val[3])) return 'PAN 4th character must be P, C, H, F, A, T, etc.';
    return null;
  }

  static validateGST(input?: string): string | null {
    if (!input || input.trim() === '') return 'GST number is required';
    const val = input.trim().toUpperCase();
    if (val.length !== 15) return 'GST must be exactly 15 characters';
    if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(val)) return 'Invalid GST format (e.g. 22AAAAA0000A1Z5)';
    const stateCode = val.substring(0, 2);
    if (!this._validGstStateCodes.has(stateCode)) return `GST state code "${stateCode}" is not valid`;
    return null;
  }

  static validateOTP(input?: string, length = 6): string | null {
    if (!input || input.trim() === '') return 'OTP is required';
    const val = input.trim();
    if (!this._digitsOnly.test(val)) return 'OTP must be digits only';
    if (val.length !== length) return `OTP must be exactly ${length} digits`;
    if (/^(\d)\1+$/.test(val)) return 'Enter a valid OTP';
    return null;
  }

  static validateConfirmPassword(password?: string, original?: string): string | null {
    if (!password || password === '') {
      return 'Please confirm your password';
    }
    if (password !== original) {
      return 'Passwords do not match';
    }
    return null;
  }

  static validateRequired(input?: string, fieldName = 'This field'): string | null {
    if (!input || input.trim() === '') {
      return `${fieldName} is required`;
    }
    return null;
  }

  static validateMinLength(input: string | undefined, min: number, fieldName = 'This field'): string | null {
    const value = input?.trim() ?? '';
    if (value === '') {
      return `${fieldName} is required`;
    }
    if (value.length < min) {
      return `${fieldName} must be at least ${min} characters`;
    }
    return null;
  }

  static validateMaxLength(input: string | undefined, max: number, fieldName = 'This field'): string | null {
    const value = input?.trim() ?? '';
    if (value.length > max) {
      return `${fieldName} must not exceed ${max} characters`;
    }
    return null;
  }

  static validateLengthRange(input: string | undefined, min: number, max: number, fieldName = 'This field'): string | null {
    const value = input?.trim() ?? '';
    if (value === '') {
      return `${fieldName} is required`;
    }
    if (value.length < min) {
      return `${fieldName} must be at least ${min} characters`;
    }
    if (value.length > max) {
      return `${fieldName} must not exceed ${max} characters`;
    }
    return null;
  }

  static validateUrl(input?: string): string | null {
    if (!input || input.trim() === '') {
      return 'URL is required';
    }
    const value = input.trim();
    if (value.includes(' ')) {
      return 'URL must not contain spaces';
    }
    if (!this._urlRegex.test(value)) {
      return 'Enter a valid URL';
    }
    return null;
  }

  // ─── Private validation internals ─────────────────────────────────────

  private static _validateEmailDetailed(input: string): string | null {
    if (input.length > 254) return 'Email is too long';
    if (input.includes(' ')) return 'Email must not contain spaces';
    if (!input.includes('@')) return 'Email must contain @';

    const atCount = (input.match(/@/g) || []).length;
    if (atCount > 1) return 'Email must have only one @';

    const parts = input.split('@');
    const local = parts[0];
    const domain = parts[1];

    if (local.length === 0) return 'Email is missing text before @';
    if (local.length > 64) return 'Email: text before @ is too long';
    if (local.startsWith('.')) return 'Email cannot start with a dot';
    if (local.endsWith('.')) return 'Email cannot have a dot before @';
    if (local.includes('..')) return 'Email cannot have consecutive dots';
    if (local.startsWith('-')) return 'Email cannot start with a hyphen';
    if (local.startsWith('_')) return 'Email cannot start with an underscore';
    if (local.endsWith('-') || local.endsWith('_')) return 'Email cannot end with - or _ before @';
    if (/[._%+\-]{2,}/.test(local)) return 'Email has consecutive special characters';
    if (!/^[a-zA-Z0-9._%+\-]+$/.test(local)) return 'Email has invalid characters before @';

    if (domain.length === 0) return 'Email is missing domain after @';
    if (domain.length > 255) return 'Email domain is too long';
    if (!domain.includes('.')) return 'Email domain must contain a dot';
    if (domain.startsWith('.')) return 'Email domain cannot start with a dot';
    if (domain.endsWith('.')) return 'Email domain cannot end with a dot';
    if (domain.includes('..')) return 'Email domain has consecutive dots';
    if (domain.startsWith('-')) return 'Email domain cannot start with a hyphen';

    if (this._disposableDomains.has(domain.toLowerCase())) return 'Temporary or disposable emails are not allowed';

    const labels = domain.split('.');
    for (const label of labels) {
      if (label.length === 0) return 'Email domain has an empty section';
      if (label.length > 63) return `Domain section "${label}" is too long`;
      if (label.startsWith('-')) return `Domain section "${label}" cannot start with -`;
      if (label.endsWith('-')) return `Domain section "${label}" cannot end with -`;
      if (!/^[a-zA-Z0-9\-]+$/.test(label)) return `Domain section "${label}" has invalid characters`;
    }

    const tld = labels[labels.length - 1].toLowerCase();
    if (tld.length < 2) return `Domain extension ".${tld}" is too short`;
    if (tld.length > 6) return `Domain extension ".${tld}" is too long`;
    if (!/^[a-zA-Z]+$/.test(tld)) return 'Domain extension must be letters only';
    if (!this._validTlds.has(tld)) return `".${tld}" is not a valid extension`;

    const domainName = labels[labels.length - 2];
    if (domainName.length < 2) return `Domain name "${domainName}" is too short`;

    if (!this._emailRegex.test(input)) return 'Enter a valid email address';
    return null;
  }

  private static _validateIndianPhoneDetailed(input: string): string | null {
    if (input.includes(' ')) {
      return 'Mobile number must not contain spaces';
    }
    if (!this._digitsOnly.test(input)) {
      return 'Mobile number must be digits only';
    }
    if (input.length < 10) {
      return 'Mobile number must be 10 digits';
    }
    if (input.length > 10) {
      return 'Mobile number must be 10 digits';
    }
    if (!/^[6-9]/.test(input)) {
      return 'Mobile number must start with 6, 7, 8, or 9';
    }
    if (/^(\d)\1{9}$/.test(input)) {
      return 'Enter a valid mobile number';
    }
    if (!this._indianPhoneRegex.test(input)) {
      return 'Enter a valid mobile number';
    }
    return null;
  }

  // ─── Enforcer helper to throw HttpError ────────────────────────────────
  static enforce(errorMsg: string | null, statusCode: number = 400) {
    if (errorMsg) {
      throw new HttpError(errorMsg, statusCode);
    }
  }
}
