
require("dotenv").config();

const express = require("express");
const helmet = require("helmet");
const multer = require("multer");
const rateLimit = require("express-rate-limit");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const ffmpegPath = require("ffmpeg-static");

const app = express();

const PORT = Number(process.env.PORT || 3000);
const BASE_URL = (process.env.BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, "");
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB || 500);

const ROOT = __dirname;
const STORAGE_DIR = process.env.STORAGE_DIR || ROOT;
const UPLOAD_DIR = path.join(STORAGE_DIR, "uploads");
const DATA_DIR = path.join(STORAGE_DIR, "data");
const DB_FILE = path.join(DATA_DIR, "videos.json");

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

if (!fs.existsSync(DB_FILE)) {
  fs.writeFileSync(DB_FILE, "[]", "utf8");
}

if (!ADMIN_PASSWORD) {
  console.warn("ATENÇÃO: configure ADMIN_PASSWORD nas variáveis de ambiente.");
}

if (!ffmpegPath) {
  console.error("FFmpeg não foi encontrado. Verifique a instalação de ffmpeg-static.");
}

function loadVideos() {
  try {
    const parsed = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error("Erro lendo banco JSON:", err);
    return [];
  }
}

let videos = loadVideos();

function saveVideos() {
  const temp = `${DB_FILE}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(videos, null, 2), "utf8");
  fs.renameSync(temp, DB_FILE);
}

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString("base64url");
}

function adminOnly(req, res, next) {
  const supplied = req.get("x-admin-password") || "";
  const a = Buffer.from(supplied);
  const b = Buffer.from(ADMIN_PASSWORD);

  if (
    !ADMIN_PASSWORD ||
    a.length !== b.length ||
    !crypto.timingSafeEqual(a, b)
  ) {
    return res.status(401).json({
      error: "Senha administrativa inválida."
    });
  }

  next();
}

function getVideoByToken(token) {
  if (!token || token.length > 200) return null;
  const hash = sha256(token);
  return videos.find(v => v.tokenHash === hash) || null;
}

function isExpired(video) {
  return !video || Date.now() >= video.expiresAt;
}

function safeDeleteFile(filename) {
  if (!filename) return;

  const full = path.join(UPLOAD_DIR, path.basename(filename));
  fs.promises.unlink(full).catch(() => {});
}

function publicStatus(video) {
  if (!video) return "invalid";
  if (isExpired(video)) return "expired";
  if (video.status === "consumed") return "consumed";
  return video.status;
}

// Conversão automática para MP4 otimizado
function convertVideo(inputPath, outputPath) {
  return new Promise((resolve, reject) => {
    if (!ffmpegPath) {
      return reject(new Error("FFmpeg não está disponível no servidor."));
    }

    const args = [
      "-hide_banner",
      "-y",
      "-i", inputPath,

      "-map", "0:v:0",
      "-map", "0:a?",

      // Limita o maior lado a 1920 pixels.
      // Preserva vídeos horizontais e verticais.
      "-vf",
      "scale=w='min(1920,iw)':h='min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",

      "-c:v", "libx264",
      "-preset", "veryfast",
      "-crf", "23",
      "-profile:v", "high",
      "-pix_fmt", "yuv420p",

      "-c:a", "aac",
      "-b:a", "128k",

      // Permite iniciar a reprodução antes de baixar o arquivo inteiro.
      "-movflags", "+faststart",

      "-max_muxing_queue_size", "1024",
      outputPath
    ];

    const process = spawn(ffmpegPath, args, {
      windowsHide: true
    });

    let errorOutput = "";

    process.stderr.on("data", data => {
      errorOutput += data.toString();

      if (errorOutput.length > 6000) {
        errorOutput = errorOutput.slice(-6000);
      }
    });

    process.on("error", error => {
      reject(error);
    });

    process.on("close", code => {
      if (code === 0 && fs.existsSync(outputPath)) {
        return resolve();
      }

      reject(
        new Error(
          `Falha na conversão do vídeo. ${errorOutput.slice(-1500)}`
        )
      );
    });
  });
}

app.disable("x-powered-by");

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:"],
      mediaSrc: ["'self'", "blob:"],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"]
    }
  },
  crossOriginEmbedderPolicy: false
}));

app.use(express.json({ limit: "30kb" }));

app.use(express.static(path.join(ROOT, "public"), {
  index: false
}));

const adminLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false
});

const viewerLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false
});

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOAD_DIR);
  },

  filename: (_req, _file, cb) => {
    cb(null, `${crypto.randomUUID()}.original`);
  }
});

const upload = multer({
  storage,

  limits: {
    fileSize: MAX_UPLOAD_MB * 1024 * 1024,
    files: 1
  },

  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith("video/")) {
      return cb(new Error("Envie um arquivo de vídeo válido."));
    }

    cb(null, true);
  }
});

// Página administrativa
app.get("/", (_req, res) => {
  res.sendFile(path.join(ROOT, "public", "admin.html"));
});

// Página de visualização
app.get("/v/:token", (_req, res) => {
  res.sendFile(path.join(ROOT, "public", "viewer.html"));
});

// Upload e conversão
app.post("/api/upload", adminLimiter, adminOnly, (req, res) => {
  upload.single("video")(req, res, async err => {
    if (err) {
      return res.status(400).json({
        error: err.message || "Falha no envio."
      });
    }

    if (!req.file) {
      return res.status(400).json({
        error: "Selecione um vídeo."
      });
    }

    const originalPath = req.file.path;
    const convertedFilename = `${crypto.randomUUID()}.mp4`;
    const convertedPath = path.join(UPLOAD_DIR, convertedFilename);

    try {
      console.log("Iniciando conversão:", req.file.originalname);

      await convertVideo(originalPath, convertedPath);

      const convertedStat = fs.statSync(convertedPath);

      await fs.promises.unlink(originalPath).catch(() => {});

      const token = randomToken(32);
      const now = Date.now();

      const video = {
        id: crypto.randomUUID(),
        tokenHash: sha256(token),
        filename: convertedFilename,
        originalName: path.basename(req.file.originalname),
        mimeType: "video/mp4",
        size: convertedStat.size,
        createdAt: now,
        expiresAt: now + 24 * 60 * 60 * 1000,
        status: "available",
        sessionHash: null,
        consumedAt: null
      };

      videos.push(video);

      try {
        saveVideos();
      } catch (saveError) {
        videos = videos.filter(v => v.id !== video.id);
        safeDeleteFile(convertedFilename);
        throw saveError;
      }

      console.log("Vídeo convertido:", convertedFilename);

      return res.json({
        link: `${BASE_URL}/v/${token}`,
        expiresAt: video.expiresAt,
        originalName: video.originalName,
        mimeType: video.mimeType,
        size: video.size
      });

    } catch (conversionError) {
      console.error("Erro no processamento:", conversionError);

      safeDeleteFile(req.file.filename);
      safeDeleteFile(convertedFilename);

      return res.status(422).json({
        error: "Não foi possível processar o vídeo. Verifique o arquivo e tente novamente."
      });
    }
  });
});

// Consultar status
app.get("/api/video/:token/status", viewerLimiter, (req, res) => {
  const video = getVideoByToken(req.params.token);
  const status = publicStatus(video);

  if (status === "invalid") {
    return res.status(404).json({ status });
  }

  if (status === "expired") {
    if (video.status !== "consumed") {
      safeDeleteFile(video.filename);
    }

    return res.status(410).json({ status });
  }

  res.json({
    status,
    mimeType: video.mimeType
  });
});

// Iniciar reprodução
app.post("/api/video/:token/start", viewerLimiter, (req, res) => {
  const video = getVideoByToken(req.params.token);

  if (!video) {
    return res.status(404).json({
      error: "Link inválido."
    });
  }

  if (isExpired(video)) {
    return res.status(410).json({
      error: "Este link expirou."
    });
  }

  if (video.status === "consumed") {
    return res.status(410).json({
      error: "Este vídeo já foi visualizado."
    });
  }

  const session = String(req.body?.session || "");

  if (session.length < 20 || session.length > 200) {
    return res.status(400).json({
      error: "Sessão inválida."
    });
  }

  const sessionHash = sha256(session);

  if (video.status === "available") {
    video.status = "watching";
    video.sessionHash = sessionHash;

    try {
      saveVideos();
    } catch (error) {
      console.error(error);
      return res.status(500).json({
        error: "Não foi possível iniciar a reprodução."
      });
    }

  } else if (
    video.status !== "watching" ||
    video.sessionHash !== sessionHash
  ) {
    return res.status(409).json({
      error: "Este vídeo já está sendo assistido em outro dispositivo ou já foi utilizado."
    });
  }

  res.json({ ok: true });
});

// Transmissão do vídeo
app.get("/api/video/:token/stream", viewerLimiter, (req, res) => {
  const video = getVideoByToken(req.params.token);

  const session = String(
    req.get("x-view-session") || req.query.session || ""
  );

  if (
    !video ||
    isExpired(video) ||
    video.status !== "watching" ||
    !session ||
    video.sessionHash !== sha256(session)
  ) {
    return res.status(403).end("Acesso não autorizado.");
  }

  const filePath = path.join(
    UPLOAD_DIR,
    path.basename(video.filename)
  );

  if (!fs.existsSync(filePath)) {
    return res.status(404).end("Arquivo não encontrado.");
  }

  const stat = fs.statSync(filePath);
  const range = req.headers.range;

  res.setHeader("Content-Type", "video/mp4");
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader(
    "Cache-Control",
    "no-store, no-cache, must-revalidate, private"
  );
  res.setHeader("Pragma", "no-cache");
  res.setHeader("X-Content-Type-Options", "nosniff");

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);

    if (!match) {
      return res.status(416).end();
    }

    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Number(match[2]) : stat.size - 1;

    if (
      start >= stat.size ||
      end >= stat.size ||
      start > end
    ) {
      res.setHeader("Content-Range", `bytes */${stat.size}`);
      return res.status(416).end();
    }

    res.status(206);

    res.setHeader(
      "Content-Range",
      `bytes ${start}-${end}/${stat.size}`
    );

    res.setHeader("Content-Length", end - start + 1);

    fs.createReadStream(filePath, {
      start,
      end
    }).pipe(res);

  } else {
    res.setHeader("Content-Length", stat.size);
    fs.createReadStream(filePath).pipe(res);
  }
});

// Finalizar reprodução e consumir vídeo
app.post("/api/video/:token/finish", viewerLimiter, (req, res) => {
  const video = getVideoByToken(req.params.token);
  const session = String(req.body?.session || "");

  if (
    !video ||
    !session ||
    video.sessionHash !== sha256(session)
  ) {
    return res.status(403).json({
      error: "Sessão não autorizada."
    });
  }

  if (video.status !== "watching") {
    return res.status(409).json({
      error: "Vídeo não está em reprodução."
    });
  }

  video.status = "consumed";
  video.consumedAt = Date.now();

  try {
    saveVideos();
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      error: "Não foi possível finalizar o vídeo."
    });
  }

  safeDeleteFile(video.filename);

  res.json({
    ok: true,
    consumed: true
  });
});

// Limpeza automática
function cleanupExpired() {
  const now = Date.now();
  const keep = [];

  for (const video of videos) {
    if (
      video.expiresAt <= now ||
      video.status === "consumed"
    ) {
      if (video.status !== "consumed") {
        safeDeleteFile(video.filename);
      }
    } else {
      keep.push(video);
    }
  }

  if (keep.length !== videos.length) {
    videos = keep;

    try {
      saveVideos();
    } catch (error) {
      console.error("Erro na limpeza:", error);
    }
  }
}

setInterval(cleanupExpired, 10 * 60 * 1000).unref();

// Tratamento de erros
app.use((err, _req, res, _next) => {
  console.error(err);

  if (err instanceof multer.MulterError) {
    return res.status(400).json({
      error: err.message
    });
  }

  res.status(500).json({
    error: "Erro interno do servidor."
  });
});

app.listen(PORT, () => {
  console.log("Feliz Aniversário, Herdeira iniciado!");
  console.log(`Endereço: ${BASE_URL}`);
  console.log(`Armazenamento: ${STORAGE_DIR}`);
  console.log("Conversão automática de vídeos habilitada.");
});
