import { getBrandConfig } from '../config/brandConfig.js';
import { escapeHtml } from '../utils/escape.js';

const escBrand = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const getBaseTemplate = (contentHtml) => {
  const brand = getBrandConfig();
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escBrand(brand.brandName)}</title>
  <style>
    body { margin: 0; padding: 0; font-family: Arial, sans-serif; background-color: #f4f4f4; color: #1a1a1a; }
    .container { max-width: 600px; margin: 20px auto; background: #fff; border-radius: 6px; border: 1px solid #eaeaea; overflow: hidden; }
    .top-bar { background-color: #559f1d; height: 12px; width: 100%; }
    .content { padding: 32px 40px; }
    .otp-box { font-size: 28px; font-weight: 800; letter-spacing: 6px; color: #559f1d; background: #f3f9ee; padding: 14px 24px; border-radius: 8px; display: inline-block; margin: 16px 0; }
    .footer { padding: 20px 40px; background: #fafafa; border-top: 1px solid #eee; font-size: 12px; color: #666; }
  </style>
</head>
<body>
  <div class="container">
    <div class="top-bar"></div>
    <div class="content">${contentHtml}</div>
    <div class="footer">${escBrand(brand.footerText).replace(' — ', ' &mdash; ')}</div>
  </div>
</body>
</html>`;
};

export const getWelcomeEmailTemplate = (data = {}) =>
  getBaseTemplate(`
    <h2>Welcome to ${escBrand(getBrandConfig().brandName)}, ${escapeHtml(data.name || 'User')}!</h2>
    <p>Your account has been created successfully.</p>
    ${data.email ? `<p>Email: <strong>${escapeHtml(data.email)}</strong></p>` : ''}
    ${data.role ? `<p>Role: <strong>${escapeHtml(data.role)}</strong></p>` : ''}
  `);

export const getSalesWelcomeEmailTemplate = (data = {}) =>
  getBaseTemplate(`
    <h2>Welcome to ${escBrand(getBrandConfig().brandName)} CRM, ${escapeHtml(data.name || 'Partner')}!</h2>
    <p>Your partner onboarding account is ready.</p>
    ${data.email ? `<p>Email: <strong>${escapeHtml(data.email)}</strong></p>` : ''}
  `);

export const getOtpVerificationTemplate = (data = {}) =>
  getBaseTemplate(`
    <h2>OTP Verification Code</h2>
    <p>Hello ${escapeHtml(data.name || 'User')},</p>
    <p>Use the verification code below. It is valid for ${escapeHtml(data.validityMinutes ?? 5)} minutes.</p>
    <div class="otp-box">${escapeHtml(data.otp || '')}</div>
    <p>Do not share this code with anyone.</p>
  `);

export const getMpinResetVerificationTemplate = (data = {}) =>
  getBaseTemplate(`
    <h2>MPIN Reset Verification</h2>
    <p>Hello ${escapeHtml(data.name || 'User')},</p>
    <p>Use this OTP to reset your MPIN (valid for ${escapeHtml(data.validityMinutes ?? 5)} minutes):</p>
    <div class="otp-box">${escapeHtml(data.otp || '')}</div>
  `);

export const getMpinResetSuccessfulTemplate = (data = {}) =>
  getBaseTemplate(`
    <h2>MPIN Reset Successful</h2>
    <p>Hello ${escapeHtml(data.name || 'User')},</p>
    <p>Your MPIN has been reset successfully.</p>
  `);

export const getMpinUpdatedTemplate = (data = {}) =>
  getBaseTemplate(`
    <h2>Security Alert: Credential Updated</h2>
    <p>Hello ${escapeHtml(data.name || 'User')},</p>
    <p>Your password/MPIN was updated successfully. If this wasn't you, contact support immediately.</p>
  `);

export const getPasswordResetSuccessfulTemplate = (data = {}) =>
  getBaseTemplate(`
    <h2>Password Reset Successful</h2>
    <p>Hello ${escapeHtml(data.name || 'User')},</p>
    <p>Your password has been updated successfully.</p>
  `);

export const getFollowUpUpdateTemplate = (data = {}) =>
  getBaseTemplate(`
    <h2>${escapeHtml(data.subject || 'Ticket Update')}</h2>
    <p>Hello ${escapeHtml(data.name || 'User')},</p>
    <p>${escapeHtml(data.message || data.messageText || '')}</p>
    ${data.ticketId ? `<p>Ticket ID: <strong>${escapeHtml(data.ticketId)}</strong></p>` : ''}
  `);

export const getEvCrmPasswordResetTemplate = (data = {}) =>
  getBaseTemplate(`
    <h2>EV CRM Password Reset</h2>
    <p>Hello ${escapeHtml(data.name || 'User')},</p>
    <p>Use the OTP below to reset your password:</p>
    <div class="otp-box">${escapeHtml(data.otp || '')}</div>
  `);

export const getInvoiceEmailTemplate = (data = {}) => {
  const invoiceNo = escapeHtml(data.invoiceNo || data.invoiceNumber || '');
  const customerName = escapeHtml(data.customer?.name || data.billedTo?.name || 'Customer');
  const totalAmount = escapeHtml(data.totalAmount ?? data.totals?.grandTotal ?? '0.00');
  const itemsHtml = Array.isArray(data.items)
    ? data.items
        .map(
          (item) =>
            `<tr><td>${escapeHtml(item.description)}</td><td>${escapeHtml(item.quantity ?? '')}</td><td>₹${escapeHtml(item.amount ?? 0)}</td></tr>`,
        )
        .join('')
    : '';
  return getBaseTemplate(`
    <h2>Tax Invoice ${invoiceNo}</h2>
    <p>Dear ${customerName},</p>
    <p>Thank you for charging with ${escBrand(getBrandConfig().brandName)}.</p>
    ${itemsHtml ? `<table border="1" cellpadding="6" cellspacing="0" width="100%"><thead><tr><th>Description</th><th>Qty</th><th>Amount</th></tr></thead><tbody>${itemsHtml}</tbody></table>` : ''}
    <p><strong>Total Amount: ₹${totalAmount}</strong></p>
  `);
};
