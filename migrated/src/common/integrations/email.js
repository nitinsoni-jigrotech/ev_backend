import nodemailer from 'nodemailer';
import { getBrandConfig } from '../config/brandConfig.js';
import {
  getOtpVerificationTemplate,
  getMpinUpdatedTemplate,
  getInvoiceEmailTemplate,
} from './emailTemplates.js';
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
    console.error('[sendEmailCustom]', err.message);
    throw err;
  }

  const transporter = nodemailer.createTransport({
    service: process.env.EMAIL_SERVICE || 'gmail',
    auth: {
      user: emailUser,
      pass: emailPass,
    },
  });

  const info = await transporter.sendMail({
    from: `"${emailFromName}" <${emailFrom}>`,
    to,
    subject,
    html,
    replyTo: emailFrom,
  });
  return info;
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
    console.error(`[EMAIL] OTP dispatch failed for ${email}: ${err?.message || err}`);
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
    console.warn(`[EMAIL] Password update notification failed for ${email}: ${err?.message || err}`);
  }
}
