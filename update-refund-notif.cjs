const fs = require('fs');
const filePath = 'packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts';
let code = fs.readFileSync(filePath, 'utf8');

const regex = /\/\/ Create in-app notification for the EV User[\s\S]*?console\.error\('Failed to create notification for refund', e\);\n\s*\}/;

const newBlock = `// Create in-app notification for the EV User
      try {
        const crypto = require('crypto');
        const msg = \`Your bank refund of ?\${amt.toFixed(2)} has been processed successfully. It will reflect in your bank account in 5-7 working days.\`;
        if (EvNotification) {
          await EvNotification.create({
            id: crypto.randomUUID ? crypto.randomUUID() : \`EV-NOTIF-\${Date.now()}\`,
            userId: user.id,
            type: 'wallet_update',
            title: 'Bank Refund Processed',
            message: msg,
            isRead: false
          });
        }
        
        // Send Push Notification to mobile device
        if (user.fcmToken) {
          try {
            await sendPushNotification(user.id, {
              title: 'Bank Refund Processed \u2705',
              body: msg,
              data: { route: '/wallet' }
            });
          } catch (pnErr) {
            console.error('Failed to send push notification for refund:', pnErr);
          }
        }
      } catch (e) {
        console.error('Failed to create notification for refund', e);
      }`;

if (regex.test(code)) {
  code = code.replace(regex, newBlock);
  fs.writeFileSync(filePath, code);
  console.log("Notification updated successfully!");
} else {
  console.log("Could not find the block to replace.");
}
