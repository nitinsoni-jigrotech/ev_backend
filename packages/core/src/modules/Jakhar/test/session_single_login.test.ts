import { describe, it, expect, vi, beforeEach } from 'vitest';
import jwt from 'jsonwebtoken';
import { OIDCAuthProvider, JWT_SECRET } from '../../../util/authorization/provider/OIDCAuthProvider.js';
import { User } from '../../../dal/layers/sequelize/model/User.js';

// Mock User model for single login test
vi.mock('../../../dal/layers/sequelize/model/User.js', () => ({
  User: {
    findByPk: vi.fn(),
  },
}));

describe('🔒 Single-Device Login Enforcement Tests', () => {
  const userId = 'user-test-single-login-123';
  const provider = new OIDCAuthProvider({} as any);

  beforeEach(() => {
    vi.clearAllMocks();
    OIDCAuthProvider.clearSessionCache(userId);
  });

  it('should allow authentication when device session matches currentSessionId in DB', async () => {
    const session1 = 'session-uuid-device-1';
    
    // DB user has currentSessionId = session1
    vi.mocked(User.findByPk).mockResolvedValue({
      id: userId,
      currentSessionId: session1,
    } as any);

    const tokenDevice1 = jwt.sign(
      { sub: userId, role: 'EV_USER', sessionId: session1 },
      JWT_SECRET,
      { expiresIn: '1h' }
    );

    const authResult = await provider.authenticateToken(tokenDevice1);

    expect(authResult.isAuthenticated).toBe(true);
    expect(authResult.user?.id).toBe(userId);
  });

  it('should REJECT Device 1 session immediately when Device 2 logs in (updating currentSessionId)', async () => {
    const sessionDevice1 = 'session-uuid-device-1';
    const sessionDevice2 = 'session-uuid-device-2';

    // 1. Device 1 logs in first
    const tokenDevice1 = jwt.sign(
      { sub: userId, role: 'EV_USER', sessionId: sessionDevice1 },
      JWT_SECRET,
      { expiresIn: '1h' }
    );

    // Initial DB state: Device 1 is active
    vi.mocked(User.findByPk).mockResolvedValue({
      id: userId,
      currentSessionId: sessionDevice1,
    } as any);

    // Device 1 passes auth
    const firstCheck = await provider.authenticateToken(tokenDevice1);
    expect(firstCheck.isAuthenticated).toBe(true);

    // 2. Device 2 logs in -> DB updates currentSessionId to sessionDevice2 and clears cache
    vi.mocked(User.findByPk).mockResolvedValue({
      id: userId,
      currentSessionId: sessionDevice2,
    } as any);
    OIDCAuthProvider.clearSessionCache(userId);

    // 3. Device 1 attempts an API call with purana tokenDevice1
    const secondCheck = await provider.authenticateToken(tokenDevice1);

    // 4. Verification: Device 1 MUST be rejected with Session Expired error
    expect(secondCheck.isAuthenticated).toBe(false);
    expect(secondCheck.error).toContain('Session Expired. You have logged in on another device.');

    // 5. Device 2 token should be valid
    const tokenDevice2 = jwt.sign(
      { sub: userId, role: 'EV_USER', sessionId: sessionDevice2 },
      JWT_SECRET,
      { expiresIn: '1h' }
    );
    const device2Check = await provider.authenticateToken(tokenDevice2);
    expect(device2Check.isAuthenticated).toBe(true);
  });
});
