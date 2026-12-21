import fs from 'node:fs/promises';
import path from 'node:path';
import { RbacRulesSchema } from './systemConfigSchema.js';

export class UrlMatcher {
  static match(url, pattern) {
    if (url === pattern) return true;
    if (pattern.endsWith('/*')) {
      const basePattern = pattern.slice(0, -1);
      return url === basePattern || url.startsWith(basePattern);
    }
    const patternSegments = pattern.split('/').filter(Boolean);
    const urlSegments = url.split('/').filter(Boolean);
    if (patternSegments.length !== urlSegments.length) return false;
    for (let i = 0; i < patternSegments.length; i++) {
      if (patternSegments[i].startsWith(':')) continue;
      if (patternSegments[i] !== urlSegments[i]) return false;
    }
    return true;
  }
}

export class RbacRulesLoader {
  constructor(rulesFilePath = 'rbac-rules.json', logger = console) {
    this._rules = {};
    this._logger = logger;
    this._ready = this.loadRules(rulesFilePath).catch((err) => {
      this._logger.error?.('Failed to initialize RBAC rules:', err);
    });
  }

  async ready() {
    return this._ready;
  }

  async loadRules(filePath) {
    const candidates = [
      path.resolve(process.cwd(), filePath),
      path.resolve(process.cwd(), 'migrated', filePath),
      path.resolve(import.meta.dirname, '../../', filePath),
    ];

    let raw = null;
    for (const candidate of candidates) {
      try {
        raw = await fs.readFile(candidate, 'utf8');
        break;
      } catch (err) {
        if (!err || err.code !== 'ENOENT') throw err;
      }
    }

    if (raw === null) {
      this._logger.warn?.('RBAC rules file not found, using empty rules');
      return;
    }

    const parsed = JSON.parse(raw);
    const result = RbacRulesSchema.safeParse(parsed);
    if (!result.success) {
      throw new Error(`Invalid RBAC rules format: ${result.error.message}`);
    }
    this._rules = result.data;
  }

  getRequiredRoles(tenantId, url, method) {
    const upperMethod = String(method || 'GET').toUpperCase();
    const cleanUrl = this.normalizeUrl(url);
    const tenantRules = this._rules[String(tenantId)] || this._rules['1'];
    if (!tenantRules) return null;

    const exactUrlRules = tenantRules[cleanUrl];
    if (exactUrlRules) {
      return exactUrlRules[upperMethod] || exactUrlRules['*'] || null;
    }

    for (const pattern of Object.keys(tenantRules)) {
      if (UrlMatcher.match(cleanUrl, pattern)) {
        const methodRules = tenantRules[pattern];
        const roles = methodRules[upperMethod] || methodRules['*'];
        if (roles) return roles;
      }
    }
    return null;
  }

  normalizeUrl(url) {
    let cleanUrl = String(url || '/').split('?')[0].split('#')[0];
    if (cleanUrl.length > 1 && cleanUrl.endsWith('/')) {
      cleanUrl = cleanUrl.slice(0, -1);
    }
    if (!cleanUrl.startsWith('/')) {
      cleanUrl = '/' + cleanUrl;
    }
    return cleanUrl;
  }
}
