export interface TemplateData {
  name: string;
  otp?: string;
  validityMinutes?: number;
  actionUrl?: string;
  [key: string]: any;
}

export interface InvoiceData {
  invoiceNumber?: string;
  invoiceNo?: string;
  invoiceDate?: string;
  invoiceTime?: string;
  invoiceType?: string;
  transactionId?: string;
  paymentMethod?: string;
  customer?: {
    name?: string;
    id?: string;
    phone?: string;
    email?: string;
    gstin?: string;
    address?: string;
  };
  billedTo?: any;
  billedBy?: any;
  stationInfo?: any;
  chargeDetails?: any;
  totals?: any;
  company?: {
    name?: string;
    gstin?: string;
    email?: string;
    phone?: string;
  };
  station?: {
    name?: string;
    id?: string;
    connectorType?: string;
    powerRating?: string;
  };
  items?: Array<{
    description: string;
    hsnCode?: string;
    rate?: number;
    quantity?: number;
    chargedOn?: string;
    duration?: string;
    amount?: number;
  }>;
  subtotal?: number;
  tax?: number;
  cgst?: number;
  sgst?: number;
  totalAmount?: number;
  [key: string]: any;
}

/**
 * Base Template Generator
 */
export const getBaseTemplate = (contentHtml: string) => `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>Jakhar's Power Point</title>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap');
    
    :root {
      color-scheme: light !important;
    }
    
    body {
      margin: 0 !important;
      padding: 0 !important;
      font-family: 'Inter', Arial, sans-serif !important;
      background-color: #f4f4f4 !important;
      color: #1a1a1a !important;
      -webkit-font-smoothing: antialiased;
    }

    .container {
      max-width: 600px;
      margin: 20px auto;
      background-color: #ffffff !important;
      border-radius: 6px;
      border: 1px solid #eaeaea !important;
      overflow: hidden;
    }

    .top-bar {
      background-color: #559f1d !important;
      height: 12px;
      width: 100%;
    }

    .content {
      padding: 35px 50px 0 50px;
      color: #1a1a1a !important;
    }

    .title-area {
      text-align: center;
      margin-bottom: 25px;
    }

    .main-icon-container {
      display: block;
      width: 100%;
      text-align: center;
      margin: 10px 0 15px 0;
    }

    .title {
      font-size: 26px;
      font-weight: 800;
      margin: 0;
      color: #111111 !important;
      line-height: 1.3;
    }

    .title .green {
      color: #559f1d !important;
    }

    .divider {
      text-align: center;
      margin: 18px 0 28px 0;
    }

    .divider span.line {
      display: inline-block;
      width: 40px;
      height: 1.5px;
      background-color: #b5d596;
      vertical-align: middle;
    }

    .divider span.icon {
      display: inline-block;
      margin: 0 12px;
      color: #559f1d !important;
      font-size: 20px;
      vertical-align: middle;
      font-weight: 800;
    }

    .body-text {
      font-size: 15px;
      line-height: 1.7;
      color: #1a1a1a !important;
      margin-bottom: 20px;
      text-align: left;
    }

    .greeting {
      font-weight: normal;
      margin-bottom: 20px;
      font-size: 15px;
      color: #111111 !important;
    }

    .greeting strong {
      color: #559f1d !important;
      font-weight: 700;
    }

    .otp-box {
      border: 1px dashed #b5d596;
      border-radius: 8px;
      padding: 15px;
      text-align: center;
      margin: 25px 0 15px 0;
      background-color: #ffffff !important;
      cursor: pointer;
    }

    .otp-code {
      font-size: 34px;
      font-weight: 800;
      color: #559f1d !important;
      letter-spacing: 14px;
      margin: 0;
      padding-left: 14px;
    }

    .validity {
      text-align: center;
      font-size: 13px;
      color: #555555 !important;
      margin-bottom: 30px;
    }

    .validity strong {
      color: #559f1d !important;
      font-weight: 700;
    }

    .btn-container {
      text-align: center;
      margin: 35px 0;
    }

    .btn {
      display: inline-block;
      background-color: #4A9C0A !important;
      color: #ffffff !important;
      text-decoration: none;
      padding: 14px 35px;
      border-radius: 6px;
      font-size: 15px;
      font-weight: 600;
    }

    .security-notice {
      width: 100%;
      margin: 35px auto 20px auto;
      border-collapse: collapse;
    }

    .security-icon {
      width: 30px;
      vertical-align: top;
      padding-top: 2px;
    }

    .security-text {
      font-size: 13px;
      color: #555555 !important;
      line-height: 1.6;
      text-align: left;
      vertical-align: top;
    }

    .footer {
      margin-top: 30px;
      padding: 0 0 25px 0;
      text-align: center;
      background-color: #fdfdfd !important;
    }

    .footer-contacts-wrapper {
      border-top: 1px solid #eaeaea;
      border-bottom: 1px solid #eaeaea;
      padding: 22px 0;
      margin-bottom: 25px;
      width: 100%;
    }

    .footer-contacts {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
    }

    .contact-item {
      text-align: left;
      vertical-align: middle;
      padding: 0 6px;
      border-right: 1px solid #eaeaea;
    }

    .contact-item:first-child {
      padding-left: 18px;
    }

    .contact-item:last-child {
      border-right: none;
      padding-right: 18px;
    }

    .contact-table {
      border-collapse: collapse;
      width: 100%;
      margin: 0;
    }

    .contact-icon-td {
      width: 40px;
      vertical-align: middle;
    }

    .contact-details {
      vertical-align: middle;
      padding-left: 6px;
    }

    .contact-title {
      font-size: 12px;
      font-weight: 800;
      color: #111111 !important;
      margin: 0 0 2px 0;
      white-space: nowrap;
    }

    .contact-val {
      font-size: 9.5px;
      color: #666666 !important;
      margin: 0;
      white-space: nowrap;
    }

    .copyright {
      font-size: 12px;
      color: #333333 !important;
      margin-bottom: 5px;
      padding: 0 20px;
    }

    .copyright strong {
      color: #559f1d !important;
      font-weight: 700;
    }

    .disclaimer {
      font-size: 11px;
      color: #777777 !important;
      margin: 0;
      padding: 0 20px;
    }

    @media only screen and (max-width: 600px) {
      .container { width: 100% !important; border-radius: 0 !important; }
      .content { padding: 25px 20px 0 20px !important; }
      .otp-code { font-size: 28px !important; letter-spacing: 10px !important; padding-left: 10px !important; }
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="top-bar"></div>
    
    <div class="content" style="padding-top: 35px;">
      ${contentHtml}
    </div>
    
    <div class="footer">
      <div class="footer-contacts-wrapper">
        <table class="footer-contacts" width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td class="contact-item" width="42%">
              <table class="contact-table"><tr>
                <td class="contact-icon-td">
                  <table cellpadding="0" cellspacing="0" border="0" style="background-color: #f6faee; border-radius: 50%; width: 36px; height: 36px; border: 1px solid #e1f2d5;">
                    <tr><td align="center" valign="middle" style="width: 36px; height: 36px; text-align: center;"><img src="https://img.icons8.com/ios/24/559f1d/new-post.png" width="18" height="18" style="display: block; margin: 0 auto;" /></td></tr>
                  </table>
                </td>
                <td class="contact-details">
                  <p class="contact-title">Email Us</p>
                  <p class="contact-val">customercare@jakharspowerpoint.com</p>
                </td>
              </tr></table>
            </td>
            <td class="contact-item" width="24%">
              <table class="contact-table"><tr>
                <td class="contact-icon-td">
                  <table cellpadding="0" cellspacing="0" border="0" style="background-color: #f6faee; border-radius: 50%; width: 36px; height: 36px; border: 1px solid #e1f2d5;">
                    <tr><td align="center" valign="middle" style="width: 36px; height: 36px; text-align: center;"><img src="https://img.icons8.com/ios/24/559f1d/phone.png" width="18" height="18" style="display: block; margin: 0 auto;" /></td></tr>
                  </table>
                </td>
                <td class="contact-details">
                  <p class="contact-title">Call Us</p>
                  <p class="contact-val">+91 9216075705</p>
                </td>
              </tr></table>
            </td>
            <td class="contact-item" width="34%">
              <table class="contact-table"><tr>
                <td class="contact-icon-td">
                  <table cellpadding="0" cellspacing="0" border="0" style="background-color: #f6faee; border-radius: 50%; width: 36px; height: 36px; border: 1px solid #e1f2d5;">
                    <tr><td align="center" valign="middle" style="width: 36px; height: 36px; text-align: center;"><img src="https://img.icons8.com/ios/24/559f1d/domain.png" width="18" height="18" style="display: block; margin: 0 auto;" /></td></tr>
                  </table>
                </td>
                <td class="contact-details">
                  <p class="contact-title">Visit Us</p>
                  <p class="contact-val">www.jakharspowerpoint.com</p>
                </td>
              </tr></table>
            </td>
          </tr>
        </table>
      </div>
      <p class="copyright">&copy; <strong>Jakhar's Power Point.</strong> All rights reserved.</p>
      <p class="disclaimer">This is an automated email. Please do not reply to this email.</p>
    </div>
  </div>
</body>
</html>
`;

