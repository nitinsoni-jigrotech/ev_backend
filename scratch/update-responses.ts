import fs from 'fs';
import path from 'path';

const filePath = path.resolve(process.cwd(), 'packages/core/src/modules/Jakhar/src/module/EvAppDataApi.ts');
let content = fs.readFileSync(filePath, 'utf-8');

// Ensure GlobalResponse is imported
if (!content.includes("import { GlobalResponse }")) {
  content = content.replace(
    "import { GlobalValidator }",
    "import { GlobalValidator } from '../../../../util/GlobalValidator.js';\nimport { GlobalResponse } from '../util/GlobalResponse.js';"
  );
  if (!content.includes("import { GlobalResponse }")) {
    content = content.replace(
      "import { HttpError }",
      "import { GlobalResponse } from '../util/GlobalResponse.js';\n\nexport class HttpError"
    );
  }
}

// Common patterns to replace:
// Pattern 1: return { message: 'Some text', ...data };
// Pattern 2: return { status: true, success: true, message: '...', ...data };

let matchCount = 0;

// This regex matches "return { message: '...', ... }"
const regexMessageFirst = /return\s+{\s*message\s*:\s*('[^']+'|"[^"]+"|`[^`]+`)\s*,?\s*([^}]*)\s*};/g;
content = content.replace(regexMessageFirst, (match, msg, rest) => {
    matchCount++;
    const dataPart = rest.trim() ? `, { ${rest} }` : '';
    return `return GlobalResponse.success(${msg}${dataPart});`;
});

// This regex matches "return { status: true, success: true, message: '...', ... }"
const regexStatusSuccess = /return\s+{\s*status\s*:\s*true\s*,\s*success\s*:\s*true\s*,\s*(?:alreadyVerified\s*:\s*true\s*,\s*)?(?:isVerified\s*:\s*true\s*,\s*)?(?:verified\s*:\s*true\s*,\s*)?message\s*:\s*('[^']+'|"[^"]+"|`[^`]+`)\s*,?\s*([^}]*)\s*};/g;
content = content.replace(regexStatusSuccess, (match, msg, rest) => {
    matchCount++;
    const dataPart = rest.trim() ? `, { ${rest} }` : '';
    return `return GlobalResponse.success(${msg}${dataPart});`;
});

// Write it back
fs.writeFileSync(filePath, content, 'utf-8');
console.log(`Replaced ${matchCount} return statements with GlobalResponse.success.`);
