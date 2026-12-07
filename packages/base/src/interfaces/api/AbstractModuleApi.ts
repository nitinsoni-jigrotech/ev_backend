// SPDX-FileCopyrightText: 2025 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import 'reflect-metadata';
import type { ILogObj } from 'tslog';
import { Logger } from 'tslog';
import type { IDataEndpointDefinition } from './DataEndpointDefinition.js';
import type { IMessageEndpointDefinition } from './MessageEndpointDefinition.js';
import { METADATA_DATA_ENDPOINTS, METADATA_MESSAGE_ENDPOINTS } from './metadata.js';
import { HttpMethod } from './HttpMethods.js';
import type { SystemConfig } from '../../config/types.js';
import type { OcppRequest } from '../../ocpp/internal-types.js';
import { ConfigStoreFactory } from '../../config/ConfigStore.js';
import { MessageConfirmationSchema } from '../../ocpp/persistence/querySchema.js';
import { Namespace, OCPP1_6_Namespace } from '../../ocpp/persistence/namespace.js';
import { OCPPVersion } from '../../ocpp/rpc/message.js';
import { systemConfigSchema } from '../../config/types.js';
import { OCPP2_Namespace } from '../../ocpp/persistence/index.js';
import type { CallAction } from '../../ocpp/rpc/message.js';
import type { IMessageConfirmation } from '../messages/index.js';
import type { IModule } from '../modules/Module.js';
import { IMessageQuerystringSchema } from './MessageQuerystring.js';
import type { IModuleApi } from './ModuleApi.js';
import { AuthorizationSecurity } from './AuthorizationSecurity.js';
import { z } from 'zod';

/**
 * Abstract module api class implementation.
 */
export abstract class AbstractModuleApi<T extends IModule> implements IModuleApi {
  protected readonly _server: FastifyInstance;
  protected readonly _module: T;
  protected readonly _logger: Logger<ILogObj>;
  protected readonly _ocppVersion: OCPPVersion | null;

  constructor(
    module: T,
    server: FastifyInstance,
    ocppVersion: OCPPVersion | null,
    logger?: Logger<ILogObj>,
  ) {
    this._module = module;
    this._server = server;
    this._ocppVersion = ocppVersion;

    this._logger = logger
      ? logger.getSubLogger({ name: this.constructor.name })
      : new Logger<ILogObj>({ name: this.constructor.name });
    this._init(this._module);
  }

  /**
   * Initializes the API for the given module.
   *
   * @param {T} module - The module to initialize the API for.
   */
  protected _init(module: T): void {
    (
      Reflect.getMetadata(
        METADATA_MESSAGE_ENDPOINTS,
        this.constructor,
      ) as Array<IMessageEndpointDefinition>
    )?.forEach((expose) => {
      this._addMessageRoute.call(
        this,
        expose.action,
        expose.method,
        typeof expose.bodySchema === 'function' ? expose.bodySchema(this) : expose.bodySchema,
        expose.optionalQuerystrings,
      );
    });

    const dataEndpointDefinitions = Reflect.getMetadata(
      METADATA_DATA_ENDPOINTS,
      this.constructor,
    ) as Array<IDataEndpointDefinition>;
    dataEndpointDefinitions?.forEach((expose) => {
      this._addDataRoute.call(
        this,
        expose.namespace,
        expose.method,
        expose.httpMethod,
        expose.querySchema,
        expose.paramSchema,
        expose.headerSchema,
        expose.bodySchema,
        expose.responseSchema,
        expose.tags,
        expose.description,
        expose.security,
      );
    });

    if (dataEndpointDefinitions && dataEndpointDefinitions.length > 0) {
      this.registerSystemConfigRoutes(module);
    }
  }

