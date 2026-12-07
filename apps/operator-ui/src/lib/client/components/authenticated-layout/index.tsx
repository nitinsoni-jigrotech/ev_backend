// SPDX-FileCopyrightText: 2025 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0
'use client';

import React, { useEffect, useState } from 'react';
import { MainMenu, MenuSection } from '@lib/client/components/main-menu/main.menu';
import { ConnectionModal } from '@lib/client/components/modals/shared/connection-modal/connection.modal';
import AppModal from '@lib/client/components/modals';
import { useIsAuthenticated, useTranslate, useGetIdentity } from '@refinedev/core';
import { usePathname, useRouter } from 'next/navigation';
import type { KeycloakUserIdentity } from '@lib/providers/auth-provider/keycloak-auth-provider';
import { Loader2 } from 'lucide-react';
import { heading2Style } from '@lib/client/styles/page';
import { HeaderBanner } from '@lib/client/components/ui/header-banner';

type AuthenticatedLayoutProps = {
  children: React.ReactNode;
  authKey: string;
  fallback?: React.ReactNode;
};

export default function AuthenticatedLayout({
  children,
  authKey,
  fallback,
}: AuthenticatedLayoutProps) {
  const pathname = usePathname();
  const router = useRouter();
  const translate = useTranslate();
  const [showFirstLoginModal, setShowFirstLoginModal] = useState(false);

  const { data, isLoading } = useIsAuthenticated();
  const { data: identity } = useGetIdentity<KeycloakUserIdentity>();

  // First login detection logic
  useEffect(() => {
    if (data?.authenticated && identity?.id) {
      const firstLoginKey = `firstLoginHelp:${identity.id}`;
      const hasSeenFirstLoginModal = localStorage.getItem(firstLoginKey);

      if (!hasSeenFirstLoginModal) {
        setShowFirstLoginModal(true);
        localStorage.setItem(firstLoginKey, 'true');
      }
    }
  }, [data, identity]);

  const handleFirstLoginModalClose = () => {
    setShowFirstLoginModal(false);
  };

  useEffect(() => {
    if (!isLoading && data?.authenticated === false) {
      console.log('Redirecting to login...');
      router.push('/login');
    }
  }, [isLoading, data, router]);

  // Determine active section from pathname
  const activeSection = pathname?.split('/')[1] || 'overview';

  // Determine route class name
  const routeClassName = pathname?.replace(/\//g, '-').substring(1) || 'root';

  // Show loading state
  if (isLoading) {
    return (
      fallback || (
        <div className="flex min-h-screen items-center justify-center">
          <div className="flex items-center gap-2 text-center">
            <h2 className={heading2Style}>{translate('pages.checkingAuth')}</h2>
            <Loader2 className="size-8 animate-spin text-primary" />
          </div>
        </div>
      )
    );
  }

  // Show loading while redirecting
  if (!data?.authenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="flex items-center gap-2 text-center">
          <h2 className={heading2Style}>{translate('pages.redirectingToLogin')}</h2>
          <Loader2 className="size-8 animate-spin text-primary" />
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex min-h-screen bg-background">
      <MainMenu activeSection={activeSection as MenuSection} />
      <div className="flex flex-col flex-1 min-w-0">
        <AppModal />
        <main className={`content-container ${routeClassName}`}>
            <div className="content-outer-wrap">
              <div className="content-inner-wrap max-w-[1440px] mx-auto w-full p-4 md:p-6">
                <>
                  <HeaderBanner />
                  {children}
                </>
              </div>
            </div>
          </main>
        </div>
    
      <ConnectionModal
        open={showFirstLoginModal}
        onClose={handleFirstLoginModalClose}
        isFirstLogin={true}
      />
    </div>
  );
}
