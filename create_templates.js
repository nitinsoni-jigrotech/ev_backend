const fs = require('fs');
const path = require('path');

const sparklesSvg = `url("data:image/svg+xml,%3Csvg width='120' height='120' viewBox='0 0 120 120' fill='none' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M20 30l2-2 2 2-2 2-2-2z' fill='%23559f1d' opacity='0.7'/%3E%3Cpath d='M100 40l2-2 2 2-2 2-2-2z' fill='%23559f1d' opacity='0.7'/%3E%3Cpath d='M30 90l2-2 2 2-2 2-2-2z' fill='%23559f1d' opacity='0.7'/%3E%3Cpath d='M90 85l2-2 2 2-2 2-2-2z' fill='%23559f1d' opacity='0.7'/%3E%3Cpath d='M60 10l3-3 3 3-3 3-3-3z' fill='%23559f1d' opacity='0.7'/%3E%3Ccircle cx='80' cy='25' r='1.5' fill='%23559f1d' opacity='0.7'/%3E%3Ccircle cx='25' cy='70' r='1.5' fill='%23559f1d' opacity='0.7'/%3E%3Ccircle cx='100' cy='65' r='1.5' fill='%23559f1d' opacity='0.7'/%3E%3C/svg%3E")`;

const svgEnvelopeUser = `data:image/svg+xml,%3Csvg width='60' height='60' viewBox='0 0 24 24' fill='none' stroke='%23559f1d' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 9l8 5 8-5v9H4V9z'/%3E%3Cpath d='M4 9l8-5 8 5'/%3E%3Ccircle cx='12' cy='11' r='2.5'/%3E%3Cpath d='M12 13.5c-1.5 0-3 1-3 2h6c0-1-1.5-2-3-2z'/%3E%3C/svg%3E`;
const svgEnvelopeLock = `data:image/svg+xml,%3Csvg width='60' height='60' viewBox='0 0 24 24' fill='none' stroke='%23559f1d' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 10l8 5 8-5v8H4V10z'/%3E%3Cpath d='M4 10l8-5 8 5'/%3E%3Crect x='10.5' y='6' width='3' height='3' rx='0.5' fill='%23fff'/%3E%3Cpath d='M11 6V5a1 1 0 0 1 2 0v1'/%3E%3C/svg%3E`;
const svgShieldLock = `data:image/svg+xml,%3Csvg width='60' height='60' viewBox='0 0 24 24' fill='none' stroke='%23559f1d' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'/%3E%3Crect x='10' y='11' width='4' height='4' rx='1' fill='%23fff'/%3E%3Cpath d='M10.5 11V9.5a1.5 1.5 0 0 1 3 0V11'/%3E%3C/svg%3E`;
const svgShieldCheck = `data:image/svg+xml,%3Csvg width='60' height='60' viewBox='0 0 24 24' fill='none' stroke='%23559f1d' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'/%3E%3Cpath d='M9 12l2 2 4-4'/%3E%3C/svg%3E`;
const svgShieldLockDots = `data:image/svg+xml,%3Csvg width='60' height='60' viewBox='0 0 24 24' fill='none' stroke='%23559f1d' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'/%3E%3Crect x='9' y='10' width='6' height='4' rx='1' fill='%23fff'/%3E%3Cpath d='M10 10V8.5a2 2 0 0 1 4 0V10'/%3E%3Ccircle cx='10.5' cy='12' r='0.5' fill='%23559f1d'/%3E%3Ccircle cx='12' cy='12' r='0.5' fill='%23559f1d'/%3E%3Ccircle cx='13.5' cy='12' r='0.5' fill='%23559f1d'/%3E%3C/svg%3E`;

