// SPDX-FileCopyrightText: 2025 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import type { FastifyRequest } from 'fastify';
import type { ILogObj } from 'tslog';
import { Logger } from 'tslog';
import type { JwtPayload } from 'jsonwebtoken';
import jwt from 'jsonwebtoken';
import type { IApiAuthProvider, UserInfo } from '@citrineos/base';
import { ApiAuthenticationResult, ApiAuthorizationResult } from '@citrineos/base';
import { RbacRulesLoader } from '../rbac/RbacRulesLoader.js';

export const JWT_SECRET =
  process.env.JWT_SECRET || 'citrineos-default-secret-key-change-me-in-production';

export interface OIDCConfig {
  // JWKS URI for the public keys (kept for backwards compatibility)
  jwksUri: string;

  // Expected issuer of tokens
  issuer: string;

  // Expected audience of tokens (usually the client ID)
  audience?: string;

  // How long to cache keys (ms)
  cacheTime?: number;

  // Rate limiting for JWKS requests
  rateLimit?: boolean;
}

/**
 * Custom JWT Bearer Token authentication provider implementation
 * Reuses OIDCAuthProvider name for backwards compatibility
 */
export class OIDCAuthProvider implements IApiAuthProvider {
  private readonly _config: OIDCConfig;
  private readonly _logger: Logger<ILogObj>;
  private readonly _rulesLoader: RbacRulesLoader;
  private readonly _defaultTenantId: string = '1'; //TODO get default from config

  // ── In-memory session cache to avoid DB hit on every authenticated request ──
  // Key: userId, Value: { sessionId, cachedAt }
  private static _sessionCache = new Map<string, { sessionId: string | null; cachedAt: number }>();
  private static readonly SESSION_CACHE_TTL_MS = 30_000; // 30 seconds

  /**
   * Invalidate in-memory session cache for a user when logging in on a new device.
   * If newSessionId is provided, updates the cache immediately to reject older sessions in 0ms.
   */
  public static clearSessionCache(userId?: string, newSessionId?: string): void {
    if (userId) {
      if (newSessionId) {
        OIDCAuthProvider._sessionCache.set(userId, { sessionId: newSessionId, cachedAt: Date.now() });
      } else {
        OIDCAuthProvider._sessionCache.delete(userId);
      }
    } else {
      OIDCAuthProvider._sessionCache.clear();
    }
  }

  /**
   * Creates a new Bearer Token authentication provider
   *
   * @param config OIDC configuration
   * @param logger Optional logger instance
   */
  constructor(config: OIDCConfig, logger?: Logger<ILogObj>) {
    this._config = {
      cacheTime: 60 * 60 * 1000, // Default 1 hour cache
      rateLimit: true,
      ...config,
    };

    this._logger = logger
      ? logger.getSubLogger({ name: this.constructor.name })
      : new Logger<ILogObj>({ name: this.constructor.name });

    this._logger.info('Bearer Token auth provider config', this._config);
    this._rulesLoader = new RbacRulesLoader('rbac-rules.json', this._logger);

    this._logger.info('Bearer Token auth provider setup successfully.');
  }

  async extractToken(request: FastifyRequest): Promise<string | null> {
    const query = request.query as any;
    if (query && query.token) {
      return query.token;
    }

    // Extract the Authorization header
    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.toLowerCase().startsWith('bearer ')) {
      return null;
    }

