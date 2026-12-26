require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { getFirebaseAdmin, admin } = require('./config/firebase');

const app = express();

// Inisialisasi Firebase Admin di awal agar status koneksi terdeteksi sejak startup
// (Aman jika kredensial belum diset; getFirebaseAdmin() menangani fallback tanpa crash)
getFirebaseAdmin();

// Konfigurasi CORS bersama untuk lokal & produksi (Vercel)
const allowedOrigins = [
  'http://localhost:3000',
  'http://localhost:3001',
  'http://localhost:5173',
  'https://lmp.my.id',
  'https://www.lmp.my.id',
  'https://lmp-user.vercel.app',
  'https://lmp-admin.vercel.app',
  /\.vercel\.app$/,
  /\.lovable\.app$/,
];

const corsOptions = {
  origin: (origin, callback) => {
    // Izinkan request tanpa origin (Postman, curl, server-to-server)
    if (!origin) return callback(null, true);

    const isAllowed = allowedOrigins.some((o) =>
      typeof o === 'string' ? o === origin : o.test(origin)
    );

    if (isAllowed) {
      return callback(null, true);
    }

    console.warn('[CORS] Blocked origin:', origin);
    const corsError = new Error('Not allowed by CORS');
    corsError.status = 403;
    return callback(corsError);
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  credentials: true,
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
};

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const routeMounts = [
  ['/api/auth', () => require('./routes/auth'), 'Auth'],
  ['/api/payment', () => require('./routes/paymentRoutes'), 'Payment'],
  ['/api/members', () => require('./routes/memberRoutes'), 'Member'],
  ['/api/media', () => require('./routes/mediaRoutes'), 'Media'],
  ['/api/admin', () => require('./routes/adminRoutes'), 'Admin'],
  ['/api/posts', () => require('./routes/postRoutes'), 'Post'],
  ['/api/admin/migrate', () => require('./routes/migrationRoutes'), 'Migration'],
];

for (const [mountPath, modulePath, label] of routeMounts) {
  try {
    const router = require(modulePath);
    app.use(mountPath, router);
    console.log(`[LMP Backend] ${label} routes mounted at ${mountPath}`);
  } catch (err) {
    console.error(`[LMP Backend] Failed to load ${label} routes:`, err.message);
  }
}

// Health check
app.get('/health', (req, res) => {
  res.json({
    ok: true,
    message: 'LMP Backend is running',
    firebase: admin.apps.length > 0 ? 'connected' : 'error',
    timestamp: new Date().toISOString(),
    env: process.env.NODE_ENV || 'development',
  });
});

app.get('/', (req, res) => {
  res.send('Backend LMP Mabes berjalan!');
});

// 404 Handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Cannot ${req.method} ${req.path}`,
    path: req.path,
  });
});

// Global Error Handler
app.use((err, req, res, _next) => {
  const status = err.status || 500;
  console.error('[Global Error]:', err.stack || err.message);
  res.status(status).json({
    success: false,
    message: err.message || 'Internal Server Error',
  });
});

module.exports = app;
