// SPDX-FileCopyrightText: 2025 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

export interface InitiatePaymentParams {
  userId: string;
  amount: number;
  email: string;
  firstname: string;
  phone?: string;
  productinfo?: string;
  paymentMethod?: string;
  paymentMethodLabel?: string;
  upiId?: string;
  [key: string]: any;
}

export interface InitiatePaymentResponse {
  gateway: string;
  topUpId: string;
  amount: string;
  currency: string;
  sdkData: Record<string, any>;
  [key: string]: any;
}

export interface VerifyPaymentResult {
  success: boolean;
  txnid: string;
  status: string;
  message?: string;
  rawResponse?: any;
}

export interface IPaymentGatewayProvider {
  /** Gateway unique identifier string (e.g. 'payu', 'razorpay', 'phonepe') */
  readonly id: string;

  /** Display name of the gateway shown to end users */
  readonly displayName: string;

  /** Initiate payment lifecycle record & return SDK/Checkout params */
  initiatePayment(params: InitiatePaymentParams): Promise<InitiatePaymentResponse>;

  /** Verify incoming webhook / callback payload from payment gateway */
  verifyPayment?(payload: any): Promise<VerifyPaymentResult>;
}
