const fs = require('fs');
const path = require('path');

const evApiFile = path.join(__dirname, 'packages/core/src/modules/Jakhar/src/module/EvAppDataApi.ts');
const authPluginFile = path.join(__dirname, 'packages/core/src/util/authorization/ApiAuthPlugin.ts');
const dataApiFile = path.join(__dirname, 'packages/core/src/modules/Jakhar/src/module/DataApi.ts');

// 1. Update EvAppDataApi.ts (login and googleLogin/appleLogin)
if (fs.existsSync(evApiFile)) {
  let content = fs.readFileSync(evApiFile, 'utf8');

  // Replace `if ((user as any).status === 'Suspended') {`
  content = content.replace(
    /if \(\(user as any\)\.status === 'Suspended'\) \{[\s\S]*?throw err;\s*\}/g,
    `if ((user as any).status === 'Suspended' || (user as any).status === 'Deactivated' || (user as any).status === 'Inactive') {
      const err: any = new Error('Your account is deactivated please connect with support team');
      err.statusCode = 403;
      throw err;
    }`
  );

  // Replace `if (user.status === 'Suspended') {`
  content = content.replace(
    /if \(user\.status === 'Suspended'\) \{[\s\S]*?throw err;\s*\}/g,
    `if (user.status === 'Suspended' || user.status === 'Deactivated' || user.status === 'Inactive') {
      const err: any = new Error('Your account is deactivated please connect with support team');
      err.statusCode = 403;
      throw err;
    }`
  );

  fs.writeFileSync(evApiFile, content, 'utf8');
  console.log('Updated EvAppDataApi.ts successfully.');
} else {
  console.log('EvAppDataApi.ts not found.');
}

// 2. Update ApiAuthPlugin.ts
if (fs.existsSync(authPluginFile)) {
  let content = fs.readFileSync(authPluginFile, 'utf8');

  content = content.replace(
    /if \(dbUser\.status === 'Suspended' \|\| dbUser\.status === 'Inactive'\) \{[\s\S]*?message:\s*['"`]status deactive please connect support team['"`][\s\S]*?\}/g,
    `if (dbUser.status === 'Suspended' || dbUser.status === 'Inactive' || dbUser.status === 'Deactivated') {
          return reply.code(403).send({
            error: 'Forbidden',
            message: 'Your account is deactivated please connect with support team'
          });
        }`
  );

  fs.writeFileSync(authPluginFile, content, 'utf8');
  console.log('Updated ApiAuthPlugin.ts successfully.');
} else {
  console.log('ApiAuthPlugin.ts not found.');
}

// 3. Optional: Clear FCM Token in DataApi.ts upon Deactivation
if (fs.existsSync(dataApiFile)) {
  let content = fs.readFileSync(dataApiFile, 'utf8');
  
  // Around line 986 where deactivate happens: `user.status = 'Deactivated';`
  if (content.includes("user.status = 'Deactivated';") && !content.includes("user.fcmToken = null;")) {
    content = content.replace(
      /user\.status = 'Deactivated';/g,
      "user.status = 'Deactivated';\n      user.fcmToken = null as any; // Clear push token for immediate logout behavior"
    );
    fs.writeFileSync(dataApiFile, content, 'utf8');
    console.log('Updated DataApi.ts to clear fcmToken.');
  } else {
    console.log('DataApi.ts modification not needed or already done.');
  }
}

