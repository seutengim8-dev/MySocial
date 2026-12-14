require("./scripts/preflight").check();
const express = require("express"),
  session = require("express-session"),
  helmet = require("helmet"),
  bcrypt = require("bcryptjs"),
  fs = require("fs"),
  path = require("path"),
  crypto = require("crypto"),
  multer = require("multer"),
  connectPgSimple = require("connect-pg-simple"),
  rateLimit = require("express-rate-limit");
const { Readable, Transform } = require("node:stream");
const { ageOn } = require("./lib/age");
const { areFriends, createInvites } = require("./lib/social-policy");
const { createPow } = require("./lib/pow");
const { createOtpAttempts } = require("./lib/otp-attempts");
const { createApnsProvider } = require("./lib/apns");
const { parseCloudinaryUrl, publicIdFromAnyUrl, createMediaSigner } = require("./lib/media-url");
const { documentExportHandler } = require("./lib/document-export-http");
// 푸시 정리/감사 로그 같은 백그라운드 작업이 실패해도 서버 전체가 죽지 않게 한다.
process.on("unhandledRejection", (e) => console.error("처리되지 않은 Promise 거부:", (e && e.stack) || e));
// 상태가 망가진 채로 계속 도는 것보다 재시작이 낫다. Render가 새 프로세스를 띄운다.
process.on("uncaughtException", (e) => {
  console.error("처리되지 않은 예외:", (e && e.stack) || e);
  process.exit(1);
});
const app = express(),
  PORT = process.env.PORT || 3000,
  DATA = path.join(__dirname, "data"),
  PUB = path.join(__dirname, "public");
let webpush = null,
  admin = null;
try {
  webpush = require("web-push");
} catch {}
try {
  admin = require("firebase-admin");
} catch {}
const vapidReady = !!(webpush && process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
if (vapidReady)
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || "mailto:admin@example.com",
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY,
  );
let firebaseApp = null,
  apnProvider = null;
try {
  if (admin && process.env.FIREBASE_SERVICE_ACCOUNT_BASE64) {
    const serviceAccount = JSON.parse(
      Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT_BASE64, "base64").toString("utf8"),
    );
    firebaseApp = admin.apps.length
      ? admin.app()
      : admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
  }
} catch (e) {
  console.error("Firebase Admin 초기화 실패:", e.message);
}
try {
  if (process.env.APNS_KEY_BASE64 && process.env.APNS_KEY_ID && process.env.APNS_TEAM_ID) {
    apnProvider = createApnsProvider({
      key: Buffer.from(process.env.APNS_KEY_BASE64, "base64").toString("utf8"),
      keyId: process.env.APNS_KEY_ID,
      teamId: process.env.APNS_TEAM_ID,
      bundleId: process.env.IOS_BUNDLE_ID || "com.seutengim8.mysocial",
      production: process.env.APNS_PRODUCTION === "true",
    });
  }
} catch (e) {
  console.error("APNs 초기화 실패:", e.message);
}
// 웹 푸시 endpoint는 실제 푸시 서비스 도메인만 허용한다. (서버가 임의 주소로 요청 보내는 것 방지)
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
  /(^|\.)push\.apple\.com$/,
  /(^|\.)notify\.windows\.com$/,
];
const pushEndpointOk = (u) => {
  try {
    if (typeof u !== "string" || u.length > 1000) return false;
    const x = new URL(u);
    return x.protocol === "https:" && PUSH_HOSTS.some((r) => r.test(x.hostname));
  } catch {
    return false;
  }
};
const validSdp = (o, t) =>
  !!o &&
  typeof o === "object" &&
  o.type === t &&
  typeof o.sdp === "string" &&
  o.sdp.length > 0 &&
  o.sdp.length <= 30000;
function sendPush(userId, payload) {
  if (vapidReady)
    for (const sub of db.pushSubscriptions.filter(
      (x) => x.user === userId && pushEndpointOk(x.subscription && x.subscription.endpoint),
    )) {
      const options =
        payload.kind === "incoming-call" || payload.kind === "call-cancelled"
          ? { TTL: 60, urgency: "high" }
          : { TTL: 3600, urgency: "normal" };
      webpush.sendNotification(sub.subscription, JSON.stringify(payload), options).catch(async (e) => {
        try {
          if (e.statusCode === 404 || e.statusCode === 410) {
            db.pushSubscriptions = db.pushSubscriptions.filter((x) => x.id !== sub.id);
            await save("pushSubscriptions");
          } else console.error("Web Push 전송 실패:", e.message);
        } catch (err) {
          console.error("Web Push 정리 실패:", err.message);
        }
      });
    }
  if (payload.kind === "call-cancelled") return;
  const devices = db.deviceTokens.filter((x) => x.user === userId);
  for (const device of devices) {
    if (device.platform === "android" && firebaseApp) {
      const data = {
        kind: String(payload.kind || "message"),
        title: String(payload.title || "MySocial"),
        body: String(payload.body || "새 알림이 도착했어."),
        url: String(payload.url || "/app"),
        tag: String(payload.tag || "mysocial"),
        callId: String(payload.callId || ""),
      };
      admin
        .messaging(firebaseApp)
        .send({
          token: device.token,
          notification: { title: data.title, body: data.body },
          data,
          android: {
            priority: payload.kind === "incoming-call" ? "high" : "normal",
            ttl: payload.kind === "incoming-call" ? 60000 : 3600000,
            notification: { icon: "ic_stat_mysocial", color: "#6C5CE7" },
          },
        })
        .catch(async (e) => {
          try {
            if (
              ["messaging/registration-token-not-registered", "messaging/invalid-registration-token"].includes(e.code)
            ) {
              db.deviceTokens = db.deviceTokens.filter((x) => x.id !== device.id);
              await save("deviceTokens");
            } else console.error("FCM 전송 실패:", e.message);
          } catch (err) {
            console.error("FCM 정리 실패:", err.message);
          }
        });
    }
    if (device.platform === "ios" && apnProvider) {
      apnProvider
        .send(device, { ...payload, kind: payload.kind || "message" })
        .then(async (result) => {
          if (result.ok) return;
          if (["Unregistered", "BadDeviceToken"].includes(result.reason)) {
            db.deviceTokens = db.deviceTokens.filter((x) => x.id !== device.id);
            await save("deviceTokens");
          } else console.error("APNs 전송 실패:", result.reason || result.status);
        })
        .catch((e) => console.error("APNs 전송 실패:", e.message));
    }
  }
}
fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(path.join(PUB, "uploads"), { recursive: true });
// 저장소: 컬렉션마다 진짜 Postgres 테이블(ms_*)이 있고, 바뀐 행만 저장한다. (자세한 내용은 db.js)
const { pool, db, keys, save, initStorage, flushAll, reload } = require("./db");
const { createMessageStore } = require("./lib/message-store");
const { createMailer } = require("./lib/mailer");
const trustedDevices = require("./lib/trusted-devices");
const { idleReleaseMs, shouldReleaseIdle } = require("./lib/writer-lease");
const { createTurnstile } = require("./lib/turnstile");
const messages = createMessageStore({ pool, db, save });
const otpAttempts = createOtpAttempts({ pool });
const mailer = createMailer();
const turnstile = createTurnstile();
const signupPow = createPow({ difficulty: 18 });
let writerReady = !pool,
  leaseClient = null,
  leaseRetry = null,
  leaseAttempt = null,
  writerCleaned = false;
// 유휴 시 쓰기 잠금을 놓아 서버리스 DB가 잠들 수 있게 한다. 요청이 오면 그 자리에서 다시 잡는다.
let lastApiActivity = Date.now(),
  leaseDetach = () => {};
const WRITER_IDLE_RELEASE_MS = idleReleaseMs(process.env.WRITER_IDLE_RELEASE_MS);
// 쓰기 인스턴스는 한 번에 하나만. 두 서버가 각자 메모리로 같은 행을 덮어쓰는 것을 막는다.
// 새 인스턴스는 health 200으로 대기하다가, 이전 인스턴스가 내려가 잠금을 놓으면 이어받는다.
async function cleanupDeletedMedia() {
  if (writerCleaned) return;
  writerCleaned = true;
  try {
    const urls = await messages.cleanupDeleted();
    for (const u of urls) if (u && !(await mediaInUse(u))) destroyMedia(u);
  } catch (e) {
    console.error("삭제 메시지 첨부 정리 실패:", e.message);
  }
}
async function acquireWriterLease() {
  if (writerReady || !pool) return;
  try {
    const c = await pool.connect();
    const r = await c.query("SELECT pg_try_advisory_lock($1) AS ok", [7731002]);
    if (!r.rows[0].ok) {
      c.release();
      leaseRetry = setTimeout(() => {
        leaseRetry = null;
        acquireWriterLease();
      }, 1000);
      return;
    }
    // 대기하는 동안 이전 인스턴스가 바꾼 데이터를 다시 읽는다(오래된 메모리로 덮어쓰지 않도록).
    try {
      await reload();
    } catch (e) {
      try {
        await c.query("SELECT pg_advisory_unlock($1)", [7731002]);
      } catch {}
      c.release();
      throw e;
    }
    leaseClient = c;
    // 잠금 연결이 끊기면 잠금도 풀린다. 프로세스를 죽이는 대신 요청을 잠시 막고 다시 잡는다.
    const leaseLost = (e) => {
      leaseDetach();
      if (!writerReady) return;
      writerReady = false;
      leaseClient = null;
      console.error("쓰기 잠금 연결이 끊겼어. 다시 잡을게:", (e && e.message) || "");
      try {
        c.release(true);
      } catch {}
      if (!leaseRetry)
        leaseRetry = setTimeout(() => {
          leaseRetry = null;
          acquireWriterLease();
        }, 1000);
    };
    const leaseEnded = () => leaseLost();
    leaseDetach = () => {
      c.removeListener("error", leaseLost);
      c.removeListener("end", leaseEnded);
    };
    c.on("error", leaseLost);
    c.on("end", leaseEnded);
    writerReady = true;
    console.log("쓰기 잠금 획득: 이 인스턴스가 요청을 처리해.");
    cleanupDeletedMedia();
  } catch (e) {
    console.error("쓰기 잠금 확인 실패:", e.message);
    if (!leaseRetry)
      leaseRetry = setTimeout(() => {
        leaseRetry = null;
        acquireWriterLease();
      }, 2000);
  }
}
// 요청 시점에 잠금이 없으면(유휴 해제 후) 그 자리에서 다시 잡는다. 동시 요청은 한 번의 시도만 공유한다.
async function ensureWriter() {
  if (writerReady || !pool) return writerReady;
  if (!leaseAttempt)
    leaseAttempt = acquireWriterLease()
      .catch(() => {})
      .finally(() => {
        leaseAttempt = null;
      });
  await leaseAttempt;
  return writerReady;
}
// 오래 요청이 없으면 잠금 연결을 놓는다. Neon 같은 서버리스 DB는 연결이 없어야 scale-to-zero가 동작한다.
function releaseIdleWriterLease() {
  const c = leaseClient;
  if (!c) return;
  leaseDetach();
  leaseClient = null;
  writerReady = false;
  c.query("SELECT pg_advisory_unlock($1)", [7731002])
    .then(() => c.release())
    .catch(() => {
      try {
        c.release(true);
      } catch {}
    });
  console.log("유휴 상태라 쓰기 잠금을 놓았어. 다음 요청 때 다시 잡아.");
}
if (WRITER_IDLE_RELEASE_MS > 0)
  setInterval(
    () => {
      if (
        shouldReleaseIdle({
          now: Date.now(),
          lastActivity: lastApiActivity,
          idleMs: WRITER_IDLE_RELEASE_MS,
          leaseHeld: !!leaseClient,
        })
      )
        releaseIdleWriterLease();
    },
    Math.min(60000, Math.max(5000, WRITER_IDLE_RELEASE_MS)),
  ).unref();
const { buildIceServers } = require("./lib/rtc-config");
const DUMMY_HASH = bcrypt.hashSync("timing-equalizer-not-a-real-password", 12);
const id = () => crypto.randomUUID(),
  now = () => new Date().toISOString(),
  clean = (v, n = 2000) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const production = process.env.NODE_ENV === "production",
  databaseUrl = process.env.DATABASE_URL;
if (production && !process.env.SESSION_SECRET) throw new Error("SESSION_SECRET 환경변수가 필요합니다.");
if (production && !databaseUrl) throw new Error("공개 배포에는 DATABASE_URL(PostgreSQL)이 필요합니다.");
const cloudinaryEnabled = !!(
  process.env.CLOUDINARY_CLOUD_NAME &&
  process.env.CLOUDINARY_API_KEY &&
  process.env.CLOUDINARY_API_SECRET
);
let cloudinary = null,
  mediaSigner = null;
