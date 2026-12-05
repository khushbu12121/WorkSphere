process.env.NODE_ENV = "test";
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/worksphere_test";
process.env.REDIS_URL = process.env.TEST_REDIS_URL ?? "redis://localhost:6379/1"; // isolated from dev data
process.env.QUEUE_INLINE = "true";
process.env.CHAOS_ENABLED = "true";
process.env.STORAGE_LOCAL_DIR = process.env.STORAGE_LOCAL_DIR ?? "/tmp/worksphere-test-storage";
