import fs from 'fs';
import path from 'path';
import os from 'os';
import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

/**
 * Find available Chrome or Edge browser executable on Windows/Linux/macOS
 */
function findBrowserExecutable(): string | null {
  const candidates: string[] = [
    // Windows Chrome
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
    // Windows Edge
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Microsoft\\Edge\\Application\\msedge.exe'),
    // Linux / Mac
    '/usr/bin/google-chrome',
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  ];

  for (const p of candidates) {
    if (p && fs.existsSync(p)) {
      return p;
    }
  }
  return null;
}

/**
 * Generate PDF buffer from single HTML template using headless Chrome/Edge.
 * Guarantees that preview and PDF are 100% pixel-perfect and visually identical.
 */
export async function generateInvoicePdf(htmlContent: string): Promise<Buffer> {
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
      tmpHtmlFile
    ];

    try {
      await execFileAsync(browserPath, args, { timeout: 15000 });
    } catch (headErr) {
      // Fallback for older Chrome versions without --headless=new
      const legacyArgs = [
        '--headless',
        '--disable-gpu',
        '--no-pdf-header-footer',
        `--print-to-pdf=${tmpPdfFile}`,
        tmpHtmlFile
      ];
      await execFileAsync(browserPath, legacyArgs, { timeout: 15000 });
    }

    if (!fs.existsSync(tmpPdfFile)) {
      throw new Error('Headless browser did not produce the expected PDF file.');
    }

    const pdfBuffer = await fs.promises.readFile(tmpPdfFile);
    return pdfBuffer;
  } finally {
    // Cleanup temp files
    try {
      if (fs.existsSync(tmpHtmlFile)) await fs.promises.unlink(tmpHtmlFile);
      if (fs.existsSync(tmpPdfFile)) await fs.promises.unlink(tmpPdfFile);
    } catch (_) {
      // ignore cleanup errors
    }
  }
}