if (cloudinaryEnabled) {
  cloudinary = require("cloudinary").v2;
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });
  mediaSigner = createMediaSigner({ cloudinary, cloudName: process.env.CLOUDINARY_CLOUD_NAME });
}
app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "https://challenges.cloudflare.com", "https://pagead2.googlesyndication.com"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "blob:", "https://res.cloudinary.com", "https://*.cloudinary.com"],
        mediaSrc: ["'self'", "blob:", "https://res.cloudinary.com", "https://*.cloudinary.com"],
        connectSrc: ["'self'", "https://challenges.cloudflare.com"],
        workerSrc: ["'self'"],
        manifestSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameSrc: ["https://challenges.cloudflare.com"],
        frameAncestors: ["'self'"],
      },
    },
  }),
);
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: false }));
// DB에는 서명 없는 URL을 저장하고, 응답을 내보낼 때만 서명 URL로 바꾼다.
// (업로드 응답은 클라이언트가 그대로 DB에 넘기므로 서명하지 않는다)
if (mediaSigner)
  app.use((q, s, n) => {
    const json = s.json.bind(s);
    s.json = (payload) => (s.locals.skipMediaSign ? json(payload) : json(mediaSigner.signDeep(payload)));
    n();
  });
app.set("trust proxy", 1);
// 로그인한 사용자는 로그아웃하기 전까지 유지된다. (쿠키 최대 수명 약 400일, 접속할 때마다 연장)
const REMEMBER_MS = 400 * 24 * 60 * 60 * 1000;
const PgSession = connectPgSimple(session);
app.use(
  session({
    name: "mysocial.sid",
    store: pool ? new PgSession({ pool, tableName: "mysocial_sessions", createTableIfMissing: true }) : undefined,
    secret: process.env.SESSION_SECRET || "mysocial-local-only-change-this-secret-4-0",
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: { httpOnly: true, sameSite: "lax", secure: production, maxAge: 86400000 },
  }),
);
// 다른 사이트에서 날아온 상태 변경 요청(CSRF)을 막는다. Origin 헤더가 있으면 같은 호스트(또는 허용 목록)여야 한다.
const allowedOrigins = new Set(
  (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((x) => x.trim().replace(/\/+$/, ""))
    .filter(Boolean),
);
const nativeOrigins = new Set(["capacitor://localhost", "https://localhost", "http://localhost", "ionic://localhost"]);
app.use("/api", (q, s, n) => {
  if (q.method === "GET" || q.method === "HEAD" || q.method === "OPTIONS") return n();
  const origin = q.get("origin");
  if (!origin) return n();
  try {
    const o = new URL(origin);
    const fwd = String(q.get("x-forwarded-host") || "").split(",")[0].trim();
    if (o.host === q.get("host") || (fwd && o.host === fwd) || allowedOrigins.has(o.origin) || nativeOrigins.has(o.origin))
      return n();
  } catch {}
  s.status(403).json({ error: "허용되지 않은 요청 출처야." });
});
// 인증/업로드처럼 개별 한도가 없는 API도 사용자(없으면 IP)당 전체 한도를 둔다.
app.use(
  "/api",
  rateLimit({
    windowMs: 60 * 1000,
    limit: 2000,
    keyGenerator: (q) => (q.session && q.session.uid) || q.ip,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: (q) => q.path === "/health",
    message: { error: "요청이 너무 많아. 잠시 후 다시 시도해 줘." },
  }),
);
app.use("/api", (q, s, n) => {
  s.set("Cache-Control", "no-store");
  n();
});
// 요청이 들어오면 마지막 활동 시각을 갱신하고, 유휴로 놓았던 쓰기 잠금을 그 자리에서 다시 잡는다.
app.use((q, s, n) => {
  if (q.path !== "/api/health") lastApiActivity = Date.now();
  n();
});
app.use(async (q, s, n) => {
  if (pool && !writerReady && q.path !== "/api/health") {
    try {
      await ensureWriter();
    } catch {}
  }
  n();
});
// 쓰기 잠금을 넘겨받기 전에는 인증·데이터 요청을 막되 공개 앱 셸은 제공한다.
app.use(require("./lib/writer-readiness").createWriterReadiness(() => writerReady));
const apk = require("./lib/apk-download").createApkHandlers();
const readLatestAppVersion = require("./lib/app-version").readLatest;
app.get("/downloads/mysocial.apk", apk.download);
app.get("/api/apk-status", apk.status);
app.get("/api/app-version", (q, s) => {
  const latest = readLatestAppVersion();
  if (!latest) return s.status(503).json({ error: "업데이트 정보를 준비하고 있어." });
  s.json({ latest });
});
const resolveMediaTarget = require("./lib/media-proxy").resolveTarget;
// /media 는 로그인한 사용자만, 사용자별 한도 안에서만 쓴다. (익명 이미지 프록시/대역폭 소모 방지)
const mediaLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: 120,
  keyGenerator: (q) => (q.session && q.session.uid) || q.ip,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "미디어 요청이 너무 많아. 잠시 후 다시 시도해 줘." },
});
function mediaAuth(q, s, n) {
  const u = q.session && q.session.uid && db.users.find((x) => x.id === q.session.uid);
  if (!u || u.suspended) return s.status(401).type("text/plain").send("login required");
  q.mediaUser = u;
  n();
}
let activeMediaProxy = 0;
const MAX_MEDIA_PROXY = 20;
app.get("/media", mediaAuth, mediaLimiter, async (q, s) => {
  const raw = typeof q.query.u === "string" ? q.query.u : "";
  const parsed = parseCloudinaryUrl(raw, process.env.CLOUDINARY_CLOUD_NAME);
  let target = null;
  if (parsed && parsed.type === "authenticated") {
    // authenticated 자산은 서명 없이는 Cloudinary가 내려주지 않는다. 프록시가 대신 서명해서 가져온다.
    if (parsed.resourceType !== "image" || !mediaSigner)
      return s.status(400).type("text/plain").send("unsupported media");
    try {
      target = { remote: new URL(mediaSigner.sign(raw, { transform: parsed.isHeic ? "f_jpg,q_auto" : undefined })) };
    } catch {}
  } else {
    target = resolveMediaTarget(raw, {
      cloudName: process.env.CLOUDINARY_CLOUD_NAME,
      uploadsDir: path.join(PUB, "uploads"),
    });
  }
  if (!target) return s.status(400).type("text/plain").send("unsupported media");
  if (target.file) {
    s.set("Cache-Control", "private, max-age=86400");
    return s.sendFile(target.file, (e) => {
      if (e && !s.headersSent) s.status(404).end();
    });
  }
  if (activeMediaProxy >= MAX_MEDIA_PROXY) return s.status(503).set("Retry-After", "3").end();
  activeMediaProxy++;
  let released = false,
    streaming = false;
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), 30000);
  const release = () => {
    if (!released) {
      released = true;
      clearTimeout(timer);
      activeMediaProxy--;
    }
  };
  s.on("finish", release);
  s.on("close", release);
  try {
    const upstream = await fetch(target.remote, { redirect: "follow", signal: controller.signal });
    const type = (upstream.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const imageTypes = new Set([
      "image/jpeg",
      "image/png",
      "image/gif",
      "image/webp",
      "image/avif",
      "image/heic",
      "image/heif",
    ]);
    if (!upstream.ok || !upstream.body || !imageTypes.has(type)) {
      console.error("media proxy 실패:", upstream.status, type || "no-type", target.remote.pathname);
      return s.status(502).end();
    }
    const size = Number(upstream.headers.get("content-length") || 0);
    if (size > 15 * 1024 * 1024) return s.status(413).end();
    s.set("Content-Type", type);
    s.set("Cache-Control", "private, max-age=86400");
    s.set("X-Content-Type-Options", "nosniff");
    let bytes = 0;
    const cap = new Transform({
      transform(chunk, enc, cb) {
        bytes += chunk.length;
        cb(bytes > 15 * 1024 * 1024 ? new Error("media too large") : null, chunk);
      },
    });
    streaming = true;
    Readable.fromWeb(upstream.body)
      .on("error", () => s.destroy())
      .pipe(cap)
      .on("error", () => s.destroy())
      .pipe(s);
  } catch (e) {
    if (!s.headersSent) s.status(502).end();
    if (e.name !== "AbortError") console.error("media proxy 오류:", e.message);
  } finally {
    clearTimeout(timer);
    if (!streaming) release();
  }
});
// public/uploads 도 /media 와 같은 인증/한도를 적용한다. (정적 경로로 우회 방지)
app.use(
  "/uploads",
  mediaAuth,
  mediaLimiter,
  express.static(path.join(PUB, "uploads"), {
    maxAge: "1d",
    setHeaders: (res) => res.set("Cache-Control", "private, max-age=86400"),
  }),
);
app.get("/", (q, s) => s.sendFile(path.join(PUB, "landing.html")));
app.get("/app", (q, s) => s.sendFile(path.join(PUB, "index.html")));
app.get("/guide", (q, s) => s.sendFile(path.join(PUB, "guide.html")));
app.get("/index.html", (q, s) => s.redirect(301, "/app"));
app.use(express.static(PUB));
// 업로드: 파일은 메모리에 통째로 올리지 않고 임시 디스크에 받은 뒤, 앞부분(매직 바이트)만 읽어 종류를 확인한다.
// Cloudinary로는 스트리밍하고, 로컬 모드에서는 임시 파일을 그대로 옮긴다.
class UploadError extends Error {}
class UploadBusy extends Error {}
const uploadDir = path.join(PUB, "uploads"),
  uploadTmp = path.join(DATA, "upload-tmp");
fs.mkdirSync(uploadTmp, { recursive: true });
const uploadStorage = multer.diskStorage({
  destination: (q, file, cb) => cb(null, uploadTmp),
  filename: (q, file, cb) => cb(null, crypto.randomUUID() + path.extname(String(file.originalname || "")).slice(0, 10)),
});
const upload = multer({
  storage: uploadStorage,
  limits: { fileSize: 30 * 1024 * 1024, files: 1, fields: 5, fieldSize: 2048 },
});
const uploadKey = (q) => "u:" + ((q.session && q.session.uid) || "anon");
const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 40,
  keyGenerator: uploadKey,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "업로드를 너무 많이 했어. 잠시 후 다시 시도해 줘." },
});
const uploadIpLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "업로드 요청이 너무 많아. 잠시 후 다시 시도해 줘." },
});
const MAX_UPLOADS = Math.max(1, Math.min(4, Number(process.env.UPLOAD_CONCURRENCY) || 2));
let activeUploads = 0;
async function withUploadSlot(fn) {
  if (activeUploads >= MAX_UPLOADS) throw new UploadBusy("업로드가 몰리고 있어. 잠시 후 다시 시도해 줘.");
  activeUploads++;
  try {
    return await fn();
  } finally {
    activeUploads--;
  }
}
function detectUploadType(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: ".jpg", kind: "image" };
  if (buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return { ext: ".png", kind: "image" };
  const h6 = buf.subarray(0, 6).toString("latin1");
  if (h6 === "GIF87a" || h6 === "GIF89a") return { ext: ".gif", kind: "image" };
  if (buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP")
    return { ext: ".webp", kind: "image" };
  if (buf.subarray(4, 8).toString("latin1") === "ftyp") {
    const brand = buf.subarray(8, 12).toString("latin1");
    if (["heic", "heix", "heim", "heis", "mif1", "msf1"].includes(brand)) return { ext: ".heic", kind: "image" };
    if (brand === "avif") return { ext: ".avif", kind: "image" };
    return { ext: ".mp4", kind: "video" };
  }
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return { ext: ".webm", kind: "video" };
  return null;
}
async function readHeader(file, bytes = 32) {
  const fh = await fs.promises.open(file, "r");
  try {
    const b = Buffer.alloc(bytes);
    const r = await fh.read(b, 0, bytes, 0);
    return b.subarray(0, r.bytesRead);
  } finally {
    await fh.close();
  }
}
async function storeUpload(file, expectedKind) {
  const temp = file && file.path;
  try {
    if (!temp) throw new UploadError("파일을 읽지 못했어.");
    const t = detectUploadType(await readHeader(temp));
    if (!t || t.kind !== expectedKind)
      throw new UploadError(
        expectedKind === "video" ? "MP4 또는 WEBM 영상만 올릴 수 있어." : "JPG, PNG, GIF, WEBP 이미지만 올릴 수 있어.",
      );
    if (t.ext === ".heic" && !cloudinaryEnabled)
      throw new UploadError("HEIC 사진은 현재 서버 설정에서 미리보기 변환이 필요해.");
    if (t.kind === "image" && file.size > 10 * 1024 * 1024) throw new UploadError("이미지는 10MB까지 올릴 수 있어.");
    const base =
        path
          .basename(String(file.originalname || "upload"))
          .replace(/\.[^.]*$/, "")
          .slice(0, 60) || "upload",
      name = base + t.ext;
    if (cloudinaryEnabled)
      return await new Promise((resolve, reject) => {
        // authenticated: 서명 URL로만 전달되는 비공개 자산. DB에는 서명 없는 URL을 저장한다.
        const options = { resource_type: t.kind, type: "authenticated", folder: "mysocial", timeout: 120000 };
        if (t.kind === "image" && [".heic", ".heix", ".avif"].includes(t.ext)) {
          options.eager = [{ width: 1600, height: 1600, crop: "limit", quality: "auto:good", fetch_format: "jpg" }];
          options.eager_async = false;
        }
        const stream = cloudinary.uploader.upload_stream(options, (err, result) => {
          if (err) return reject(err);
          const preview = result.eager && result.eager[0] && result.eager[0].secure_url;
          resolve({ url: preview || result.secure_url, name });
        });
        stream.on("error", reject);
        fs.createReadStream(temp).on("error", reject).pipe(stream);
      });
    const filename = crypto.randomUUID() + t.ext,
      dest = path.join(uploadDir, filename);
    try {
      await fs.promises.rename(temp, dest);
    } catch (e) {
      if (e.code !== "EXDEV") throw e;
      await fs.promises.copyFile(temp, dest, fs.constants.COPYFILE_EXCL);
      await fs.promises.unlink(temp).catch(() => {});
    }
    return { url: "/uploads/" + filename, name };
  } finally {
    await fs.promises.unlink(temp).catch(() => {});
  }
}
const mkLimiter = (ms, n, msg) =>
  rateLimit({
    windowMs: ms,
    limit: n,
    keyGenerator: uploadKey,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: msg },
  });
