export class Scheduler {
  constructor(logger) {
    this._logger = logger?.getSubLogger ? logger.getSubLogger({ name: this.constructor.name }) : logger;
    this._registry = new Map();
  }

  schedule(key, task, intervalSeconds) {
    if (this._isAlreadyRegistered(key)) {
      this._logger?.debug?.(`Skipping task registration for ${key} as it is already registered`);
      return;
    }
    this._logger?.debug?.(`Registering scheduled task for ${key}`);
    const timer = setInterval(() => task(), intervalSeconds * 1000);
    timer.unref?.();
    this._register(key, timer);
  }

  unschedule(key) {
    this._logger?.debug?.(`Unregistering scheduled task for ${key}`);
    this._unregister(key);
  }

  stopAll() {
    for (const timer of this._registry.values()) {
      clearInterval(timer);
    }
    this._registry.clear();
  }

  _register(key, timeout) {
    this._registry.set(key, timeout);
  }

  _unregister(key) {
    clearInterval(this._registry.get(key));
    this._registry.delete(key);
  }

  _isAlreadyRegistered(key) {
    return this._registry.has(key);
  }
}