  /**
   * Add a message route to the server.
   *
   * @param {CallAction} action - The action to be called.
   * @param {Function} method - The method to be executed.
   * @param {object} bodySchema - The schema for the route.
   * @param {Record<string, any>} optionalQuerystrings - Optional querystrings for the route.
   * @return {void}
   */
  protected _addMessageRoute(
    action: CallAction,
    method: (...args: any[]) => any,
    bodySchema: object,
    optionalQuerystrings?: Record<string, any>,
  ): void {
    if (!bodySchema) {
      this._logger.debug(
        `Skipping message route for ${action} — schema not available for ${this._ocppVersion}`,
      );
      return;
    }
    this._logger.debug(`Adding message route for ${action}`, this._toMessagePath(action));

    /**
     * Executes the handler function for the given request.
     *
     * @param {FastifyRequest<{ Body: OcppRequest, Querystring: IMessageQuerystring }>} request - The request object containing the body and querystring.
     * @return {Promise<IMessageConfirmation>} The promise that resolves to the message confirmation.
     */
    const _handler = async (
      request: FastifyRequest<{
        Body: OcppRequest;
        Querystring: Record<string, any>;
      }>,
    ): Promise<IMessageConfirmation[]> => {
      const { identifier, tenantId, callbackUrl, ...extraQueries } = request.query;

      const identifiers = Array.isArray(identifier) ? identifier : [identifier];

      return method.call(
        this,
        identifiers,
        request.body,
        callbackUrl,
        tenantId,
        Object.keys(extraQueries).length > 0 ? extraQueries : undefined,
      );
    };

    const mergedQuerySchema: any = {
      ...IMessageQuerystringSchema,
      properties: {
        ...IMessageQuerystringSchema.properties,
        ...(optionalQuerystrings || {}),
      },
    };

    const _opts: any = {
      method: HttpMethod.Post,
      url: this._toMessagePath(action),
      handler: _handler,
      schema: {
        body: bodySchema,
        querystring: mergedQuerySchema,
        response: {
          200: {
            $id: 'MessageConfirmationSchemaArray',
            type: 'array',
            items: MessageConfirmationSchema,
          },
        },
      } as const,
    };

    this.registerSchemaForOpts(this._server, _opts);
    try {
      this._server.route(_opts);
    } catch (err: any) {
      if (err?.code !== 'FST_ERR_DUPLICATED_ROUTE' && !String(err?.message).includes('already declared')) {
        throw err;
      }
    }
  }

  /**
   * Add a message route to the server.
   *
   * @param {OCPP2_Namespace | OCPP1_6_Namespace | Namespace} namespace - The entity type.
   * @param {Function} method - The method to be executed.
   * @param {HttpMethod} httpMethod - The HTTP method to be used.
   * @param {object} querySchema - The schema for the querystring.
   * @param {object} paramSchema - The schema for the parameters.
   * @param {object} headerSchema - The schema for the headers.
   * @param {object} bodySchema - The schema for the body.
   * @param {object} responseSchema - The schema for the response.
   * @param {string[]} tags - The tags for the route.
   * @param {string} description - The description for the route.
   * @param {object[]} security - The security for the route.
   * @return {void}
   */
  protected _addDataRoute(
    namespace: OCPP2_Namespace | OCPP1_6_Namespace | Namespace,
    method: (...args: any[]) => any,
    httpMethod: HttpMethod,
    querySchema?: object,
    paramSchema?: object,
    headerSchema?: object,
    bodySchema?: object,
    responseSchema?: object,
    tags?: string[],
    description?: string,
    security?: object[],
  ): void {
    this._logger.debug(
      `Adding data route for ${namespace}`,
      this._toDataPath(namespace),
      httpMethod,
    );
    const schema: Record<string, any> = {};
    if (querySchema) {
      schema['querystring'] = querySchema;
    }
    if (bodySchema) {
      schema['body'] = bodySchema;
    }
    if (paramSchema) {
      schema['params'] = paramSchema;
    }
    if (headerSchema) {
      schema['headers'] = headerSchema;
    }
    if (responseSchema) {
      schema['response'] = {
        200: responseSchema,
      };
    }
    if (tags) {
      schema['tags'] = tags;
    } else {
      const namespaceParts = namespace.toString().split('/');
      schema['tags'] = [
        namespaceParts[0]
          ? namespaceParts[0].charAt(0).toUpperCase() + namespaceParts[0].slice(1)
          : 'API',
      ];
    }
    if (description) {
      schema['description'] = description;
    }
    if (security) {
      schema['security'] = security;
    }

    /**
     * Handles the request and returns a Promise resolving to an object.
     *
     * @param {FastifyRequest<{ Body: object, Querystring: object }>} request - the request object
     * @param {FastifyReply} reply - the reply object
     * @return {Promise<any>} - a Promise resolving to an object
     */
    const _handler = async (
      request: FastifyRequest<{
        Body: object;
        Querystring: object;
      }>,
      reply: FastifyReply,
    ): Promise<unknown> =>
      (method.call(this, request, reply) as Promise<undefined | string | object>).catch((err) => {
        // TODO: figure out better error codes & messages
        this._logger.error('Error in handling data route', err);
        const statusCode = err.statusCode ? err.statusCode : 500;
        reply.status(statusCode).send(err);
      });

    const _opts: any = {
      method: httpMethod,
      url: this._toDataPath(namespace),
      schema: schema,
      handler: _handler,
    };

    if (
      !!schema &&
      !!schema.headers &&
      !!schema.headers.properties &&
      !!schema.headers.properties.Authorization
    ) {
      _opts['preHandler'] = (this._server as unknown as any).auth([
        (this._server as unknown as any).authorization,
      ]);
      if (!_opts['security']) {
        _opts.schema['security'] = [AuthorizationSecurity];
      } else {
        _opts.schema['security'].push(AuthorizationSecurity);
      }
    }

    this.registerSchemaForOpts(this._server, _opts);
    try {
      this._server.route<{ Body: object; Querystring: object }>(_opts);
    } catch (err: any) {
      if (err?.code !== 'FST_ERR_DUPLICATED_ROUTE' && !String(err?.message).includes('already declared')) {
        throw err;
      }
    }
  }

