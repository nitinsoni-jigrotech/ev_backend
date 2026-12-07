// SPDX-FileCopyrightText: 2025 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0
'use client';

import { authProvider } from '@lib/providers/auth-provider';
import { ResourceType } from '@lib/utils/access.types';
import config from '@lib/utils/config';
import { HasuraHeader } from '@lib/utils/hasura.types';
import {
  graphqlWS,
  type HasuraLiveProviderOptions,
  liveProvider as liveProviderHasura,
} from '@refinedev/hasura';

const WS_URL = config.wsUrl;

const webSocketClient = graphqlWS.createClient({
  url: WS_URL,
  connectionParams: async () => {
    const token = await authProvider.getToken();
    if (token) {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${token}`,
      };
      const hasuraHeaders = await authProvider.getHasuraHeaders();
      if (hasuraHeaders) {
        const hasuraRole = hasuraHeaders.get(HasuraHeader.X_HASURA_ROLE);
        if (hasuraRole) {
          headers[HasuraHeader.X_HASURA_ROLE] = hasuraRole;
        }
        const hasuraTenantId = hasuraHeaders.get(HasuraHeader.X_HASURA_TENANT_ID);
        if (hasuraTenantId) {
          headers[HasuraHeader.X_HASURA_TENANT_ID] = hasuraTenantId;
        }
      }
      return { headers };
    }
  },
});

const hasuraProviderOptions = {
  idType: (resource: string) => {
    if (resource === ResourceType.CHARGING_STATIONS) return 'String';
    return 'Int';
  },
  namingConvention: 'hasura-default',
};

const liveProvider = liveProviderHasura(
  webSocketClient,
  hasuraProviderOptions as HasuraLiveProviderOptions,
);

export default liveProvider;
