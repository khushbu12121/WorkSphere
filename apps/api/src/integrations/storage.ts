import fs from "node:fs/promises";
import { createReadStream } from "node:fs";
import path from "node:path";
import type { Readable } from "node:stream";
import { CreateBucketCommand, DeleteObjectCommand, GetObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { env } from "../config/env";

/**
 * Object storage adapter: local disk (default) or any S3-compatible store (MinIO in docker-compose).
 * Object keys are always prefixed by orgId → tenant-partitioned storage.
 */
export interface Storage {
  put(key: string, data: Buffer, mime: string): Promise<void>;
  get(key: string): Promise<Readable>;
  remove(key: string): Promise<void>;
}

class LocalStorage implements Storage {
  constructor(private root: string) {}
  private p(key: string) {
    const full = path.resolve(this.root, "objects", key);
    if (!full.startsWith(path.resolve(this.root, "objects"))) throw new Error("invalid key");
    return full;
  }
  async put(key: string, data: Buffer) {
    await fs.mkdir(path.dirname(this.p(key)), { recursive: true });
    await fs.writeFile(this.p(key), data);
  }
  async get(key: string) { return createReadStream(this.p(key)); }
  async remove(key: string) { await fs.rm(this.p(key), { force: true }); }
}

/** Any S3-compatible store (MinIO locally, AWS S3 / R2 / Spaces in production). */
class S3Storage implements Storage {
  private client = new S3Client({
    endpoint: `${env.S3_USE_SSL ? "https" : "http"}://${env.S3_ENDPOINT}:${env.S3_PORT}`,
    region: "us-east-1",
    forcePathStyle: true,
    credentials: { accessKeyId: env.S3_ACCESS_KEY, secretAccessKey: env.S3_SECRET_KEY },
  });
  private ready: Promise<void> | null = null;
  private ensure() {
    this.ready ??= this.client.send(new HeadBucketCommand({ Bucket: env.S3_BUCKET }))
      .then(() => undefined)
      .catch(async () => { await this.client.send(new CreateBucketCommand({ Bucket: env.S3_BUCKET })); })
      .catch((e) => { this.ready = null; throw e; });
    return this.ready;
  }
  async put(key: string, data: Buffer, mime: string) {
    await this.ensure();
    await this.client.send(new PutObjectCommand({ Bucket: env.S3_BUCKET, Key: key, Body: data, ContentType: mime }));
  }
  async get(key: string) {
    await this.ensure();
    const r = await this.client.send(new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
    return r.Body as Readable;
  }
  async remove(key: string) {
    await this.ensure();
    await this.client.send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
  }
}

export const storage: Storage = env.STORAGE_DRIVER === "s3" ? new S3Storage() : new LocalStorage(env.STORAGE_LOCAL_DIR);
