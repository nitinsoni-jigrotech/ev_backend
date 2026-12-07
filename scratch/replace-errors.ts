import fs from 'fs';
import path from 'path';

const filePath = path.resolve(process.cwd(), 'packages/core/src/modules/Jakhar/src/module/EvAppDataApi.ts');
let content = fs.readFileSync(filePath, 'utf-8');

// Regex to match the pattern:
// const err: any = new Error('...');
// err.statusCode = 404;
// throw err;

// We need a regex that handles multiline spacing
// const err: any = new Error\( (.*?) \); [\s]* err\.statusCode = (\d+); [\s]* throw err;

const regex = /const\s+err\s*:\s*any\s*=\s*new\s+Error\s*\(\s*([\s\S]*?)\s*\)\s*;\s*err\.statusCode\s*=\s*(\d+)\s*;\s*throw\s+err\s*;/g;

let matchCount = 0;
const newContent = content.replace(regex, (match, errorMsg, statusCode) => {
    matchCount++;
    return `throw new HttpError(${errorMsg.trim()}, ${statusCode});`;
});

fs.writeFileSync(filePath, newContent, 'utf-8');
console.log(`Replaced ${matchCount} generic errors with HttpError.`);
