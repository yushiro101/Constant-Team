import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const port = Number(process.env.PORT || 3000);

const envFile = join(root, ".env.development.local");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match || process.env[match[1]] !== undefined) continue;
    process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}

const types = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".ico": "image/x-icon",
};

async function handleApi(req, res, name) {
  const file = join(root, "api", `${name}.js`);
  if (!/^[a-z-]+$/.test(name) || !existsSync(file)) return send(res, 404, "Not found");
  const mod = await import(`${pathToFileURL(file).href}?t=${Date.now()}`);
  const handler = mod[req.method];
  if (!handler) return send(res, 405, "Method not allowed");
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const request = new Request(`http://localhost:${port}${req.url}`, {
    method: req.method, headers: req.headers, body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
  });
  const response = await handler(request);
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}

function send(res, status, text) {
  res.writeHead(status, { "Content-Type": "text/plain" });
  res.end(text);
}

createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    const apiMatch = path.match(/^\/api\/([^/]+)\/?$/);
    if (apiMatch) return await handleApi(req, res, apiMatch[1]);
    const relative = normalize(path === "/" ? "/index.html" : path);
    const file = join(root, relative);
    const blocked = relative.split(sep).some((part) => part.startsWith(".")) || relative.startsWith(`${sep}api`) || relative.startsWith(`${sep}scripts`);
    if (!file.startsWith(root) || blocked) return send(res, 404, "Not found");
    const data = await readFile(file);
    res.writeHead(200, { "Content-Type": types[extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
    res.end(data);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "EISDIR") return send(res, 404, "Not found");
    console.error(error);
    send(res, 500, "Server error");
  }
}).listen(port, () => console.log(`Constant Running dev server on http://localhost:${port}`));
