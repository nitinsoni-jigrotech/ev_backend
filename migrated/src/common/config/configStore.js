import fs from 'node:fs/promises';
import path from 'node:path';

export class LocalConfigStore {
  constructor(defaultFilePath, configFileName, configDir) {
    this.defaultFilePath = defaultFilePath || '.';
    this.configFileName = configFileName || 'config.json';
    this.configDir = configDir;
  }

  getFilePath() {
    return this.configDir
      ? path.resolve(this.configDir, this.configFileName)
      : path.resolve(this.defaultFilePath, this.configFileName);
  }

  async fetchConfig() {
    try {
      const raw = await fs.readFile(this.getFilePath(), 'utf8');
      return JSON.parse(raw);
    } catch (err) {
      if (err && err.code === 'ENOENT') return null;
      throw err;
    }
  }

  async saveConfig(config) {
    const filePath = this.getFilePath();
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, JSON.stringify(config, null, 2), 'utf8');
  }

  async getFile(fileId) {
    const target = path.isAbsolute(fileId) ? fileId : path.resolve(this.defaultFilePath, fileId);
    try {
      return await fs.readFile(target);
    } catch (err) {
      if (err && err.code === 'ENOENT') return undefined;
      throw err;
    }
  }

  async saveFile(fileName, content, filePath) {
    const target = filePath
      ? path.resolve(filePath, fileName)
      : path.resolve(this.defaultFilePath, fileName);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content);
    return target;
  }

  async exists(filePath) {
    try {
      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }
}

let activeConfigStore = null;

export const ConfigStoreFactory = {
  setConfigStore(store) {
    activeConfigStore = store;
  },
  getInstance() {
    if (!activeConfigStore) {
      activeConfigStore = new LocalConfigStore('.', 'config.json');
    }
    return activeConfigStore;
  },
};
