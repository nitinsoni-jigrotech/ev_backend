import fs from 'node:fs/promises';
import path from 'node:path';
import { S3Client, PutObjectCommand, GetObjectCommand, CreateBucketCommand, HeadBucketCommand } from '@aws-sdk/client-s3';
import { Storage } from '@google-cloud/storage';
import { emitDomainLog } from '../utils/logger.js';

export class LocalStorage {
  constructor(defaultFilePath = 'data', configFileName = 'config.json', configDir) {
    this.defaultFilePath = defaultFilePath;
    this.configFileName = configFileName;
    this.configDir = configDir;
  }

  async saveFile(fileName, content, filePath) {
    const dir = filePath ? path.resolve(filePath) : path.resolve(this.defaultFilePath);
    await fs.mkdir(dir, { recursive: true });
    const fullPath = path.join(dir, fileName);
    await fs.writeFile(fullPath, content);
    return fullPath;
  }

  async getFile(id) {
    const fullPath = path.isAbsolute(id) ? id : path.resolve(this.defaultFilePath, id);
    try {
      return await fs.readFile(fullPath);
    } catch (err) {
      if (err && err.code === 'ENOENT') return undefined;
      throw err;
    }
  }

  async deleteFile(id, options = undefined) {
    const fullPath = path.isAbsolute(id) ? id : path.resolve(this.defaultFilePath, id);
    await fs.rm(fullPath, options || { force: true }).catch(() => {});
  }

  async exists(id) {
    const fullPath = path.isAbsolute(id) ? id : path.resolve(this.defaultFilePath, id);
    try {
      await fs.access(fullPath);
      return true;
    } catch {
      return false;
    }
  }
}

export class S3Storage {
  constructor(config) {
    this.bucket = config.defaultBucketName || 'jakhar-ev-bucket';
    this.logger = config.logger;
    this.client = new S3Client({
      region: config.region || 'us-east-1',
      endpoint: config.endpoint,
      forcePathStyle: config.s3ForcePathStyle ?? true,
      credentials:
        config.accessKeyId && config.secretAccessKey
          ? { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey }
          : undefined,
    });
  }

  async _ensureBucket() {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch {
      await this.client.send(new CreateBucketCommand({ Bucket: this.bucket })).catch(() => {});
    }
  }

  async saveFile(fileName, content, filePath) {
    const t0 = Date.now();
    await this._ensureBucket();
    const key = filePath ? `${filePath.replace(/\/$/, '')}/${fileName}` : fileName;
    try {
      await this.client.send(
        new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: content }),
      );
      emitDomainLog(this.logger, 'integrations', 'info', `[Storage:S3] Saved key=${key} bucket=${this.bucket} latency=${Date.now() - t0}ms`);
      return key;
    } catch (err) {
      emitDomainLog(this.logger, 'integrations', 'error', `[Storage:S3] Save failed key=${key} latency=${Date.now() - t0}ms: ${err?.message || err}`, { error: err });
      throw err;
    }
  }

  async getFile(id) {
    const t0 = Date.now();
    try {
      const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: id }));
      const chunks = [];
      for await (const chunk of res.Body) chunks.push(chunk);
      emitDomainLog(this.logger, 'integrations', 'info', `[Storage:S3] Read key=${id} latency=${Date.now() - t0}ms`);
      return Buffer.concat(chunks);
    } catch (err) {
      emitDomainLog(this.logger, 'integrations', 'error', `[Storage:S3] Read failed key=${id} latency=${Date.now() - t0}ms: ${err?.message || err}`, { error: err });
      throw err;
    }
  }

  async deleteFile(_id, _options) {}

  async exists(_id) {
    return false;
  }
}

export class GcpCloudStorage {
  constructor(config) {
    this.bucketName = config.defaultBucketName || 'jakhar-ev-bucket';
    this.logger = config.logger;
    this.storage = new Storage({
      projectId: config.projectId,
      credentials: config.credentials,
    });
  }

  async saveFile(fileName, content, filePath) {
    const t0 = Date.now();
    const bucket = this.storage.bucket(this.bucketName);
    const key = filePath ? `${filePath.replace(/\/$/, '')}/${fileName}` : fileName;
    try {
      await bucket.file(key).save(content);
      emitDomainLog(this.logger, 'integrations', 'info', `[Storage:GCS] Saved key=${key} bucket=${this.bucketName} latency=${Date.now() - t0}ms`);
      return key;
    } catch (err) {
      emitDomainLog(this.logger, 'integrations', 'error', `[Storage:GCS] Save failed key=${key} latency=${Date.now() - t0}ms: ${err?.message || err}`, { error: err });
      throw err;
    }
  }

  async getFile(id) {
    const t0 = Date.now();
    try {
      const [data] = await this.storage.bucket(this.bucketName).file(id).download();
      emitDomainLog(this.logger, 'integrations', 'info', `[Storage:GCS] Read key=${id} latency=${Date.now() - t0}ms`);
      return data;
    } catch (err) {
      emitDomainLog(this.logger, 'integrations', 'error', `[Storage:GCS] Read failed key=${id} latency=${Date.now() - t0}ms: ${err?.message || err}`, { error: err });
      throw err;
    }
  }

  async deleteFile(_id, _options) {}

  async exists(_id) {
    return false;
  }
}