// Helper Icons
const svgClock = `<img src="https://img.icons8.com/ios/24/559f1d/time--v1.png" style="vertical-align: middle; width:16px; height:16px; margin-right:4px;" />`;
const svgSecurityLock = `<img src="https://img.icons8.com/ios/24/559f1d/lock.png" style="vertical-align: middle; width:22px; height:22px;" />`;
const svgSecurityShield = `<img src="https://img.icons8.com/ios/24/559f1d/security-checked.png" style="vertical-align: middle; width:22px; height:22px;" />`;

// Sparkle Badges
const svgImage3HandshakePath = `
  <g stroke="#559F1D" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" fill="none">
    <!-- Left Sleeve Cuff -->
    <path d="M 52 76 L 68 62 L 78 72 L 62 86 Z" fill="#FFFFFF"/>
    <circle cx="61" cy="70" r="1.8" fill="#559F1D" stroke="none"/>
    <circle cx="70" cy="79" r="1.8" fill="#559F1D" stroke="none"/>

    <!-- Right Sleeve Cuff -->
    <path d="M 128 76 L 112 62 L 102 72 L 118 86 Z" fill="#FFFFFF"/>
    <circle cx="119" cy="70" r="1.8" fill="#559F1D" stroke="none"/>
    <circle cx="110" cy="79" r="1.8" fill="#559F1D" stroke="none"/>

    <!-- Main Clasping Motion -->
    <path d="M 68 62 C 78 52 92 56 98 67 C 101 72 97 78 90 81" />
    <path d="M 112 62 C 102 52 88 56 82 67 C 79 72 83 78 90 81" />

    <!-- 4 Interlocking Fingers -->
    <path d="M 76 82 C 71 86 74 93 81 91 L 93 82"/>
    <path d="M 81 88 C 76 92 79 99 86 97 L 98 88"/>
    <path d="M 86 94 C 81 98 84 105 91 103 L 103 94"/>
    <path d="M 91 100 C 86 104 89 111 96 109 L 108 100"/>
  </g>
`;

const svgWelcomeMailSparkleBadge = `
<svg width="180" height="180" viewBox="0 0 180 180" fill="none" xmlns="http://www.w3.org/2000/svg" style="display: block; margin: 0 auto;">
  <path d="M140 32C140 37 144 41 149 41C144 41 140 45 140 50C140 45 136 41 131 41C136 41 140 37 140 32Z" fill="#559F1D"/>
  <path d="M40 34C40 38 43 41 47 41C43 41 40 44 40 48C40 44 37 41 33 41C37 41 40 38 40 34Z" fill="#559F1D"/>
  <path d="M24 82C24 87 27 90 32 90C27 90 24 93 24 98C24 93 21 90 16 90C21 90 24 87 24 82Z" fill="#559F1D"/>
  <path d="M156 82C156 86 159 89 163 89C159 89 156 92 156 96C156 92 153 89 149 89C153 89 156 86 156 82Z" fill="#559F1D"/>
  <path d="M142 128C142 133 145 136 150 136C145 136 142 139 142 144C142 139 139 136 134 136C139 136 142 133 142 128Z" fill="#559F1D"/>
  <path d="M38 128C38 132 41 135 45 135C41 135 38 138 38 142C38 138 35 135 31 135C35 135 38 132 38 128Z" fill="#559F1D"/>
  <circle cx="90" cy="90" r="56" fill="#F4FBEB"/>
  <g stroke="#559F1D" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" fill="none">
    <rect x="60" y="69" width="60" height="42" rx="6" fill="#FFFFFF"/>
    <path d="M60 71L90 91L120 71"/>
    <circle cx="90" cy="98" r="7.5" fill="#559F1D" stroke="none"/>
    <path d="M86.5 98L89 100.5L93.5 95.5" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
</svg>
`;