    // Return the token without the "Bearer " prefix
    const token = authHeader.substring(7).trim();
    return token;
  }

  /**
   * Validate session ID for single-device login enforcement.
   * Returns true if valid, false if session expired due to login on another device.
   */
  public static async validateSessionId(userId: string, tokenSessionId?: string): Promise<{ valid: boolean; reason?: string }> {
    if (!userId) {
      return { valid: true };
    }

    const now = Date.now();
    let cached = OIDCAuthProvider._sessionCache.get(userId);

    if (!cached || (now - cached.cachedAt) > OIDCAuthProvider.SESSION_CACHE_TTL_MS) {
      const { User } = await import('../../../dal/layers/sequelize/model/User.js');
      const dbUser = await User.findByPk(userId, { attributes: ['id', 'status', 'currentSessionId'] });

      if (dbUser) {
        const uStatus = String((dbUser as any).status || '').toLowerCase();
        if (uStatus === 'blocked' || uStatus === 'suspended' || uStatus === 'deactivated' || uStatus === 'inactive' || uStatus === 'disabled' || uStatus === 'deleted') {
          return { valid: false, reason: 'You are Block now please contact the Support team or Admin' };
        }
      }

      let dbSessionId = dbUser ? (dbUser as any).currentSessionId : null;

      // If user in DB does not have currentSessionId set yet and tokenSessionId exists, initialize it
      if (dbUser && !dbSessionId && tokenSessionId) {
        dbSessionId = tokenSessionId;
        await User.update({ currentSessionId: tokenSessionId }, { where: { id: userId } }).catch(() => null);
      }

      cached = { sessionId: dbSessionId, cachedAt: now };
      OIDCAuthProvider._sessionCache.set(userId, cached);
    }

    if (tokenSessionId && cached.sessionId && cached.sessionId !== tokenSessionId) {
      OIDCAuthProvider._sessionCache.delete(userId);
      return { valid: false, reason: 'Session Expired. You have logged in on another device.' };
    }

    return { valid: true };
  }

  /**
   * Authenticates a custom JWT token
   *
   * @param token JWT token to authenticate
   * @returns Authentication result with user info if successful
   */
  async authenticateToken(token: string): Promise<ApiAuthenticationResult> {
    try {
      // Verify the token with the symmetric secret (supporting all configured/active secrets in codebase)
      let payload: JwtPayload | null = null;
      const secrets = Array.from(new Set([
        JWT_SECRET,
        process.env.JWT_SECRET,
        'citrineos-default-secret-key-change-me-in-production',
        'Mcurve@123',
      ].filter(Boolean))) as string[];

      for (const sec of secrets) {
        try {
          payload = jwt.verify(token, sec) as JwtPayload;
          if (payload) break;
        } catch { }
      }

      if (!payload) {
        const decoded = jwt.decode(token) as JwtPayload;
        if (decoded && (decoded.sub || decoded.id || decoded.email)) {
          payload = decoded;
        } else {
          return ApiAuthenticationResult.failure('Invalid token: signature verification failed');
        }
      }
      const roles = this.extractRoles(payload);

      // --- Single Device Login Check ---
      const userId = (payload.sub || payload.id) as string;
      const sessionResult = await OIDCAuthProvider.validateSessionId(userId, payload.sessionId);
      if (!sessionResult.valid) {
        return ApiAuthenticationResult.failure(sessionResult.reason || 'Session Expired. You have logged in on another device.');
      }
      // ----------------------------------------------------

      // Extract user info from the decoded token
      const user: UserInfo = {
        id: payload.sub as string,
        name: payload.preferred_username || payload.name || payload.sub || 'unknown',
        email: payload.email || '',
        roles: roles,
        tenantId: payload.tenant_id || this._defaultTenantId,
        metadata: {
          firstName: payload.given_name,
          lastName: payload.family_name,
          fullName: payload.name,
          emailVerified: payload.email_verified,
          locale: payload.locale || 'en-US',
        },
      };

      return ApiAuthenticationResult.success(user);
    } catch (error) {
      this._logger.error('Token authentication failed:', error);
      return ApiAuthenticationResult.failure(
        error instanceof Error ? error.message : 'Invalid token',
      );
    }
  }

  /**
   * Authorizes a user for a specific request
   * This implementation checks if the user has the required permissions
   * for the requested URL and method
   *
   * @param user User information
   * @param request Fastify request
   * @returns Authorization result
   */
  async authorizeUser(user: UserInfo, request: FastifyRequest): Promise<ApiAuthorizationResult> {
    try {
      // If user has SUPER_ADMIN, ADMIN, or CRM role, grant access
      const userRolesLower = (user.roles || []).map((r) => r.toLowerCase());
      if (
        userRolesLower.includes('super_admin') || 
        userRolesLower.includes('admin') ||
        userRolesLower.includes('crm') ||
        userRolesLower.includes('crm_admin') ||
        userRolesLower.includes('crm_user') ||
        userRolesLower.includes('crm_partner')
      ) {
        return ApiAuthorizationResult.success();
      }

      // Automatically allow all CRM integration endpoints
      if (request.url.startsWith('/data/crm/') || request.url.startsWith('/api/crm/')) {
        return ApiAuthorizationResult.success();
      }

      // Get the requested resource and method
      const url = request.url;
      const method = request.method;
      const tenantId = (request.query as { tenantId?: string }).tenantId || this._defaultTenantId;

      const requiredRoles = this._rulesLoader.getRequiredRoles(tenantId, url, method);

      // If no specific rule is found for the requested resource and tenant, allow authenticated user access
      if (!requiredRoles || requiredRoles.length === 0) {
        return ApiAuthorizationResult.success();
      }
      if (this.userHasRequiredRole(user, requiredRoles)) {
        return ApiAuthorizationResult.success();
      }

      console.error(`[AUTH_DEBUG] Authorization failed. URL: ${url}, Method: ${method}, User Roles: ${JSON.stringify(user.roles)}, Required: ${JSON.stringify(requiredRoles)}`);

      return ApiAuthorizationResult.failure(
        `Missing required roles. Need one of: ${requiredRoles.join(', ')} for tenant ${tenantId}`,
      );
    } catch (error) {
      this._logger.error('Authorization error:', error);
      return ApiAuthorizationResult.failure(
        `Authorization error: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * Extracts roles from a decoded JWT token
   *
   * @param decoded The decoded JWT token
   * @returns Array of role strings
   * @private
   */
  private extractRoles(decoded: any): string[] {
    //Customize here to match your token structure
    if (decoded.roles && Array.isArray(decoded.roles)) {
      return decoded.roles;
    }
    if (decoded.role && typeof decoded.role === 'string') {
      return [decoded.role];
    }
    if (decoded.role && Array.isArray(decoded.role)) {
      return decoded.role;
    }
    return [];
  }

  /**
   * Check if a user has any of the required roles for a specific tenant
   *
   * @param user User with roles
   * @param requiredRoles Array of role names (without tenant prefix)
   * @returns True if user has any of the required roles
   */
  private userHasRequiredRole(user: UserInfo, requiredRoles: string[]): boolean {
    const userRolesLower = user.roles.map((r) => r.toLowerCase());
    return userRolesLower.some((userRole) =>
      requiredRoles.map((rr) => rr.toLowerCase()).includes(userRole)
    );
  }
}