const msgLimiter = mkLimiter(60 * 1000, 60, "메시지를 너무 빨리 보내고 있어. 잠깐 쉬었다가 해줘."),
  callLimiter = mkLimiter(60 * 1000, 10, "전화를 너무 자주 걸고 있어. 잠시 후 다시 해줘."),
  friendLimiter = mkLimiter(60 * 60 * 1000, 40, "친구 요청을 너무 많이 보냈어. 잠시 후 다시 해줘."),
  groupLimiter = mkLimiter(60 * 60 * 1000, 10, "그룹을 너무 많이 만들었어. 잠시 후 다시 해줘."),
  pushLimiter = mkLimiter(60 * 60 * 1000, 30, "요청이 너무 많아. 잠시 후 다시 해줘.");
// 성공한 요청은 세지 않는다. 같은 와이파이/프록시 IP를 쓰는 사용자들이 서로의 로그인 한도를 소모하지 않게 한다.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "요청이 너무 많아. 잠시 후 다시 시도해 줘." },
});
const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "인증 요청이 너무 많아. 잠시 후 다시 시도해 줘." },
});
const emailOtpReady = mailer.ready;
const signupLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "가입 시도가 너무 많아. 잠시 후 다시 시도해 줘." },
});
const challengeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "요청이 너무 많아. 잠시 후 다시 시도해 줘." },
});
const adminEmails = new Set(
  (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean),
);
const reportLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "신고를 너무 많이 보냈어. 잠시 후 다시 시도해 줘." },
});
const TERMS_VERSION = "2026-11-29",
  PRIVACY_VERSION = "2026-12-11",
  APP_VERSION = "4.9.0",
  CONTACT_EMAIL = (process.env.CONTACT_EMAIL || "").trim();
if (production && !CONTACT_EMAIL)
  console.warn(
    "[경고] CONTACT_EMAIL 환경변수가 없어서 약관/개인정보 처리방침에 문의 이메일이 표시되지 않아. 공개 전에 꼭 설정해 줘.",
  );
if (production && !adminEmails.size)
  console.warn("[경고] ADMIN_EMAILS 환경변수가 없어서 신고를 처리할 운영자 계정이 없어.");
