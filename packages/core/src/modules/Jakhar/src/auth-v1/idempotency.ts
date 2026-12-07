// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import crypto from 'node:crypto';
import type { Sequelize } from 'sequelize';
import { QueryTypes } from 'sequelize';
import { AUTH_V1 } from './constants.js';
import { canonicalJson, decryptPayload, encryptPayload, hmacHex } from './crypto.js';
import { Errors } from './errors.js';

export type IdempotencyDecision =
  | { state: 'proceed'; recordId: string }
  | { state: 'replay'; status: number; body: unknown };

interface Row {
  id: string;
  requestHash: string;
  status: 'PROCESSING' | 'COMPLETED';
  responseStatus: number | null;
  responseBody: string | null;
}

/**
 * Retry-safe side effects. A key is bound to (scope, request hash): the same key with the same
 * body replays the stored response; the same key with a different body is a 409.
 * Stored replay payloads contain live tokens, so they are AES-GCM encrypted and short lived.
 */
export class IdempotencyService {
  constructor(
    private readonly sequelize: Sequelize,
    private readonly pepper: string,
  ) {}

  requestHash(method: string, path: string, body: unknown): string {
    return hmacHex(this.pepper, `${method}\n${path}\n${canonicalJson(body ?? {})}`);
  }

  async begin(scope: string, key: string, requestHash: string): Promise<IdempotencyDecision> {
    const keyHash = hmacHex(this.pepper, key);
    const id = crypto.randomUUID();

    const inserted = await this.sequelize.query<{ id: string }>(
      `INSERT INTO "AuthIdempotencyRecords" ("id","scope","keyHash","requestHash","status","expiresAt")
       VALUES ($id, $scope, $keyHash, $requestHash, 'PROCESSING',
               NOW() + make_interval(secs => CAST($ttl AS DOUBLE PRECISION)))
       ON CONFLICT ("scope","keyHash") DO NOTHING
       RETURNING "id"`,
      {
        bind: { id, scope, keyHash, requestHash, ttl: AUTH_V1.IDEMPOTENCY_TTL_SECONDS },
        type: QueryTypes.SELECT,
      },
    );
    if (inserted.length > 0) return { state: 'proceed', recordId: id };

    const existing = await this.sequelize.query<Row>(
      `SELECT "id","requestHash","status","responseStatus","responseBody"
         FROM "AuthIdempotencyRecords"
        WHERE "scope" = $scope AND "keyHash" = $keyHash AND "expiresAt" > NOW()`,
      { bind: { scope, keyHash }, type: QueryTypes.SELECT },
    );
    const row = existing[0];
    if (!row) {
      // Expired row still occupying the key: clear it and let the caller retry the reservation.
      await this.sequelize.query(
        `DELETE FROM "AuthIdempotencyRecords" WHERE "scope" = $scope AND "keyHash" = $keyHash AND "expiresAt" <= NOW()`,
        { bind: { scope, keyHash } },
      );
      return this.begin(scope, key, requestHash);
    }
    if (row.requestHash !== requestHash) throw Errors.idempotencyKeyReused();
    if (row.status === 'PROCESSING') throw Errors.requestInProgress();
    return {
      state: 'replay',
      status: row.responseStatus ?? 200,
      body: JSON.parse(decryptPayload(this.pepper, row.responseBody as string)),
    };
  }

  /** Persist a deterministic outcome (success or a 4xx) so a retry with the same key replays it. */
  async complete(recordId: string, status: number, body: unknown): Promise<void> {
    await this.sequelize.query(
      `UPDATE "AuthIdempotencyRecords"
          SET "status" = 'COMPLETED', "responseStatus" = $status, "responseBody" = $body
        WHERE "id" = $id`,
      {
        bind: { id: recordId, status, body: encryptPayload(this.pepper, JSON.stringify(body)) },
      },
    );
  }

  /** Transient failure (5xx / lock contention): free the key so the client can retry for real. */
  async abandon(recordId: string): Promise<void> {
    await this.sequelize.query(`DELETE FROM "AuthIdempotencyRecords" WHERE "id" = $id`, {
      bind: { id: recordId },
    });
  }
}
