import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

function findBrowserExecutable() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Microsoft\\Edge\\Application\\msedge.exe'),
    '/usr/bin/google-chrome',
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];

  for (const p of candidates) {
    if (p && fs.existsSync(p)) {
      return p;
    }
  }
  return null;
}

export async function generateInvoicePdf(htmlContent) {
  const browserPath = findBrowserExecutable();
  if (!browserPath) {
    throw new Error('No Chrome or Edge browser executable found on system for headless PDF rendering.');
  }

  const tmpDir = os.tmpdir();
  const randomSuffix = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const tmpHtmlFile = path.join(tmpDir, `invoice-${randomSuffix}.html`);
  const tmpPdfFile = path.join(tmpDir, `invoice-${randomSuffix}.pdf`);

  try {
    await fs.promises.writeFile(tmpHtmlFile, htmlContent, 'utf-8');
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--no-pdf-header-footer',
      '--disable-extensions',
      `--print-to-pdf=${tmpPdfFile}`,
      tmpHtmlFile,
    ];

    try {
      await execFileAsync(browserPath, args, { timeout: 15000 });
    } catch {
      const legacyArgs = [
        '--headless',
        '--disable-gpu',
        '--no-pdf-header-footer',
        `--print-to-pdf=${tmpPdfFile}`,
        tmpHtmlFile,
      ];
      await execFileAsync(browserPath, legacyArgs, { timeout: 15000 });
    }

    if (!fs.existsSync(tmpPdfFile)) {
      throw new Error('Headless browser did not produce the expected PDF file.');
    }
    return await fs.promises.readFile(tmpPdfFile);
  } finally {
    try {
      if (fs.existsSync(tmpHtmlFile)) await fs.promises.unlink(tmpHtmlFile);
      if (fs.existsSync(tmpPdfFile)) await fs.promises.unlink(tmpPdfFile);
    } catch {
      // ignore cleanup errors
    }
  }
}