const svgHandshakeSparkleBadge = `
<svg width="180" height="180" viewBox="0 0 180 180" fill="none" xmlns="http://www.w3.org/2000/svg" style="display: block; margin: 0 auto;">
  <path d="M140 32C140 37 144 41 149 41C144 41 140 45 140 50C140 45 136 41 131 41C136 41 140 37 140 32Z" fill="#559F1D"/>
  <path d="M40 34C40 38 43 41 47 41C43 41 40 44 40 48C40 44 37 41 33 41C37 41 40 38 40 34Z" fill="#559F1D"/>
  <path d="M24 82C24 87 27 90 32 90C27 90 24 93 24 98C24 93 21 90 16 90C21 90 24 87 24 82Z" fill="#559F1D"/>
  <path d="M156 82C156 86 159 89 163 89C159 89 156 92 156 96C156 92 153 89 149 89C153 89 156 86 156 82Z" fill="#559F1D"/>
  <path d="M142 128C142 133 145 136 150 136C145 136 142 139 142 144C142 139 139 136 134 136C139 136 142 133 142 128Z" fill="#559F1D"/>
  <path d="M38 128C38 132 41 135 45 135C41 135 38 138 38 142C38 138 35 135 31 135C35 135 38 132 38 128Z" fill="#559F1D"/>
  <circle cx="90" cy="90" r="56" fill="#F4FBEB"/>
  <g stroke="#559F1D" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" fill="none">
    <rect x="60" y="69" width="60" height="42" rx="6" fill="#FFFFFF"/>
    <path d="M60 71L90 91L120 71"/>
    <circle cx="90" cy="98" r="7.5" fill="#559F1D" stroke="none"/>
    <path d="M86.5 98L89 100.5L93.5 95.5" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
</svg>
`;

const svgOtpSparkleBadge = `
<svg width="180" height="180" viewBox="0 0 180 180" fill="none" xmlns="http://www.w3.org/2000/svg" style="display: block; margin: 0 auto;">
  <path d="M140 32C140 37 144 41 149 41C144 41 140 45 140 50C140 45 136 41 131 41C136 41 140 37 140 32Z" fill="#559F1D"/>
  <path d="M40 34C40 38 43 41 47 41C43 41 40 44 40 48C40 44 37 41 33 41C37 41 40 38 40 34Z" fill="#559F1D"/>
  <path d="M24 82C24 87 27 90 32 90C27 90 24 93 24 98C24 93 21 90 16 90C21 90 24 87 24 82Z" fill="#559F1D"/>
  <path d="M156 82C156 86 159 89 163 89C159 89 156 92 156 96C156 92 153 89 149 89C153 89 156 86 156 82Z" fill="#559F1D"/>
  <path d="M142 128C142 133 145 136 150 136C145 136 142 139 142 144C142 139 139 136 134 136C139 136 142 133 142 128Z" fill="#559F1D"/>
  <path d="M38 128C38 132 41 135 45 135C41 135 38 138 38 142C38 138 35 135 31 135C35 135 38 132 38 128Z" fill="#559F1D"/>
  <circle cx="90" cy="90" r="56" fill="#F4FBEB"/>
  <g stroke="#559F1D" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" fill="none">
    <rect x="60" y="75" width="60" height="40" rx="6" fill="#FFFFFF"/>
    <path d="M60 77L90 97L120 77"/>
  </g>
  <g transform="translate(0, 0)">
    <rect x="83" y="67" width="14" height="12" rx="2.5" fill="#559F1D"/>
    <path d="M86 67V64C86 61.8 87.8 60 90 60C92.2 60 94 61.8 94 64V67" stroke="#559F1D" stroke-width="2.5" fill="none"/>
    <circle cx="90" cy="73" r="1.5" fill="#FFFFFF"/>
  </g>
</svg>
`;

const svgMpinResetSparkleBadge = `
<svg width="180" height="180" viewBox="0 0 180 180" fill="none" xmlns="http://www.w3.org/2000/svg" style="display: block; margin: 0 auto;">
  <path d="M140 32C140 37 144 41 149 41C144 41 140 45 140 50C140 45 136 41 131 41C136 41 140 37 140 32Z" fill="#559F1D"/>
  <path d="M40 34C40 38 43 41 47 41C43 41 40 44 40 48C40 44 37 41 33 41C37 41 40 38 40 34Z" fill="#559F1D"/>
  <path d="M24 82C24 87 27 90 32 90C27 90 24 93 24 98C24 93 21 90 16 90C21 90 24 87 24 82Z" fill="#559F1D"/>
  <path d="M156 82C156 86 159 89 163 89C159 89 156 92 156 96C156 92 153 89 149 89C153 89 156 86 156 82Z" fill="#559F1D"/>
  <path d="M142 128C142 133 145 136 150 136C145 136 142 139 142 144C142 139 139 136 134 136C139 136 142 133 142 128Z" fill="#559F1D"/>
  <path d="M38 128C38 132 41 135 45 135C41 135 38 138 38 142C38 138 35 135 31 135C35 135 38 132 38 128Z" fill="#559F1D"/>
  <circle cx="90" cy="90" r="56" fill="#F4FBEB"/>
  <g stroke="#559F1D" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" fill="none">
    <path d="M90 61C90 61 115 67 115 82C115 105 90 119 90 119C90 119 65 105 65 82C65 67 90 61 90 61Z" fill="#FFFFFF"/>
    <rect x="82" y="84" width="16" height="13" rx="2.5" fill="#559F1D" stroke="none"/>
    <path d="M85.5 84V79.5C85.5 77 87.5 75 90 75C92.5 75 94.5 77 94.5 79.5V84" stroke-width="3"/>
  </g>
</svg>
`;

const svgMpinVerificationSparkleBadge = `
<svg width="180" height="180" viewBox="0 0 180 180" fill="none" xmlns="http://www.w3.org/2000/svg" style="display: block; margin: 0 auto;">
  <path d="M140 32C140 37 144 41 149 41C144 41 140 45 140 50C140 45 136 41 131 41C136 41 140 37 140 32Z" fill="#559F1D"/>
  <path d="M40 34C40 38 43 41 47 41C43 41 40 44 40 48C40 44 37 41 33 41C37 41 40 38 40 34Z" fill="#559F1D"/>
  <path d="M24 82C24 87 27 90 32 90C27 90 24 93 24 98C24 93 21 90 16 90C21 90 24 87 24 82Z" fill="#559F1D"/>
  <path d="M156 82C156 86 159 89 163 89C159 89 156 92 156 96C156 92 153 89 149 89C153 89 156 86 156 82Z" fill="#559F1D"/>
  <path d="M142 128C142 133 145 136 150 136C145 136 142 139 142 144C142 139 139 136 134 136C139 136 142 133 142 128Z" fill="#559F1D"/>
  <path d="M38 128C38 132 41 135 45 135C41 135 38 138 38 142C38 138 35 135 31 135C35 135 38 132 38 128Z" fill="#559F1D"/>
  <circle cx="90" cy="90" r="56" fill="#F4FBEB"/>
  <g stroke="#559F1D" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" fill="none">
    <path d="M90 58C90 58 115 64 115 78C115 100 90 114 90 114C90 114 65 100 65 78C65 64 90 58 90 58Z" fill="#FFFFFF"/>
    <circle cx="90" cy="78" r="6" stroke-width="4"/>
    <path d="M90 84V98M90 92H96M90 96H94" stroke-width="4"/>
  </g>
</svg>
`;