async function sendLoginCode(to, code, kind = "login") {
  if (!emailOtpReady)
    throw new Error(
      "이메일 인증 발송 설정이 필요해. RESEND_API_KEY 또는 BREVO_API_KEY와 MAIL_FROM을 서버 환경변수에 등록해 줘.",
    );
  return mailer.send({
    to,
    kind,
    subject: "MySocial 로그인 인증번호",
    html: `<div style="font-family:Arial,sans-serif"><h2>MySocial 로그인 인증</h2><p>아래 인증번호를 입력해 줘.</p><p style="font-size:30px;font-weight:bold;letter-spacing:8px">${code}</p><p>인증번호는 5분 동안 유효해. 본인이 요청하지 않았다면 이 메일을 무시해 줘.</p></div>`,
  });
}
async function sendExistingAccountNotice(to) {
  if (!emailOtpReady) return;
  return mailer.send({
    to,
    kind: "notice",
    subject: "MySocial 가입 시도 안내",
    html: `<div style="font-family:Arial,sans-serif"><h2>이미 MySocial 계정이 있어요</h2><p>이 이메일로 가입을 시도했지만 이미 계정이 있어. 로그인 화면에서 비밀번호를 입력한 뒤 인증번호를 받아 줘.</p><p>본인이 요청하지 않았다면 이 메일을 무시해도 돼.</p></div>`,
  });
}
// 프로필에는 허용한 필드만 남긴다(저장할 때도, 내보낼 때도). 예전에 저장된 쓰레기 값도 여기서 걸러진다.
const cleanProfile = (p) => {
  p = p && typeof p === "object" && !Array.isArray(p) ? p : {};
  return {
    bio: clean(p.bio, 160),
    avatar_emoji: clean(p.avatar_emoji, 8),
    theme: Number.isInteger(p.theme) && p.theme >= 0 && p.theme <= 5 ? p.theme : 0,
  };
};
// 반응은 진짜 이모지만 허용한다(HTML/문자 주입 방지).
const EMOJI_ONLY =
    /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|[\u200d\ufe0f\u20e3#*0-9])+$/u,
  EMOJI_HAS = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;
const cleanEmoji = (v) => {
  if (typeof v !== "string") return "";
  const t = v.trim();
  return t.length > 0 && t.length <= 16 && EMOJI_ONLY.test(t) && EMOJI_HAS.test(t) ? t : "";
};
const safe = (u) => ({
  id: u.id,
  email: u.email,
  display_name: u.display_name,
  role: u.role,
  profile: cleanProfile(u.profile),
});
// 다른 사용자에게 보여주는 공개용 정보: 이메일은 절대 포함하지 않는다.
const pub = (u) => ({ id: u.id, display_name: u.display_name, role: u.role, profile: cleanProfile(u.profile) });
const groupView = (g) => ({
  id: g.id,
  name: g.name,
  owner: g.owner,
  members: Array.isArray(g.members) ? [...g.members] : [],
  created_at: g.created_at,
});
const blockedEither = (a, b) =>
  db.blocks.some((x) => (x.owner === a && x.target === b) || (x.owner === b && x.target === a));
const isOwnMediaUrl = (u) =>
  typeof u === "string" &&
  u.length <= 300 &&
  (/^\/uploads\/[0-9a-f-]{36}\.[a-z0-9]{2,5}$/.test(u) ||
    (cloudinaryEnabled &&
      !!process.env.CLOUDINARY_CLOUD_NAME &&
      u
        .toLowerCase()
        .startsWith(("https://res.cloudinary.com/" + process.env.CLOUDINARY_CLOUD_NAME + "/").toLowerCase())));
function destroyMedia(url) {
  if (typeof url === "string" && /^\/uploads\/[0-9a-f-]{36}\.[a-z0-9]{2,5}$/.test(url)) {
    fs.unlink(path.join(PUB, "uploads", path.basename(url)), () => {});
    return;
  }
  if (!cloudinaryEnabled || typeof url !== "string") return;
  const full = url.match(/^https:\/\/res\.cloudinary\.com\/[^/]+\/(image|video|raw)\//),
    pathPart = publicIdFromAnyUrl(url);
  if (!full || !pathPart) return;
  const publicId = full[1] === "raw" ? pathPart : pathPart.replace(/\.[^./]+$/, "");
  const type = url.includes("/authenticated/") ? "authenticated" : url.includes("/private/") ? "private" : "upload";
  cloudinary.uploader
    .destroy(publicId, { resource_type: full[1], type })
    .catch((e) => console.error("미디어 삭제 실패:", e.message));
}
// 같은 파일 주소를 다른 메시지/릴스/메모가 쓰고 있으면 지우지 않는다.
const mediaInUse = async (url, exceptId) =>
  (await messages.urlInUse(url, exceptId || "")) ||
  db.reels.some((r) => r.url === url) ||
  db.selfMessages.some((m) => m.file && m.file.url === url);
// 삭제된 메시지는 첨부파일/반응을 내려주지 않는다. (예전에 삭제된 데이터도 가려진다)
const publicMessage = (m) => (m.deleted_at ? { ...m, file: null, reactions: [] } : m);
async function auth(q, s, run) {
  q.user = db.users.find((u) => u.id === q.session.uid);
  if (!q.user) return s.status(401).json({ error: "로그인이 필요해." });
  if (q.user.suspended) return s.status(403).json({ error: "이용이 정지된 계정이야." });
  const allowlisted = adminEmails.has(q.user.email) && q.user.email_verified === true;
  const granted = !!q.user.admin_granted_by;
  const shouldAdmin = allowlisted || granted;
  try {
    if ((q.user.role === "admin") !== shouldAdmin) {
      const previousRole = q.user.role;
      q.user.role = shouldAdmin ? "admin" : "user";
      try {
        await save("users");
      } catch (e) {
        q.user.role = previousRole;
        throw e;
      }
    }
    return await run();
  } catch (e) {
    console.error("인증된 요청 처리 실패:", e);
    if (!s.headersSent) return s.status(500).json({ error: "요청을 처리하지 못했어." });
  }
}
const adminOnly = (q, s, fn) =>
  auth(q, s, async () => (q.user.role === "admin" ? fn() : s.status(403).json({ error: "운영자만 쓸 수 있어." })));
app.get("/api/health", (q, s) =>
  s.json({
    ok: true,
    ready: writerReady,
    version: APP_VERSION,
    storage: pool ? "postgresql" : "local-json",
    media: cloudinaryEnabled ? "cloudinary" : "local-disk",
    mail: mailer.ready ? mailer.providers : [],
    mailBudget: mailer.ready ? mailer.budget() : null,
  }),
);
app.get("/api/auth/config", (q, s) =>
  s.json({
    emailOtp: emailOtpReady,
    mailProviders: mailer.providers,
    turnstileSiteKey: turnstile.siteKey,
    pow: !turnstile.siteKey,
  }),
);
// 캡차(Turnstile) 키가 없을 때 가입 요청에 붙이는 연산 챌린지. 외부 계정이 필요 없다.
app.get("/api/auth/challenge", challengeLimiter, (q, s) => {
  const c = signupPow.issue();
  if (!c) return s.status(503).json({ error: "잠시 후 다시 시도해 줘." });
  s.json(c);
});
const otpSendAt = new Map();
// async 핸들러에서 예외가 나면 요청이 매달리지 않도록 500 JSON으로 마무리한다.
const guard = (fn) => (q, s, n) =>
  Promise.resolve(fn(q, s, n)).catch((e) => {
    console.error("요청 처리 실패:", (e && e.message) || e);
    if (!s.headersSent) s.status(500).json({ error: "요청을 처리하지 못했어." });
  });
const regen = (q) => new Promise((res, rej) => q.session.regenerate((e) => (e ? rej(e) : res())));
const saveSess = (q) => new Promise((res, rej) => q.session.save((e) => (e ? rej(e) : res())));
// 기기 토큰: 같은 기기에서 다음 로그인은 이메일 OTP를 건너뛴다. (메일 한도 절약)
// 운영자 계정은 2단계 인증을 계속 요구한다.
const TRUSTED_DEVICE_DAYS = (() => {
  const n = Number.parseInt(process.env.MAIL_TRUSTED_DEVICE_DAYS || "", 10);
  return Number.isFinite(n) && n > 0 && n <= 400 ? n : 180;
})();
function issueTrustedToken(u) {
  if (!u || u.role === "admin") return null;
  try {
    return trustedDevices.issueToken(db.trustedDevices, { userId: u.id, ttlDays: TRUSTED_DEVICE_DAYS });
  } catch (e) {
    console.error("기기 토큰 발급 실패:", e.message);
    return null;
  }
}
async function finishSession(q, u, remember) {
  await regen(q);
  q.session.uid = u.id;
  if (remember === false) {
    q.session.cookie.originalMaxAge = null;
    q.session.cookie.maxAge = null;
  } else {
    q.session.cookie.originalMaxAge = REMEMBER_MS;
    q.session.cookie.maxAge = REMEMBER_MS;
  }
  await saveSess(q);
}
const newCode = () => String(crypto.randomInt(0, 1000000)).padStart(6, "0");
const hashCode = (c) => crypto.createHash("sha256").update(c).digest("hex");
// 가입: 이메일로 인증번호를 보내고, 인증을 통과해야 계정이 만들어진다(이메일 선점/운영자 이메일 가로채기 방지).
app.post("/api/register", signupLimiter, authLimiter, guard(async (q, s) => {
  const email = clean(q.body.email, 120).toLowerCase(),
    pw = typeof q.body.password === "string" ? q.body.password : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return s.status(400).json({ error: "이메일을 확인해 줘." });
  // bcrypt는 72바이트에서 자르므로 글자 수가 아니라 UTF-8 바이트로 제한한다.
  if (pw.length < 8 || Buffer.byteLength(pw, "utf8") > 72)
    return s.status(400).json({ error: "비밀번호는 8자 이상, 72바이트 이하여야 해. (한글은 약 24자까지)" });
  // 나이 검증에만 쓰고 생년월일 자체는 저장하지 않는다.
  const birthDate = clean(q.body.birthDate, 10),
    age = ageOn(birthDate);
  if (age === null || age > 120) return s.status(400).json({ error: "생년월일을 정확히 입력해 줘." });
  if (age < 14) return s.status(400).json({ error: "만 14세 이상만 가입할 수 있어." });
  if (q.body.agreeTerms !== true)
    return s.status(400).json({ error: "이용약관·개인정보 처리방침에 동의해야 가입할 수 있어." });
  if (!emailOtpReady)
    return s.status(503).json({
      error:
        "회원가입 이메일 인증 설정이 필요해. RESEND_API_KEY 또는 BREVO_API_KEY와 MAIL_FROM을 서버 환경변수에 등록해 줘.",
    });
  if (!(await turnstile.verify(q.body.turnstileToken, q.ip)))
    return s.status(400).json({ error: "보안 확인에 실패했어. 새로고침 후 다시 시도해 줘." });
  if (!turnstile.siteKey && !signupPow.verify(q.body.powToken, q.body.powNonce))
    return s.status(400).json({ error: "보안 확인에 실패했어. 새로고침 후 다시 시도해 줘." });
  if (Date.now() - (otpSendAt.get(email) || 0) < 60000)
    return s.status(429).json({ error: "인증번호는 1분에 한 번만 보낼 수 있어." });
  // 계정 존재 여부를 응답으로 알려주지 않는다. 둘 다 같은 202/문구를 돌려준다.
  const accountExists = db.users.some((u) => u.email === email);
  const passwordHash = await bcrypt.hash(pw, 12),
    code = newCode();
  try {
    if (accountExists) await sendExistingAccountNotice(email);
    else await sendLoginCode(email, code, "signup");
  } catch (e) {
    return s.status(503).json({ error: e.message });
  }
  if (otpSendAt.size > 5000) otpSendAt.clear();
  otpSendAt.set(email, Date.now());
  q.session.uid = null;
  q.session.loginChallenge = accountExists
    ? {
        kind: "register",
        existing: true,
        email,
        display_name: "",
        attemptId: crypto.randomUUID(),
        codeHash: hashCode(code),
        expiresAt: Date.now() + 5 * 60 * 1000,
        lastSentAt: Date.now(),
      }
    : {
        kind: "register",
        email,
        passwordHash,
        display_name: clean(q.body.displayName, 30) || email.split("@")[0],
        terms_version: TERMS_VERSION,
        terms_agreed_at: now(),
        attemptId: crypto.randomUUID(),
        codeHash: hashCode(code),
        expiresAt: Date.now() + 5 * 60 * 1000,
        lastSentAt: Date.now(),
      };
  s.status(202).json({
    ok: true,
    requiresEmailVerification: true,
    message: "입력한 이메일로 안내 메일을 보냈어. 메일 내용을 확인하고 5분 안에 인증번호를 입력해 줘.",
  });
}));
app.post("/api/login", authLimiter, guard(async (q, s) => {
  const loginEmail = clean(q.body.email, 120).toLowerCase();
  let u = db.users.find((x) => String(x.email || "").toLowerCase() === loginEmail);
  if (
    !(await bcrypt.compare(
      typeof q.body.password === "string" ? q.body.password : "",
      u ? u.passwordHash : DUMMY_HASH,
    )) ||
    !u
  )
    return s.status(401).json({ error: "이메일 또는 비밀번호가 맞지 않아." });
  if (u.suspended) return s.status(403).json({ error: "이용이 정지된 계정이야." });
  // 이미 인증한 기기면 메일을 보내지 않고 바로 로그인한다. (비밀번호는 위에서 확인됨)
  const deviceToken = clean(q.body.deviceToken, 200);
  if (u.role !== "admin" && deviceToken) {
    const trusted = trustedDevices.findToken(db.trustedDevices, { userId: u.id, token: deviceToken });
    if (trusted) {
      trustedDevices.revokeToken(db.trustedDevices, trusted);
      const fresh = issueTrustedToken(u);
      await save("trustedDevices");
      await finishSession(q, u, q.body.remember);
      return s.json({ user: safe(u), ...(fresh ? { deviceToken: fresh } : {}) });
    }
  }
  if (!emailOtpReady)
    return s.status(503).json({
      error:
        "2단계 이메일 인증이 아직 설정되지 않았어. 운영자가 RESEND_API_KEY(또는 BREVO_API_KEY)와 MAIL_FROM을 등록해야 로그인할 수 있어.",
    });
  const code = newCode();
  try {
    await sendLoginCode(u.email, code);
  } catch (e) {
    return s.status(503).json({ error: e.message });
  }
  q.session.uid = null;
  q.session.loginChallenge = {
    kind: "login",
    userId: u.id,
    remember: q.body.remember !== false,
    attemptId: crypto.randomUUID(),
    codeHash: hashCode(code),
    expiresAt: Date.now() + 5 * 60 * 1000,
    lastSentAt: Date.now(),
  };
  s.json({
    ok: true,
    requiresEmailVerification: true,
    message: "인증번호를 가입된 이메일로 보냈어. 5분 안에 입력해 줘.",
  });
}));
app.post("/api/login/verify", otpLimiter, guard(async (q, s) => {
  const c = q.session.loginChallenge;
  if (!c) return s.status(400).json({ error: "진행 중인 인증이 없어. 다시 시작해 줘." });
  if (Date.now() > c.expiresAt) {
    delete q.session.loginChallenge;
    return s.status(400).json({ error: "인증번호가 만료됐어. 다시 시작해 줘." });
  }
  // 세션 사본이 여러 요청에 생겨도 서버 저장소에서 원자적으로 센다.
  const gate = await otpAttempts.hit(c.attemptId || q.sessionID, 5, 5 * 60 * 1000);
  if (!gate.allowed) {
    delete q.session.loginChallenge;
    return s.status(429).json({ error: "인증번호 입력 횟수를 초과했어. 다시 시작해 줘." });
  }
  const code = clean(q.body.code, 6),
    a = Buffer.from(hashCode(code)),
    b = Buffer.from(c.codeHash);
  if (!/^\d{6}$/.test(code) || a.length !== b.length || !crypto.timingSafeEqual(a, b))
    return s.status(401).json({ error: "인증번호가 올바르지 않아." });
  let u;
  if (c.kind === "register") {
    if (db.users.some((x) => x.email === c.email)) {
      delete q.session.loginChallenge;
      return s.status(400).json({ error: "인증을 완료할 수 없어. 로그인 화면에서 다시 시도해 줘." });
    }
    u = {
      id: id(),
      email: c.email,
      passwordHash: c.passwordHash,
      display_name: c.display_name,
      role: "user",
      profile: { bio: "", avatar_emoji: "", theme: 0 },
      email_verified: true,
      terms_version: c.terms_version,
      terms_agreed_at: c.terms_agreed_at,
      created_at: now(),
    };
    db.users.push(u);
    await save("users");
  } else {
    u = db.users.find((x) => x.id === c.userId);
    if (!u || u.suspended) {
      delete q.session.loginChallenge;
      return s.status(401).json({ error: "계정을 확인할 수 없어. 다시 로그인해 줘." });
    }
    if (!u.email_verified) {
      u.email_verified = true;
      await save("users");
    }
  }
  otpAttempts.reset(c.attemptId);
  await finishSession(q, u, c.remember);
  const deviceToken = issueTrustedToken(u);
  if (deviceToken) await save("trustedDevices");
  s.json({ user: safe(u), ...(deviceToken ? { deviceToken } : {}) });
}));
app.post("/api/login/resend", otpLimiter, guard(async (q, s) => {
  const c = q.session.loginChallenge;
  if (!c) return s.status(400).json({ error: "진행 중인 인증이 없어. 다시 시작해 줘." });
  if (Date.now() - c.lastSentAt < 60 * 1000)
    return s.status(429).json({ error: "인증번호는 1분 후에 다시 보낼 수 있어." });
  let to;
  if (c.kind === "register") to = c.email;
  else {
    const u = db.users.find((x) => x.id === c.userId);
    if (!u || u.suspended) {
      delete q.session.loginChallenge;
      return s.status(404).json({ error: "계정을 찾을 수 없어." });
    }
    to = u.email;
  }
  const code = newCode();
  try {
    if (c.kind === "register" && c.existing) await sendExistingAccountNotice(to);
    else await sendLoginCode(to, code, c.kind === "register" ? "signup" : "login");
  } catch (e) {
    return s.status(503).json({ error: e.message });
  }
  otpAttempts.reset(c.attemptId);
  c.attemptId = crypto.randomUUID();
  c.codeHash = hashCode(code);
  c.expiresAt = Date.now() + 5 * 60 * 1000;
  c.lastSentAt = Date.now();
  s.json({ ok: true, message: "새 인증번호를 이메일로 보냈어." });
}));
app.post("/api/logout", (q, s) => q.session.destroy(() => s.json({ ok: true })));
app.get("/api/me", (q, s) => auth(q, s, async () => s.json({ user: safe(q.user) })));
app.get("/api/push/public-key", (q, s) =>
  s.json({ enabled: vapidReady, publicKey: vapidReady ? process.env.VAPID_PUBLIC_KEY : null }),
);
app.get("/api/rtc/config", (q, s) =>
  auth(q, s, async () => {
    try {
      const iceServers = buildIceServers({
        turnUrls: process.env.TURN_URLS,
        turnSecret: process.env.TURN_SECRET,
        turnUsername: process.env.TURN_USERNAME,
        turnCredential: process.env.TURN_CREDENTIAL,
        userId: q.user.id,
      });
      s.json({ iceServers });
    } catch (e) {
      if (e.code === "METERED_TURN_CREDENTIALS_REQUIRED") return s.status(503).json({ error: e.code });
      throw e;
    }
  }),
);
app.post("/api/push/subscribe", pushLimiter, (q, s) =>
  auth(q, s, async () => {
    if (!vapidReady) return s.status(503).json({ error: "서버 푸시 설정이 아직 완료되지 않았어." });
    const sub = q.body.subscription;
    if (
      !sub ||
      !pushEndpointOk(sub.endpoint) ||
      !sub.keys ||
      typeof sub.keys.p256dh !== "string" ||
      sub.keys.p256dh.length > 200 ||
      typeof sub.keys.auth !== "string" ||
      sub.keys.auth.length > 100
    )
      return s.status(400).json({ error: "푸시 구독 정보가 올바르지 않아." });
    if (
      db.pushSubscriptions.filter((x) => x.user === q.user.id && x.subscription?.endpoint !== sub.endpoint).length >= 10
    )
      return s.status(400).json({ error: "푸시를 등록한 기기가 너무 많아." });
    db.pushSubscriptions = db.pushSubscriptions.filter(
      (x) => !(x.user === q.user.id && x.subscription?.endpoint === sub.endpoint),
    );
    db.pushSubscriptions.push({ id: id(), user: q.user.id, subscription: sub, created_at: now() });
    await save("pushSubscriptions");
    s.json({ ok: true });
  }),
);
app.delete("/api/push/subscribe", (q, s) =>
  auth(q, s, async () => {
    const endpoint = q.body.endpoint;
    db.pushSubscriptions = db.pushSubscriptions.filter(
      (x) => !(x.user === q.user.id && x.subscription?.endpoint === endpoint),
    );
    await save("pushSubscriptions");
    s.json({ ok: true });
  }),
);
// Native device registration: FCM token for Android/iOS alerts and APNs VoIP token for iOS calls.
app.get("/api/native/status", (q, s) =>
  s.json({
    firebase: !!firebaseApp,
    projectId: firebaseApp?.options?.projectId || firebaseApp?.options?.credential?.projectId || null,
    apns: !!apnProvider,
    voipConfigured: !!(apnProvider && process.env.IOS_BUNDLE_ID),
  }),
);
app.post("/api/native/register", pushLimiter, (q, s) =>
  auth(q, s, async () => {
    const platform = clean(q.body.platform, 10),
      token = clean(q.body.token, 4096),
      voipToken = clean(q.body.voipToken, 4096);
    if (!["android", "ios"].includes(platform) || !token)
      return s.status(400).json({ error: "기기 플랫폼 또는 푸시 토큰이 올바르지 않아." });
    // A native token belongs to one current account/device registration. Reassign stale ownership
    // after logout/account switching instead of sending notifications to the previous account.
    db.deviceTokens = db.deviceTokens.filter((x) => !(x.platform === platform && x.token === token));
    const samePlatform = db.deviceTokens.filter((x) => x.user === q.user.id && x.platform === platform);
    if (samePlatform.length >= 10) {
      const drop = new Set(samePlatform.slice(0, samePlatform.length - 9).map((x) => x.id));
      db.deviceTokens = db.deviceTokens.filter((x) => !drop.has(x.id));
    }
    db.deviceTokens.push({
      id: id(),
      user: q.user.id,
      platform,
      token,
      voipToken: platform === "ios" ? voipToken : null,
      created_at: now(),
      updated_at: now(),
    });
    await save("deviceTokens");
    s.json({ ok: true, platform, voipRegistered: platform === "ios" && !!voipToken });
  }),
);
// PushKit token arrives independently from the regular APNs token; attach it to this user's iOS device.
app.post("/api/native/voip-token", (q, s) =>
  auth(q, s, async () => {
    const token = clean(q.body.token, 4096),
      voipToken = clean(q.body.voipToken, 4096);
    if (!token || !voipToken) return s.status(400).json({ error: "APNs 기기 토큰과 VoIP 토큰이 필요해." });
    const device = db.deviceTokens.find((x) => x.user === q.user.id && x.platform === "ios" && x.token === token);
    if (!device) return s.status(404).json({ error: "먼저 일반 iOS 푸시 토큰을 등록해 줘." });
    device.voipToken = voipToken;
    device.updated_at = now();
    await save("deviceTokens");
    s.json({ ok: true, voipRegistered: true });
  }),
);
app.post("/api/native/unregister", (q, s) =>
  auth(q, s, async () => {
    const token = clean(q.body.token, 4096);
    db.deviceTokens = db.deviceTokens.filter((x) => !(x.user === q.user.id && x.token === token));
    await save("deviceTokens");
    s.json({ ok: true });
  }),
);
app.get("/api/alarms", (q, s) =>
  auth(q, s, async () =>
    s.json({ alarms: db.alarms.filter((a) => a.user === q.user.id).sort((a, b) => a.fireAt.localeCompare(b.fireAt)) }),
  ),
);
app.post("/api/alarms", (q, s) =>
  auth(q, s, async () => {
    if (db.alarms.filter((a) => a.user === q.user.id).length >= 100)
      return s.status(400).json({ error: "알람은 최대 100개까지 설정할 수 있어." });
    const fireAt = new Date(q.body.fireAt);
    if (!Number.isFinite(fireAt.getTime()) || fireAt.getTime() < Date.now() - 60000)
      return s.status(400).json({ error: "알람 시간을 다시 확인해 줘." });
    const a = {
      id: id(),
      user: q.user.id,
      label: clean(q.body.label, 80) || "알람",
      fireAt: fireAt.toISOString(),
      repeat: !!q.body.repeat,
      created_at: now(),
    };
    db.alarms.push(a);
    await save("alarms");
    s.status(201).json({ alarm: a, pushEnabled: vapidReady });
  }),
);
app.delete("/api/alarms/:aid", (q, s) =>
  auth(q, s, async () => {
    const i = db.alarms.findIndex((a) => a.id === q.params.aid && a.user === q.user.id);
    if (i < 0) return s.status(404).json({ error: "알람을 찾을 수 없어." });
    db.alarms.splice(i, 1);
    await save("alarms");
    s.json({ ok: true });
  }),
);

app.patch("/api/profile", (q, s) =>
  auth(q, s, async () => {
    q.user.display_name = clean(q.body.display_name, 30) || q.user.display_name;
    const incoming =
      q.body.profile && typeof q.body.profile === "object" && !Array.isArray(q.body.profile) ? q.body.profile : {};
    q.user.profile = cleanProfile({ ...cleanProfile(q.user.profile), ...incoming });
    await save("users");
    s.json({ user: safe(q.user) });
  }),
);
app.get("/api/users", (q, s) =>
  auth(q, s, async () => {
    const term = clean(q.query.search, 40).toLocaleLowerCase();
    if (!term) return s.json({ users: [] });
    const matches = db.users
      .filter(
        (u) =>
          u.id !== q.user.id &&
          !u.suspended &&
          !blockedEither(q.user.id, u.id) &&
          String(u.display_name || "")
            .toLocaleLowerCase()
            .includes(term),
      )
      .slice(0, 30)
      .map((u) => ({ ...pub(u), friend: areFriends(db.friends, q.user.id, u.id) }));
    s.json({ users: matches });
  }),
);
app.get("/api/messages/:uid", (q, s) =>
  auth(q, s, async () => {
    if (q.query.read === "1") await messages.markDirectRead(q.user.id, q.params.uid);
    const a = await messages.listDirect(q.user.id, q.params.uid);
    s.json({ messages: a.map(publicMessage) });
  }),
);
// 최근 대화 목록: 사용자마다 따로 요청하지 않고 한 번에 내려준다. (읽음 처리 안 함)
app.get("/api/conversations", (q, s) =>
  auth(q, s, async () => {
    const me = q.user.id,
      { last, incoming } = await messages.conversationSummaries(me);
    const ok = new Set(
      db.users.filter((u) => !u.suspended && u.id !== me && !blockedEither(me, u.id)).map((u) => u.id),
    );
    const rows = [...last.entries()]
      .filter(([other]) => ok.has(other))
      .map(([other, m]) => ({
        user: other,
        person: pub(db.users.find((u) => u.id === other)),
        last: publicMessage(m),
        lastIncoming: incoming.has(other) ? publicMessage(incoming.get(other)) : null,
        _t: new Date(m.created_at || 0).getTime(),
      }));
    rows.sort((a, b) => b._t - a._t);
    s.json({ conversations: rows.map(({ _t, ...r }) => r) });
  }),
);
app.post("/api/messages", msgLimiter, (q, s) =>
  auth(q, s, async () => {
    let to = clean(q.body.to, 100),
      content = clean(q.body.content);
    if (!db.users.some((u) => u.id === to)) return s.status(404).json({ error: "사용자를 찾을 수 없어." });
    if (blockedEither(q.user.id, to)) return s.status(403).json({ error: "메시지를 보낼 수 없어." });
    if (!areFriends(db.friends, q.user.id, to))
      return s.status(403).json({ error: "친구가 된 후에만 메시지를 보낼 수 있어." });
    if (!content && !q.body.file) return s.status(400).json({ error: "메시지를 입력해 줘." });
    let file =
      q.body.file &&
      typeof q.body.file === "object" &&
      typeof q.body.file.url === "string" &&
      isOwnMediaUrl(q.body.file.url)
        ? { url: q.body.file.url.slice(0, 300), name: clean(q.body.file.name, 180) }
        : null;
    let m = await messages.insert("messages", {
      id: id(),
      from: q.user.id,
      to,
      content,
      file,
      reactions: [],
      created_at: now(),
      read_at: null,
    });
    sendPush(to, {
      kind: "message",
      title: q.user.display_name || "새 메시지",
      body: clean(content, 180) || "사진 또는 파일이 도착했어.",
      url: "/app",
      tag: "message-" + m.id,
      requireInteraction: false,
      sender: q.user.display_name || "MySocial 친구",
    });
    s.status(201).json({ message: m });
  }),
);
app.patch("/api/messages/:mid", (q, s) =>
  auth(q, s, async () => {
    let m = await messages.getOne("messages", q.params.mid);
    if (!m || m.from !== q.user.id) return s.status(404).json({ error: "메시지를 찾을 수 없어." });
    if (m.deleted_at) return s.status(400).json({ error: "삭제된 메시지는 수정할 수 없어." });
    let content = clean(q.body.content);
    if (!content) return s.status(400).json({ error: "메시지를 입력해 줘." });
    if (Date.now() - new Date(m.created_at).getTime() > 15 * 60 * 1000)
      return s.status(403).json({ error: "메시지는 전송 후 15분까지만 수정할 수 있어." });
    m = await messages.update("messages", m.id, { content, edited_at: now() });
    s.json({ message: m });
  }),
);
app.delete("/api/messages/:mid", (q, s) =>
  auth(q, s, async () => {
    let m = await messages.getOne("messages", q.params.mid);
    if (!m || m.from !== q.user.id) return s.status(404).json({ error: "메시지가 없어." });
    if (m.deleted_at) return s.json({ ok: true });
    const fileUrl = m.file && m.file.url;
    await messages.update("messages", m.id, {
      file: null,
      reactions: [],
      deleted_at: now(),
      content: "삭제된 메시지입니다",
    });
    if (fileUrl && !(await mediaInUse(fileUrl, m.id))) destroyMedia(fileUrl);
    s.json({ ok: true });
  }),
);
app.post("/api/messages/:mid/react", (q, s) =>
  auth(q, s, async () => {
    let col = "messages",
      m = await messages.getOne("messages", q.params.mid);
    if (m && m.from !== q.user.id && m.to !== q.user.id) m = null;
    if (!m) {
      col = "groupMessages";
      m = await messages.getOne("groupMessages", q.params.mid);
      if (m && !db.groups.some((g) => g.id === m.group && g.members.includes(q.user.id))) m = null;
    }
    if (!m) return s.status(404).json({ error: "메시지가 없어." });
    let e = cleanEmoji(q.body.emoji);
    if (!e) return s.status(400).json({ error: "이모지만 보낼 수 있어." });
    const result = await messages.toggleReaction(col, m.id, q.user.id, e);
    if (!result) return s.status(404).json({ error: "메시지가 없어." });
    if (result.error === "too-many") return s.status(400).json({ error: "반응을 너무 많이 달았어." });
    s.json({ reactions: result.reactions });
  }),
);
app.get("/api/friends", (q, s) =>
  auth(q, s, async () => {
    const friendships = db.friends.filter((f) => f.from === q.user.id || f.to === q.user.id);
    const ids = new Set(friendships.map((f) => (f.from === q.user.id ? f.to : f.from)));
    const people = db.users.filter((u) => ids.has(u.id) && !u.suspended && !blockedEither(q.user.id, u.id)).map(pub);
    s.json({ friendships, users: people });
  }),
);
app.post("/api/friends/:uid", friendLimiter, (q, s) =>
  auth(q, s, async () => {
    if (
      q.params.uid === q.user.id ||
      !db.users.some((u) => u.id === q.params.uid) ||
      blockedEither(q.user.id, q.params.uid)
    )
      return s.status(400).json({ error: "친구 요청을 보낼 수 없어." });
    let f = db.friends.find(
      (x) => (x.from === q.user.id && x.to === q.params.uid) || (x.to === q.user.id && x.from === q.params.uid),
    );
    if (f) {
      if (f.status === "rejected" && f.to === q.user.id) {
        // 내가 거절했던 상대에게 먼저 요청하는 경우: 자동 수락이 아니라 새 요청으로 바꾼다.
        f.from = q.user.id;
        f.to = q.params.uid;
        f.status = "pending";
      } else if (f.to === q.user.id) f.status = "accepted";
      else return s.status(409).json({ error: "이미 친구 요청을 보냈어." });
    } else {
      f = { id: id(), from: q.user.id, to: q.params.uid, status: "pending" };
      db.friends.push(f);
    }
    await save("friends");
    s.json({ friendship: f });
  }),
);
app.get("/api/groups", (q, s) =>
  auth(q, s, async () => {
    const groups = db.groups.filter((g) => g.members.includes(q.user.id)).map(groupView);
    const invites = db.groups
      .map((g) => {
        const inv = (g.invites || []).find((i) => i.user === q.user.id);
        if (!inv) return null;
        const owner = db.users.find((u) => u.id === g.owner),
          by = db.users.find((u) => u.id === inv.invited_by);
        return {
          id: g.id,
          name: g.name,
          owner: g.owner,
          ownerName: owner ? owner.display_name : "",
          invited_by: inv.invited_by,
          invitedByName: by ? by.display_name : "",
          created_at: inv.created_at,
        };
      })
      .filter(Boolean);
    s.json({ groups, invites });
  }),
);
app.post("/api/groups", groupLimiter, (q, s) =>
  auth(q, s, async () => {
    let name = clean(q.body.name, 40);
    if (!name) return s.status(400).json({ error: "그룹 이름을 입력해 줘." });
    let requested = Array.isArray(q.body.members) ? q.body.members.filter((v) => typeof v === "string") : [];
    const invited = [...new Set(requested)]
        .filter(
          (v) =>
            v !== q.user.id &&
            db.users.some((u) => u.id === v && !u.suspended) &&
            areFriends(db.friends, q.user.id, v) &&
            !blockedEither(q.user.id, v),
        )
        .slice(0, 49),
      g = {
        id: id(),
        name,
        owner: q.user.id,
        members: [q.user.id],
        invites: createInvites(invited, q.user.id, now()),
        created_at: now(),
      };
    db.groups.push(g);
    await save("groups");
    for (const uid of invited)
      sendPush(uid, {
        kind: "group-invite",
        title: "👥 그룹 초대",
        body: `${q.user.display_name || "친구"} 님이 '${name}' 그룹에 초대했어. 수락하면 참여돼.`,
        url: "/app",
        tag: "group-invite-" + g.id,
      });
    s.status(201).json({ group: groupView(g) });
  }),
);
app.post("/api/groups/:gid/invite", friendLimiter, (q, s) =>
  auth(q, s, async () => {
    const g = db.groups.find((x) => x.id === q.params.gid && x.owner === q.user.id);
    if (!g) return s.status(403).json({ error: "그룹을 만든 사람만 초대할 수 있어." });
    const uid = clean(q.body.user, 100);
    if (!uid || uid === q.user.id || g.members.includes(uid) || (g.invites || []).some((i) => i.user === uid))
      return s.status(400).json({ error: "이미 참여 중이거나 초대한 사용자야." });
    if (!areFriends(db.friends, q.user.id, uid) || blockedEither(q.user.id, uid))
      return s.status(403).json({ error: "친구만 초대할 수 있어." });
    if (g.members.length + (g.invites || []).length >= 50)
      return s.status(400).json({ error: "그룹 인원이 가득 찼어." });
    g.invites = [...(g.invites || []), ...createInvites([uid], q.user.id, now())];
    await save("groups");
    sendPush(uid, {
      kind: "group-invite",
      title: "👥 그룹 초대",
      body: `${q.user.display_name || "친구"} 님이 '${g.name}' 그룹에 초대했어. 수락하면 참여돼.`,
      url: "/app",
      tag: "group-invite-" + g.id,
    });
    s.status(201).json({ invite: g.invites.find((i) => i.user === uid) });
  }),
);
app.post("/api/groups/:gid/invite/accept", (q, s) =>
  auth(q, s, async () => {
    const g = db.groups.find((x) => x.id === q.params.gid && (x.invites || []).some((i) => i.user === q.user.id));
    if (!g) return s.status(404).json({ error: "받은 초대를 찾을 수 없어." });
    if (blockedEither(q.user.id, g.owner)) return s.status(403).json({ error: "이 그룹에 참여할 수 없어." });
    if (!g.members.includes(q.user.id)) {
      if (g.members.length >= 50) return s.status(400).json({ error: "그룹 인원이 가득 찼어." });
      g.members.push(q.user.id);
    }
    g.invites = g.invites.filter((i) => i.user !== q.user.id);
    await save("groups");
    s.json({ group: groupView(g) });
  }),
);
app.post("/api/groups/:gid/invite/decline", (q, s) =>
  auth(q, s, async () => {
    const g = db.groups.find((x) => x.id === q.params.gid && (x.invites || []).some((i) => i.user === q.user.id));
    if (!g) return s.status(404).json({ error: "받은 초대를 찾을 수 없어." });
    g.invites = g.invites.filter((i) => i.user !== q.user.id);
    await save("groups");
    s.json({ ok: true });
  }),
);
app.get("/api/groups/:gid/messages", (q, s) =>
  auth(q, s, async () => {
    let g = db.groups.find((x) => x.id === q.params.gid && x.members.includes(q.user.id));
    if (!g) return s.status(403).json({ error: "그룹 멤버가 아니야." });
    const blocked = db.blocks
      .filter((b) => b.owner === q.user.id || b.target === q.user.id)
      .map((b) => (b.owner === q.user.id ? b.target : b.owner));
    s.json({ messages: await messages.listGroup(g.id, [...new Set(blocked)]) });
  }),
);
app.post("/api/groups/:gid/messages", msgLimiter, (q, s) =>
  auth(q, s, async () => {
    let g = db.groups.find((x) => x.id === q.params.gid && x.members.includes(q.user.id));
    if (!g) return s.status(403).json({ error: "그룹 멤버가 아니야." });
    let content = clean(q.body.content);
    if (!content) return s.status(400).json({ error: "메시지를 입력해 줘." });
    const m = await messages.insert("groupMessages", {
      id: id(),
      group: g.id,
      sender: q.user.id,
      content,
      reactions: [],
      created_at: now(),
    });
    for (const member of g.members) {
      if (member !== q.user.id && !blockedEither(q.user.id, member))
        sendPush(member, {
          title: "MySocial 그룹 메시지",
          body: m.content.slice(0, 100) || "새 메시지가 도착했어.",
          url: "/app",
          tag: "group-" + g.id,
        });
    }
    s.status(201).json({ message: m });
  }),
);
app.post("/api/groups/:gid/leave", (q, s) =>
  auth(q, s, async () => {
    const g = db.groups.find((x) => x.id === q.params.gid && x.members.includes(q.user.id));
    if (!g) return s.status(404).json({ error: "그룹을 찾을 수 없어." });
    g.members = g.members.filter((m) => m !== q.user.id);
    if (!g.members.length) {
      db.groups = db.groups.filter((x) => x.id !== g.id);
      await messages.deleteGroup(g.id);
    } else if (g.owner === q.user.id) g.owner = g.members[0];
    await save("groups");
    s.json({ ok: true });
  }),
);
app.get("/api/blocks", (q, s) =>
  auth(q, s, async () =>
    s.json({
      blocks: db.blocks
        .filter((b) => b.owner === q.user.id)
        .map((b) => db.users.find((u) => u.id === b.target))
        .filter(Boolean)
        .map(pub),
    }),
  ),
);
app.post("/api/blocks/:uid", (q, s) =>
  auth(q, s, async () => {
    const t = q.params.uid;
    if (t === q.user.id || !db.users.some((u) => u.id === t))
      return s.status(400).json({ error: "차단할 사용자를 확인해 줘." });
    if (!db.blocks.some((b) => b.owner === q.user.id && b.target === t))
      db.blocks.push({ owner: q.user.id, target: t });
    db.friends = db.friends.filter(
      (f) => !((f.from === q.user.id && f.to === t) || (f.from === t && f.to === q.user.id)),
    );
    await save("blocks");
    await save("friends");
    s.json({ ok: true });
  }),
);
app.delete("/api/blocks/:uid", (q, s) =>
  auth(q, s, async () => {
    db.blocks = db.blocks.filter((b) => !(b.owner === q.user.id && b.target === q.params.uid));
    await save("blocks");
    s.json({ ok: true });
  }),
);
app.post("/api/reports", reportLimiter, (q, s) =>
  auth(q, s, async () => {
    const target = clean(q.body.userId, 100),
      reason = clean(q.body.reason, 500);
    if (!target || target === q.user.id || !db.users.some((u) => u.id === target))
      return s.status(400).json({ error: "신고할 사용자를 확인해 줘." });
    if (!reason) return s.status(400).json({ error: "신고 사유를 입력해 줘." });
    db.reports.push({
      id: id(),
      reporter: q.user.id,
      reported: target,
      reelId: clean(q.body.reelId, 100) || null,
      reason,
      status: "open",
      created_at: now(),
    });
    await save("reports");
    s.status(201).json({ ok: true });
  }),
);
// 운영자 전용: 신고 목록 확인, 처리 상태 변경, 계정 정지. 1:1 대화 내용은 내려주지 않는다.
app.get("/api/admin/reports", (q, s) =>
  adminOnly(q, s, async () => {
    const nm = (x) => db.users.find((u) => u.id === x)?.display_name || "(탈퇴한 사용자)";
    s.json({
      reports: db.reports
        .slice()
        .reverse()
        .slice(0, 200)
        .map((r) => {
          const target = db.users.find((u) => u.id === r.reported),
            reel = r.reelId ? db.reels.find((x) => x.id === r.reelId) : null;
          return {
            id: r.id,
            reporter: nm(r.reporter),
            reported: nm(r.reported),
            reportedId: r.reported,
            reason: r.reason,
            status: r.status || "open",
            created_at: r.created_at,
            suspended: !!target?.suspended,
            reel: reel ? { id: reel.id, url: reel.url, caption: reel.caption } : null,
          };
        }),
    });
  }),
);
app.patch("/api/admin/reports/:rid", (q, s) =>
  adminOnly(q, s, async () => {
    const r = db.reports.find((x) => x.id === q.params.rid);
    if (!r) return s.status(404).json({ error: "신고를 찾을 수 없어." });
    if (!["open", "resolved", "dismissed"].includes(q.body.status))
      return s.status(400).json({ error: "잘못된 상태야." });
    r.status = q.body.status;
    r.handled_by = q.user.id;
    r.handled_at = now();
    await save("reports");
    await adminAudit(q.user, "report_status_changed", r.id, { status: r.status });
    s.json({ ok: true });
  }),
);

const adminAudit = async (actor, action, target, details = {}) => {
  db.adminLogs.unshift({
    id: id(),
    actor: actor.id,
    actorName: clean(actor.display_name, 40),
    action,
    target: clean(target, 100),
    details,
    created_at: now(),
  });
  db.adminLogs = db.adminLogs.slice(0, 1000);
  try {
    await save("adminLogs");
  } catch (e) {
    console.error("감사 로그 저장 실패:", e.message);
  }
};
app.get("/api/admin/users", (q, s) =>
  adminOnly(q, s, async () => {
    const users = db.users
      .slice()
      .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))
      .map((u) => ({
        id: u.id,
        email: u.email,
        display_name: u.display_name,
        role: u.role,
        suspended: !!u.suspended,
        email_verified: !!u.email_verified,
        created_at: u.created_at || null,
      }));
    s.json({ users });
  }),
);
app.get("/api/admin/reels", (q, s) =>
  adminOnly(q, s, async () => {
    const reels = db.reels
      .slice()
      .reverse()
      .map((r) => ({
        id: r.id,
        userId: r.user,
        author: db.users.find((u) => u.id === r.user)?.display_name || "(탈퇴한 사용자)",
        caption: r.caption || "",
        url: r.url,
        likes: (r.likes || []).length,
        created_at: r.created_at,
      }));
    s.json({ reels });
  }),
);
app.get("/api/admin/logs", (q, s) => adminOnly(q, s, async () => s.json({ logs: db.adminLogs.slice(0, 300) })));
app.patch("/api/admin/users/:uid/role", async (q, s) =>
  adminOnly(q, s, async () => {
    const u = db.users.find((x) => x.id === q.params.uid);
    if (!u) return s.status(404).json({ error: "사용자를 찾을 수 없어." });
    const role = q.body.role;
    if (!["admin", "user"].includes(role)) return s.status(400).json({ error: "권한 값이 올바르지 않아." });
    if (u.id === q.user.id) return s.status(400).json({ error: "현재 로그인한 본인의 권한은 여기서 변경할 수 없어." });
    if (!(adminEmails.has(q.user.email) && q.user.email_verified === true))
      return s.status(403).json({ error: "운영자 지정/해제는 최고 관리자(ADMIN_EMAILS)만 할 수 있어." });
    if (role === "admin" && !u.email_verified)
      return s.status(400).json({ error: "이메일 인증을 완료한 계정만 운영자로 지정할 수 있어." });
    if (role === "user" && adminEmails.has(u.email) && u.email_verified)
      return s
        .status(400)
        .json({ error: "환경변수 ADMIN_EMAILS에 등록된 최고 관리자 권한은 서버 설정에서만 해제할 수 있어." });
    if (u.role === role) return s.json({ ok: true, role });
    u.role = role;
    if (role === "admin") u.admin_granted_by = q.user.id;
    else delete u.admin_granted_by;
    await save("users");
    await adminAudit(q.user, "user_role_changed", u.id, { role });
    s.json({ ok: true, role });
  }),
);
app.post("/api/admin/users/:uid/suspend", async (q, s) =>
  adminOnly(q, s, async () => {
    const u = db.users.find((x) => x.id === q.params.uid);
    if (!u) return s.status(404).json({ error: "사용자를 찾을 수 없어." });
    if (u.id === q.user.id || u.role === "admin")
      return s.status(400).json({ error: "본인 또는 운영자 계정은 정지할 수 없어." });
    if (typeof q.body.suspended !== "boolean") return s.status(400).json({ error: "정지 값이 올바르지 않아." });
    u.suspended = q.body.suspended;
    await save("users");
    await adminAudit(q.user, u.suspended ? "user_suspended" : "user_unsuspended", u.id);
    s.json({ ok: true, suspended: u.suspended });
  }),
);
app.delete("/api/admin/reels/:rid", async (q, s) =>
  adminOnly(q, s, async () => {
    const i = db.reels.findIndex((x) => x.id === q.params.rid);
    if (i < 0) return s.status(404).json({ error: "릴스를 찾을 수 없어." });
    const r = db.reels[i];
    db.reels.splice(i, 1);
    if (!(await mediaInUse(r.url))) destroyMedia(r.url);
    await save("reels");
    await adminAudit(q.user, "reel_deleted", r.user, { reelId: r.id });
    s.json({ ok: true });
  }),
);
app.delete("/api/admin/users/:uid", async (q, s) =>
  adminOnly(q, s, async () => {
    const uid = q.params.uid,
      u = db.users.find((x) => x.id === uid);
    if (!u) return s.status(404).json({ error: "사용자를 찾을 수 없어." });
    if (uid === q.user.id || u.role === "admin")
      return s.status(400).json({ error: "본인 또는 운영자 계정은 삭제할 수 없어." });
    const doomedMessageUrls = await messages.urlsForUser(uid),
      doomedReels = db.reels.filter((r) => r.user === uid),
      doomedNotes = db.selfMessages.filter((m) => m.user === uid);
    db.reels = db.reels.filter((r) => r.user !== uid);
    for (const r of db.reels) r.likes = (r.likes || []).filter((x) => x !== uid);
    db.friends = db.friends.filter((f) => f.from !== uid && f.to !== uid);
    db.blocks = db.blocks.filter((b) => b.owner !== uid && b.target !== uid);
    db.reports = db.reports.filter((r) => r.reporter !== uid && r.reported !== uid);
    db.calls = db.calls.filter((c) => c.from !== uid && c.to !== uid);
    db.selfMessages = db.selfMessages.filter((m) => m.user !== uid);
    db.alarms = db.alarms.filter((a) => a.user !== uid);
    db.pushSubscriptions = db.pushSubscriptions.filter((x) => x.user !== uid);
    db.deviceTokens = db.deviceTokens.filter((x) => x.user !== uid);
    db.presence = db.presence.filter((p) => p.user !== uid);
    for (const g of db.groups) {
      g.members = g.members.filter((m) => m !== uid);
      g.invites = (g.invites || []).filter((i) => i.user !== uid);
    }
    const emptyGroups = new Set(db.groups.filter((g) => !g.members.length).map((g) => g.id));
    db.groups = db.groups.filter((g) => g.members.length);
    await messages.deleteForUser(uid, [...emptyGroups]);
    for (const g of db.groups) if (g.owner === uid) g.owner = g.members[0];
    db.users = db.users.filter((x) => x.id !== uid);
    const mediaUrls = new Set(doomedMessageUrls);
    for (const r of doomedReels) if (r.url) mediaUrls.add(r.url);
    for (const m of doomedNotes) if (m.file?.url) mediaUrls.add(m.file.url);
    for (const url of mediaUrls) if (!(await mediaInUse(url))) destroyMedia(url);
    await Promise.all(keys.filter((k) => k !== "adminLogs").map((k) => save(k)));
    await adminAudit(q.user, "user_deleted", uid, { displayName: clean(u.display_name, 40) });
    s.json({ ok: true });
  }),
);

