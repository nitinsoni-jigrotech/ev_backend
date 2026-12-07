import { getMessaging } from 'firebase-admin/messaging';
import { isInitialized } from './firebase.js';
import { User } from '../../dal/layers/sequelize/model/User.js';

export interface PushMessagePayload {
  title?: string;
  text?: string;
  body?: string;
  data?: Record<string, string>;
  apns?: any;
  android?: any;
}

export const sendPushNotification = async (receiverId: string, msg: PushMessagePayload): Promise<void> => {
  try {
    const user = await User.findByPk(receiverId);
    if (!user) return;

    const userAny = user as any;
    if (userAny.settings && userAny.settings.mobilePushNotification === false) {
      return;
    }

    const token = user.fcmToken;
    if (!token) return;

    const message: any = {
      token: token,
      data: msg.data || {},
    };

    // Only include notification block if title or body is explicitly provided
    if (msg.title || msg.text || msg.body) {
      message.notification = {
        title: msg.title || "New Message",
        body: msg.text || msg.body || "",
      };
    }

    if (msg.apns) {
      message.apns = msg.apns;
    }

    if (msg.android) {
      message.android = msg.android;
    }

    if (isInitialized) {
      await getMessaging().send(message);
      console.log(`Successfully sent push notification to ${receiverId}`);
    } else {
      console.warn("Firebase Admin not initialized. Cannot send push notification.");
    }
  } catch (err: any) {
    console.error("Notification error:", err);

    if (err.code === 'messaging/registration-token-not-registered' || err.errorInfo?.code === 'messaging/registration-token-not-registered') {
      await User.update({ fcmToken: null }, { where: { id: receiverId } });
      console.log(`Removed invalid FCM token for user ${receiverId}`);
    }
  }
};
