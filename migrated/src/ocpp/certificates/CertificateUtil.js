import * as pkijs from 'pkijs';
import { CertificationRequest } from 'pkijs';
import * as asn1js from 'asn1js';
import { fromBER } from 'asn1js';
import jsrsasign from 'jsrsasign';
import { fromBase64, stringToArrayBuffer } from 'pvutils';

const { KJUR, X509, KEYUTIL } = jsrsasign;

export const SignatureAlgorithmEnumType = Object.freeze({
  RSA: 'SHA256withRSA',
  ECDSA: 'SHA256withECDSA',
});

export const CountryNameEnumType = Object.freeze({
  US: 'US',
});

export function getValidityTimeString(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const yy = String(d.getUTCFullYear()).slice(-2);
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mi = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return `${yy}${mm}${dd}${hh}${mi}${ss}Z`;
}

export function createPemBlock(content) {
  return `-----BEGIN CERTIFICATE-----\n${content}\n-----END CERTIFICATE-----\n`;
}

export function parseCertificateChainPem(pem) {
  const certs = [];
  const beginMarker = '-----BEGIN CERTIFICATE-----';
  const endMarker = '-----END CERTIFICATE-----';
  let startIndex = pem.indexOf(beginMarker);
  while (startIndex !== -1) {
    const endIndex = pem.indexOf(endMarker, startIndex + beginMarker.length);
    if (endIndex === -1) break;
    certs.push(pem.substring(startIndex, endIndex + endMarker.length));
    startIndex = pem.indexOf(beginMarker, endIndex + endMarker.length);
  }
  return certs;
}

export function extractCertificateArrayFromEncodedString(pem) {
  try {
    const cmsSignedBuffer = Buffer.from(pem, 'base64');
    const asn1 = asn1js.fromBER(cmsSignedBuffer);
    const cmsContent = new pkijs.ContentInfo({ schema: asn1.result });
    const cmsSigned = new pkijs.SignedData({ schema: cmsContent.content });
    if (cmsSigned.certificates && cmsSigned.certificates.length > 0) {
      return cmsSigned.certificates;
    }
    return [];
  } catch (e) {
    throw new Error(`Failed to extract certificate ${pem} due to ${e}`);
  }
}

export function extractEncodedContentFromCSR(csrPem) {
  return csrPem
    .replace(/-----BEGIN CERTIFICATE REQUEST-----/, '')
    .replace(/-----END CERTIFICATE REQUEST-----/, '')
    .replace(/[\r\n]/g, '');
}

export function parseX509Date(date) {
  if (/^\d{14}Z$/.test(date)) {
    const y = Number(date.slice(0, 4));
    const m = Number(date.slice(4, 6)) - 1;
    const d = Number(date.slice(6, 8));
    const h = Number(date.slice(8, 10));
    const min = Number(date.slice(10, 12));
    const s = Number(date.slice(12, 14));
    return new Date(Date.UTC(y, m, d, h, min, s));
  }
  if (/^\d{12}Z$/.test(date)) {
    const yy = Number(date.slice(0, 2));
    const y = yy >= 50 ? 1900 + yy : 2000 + yy;
    const m = Number(date.slice(2, 4)) - 1;
    const d = Number(date.slice(4, 6));
    const h = Number(date.slice(6, 8));
    const min = Number(date.slice(8, 10));
    const s = Number(date.slice(10, 12));
    return new Date(Date.UTC(y, m, d, h, min, s));
  }
  return null;
}

