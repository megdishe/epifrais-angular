import http from "node:http";
import { openDB } from "./sqlite.mjs";
import { mkdirSync, readFileSync, existsSync } from "node:fs";
import { resolve, extname, sep } from "node:path";
import { publicRoute } from "./public-site.mjs";
import { api } from "./api.mjs";
const store = resolve(process.env.DATA_DIR || "data");
mkdirSync(store, { recursive: true });
const DB = openDB(resolve(store, "epifrais.sqlite"));
const root = resolve("dist/app/browser"),
  types = {
    ".js": "text/javascript",
    ".css": "text/css",
    ".html": "text/html",
    ".png": "image/png",
    ".mp4": "video/mp4",
    ".webp": "image/webp",
    ".gz": "application/octet-stream",
    ".webmanifest": "application/manifest+json",
    ".wasm": "application/wasm",
    ".pdf": "application/pdf",
    ".txt": "text/plain",
  };
const index = process.argv.indexOf("--port");
const port = Number(process.env.PORT || (index >= 0 ? process.argv[index + 1] : 3000));
http
  .createServer(async (req, res) => {
    try {
      const origin = process.env.PUBLIC_ORIGIN || "http://" + req.headers.host,
        url = new URL(req.url, origin);
      const route = publicRoute(new Request(url, {method: req.method, headers: {cookie: req.headers.cookie || ""}}), process.env);
      if (route) {
        res.writeHead(route.status, Object.fromEntries(route.headers)); res.end(await route.text()); return;
      }
      if (url.pathname.startsWith("/api/")) {
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 13e6) {
            res.writeHead(413);
            res.end();
            return;
          }
          chunks.push(chunk);
        }
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers))
          if (v) headers.set(k, Array.isArray(v) ? v.join(",") : v);
        headers.set("cf-connecting-ip", req.socket.remoteAddress || "local");
        const r = await api(
          new Request(url, {
            method: req.method,
            headers,
            body: ["GET", "HEAD"].includes(req.method)
              ? undefined
              : Buffer.concat(chunks),
          }),
          { ...process.env, DB },
        );
        const responseHeaders = Object.fromEntries(r.headers);
        if (r.headers.has("set-cookie")) responseHeaders["set-cookie"] = r.headers.getSetCookie();
        res.writeHead(r.status, responseHeaders);
        res.end(Buffer.from(await r.arrayBuffer()));
        return;
      }
      const file = resolve(
        root,
        "." +
          decodeURIComponent(
            url.pathname === "/" ? "/index.html" : url.pathname,
          ),
      );
      if (!file.startsWith(root + sep) || !existsSync(file)) {
        res.writeHead(404);
        res.end();
        return;
      }
      if (extname(file) === ".mp4" && req.headers.range) {
        const video = readFileSync(file);
        const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
        const start = match?.[1] ? Number(match[1]) : Math.max(0,video.length - Number(match?.[2]));
        const end = match?.[1] && match[2] ? Math.min(Number(match[2]),video.length-1) : video.length-1;
        if (!match || (!match[1] && !match[2]) || !(start <= end)) {
          res.writeHead(416,{"Content-Range":"bytes */"+video.length}); res.end(); return;
        }
        res.writeHead(206,{"Content-Type":"video/mp4","Accept-Ranges":"bytes","Content-Length":end-start+1,"Content-Range":`bytes ${start}-${end}/${video.length}`});
        res.end(video.subarray(start,end+1)); return;
      }
      res.writeHead(200, {
        "Content-Type": types[extname(file)] || "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(readFileSync(file));
    } catch {
      res.writeHead(500);
      res.end("Service indisponible");
    }
  })
  .listen(port, "0.0.0.0", () =>
    console.log("ÉpiFrais prêt sur le port " + port),
  );
