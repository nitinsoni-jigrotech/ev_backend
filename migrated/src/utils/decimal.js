import Decimal from 'decimal.js';

export { Decimal };

export function toDecimal(value, fallback = 0) {
  if (value === null || value === undefined || value === '') {
    return new Decimal(fallback);
  }
  return new Decimal(String(value));
}

export function round2(value) {
  if (value === null || value === undefined || value === '') return 0;
  const d = value instanceof Decimal ? value : new Decimal(String(value));
  return d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
}

export const CURRENCY_CODES = ['USD', 'EUR', 'CAD', 'GBP', 'INR'];
export const CURRENCY_SCALES = [2];

const currencyCache = new Map();

export class Currency {
  constructor(code, scale = 2) {
    if (!CURRENCY_CODES.includes(code)) {
      throw new Error(`Unsupported currency code: ${code}`);
    }
    if (!CURRENCY_SCALES.includes(scale)) {
      throw new Error(`Unsupported currency scale: ${scale}`);
    }
    this._code = code;
    this._scale = scale;
  }

  static of(code) {
    if (!currencyCache.has(code)) {
      currencyCache.set(code, new Currency(code, 2));
    }
    return currencyCache.get(code);
  }

  get code() {
    return this._code;
  }

  get scale() {
    return this._scale;
  }
}

export class Money {
  constructor(amount, currency) {
    if (amount === null || amount === undefined) {
      throw new Error('Money amount must not be null');
    }
    if (!currency) {
      throw new Error('Money currency must not be null');
    }
    try {
      this._amount = amount instanceof Decimal ? amount : new Decimal(String(amount));
    } catch {
      throw new Error(`Invalid money amount: ${amount}`);
    }
    this._currency = currency instanceof Currency ? currency : Currency.of(currency);
  }

  static of(amount, currency) {
    return new Money(amount, currency);
  }

  static USD(amount) {
    return new Money(amount, Currency.of('USD'));
  }

  get amount() {
    return this._amount;
  }

  get currency() {
    return this._currency;
  }

  _requireSameCurrency(other) {
    if (this._currency.code !== other._currency.code) {
      throw new Error(`Currency mismatch: ${this._currency.code} vs ${other._currency.code}`);
    }
  }

  multiply(multiplier) {
    return new Money(this._amount.times(new Decimal(String(multiplier))), this._currency);
  }

  add(other) {
    this._requireSameCurrency(other);
    return new Money(this._amount.plus(other._amount), this._currency);
  }

  subtract(other) {
    this._requireSameCurrency(other);
    return new Money(this._amount.minus(other._amount), this._currency);
  }

  /**
   * Preserves original Big.js round(scale, 0) (RoundDown / truncate toward zero)
   */
  roundToCurrencyScale() {
    return new Money(
      this._amount.toDecimalPlaces(this._currency.scale, Decimal.ROUND_DOWN),
      this._currency,
    );
  }

  toNumber() {
    return this._amount.toNumber();
  }

  equals(other) {
    return this._currency === other._currency && this._amount.eq(other._amount);
  }

  greaterThan(other) {
    this._requireSameCurrency(other);
    return this._amount.gt(other._amount);
  }

  greaterThanOrEqual(other) {
    this._requireSameCurrency(other);
    return this._amount.gte(other._amount);
  }

  lessThan(other) {
    this._requireSameCurrency(other);
    return this._amount.lt(other._amount);
  }

  lessThanOrEqual(other) {
    this._requireSameCurrency(other);
    return this._amount.lte(other._amount);
  }

  isZero() {
    return this._amount.isZero();
  }

  isPositive() {
    return this._amount.gt(0);
  }

  isNegative() {
    return this._amount.lt(0);
  }
}
