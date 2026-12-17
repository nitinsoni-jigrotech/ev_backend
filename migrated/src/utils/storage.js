import fs from 'node:fs/promises';
import path from 'node:path';
import { S3Client, PutObjectCommand, GetObjectCommand, CreateBucketCommand, HeadBucketCommand } from '@aws-sdk/client-s3';
import { Storage } from '@google-cloud/storage';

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
    await this._ensureBucket();
    const key = filePath ? `${filePath.replace(/\/$/, '')}/${fileName}` : fileName;
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: content }),
    );
    return key;
  }

  async getFile(id) {
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: id }));
    const chunks = [];
    for await (const chunk of res.Body) chunks.push(chunk);
    return Buffer.concat(chunks);
  }

  async deleteFile(_id, _options) {}

  async exists(_id) {
    return false;
  }
}

export class GcpCloudStorage {
  constructor(config) {
    this.bucketName = config.defaultBucketName || 'jakhar-ev-bucket';
    this.storage = new Storage({
      projectId: config.projectId,
      credentials: config.credentials,
    });
  }

  async saveFile(fileName, content, filePath) {
    const bucket = this.storage.bucket(this.bucketName);
    const key = filePath ? `${filePath.replace(/\/$/, '')}/${fileName}` : fileName;
    await bucket.file(key).save(content);
    return key;
  }

  async getFile(id) {
    const [data] = await this.storage.bucket(this.bucketName).file(id).download();
    return data;
  }

  async deleteFile(_id, _options) {}

  async exists(_id) {
    return false;
  }
}
