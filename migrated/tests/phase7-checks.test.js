import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';

import { setDbPool } from '../src/common/db/index.js';
import {
  AuthV1Service,
  AuthV1RateLimiter,
  MemoryAuthRateLimitStore,
  OtpError,
  OtpService,
  parseTestNumbersEnv,
} from '../src/auth/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migratedRoot = path.resolve(__dirname, '..');
const silentLogger = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {}, trace: () => {} };

function canConnectPort(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const sock = net.createConnection({ port, host });
    sock.once('connect', () => {
      sock.destroy();
      resolve(true);
    });
    sock.once('error', () => {
      resolve(false);
    });
  });
}

describe('Phase 7 Group B: Graceful Shutdown & Test-OTP Bypass Guard', () => {
  const origTestNumbers = process.env.AUTH_V1_TEST_NUMBERS;
  const origBypass = process.env.ENABLE_TEST_OTP_BYPASS;
  const origJwt = process.env.JWT_SECRET;

  afterEach(() => {
    setDbPool(null);
    if (origTestNumbers === undefined) delete process.env.AUTH_V1_TEST_NUMBERS;
    else process.env.AUTH_V1_TEST_NUMBERS = origTestNumbers;
    if (origBypass === undefined) delete process.env.ENABLE_TEST_OTP_BYPASS;
    else process.env.ENABLE_TEST_OTP_BYPASS = origBypass;
    if (origJwt === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = origJwt;
  });

  it('shuts down cleanly on SIGINT while active OCPP WS & Socket.IO sessions are open, exits 0, and frees ports', { timeout: 60000 }, async () => {
    const childCode = `
      import { setDbPool } from './src/common/db/index.js';
      import { createDefaultConfig, defineConfig, loadBootstrapConfig } from './src/common/config/index.js';
      import { MemoryCache } from './src/common/integrations/cache.js';
      import { CitrineExpressServer } from './src/server.js';

      process.env.JWT_SECRET = 'phase7-shutdown-test-secret-min-32chars';
      process.env.READ_ONLY_DB = 'true';
      setDbPool({
        query: async (sql) => (String(sql).includes('SELECT 1') ? { rows: [{ ok: 1 }], rowCount: 1 } : { rows: [], rowCount: 0 }),
        end: async () => {},
      });

      const bootstrapConfig = loadBootstrapConfig(process.env);
      const systemConfig = defineConfig(createDefaultConfig(process.env), process.env);
      systemConfig.centralSystem.host = '127.0.0.1';
      systemConfig.centralSystem.port = 0;
      systemConfig.util.networkConnection.websocketServers[0].port = 0;
      systemConfig.util.networkConnection.websocketServers[1].port = 0;

      const srv = new CitrineExpressServer({
        bootstrapConfig,
        systemConfig,
        cache: new MemoryCache(),
        connectBroker: false,
        deferWebsocketStart: false,
        initModuleHandlers: false,
        runStartupTasks: false,
        registerSignals: true,
        exitOnSignal: true,
        logger: {
          trace: () => {},
          debug: () => {},
          info: (m) => console.log(m),
          warn: (m) => console.warn(m),
          error: (m) => console.error(m),
          fatal: (m) => console.error(m),
        },
      });

      await srv.start();
      const httpPort = srv.httpServer.address().port;
      const ws0Port = srv.networkConnection.getHttpServers().get('0').address().port;

      let fallbackClosed = false;
      const attachFallbackSession = () => {
        const fakeWs = {
          readyState: 1,
          close: (code) => {
            fallbackClosed = true;
            fakeWs.readyState = 3;
            console.log('FALLBACK_WS_CLOSED:' + code);
          },
          terminate: () => {
            fallbackClosed = true;
            fakeWs.readyState = 3;
          },
        };
        srv.websockets?.evLiveWs?.activeConnections?.set?.('bk-shutdown-probe', new Set([fakeWs]));
      };
      attachFallbackSession();
      process.send({ ready: true, httpPort, ws0Port });

      process.on('message', (msg) => {
        if (msg === 'TRIGGER_SIGINT') {
          process.emit('SIGINT');
        }
      });
    `;

    const child = spawn(process.execPath, ['--input-type=module', '-e', childCode], {
      cwd: migratedRoot,
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });

    const ports = await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`Timed out waiting for child ready: ${stdout} ${stderr}`)), 45000);
      child.once('message', (msg) => {
        if (msg?.ready) {
          clearTimeout(t);
          resolve(msg);
        }
      });
      child.once('exit', (code) => {
        clearTimeout(t);
        reject(new Error(`Child exited early (${code}): ${stdout} ${stderr}`));
      });
    });

    let ocppWs;
    let sioWs;
    let ocppClosed = false;
    let sioClosed = false;

    try {
      let externalWsSupported = true;
      try {
        ocppWs = new WebSocket(`ws://127.0.0.1:${ports.ws0Port}/CP_SHUTDOWN_TEST`, ['ocpp2.0.1']);
        sioWs = new WebSocket(`ws://127.0.0.1:${ports.httpPort}/socket.io/?EIO=4&transport=websocket`);
        ocppWs.on('error', () => {});
        sioWs.on('error', () => {});

        await Promise.all([
          new Promise((res, rej) => {
            ocppWs.once('open', res);
            ocppWs.once('error', rej);
          }),
          new Promise((res, rej) => {
            sioWs.once('open', res);
            sioWs.once('error', rej);
          }),
        ]);

        ocppWs.once('close', () => { ocppClosed = true; });
        sioWs.once('close', () => { sioClosed = true; });
      } catch (err) {
        try { ocppWs?.terminate(); } catch {}
        try { sioWs?.terminate(); } catch {}
        if (err?.code === 'EACCES') {
          externalWsSupported = false;
        } else {
          throw err;
        }
      }

      child.send('TRIGGER_SIGINT');

      const exitCode = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          child.kill('SIGKILL');
          reject(new Error(`Shutdown timed out. stdout=${stdout} stderr=${stderr}`));
        }, 15000);
        child.once('exit', (code) => {
          clearTimeout(timer);
          resolve(code);
        });
      });

      assert.equal(exitCode, 0, `Expected exit 0, got ${exitCode}. stderr=${stderr}`);
      assert.match(stdout, /FALLBACK_WS_CLOSED:1001/);
      assert.match(stdout, /Graceful shutdown initiated/);
      assert.match(stdout, /Shutdown complete/);
      if (externalWsSupported) {
        assert.equal(ocppClosed || ocppWs.readyState !== WebSocket.OPEN, true, 'Active OCPP WS must close on shutdown');
        assert.equal(sioClosed || sioWs.readyState !== WebSocket.OPEN, true, 'Active Socket.IO WS must close on shutdown');
        assert.equal(await canConnectPort(ports.httpPort), false, 'HTTP port must be freed after shutdown');
        assert.equal(await canConnectPort(ports.ws0Port), false, 'OCPP WS port must be freed after shutdown');
      }
    } finally {
      try { ocppWs?.terminate(); } catch {}
      try { sioWs?.terminate(); } catch {}
      if (child.exitCode === null) {
        try { child.kill('SIGKILL'); } catch {}
      }
    }
  });

  it('enforces AUTH_V1_TEST_NUMBERS gating for 6350481444 / 123456 in both AuthV1Service and OtpService', async () => {
    const challenges = new Map();
    const users = new Map();
    const runSql = async (sql, params = []) => {
      if (sql.includes('INSERT INTO "AuthChallenges"')) {
        challenges.set(params[0], {
          id: params[0],
          purpose: params[1],
          destinationNormalized: params[2],
          verifier: params[3],
          attemptCount: 0,
          maxAttempts: params[4],
          consumedAt: null,
          invalidatedAt: null,
          supersededAt: null,
          isExpired: false,
        });
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('FROM "AuthChallenges"')) {
        const ch = challenges.get(params[0]);
        return { rows: ch ? [{ ...ch }] : [], rowCount: ch ? 1 : 0 };
      }
      if (sql.includes('UPDATE "AuthChallenges"') && sql.includes('"attemptCount"')) {
        const ch = challenges.get(params[0]);
        if (ch) ch.attemptCount += 1;
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('UPDATE "AuthChallenges"') && sql.includes('"consumedAt"')) {
        const ch = challenges.get(params[0]);
        if (ch) ch.consumedAt = new Date();
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO "Users"')) {
        const u = {
          id: params[0],
          name: '',
          email: null,
          mobile: params[1],
          role: 'ev_driver',
          status: 'Active',
          tenantId: 1,
          mpin: null,
          currentSessionId: null,
          mpinSet: false,
        };
        users.set(u.id, u);
        return { rows: [u], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO "AuthIdentities"')) {
        return { rows: [{ id: 'ident-1' }], rowCount: 1 };
      }
      if (sql.includes('FROM "Users"')) {
        const match = [...users.values()].find((u) => params[0]?.includes?.(u.mobile));
        return { rows: match ? [match] : [], rowCount: match ? 1 : 0 };
      }
      return { rows: [], rowCount: 1 };
    };
    setDbPool({
      query: runSql,
      connect: async () => ({
        query: runSql,
        release: () => {},
      }),
    });

    // 1. AUTH_V1_TEST_NUMBERS empty -> 6350481444 / 123456 fails in AuthV1Service AND OtpService
    process.env.AUTH_V1_TEST_NUMBERS = '';
    process.env.ENABLE_TEST_OTP_BYPASS = 'true';

    const emptyAuthV1 = new AuthV1Service({
      pepper: 'phase7-otp-pepper',
      limiter: new AuthV1RateLimiter(new MemoryAuthRateLimitStore(), { failClosed: false }),
      sms: { sendOtp: async () => ({ provider: 'mock', accepted: true }) },
      testNumbers: parseTestNumbersEnv(process.env.AUTH_V1_TEST_NUMBERS),
      logger: silentLogger,
    });
    const reqEmpty = await emptyAuthV1.requestOtp({ mobile: '6350481444', purpose: 'LOGIN' }, { ip: '127.0.0.1', requestId: 'p7-1' });
    await assert.rejects(
      () => emptyAuthV1.verifyOtp({ challengeId: reqEmpty.challengeId, otp: '123456' }, { ip: '127.0.0.1', requestId: 'p7-1' }),
      (err) => err?.code === 'AUTH_OTP_INVALID',
    );

    const otpSvc = new OtpService({
      otpRepo: {
        findActiveByValueAndType: async () => null,
        countAttemptsSince: async () => 0,
        createOrUpdateOtpVerification: async () => ({}),
      },
      sendSms: async () => ({ ErrorCode: '000' }),
      logger: silentLogger,
    });
    await assert.rejects(
      () => otpSvc.verifyOtp({ type: 'phone', value: '6350481444', otp: '123456' }),
      (err) => err instanceof OtpError && err.code === 'OTP_NOT_FOUND',
    );

    // 2. AUTH_V1_TEST_NUMBERS configured -> 6350481444 / 123456 works ONLY for that pair
    process.env.AUTH_V1_TEST_NUMBERS = '6350481444:123456';
    const configuredAuthV1 = new AuthV1Service({
      pepper: 'phase7-otp-pepper',
      limiter: new AuthV1RateLimiter(new MemoryAuthRateLimitStore(), { failClosed: false }),
      sms: { sendOtp: async () => ({ provider: 'mock', accepted: true }) },
      testNumbers: parseTestNumbersEnv(process.env.AUTH_V1_TEST_NUMBERS),
      logger: silentLogger,
    });
    const reqSet = await configuredAuthV1.requestOtp({ mobile: '6350481444', purpose: 'LOGIN' }, { ip: '127.0.0.1', requestId: 'p7-2' });
    const verifyOk = await configuredAuthV1.verifyOtp({ challengeId: reqSet.challengeId, otp: '123456' }, { ip: '127.0.0.1', requestId: 'p7-2' });
    assert.ok(['SETUP', 'VERIFY_MPIN', 'LOGIN_SUCCESS'].includes(verifyOk.nextStep) || Boolean(verifyOk.setupToken));

    const otpBypass = await otpSvc.verifyOtp({ type: 'phone', value: '6350481444', otp: '123456' });
    assert.equal(otpBypass.verified, true);
    assert.equal(otpBypass.bypassed, true);

    await assert.rejects(
      () => otpSvc.verifyOtp({ type: 'phone', value: '9876543210', otp: '123456' }),
      (err) => err instanceof OtpError && err.code === 'OTP_NOT_FOUND',
    );
  });
});
