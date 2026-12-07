const fs = require('fs');
const path = require('path');

const filesToProcess = [
    'packages/core/src/modules/Jakhar/src/module/EvAppDataApi.ts',
    'packages/core/src/modules/Jakhar/src/module/EvAppNotificationApi.ts'
];

for (const relPath of filesToProcess) {
    const filePath = path.resolve(process.cwd(), relPath);
    if (!fs.existsSync(filePath)) continue;
    
    let content = fs.readFileSync(filePath, 'utf-8');

    // 1. Ensure GlobalResponse is imported
    if (!content.includes('import { GlobalResponse }')) {
        content = content.replace(
            "import { GlobalValidator }",
            "import { GlobalValidator } from '../../../../util/GlobalValidator.js';\nimport { GlobalResponse } from '../util/GlobalResponse.js';"
        );
        if (!content.includes('import { GlobalResponse }')) {
            content = content.replace(
                "import { HttpError }",
                "import { GlobalResponse } from '../util/GlobalResponse.js';\n\nexport class HttpError"
            );
        }
    }

    // 2. Add `reply: FastifyReply` to endpoint method signatures
    // Match endpoints with destructured params, we just use regex to insert reply before `)` if not present.
    // Ensure we don't add it twice
    content = content.replace(/(request:\s*FastifyRequest(?:<[^>]+>)?)\s*\)/g, (match, p1) => {
        return `${p1}, reply: FastifyReply)`;
    });

    // 3. Replace throw new HttpError(msg, code) with return reply.code(code).send(GlobalResponse.error(msg, code))
    const throwRegex = /throw\s+new\s+HttpError\s*\(\s*(.+?)\s*,\s*(\d+)\s*\)\s*;/g;
    let matchCount = 0;
    content = content.replace(throwRegex, (match, msg, code) => {
        matchCount++;
        return `return reply.code(${code}).send(GlobalResponse.error(${msg}, ${code}));`;
    });

    // 4. Handle default code (500) if HttpError only has 1 argument
    const throwRegex1Arg = /throw\s+new\s+HttpError\s*\(\s*(.+?)\s*\)\s*;/g;
    content = content.replace(throwRegex1Arg, (match, msg) => {
        matchCount++;
        return `return reply.code(500).send(GlobalResponse.error(${msg}, 500));`;
    });

    // 5. Some APIs might still be using "return { message: ... }" instead of GlobalResponse.success (Notification API maybe?)
    const regexMessageFirst = /return\s+{\s*message\s*:\s*('[^']+'|"[^"]+"|`[^`]+`)\s*,?\s*([^}]*)\s*};/g;
    content = content.replace(regexMessageFirst, (match, msg, rest) => {
        matchCount++;
        const dataPart = rest.trim() ? `, { ${rest} }` : '';
        return `return GlobalResponse.success(${msg}${dataPart});`;
    });

    fs.writeFileSync(filePath, content, 'utf-8');
    console.log(`Updated ${path.basename(filePath)}: replaced ${matchCount} HttpError/success returns.`);
}