const svgPasswordResetSuccessfulSparkleBadge = `
<svg width="180" height="180" viewBox="0 0 180 180" fill="none" xmlns="http://www.w3.org/2000/svg" style="display: block; margin: 0 auto;">
  <path d="M140 32C140 37 144 41 149 41C144 41 140 45 140 50C140 45 136 41 131 41C136 41 140 37 140 32Z" fill="#559F1D"/>
  <path d="M40 34C40 38 43 41 47 41C43 41 40 44 40 48C40 44 37 41 33 41C37 41 40 38 40 34Z" fill="#559F1D"/>
  <path d="M24 82C24 87 27 90 32 90C27 90 24 93 24 98C24 93 21 90 16 90C21 90 24 87 24 82Z" fill="#559F1D"/>
  <path d="M156 82C156 86 159 89 163 89C159 89 156 92 156 96C156 92 153 89 149 89C153 89 156 86 156 82Z" fill="#559F1D"/>
  <path d="M142 128C142 133 145 136 150 136C145 136 142 139 142 144C142 139 139 136 134 136C139 136 142 133 142 128Z" fill="#559F1D"/>
  <path d="M38 128C38 132 41 135 45 135C41 135 38 138 38 142C38 138 35 135 31 135C35 135 38 132 38 128Z" fill="#559F1D"/>
  <circle cx="90" cy="90" r="56" fill="#F4FBEB"/>
  <g stroke="#559F1D" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" fill="none">
    <path d="M90 61C90 61 115 67 115 82C115 105 90 119 90 119C90 119 65 105 65 82C65 67 90 61 90 61Z" fill="#FFFFFF"/>
    <path d="M78 88L86 96L102 78" stroke-width="5"/>
  </g>
</svg>
`;

const svgCalendarClockSparkleBadge = `
<svg width="180" height="180" viewBox="0 0 180 180" fill="none" xmlns="http://www.w3.org/2000/svg" style="display: block; margin: 0 auto;">
  <path d="M140 32C140 37 144 41 149 41C144 41 140 45 140 50C140 45 136 41 131 41C136 41 140 37 140 32Z" fill="#559F1D"/>
  <path d="M40 34C40 38 43 41 47 41C43 41 40 44 40 48C40 44 37 41 33 41C37 41 40 38 40 34Z" fill="#559F1D"/>
  <path d="M24 82C24 87 27 90 32 90C27 90 24 93 24 98C24 93 21 90 16 90C21 90 24 87 24 82Z" fill="#559F1D"/>
  <path d="M156 82C156 86 159 89 163 89C159 89 156 92 156 96C156 92 153 89 149 89C153 89 156 86 156 82Z" fill="#559F1D"/>
  <path d="M142 128C142 133 145 136 150 136C145 136 142 139 142 144C142 139 139 136 134 136C139 136 142 133 142 128Z" fill="#559F1D"/>
  <path d="M38 128C38 132 41 135 45 135C41 135 38 138 38 142C38 138 35 135 31 135C35 135 38 132 38 128Z" fill="#559F1D"/>
  <circle cx="90" cy="90" r="56" fill="#F4FBEB"/>
  <g stroke="#559F1D" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" fill="none">
    <rect x="62" y="68" width="56" height="46" rx="6" fill="#FFFFFF"/>
    <path d="M62 80H118"/>
    <path d="M76 62V72"/>
    <path d="M104 62V72"/>
    <circle cx="98" cy="102" r="14" fill="#FFFFFF"/>
    <path d="M98 94V102L103 105"/>
  </g>
</svg>
`;

const svgEvCrmLockSparkleBadge = `
<svg width="180" height="180" viewBox="0 0 180 180" fill="none" xmlns="http://www.w3.org/2000/svg" style="display: block; margin: 0 auto;">
  <path d="M140 32C140 37 144 41 149 41C144 41 140 45 140 50C140 45 136 41 131 41C136 41 140 37 140 32Z" fill="#559F1D"/>
  <path d="M40 34C40 38 43 41 47 41C43 41 40 44 40 48C40 44 37 41 33 41C37 41 40 38 40 34Z" fill="#559F1D"/>
  <path d="M24 82C24 87 27 90 32 90C27 90 24 93 24 98C24 93 21 90 16 90C21 90 24 87 24 82Z" fill="#559F1D"/>
  <path d="M156 82C156 86 159 89 163 89C159 89 156 92 156 96C156 92 153 89 149 89C153 89 156 86 156 82Z" fill="#559F1D"/>
  <path d="M142 128C142 133 145 136 150 136C145 136 142 139 142 144C142 139 139 136 134 136C139 136 142 133 142 128Z" fill="#559F1D"/>
  <path d="M38 128C38 132 41 135 45 135C41 135 38 138 38 142C38 138 35 135 31 135C35 135 38 132 38 128Z" fill="#559F1D"/>
  <circle cx="90" cy="90" r="56" fill="#F4FBEB"/>
  <g stroke="#559F1D" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" fill="none">
    <rect x="80" y="68" width="20" height="15" rx="3" fill="#559F1D" stroke="none"/>
    <path d="M84 68V64C84 60.7 86.7 58 90 58C93.3 58 96 60.7 96 64V68" stroke-width="3"/>
    <rect x="64" y="90" width="52" height="14" rx="4" fill="#559F1D" stroke="none"/>
    <path d="M72 97H76M74 95V99M74 97L72 95M74 97L76 99M74 97L76 95M74 97L72 99" stroke="#FFFFFF" stroke-width="1.2"/>
    <path d="M80 97H84M82 95V99M82 97L80 95M82 97L84 99M82 97L84 95M82 97L80 99" stroke="#FFFFFF" stroke-width="1.2"/>
    <path d="M88 97H92M90 95V99M90 97L88 95M90 97L92 99M90 97L88 95M90 97L88 99" stroke="#FFFFFF" stroke-width="1.2"/>
    <path d="M96 97H100M98 95V99M98 97L96 95M98 97L100 99M98 97L100 95M98 97L96 99" stroke="#FFFFFF" stroke-width="1.2"/>
    <path d="M104 97H108M106 95V99M106 97L104 95M106 97L108 99M106 97L104 95M106 97L104 99" stroke="#FFFFFF" stroke-width="1.2"/>
  </g>
</svg>
`;