export function generateCertificate(certificateEntity, logger = console, issuerKeyPem, issuerCertPem) {
  logger.debug?.(`Private key signAlgorithm: ${certificateEntity.signatureAlgorithm}`);
  const keyPair =
    certificateEntity.signatureAlgorithm === SignatureAlgorithmEnumType.RSA
      ? KEYUTIL.generateKeypair('RSA', certificateEntity.keyLength || 2048)
      : KEYUTIL.generateKeypair('EC', 'secp256r1');

  const privateKeyPem = KEYUTIL.getPEM(keyPair.prvKeyObj, 'PKCS8PRV');
  const publicKeyPem = KEYUTIL.getPEM(keyPair.pubKeyObj);

  let issuerCertObj;
  if (issuerCertPem) {
    issuerCertObj = new X509();
    issuerCertObj.readCertPEM(issuerCertPem);
  }

  const now = new Date();
  let subjectNotAfter = certificateEntity.validBefore
    ? new Date(certificateEntity.validBefore)
    : new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);
  const subjectString = `/CN=${certificateEntity.commonName}/O=${certificateEntity.organizationName}/C=${certificateEntity.countryName}`;
  let issuerParam = { str: subjectString };

  if (issuerCertObj) {
    const issuerNotAfter = parseX509Date(issuerCertObj.getNotAfter());
    if (issuerNotAfter && subjectNotAfter.getTime() > issuerNotAfter.getTime()) {
      subjectNotAfter = issuerNotAfter;
    }
    issuerParam = { str: issuerCertObj.getSubjectString() };
  }

  const keyUsages = ['digitalSignature', 'keyCertSign', 'crlSign'];
  if (!certificateEntity.isCA) {
    keyUsages.push('keyEncipherment');
  }
  const basicConstraints = certificateEntity.pathLen
    ? { extname: 'basicConstraints', cA: certificateEntity.isCA, pathLen: certificateEntity.pathLen }
    : { extname: 'basicConstraints', critical: true, cA: certificateEntity.isCA };

  const extensions = [
    basicConstraints,
    { extname: 'keyUsage', critical: true, names: keyUsages },
    { extname: 'subjectKeyIdentifier', kid: publicKeyPem },
  ];
  if (issuerCertObj) {
    extensions.push({
      extname: 'authorityKeyIdentifier',
      kid: issuerCertPem,
      isscert: issuerCertPem,
    });
  }

  const signAlgorithm =
    certificateEntity.signatureAlgorithm === SignatureAlgorithmEnumType.RSA
      ? SignatureAlgorithmEnumType.RSA
      : SignatureAlgorithmEnumType.ECDSA;
  const caKey = issuerKeyPem || privateKeyPem;

  const cert = new KJUR.asn1.x509.Certificate({
    version: 3,
    serial: { int: Date.now() },
    notbefore: getValidityTimeString(now),
    notafter: getValidityTimeString(subjectNotAfter),
    issuer: issuerParam,
    subject: { str: subjectString },
    sbjpubkey: keyPair.pubKeyObj,
    ext: extensions,
    sigalg: signAlgorithm,
    cakey: caKey,
  });

  return [cert.getPEM(), privateKeyPem];
}

export function createSignedCertificateFromCSR(csrPem, issuerCertPem, issuerPrivateKeyPem) {
  const csrObj = KJUR.asn1.csr.CSRUtil.getParam(csrPem);
  const issuerCertObj = new X509();
  issuerCertObj.readCertPEM(issuerCertPem);

  const now = new Date();
  let subjectNotAfter = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);
  const issuerNotAfter = parseX509Date(issuerCertObj.getNotAfter());
  if (issuerNotAfter && subjectNotAfter.getTime() > issuerNotAfter.getTime()) {
    subjectNotAfter = issuerNotAfter;
  }

  const extensions = csrObj.extreq
    ? [...csrObj.extreq]
    : [
        { extname: 'basicConstraints', cA: false },
        { extname: 'keyUsage', critical: true, names: ['digitalSignature', 'keyEncipherment'] },
      ];
  extensions.push({ extname: 'subjectKeyIdentifier', kid: csrObj.sbjpubkey });
  extensions.push({
    extname: 'authorityKeyIdentifier',
    kid: issuerCertPem,
    isscert: issuerCertPem,
  });

  return new KJUR.asn1.x509.Certificate({
    version: 3,
    serial: { int: Date.now() },
    issuer: { str: issuerCertObj.getSubjectString() },
    subject: { str: csrObj.subject.str },
    notbefore: getValidityTimeString(now),
    notafter: getValidityTimeString(subjectNotAfter),
    sbjpubkey: csrObj.sbjpubkey,
    ext: extensions,
    sigalg: csrObj.sigalg,
    cakey: issuerPrivateKeyPem,
  });
}

export async function sendOCSPRequest(ocspRequest, responderURL) {
  const response = await fetch(responderURL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/ocsp-request',
      Accept: 'application/ocsp-response',
    },
    body: ocspRequest.getEncodedHex(),
  });
  if (!response.ok) {
    throw new Error(
      `Failed to fetch OCSP response from ${responderURL}: ${response.status} with error: ${await response.text()}`,
    );
  }
  return response.text();
}

