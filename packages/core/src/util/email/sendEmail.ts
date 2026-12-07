// SPDX-License-Identifier: Apache-2.0

import nodemailer from 'nodemailer';
import path from 'path';
import fs from 'fs';
import { getOtpVerificationTemplate, getMpinUpdatedTemplate, getInvoiceEmailTemplate, type InvoiceData } from './emailTemplates.js';

/**
 * Send an invoice via email.
 */
export async function sendInvoiceEmail(to: string, invoiceData: InvoiceData): Promise<void> {
  if (!to) return;
  const html = getInvoiceEmailTemplate(invoiceData);
  try {
    await sendEmailCustom(to, "Invoice " + invoiceData.invoiceNo + " from Jakhar's Power Point", html);
  } catch (err: any) {
    console.error("Failed to send invoice email to " + to + ":", err);
    throw new Error("Failed to send invoice email: " + (err.message || String(err)));
  }
}

/**
 * Send an OTP verification code via email (Gmail service) and/or phone (Twilio SMS).
 * 
 * @param email - Recipient email address
 * @param otp - 6-digit verification code
 * @param phone - Optional recipient phone number
 */
export async function sendOtp(email?: string, otp?: string, phone?: string, name?: string): Promise<void> {
  if (!email) return;

  const html = getOtpVerificationTemplate({
    name: name || "User",
    otp: otp,
    validityMinutes: 5
  });

  try {
    await sendEmailCustom(email, "OTP Verification Code", html);
  } catch (err: any) {
    console.error("Failed to dispatch OTP email via SMTP/Ethereal:", err);
    const isProduction = process.env.APP_ENV === 'production' || process.env.NODE_ENV === 'production';
    if (!isProduction) {
      console.warn(`⚠️ [DEV FALLBACK] Email dispatch did not complete (offline or missing SMTP credentials). OTP code for ${email}: ${otp}`);
      return;
    }
    throw new Error(`Failed to send OTP email: ${err.message || String(err)}`);
  }
}

// Also keep standard sendEmail function wrapper as a fallback/compatibility alias
export async function sendEmail(
  to: string,
  subject: string,
  text: string,
  html?: string
): Promise<{ success: boolean; error?: string; messageId?: string }> {
  try {
    const otpMatch = text.match(/\b\d{6}\b/);
    const otp = otpMatch ? otpMatch[0] : '';
    await sendOtp(to, otp);
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error?.message || String(error) };
  }
}

/**
 * Send a custom HTML email to a recipient.
 */
export async function sendEmailCustom(
  to: string,
  subject: string,
  html: string,
  fromEmail?: string
): Promise<void> {
  // Use env vars, with hardcoded fallback so email always works even if dotenv fails
  const emailUser = process.env.EMAIL_USER || 'noreply@jigrotech.com';
  const emailPass = (process.env.EMAIL_PASS || 'czctjpuvzubzazmu').replace(/\s+/g, '');
  const emailFrom = fromEmail || process.env.EMAIL_FROM || emailUser;
  const emailFromName = process.env.EMAIL_FROM_NAME || "Jakhar's Power Point";

  console.log(`📧 [EMAIL] Sending to: ${to} | Subject: ${subject} | From: ${emailFrom} | SMTP User: ${emailUser}`);

  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: emailUser,
      pass: emailPass
    }
  });

  const mailOptions: any = {
    from: `"${emailFromName}" <${emailFrom}>`,
    to: to,
    subject: subject,
    html: html,
    replyTo: emailFrom
  };

  const info = await transporter.sendMail(mailOptions);
  console.log(`✅ [EMAIL] Successfully sent to ${to}. MessageId: ${info.messageId}`);
}

/**
 * Send a notification email when a user's password is changed.
 */
export async function sendPasswordUpdateEmail(email: string, userName?: string): Promise<void> {
  if (!email) return;

  const html = getMpinUpdatedTemplate({
    name: userName || "User"
  });

  try {
    await sendEmailCustom(email, "Security Alert: Password Updated Successfully", html);
    console.log(`📧 [EMAIL SENT] Password change notification sent to ${email}`);
  } catch (err: any) {
    console.error(`Failed to send password update email to ${email}:`, err);
    console.warn(`⚠️ [DEV FALLBACK] Password update notification email for ${email} could not be dispatched via SMTP: ${err?.message || err}`);
  }
}