// 1. Original Welcome Mail (Get Started)
export const getWelcomeEmailTemplate = (data: TemplateData) => getBaseTemplate(`
  <div class="title-area">
    <div class="main-icon-container">
      ${svgWelcomeMailSparkleBadge}
    </div>
    <h1 class="title">Welcome to<br/><span class="green">Jakhar's Power Point!</span></h1>
    <div class="divider">
      <span class="line"></span><span class="icon">&#9889;</span><span class="line"></span>
    </div>
  </div>
  <div class="body-text">
    <p class="greeting">Hi <strong>${data.name}</strong>,</p>
    <p>Welcome to Jakhar's Power Point. Your account has been successfully created.</p>
    <p>We're excited to have you with us on our journey towards a smarter and sustainable future.</p>
  </div>
  <div class="btn-container" style="margin-bottom: 20px;">
    <a href="${data.actionUrl || '#'}" class="btn">Get Started &rarr;</a>
  </div>
`);

// 2. Sales Interest Welcome Mail ("We'll Connect Soon")
export const getSalesWelcomeEmailTemplate = (data: TemplateData) => getBaseTemplate(`
  <div class="title-area">
    <div class="main-icon-container">
      ${svgHandshakeSparkleBadge}
    </div>
    <h1 class="title" style="font-size: 36px; color: #559f1d !important;">Welcome!</h1>
    <div class="divider">
      <span class="line"></span><span class="icon">&#9889;</span><span class="line"></span>
    </div>
  </div>
  <div class="body-text">
    <p class="greeting">Hello <strong>${data.name}</strong>,</p>
    <p>Thank you for expressing interest in our products.<br/>We have received your details and one of our sales representatives will contact you shortly to assist you further.</p>
    <p>If you have any immediate questions, feel free to reach out to our support team.</p>
  </div>
  <div class="btn-container" style="margin-bottom: 25px;">
    <a href="${data.actionUrl || '#'}" class="btn">We'll Connect Soon &rarr;</a>
  </div>
  <div style="background-color: #f4fbeb; border-radius: 12px; padding: 18px 24px; margin: 25px 0; text-align: left; display: flex; align-items: center; gap: 15px;">
    <div style="flex-shrink: 0;"><img src="https://img.icons8.com/ios/40/559f1d/headset.png" width="34" height="34" /></div>
    <div>
      <p style="margin: 0 0 4px 0; font-weight: 800; font-size: 14px; color: #559f1d;">We're Here to Help!</p>
      <p style="margin: 0; font-size: 13px; color: #444;">Our team is committed to providing you with the best support.</p>
    </div>
  </div>
`);

// 3. OTP Verification
export const getOtpVerificationTemplate = (data: TemplateData) => getBaseTemplate(`
  <div class="title-area">
    <div class="main-icon-container">
      ${svgOtpSparkleBadge}
    </div>
    <h1 class="title"><span class="green">OTP</span> Verification</h1>
    <div class="divider">
      <span class="line"></span><span class="icon">&#9889;</span><span class="line"></span>
    </div>
  </div>
  <div class="body-text">
    <p class="greeting">Hi <strong>${data.name}</strong>,</p>
    <p>Use the OTP below to verify your email address.</p>
  </div>
  <div class="otp-box" onclick="if(navigator.clipboard){navigator.clipboard.writeText('${data.otp}')}">
    <p class="otp-code">${data.otp?.split('').join(' ')}</p>
  </div>
  <p class="validity">This OTP is valid for ${data.validityMinutes || 10} minutes.</p>
  <div class="btn-container">
    <a href="${data.actionUrl || '#'}" class="btn">Verify Now &rarr;</a>
  </div>
  <table class="security-notice" width="100%" cellpadding="0" cellspacing="0" border="0">
    <tr>
      <td class="security-icon" width="24" valign="top">${svgSecurityShield}</td>
      <td class="security-text" valign="top">For your security, do not share this OTP with anyone.<br/>If you didn't request this, please ignore this email.</td>
    </tr>
  </table>
`);

// 4. MPIN Reset Verification (Figma 1)
export const getMpinResetVerificationTemplate = (data: TemplateData) => getBaseTemplate(`
  <div class="title-area">
    <div class="main-icon-container">
      ${svgMpinVerificationSparkleBadge}
    </div>
    <h1 class="title"><span class="green">MPIN</span> Reset Verification</h1>
    <div class="divider">
      <span class="line"></span><span class="icon">&#9889;</span><span class="line"></span>
    </div>
  </div>
  <div class="body-text">
    <p class="greeting">Hi <strong>${data.name}</strong>,</p>
    <p>Use the verification code below to continue resetting your MPIN.</p>
  </div>
  <div class="otp-box" onclick="if(navigator.clipboard){navigator.clipboard.writeText('${data.otp}')}">
    <p class="otp-code">${data.otp?.split('').join(' ')}</p>
  </div>
  <p class="validity">${svgClock} This verification code is valid for <strong>${data.validityMinutes || 5} minutes</strong>.</p>
  <div class="btn-container">
    <a href="${data.actionUrl || '#'}" class="btn">Verify Code &rarr;</a>
  </div>
  <table class="security-notice" width="100%" cellpadding="0" cellspacing="0" border="0">
    <tr>
      <td class="security-icon" width="24" valign="top">${svgSecurityLock}</td>
      <td class="security-text" valign="top">Never share this verification code with anyone.<br/>If you didn't request this, please ignore this email.</td>
    </tr>
  </table>
`);

// 5. MPIN Reset Successful
export const getMpinResetSuccessfulTemplate = (data: TemplateData) => getBaseTemplate(`
  <div class="title-area">
    <div class="main-icon-container">
      ${svgMpinResetSparkleBadge}
    </div>
    <h1 class="title"><span class="green">MPIN</span> Reset Successful</h1>
    <div class="divider">
      <span class="line"></span><span class="icon">&#9889;</span><span class="line"></span>
    </div>
  </div>
  <div class="body-text">
    <p class="greeting">Hi <strong>${data.name}</strong>,</p>
    <p>Your MPIN has been reset successfully.</p>
    <p>You can now use your new MPIN to access your account securely.</p>
    <p>If you didn't perform this action,<br/>please contact our support team immediately.</p>
  </div>
  <div class="btn-container">
    <a href="${data.actionUrl || '#'}" class="btn">Contact Support &rarr;</a>
  </div>
  <table class="security-notice" width="100%" cellpadding="0" cellspacing="0" border="0">
    <tr>
      <td class="security-icon" width="24" valign="top">${svgSecurityLock}</td>
      <td class="security-text" valign="top">For your security, do not share your MPIN with anyone.<br/>If you didn't reset your MPIN, contact us immediately.</td>
    </tr>
  </table>
`);