export function parseCSRForVerification(csrPem) {
  const certificateBuffer = stringToArrayBuffer(fromBase64(extractEncodedContentFromCSR(csrPem)));
  const asn1 = fromBER(certificateBuffer);
  if (asn1.offset === -1) {
    throw new Error('Failed to parse CSR: invalid ASN.1 BER encoding');
  }
  return new CertificationRequest({ schema: asn1.result });
}

export function generateCSR(certificate) {
  const keyPair =
    certificate.signatureAlgorithm === SignatureAlgorithmEnumType.RSA
      ? KEYUTIL.generateKeypair('RSA', certificate.keyLength || 2048)
      : KEYUTIL.generateKeypair('EC', 'secp256r1');

  const privateKeyPem = KEYUTIL.getPEM(keyPair.prvKeyObj, 'PKCS8PRV');
  const publicKeyPem = KEYUTIL.getPEM(keyPair.pubKeyObj);

  const basicConstraintParam = certificate.pathLen
    ? { cA: certificate.isCA, pathLen: certificate.pathLen }
    : { cA: certificate.isCA };

  const csr = new KJUR.asn1.csr.CertificationRequest({
    subject: {
      str: `/CN=${certificate.commonName}/O=${certificate.organizationName}/C=${certificate.countryName}`,
    },
    sbjpubkey: publicKeyPem,
    extreq: [
      { extname: 'basicConstraints', array: [basicConstraintParam] },
      {
        extname: 'keyUsage',
        array: [{ names: ['digitalSignature', 'keyEncipherment', 'keyCertSign', 'crlSign'] }],
      },
    ],
    sigalg: certificate.signatureAlgorithm || SignatureAlgorithmEnumType.ECDSA,
    sbjprvkey: privateKeyPem,
  });

  return [csr.getPEM(), privateKeyPem];
}

export function extractCertificateDetails(pemString) {
  try {
    const cert = new X509();
    cert.readCertPEM(pemString);
    const serialNumber = parseInt(cert.getSerialNumberHex(), 16);
    const issuerName = cert.getIssuerString();
    const subj = cert.getSubjectString();
    const organizationName = subj.match(/\/O=([^/]+)/)?.[1] || null;
    const commonName = subj.match(/\/CN=([^/]+)/)?.[1] || null;
    const countryName = subj.match(/\/C=([^/]+)/)?.[1] || null;
    const validBefore = parseX509Date(cert.getNotAfter());
    const signatureAlgorithm = cert.getSignatureAlgorithmField();
    return {
      serialNumber,
      issuerName,
      organizationName,
      commonName,
      countryName,
      validBefore,
      signatureAlgorithm,
    };
  } catch {
    throw new Error('Invalid PEM format or unsupported certificate');
  }
}

export function validatePEMEncodedCSR(csr) {
  if (!csr || !csr.trim()) {
    return { isValid: false, errorMessage: 'CSR cannot be empty' };
  }
  const trimmed = csr.trim();
  const beginHeader = '-----BEGIN CERTIFICATE REQUEST-----';
  const endHeader = '-----END CERTIFICATE REQUEST-----';
  if (!trimmed.includes(beginHeader)) {
    return { isValid: false, errorMessage: 'CSR must contain BEGIN CERTIFICATE REQUEST header' };
  }
  if (!trimmed.includes(endHeader)) {
    return { isValid: false, errorMessage: 'CSR must contain END CERTIFICATE REQUEST header' };
  }
  const beginIndex = trimmed.indexOf(beginHeader) + beginHeader.length;
  const endIndex = trimmed.indexOf(endHeader);
  if (beginIndex >= endIndex) {
    return { isValid: false, errorMessage: 'CSR headers are in wrong order' };
  }
  const content = trimmed.substring(beginIndex, endIndex).trim();
  if (content.replace(/\s/g, '').length === 0) {
    return { isValid: false, errorMessage: 'CSR content is empty' };
  }
  if (!/^[A-Za-z0-9+/=\s]+$/.test(content)) {
    return {
      isValid: false,
      errorMessage: 'CSR content contains invalid characters for base64 encoding',
    };
  }
  return { isValid: true };
}
