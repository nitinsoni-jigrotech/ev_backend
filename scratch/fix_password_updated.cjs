const fs = require('fs');
const path = require('path');

// 1. Update AdminDataApi.ts
const adminApiFile = path.join(__dirname, '../packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts');
let adminContent = fs.readFileSync(adminApiFile, 'utf8');

const adminSearch = `        lastLogin: lastLogin,
        activeSessions: activeSessions
      }
    };`;

const adminReplace = `        lastLogin: lastLogin,
        activeSessions: activeSessions,
        passwordUpdatedAt: (user.dataValues as any)?.passwordUpdatedAt || (user as any).passwordUpdatedAt || null
      }
    };`;

adminContent = adminContent.replace(adminSearch, adminReplace);
fs.writeFileSync(adminApiFile, adminContent, 'utf8');

// 2. Update DataApi.ts
const dataApiFile = path.join(__dirname, '../packages/core/src/modules/Jakhar/src/module/DataApi.ts');
let dataContent = fs.readFileSync(dataApiFile, 'utf8');

const dataSearch = `        role: user.role,
        avatar: user.avatar ? this.getFullUrl(request, user.avatar) : ''
      }
    };`;

const dataReplace = `        role: user.role,
        avatar: user.avatar ? this.getFullUrl(request, user.avatar) : '',
        passwordUpdatedAt: (user.dataValues as any)?.passwordUpdatedAt || (user as any).passwordUpdatedAt || null
      }
    };`;

dataContent = dataContent.replace(dataSearch, dataReplace);
fs.writeFileSync(dataApiFile, dataContent, 'utf8');

// 3. Update ApiAuthPlugin.ts (where password is reset/changed)
const authApiFile = path.join(__dirname, '../packages/core/src/util/authorization/ApiAuthPlugin.ts');
let authContent = fs.readFileSync(authApiFile, 'utf8');

const authSearch1 = `      user.password = hashPassword(newPassword);
      user.otp = null as any;
      user.otpExpiresAt = null as any;
      await user.save();`;

const authReplace1 = `      user.password = hashPassword(newPassword);
      user.otp = null as any;
      user.otpExpiresAt = null as any;
      (user as any).passwordUpdatedAt = new Date();
      await user.save();`;

authContent = authContent.replace(authSearch1, authReplace1);

const authSearch2 = `      user.password = hashPassword(newPassword);
      await user.save();`;

const authReplace2 = `      user.password = hashPassword(newPassword);
      (user as any).passwordUpdatedAt = new Date();
      await user.save();`;

authContent = authContent.replace(authSearch2, authReplace2);

// Let's also check if there's another place where password is updated
// e.g. changePassword route
const authSearch3 = `        user.password = hashPassword(newPassword);
        await user.save();`;

const authReplace3 = `        user.password = hashPassword(newPassword);
        (user as any).passwordUpdatedAt = new Date();
        await user.save();`;

authContent = authContent.replace(authSearch3, authReplace3);

fs.writeFileSync(authApiFile, authContent, 'utf8');

console.log("Patch applied successfully");