app.post("/api/upload", uploadIpLimiter, uploadLimiter, (q, s, n) =>
  auth(q, s, async () =>
    upload.single("file")(q, s, async (e) => {
      try {
        if (e) return s.status(400).json({ error: "업로드 실패 또는 파일이 너무 커." });
        if (!q.file) return s.status(400).json({ error: "파일을 선택해 줘." });
        if (production && !cloudinaryEnabled)
          return s.status(503).json({ error: "공개 배포용 파일 저장소 설정이 필요해." });
        const saved = await withUploadSlot(() => storeUpload(q.file, "image"));
        s.locals.skipMediaSign = true;
        s.json(saved);
      } catch (err) {
        if (q.file?.path) await fs.promises.unlink(q.file.path).catch(() => {});
        if (err instanceof UploadError) return s.status(400).json({ error: err.message });
        if (err instanceof UploadBusy) return s.status(503).json({ error: err.message });
        console.error(err);
        s.status(500).json({ error: "파일 저장에 실패했어." });
      }
    }),
  ),
);
const documentExportLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  keyGenerator: (q) => (q.session && q.session.uid) || q.ip,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "자료 생성 요청이 너무 많아. 잠시 후 다시 시도해 줘." },
});
app.post("/api/documents/export", documentExportLimiter, (q, s) =>
  auth(q, s, () => documentExportHandler(q, s)),
);

