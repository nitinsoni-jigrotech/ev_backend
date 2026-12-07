// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

/**
 * Send an SMS via the configured bulk SMS gateway (DLT-registered).
 *
 * @param number  - Full mobile number including country code, e.g. "919876543210"
 * @param message - The SMS body text
 * @param templateId - DLT-registered template ID, e.g. "1707175549833539642"
 * @returns Gateway response object with ErrorCode / ErrorMessage fields
 */
export async function sendSms(
  number: string,
  message: string,
  templateId: string,
): Promise<{ ErrorCode: string; ErrorMessage: string;[key: string]: any }> {
  // Strip non-digits and extract the 10-digit mobile number required by Fortius SMS API
  const cleanDigits = number.replace(/\D/g, '');
  const formattedNumber = cleanDigits.length >= 10 ? cleanDigits.slice(-10) : cleanDigits;

  const apiKey = process.env.SMS_API_KEY || 'bgCYla0ODYbKZnpf';
  const senderId = process.env.SMS_SENDER_ID || 'JIGTEC';
  const baseUrl = 'https://smsfortius.org/V2/apikey.php';

  const params = new URLSearchParams({
    apikey: apiKey,
    senderid: senderId,
    templateid: templateId,
    number: formattedNumber,
    message: message,
  });

  try {
    const response = await fetch(`${baseUrl}?${params.toString()}`, {
      method: 'GET',
    });

    const responseText = await response.text();
    let data: any = {};
    try {
      data = JSON.parse(responseText);
    } catch {
      data = { response: responseText };
    }

    // Determine success based on HTTP response status and Fortius response fields
    const isSuccess = response.ok && (
      data.status === 'Success' ||
      data.code === '011' ||
      (!responseText.toLowerCase().includes('"status":"false"') && !responseText.toLowerCase().includes('error') && !responseText.toLowerCase().includes('fail'))
    );

    return {
      ErrorCode: isSuccess ? '000' : '999',
      ErrorMessage: isSuccess ? 'Success' : (data.description || data.message || responseText || 'Failed to send SMS'),
      ...data,
    };
  } catch (error: any) {
    console.error('[sendSms] SMS gateway request failed:', error?.message);
    return {
      ErrorCode: '999',
      ErrorMessage: error?.message || 'SMS gateway request failed',
    };
  }
}
