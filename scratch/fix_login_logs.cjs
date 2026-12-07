const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, '../packages/core/src/util/authorization/ApiAuthPlugin.ts');
let content = fs.readFileSync(filePath, 'utf8');

// 1. Add log to _issueLoginOrOtp (normal login)
const searchNormalLogin = `            }
          );
        } catch (e) {
          _logger.error('Failed to save LoginSession', e);
        }`;

const replaceNormalLogin = `            }
          );
          await recordActivityLog(userId, 'Logins', 'Login Success', 'Logged in to the dashboard', request, 'ArrowUpRight', 'bg-emerald-50 text-[#1da039]');
        } catch (e) {
          _logger.error('Failed to save LoginSession', e);
        }`;

content = content.replace(searchNormalLogin, replaceNormalLogin);

// 2. Add log to verify-otp (2FA login)
const searchOtpLogin = `          );
      } catch (e) {
        _logger.error('Failed to save LoginSession', e);
      }`;

const replaceOtpLogin = `          );
        await recordActivityLog(user.id, 'Logins', 'Login Success', 'Logged in to the dashboard via 2FA', request, 'ArrowUpRight', 'bg-emerald-50 text-[#1da039]');
      } catch (e) {
        _logger.error('Failed to save LoginSession', e);
      }`;

content = content.replace(searchOtpLogin, replaceOtpLogin);

// 3. Update logout route
const searchLogout = `  fastify.post('/data/auth/logout', async (request: FastifyRequest, reply: FastifyReply) => {
    // In JWT, logout is handled client-side. Return success to invalidate state.
    return reply.send({ status: true, message: 'Logged out successfully' });
  });`;

const replaceLogout = `  fastify.post('/data/auth/logout', async (request: FastifyRequest, reply: FastifyReply) => {
    // In JWT, logout is handled client-side. Return success to invalidate state.
    try {
      const userReq = (request as any).user;
      if (userReq && userReq.id) {
        await recordActivityLog(userReq.id, 'Logins', 'Logout', 'Logged out from dashboard', request, 'LogOut', 'bg-orange-50 text-orange-500');
      }
    } catch (e) {
      _logger.error('Failed to save Logout activity', e);
    }
    return reply.send({ status: true, message: 'Logged out successfully' });
  });`;

content = content.replace(searchLogout, replaceLogout);

fs.writeFileSync(filePath, content, 'utf8');
console.log('Patch successful');
