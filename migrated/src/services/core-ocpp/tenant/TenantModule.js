import { AbstractModule } from '../base.js';
import { EventGroup } from '../../../common/config/constants.js';
import { RepositoryStore } from '../../../common/models/index.js';

export class TenantModule extends AbstractModule {
  constructor(
    config,
    cache,
    sender,
    handler,
    logger = console,
    ocppValidator = null,
    repositories = null,
  ) {
    super(
      config,
      cache,
      handler,
      sender,
      EventGroup.Tenant,
      logger,
      ocppValidator,
    );
    const store = repositories || new RepositoryStore(this._logger);
    this._requests = config.modules?.tenant?.requests ?? [];
    this._responses = config.modules?.tenant?.responses ?? [];
    this._tenantRepository = store.tenantRepository;
  }

  get tenantRepository() {
    return this._tenantRepository;
  }
}
