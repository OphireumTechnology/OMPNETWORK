export function resolvePostgresSslOption(connectionString, envSsl, ca = process.env.DATABASE_SSL_CA) {
  const url = new URL(connectionString);
  const hostname = url.hostname.toLowerCase();
  const privateHost =
    hostname.endsWith('.railway.internal') ||
    ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
  const mode = (envSsl || url.searchParams.get('sslmode') || '').trim().toLowerCase();
  const disable = ['false', 'disable', '0'].includes(mode);
  if (disable && !privateHost) {
    throw new Error('PostgreSQL TLS can only be disabled for loopback or Railway private hosts.');
  }
  if (disable || (!mode && privateHost && !ca)) return false;
  return { rejectUnauthorized: true, ...(ca ? { ca } : {}) };
}

export function postgresConnectionConfig(connectionString, envSsl = process.env.DATABASE_SSL) {
  const url = new URL(connectionString);
  const ssl = resolvePostgresSslOption(connectionString, envSsl);
  // node-postgres replaces the SSL object if the URL contains any of these parameters.
  for (const key of ['sslcert', 'sslkey', 'sslrootcert']) {
    if (url.searchParams.has(key)) {
      throw new Error('Configure the PostgreSQL CA through DATABASE_SSL_CA instead of URL TLS parameters.');
    }
  }
  for (const key of ['sslmode', 'ssl', 'uselibpqcompat']) {
    url.searchParams.delete(key);
  }
  return { connectionString: url.href, ssl };
}
import process from 'node:process';
import { URL } from 'node:url';

