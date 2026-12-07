// SPDX-FileCopyrightText: 2025 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import type { IPaymentGatewayProvider } from './IPaymentGatewayProvider.js';

export class PaymentGatewayRegistry {
  private static instance: PaymentGatewayRegistry;
  private providers: Map<string, IPaymentGatewayProvider> = new Map();

  private constructor() {}

  public static getInstance(): PaymentGatewayRegistry {
    if (!PaymentGatewayRegistry.instance) {
      PaymentGatewayRegistry.instance = new PaymentGatewayRegistry();
    }
    return PaymentGatewayRegistry.instance;
  }

  /**
   * Register a payment gateway provider strategy.
   */
  public register(provider: IPaymentGatewayProvider): void {
    const key = provider.id.toLowerCase();
    this.providers.set(key, provider);
  }

  /**
   * Get a registered provider by gateway ID.
   */
  public getProvider(gatewayId: string): IPaymentGatewayProvider {
    const key = gatewayId.toLowerCase();
    const provider = this.providers.get(key);
    if (!provider) {
      throw new Error(`Payment gateway provider '${gatewayId}' is not registered in PaymentGatewayRegistry.`);
    }
    return provider;
  }

  /**
   * Check if a provider is registered.
   */
  public hasProvider(gatewayId: string): boolean {
    return this.providers.has(gatewayId.toLowerCase());
  }

  /**
   * List all registered providers.
   */
  public getAllProviders(): IPaymentGatewayProvider[] {
    return Array.from(this.providers.values());
  }
}