  private registerSchemaForOpts = (fastifyInstance: FastifyInstance, _opts: any) => {
    if (_opts?.schema?.['querystring']) {
      const res = this.registerSchema(fastifyInstance, _opts.schema['querystring']);
      if (res) _opts.schema['querystring'] = res;
    }
    if (_opts?.schema?.['body']) {
      const res = this.registerSchema(
        fastifyInstance,
        _opts.schema['body'],
        this._ocppVersion ? `${this._ocppVersion}-` : '',
      );
      if (res) _opts.schema['body'] = res;
    }
    if (_opts?.schema?.['params']) {
      const res = this.registerSchema(fastifyInstance, _opts.schema['params']);
      if (res) _opts.schema['params'] = res;
    }
    if (_opts?.schema?.['headers']) {
      const res = this.registerSchema(fastifyInstance, _opts.schema['headers']);
      if (res) _opts.schema['headers'] = res;
    }
    if (_opts?.schema?.['response']?.[200]) {
      const res = this.registerSchema(fastifyInstance, _opts.schema['response'][200]);
      if (res) {
        _opts.schema['response'] = {
          200: res,
        };
      }
    }
  };

  protected registerSchema = (
    fastifyInstance: FastifyInstance,
    schema: any,
    schemaIdPrefix?: string,
  ): object | null => {
    if (!schema || typeof schema !== 'object') {
      return schema;
    }

    let id = schema['$id'];

    try {
      const schemaCopy = this.removeUnknownKeys(schema);
      if (id && schemaIdPrefix) {
        id = schemaIdPrefix + id;
        schemaCopy['$id'] = id;
        this._logger.debug(`Update schema id: ${schemaCopy['$id']}`);
      }
      if (
        schemaCopy.required &&
        Array.isArray(schemaCopy.required) &&
        schemaCopy.required.length === 0
      ) {
        delete schemaCopy.required;
      }
      if (schema.definitions) {
        schemaCopy.definitions = this.removeUnknownKeys(schema.definitions);
        Object.keys(schema.definitions).forEach((key) => {
          const definition = schema.definitions[key];
          if (!definition['$id']) {
            definition['$id'] = key;
          }
          this.registerSchema(fastifyInstance, definition);
        });
      }

      if (id) {
        try {
          fastifyInstance.addSchema(schemaCopy);
        } catch (e: any) {
          if (e.code !== 'FST_ERR_SCH_ALREADY_PRESENT') {
            this._logger.warn('Could not add schema to fastifyInstance', e?.message || e);
          }
        }
        const inlineCopy = { ...schemaCopy };
        delete inlineCopy['$id'];
        return inlineCopy;
      } else {
        return schemaCopy;
      }
    } catch (e: any) {
      if (e.code !== 'FST_ERR_SCH_ALREADY_PRESENT') {
        this._logger.error('Could not register schema', e, schema);
      }
      const inlineCopy = this.removeUnknownKeys(schema);
      if (inlineCopy && typeof inlineCopy === 'object') {
        delete inlineCopy['$id'];
      }
      return inlineCopy;
    }
  };

