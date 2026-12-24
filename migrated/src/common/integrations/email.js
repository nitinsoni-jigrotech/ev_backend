import nodemailer from 'nodemailer';
import { getBrandConfig } from '../config/brandConfig.js';
import {
  getOtpVerificationTemplate,
  getMpinUpdatedTemplate,
  getInvoiceEmailTemplate,
} from './emailTemplates.js';
import { getRootLogger, maskEmailValue } from '../utils/logger.js';
import { isSafeTestMode, logSafeMode, maskEmail } from '../utils/safeMode.js';

export async function sendEmailCustom(to, subject, html, fromEmail) {
  if (isSafeTestMode()) {
    logSafeMode('Email', maskEmail(to), `subject=${String(subject || '').slice(0, 60)}`);
    return {
      accepted: [],
      rejected: [],
      messageId: 'safe-mode-suppressed',
      safeMode: true,
    };
  }
  const emailUser = process.env.EMAIL_USER;
  const emailPass = (process.env.EMAIL_PASS || '').replace(/\s+/g, '');
  const emailFrom = fromEmail || process.env.EMAIL_FROM || emailUser;
  const emailFromName = getBrandConfig().emailFromName;

  if (!emailUser || !emailPass) {
    const err = new Error('EMAIL_USER and EMAIL_PASS environment variables are required to send email.');
    getRootLogger().logTo('integrations', 'error', `[sendEmailCustom] ${err.message}`);
    throw err;
  }

  const startedAt = Date.now();
  const transporter = nodemailer.createTransport({
    service: process.env.EMAIL_SERVICE || 'gmail',
    auth: {
      user: emailUser,
      pass: emailPass,
    },
  });

  try {
    const info = await transporter.sendMail({
      from: `"${emailFromName}" <${emailFrom}>`,
      to,
      subject,
      html,
      replyTo: emailFrom,
    });
    getRootLogger().logTo('integrations', 'info', `[EMAIL] Sent to=${maskEmailValue(to)} subject=${JSON.stringify(String(subject || '').slice(0, 60))} latency=${Date.now() - startedAt}ms`);
    return info;
  } catch (err) {
    getRootLogger().logTo(
      'integrations',
      'error',
      `[EMAIL] Send failed to=${maskEmailValue(to)} subject=${JSON.stringify(String(subject || '').slice(0, 60))} latency=${Date.now() - startedAt}ms error=${err?.message || err}`,
      { error: err instanceof Error ? err : undefined },
    );
    throw err;
  }
}

export async function sendInvoiceEmail(to, invoiceData) {
  if (!to) return;
  const html = getInvoiceEmailTemplate(invoiceData);
  try {
    await sendEmailCustom(
      to,
      `Invoice ${invoiceData?.invoiceNo || invoiceData?.invoiceNumber || ''} from ${getBrandConfig().brandName}`,
      html,
    );
  } catch (err) {
    throw new Error(`Failed to send invoice email: ${err?.message || String(err)}`);
  }
}

export async function sendOtp(email, otp, _phone, name) {
  if (!email) return;
  const html = getOtpVerificationTemplate({
    name: name || 'User',
    otp,
    validityMinutes: 5,
  });
  try {
    await sendEmailCustom(email, 'OTP Verification Code', html);
  } catch (err) {
    getRootLogger().logTo('integrations', 'error', `[EMAIL] OTP dispatch failed for ${maskEmailValue(email)}: ${err?.message || err}`);
    const isProduction = process.env.APP_ENV === 'production' || process.env.NODE_ENV === 'production';
    if (!isProduction) {
      return;
    }
    throw new Error(`Failed to send OTP email: ${err?.message || String(err)}`);
  }
}

export async function sendEmail(to, _subject, text) {
  try {
    const otpMatch = String(text || '').match(/\b\d{6}\b/);
    const otp = otpMatch ? otpMatch[0] : '';
    await sendOtp(to, otp);
    return { success: true };
  } catch (error) {
    return { success: false, error: error?.message || String(error) };
  }
}

export async function sendPasswordUpdateEmail(email, userName) {
  if (!email) return;
  const html = getMpinUpdatedTemplate({ name: userName || 'User' });
  try {
    await sendEmailCustom(email, 'Security Alert: Password Updated Successfully', html);
  } catch (err) {
    getRootLogger().logTo('integrations', 'warn', `[EMAIL] Password update notification failed for ${maskEmailValue(email)}: ${err?.message || err}`);
  }
}
