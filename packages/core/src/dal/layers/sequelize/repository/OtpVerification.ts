// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import { SequelizeRepository } from './Base.js';
import { Sequelize } from 'sequelize-typescript';
import type { ILogObj } from 'tslog';
import { Logger } from 'tslog';
import { OtpVerification } from '../model/OtpVerification.js';
import type { IOtpVerificationRepository } from '../../../interfaces/repositories.js';
import type { BootstrapConfig } from '@citrineos/base';
import { Op } from 'sequelize';

export class SequelizeOtpVerificationRepository
  extends SequelizeRepository<OtpVerification>
  implements IOtpVerificationRepository
{
  constructor(config: BootstrapConfig, logger?: Logger<ILogObj>, sequelizeInstance?: Sequelize) {
    super(config, OtpVerification.MODEL_NAME, logger, sequelizeInstance);
  }

  async createOrUpdateOtpVerification(
    tenantId: number,
    value: Partial<OtpVerification>,
  ): Promise<OtpVerification> {
    const existing = await this.s.models[this.namespace].findOne({
      where: {
        type: value.type,
        value: value.value,
        isVerified: false,
        isUsed: false,
      },
      order: [['createdAt', 'DESC']],
    }) as OtpVerification | null;

    if (existing) {
      await existing.update({
        hash: value.hash,
        expiresAt: value.expiresAt,
        attempts: value.attempts !== undefined ? value.attempts : existing.attempts,
        lastSentAt: value.lastSentAt || new Date(),
      });
      return existing.reload();
    }

    const created = await (this.s.models[this.namespace] as any).create({
      ...value,
      lastSentAt: value.lastSentAt || new Date(),
    });
    return created as OtpVerification;
  }

  async findActiveByValueAndType(
    tenantId: number,
    value: string,
    type: string,
  ): Promise<OtpVerification | undefined> {
    const row = await this.s.models[this.namespace].findOne({
      where: {
        value,
        type,
        isVerified: false,
        isUsed: false,
      },
      order: [['createdAt', 'DESC']],
    });
    return row ? (row as OtpVerification) : undefined;
  }

  async countAttemptsSince(
    tenantId: number,
    value: string,
    type: string,
    since: Date,
  ): Promise<number> {
    const count = await this.s.models[this.namespace].count({
      where: {
        value,
        type,
        createdAt: {
          [Op.gte]: since,
        },
      },
    });
    return count;
  }
}