  protected registerSystemConfigRoutes(module: T) {
    this._addDataRoute.call(
      this,
      OCPP2_Namespace.SystemConfig,
      () => new Promise((resolve) => resolve(module.config)),
      HttpMethod.Get,
    );

    const systemConfigJsonSchema = z.toJSONSchema(systemConfigSchema, {
      target: 'openapi-3.0',
    });
    this._addDataRoute.call(
      this,
      OCPP2_Namespace.SystemConfig,
      async (request: FastifyRequest<{ Body: SystemConfig }>) => {
        await ConfigStoreFactory.getInstance().saveConfig(request.body);
        module.config = request.body;
      },
      HttpMethod.Put,
      undefined,
      undefined,
      undefined,
      {
        ...systemConfigJsonSchema,
        $id: 'SystemConfigSchema',
      },
    );
  }

  // TODO: for performance reasons can these unknown keys be removed directly from schemas?
  private removeUnknownKeys = (schema: any): any => {
    // Create a deep copy of the schema
    const schemaCopy = structuredClone(schema); // Use structuredClone for a true deep copy

    const cleanSchema = (obj: any) => {
      if (typeof obj !== 'object' || obj === null) return;

      // Remove specific unknown keys
      for (const unknownKey of ['comment', 'javaType', 'tsEnumNames']) {
        if (unknownKey in obj) {
          delete obj[unknownKey];
        }
      }

      // Remove `additionalItems` if `items` is not an array
      if ('items' in obj && !Array.isArray(obj.items) && 'additionalItems' in obj) {
        delete obj.additionalItems;
      }

      // Remove `additionalProperties` if `type` is not "object"
      if ('additionalProperties' in obj && obj.type !== 'object') {
        delete obj.additionalProperties;
      }

      // Recursively process nested objects
      for (const key in obj) {
        if (typeof obj[key] === 'object') {
          cleanSchema(obj[key]);
        }
      }
    };

    // Clean the copied schema
    cleanSchema(schemaCopy);

    return schemaCopy;
  };

  /**
   * Convert a {@link CallAction} to a normed lowercase URL path.
   *
   * @param {CallAction} input - The {@link CallAction} to convert to a URL path.
   * @param {string} prefix - The module name.
   * @returns {string} - String representation of URL path.
   */
  protected _toMessagePath(input: CallAction, prefix?: string): string {
    const endpointPrefix = prefix || '';
    const endpointVersion = (this._ocppVersion ? this._ocppVersion : OCPPVersion.OCPP2_0_1).replace(
      /^ocpp/,
      '',
    );
    return `/ocpp/${endpointVersion}${!endpointPrefix.startsWith('/') ? '/' : ''}${endpointPrefix}${!endpointPrefix.endsWith('/') ? '/' : ''}${input.charAt(0).toLowerCase() + input.slice(1)}`;
  }

  /**
   * Convert a namespace to a normed lowercase URL path.
   *
   * @param {OCPP2_Namespace | OCPP1_6_Namespace | Namespace} input - The {@link OCPP2_Namespace} or {@link OCPP1_6_Namespace} or {@link Namespace} to convert to a URL path.
   * @param {string} prefix - The module name.
   * @returns {string} - String representation of URL path.
   */
  protected _toDataPath(
    input: OCPP2_Namespace | OCPP1_6_Namespace | Namespace,
    prefix?: string,
  ): string {
    const rawInput = String(input || '');
    let cleanedInput = rawInput.startsWith('/') ? rawInput.slice(1) : rawInput;
    const cleanedPrefix = prefix ? (prefix.startsWith('/') ? prefix.slice(1) : prefix).replace(/\/$/, '') : '';

    // If input already has an explicit known prefix (admin, superadmin, ev, etc.), use it directly
    const knownPrefixes = ['admin', 'superadmin', 'ev', 'technician', 'station-owner'];
    const matchingPrefix = knownPrefixes.find((p) => cleanedInput.toLowerCase().startsWith(p + '/'));
    if (matchingPrefix) {
      return `/data/${cleanedInput}`;
    }

    if (cleanedPrefix && cleanedInput.toLowerCase().startsWith(cleanedPrefix.toLowerCase() + '/')) {
      cleanedInput = cleanedInput.slice(cleanedPrefix.length + 1);
    }
    const normInput = cleanedInput ? cleanedInput.charAt(0).toLowerCase() + cleanedInput.slice(1) : '';
    return cleanedPrefix ? `/data/${cleanedPrefix}/${normInput}` : `/data/${normInput}`;
  }
}