const svgFooterEmail = `data:image/svg+xml,%3Csvg width='24' height='24' viewBox='0 0 24 24' fill='none' stroke='%23559f1d' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='3' y='6' width='18' height='12' rx='2' ry='2'%3E%3C/rect%3E%3Cpath d='M3 6l9 6 9-6'%3E%3C/path%3E%3C/svg%3E`;
const svgFooterCall = `data:image/svg+xml,%3Csvg width='24' height='24' viewBox='0 0 24 24' fill='none' stroke='%23559f1d' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z'%3E%3C/path%3E%3C/svg%3E`;
const svgFooterVisit = `data:image/svg+xml,%3Csvg width='24' height='24' viewBox='0 0 24 24' fill='none' stroke='%23559f1d' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='12' r='10'%3E%3C/circle%3E%3Cline x1='2' y1='12' x2='22' y2='12'%3E%3C/line%3E%3Cpath d='M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z'%3E%3C/path%3E%3C/svg%3E`;

const svgSecurityShield = `<img src="data:image/svg+xml,%3Csvg width='22' height='22' viewBox='0 0 24 24' fill='none' stroke='%23559f1d' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'/%3E%3Cpath d='M9 12l2 2 4-4'/%3E%3C/svg%3E" style="vertical-align: middle;" />`;
const svgSecurityLock = `<img src="data:image/svg+xml,%3Csvg width='22' height='22' viewBox='0 0 24 24' fill='none' stroke='%23559f1d' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='6' y='11' width='12' height='10' rx='2' ry='2'/%3E%3Cpath d='M8 11V7a4 4 0 0 1 8 0v4'/%3E%3C/svg%3E" style="vertical-align: middle;" />`;
const svgClock = `<img src="data:image/svg+xml,%3Csvg width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%23559f1d' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='12' r='10'/%3E%3Cpolyline points='12 6 12 12 16 14'/%3E%3C/svg%3E" style="vertical-align: text-bottom; margin-right: 4px;" />`;

const invDocIcon = `<img src="data:image/svg+xml,%3Csvg width='24' height='24' viewBox='0 0 24 24' fill='none' stroke='%23559f1d' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z'/%3E%3Cpolyline points='14 2 14 8 20 8'/%3E%3Cline x1='16' y1='13' x2='8' y2='13'/%3E%3Cline x1='16' y1='17' x2='8' y2='17'/%3E%3Cline x1='10' y1='9' x2='8' y2='9'/%3E%3C/svg%3E" style="vertical-align: middle; width:20px; height:20px;" />`;
const invUserIcon = `<img src="data:image/svg+xml,%3Csvg width='24' height='24' viewBox='0 0 24 24' fill='none' stroke='%23559f1d' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2'/%3E%3Ccircle cx='12' cy='7' r='4'/%3E%3C/svg%3E" style="vertical-align: middle; width:20px; height:20px;" />`;
const invBuildingIcon = `<img src="data:image/svg+xml,%3Csvg width='24' height='24' viewBox='0 0 24 24' fill='none' stroke='%23559f1d' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='4' y='2' width='16' height='20' rx='2' ry='2'/%3E%3Cpath d='M9 22v-4h6v4'/%3E%3Cpath d='M8 6h.01'/%3E%3Cpath d='M16 6h.01'/%3E%3Cpath d='M12 6h.01'/%3E%3Cpath d='M12 10h.01'/%3E%3Cpath d='M16 10h.01'/%3E%3Cpath d='M8 10h.01'/%3E%3Cpath d='M8 14h.01'/%3E%3Cpath d='M12 14h.01'/%3E%3Cpath d='M16 14h.01'/%3E%3C/svg%3E" style="vertical-align: middle; width:20px; height:20px;" />`;
const invPinIcon = `<img src="data:image/svg+xml,%3Csvg width='24' height='24' viewBox='0 0 24 24' fill='none' stroke='%23559f1d' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z'/%3E%3Ccircle cx='12' cy='10' r='3'/%3E%3C/svg%3E" style="vertical-align: middle; width:20px; height:20px;" />`;

