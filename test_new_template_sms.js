const apiKey = 'bgCYla0ODYbKZnpf';
const senderId = 'JIGTEC';
const templateId = '1777178592416379918';
const number = '8094061721';
const otp = '987654';

// Message exact from user: "Dear customer, Your jakhars power point App login OTP is: {#var#}  This OTP is valid for 5 minutes. Do not share it with anyone JIGROTECH SOLUTIONS"
const message = `Dear customer, Your jakhars power point App login OTP is: ${otp}  This OTP is valid for 5 minutes. Do not share it with anyone JIGROTECH SOLUTIONS`;

const params = new URLSearchParams({
  apikey: apiKey,
  senderid: senderId,
  templateid: templateId,
  number: number,
  message: message,
});

const url = `https://smsfortius.org/V2/apikey.php?${params.toString()}`;

console.log('Testing SMS dispatch with new template...');
console.log('URL:', url);

fetch(url)
  .then(r => r.text())
  .then(text => {
    console.log('Response:', text);
  })
  .catch(err => console.error('Error:', err));
