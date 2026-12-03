import { createApp } from '../src/server.mjs';
import { neon } from '@neondatabase/serverless';

const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
const handler = createApp({ readOnly: !url, sql: url ? neon(url) : undefined }).listeners('request')[0];

export default function serve(request, response) {
  return handler(request, response);
}
