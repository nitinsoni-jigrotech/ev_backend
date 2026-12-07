// SPDX-FileCopyrightText: 2025 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0
'use client';

import React from 'react';
import { TRANSACTION_SUCCESS_RATE_QUERY } from '@lib/queries/transactions';
import { ActionType, ResourceType } from '@lib/utils/access.types';
import { AccessDeniedFallbackCard } from '@lib/client/components/access-denied-fallback-card';
import { CanAccess, useCustom, useTranslate } from '@refinedev/core';
import { Card, CardContent, CardHeader } from '@lib/client/components/ui/card';
import { cardHeadingStyle } from '@lib/client/styles/card';
import { OverviewCardSkeleton } from '@lib/client/pages/overview/overview.card.skeleton';

export const PluginSuccessRateCard = () => {
  const translate = useTranslate();

  const {
    query: { data, isLoading, error },
  } = useCustom({
    meta: {
      gqlQuery: TRANSACTION_SUCCESS_RATE_QUERY,
    },
  } as any);

  const successCount = data?.data?.success?.aggregate?.count || 0;
  const totalCount = data?.data?.total?.aggregate?.count || 0;
  const percentage = totalCount === 0 ? 0 : (successCount / totalCount) * 100;
  const roundedPercentage = Math.round(percentage * 10) / 10;

  if (isLoading) return <OverviewCardSkeleton />;

  return (
    <CanAccess
      resource={ResourceType.TRANSACTIONS}
      action={ActionType.LIST}
      fallback={<AccessDeniedFallbackCard />}
    >
      <Card>
        <CardHeader>
          <h2 className={cardHeadingStyle}>{translate('overview.plugInSuccessRate')}</h2>
        </CardHeader>
        <CardContent>
          {error ? (
            <p>{translate('overview.errorLoadingData')}</p>
          ) : (
            <div className="flex items-center gap-4 mt-2">
              <div className="text-3xl font-semibold w-16">{roundedPercentage}%</div>
              <div className="flex-1 h-3 bg-gray-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-primary transition-all duration-300"
                  style={{ width: `${roundedPercentage}%` }}
                />
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </CanAccess>
  );
};
