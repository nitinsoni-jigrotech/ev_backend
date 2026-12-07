import { sendEmailCustom } from './packages/core/src/util/email/sendEmail.js';
import { 
  getWelcomeEmailTemplate,
  getOtpVerificationTemplate,
  getMpinResetSuccessfulTemplate,
  getMpinUpdatedTemplate,
  getMpinResetVerificationTemplate,
  getInvoiceEmailTemplate
} from './packages/core/src/util/email/emailTemplates.js';

async function run() {
  const email = 'nitin.soni@jigrotech.com';
  
  console.log(`Starting to send 6 test emails to ${email}...`);

  const mockUser = {
    name: 'Nitin Soni',
    otp: '123456',
    validityMinutes: 10,
    actionUrl: 'https://www.jakharspowerpoint.com'
  };

  const mockInvoiceData = {
    invoiceNo: 'JP/INV/2025/00085',
    invoiceDate: '14/05/2025 20:23:06',
    billedTo: {
      name: 'Mohit Bairwa',
      email: 'mohitbairwa@gmail.com',
      contactNo: '+91 87660 50469',
      gstin: '08AAHCJ4532A1ZX'
    },
    billedBy: {
      name: "JAKHAR'S POWER POINT",
      gstin: '08AAHCJ4532A1ZX',
      address: '3/5 A, Indra Nagar Yojna, Kudi, Bhagtasni, Jodhpur, Rajasthan - 342005'
    },
    stationInfo: {
      name: 'RJ (DELHI) HOTEL QUALITY INDIA',
      chargeSpot: 'RJ3298'
    },
    chargeDetails: {
      description: 'Service Charge',
      hsnCode: '998729',
      pricePerUnit: '21.00',
      unitConsumed: '41.060',
      chargedOn: '14/05/2025 20:00:05',
      duration: '00:36:37',
      amount: '862.06'
    },
    totals: {
      total: '862.06',
      discount: '0.00',
      cashback: '0.00',
      cgstPercent: '9',
      cgstAmount: '77.59',
      sgstPercent: '9',
      sgstAmount: '77.59',
      grandTotal: '1,017.22'
    }
  };

  try {
    // 1. Welcome
    console.log('Sending Welcome email...');
    const welcomeHtml = getWelcomeEmailTemplate(mockUser);
    await sendEmailCustom(email, '[Test] Welcome to Jakhar\'s Power Point!', welcomeHtml);
    
    // 2. OTP Verification
    console.log('Sending OTP Verification email...');
    const otpHtml = getOtpVerificationTemplate(mockUser);
    await sendEmailCustom(email, '[Test] OTP Verification', otpHtml);
    
    // 3. MPIN Reset Successful
    console.log('Sending MPIN Reset Successful email...');
    const mpinResetHtml = getMpinResetSuccessfulTemplate(mockUser);
    await sendEmailCustom(email, '[Test] MPIN Reset Successful', mpinResetHtml);

    // 4. MPIN Updated
    console.log('Sending MPIN Updated email...');
    const mpinUpdatedHtml = getMpinUpdatedTemplate(mockUser);
    await sendEmailCustom(email, '[Test] MPIN Updated', mpinUpdatedHtml);

    // 5. MPIN Reset Verification
    console.log('Sending MPIN Reset Verification email...');
    const mpinVerifyHtml = getMpinResetVerificationTemplate({ ...mockUser, validityMinutes: 5 });
    await sendEmailCustom(email, '[Test] MPIN Reset Verification Code', mpinVerifyHtml);

    // 6. Invoice
    console.log('Sending Invoice Report email...');
    const invoiceHtml = getInvoiceEmailTemplate(mockInvoiceData);
    await sendEmailCustom(email, '[Test] Invoice: JP/INV/2025/00085', invoiceHtml);

    console.log('\\n✅ All 6 test emails sent successfully to ' + email);
  } catch (err) {
    console.error('\\n❌ Error sending emails:', err);
  }
}

run();
