import { createHash, createHmac } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { basename, resolve } from "node:path";

const inputDir = resolve(process.argv[2] || "release-artifacts");
const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
const bucket = process.env.R2_BUCKET?.trim();
const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
const configuredEndpoint = process.env.R2_ENDPOINT?.trim();
const publicBaseUrl = process.env.R2_PUBLIC_BASE_URL?.trim();

if (!accountId && !configuredEndpoint) {
  console.error("CLOUDFLARE_ACCOUNT_ID or R2_ENDPOINT is required.");
  process.exit(1);
}
if (!bucket) {
  console.error("R2_BUCKET is required.");
  process.exit(1);
}
if (!accessKeyId || !secretAccessKey) {
  console.error("R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY are required.");
  process.exit(1);
}

const endpoint = new URL(configuredEndpoint || `https://${accountId}.r2.cloudflarestorage.com`);
const publicBase = publicBaseUrl ? new URL(publicBaseUrl) : null;
const service = "s3";
const region = "auto";

function hmac(key, value, encoding) {
  return createHmac("sha256", key).update(value).digest(encoding);
}

function sha256(value, encoding = "hex") {
  return createHash("sha256").update(value).digest(encoding);
}

function signingKey(dateStamp) {
  const kDate = hmac(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, service);
  return hmac(kService, "aws4_request");
}

function amzDates(date = new Date()) {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8)
  };
}

function contentType(fileName) {
  if (fileName.endsWith(".json")) return "application/json";
  if (fileName.endsWith(".txt")) return "text/plain; charset=utf-8";
  if (fileName.endsWith(".sig")) return "text/plain; charset=utf-8";
  if (fileName.endsWith(".dmg")) return "application/x-apple-diskimage";
  if (fileName.endsWith(".tar.gz")) return "application/gzip";
  return "application/octet-stream";
}

function encodeKey(key) {
  return key
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");
}

async function uploadFile(path) {
  const fileName = basename(path);
  const body = await readFile(path);
  const payloadHash = sha256(body);
  const { amzDate, dateStamp } = amzDates();
  const canonicalUri = `/${encodeURIComponent(bucket)}/${encodeKey(fileName)}`;
  const url = new URL(canonicalUri, endpoint);
  const type = contentType(fileName);
  const cacheControl = "public, max-age=300";
  const signedHeaders = "cache-control;content-type;host;x-amz-content-sha256;x-amz-date";
  const canonicalHeaders = [
    `cache-control:${cacheControl}`,
    `content-type:${type}`,
    `host:${url.host}`,
    `x-amz-content-sha256:${payloadHash}`,
    `x-amz-date:${amzDate}`,
    ""
  ].join("\n");
  const canonicalRequest = [
    "PUT",
    canonicalUri,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash
  ].join("\n");
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256(canonicalRequest)
  ].join("\n");
  const signature = hmac(signingKey(dateStamp), stringToSign, "hex");
  const authorization = [
    `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}`,
    `SignedHeaders=${signedHeaders}`,
    `Signature=${signature}`
  ].join(", ");

  const response = await fetch(url, {
    method: "PUT",
    body,
    headers: {
      Authorization: authorization,
      "Cache-Control": cacheControl,
      "Content-Type": type,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate
    }
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`R2 upload failed for ${fileName}: HTTP ${response.status} ${text}`);
  }

  const publishedUrl = publicBase ? new URL(encodeKey(fileName), publicBase).toString() : url.toString();
  console.log(`${fileName} -> ${publishedUrl}`);
}

const entries = await readdir(inputDir);
const files = [];
for (const entry of entries) {
  const path = resolve(inputDir, entry);
  const info = await stat(path);
  if (info.isFile()) files.push(path);
}

if (files.length === 0) {
  console.error(`No release files found in ${inputDir}`);
  process.exit(1);
}

for (const file of files.sort()) {
  await uploadFile(file);
}
