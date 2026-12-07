// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import type {
  BootstrapConfig,
  ICache,
  IMessageHandler,
  IMessageSender,
  SystemConfig,
} from '@citrineos/base';
import { AbstractModule, EventGroup, OCPPValidator } from '@citrineos/base';
import type { ILogObj } from 'tslog';
import { Logger } from 'tslog';

// Teaching Mode Comparison (Express.js + MongoDB):
// In Express, this would be akin to an App or Service container that holds dependencies (DB models, Cache).
// CitrineOS uses `AbstractModule` to group related functionality and repositories.

export class JakharModule extends AbstractModule {
  constructor(
    config: BootstrapConfig & SystemConfig,
    cache: ICache,
    sender: IMessageSender,
    handler: IMessageHandler,
    logger?: Logger<ILogObj>,
    ocppValidator?: OCPPValidator,
  ) {
    // We use EventGroup.Tenant to satisfy AbstractModule, as Jakhar module focuses on data API 
    // rather than processing specific OCPP messages directly.
    super(config, cache, handler, sender, EventGroup.Tenant, logger, ocppValidator);
  }
}
