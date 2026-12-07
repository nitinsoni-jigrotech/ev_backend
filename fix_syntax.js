const fs = require('fs');
let c = fs.readFileSync('packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts', 'utf8');

c = c.replace(
\        if (EvNotification) {
          await EvNotification.create({
            id: crypto.randomUUID ? crypto.randomUUID() : \\\EV-NOTIF-\\\\\\,
            userId: user.id,
            type: 'wallet_update',
            title: 'Bank Refund Processed',
            message: msg,
            isRead: false
          });
        } catch (pnErr) {\,
\        try {
          if (EvNotification) {
            await EvNotification.create({
              id: crypto.randomUUID ? crypto.randomUUID() : \\\EV-NOTIF-\\\\\\,
              userId: user.id,
              type: 'wallet_update',
              title: 'Bank Refund Processed',
              message: msg,
              isRead: false
            });
          }
        } catch (pnErr) {\
);

fs.writeFileSync('packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts', c);