// 6. MPIN Updated
export const getMpinUpdatedTemplate = (data: TemplateData) => getBaseTemplate(`
  <div class="title-area">
    <div class="main-icon-container">
      ${svgMpinResetSparkleBadge}
    </div>
    <h1 class="title"><span class="green">MPIN</span> Updated</h1>
    <div class="divider">
      <span class="line"></span><span class="icon">&#9889;</span><span class="line"></span>
    </div>
  </div>
  <div class="body-text">
    <p class="greeting">Hi <strong>${data.name}</strong>,</p>
    <p>Your MPIN has been updated successfully.</p>
    <p>If you made this change, no further action is required.</p>
    <p>If you did not update your MPIN, please contact our support team immediately to secure your account.</p>
  </div>
  <div class="btn-container">
    <a href="${data.actionUrl || '#'}" class="btn">Contact Support &rarr;</a>
  </div>
  <table class="security-notice" width="100%" cellpadding="0" cellspacing="0" border="0">
    <tr>
      <td class="security-icon" width="24" valign="top">${svgSecurityLock}</td>
      <td class="security-text" valign="top">For your security, do not share your MPIN with anyone.<br/>If you didn't make this change, contact us immediately.</td>
    </tr>
  </table>
`);

// 7. Password Reset Successful (Figma 2)
export const getPasswordResetSuccessfulTemplate = (data: TemplateData) => getBaseTemplate(`
  <div class="title-area">
    <div class="main-icon-container">
      ${svgPasswordResetSuccessfulSparkleBadge}
    </div>
    <h1 class="title"><span class="green">Password</span> Reset Successful</h1>
    <div class="divider">
      <span class="line"></span><span class="icon">&#9889;</span><span class="line"></span>
    </div>
  </div>
  <div class="body-text">
    <p class="greeting">Hi <strong>${data.name}</strong>,</p>
    <p>Your password has been reset successfully.</p>
    <p>You can now use your new password to sign in and access your account.</p>
    <p>If you didn't perform this action,<br/>please contact our support team immediately.</p>
  </div>
  <div class="btn-container">
    <a href="${data.actionUrl || '#'}" class="btn">Login Now &rarr;</a>
  </div>
  <table class="security-notice" width="100%" cellpadding="0" cellspacing="0" border="0">
    <tr>
      <td class="security-icon" width="24" valign="top">${svgSecurityShield}</td>
      <td class="security-text" valign="top">For your security, do not share your password with anyone.<br/>If you didn't reset your password, contact us immediately.</td>
    </tr>
  </table>
`);

// 8. Follow Up Update (Figma 4)
export const getFollowUpUpdateTemplate = (data: any) => getBaseTemplate(`
  <div class="title-area">
    <div class="main-icon-container">
      ${svgCalendarClockSparkleBadge}
    </div>
    <h1 class="title"><span class="green">Follow Up</span> Update</h1>
    <div class="divider">
      <span class="line"></span><span class="icon">&#9889;</span><span class="line"></span>
    </div>
  </div>
  <div class="body-text">
    <p class="greeting">Hello <strong>${data.name || 'User'}</strong>,</p>
    <p>This is a brief follow-up regarding our recent interaction.</p>
    <p>We have a <strong>CALL</strong> scheduled for <strong>${data.scheduledDate || '25 Jul 2026'}</strong> at <strong>${data.scheduledTime || '04:00 pm'}</strong>.</p>
  </div>
  <div style="background-color: #f8faf6; border: 1px solid #e1f2d5; border-radius: 12px; padding: 20px; margin: 25px 0; text-align: left;">
    <div style="display: flex; align-items: center; margin-bottom: 12px;">
      <img src="https://img.icons8.com/ios/24/559f1d/calendar--v1.png" width="22" height="22" style="margin-right: 12px;" />
      <div>
        <span style="font-weight: 800; color: #559f1d; font-size: 13px; display: block;">Action:</span>
        <span style="font-size: 13px; color: #333;">${data.actionTitle || 'Schedule Demo'}</span>
      </div>
    </div>
    <div style="border-top: 1px solid #e9f4e2; margin: 10px 0;"></div>
    <div style="display: flex; align-items: center; margin-bottom: 12px;">
      <img src="https://img.icons8.com/ios/24/559f1d/speech-bubble.png" width="22" height="22" style="margin-right: 12px;" />
      <div>
        <span style="font-weight: 800; color: #559f1d; font-size: 13px; display: block;">Notes:</span>
        <span style="font-size: 13px; color: #333;">${data.notes || 'sss'}</span>
      </div>
    </div>
    <div style="border-top: 1px solid #e9f4e2; margin: 10px 0;"></div>
    <div style="display: flex; align-items: center;">
      <img src="https://img.icons8.com/ios/24/559f1d/bell.png" width="22" height="22" style="margin-right: 12px;" />
      <div>
        <span style="font-weight: 800; color: #559f1d; font-size: 13px; display: block;">Reminder:</span>
        <span style="font-size: 13px; color: #333;">${data.reminder || 'Please join the call on time.'}</span>
      </div>
    </div>
  </div>
  <div class="body-text">
    <p>Please let us know if you have any questions or need further clarification.</p>
  </div>
  <div class="btn-container">
    <a href="${data.actionUrl || '#'}" class="btn">View Follow-Up &rarr;</a>
  </div>
`);

// 9. EV CRM Password Reset (Figma 5)
export const getEvCrmPasswordResetTemplate = (data: TemplateData) => getBaseTemplate(`
  <div class="title-area">
    <div class="main-icon-container">
      ${svgEvCrmLockSparkleBadge}
    </div>
    <h1 class="title"><span class="green">EV CRM</span> Password Reset</h1>
    <div class="divider">
      <span class="line"></span><span class="icon">&#9889;</span><span class="line"></span>
    </div>
  </div>
  <div class="body-text">
    <p class="greeting">Hello <strong>${data.name}</strong>,</p>
    <p>We received a request to reset the password for your account associated with this email address.</p>
    <p>Please use the following 6-digit One-Time Password (OTP) to complete the verification process.</p>
    <p>This OTP is valid for <strong>${data.validityMinutes || 10} minutes</strong>:</p>
  </div>
  <div class="otp-box" onclick="if(navigator.clipboard){navigator.clipboard.writeText('${data.otp}')}">
    <p class="otp-code">${data.otp?.split('').join(' ')}</p>
    <p style="margin: 8px 0 0 0; font-size: 12px; color: #666; font-weight: 600;">Expires in ${data.validityMinutes || 10} minutes</p>
  </div>
  <div style="background-color: #f4fbeb; border-radius: 10px; padding: 16px 20px; margin: 25px 0; text-align: left; display: flex; align-items: center; gap: 14px;">
    <img src="https://img.icons8.com/ios/30/559f1d/error.png" width="26" height="26" style="flex-shrink: 0;" />
    <span style="font-size: 13px; color: #333; line-height: 1.5;">If you did not initiate this request, please ignore this email or contact support if you have security concerns.</span>
  </div>
`);

