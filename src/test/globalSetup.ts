import path from "path";
import fs from "fs";
import os from "os";
import http from "http";
import crypto from "crypto";
import { execSync } from "child_process";
import { DockerComposeEnvironment, Wait } from "testcontainers";
import postgres from "postgres";

const JWT_SECRET = "super-secret-jwt-token-with-at-least-32-characters-long";
const TEMP_FILE = path.join(os.tmpdir(), "coltivio-test-env.json");
const PROJECT_ROOT = path.resolve(__dirname, "../..");

function signJwt(payload: Record<string, unknown>, secret: string): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(
    JSON.stringify({
      ...payload,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 3600,
    })
  ).toString("base64url");
  const signature = crypto.createHmac("sha256", secret).update(`${header}.${body}`).digest("base64url");
  return `${header}.${body}.${signature}`;
}

// In-memory stand-in for Supabase Storage, for the buckets whose tests need stored files: forum images and
// farm journal images (journal report). The other buckets keep failing as before, their tests don't depend on
// storage. Supports upload, remove, and download (authenticated and public).
const FAKE_STORAGE_BUCKETS = new Set(["forum-images", "farm-journal-images", "wiki-images"]);
const fakeStorageObjects = new Map<string, { contentType: string; data: Buffer }>();

function handleFakeStorage(req: http.IncomingMessage, res: http.ServerResponse): boolean {
  const url = new URL(req.url ?? "", "http://localhost");
  // Signed upload URL (createSignedUploadUrl): the tests upload with a plain POST afterwards, the token is not checked
  const signMatch = /^\/storage\/v1\/object\/upload\/sign\/([^/]+)\/(.+)$/.exec(url.pathname);
  if (signMatch && FAKE_STORAGE_BUCKETS.has(signMatch[1]) && req.method === "POST") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ url: `/object/upload/sign/${signMatch[1]}/${signMatch[2]}?token=test-token` }));
    return true;
  }
  // Listing a folder (storage list): names and sizes of the objects directly in it, optionally filtered by search
  const listMatch = /^\/storage\/v1\/object\/list\/([^/]+)$/.exec(url.pathname);
  if (listMatch && FAKE_STORAGE_BUCKETS.has(listMatch[1]) && req.method === "POST") {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const { prefix = "", search = "" } = JSON.parse(Buffer.concat(chunks).toString("utf-8") || "{}") as {
        prefix?: string;
        search?: string;
      };
      const folder = prefix.endsWith("/") || prefix === "" ? prefix : `${prefix}/`;
      const objects = [...fakeStorageObjects.entries()]
        .filter(([key]) => key.startsWith(`${listMatch[1]}/${folder}`))
        .map(([key, stored]) => ({ name: key.slice(`${listMatch[1]}/${folder}`.length), size: stored.data.byteLength }))
        .filter((object) => !object.name.includes("/") && object.name.includes(search))
        .map((object) => ({ name: object.name, id: object.name, metadata: { size: object.size } }));
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(objects));
    });
    return true;
  }
  // /storage/v1/object[/public|/authenticated]/<bucket>[/<object path>] (downloads use public/authenticated)
  const match = /^\/storage\/v1\/object\/(public\/|authenticated\/)?([^/]+)(?:\/(.*))?$/.exec(url.pathname);
  if (!match || !FAKE_STORAGE_BUCKETS.has(match[2])) return false;
  const isPublic = match[1] !== undefined;
  const bucket = match[2];
  const objectPath = match[3] ? decodeURIComponent(match[3]) : null;
  const storageKey = (path: string) => `${bucket}/${path}`;
  const readBody = (onBody: (body: Buffer) => void) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => onBody(Buffer.concat(chunks)));
  };
  const sendJson = (status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };

  if (req.method === "POST" && !isPublic && objectPath) {
    readBody((data) => {
      if (fakeStorageObjects.has(storageKey(objectPath)) && req.headers["x-upsert"] !== "true") {
        sendJson(409, { statusCode: "409", error: "Duplicate", message: "The resource already exists" });
        return;
      }
      fakeStorageObjects.set(storageKey(objectPath), { contentType: String(req.headers["content-type"] ?? ""), data });
      sendJson(200, { Key: storageKey(objectPath), Id: crypto.randomUUID() });
    });
    return true;
  }
  if (req.method === "DELETE" && !isPublic && !objectPath) {
    readBody((body) => {
      const { prefixes } = JSON.parse(body.toString("utf-8") || "{}") as { prefixes?: string[] };
      const removed = (prefixes ?? []).filter((path) => fakeStorageObjects.delete(storageKey(path)));
      sendJson(
        200,
        removed.map((name) => ({ name }))
      );
    });
    return true;
  }
  if (req.method === "GET" && objectPath) {
    const stored = fakeStorageObjects.get(storageKey(objectPath));
    if (!stored) {
      sendJson(404, { statusCode: "404", error: "not_found", message: "Object not found" });
      return true;
    }
    res.writeHead(200, { "content-type": stored.contentType });
    res.end(stored.data);
    return true;
  }
  return false;
}

/**
 * Lightweight proxy that strips /auth/v1 prefix and forwards to GoTrue.
 * The @supabase/supabase-js client always appends /auth/v1 to the base URL,
 * but GoTrue serves at the root.
 */
