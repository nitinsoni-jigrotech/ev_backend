const fs = require('fs');
let code = fs.readFileSync('packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts', 'utf8');
const target =   @AsDataEndpoint('users/:id/sessions' as unknown as Namespace, HttpMethod.Get)
  async getUserSessions(request: FastifyRequest): Promise<Booking[]> {
    const { id } = request.params as any;
    return await Booking.findAll({ where: { userId: id }, order: [['createdAt', 'DESC']] });
  };

const aliases = \n\n  // --- Aliases for Frontend Compatibility ---\n\n  @AsDataEndpoint('superadmin/users' as unknown as Namespace, HttpMethod.Get)\n  async getSuperadminUsers(request: FastifyRequest): Promise<any[]> {\n    return this.getUsers(request);\n  }\n\n  @AsDataEndpoint('superadmin/users/ev' as unknown as Namespace, HttpMethod.Get)\n  async getSuperadminUsersEv(request: FastifyRequest): Promise<any[]> {\n    return this.getUsers(request);\n  }\n\n  @AsDataEndpoint('superadmin/users' as unknown as Namespace, HttpMethod.Post)\n  async createSuperadminUser(request: FastifyRequest): Promise<any> {\n    return this.createUser(request);\n  }\n\n  @AsDataEndpoint('superadmin/users/:id' as unknown as Namespace, HttpMethod.Put)\n  async updateSuperadminUser(request: FastifyRequest<{ Params: { id: string }, Body: any }>): Promise<any> {\n    return this.updateUser(request);\n  }\n\n  @AsDataEndpoint('superadmin/users/ev/register' as unknown as Namespace, HttpMethod.Post)\n  async registerSuperadminUserEv(request: FastifyRequest): Promise<any> {\n    return this.createUser(request);\n  }\n\n  @AsDataEndpoint('superadmin/users/ev/:id/deactivate' as unknown as Namespace, HttpMethod.Post)\n  async deactivateSuperadminUserEv(request: FastifyRequest): Promise<any> {\n    return this.blockUser(request);\n  }\n\n  @AsDataEndpoint('superadmin/users/ev/:id' as unknown as Namespace, HttpMethod.Delete)\n  async deleteSuperadminUserEv(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {\n    return this.deleteUser(request);\n  }\n;

if (code.includes(target)) {
  code = code.replace(target, target + aliases);
  fs.writeFileSync('packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts', code);
  console.log('Aliases added.');
} else {
  console.log('Target not found.');
}
