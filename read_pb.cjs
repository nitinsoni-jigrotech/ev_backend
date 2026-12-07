const fs = require('fs');
const pbPath = 'C:/Users/hp/.gemini/antigravity/conversations/20e108b3-bfd1-475e-a2cf-8ba7b41e4600.pb';
const buffer = fs.readFileSync(pbPath);

// Extract ASCII sequences of length > 20
let currentStr = '';
const strings = [];
for (let i = 0; i < buffer.length; i++) {
    const char = buffer[i];
    if (char >= 32 && char <= 126) {
        currentStr += String.fromCharCode(char);
    } else {
        if (currentStr.length > 20) {
            strings.push(currentStr);
        }
        currentStr = '';
    }
}
if (currentStr.length > 20) {
    strings.push(currentStr);
}

console.log(`Found ${strings.length} ASCII strings.`);

// Find strings containing "STEP 2" or "RBAC" or "login"
for (const str of strings) {
    if (str.includes('STEP 2') || str.includes('Step 2') || str.includes('RBAC') || str.includes('Login')) {
        console.log("MATCH:", str.slice(0, 300));
    }
}