const invGlobeIcon = `<img src="${svgFooterVisit}" style="vertical-align: middle; width:22px; height:22px;" />`;
const invMailIcon = `<img src="${svgFooterEmail}" style="vertical-align: middle; width:22px; height:22px;" />`;
const invPhoneIcon = `<img src="${svgFooterCall}" style="vertical-align: middle; width:22px; height:22px;" />`;
const invShieldLock = `<img src="data:image/svg+xml,%3Csvg width='32' height='32' viewBox='0 0 24 24' fill='none' stroke='%23559f1d' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'/%3E%3Crect x='9' y='11' width='6' height='4' rx='1' stroke='%23559f1d'/%3E%3Cpath d='M10 11V9a2 2 0 0 1 4 0v2' stroke='%23559f1d'/%3E%3C/svg%3E" style="vertical-align: middle;" />`;

const fileContent = \`// SPDX-License-Identifier: Apache-2.0

export interface TemplateData {
  name: string;
  otp?: string;
  validityMinutes?: number;
  actionUrl?: string;
}

export interface InvoiceData {
  invoiceNo: string;
  invoiceDate: string;
  billedTo: {
    name: string;
    email: string;
    contactNo: string;
    gstin: string;
  };
  billedBy: {
    name: string;
    gstin: string;
    address: string;
  };
  stationInfo: {
    name: string;
    chargeSpot: string;
  };
  chargeDetails: {
    description: string;
    hsnCode: string;
    pricePerUnit: string;
    unitConsumed: string;
    chargedOn: string;
    duration: string;
    amount: string;
  };
  totals: {
    total: string;
    discount: string;
    cashback: string;
    cgstPercent: string;
    cgstAmount: string;
    sgstPercent: string;
    sgstAmount: string;
    grandTotal: string;
  };
}

const getBaseTemplate = (contentHtml: string) => \\\`
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Jakhar's Power Point</title>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap');
    body { margin: 0; padding: 0; font-family: 'Inter', Arial, sans-serif; background-color: #f4f4f4; }
    .container { max-width: 600px; margin: 40px auto; background-color: #ffffff; border-radius: 4px; border: 1px solid #eaeaea; }
    .top-bar { background-color: #559f1d; height: 12px; width: 100%; border-top-left-radius: 4px; border-top-right-radius: 4px; }
    .header { text-align: center; padding: 35px 20px 10px 20px; }
    .header img { max-width: 250px; height: auto; }
    
    .content { padding: 0 50px; color: #1a1a1a; }
    
    .title-area { text-align: center; margin-bottom: 25px; }
    .main-icon-container { 
      display: inline-flex; 
      width: 140px; 
      height: 140px; 
      justify-content: center;
      align-items: center;
      background-image: \${sparklesSvg};
      background-repeat: no-repeat;
      background-position: center;
      margin: 10px 0 15px 0; 
    }
    .main-icon-container img {
      width: 45px;
      height: 45px;
      background-color: #f6faee;
      border-radius: 50%;
      padding: 15px;
    }
    
    .title { font-size: 26px; font-weight: 800; margin: 0; color: #111; line-height: 1.3; }
    .title .green { color: #559f1d; }
    
    .divider { text-align: center; margin: 20px 0 35px 0; }
    .divider span.line { display: inline-block; width: 40px; height: 1.5px; background-color: #b5d596; vertical-align: middle; }
    .divider span.icon { display: inline-block; margin: 0 12px; color: #559f1d; font-size: 20px; vertical-align: middle; font-weight: 800; }
    
    .body-text { font-size: 15px; line-height: 1.7; color: #1a1a1a; margin-bottom: 20px; text-align: left; }
    .greeting { font-weight: normal; margin-bottom: 25px; font-size: 15px; color: #111; }
    .greeting strong { color: #559f1d; font-weight: 700; }
    
    .otp-box { border: 1px dashed #b5d596; border-radius: 8px; padding: 15px; text-align: center; margin: 25px 0 15px 0; background-color: #ffffff;}
    .otp-code { font-size: 34px; font-weight: 800; color: #559f1d; letter-spacing: 14px; margin: 0; padding-left: 14px; }
    .validity { text-align: center; font-size: 13px; color: #555; margin-bottom: 30px; }
    .validity strong { color: #559f1d; font-weight: 700; }
    
    .btn-container { text-align: center; margin: 35px 0; }
    .btn { display: inline-block; background-color: #4A9C0A; color: #ffffff !important; text-decoration: none; padding: 14px 35px; border-radius: 6px; font-size: 15px; font-weight: 600; }
    .btn span { display: inline-block; margin-left: 8px; }
    
    .security-notice { display: flex; align-items: flex-start; justify-content: center; gap: 12px; margin: 35px 0 20px 0; }
    .security-icon { padding-top: 2px; }
    .security-text { font-size: 13px; color: #555; line-height: 1.6; text-align: left; margin: 0;}
    
    .footer { border-top: 1px solid #eaeaea; margin-top: 30px; padding: 25px 30px 25px 30px; text-align: center; background-color: #fdfdfd; }
    
    .footer-contacts { width: 100%; border-collapse: collapse; margin-bottom: 25px; table-layout: fixed; }
    .contact-item { text-align: left; vertical-align: middle; padding: 0 10px; border-right: 1px solid #eaeaea; }
    .contact-item:first-child { padding-left: 0; }
    .contact-item:last-child { border-right: none; padding-right: 0; }
    
    .contact-table { border-collapse: collapse; width: 100%; }
    .contact-icon-td { width: 45px; vertical-align: middle; }
    .contact-icon { display: flex; justify-content: center; align-items: center; width: 36px; height: 36px; background-color: #f6faee; border-radius: 50%; border: 1px solid #e1f2d5; }
    .contact-icon img { width: 18px; height: 18px; }
    .contact-details { vertical-align: middle; }
    .contact-title { font-size: 12px; font-weight: 800; color: #111; margin: 0 0 3px 0; }
    .contact-val { font-size: 9px; color: #666; margin: 0; word-wrap: break-word; }
    
    .copyright { font-size: 12px; color: #333; margin-bottom: 5px; }
    .copyright strong { color: #559f1d; font-weight: 700; }
    .disclaimer { font-size: 11px; color: #777; margin: 0; }
  </style>
</head>
<body>
  <div class="container">
    <div class="top-bar"></div>
    <div class="header">
      <img src="cid:jakharlogo" alt="Jakhar's Power Point" />
    </div>
    
    <div class="content">
      \${contentHtml}
    </div>
    
    <div class="footer">
      <table class="footer-contacts">
        <tr>
          <td class="contact-item">
            <table class="contact-table"><tr>
              <td class="contact-icon-td"><div class="contact-icon"><img src="\${svgFooterEmail}" /></div></td>
              <td class="contact-details">
                <p class="contact-title">Email Us</p>
                <p class="contact-val">customercare@jakharspowerpoint.com</p>
              </td>
            </tr></table>
          </td>
          <td class="contact-item">
            <table class="contact-table"><tr>
              <td class="contact-icon-td"><div class="contact-icon"><img src="\${svgFooterCall}" /></div></td>
              <td class="contact-details">
                <p class="contact-title">Call Us</p>
                <p class="contact-val">+91 9216075705</p>
              </td>
            </tr></table>
          </td>
          <td class="contact-item">
            <table class="contact-table"><tr>
              <td class="contact-icon-td"><div class="contact-icon"><img src="\${svgFooterVisit}" /></div></td>
              <td class="contact-details">
                <p class="contact-title">Visit Us</p>
                <p class="contact-val">www.jakharspowerpoint.com</p>
              </td>
            </tr></table>
          </td>
        </tr>
      </table>
      <p class="copyright">&copy; <strong>Jakhar's Power Point.</strong> All rights reserved.</p>
      <p class="disclaimer">This is an automated email. Please do not reply to this email.</p>
    </div>
  </div>
</body>
</html>
\\\`;

export const getWelcomeEmailTemplate = (data: TemplateData) => getBaseTemplate(\\\`
  <div class="title-area">
    <div class="main-icon-container">
      <img src="\${svgEnvelopeUser}" />
    </div>
    <h1 class="title">Welcome to<br/><span class="green">Jakhar's Power Point!</span></h1>
    <div class="divider">
      <span class="line"></span><span class="icon">&#9889;</span><span class="line"></span>
    </div>
  </div>
  <div class="body-text">
    <p class="greeting">Hi <strong>\${data.name}</strong>,</p>
    <p>Welcome to Jakhar's Power Point. Your account has been successfully created.</p>
    <p>We're excited to have you with us on our journey towards a smarter and sustainable future.</p>
  </div>
  <div class="btn-container" style="margin-bottom: 20px;">
    <a href="\${data.actionUrl || '#'}" class="btn">Get Started <span>&rarr;</span></a>
  </div>
\\\`);

export const getOtpVerificationTemplate = (data: TemplateData) => getBaseTemplate(\\\`
  <div class="title-area">
    <div class="main-icon-container">
      <img src="\${svgEnvelopeLock}" />
    </div>
    <h1 class="title"><span class="green">OTP</span> Verification</h1>
    <div class="divider">
      <span class="line"></span><span class="icon">&#9889;</span><span class="line"></span>
    </div>
  </div>
  <div class="body-text">
    <p class="greeting">Hi <strong>\${data.name}</strong>,</p>
    <p>Use the OTP below to verify your email address.</p>
  </div>
  <div class="otp-box">
    <p class="otp-code">\${data.otp?.split('').join(' ')}</p>
  </div>
  <p class="validity">This OTP is valid for \${data.validityMinutes || 10} minutes.</p>
  <div class="btn-container">
    <a href="\${data.actionUrl || '#'}" class="btn">Verify Now <span>&rarr;</span></a>
  </div>
  <div class="security-notice">
    <div class="security-icon">\${svgSecurityShield}</div>
    <div class="security-text">For your security, do not share this OTP with anyone.<br/>If you didn't request this, please ignore this email.</div>
  </div>
\\\`);

export const getMpinResetSuccessfulTemplate = (data: TemplateData) => getBaseTemplate(\\\`
  <div class="title-area">
    <div class="main-icon-container">
      <img src="\${svgShieldLock}" />
    </div>
    <h1 class="title"><span class="green">MPIN</span> Reset Successful</h1>
    <div class="divider">
      <span class="line"></span><span class="icon">&#9889;</span><span class="line"></span>
    </div>
  </div>
  <div class="body-text">
    <p class="greeting">Hi <strong>\${data.name}</strong>,</p>
    <p>Your MPIN has been reset successfully.</p>
    <p>You can now use your new MPIN to access your account securely.</p>
    <p>If you didn't perform this action,<br/>please contact our support team immediately.</p>
  </div>
  <div class="btn-container">
    <a href="\${data.actionUrl || '#'}" class="btn">Contact Support <span>&rarr;</span></a>
  </div>
  <div class="security-notice">
    <div class="security-icon">\${svgSecurityLock}</div>
    <div class="security-text">For your security, do not share your MPIN with anyone.<br/>If you didn't reset your MPIN, contact us immediately.</div>
  </div>
\\\`);

export const getMpinUpdatedTemplate = (data: TemplateData) => getBaseTemplate(\\\`
  <div class="title-area">
    <div class="main-icon-container">
      <img src="\${svgShieldCheck}" />
    </div>
    <h1 class="title"><span class="green">MPIN</span> Updated</h1>
    <div class="divider">
      <span class="line"></span><span class="icon">&#9889;</span><span class="line"></span>
    </div>
  </div>
  <div class="body-text">
    <p class="greeting">Hi <strong>\${data.name}</strong>,</p>
    <p>Your MPIN has been updated successfully.</p>
    <p>If you made this change, no further action is required.</p>
    <p>If you did not update your MPIN, please contact our support team immediately to secure your account.</p>
  </div>
  <div class="btn-container">
    <a href="\${data.actionUrl || '#'}" class="btn">Contact Support <span>&rarr;</span></a>
  </div>
  <div class="security-notice">
    <div class="security-icon">\${svgSecurityLock}</div>
    <div class="security-text">For your security, do not share your MPIN with anyone.<br/>If you didn't make this change, contact us immediately.</div>
  </div>
\\\`);

export const getMpinResetVerificationTemplate = (data: TemplateData) => getBaseTemplate(\\\`
  <div class="title-area">
    <div class="main-icon-container">
      <img src="\${svgShieldLockDots}" />
    </div>
    <h1 class="title"><span class="green">MPIN</span> Reset Verification</h1>
    <div class="divider">
      <span class="line"></span><span class="icon">&#9889;</span><span class="line"></span>
    </div>
  </div>
  <div class="body-text">
    <p class="greeting">Hi <strong>\${data.name}</strong>,</p>
    <p>Use the verification code below to continue resetting your MPIN.</p>
  </div>
  <div class="otp-box">
    <p class="otp-code">\${data.otp?.split('').join(' ')}</p>
  </div>
  <p class="validity">\${svgClock} This verification code is valid for <strong>\${data.validityMinutes || 5} minutes</strong>.</p>
  <div class="btn-container">
    <a href="\${data.actionUrl || '#'}" class="btn">Verify Code <span>&rarr;</span></a>
  </div>
  <div class="security-notice">
    <div class="security-icon">\${svgSecurityLock}</div>
    <div class="security-text">Never share this verification code with anyone.<br/>If you didn't request this, please ignore this email.</div>
  </div>
\\\`);

export const getInvoiceEmailTemplate = (data: InvoiceData) => \\\`
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Invoice - Jakhar's Power Point</title>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap');
    body { margin: 0; padding: 0; font-family: 'Inter', Arial, sans-serif; background-color: #f4f4f4; color: #1a1a1a; }
    .invoice-container { max-width: 800px; margin: 40px auto; background-color: #ffffff; }
    
    .inv-top-bar { background-color: #559f1d; height: 16px; width: 100%; }
    
    .inv-header { padding: 30px 40px; display: table; width: 100%; box-sizing: border-box; }
    .inv-logo-cell { display: table-cell; vertical-align: middle; width: 50%; }
    .inv-logo-cell img { max-height: 80px; }
    .inv-title-cell { display: table-cell; vertical-align: middle; text-align: right; width: 50%; }
    .inv-title-cell h1 { margin: 0; color: #559f1d; font-size: 38px; font-weight: 800; letter-spacing: 1px; }
    .inv-title-cell p { margin: 5px 0 0 0; font-size: 13px; color: #333; font-weight: 500; }

    .header-divider { border-bottom: 1px solid #559f1d; margin: 0 40px; }

    .inv-grid { display: table; width: 100%; box-sizing: border-box; padding: 0 40px; margin-top: 25px;}
    .inv-col { display: table-cell; width: 50%; vertical-align: top; padding-right: 20px; }
    .inv-col:last-child { padding-right: 0; padding-left: 20px; }
    
    .row-divider { border-bottom: 1px solid #e0e0e0; margin: 25px 40px; }
    
    .sec-title { font-size: 14px; font-weight: 800; color: #559f1d; margin: 0 0 15px 0; display: flex; align-items: center; }
    .sec-title .icon { margin-right: 12px; border: 1.5px solid #559f1d; border-radius: 50%; width: 32px; height: 32px; display: inline-flex; justify-content: center; align-items: center; }
    
    .info-table { width: 100%; border-collapse: collapse; font-size: 12px; }
    .info-table td { padding: 5px 0; vertical-align: top; }
    .info-table td:first-child { font-weight: 800; color: #111; width: 100px; }
    .info-table td:nth-child(2) { width: 15px; text-align: center; font-weight: 800;}
    .info-table td:last-child { color: #222; font-weight: 500;}

    .items-wrapper { padding: 0 40px; margin-top: 35px; }
    .items-table { width: 100%; border-collapse: collapse; font-size: 11px; }
    .items-table th { background-color: #559f1d; color: #ffffff; font-weight: 700; padding: 16px 10px; text-align: center; border-right: 1px solid #ffffff; }
    .items-table th:last-child { border-right: none; }
    .items-table td { padding: 18px 10px; text-align: center; border-bottom: 1px solid #e0e0e0; color: #333; font-weight: 500; }
    .items-table td:first-child { text-align: center; }
    
    .totals-area { display: table; width: 100%; padding: 30px 40px; box-sizing: border-box; }
    .contact-cell { display: table-cell; width: 50%; vertical-align: top; }
    .totals-cell { display: table-cell; width: 50%; vertical-align: top; }

    .contact-item { margin-bottom: 20px; font-size: 11px; color: #333; display: flex; align-items: center; }
    .contact-item .icon { margin-right: 15px; border: 1.5px solid #559f1d; border-radius: 50%; width: 32px; height: 32px; display: inline-flex; justify-content: center; align-items: center; }
    .contact-item strong { font-weight: 800; font-size: 12px; color: #111; }
    
    .totals-table { width: 100%; border-collapse: collapse; font-size: 12px; font-weight: 800; }
    .totals-table td { padding: 8px 0; text-align: right; }
    .totals-table td:first-child { text-align: left; color: #111; }
    .totals-table .red { color: #dc2626; }
    .totals-table .red td { color: #dc2626; }
    .totals-table .grand-row td { color: #559f1d; font-size: 14px; padding-top: 15px; border-top: 1px solid #e0e0e0; }
    
    .thank-you-box { margin: 0 40px 40px 40px; border: 1.5px solid #559f1d; border-radius: 6px; padding: 25px; display: flex; align-items: center; }
    .thank-you-box .icon { margin-right: 20px; }
    .thank-you-box h4 { margin: 0 0 4px 0; color: #559f1d; font-size: 14px; font-weight: 800;}
    .thank-you-box p { margin: 0; color: #111; font-size: 13px; font-weight: 500;}
  </style>
</head>
<body>
  <div class="invoice-container">
    <div class="inv-top-bar"></div>
    <!-- HEADER -->
    <div class="inv-header">
      <div class="inv-logo-cell">
        <img src="cid:jakharlogo" alt="Jakhar's Power Point" />
      </div>
      <div class="inv-title-cell">
        <h1>INVOICE</h1>
        <p>Invoice Type: Service Invoice</p>
      </div>
    </div>
    
    <div class="header-divider"></div>
    
    <!-- GRID ROW 1 -->
    <div class="inv-grid">
      <div class="inv-col">
        <h3 class="sec-title"><span class="icon">\${invDocIcon}</span> INVOICE DETAILS:</h3>
        <table class="info-table">
          <tr><td>Invoice No.</td><td>:</td><td>\${data.invoiceNo}</td></tr>
          <tr><td>Invoice Date</td><td>:</td><td>\${data.invoiceDate}</td></tr>
        </table>
      </div>
      <div class="inv-col">
        <h3 class="sec-title"><span class="icon">\${invUserIcon}</span> BILLED TO:</h3>
        <table class="info-table">
          <tr><td>Name</td><td>:</td><td>\${data.billedTo.name}</td></tr>
          <tr><td>Email ID</td><td>:</td><td>\${data.billedTo.email}</td></tr>
          <tr><td>Contact No</td><td>:</td><td>\${data.billedTo.contactNo}</td></tr>
          <tr><td>GSTIN</td><td>:</td><td>\${data.billedTo.gstin}</td></tr>
        </table>
      </div>
    </div>

    <div class="row-divider"></div>

    <!-- GRID ROW 2 -->
    <div class="inv-grid">
      <div class="inv-col">
        <h3 class="sec-title"><span class="icon">\${invBuildingIcon}</span> BILLED BY:</h3>
        <table class="info-table">
          <tr><td>Name</td><td>:</td><td>\${data.billedBy.name}</td></tr>
          <tr><td>GSTIN</td><td>:</td><td>\${data.billedBy.gstin}</td></tr>
          <tr><td>Address</td><td>:</td><td>\${data.billedBy.address}</td></tr>
        </table>
      </div>
      <div class="inv-col">
        <h3 class="sec-title"><span class="icon">\${invPinIcon}</span> STATION INFO:</h3>
        <table class="info-table">
          <tr><td>Name</td><td>:</td><td>\${data.stationInfo.name}</td></tr>
          <tr><td>Charge Spot</td><td>:</td><td>\${data.stationInfo.chargeSpot}</td></tr>
        </table>
      </div>
    </div>

    <div class="row-divider"></div>

    <!-- ITEMS TABLE -->
    <div class="items-wrapper">
        <table class="items-table">
          <thead>
            <tr>
              <th>DESCRIPTION</th>
              <th>HSN CODE</th>
              <th>PRICE PER<br/>UNIT (₹)</th>
              <th>UNIT<br/>CONSUMED<br/>(KWH)</th>
              <th>CHARGED ON<br/>(DATE & TIME)</th>
              <th>DURATION<br/>(HH:MM:SS)</th>
              <th>AMOUNT<br/>(₹)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>\${data.chargeDetails.description}</td>
              <td>\${data.chargeDetails.hsnCode}</td>
              <td>₹ \${data.chargeDetails.pricePerUnit}</td>
              <td>\${data.chargeDetails.unitConsumed}</td>
              <td>\${data.chargeDetails.chargedOn.replace(' ', '<br/>')}</td>
              <td>\${data.chargeDetails.duration}</td>
              <td>₹ \${data.chargeDetails.amount}</td>
            </tr>
          </tbody>
        </table>
    </div>

    <!-- TOTALS AREA -->
    <div class="totals-area">
      <div class="contact-cell">
        <div class="contact-item"><span class="icon">\${invGlobeIcon}</span> <div><strong>Website</strong><br/>www.jakharspowerpoint.com</div></div>
        <div class="contact-item"><span class="icon">\${invMailIcon}</span> <div><strong>Email</strong><br/>support@jakharspowerpoint.com</div></div>
        <div class="contact-item"><span class="icon">\${invPhoneIcon}</span> <div><strong>Toll Free Number</strong><br/>+91 9216075705</div></div>
      </div>
      <div class="totals-cell">
        <table class="totals-table">
          <tr><td>TOTAL</td><td>₹ \${data.totals.total}</td></tr>
          <tr class="red"><td>DISCOUNT</td><td>₹ \${data.totals.discount}</td></tr>
          <tr class="red"><td>CASHBACK</td><td>₹ \${data.totals.cashback}</td></tr>
          <tr><td>CGST (\${data.totals.cgstPercent}%)</td><td>₹ \${data.totals.cgstAmount}</td></tr>
          <tr><td>SGST (\${data.totals.sgstPercent}%)</td><td>₹ \${data.totals.sgstAmount}</td></tr>
          <tr class="grand-row"><td>GRAND TOTAL</td><td>₹ \${data.totals.grandTotal}</td></tr>
        </table>
      </div>
    </div>

    <!-- THANK YOU -->
    <div class="thank-you-box">
        <div class="icon">\${invShieldLock}</div>
        <div>
            <h4>Thank you for choosing Jakhar's Power Point.</h4>
            <p>We appreciate your business and look forward to serving you again.</p>
        </div>
    </div>
  </div>
</body>
</html>
\\\`;
\`;

fs.writeFileSync(path.join(__dirname, 'packages/core/src/util/email/emailTemplates.ts'), fileContent, 'utf-8');
console.log('Successfully wrote invoice templates!');