// 기존 릴스의 소유자나 운영자가 보존된 콘텐츠를 삭제할 수 있다.
app.delete("/api/reels/:rid", (q, s) =>
  auth(q, s, async () => {
    const i = db.reels.findIndex((x) => x.id === q.params.rid);
    if (i < 0) return s.status(404).json({ error: "릴스가 없어." });
    const r = db.reels[i];
    if (r.user !== q.user.id && q.user.role !== "admin") return s.status(403).json({ error: "삭제 권한이 없어." });
    if (r.user !== q.user.id) await adminAudit(q.user, "reel_deleted", r.user, { reelId: r.id, via: "app" });
    db.reels.splice(i, 1);
    if (!(await mediaInUse(r.url))) destroyMedia(r.url);
    await save("reels");
    s.json({ ok: true });
  }),
);

// 회원 탈퇴: 비밀번호 확인 후 계정과 관련 데이터를 모두 삭제한다.
app.delete("/api/account", authLimiter, (q, s) =>
  auth(q, s, async () => {
    const password = typeof q.body.password === "string" ? q.body.password : "";
    if (!(await bcrypt.compare(password, q.user.passwordHash)))
      return s.status(401).json({ error: "비밀번호가 맞지 않아." });
    const uid = q.user.id;
    // 지울 데이터에서 참조하던 미디어 주소를 모아 두고, 실제 삭제 후 남은 참조가 없을 때만 파일을 지운다.
    const doomedMessageUrls = await messages.urlsForUser(uid);
    const doomedReels = db.reels.filter((r) => r.user === uid);
    const doomedNotes = db.selfMessages.filter((m) => m.user === uid);
    db.reels = db.reels.filter((r) => r.user !== uid);
    for (const r of db.reels) r.likes = (r.likes || []).filter((x) => x !== uid);
    db.friends = db.friends.filter((f) => f.from !== uid && f.to !== uid);
    db.blocks = db.blocks.filter((b) => b.owner !== uid && b.target !== uid);
    db.reports = db.reports.filter((r) => r.reporter !== uid && r.reported !== uid);
    db.calls = db.calls.filter((c) => c.from !== uid && c.to !== uid);
    db.selfMessages = db.selfMessages.filter((m) => m.user !== uid);
    db.alarms = db.alarms.filter((a) => a.user !== uid);
    db.pushSubscriptions = db.pushSubscriptions.filter((x) => x.user !== uid);
    db.deviceTokens = db.deviceTokens.filter((x) => x.user !== uid);
    db.presence = db.presence.filter((p) => p.user !== uid);
    for (const g of db.groups) g.members = g.members.filter((m) => m !== uid);
    const emptyGroups = new Set(db.groups.filter((g) => !g.members.length).map((g) => g.id));
    db.groups = db.groups.filter((g) => g.members.length);
    await messages.deleteForUser(uid, [...emptyGroups]);
    for (const g of db.groups) if (g.owner === uid) g.owner = g.members[0];
    db.users = db.users.filter((u) => u.id !== uid);
    const mediaUrls = new Set(doomedMessageUrls);
    for (const r of doomedReels) if (r.url) mediaUrls.add(r.url);
    for (const m of doomedNotes) if (m.file?.url) mediaUrls.add(m.file.url);
    for (const url of mediaUrls) if (!(await mediaInUse(url))) destroyMedia(url);
    await Promise.all(keys.map((k) => save(k)));
    q.session.destroy(() => s.json({ ok: true }));
  }),
);

