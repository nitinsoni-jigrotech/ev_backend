import { isSafeTestMode, logSafeMode, maskPhone } from '../utils/safeMode.js';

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
    console.error('[sendSms] SMS_API_KEY is not configured in .env; cannot dispatch SMS OTP.');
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
    const response = await fetch(`${baseUrl}?${params.toString()}`, { method: 'GET', signal: AbortSignal.timeout(8000) });
    const responseText = await response.text();
    let data = {};
    try {
      data = JSON.parse(responseText);
    } catch {
      data = { response: responseText };
    }

    const lowerText = responseText.toLowerCase();
    const explicitFailure =
      data.status === false ||
      String(data.status || '').toLowerCase() === 'false' ||
      String(data.status || '').toLowerCase() === 'error' ||
      String(data.status || '').toLowerCase() === 'failed' ||
      (data.ErrorCode && String(data.ErrorCode) !== '000') ||
      (data.code && String(data.code) !== '011' && String(data.code) !== '200' && String(data.code) !== '000') ||
      lowerText.includes('"status":"false"') ||
      lowerText.includes('"status":false') ||
      lowerText.includes('error') ||
      lowerText.includes('fail');

    const isSuccess =
      response.ok &&
      !explicitFailure &&
      (data.status === 'Success' ||
        data.status === true ||
        data.code === '011' ||
        data.ErrorCode === '000' ||
        Boolean(data.JobId) ||
        !lowerText.includes('invalid'));

    const providerMessageId =
      data.MessageData?.[0]?.MessageId || data.JobId || data.messageId || data.MessageId || null;

    if (!isSuccess) {
      console.error(
        `[sendSms] SMS gateway rejected OTP for ${maskPhone(formattedNumber)}: http=${response.status} msg=${data.description || data.ErrorMessage || data.message || responseText.slice(0, 120)}`,
      );
    }

    return {
      ErrorCode: isSuccess ? '000' : String(data.ErrorCode || data.code || '999'),
      ErrorMessage: isSuccess
        ? 'Success'
        : data.description || data.ErrorMessage || data.message || responseText || 'Failed to send SMS',
      providerMessageId,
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
