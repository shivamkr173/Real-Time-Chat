// Zero-dependency S3-compatible Object Storage client (Cloudflare R2 & AWS S3)
// Uses AWS Signature Version 4 with Node's built-in crypto and fetch.
const crypto = require('crypto');

function getConfig() {
  const endpoint = (process.env.R2_ENDPOINT || process.env.S3_ENDPOINT || '').trim().replace(/\/+$/, '');
  const bucket = (process.env.R2_BUCKET || process.env.S3_BUCKET || '').trim();
  const accessKeyId = (process.env.R2_ACCESS_KEY_ID || process.env.S3_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || process.env.S3_SECRET_ACCESS_KEY || '').trim();
  const region = (process.env.R2_REGION || process.env.S3_REGION || 'auto').trim();
  const publicBaseUrl = (process.env.R2_PUBLIC_BASE_URL || process.env.S3_PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');

  const configured = Boolean(bucket && accessKeyId && secretAccessKey && (endpoint || region !== 'auto'));
  const resolvedEndpoint = endpoint || (bucket && region ? `https://s3.${region}.amazonaws.com` : '');

  return {
    configured: Boolean(configured && resolvedEndpoint),
    endpoint: resolvedEndpoint,
    bucket,
    accessKeyId,
    secretAccessKey,
    region: region || 'auto',
    publicBaseUrl,
    provider: endpoint.includes('r2.cloudflarestorage.com') ? 'Cloudflare R2' : (configured ? 'S3-compatible' : 'Database fallback'),
  };
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmac(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function signV4({ method, url, headers = {}, payloadHash, cfg }) {
  const parsed = new URL(url);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const service = 's3';

  const canonicalHeadersObj = {
    host: parsed.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  for (const [k, v] of Object.entries(headers)) {
    canonicalHeadersObj[k.toLowerCase()] = String(v).trim();
  }

  const sortedKeys = Object.keys(canonicalHeadersObj).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${canonicalHeadersObj[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');

  const canonicalUri = parsed.pathname
    .split('/')
    .map((seg) => encodeURIComponent(decodeURIComponent(seg)))
    .join('/');
  const canonicalQuery = parsed.searchParams.toString();

  const canonicalRequest = [
    method.toUpperCase(),
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${cfg.region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmac(`AWS4${cfg.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, cfg.region);
  const kService = hmac(kRegion, service);
  const kSigning = hmac(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  return {
    ...headers,
    'x-amz-date': amzDate,
    'x-amz-content-sha256': payloadHash,
    Authorization: `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

function buildObjectUrl(key, cfg) {
  const safeKey = String(key || '').replace(/^\/+/, '');
  return `${cfg.endpoint}/${encodeURIComponent(cfg.bucket)}/${safeKey}`;
}

function isConfigured() {
  return getConfig().configured;
}

function getConfigSummary() {
  const cfg = getConfig();
  return {
    configured: cfg.configured,
    provider: cfg.provider,
    bucket: cfg.configured ? cfg.bucket : null,
  };
}

async function putObject(key, buffer, contentType = 'application/octet-stream') {
  const cfg = getConfig();
  if (!cfg.configured) throw new Error('Object storage is not configured.');
  const body = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const url = buildObjectUrl(key, cfg);
  const payloadHash = sha256Hex(body);
  const headers = signV4({
    method: 'PUT',
    url,
    headers: { 'content-type': contentType },
    payloadHash,
    cfg,
  });

  const res = await fetch(url, { method: 'PUT', headers, body });
  if (!res.ok) {
    const errTxt = await res.text().catch(() => '');
    throw new Error(`Object storage upload failed (${res.status}): ${errTxt.slice(0, 180)}`);
  }
  return {
    key,
    url: cfg.publicBaseUrl ? `${cfg.publicBaseUrl}/${key.replace(/^\/+/, '')}` : null,
    provider: cfg.provider,
  };
}

async function getObject(key) {
  const cfg = getConfig();
  if (!cfg.configured) throw new Error('Object storage is not configured.');
  const url = buildObjectUrl(key, cfg);
  const headers = signV4({
    method: 'GET',
    url,
    headers: {},
    payloadHash: sha256Hex(''),
    cfg,
  });

  const res = await fetch(url, { method: 'GET', headers });
  if (!res.ok) {
    const err = new Error(`Object storage download failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  const arrayBuf = await res.arrayBuffer();
  return {
    buffer: Buffer.from(arrayBuf),
    contentType: res.headers.get('content-type') || 'application/octet-stream',
  };
}

async function deleteObject(key) {
  const cfg = getConfig();
  if (!cfg.configured) return false;
  const url = buildObjectUrl(key, cfg);
  const headers = signV4({
    method: 'DELETE',
    url,
    headers: {},
    payloadHash: sha256Hex(''),
    cfg,
  });
  const res = await fetch(url, { method: 'DELETE', headers });
  return res.ok || res.status === 404;
}

module.exports = {
  isConfigured,
  getConfigSummary,
  putObject,
  getObject,
  deleteObject,
};