// Friend request management and private self-notes
app.get("/api/friends", (q, s) =>
  auth(q, s, async () => {
    const friendships = db.friends.filter((f) => f.from === q.user.id || f.to === q.user.id);
    const ids = new Set(friendships.map((f) => (f.from === q.user.id ? f.to : f.from)));
    const people = db.users.filter((u) => ids.has(u.id) && !u.suspended && !blockedEither(q.user.id, u.id)).map(pub);
    s.json({ friendships, users: people });
  }),
);
app.patch("/api/friends/:fid", (q, s) =>
  auth(q, s, async () => {
    let f = db.friends.find((x) => x.id === q.params.fid && x.to === q.user.id);
    if (!f) return s.status(404).json({ error: "친구 요청을 찾을 수 없어." });
    if (!["accepted", "rejected"].includes(q.body.status)) return s.status(400).json({ error: "잘못된 상태야." });
    f.status = q.body.status;
    await save("friends");
    s.json({ friendship: f });
  }),
);
// 친구 끊기는 양쪽 모두 할 수 있어야 한다. (요청을 보낸 쪽도 받은 쪽도 관계를 끝낼 수 있다)
app.delete("/api/friends/:fid", (q, s) =>
  auth(q, s, async () => {
    const f = db.friends.find((x) => x.id === q.params.fid && (x.from === q.user.id || x.to === q.user.id));
    if (!f) return s.status(404).json({ error: "친구 관계를 찾을 수 없어." });
    db.friends = db.friends.filter((x) => x.id !== f.id);
    await save("friends");
    s.json({ ok: true });
  }),
);
app.get("/api/self-messages", (q, s) =>
  auth(q, s, async () => s.json({ messages: db.selfMessages.filter((m) => m.user === q.user.id) })),
);
app.post("/api/self-messages", msgLimiter, (q, s) =>
  auth(q, s, async () => {
    if (db.selfMessages.filter((m) => m.user === q.user.id).length >= 2000)
      return s.status(400).json({ error: "메모는 최대 2000개까지 저장할 수 있어. 오래된 메모를 정리해 줘." });
    let content = clean(q.body.content);
    let file =
      q.body.file &&
      typeof q.body.file === "object" &&
      typeof q.body.file.url === "string" &&
      isOwnMediaUrl(q.body.file.url)
        ? { url: q.body.file.url.slice(0, 300), name: clean(q.body.file.name, 180) }
        : null;
    if (!content && !file) return s.status(400).json({ error: "메모를 입력하거나 이미지를 첨부해 줘." });
    let m = {
      id: id(),
      user: q.user.id,
      content: content || (file ? "📎 " + (file.name || "파일") : ""),
      file,
      created_at: now(),
    };
    db.selfMessages.push(m);
    await save("selfMessages");
    s.status(201).json({ message: m });
  }),
);

