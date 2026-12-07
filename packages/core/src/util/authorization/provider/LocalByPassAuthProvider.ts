// SPDX-FileCopyrightText: 2025 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import type { FastifyRequest } from 'fastify';
import type { ILogObj } from 'tslog';
import { Logger } from 'tslog';
import type { IApiAuthProvider, UserInfo } from '@citrineos/base';
import { ApiAuthenticationResult, ApiAuthorizationResult } from '@citrineos/base';
import jwt from 'jsonwebtoken';
import { RbacRulesLoader } from '../rbac/RbacRulesLoader.js';

/**
 * A local bypass authentication provider that doesn't perform actual authentication
 * Only for development and testing environments
 */
export class LocalBypassAuthProvider implements IApiAuthProvider {
  private readonly _logger: Logger<ILogObj>;
  private readonly _rulesLoader: RbacRulesLoader;
  private readonly _defaultTenantId: string = '1';

  /**
   * Creates a new local bypass authentication provider
   *
   * @param logger Optional logger instance
   */
  constructor(logger?: Logger<ILogObj>) {
    this._logger = logger
      ? logger.getSubLogger({ name: this.constructor.name })
      : new Logger<ILogObj>({ name: this.constructor.name });

    this._logger.warn(
      '⚠️ WARNING: Using LocalBypassAuthProvider - This should only be used in development environments',
    );
    this._rulesLoader = new RbacRulesLoader('rbac-rules.json', this._logger);
  }

  async extractToken(request: FastifyRequest): Promise<string | null> {
    const query = request.query as any;
    if (query && query.token) {
      return query.token;
    }

    const authHeader = request.headers.authorization;
    if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
      return authHeader.substring(7).trim();
    }
    // No Bearer token provided — return null to trigger 401 Unauthorized.
    // Login/auth endpoints are already excluded via ApiAuthPlugin's isExcludedRoute().
    this._logger.warn('LocalBypassAuthProvider: No Bearer token found — rejecting request');
    return null;
  }

  /**
   * Always returns a successful authentication with admin user
   *
   * @param token Ignored, can be any string
   * @returns Authentication result with admin user info
   */
  async authenticateToken(_token: string): Promise<ApiAuthenticationResult> {
    this._logger.debug(
      'LocalBypassAuthProvider.authenticateToken: Parsing token for user info',
    );

    let decoded: any = {};
    console.log({ decoded: decoded, token: _token });
    if (_token && _token !== 'local-bypass-token') {
      try {
        decoded = jwt.decode(_token) || {};
        console.log('Decoded JWT payload:', decoded);
      } catch (e) {
        this._logger.error('Failed to decode token in bypass provider', e);
      }
    }

    // Set data from JWT if available, otherwise use defaults
    const user: UserInfo = {
      id: decoded.user_id || decoded.sub || 'local-admin',
      name: decoded.preferred_username || decoded.name || 'Local Admin',
      email: decoded.email || 'admin@local',
      roles: decoded.roles || ['admin', 'user', 'SUPER_ADMIN'],
      groups: ['administrators'],
      tenantId: String(decoded.tenant_id || '1'),
      metadata: {
        isLocalBypass: true,
      },
    };

    return ApiAuthenticationResult.success(user);
  }

  /**
   * Checks if user has access to request URL/Method based on RBAC rules
   *
   * @param user User information
   * @param request Fastify request
   * @returns Authorization result
   */
  async authorizeUser(user: UserInfo, request: FastifyRequest): Promise<ApiAuthorizationResult> {
    try {
      const userRolesLower = (user.roles || []).map((r) => r.toLowerCase());
      if (userRolesLower.includes('super_admin') || userRolesLower.includes('admin')) {
        return ApiAuthorizationResult.success();
      }

      const url = request.url;
      const method = request.method;
      const tenantId = (request.query as { tenantId?: string }).tenantId || this._defaultTenantId;

      const requiredRoles = this._rulesLoader.getRequiredRoles(tenantId, url, method);

      // If no specific role is found for the requested resource and tenant, allow authenticated user access
      if (!requiredRoles || requiredRoles.length === 0) {
        return ApiAuthorizationResult.success();
      }

      if (this.userHasRequiredRole(user, requiredRoles)) {
        this._logger.debug(`Authorization succeeded for ${user.id} on ${method} ${url}`);
        return ApiAuthorizationResult.success();
      }

      console.error(`[AUTH_DEBUG] Authorization failed. URL: ${url}, Method: ${method}, User Roles: ${JSON.stringify(user.roles)}, Required: ${JSON.stringify(requiredRoles)}`);

      this._logger.warn(`Authorization failed: User ${user.id} lacks required roles for ${method} ${url}`);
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
   * Check if a user has any of the required roles
   */
  private userHasRequiredRole(user: UserInfo, requiredRoles: string[]): boolean {
    const userRolesLower = user.roles.map((r) => r.toLowerCase());
    return userRolesLower.some((userRole) =>
      requiredRoles.map((rr) => rr.toLowerCase()).includes(userRole)
    );
  }
}
