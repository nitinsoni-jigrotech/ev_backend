import { isSafeTestMode, logSafeMode, maskPhone } from './safeMode.js';

export async function sendSms(number, message, templateId) {
  const cleanDigits = String(number || '').replace(/\D/g, '');
  const formattedNumber = cleanDigits.length >= 10 ? cleanDigits.slice(-10) : cleanDigits;

  if (isSafeTestMode()) {
    logSafeMode('SMS', maskPhone(formattedNumber), `template=${templateId || 'default'}`);
    return {
      ErrorCode: '000',
      ErrorMessage: 'Success',
      safeMode: true,
    };
  }

  const apiKey = process.env.SMS_API_KEY;
  const senderId = process.env.SMS_SENDER_ID || 'JIGTEC';

  if (!apiKey) {
    console.error('[sendSms] SMS_API_KEY is not configured; cannot dispatch SMS OTP.');
    return {
      ErrorCode: '999',
      ErrorMessage: 'SMS_API_KEY is not configured',
    };
  }

  const baseUrl = process.env.SMS_GATEWAY_URL || 'https://smsfortius.org/V2/apikey.php';
  const params = new URLSearchParams({
    apikey: apiKey,
    senderid: senderId,
    templateid: templateId,
    number: formattedNumber,
    message,
  });

  try {
    const response = await fetch(`${baseUrl}?${params.toString()}`, { method: 'GET' });
    const responseText = await response.text();
    let data = {};
    try {
      data = JSON.parse(responseText);
    } catch {
      data = { response: responseText };
    }

    const isSuccess =
      response.ok &&
      (data.status === 'Success' ||
        data.code === '011' ||
        (!responseText.toLowerCase().includes('"status":"false"') &&
          !responseText.toLowerCase().includes('error') &&
          !responseText.toLowerCase().includes('fail')));

    return {
      ErrorCode: isSuccess ? '000' : '999',
      ErrorMessage: isSuccess
        ? 'Success'
        : data.description || data.message || responseText || 'Failed to send SMS',
      ...data,
    };
  } catch (error) {
    console.error('[sendSms] SMS gateway request failed:', error?.message);
    return {
      ErrorCode: '999',
      ErrorMessage: error?.message || 'SMS gateway request failed',
    };
  }
}