// 끝난 걸로 보는 통화: 1분 넘게 안 받은 전화, 또는 통화 중인데 한쪽이 5분 넘게 접속 신호(presence)가 없는 경우
const staleCall = (c) => {
  const t = Date.now(),
    created = new Date(c.created_at).getTime();
  if (c.status === "ringing") return t - created > 60000;
  if (c.status !== "accepted") return false;
  const seen = (u) => {
    const p = db.presence.find((x) => x.user === u);
    return p ? new Date(p.last_seen).getTime() : created;
  };
  return t - Math.min(seen(c.from), seen(c.to)) > 300000;
};
// Presence and WebRTC signaling (presence/calls 는 일시 데이터라서 DB에 저장하지 않고 메모리에서만 쓴다)
app.post("/api/presence", (q, s) =>
  auth(q, s, async () => {
    let p = db.presence.find((x) => x.user === q.user.id);
    if (!p) {
      p = { user: q.user.id };
      db.presence.push(p);
    }
    p.last_seen = now();
    s.json({ ok: true });
  }),
);
app.get("/api/presence", (q, s) =>
  auth(q, s, async () =>
    s.json({
      online: db.presence.filter((p) => Date.now() - new Date(p.last_seen).getTime() < 45000).map((p) => p.user),
    }),
  ),
);
app.get("/api/calls/inbox", (q, s) =>
  auth(q, s, async () => {
    let c = db.calls.find((x) => x.to === q.user.id && ["ringing", "accepted"].includes(x.status) && !staleCall(x));
    s.json({ call: c || null });
  }),
);
app.post("/api/calls", callLimiter, (q, s) =>
  auth(q, s, async () => {
    let to = clean(q.body.to, 100);
    if (!db.users.some((u) => u.id === to)) return s.status(404).json({ error: "사용자를 찾을 수 없어." });
    if (blockedEither(q.user.id, to)) return s.status(403).json({ error: "통화를 걸 수 없어." });
    if (!areFriends(db.friends, q.user.id, to))
      return s.status(403).json({ error: "친구가 된 후에만 통화할 수 있어." });
    {
      let swept = false;
      for (const c of db.calls)
        if (staleCall(c)) {
          c.status = "ended";
          swept = true;
        }
      // 내가 걸었다가 버려진 음성 호출(탭 닫힘 등)이 새 전화를 막지 않도록 정리
      if (q.body.mode !== "screen")
        for (const c of db.calls)
          if (c.from === q.user.id && c.status === "ringing" && c.mode !== "screen") {
            c.status = "ended";
            swept = true;
          }
      if (swept) await save("calls");
    }
    const mode = q.body.mode === "screen" ? "screen" : "voice",
      liveCalls = db.calls.filter((c) => ["ringing", "accepted"].includes(c.status)),
      mine = liveCalls.filter((c) => c.from === q.user.id || c.to === q.user.id),
      fanOut =
        mode === "screen" &&
        mine.length > 0 &&
        mine.length < 4 &&
        mine.every((c) => c.mode === "screen" && c.from === q.user.id);
    if (mine.length && !fanOut) return s.status(409).json({ error: "이미 통화 중이야." });
    if (liveCalls.some((c) => c.from === to || c.to === to))
      return s.status(409).json({ error: "상대가 다른 통화 중이야." });
    if (!validSdp(q.body.offer, "offer")) return s.status(400).json({ error: "통화 연결 정보가 올바르지 않아." });
    let c = {
      id: id(),
      from: q.user.id,
      to,
      mode,
      status: "ringing",
      offer: { type: "offer", sdp: q.body.offer.sdp },
      answer: null,
      fromIce: [],
      toIce: [],
      sdpSignals: [],
      created_at: now(),
    };
    db.calls.push(c);
    await save("calls");
    const callerName = q.user.display_name || "MySocial 친구";
    sendPush(to, {
      kind: "incoming-call",
      callId: c.id,
      title: (mode === "screen" ? "🖥️ " : "📞 ") + callerName,
      body: mode === "screen" ? "화면 공유 요청 · MySocial" : "수신 전화 · MySocial 음성 통화",
      url: "/app?incomingCall=" + encodeURIComponent(c.id),
      tag: "call-" + c.id,
      requireInteraction: true,
      sender: callerName,
    });
    s.status(201).json({ call: c });
  }),
);
app.get("/api/calls/:cid", (q, s) =>
  auth(q, s, async () => {
    let c = db.calls.find((x) => x.id === q.params.cid && (x.from === q.user.id || x.to === q.user.id));
    if (!c) return s.status(404).json({ error: "통화를 찾을 수 없어." });
    if (!q.query.sdpAfter) return s.json({ call: c });
    const all = Array.isArray(c.sdpSignals) ? c.sdpSignals : [],
      after = clean(q.query.sdpAfter, 100),
      i = all.findIndex((x) => x.id === after),
      signals = i >= 0 ? all.slice(i + 1) : all;
    s.json({
      call: { ...c, sdpSignals: signals, sdpSignalLast: signals.length ? signals[signals.length - 1].id : null },
    });
  }),
);
app.patch("/api/calls/:cid", (q, s) =>
  auth(q, s, async () => {
    let c = db.calls.find((x) => x.id === q.params.cid && (x.from === q.user.id || x.to === q.user.id));
    if (!c) return s.status(404).json({ error: "통화를 찾을 수 없어." });
    if (q.body.answer && (!validSdp(q.body.answer, "answer") || c.to !== q.user.id || c.answer))
      return s.status(400).json({ error: "통화 응답 정보가 올바르지 않아." });
    if (["accepted", "rejected"].includes(q.body.status) && c.to !== q.user.id)
      return s.status(403).json({ error: "받는 사람만 할 수 있어." });
    if (["ended", "rejected"].includes(c.status)) return s.json({ call: c });
    const prevStatus = c.status;
    if (q.body.status && ["accepted", "rejected", "ended"].includes(q.body.status)) c.status = q.body.status;
    if (prevStatus === "ringing" && c.status === "ended" && c.from === q.user.id)
      sendPush(c.to, {
        kind: "call-cancelled",
        callId: c.id,
        title: "📵 부재중 전화",
        body: (q.user.display_name || "MySocial 친구") + " 님의 전화를 놓쳤어.",
        url: "/app",
        tag: "call-" + c.id,
      });
    if (q.body.answer) c.answer = { type: "answer", sdp: q.body.answer.sdp };
    await save("calls");
    s.json({ call: c });
  }),
);
app.post("/api/calls/:cid/ice", (q, s) =>
  auth(q, s, async () => {
    let c = db.calls.find((x) => x.id === q.params.cid && (x.from === q.user.id || x.to === q.user.id));
    if (!c) return s.status(404).json({ error: "통화를 찾을 수 없어." });
    if (!q.body.candidate || typeof q.body.candidate !== "object" || JSON.stringify(q.body.candidate).length > 2000)
      return s.status(400).json({ error: "ICE 정보가 없어." });
    let bucket = q.user.id === c.from ? c.fromIce : c.toIce;
    if (bucket.length < 300) bucket.push(q.body.candidate);
    await save("calls");
    s.json({ ok: true });
  }),
);
app.post("/api/calls/:cid/sdp", (q, s) =>
  auth(q, s, async () => {
    let c = db.calls.find((x) => x.id === q.params.cid && (x.from === q.user.id || x.to === q.user.id));
    if (!c) return s.status(404).json({ error: "통화를 찾을 수 없어." });
    if (c.status !== "accepted") return s.status(409).json({ error: "통화가 아직 연결되지 않았어." });
    const type = q.body.type,
      desc = q.body.sdp;
    if (!["offer", "answer", "share-state"].includes(type))
      return s.status(400).json({ error: "연결 정보가 올바르지 않아." });
    let signal;
    if (type === "share-state")
      signal = { id: id(), from: q.user.id, type, sharing: q.body.sharing === true, created_at: now() };
    else {
      if (!validSdp(desc, type)) return s.status(400).json({ error: "연결 정보가 올바르지 않아." });
      signal = { id: id(), from: q.user.id, type, sdp: { type, sdp: desc.sdp }, created_at: now() };
    }
    if (!Array.isArray(c.sdpSignals)) c.sdpSignals = [];
    c.sdpSignals.push(signal);
    if (c.sdpSignals.length > 40) c.sdpSignals = c.sdpSignals.slice(-40);
    await save("calls");
    s.status(201).json({ ok: true });
  }),
);

// Server-side alarm dispatcher. Push is delivered to subscribed devices even when the page is closed.
let alarmDispatchBusy = false;
const canPush = (uid) =>
  (vapidReady && db.pushSubscriptions.some((x) => x.user === uid)) ||
  db.deviceTokens.some(
    (x) => x.user === uid && ((x.platform === "android" && firebaseApp) || (x.platform === "ios" && apnProvider)),
  );
// 푸시를 받을 기기가 없는 알람은 10분만 기다렸다가 정리하고, 매일 반복 알람은 다음 날로 넘긴다.
setInterval(async () => {
  if (alarmDispatchBusy) return;
  alarmDispatchBusy = true;
  try {
    const t = Date.now();
    // 유휴로 잠금을 놓았어도 알람은 계속 울려야 한다. 처리할 알람이 있으면 잠금부터 다시 잡는다.
    if (db.alarms.some((a) => new Date(a.fireAt).getTime() <= t) && pool && !writerReady && !(await ensureWriter()))
      return;
    let changed = false;
    for (const a of [...db.alarms]) {
      const due = new Date(a.fireAt).getTime();
      if (!(due <= t)) continue;
      if (canPush(a.user))
        sendPush(a.user, {
          title: "⏰ MySocial 알람",
          body: a.label || "설정한 알람 시간이야.",
          url: "/app",
          tag: "alarm-" + a.id,
        });
      else if (!a.repeat && t - due < 10 * 60 * 1000) continue;
      if (a.repeat) {
        const next = new Date(a.fireAt);
        do {
          next.setDate(next.getDate() + 1);
        } while (next.getTime() <= t);
        a.fireAt = next.toISOString();
      } else db.alarms = db.alarms.filter((x) => x.id !== a.id);
      changed = true;
    }
    if (changed) await save("alarms");
  } catch (e) {
    console.error("알람 처리 오류:", e.message);
  } finally {
    alarmDispatchBusy = false;
  }
}, 5000);
// 이용약관/개인정보 처리방침: 서버 환경변수(CONTACT_EMAIL)를 끼워 넣어서 보여준다.
const htmlEsc = (v) =>
  String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
function legalPage(file, version) {
  return (q, s) =>
    fs.readFile(path.join(__dirname, "legal", file), "utf8", (e, t) => {
      if (e) return s.status(404).send("Not found");
      s.type("html").send(
        t
          .split("{{CONTACT}}")
          .join(CONTACT_EMAIL ? htmlEsc(CONTACT_EMAIL) : "운영자 이메일 미설정")
          .split("{{VERSION}}")
          .join(version),
      );
    });
}
app.get("/terms", legalPage("terms.html", TERMS_VERSION));
app.get("/privacy", legalPage("privacy.html", PRIVACY_VERSION));

// 통화 정리: 1분 넘게 받지 않은 전화는 부재중 처리하고, 24시간 지난 통화 기록(연결 정보 포함)은 삭제한다.
setInterval(async () => {
  if (!writerReady) return;
  let changed = false;
  const t = Date.now();
  for (const c of db.calls)
    if (staleCall(c)) {
      c.status = "ended";
      changed = true;
    }
  const before = db.calls.length;
  db.calls = db.calls.filter((c) => t - new Date(c.created_at).getTime() < 24 * 3600 * 1000);
  if (changed || db.calls.length !== before)
    try {
      await save("calls");
    } catch (e) {
      console.error(e);
    }
}, 15000);
// API 오류 응답은 항상 JSON으로 통일한다(HTML 오류 페이지가 내려가면 클라이언트가 원인을 못 읽는다).
app.use("/api", (e, q, s, n) => {
  if (s.headersSent) return n(e);
  console.error("API 오류:", e.message);
  if (e?.type === "entity.parse.failed") return s.status(400).json({ error: "요청 형식이 올바르지 않아." });
  s.status(500).json({ error: "요청을 처리하지 못했어." });
});
// 정의되지 않은 API 경로는 HTML 앱 화면 대신 JSON 404를 돌려준다(클라이언트가 파싱 오류로 헷갈리지 않도록).
app.use("/api", (q, s) => s.status(404).json({ error: "API를 찾을 수 없어." }));
app.get(["/admin", "/admin/"], (q, s) => {
  s.set("Cache-Control", "no-store");
  s.sendFile(path.join(__dirname, "mysocial-admin.html"));
});
app.get("/download", (q, s) => s.sendFile(path.join(PUB, "download.html")));

app.get("*", (q, s) => s.sendFile(path.join(PUB, "index.html")));
// 서버가 꺼지기 전(배포/재시작 때 Render가 SIGTERM을 보낸다)에 아직 끝나지 않은 저장을 마무리한다.
for (const sig of ["SIGTERM", "SIGINT"])
  process.on(sig, async () => {
    try {
      await flushAll();
      writerReady = false;
      if (leaseRetry) clearTimeout(leaseRetry);
      if (leaseClient) {
        leaseDetach();
        await leaseClient.end();
      }
    } catch (e) {
      console.error("종료 전 저장 실패:", e.message);
    }
    process.exit(0);
  });
initStorage()
  .then(async () => {
    if (!pool) cleanupDeletedMedia();
    app.listen(PORT, () => {
      console.log("MySocial " + APP_VERSION + " 실행 중: http://localhost:" + PORT);
      const turnUrls = String(process.env.TURN_URLS || "").split(",").map((u) => u.trim()).filter(Boolean);
      console.log(turnUrls.length ? "TURN relay configured (" + turnUrls.length + " urls)" : "TURN relay not configured — STUN only");
      if (mailer.ready) {
        const b = mailer.budget();
        console.log(
          "메일 한도: " + b.total + "통/일 (" + b.providers.map((p) => p.name + " " + p.cap).join(" + ") +
            "), 로그인 예약 " + b.loginReserve + "통" +
            (process.env.MAIL_DAILY_LIMIT ? " · MAIL_DAILY_LIMIT=" + process.env.MAIL_DAILY_LIMIT : ""),
        );
        if (b.total < b.capacity)
          console.warn(
            "[경고] MAIL_DAILY_LIMIT 설정(" + b.total + ")이 업체 한도 합(" + b.capacity +
              ")보다 낮아서 무료 한도를 다 못 써. 이 환경변수를 지우면 더 쓸 수 있어.",
          );
      } else {
        console.warn("[경고] 메일 발송 설정이 없어 이메일 인증을 쓸 수 없어. RESEND_API_KEY 또는 BREVO_API_KEY와 MAIL_FROM을 등록해 줘.");
      }
    });
    acquireWriterLease();
  })
  .catch((err) => {
    console.error("스토리지 초기화 실패:", err);
    process.exit(1);
  });
