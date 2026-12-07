const fs = require('fs');
let code = fs.readFileSync('packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts', 'utf8');
const target = `  @AsDataEndpoint('users/:id/sessions' as unknown as Namespace, HttpMethod.Get)
  async getUserSessions(request: FastifyRequest): Promise<Booking[]> {
    const { id } = request.params as any;
    return await Booking.findAll({ where: { userId: id }, order: [['createdAt', 'DESC']] });
  }`;

const aliases = `

  // --- Aliases for Frontend Compatibility ---

  @AsDataEndpoint('superadmin/users' as unknown as Namespace, HttpMethod.Get)
  async getSuperadminUsers(request: FastifyRequest): Promise<any[]> {
    return this.getUsers(request);
  }

  @AsDataEndpoint('superadmin/users/ev' as unknown as Namespace, HttpMethod.Get)
  async getSuperadminUsersEv(request: FastifyRequest): Promise<any[]> {
    return this.getUsers(request);
  }

  @AsDataEndpoint('superadmin/users' as unknown as Namespace, HttpMethod.Post)
  async createSuperadminUser(request: FastifyRequest): Promise<any> {
    return this.createUser(request);
  }

  @AsDataEndpoint('superadmin/users/:id' as unknown as Namespace, HttpMethod.Put)
  async updateSuperadminUser(request: FastifyRequest<{ Params: { id: string }, Body: any }>): Promise<any> {
    return this.updateUser(request);
  }

  @AsDataEndpoint('superadmin/users/ev/register' as unknown as Namespace, HttpMethod.Post)
  async registerSuperadminUserEv(request: FastifyRequest): Promise<any> {
    return this.createUser(request);
  }

  @AsDataEndpoint('superadmin/users/ev/:id/deactivate' as unknown as Namespace, HttpMethod.Post)
  async deactivateSuperadminUserEv(request: FastifyRequest): Promise<any> {
    return this.blockUser(request);
  }

  @AsDataEndpoint('superadmin/users/ev/:id' as unknown as Namespace, HttpMethod.Delete)
  async deleteSuperadminUserEv(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {
    return this.deleteUser(request);
  }
`;

if (code.includes(target)) {
  code = code.replace(target, target + aliases);
  fs.writeFileSync('packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts', code);
  console.log('Aliases added.');
} else {
  console.log('Target not found.');
}