// 10. Tax Invoice Email Template
export const getInvoiceEmailTemplate = (data: InvoiceData) => `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Invoice - Jakhar's Power Point</title>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap');
    body { margin: 0; padding: 0; font-family: 'Inter', Arial, sans-serif; background-color: #f4f4f4; color: #000000 !important; }
    .invoice-container { max-width: 900px; margin: 30px auto; background-color: #ffffff !important; box-shadow: 0 10px 30px rgba(0,0,0,0.1); border-radius: 6px; overflow: hidden; position: relative; }
    .inv-top-bar { background-color: #659C25; height: 20px; width: 100%; }
    .inv-header { padding: 25px 35px 15px 35px; display: table; width: 100%; box-sizing: border-box; }
    .inv-logo-cell { display: table-cell; vertical-align: middle; width: 50%; }
    .inv-logo-cell img { max-height: 70px; }
    .inv-title-cell { display: table-cell; vertical-align: middle; text-align: right; width: 50%; }
    .inv-title-cell h1 { margin: 0; color: #659C25; font-size: 38px; font-weight: 800; letter-spacing: 1px; line-height: 1; }
    .inv-title-cell p { margin: 6px 0 0 0; font-size: 13px; color: #000000; font-weight: 700; }
    .header-divider { border-bottom: 2px solid #659C25; margin: 0 35px 20px 35px; }
    .card-grid { display: table; width: 100%; box-sizing: border-box; padding: 0 35px; margin-bottom: 18px; }
    .card-col { display: table-cell; width: 50%; vertical-align: top; }
    .card-col:first-child { padding-right: 10px; }
    .card-col:last-child { padding-left: 10px; }
    .inv-card { border: 1px solid #999999; border-radius: 8px; padding: 16px 18px; box-sizing: border-box; min-height: 240px; }
    .card-head { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
    .icon-badge { border: 1.5px solid #659C25; border-radius: 50%; width: 32px; height: 32px; display: inline-flex; justify-content: center; align-items: center; flex-shrink: 0; }
    .icon-badge img { width: 18px; height: 18px; }
    .card-title { font-size: 15px; font-weight: 700; color: #000000; letter-spacing: 0.5px; margin: 0; }
    .card-divider { border-bottom: 0.5px solid rgba(0, 0, 0, 0.2); margin-bottom: 12px; }
    .info-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    .info-table td { padding: 4px 0; vertical-align: middle; }
    .info-table td.lbl { font-weight: 600; color: #000000; width: 130px; }
    .info-table td.sep { width: 12px; text-align: center; font-weight: 600; color: #000000; }
    .info-table td.val { color: #000000; font-weight: 400; text-align: left; }
    .items-wrapper { padding: 0 35px; margin-top: 20px; margin-bottom: 20px; }
    .items-table { width: 100%; border-collapse: collapse; font-size: 11.5px; border: 1px solid #999999; }
    .items-table th { background-color: #659C25; color: #ffffff; font-weight: 700; padding: 12px 6px; text-align: center; border-right: 1px solid #ffffff; font-size: 11.5px; }
    .items-table th:last-child { border-right: none; }
    .items-table td { padding: 12px 6px; text-align: center; border-right: 1px solid #999999; border-bottom: 1px solid #999999; color: #000000; font-weight: 500; font-size: 11.5px; }
    .items-table td:last-child { border-right: none; }
    .bottom-grid { display: table; width: 100%; padding: 0 35px 20px 35px; box-sizing: border-box; }
    .bottom-col { display: table-cell; width: 50%; vertical-align: top; }
    .bottom-col:first-child { padding-right: 15px; }
    .bottom-col:last-child { padding-left: 15px; }
    .sec-h3 { font-size: 15px; font-weight: 700; color: #000000; margin: 0 0 14px 0; letter-spacing: 0.5px; }
    .contact-item-inv { margin-bottom: 14px; font-size: 12.5px; color: #000000; display: flex; align-items: center; }
    .contact-item-inv .icon-badge { margin-right: 12px; width: 32px; height: 32px; }
    .contact-item-inv strong { font-weight: 700; font-size: 12.5px; color: #000000; }
    .contact-item-inv span { font-weight: 400; color: #000000; font-size: 12.5px; }
    .totals-table { width: 100%; border-collapse: collapse; font-size: 12.5px; font-weight: 600; }
    .totals-table td { padding: 5px 0; text-align: right; }
    .totals-table td:first-child { text-align: left; color: #000000; }
    .totals-table .grand-row td { color: #659C25; font-size: 15px; font-weight: 800; padding-top: 10px; border-top: 1px dashed #999999; }
    .footer-bar { background-color: #659C25; color: #ffffff; text-align: center; padding: 12px 18px; font-size: 12.5px; font-weight: 600; }
  </style>
</head>
<body>
  <div class="invoice-container">
    <div class="inv-top-bar"></div>
    <div class="inv-header">
      <div class="inv-logo-cell">
        <img src="https://jakharspowerpoint.com/images/logo.png" alt="Jakhar's Power Point" />
      </div>
      <div class="inv-title-cell">
        <h1>INVOICE</h1>
        <p>GSTIN - ${data.company?.gstin || '08AAHCJ4532A1ZX'}</p>
      </div>
    </div>
    <div class="header-divider"></div>
    <div class="card-grid">
      <div class="card-col">
        <div class="inv-card">
          <div class="card-head">
            <div class="icon-badge"><img src="https://img.icons8.com/ios/24/559f1d/document.png" /></div>
            <h3 class="card-title">INVOICE DETAILS</h3>
          </div>
          <div class="card-divider"></div>
          <table class="info-table">
            <tr><td class="lbl">Invoice No.</td><td class="sep">:</td><td class="val">${data.invoiceNumber || data.invoiceNo || 'N/A'}</td></tr>
            <tr><td class="lbl">Invoice Date</td><td class="sep">:</td><td class="val">${data.invoiceDate || 'N/A'}</td></tr>
            <tr><td class="lbl">Invoice Time</td><td class="sep">:</td><td class="val">${data.invoiceTime || 'N/A'}</td></tr>
            <tr><td class="lbl">Invoice Type</td><td class="sep">:</td><td class="val">${data.invoiceType || 'Tax Invoice'}</td></tr>
            <tr><td class="lbl">Transaction ID</td><td class="sep">:</td><td class="val">${data.transactionId || 'N/A'}</td></tr>
            <tr><td class="lbl">Payment Method</td><td class="sep">:</td><td class="val">${data.paymentMethod || 'Wallet'}</td></tr>
          </table>
        </div>
      </div>
      <div class="card-col">
        <div class="inv-card">
          <div class="card-head">
            <div class="icon-badge"><img src="https://img.icons8.com/ios/24/559f1d/user.png" /></div>
            <h3 class="card-title">BILLED TO</h3>
          </div>
          <div class="card-divider"></div>
          <table class="info-table">
            <tr><td class="lbl">Customer Name</td><td class="sep">:</td><td class="val">${data.customer?.name || data.billedTo?.name || 'N/A'}</td></tr>
            <tr><td class="lbl">Customer ID</td><td class="sep">:</td><td class="val">${data.customer?.id || data.billedTo?.id || 'N/A'}</td></tr>
            <tr><td class="lbl">Mobile Number</td><td class="sep">:</td><td class="val">${data.customer?.phone || data.billedTo?.contactNo || 'N/A'}</td></tr>
            <tr><td class="lbl">Email Address</td><td class="sep">:</td><td class="val">${data.customer?.email || data.billedTo?.email || 'N/A'}</td></tr>
            <tr><td class="lbl">GSTIN</td><td class="sep">:</td><td class="val">${data.customer?.gstin || data.billedTo?.gstin || 'N/A'}</td></tr>
            <tr><td class="lbl">Billing Address</td><td class="sep">:</td><td class="val">${data.customer?.address || data.billedTo?.address || 'N/A'}</td></tr>
          </table>
        </div>
      </div>
    </div>
    <div class="card-grid">
      <div class="card-col">
        <div class="inv-card">
          <div class="card-head">
            <div class="icon-badge"><img src="https://img.icons8.com/ios/24/559f1d/company.png" /></div>
            <h3 class="card-title">BILLED BY</h3>
          </div>
          <div class="card-divider"></div>
          <table class="info-table">
            <tr><td class="lbl">Company Name</td><td class="sep">:</td><td class="val">${data.company?.name || "JAKHAR'S POWER POINT"}</td></tr>
            <tr><td class="lbl">GSTIN</td><td class="sep">:</td><td class="val">${data.company?.gstin || '08AAHCJ4532A1ZX'}</td></tr>
            <tr><td class="lbl">Email Address</td><td class="sep">:</td><td class="val">${data.company?.email || 'support@jakharspowerpoint.com'}</td></tr>
            <tr><td class="lbl">Mobile Number</td><td class="sep">:</td><td class="val">${data.company?.phone || '+91 9216075705'}</td></tr>
          </table>
        </div>
      </div>
      <div class="card-col">
        <div class="inv-card">
          <div class="card-head">
            <div class="icon-badge"><img src="https://img.icons8.com/ios/24/559f1d/marker.png" /></div>
            <h3 class="card-title">STATION INFO</h3>
          </div>
          <div class="card-divider"></div>
          <table class="info-table">
            <tr><td class="lbl">Station Name</td><td class="sep">:</td><td class="val">${data.station?.name || 'N/A'}</td></tr>
            <tr><td class="lbl">Station ID</td><td class="sep">:</td><td class="val">${data.station?.id || 'N/A'}</td></tr>
            <tr><td class="lbl">Connector Type</td><td class="sep">:</td><td class="val">${data.station?.connectorType || 'CCS2'}</td></tr>
            <tr><td class="lbl">Power Rating</td><td class="sep">:</td><td class="val">${data.station?.powerRating || '60 kW DC'}</td></tr>
          </table>
        </div>
      </div>
    </div>
    <div class="items-wrapper">
      <table class="items-table">
        <thead>
          <tr>
            <th>Description</th>
            <th>HSN Code</th>
            <th>Price Per Unit (₹)</th>
            <th>Unit Consumed (KWH)</th>
            <th>Charged On (Date & Time)</th>
            <th>Duration (HH:MM:SS)</th>
            <th>Amount (₹)</th>
          </tr>
        </thead>
        <tbody>
          ${(data.items || []).map((item: any) => `
            <tr>
              <td>${item.description}</td>
              <td>${item.hsnCode || '998729'}</td>
              <td>₹ ${item.rate ? item.rate.toFixed(2) : '0.00'}</td>
              <td>${item.quantity ? item.quantity.toFixed(3) : '0.000'}</td>
              <td>${item.chargedOn || data.invoiceDate}</td>
              <td>${item.duration || '00:00:00'}</td>
              <td>₹ ${item.amount ? item.amount.toFixed(2) : '0.00'}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
    <div class="bottom-grid">
      <div class="bottom-col">
        <h3 class="sec-h3">CONTACT DETAILS</h3>
        <div class="contact-item-inv">
          <div class="icon-badge"><img src="https://img.icons8.com/ios/24/559f1d/domain.png" /></div>
          <div><strong>Website</strong><br/><span>www.jakharspowerpoint.com</span></div>
        </div>
        <div class="contact-item-inv">
          <div class="icon-badge"><img src="https://img.icons8.com/ios/24/559f1d/new-post.png" /></div>
          <div><strong>Email</strong><br/><span>support@jakharspowerpoint.com</span></div>
        </div>
        <div class="contact-item-inv">
          <div class="icon-badge"><img src="https://img.icons8.com/ios/24/559f1d/phone.png" /></div>
          <div><strong>Support Number</strong><br/><span>+91 9216075705</span></div>
        </div>
      </div>
      <div class="bottom-col">
        <h3 class="sec-h3">PAYMENT SUMMARY</h3>
        <table class="totals-table">
          <tr><td>Total</td><td>₹ ${data.subtotal ? data.subtotal.toFixed(2) : '0.00'}</td></tr>
          <tr><td>Charge Spot</td><td>₹ 0.00</td></tr>
          <tr><td>CGST (9%)</td><td>₹ ${(data.cgst || (data.tax ? data.tax / 2 : 0)).toFixed(2)}</td></tr>
          <tr><td>SGST (9%)</td><td>₹ ${(data.sgst || (data.tax ? data.tax / 2 : 0)).toFixed(2)}</td></tr>
          <tr class="grand-row"><td>Grand Total</td><td>₹ ${data.totalAmount ? data.totalAmount.toFixed(2) : '0.00'}</td></tr>
        </table>
      </div>
    </div>
    <div class="footer-bar">
      &copy; 2026 Jakhar's Power Point. All Rights Reserved.
    </div>
  </div>
</body>
</html>
`;