function startAuthProxy(gotrueUrl: string): Promise<http.Server> {
  return new Promise((resolve) => {
    const proxy = http.createServer((req, res) => {
      if (handleFakeStorage(req, res)) return;
      const targetPath = (req.url ?? "").replace(/^\/auth\/v1/, "") || "/";
      const target = new URL(targetPath, gotrueUrl);

      const proxyReq = http.request(
        target,
        { method: req.method, headers: { ...req.headers, host: target.host } },
        (proxyRes) => {
          res.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers);
          proxyRes.pipe(res);
        }
      );
      proxyReq.on("error", () => {
        res.writeHead(502);
        res.end();
      });
      req.pipe(proxyReq);
    });

    proxy.listen(0, () => resolve(proxy));
  });
}

export default async function globalSetup() {
  console.log("[test] Starting docker-compose environment...");

  // 1. Start containers
  const environment = await new DockerComposeEnvironment(PROJECT_ROOT, "docker-compose.test.yml")
    .withWaitStrategy("db-1", Wait.forHealthCheck())
    .withWaitStrategy("auth-1", Wait.forHealthCheck())
    .up();

  const dbContainer = environment.getContainer("db-1");
  const authContainer = environment.getContainer("auth-1");

  const dbHost = dbContainer.getHost();
  const dbPort = dbContainer.getMappedPort(5432);
  const authHost = authContainer.getHost();
  const authPort = authContainer.getMappedPort(9999);

  // 2. Build connection strings
  const databaseUrl = `postgres://postgres:postgres@${dbHost}:${dbPort}/postgres`;
  const appDatabaseUrl = `postgres://app:postgres@${dbHost}:${dbPort}/postgres`;
  const gotrueDirectUrl = `http://${authHost}:${authPort}`;

  // 3. Start auth proxy (strips /auth/v1 prefix for supabase-js client)
  const authProxy = await startAuthProxy(gotrueDirectUrl);
  const proxyPort = (authProxy.address() as { port: number }).port;
  const supabaseApiUrl = `http://localhost:${proxyPort}`;

  // 4. Generate service_role JWT
  const serviceRoleKey = signJwt({ role: "service_role", iss: "supabase" }, JWT_SECRET);

  // 5. Run setup SQL (creates app role, farm_id(), trigger function)
  console.log("[test] Running setup SQL...");
  const adminSql = postgres(databaseUrl);
  const setupSqlContent = fs.readFileSync(path.join(PROJECT_ROOT, "scripts/setup-test-db.sql"), "utf-8");
  await adminSql.unsafe(setupSqlContent);
  await adminSql.end();

  // 6. Run drizzle migrations
  console.log("[test] Running drizzle migrations...");
  execSync("pnpm exec drizzle-kit migrate", {
    cwd: PROJECT_ROOT,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "inherit",
  });

  // 7. Post-migration setup: create trigger, grant permissions on created tables
  console.log("[test] Running post-migration setup...");
  const postSql = postgres(databaseUrl);
  await postSql.unsafe(`
    -- Create the trigger now that profiles table exists
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_trigger WHERE tgname = 'on_auth_user_created'
      ) THEN
        CREATE TRIGGER on_auth_user_created
          AFTER INSERT ON auth.users
          FOR EACH ROW
          EXECUTE FUNCTION public.handle_new_user();
      END IF;
    END $$;

    -- Grant table permissions to authenticated role (for RLS queries)
    GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated;
    GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO authenticated;

    -- Verification state is server-side only. Without this, the "user can update own profile"
    -- RLS policy would let any logged-in user flip email_verified through PostgREST.
    -- A column-level REVOKE is a no-op while the table-level UPDATE grant stands, so drop that
    -- first and grant back only the column clients may write.
    -- Repeats the column grants from migration email_verification, which the GRANT ALL above undoes.
    REVOKE UPDATE ON public.profiles FROM authenticated;
    GRANT UPDATE (full_name) ON public.profiles TO authenticated;
  `);
  await postSql.end();

  // 8. Set env vars and start server
  process.env.DATABASE_URL = databaseUrl;
  process.env.APP_DATABASE_URL = appDatabaseUrl;
  process.env.SUPABASE_API_URL = supabaseApiUrl;
  process.env.SUPABASE_SERVICE_ROLE_KEY = serviceRoleKey;
  process.env.PORT = "0";

  console.log("[test] Starting app server...");
  const { startServer } = await import("../rest-server");
  const server = await startServer();

  const httpServer = server.servers[0];
  const address = httpServer.address();
  const serverPort = typeof address === "string" ? 0 : (address?.port ?? 0);

  // 9. Store references for teardown
  (globalThis as Record<string, unknown>).__COMPOSE__ = environment;
  (globalThis as Record<string, unknown>).__SERVER__ = server;
  (globalThis as Record<string, unknown>).__AUTH_PROXY__ = authProxy;

  // 10. Write connection info for test workers
  const testEnv = {
    DATABASE_URL: databaseUrl,
    APP_DATABASE_URL: appDatabaseUrl,
    SUPABASE_API_URL: supabaseApiUrl,
    GOTRUE_URL: gotrueDirectUrl,
    SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey,
    SERVER_URL: `http://localhost:${serverPort}`,
  };
  fs.writeFileSync(TEMP_FILE, JSON.stringify(testEnv));

  console.log(`[test] Server listening on port ${serverPort}`);
  console.log(`[test] GoTrue at ${gotrueDirectUrl} (proxy at ${supabaseApiUrl})`);
  console.log(`[test] DB at ${dbHost}:${dbPort}`);
}
