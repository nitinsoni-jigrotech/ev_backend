import { sendSms } from './packages/core/dist/src/util/sms/sendSms.js';

async function testSmsFromCode() {
  const number = '8094061721';
  const otp = '849201';
  const templateId = '1777178592416379918';
  const message = `Dear customer, Your jakhars power point App login OTP is: ${otp}  This OTP is valid for 5 minutes. Do not share it with anyone JIGROTECH SOLUTIONS`;

  console.log(`Sending SMS to ${number}...`);
  console.log(`Template ID: ${templateId}`);
  console.log(`Message Body: "${message}"`);
  console.log('---');

  try {
    const result = await sendSms(number, message, templateId);
    console.log('Result from sendSms helper:', JSON.stringify(result, null, 2));
  } catch (error) {
    console.error('Error sending SMS:', error);
  }
}

testSmsFromCode();
