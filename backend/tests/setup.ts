import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { assertSafeTestEnvironment } from '../src/lib/db-safety';

const envTestPath = path.resolve(process.cwd(), '.env.test');

if (!fs.existsSync(envTestPath)) {
  throw new Error(
    `Missing required test environment file at ${envTestPath}. Refusing to fall back to .env.`,
  );
}

dotenv.config({
  path: envTestPath,
  override: true,
});

assertSafeTestEnvironment(process.env);
