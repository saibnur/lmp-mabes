const express = require('express');
const router = express.Router();
const admin = require('firebase-admin');
const { getFirestore, getAuth } = require('../config/firebase');
const crypto = require('crypto');
const axios = require('axios');
const bcrypt = require('bcryptjs');

// NOTE: FONNTE_TOKEN dibaca di dalam handler agar Vercel env vars selalu fresh
const OTP_EXPIRY_MINUTES = 5;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_SEND_WINDOW_MS = 15 * 60 * 1000;
const OTP_SEND_MAX_PER_WINDOW = 5;
const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

// Catatan: Penyimpanan rate-limit ini berada di memori server (cocok untuk single-instance).
// Untuk produksi multi-server atau serverless (mis. Vercel), pindahkan ke Redis atau Firestore.
const otpSendTracker = new Map();
const loginAttemptTracker = new Map();

function checkOtpSendRateLimit(key) {
  const now = Date.now();
  const entry = otpSendTracker.get(key);
  if (!entry || now - entry.windowStart > OTP_SEND_WINDOW_MS) {
    return { allowed: true, reset: true };
  }
  const waitSinceLast = OTP_RESEND_COOLDOWN_MS - (now - entry.lastSentAt);
  if (waitSinceLast > 0) {
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil(waitSinceLast / 1000),
      message: `Tunggu ${Math.ceil(waitSinceLast / 1000)} detik sebelum mengirim ulang OTP`,
    };
  }
  if (entry.count >= OTP_SEND_MAX_PER_WINDOW) {
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil((OTP_SEND_WINDOW_MS - (now - entry.windowStart)) / 1000),
      message: 'Terlalu banyak permintaan OTP. Coba lagi dalam beberapa menit.',
    };
  }
  return { allowed: true, reset: false };
}

function recordOtpSend(key, reset) {
  const now = Date.now();
  if (reset || !otpSendTracker.has(key)) {
    otpSendTracker.set(key, { count: 1, windowStart: now, lastSentAt: now });
    return;
  }
  const entry = otpSendTracker.get(key);
  entry.count += 1;
  entry.lastSentAt = now;
}

function isLoginBlocked(key) {
  const now = Date.now();
  const entry = loginAttemptTracker.get(key);
  if (!entry) return false;
  if (now - entry.windowStart > LOGIN_WINDOW_MS) {
    loginAttemptTracker.delete(key);
    return false;
  }
  return entry.count >= LOGIN_MAX_ATTEMPTS;
}

function recordFailedLogin(key) {
  const now = Date.now();
  const entry = loginAttemptTracker.get(key);
  if (!entry || now - entry.windowStart > LOGIN_WINDOW_MS) {
    loginAttemptTracker.set(key, { count: 1, windowStart: now });
    return;
  }
  entry.count += 1;
}

router.get('/', (req, res) => {
  res.json({
    ok: true,
    message: 'Auth API ready',
    endpoints: [
      'POST /send-otp',
      'POST /verify-otp',
      'POST /set-password',
      'POST /ensure-user',
      'POST /login-with-password',
    ],
  });
});

/** Verifikasi Firebase ID Token dari header Authorization: Bearer <token> */
async function verifyIdToken(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, message: 'Token tidak ditemukan' });
  }
  const token = authHeader.slice(7);
  try {
    const decoded = await getAuth().verifyIdToken(token);
    req.uid = decoded.uid;
    req.firebaseUser = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ success: false, message: 'Token tidak valid' });
  }
}

/**
 * POST /api/auth/set-password
 * Body: { password: string }. Header: Authorization: Bearer <Firebase ID Token>
 * Set hasPassword: true dan passwordHash untuk user.
 */
router.post('/set-password', verifyIdToken, async (req, res) => {
  try {
    const { password } = req.body;
    if (!password || password.length < 6) {
      return res.status(400).json({ success: false, message: 'Password minimal 6 karakter' });
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    const db = getFirestore();
    await db.collection('users').doc(req.uid).set(
      {
        passwordHash,
        hasPassword: true,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    res.json({ success: true, message: 'Password berhasil diset' });
  } catch (err) {
    console.error('[Auth] set-password error:', err);
    res.status(500).json({ success: false, message: err.message || 'Gagal menyimpan password' });
  }
});

/**
 * POST /api/auth/login-with-password
 * Body: { phone: string, password: string }
 */
router.post('/login-with-password', async (req, res) => {
  try {
    const { phone, password, forAdmin } = req.body;
    if (!phone || !password) {
      return res.status(400).json({ success: false, message: 'Nomor telepon dan password wajib diisi' });
    }

    const normalizedPhone = normalizePhone(phone);
    if (isLoginBlocked(normalizedPhone)) {
      return res.status(429).json({
        success: false,
        message: 'Terlalu banyak percobaan login gagal. Coba lagi dalam 15 menit.',
      });
    }

    const db = getFirestore();
    const auth = getAuth();

    // Cari user di Firebase Auth (untuk dapatin UID)
    let firebaseUser;
    try {
      firebaseUser = await auth.getUserByPhoneNumber(`+${normalizedPhone}`);
    } catch (err) {
      recordFailedLogin(normalizedPhone);
      return res.status(400).json({ success: false, message: 'Nomor telepon tidak terdaftar' });
    }

    // Ambil data user dari Firestore (untuk cek passwordHash)
    const userDocRef = db.collection('users').doc(firebaseUser.uid);
    const userDoc = await userDocRef.get();
    if (!userDoc.exists) {
      recordFailedLogin(normalizedPhone);
      return res.status(400).json({ success: false, message: 'Data user tidak ditemukan' });
    }

    const userData = userDoc.data();

    // Cek role jika login admin
    if (forAdmin === true && userData.role !== 'admin') {
      recordFailedLogin(normalizedPhone);
      return res.status(403).json({ success: false, message: 'Anda tidak memiliki akses ke halaman admin' });
    }

    if (!userData.hasPassword || !userData.passwordHash) {
      return res.status(400).json({ success: false, message: 'Akun belum memiliki password. Silakan daftar ulang atau reset password.' });
    }

    // Verifikasi password
    const isMatched = await bcrypt.compare(password, userData.passwordHash);
    if (!isMatched) {
      recordFailedLogin(normalizedPhone);
      return res.status(400).json({ success: false, message: 'Password salah' });
    }

    // Reset counter percobaan gagal setelah login sukses
    loginAttemptTracker.delete(normalizedPhone);

    // Login sukses: buat Custom Token
    const customToken = await auth.createCustomToken(firebaseUser.uid);

    res.json({
      success: true,
      message: 'Login berhasil',
      customToken,
      uid: firebaseUser.uid,
    });
  } catch (err) {
    console.error('[Auth] login-with-password error:', err);
    res.status(500).json({ success: false, message: 'Terjadi kesalahan server' });
  }
});

/**
 * POST /api/auth/ensure-user
 * Header: Authorization: Bearer <Firebase ID Token> (dari Google sign-in).
 * Buat dokumen users/{uid} jika belum ada, dengan role: member.
 */
router.post('/ensure-user', verifyIdToken, async (req, res) => {
  try {
    const { uid } = req;
    const { name, email, picture } = req.firebaseUser;
    const db = getFirestore();
    const userRef = db.collection('users').doc(uid);
    const userDoc = await userRef.get();
    if (!userDoc.exists) {
      await userRef.set({
        displayName: name || null,
        email: email || null,
        photoURL: picture || null,
        role: 'member',
        status: 'active',
        membershipStatus: 'pending',
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }
    res.json({ success: true });
  } catch (err) {
    console.error('[Auth] ensure-user error:', err);
    res.status(500).json({ success: false, message: err.message || 'Gagal memastikan user' });
  }
});

/**
 * Normalize phone ke format Indonesia: 62xxxxxxxxxx (hanya digit).
 * Menerima: 08123456789, 8123456789, 628123456789, +62 812-345-6789.
 */
function normalizePhone(phone) {
  let p = String(phone).replace(/\D/g, '');
  if (p.startsWith('0')) p = '62' + p.slice(1);
  if (!p.startsWith('62')) p = '62' + p;
  return p;
}

/** Validasi nomor Indonesia: 62 + 9–12 digit (min 11, max 14 karakter) */
function isValidIndonesianPhone(normalized) {
  if (!/^62\d+$/.test(normalized)) return false;
  const len = normalized.length;
  return len >= 11 && len <= 14;
}

/** Generate 6-digit OTP secara kriptografis aman */
function generateOTP() {
  return String(crypto.randomInt(100000, 1000000));
}

/**
 * POST /api/auth/send-otp
 * Body: { phone: string }
 */
router.post('/send-otp', async (req, res) => {
  try {
    const { phone } = req.body;
    if (!phone || !String(phone).trim()) {
      return res.status(400).json({
        success: false,
        message: 'Nomor telepon wajib diisi',
      });
    }

    const normalizedPhone = normalizePhone(phone);
    if (!isValidIndonesianPhone(normalizedPhone)) {
      return res.status(400).json({
        success: false,
        message: 'Format nomor tidak valid. Gunakan nomor Indonesia (contoh: 08123456789 atau 628123456789)',
      });
    }

    const rateCheck = checkOtpSendRateLimit(normalizedPhone);
    if (!rateCheck.allowed) {
      return res.status(429).json({
        success: false,
        message: rateCheck.message,
        retryAfterSeconds: rateCheck.retryAfterSeconds,
      });
    }

    const otp = generateOTP();
    const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);

    const db = getFirestore();
    await db.collection('otps').doc(normalizedPhone).set({
      code: otp,
      attempts: 0,
      expiresAt: admin.firestore.Timestamp.fromDate(expiresAt),
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    recordOtpSend(normalizedPhone, rateCheck.reset);

    // Baca token di dalam handler agar selalu fresh di Vercel serverless
    const fonnteToken = process.env.FONNTE_TOKEN;
    if (!fonnteToken) {
      console.warn('[Auth] FONNTE_TOKEN tidak di-set, OTP tidak dikirim ke WA');
      return res.json({
        success: true,
        message: 'OTP berhasil dibuat (mode dev, tidak dikirim WA)',
        devOtp: process.env.NODE_ENV !== 'production' ? otp : undefined,
      });
    }

    // Fonnte paling stabil dengan nomor penuh 62xxxxxxxxx di target
    const target = normalizedPhone.startsWith('62') ? normalizedPhone : `62${normalizedPhone}`;
    const message = `Kode OTP LMP Superapp Anda: *${otp}*\n\nKode berlaku ${OTP_EXPIRY_MINUTES} menit. Jangan bagikan kode ini ke siapapun.`;

    console.log(`[Auth] Mengirim OTP ke target: ${target}`);

    const response = await axios.post(
      'https://api.fonnte.com/send',
      new URLSearchParams({
        target,
        message,
        countryCode: '62',
      }).toString(),
      {
        headers: {
          Authorization: fonnteToken,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        timeout: 8000, // 8 detik — cegah Vercel function timeout
      }
    );

    const data = response.data;
    console.log('[Auth] Fonnte response:', JSON.stringify(data));

    // Fonnte menggunakan field 'reason' (bukan 'message') saat error
    if (data.status === false) {
      const errMsg = data.reason || data.message || 'Gagal mengirim OTP ke WhatsApp';
      console.error('[Auth] Fonnte menolak pengiriman:', errMsg);
      return res.status(500).json({
        success: false,
        message: `Gagal mengirim OTP: ${errMsg}`,
      });
    }

    res.json({
      success: true,
      message: 'OTP telah dikirim ke WhatsApp Anda',
    });
  } catch (err) {
    console.error('[Auth] send-otp error:', err.message);
    // Axios error: Fonnte mengembalikan HTTP error (4xx/5xx)
    const fonnteMsg = err.response?.data?.reason || err.response?.data?.message;
    const message = fonnteMsg || err.message || 'Terjadi kesalahan server saat mengirim OTP';
    res.status(500).json({ success: false, message });
  }
});

/**
 * POST /api/auth/verify-otp
 * Body: { phone: string, otp: string, forAdmin?: boolean, register?: boolean }
 * Hanya digunakan untuk pendaftaran akun baru (register=true).
 */
router.post('/verify-otp', async (req, res) => {
  try {
    const { phone, otp, forAdmin, register } = req.body;
    // OTP sekarang hanya untuk daftar
    if (register !== true) {
      return res.status(400).json({
        success: false,
        message: 'Login hanya dapat dilakukan menggunakan password.',
      });
    }

    if (!phone || !otp) {
      return res.status(400).json({
        success: false,
        message: 'Nomor telepon dan OTP wajib diisi',
      });
    }

    const normalizedPhone = normalizePhone(phone);
    if (!isValidIndonesianPhone(normalizedPhone)) {
      return res.status(400).json({
        success: false,
        message: 'Format nomor tidak valid. Gunakan nomor Indonesia (contoh: 08123456789 atau 628123456789)',
      });
    }

    const db = getFirestore();
    const auth = getAuth();

    const otpDoc = await db.collection('otps').doc(normalizedPhone).get();
    if (!otpDoc.exists) {
      return res.status(400).json({
        success: false,
        message: 'Kode OTP tidak ditemukan atau sudah kedaluwarsa',
      });
    }

    const { code, expiresAt, attempts = 0 } = otpDoc.data();
    if (expiresAt.toDate() < new Date()) {
      await db.collection('otps').doc(normalizedPhone).delete();
      return res.status(400).json({
        success: false,
        message: 'Kode OTP telah kedaluwarsa',
      });
    }

    if (attempts >= OTP_MAX_ATTEMPTS) {
      await db.collection('otps').doc(normalizedPhone).delete();
      return res.status(429).json({
        success: false,
        message: 'Terlalu banyak percobaan OTP salah. Silakan minta kode OTP baru.',
      });
    }

    if (String(otp).trim() !== String(code)) {
      const nextAttempts = attempts + 1;
      if (nextAttempts >= OTP_MAX_ATTEMPTS) {
        await db.collection('otps').doc(normalizedPhone).delete();
        return res.status(429).json({
          success: false,
          message: 'Terlalu banyak percobaan OTP salah. Silakan minta kode OTP baru.',
        });
      }
      await db.collection('otps').doc(normalizedPhone).update({ attempts: nextAttempts });
      return res.status(400).json({
        success: false,
        message: `Kode OTP tidak valid (sisa percobaan: ${OTP_MAX_ATTEMPTS - nextAttempts})`,
      });
    }

    await db.collection('otps').doc(normalizedPhone).delete();

    const usersRef = db.collection('users');
    let firebaseUser;
    try {
      firebaseUser = await auth.getUserByPhoneNumber(`+${normalizedPhone}`);
    } catch {
      firebaseUser = null;
    }
    if (!firebaseUser) {
      firebaseUser = await auth.createUser({
        phoneNumber: `+${normalizedPhone}`,
      });
    }
    const userDoc = await usersRef.doc(firebaseUser.uid).get();
    if (!userDoc.exists) {
      await usersRef.doc(firebaseUser.uid).set({
        phone: normalizedPhone,
        phoneNumber: normalizedPhone,
        displayName: null,
        role: 'member',
        status: 'active',
        membershipStatus: 'pending',
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    } else {
      const existing = userDoc.data();
      if (existing?.hasPassword) {
        return res.status(400).json({
          success: false,
          message: 'Nomor sudah terdaftar. Silakan login.',
        });
      }
    }

    if (forAdmin === true) {
      const userData = (await usersRef.doc(firebaseUser.uid).get()).data();
      if (userData?.role !== 'admin') {
        return res.status(403).json({
          success: false,
          message: 'Anda tidak memiliki akses ke halaman admin',
        });
      }
    }

    const latestUser = (await usersRef.doc(firebaseUser.uid).get()).data();
    const needsPassword = !latestUser?.hasPassword;

    const customToken = await auth.createCustomToken(firebaseUser.uid);

    res.json({
      success: true,
      message: 'Login berhasil',
      customToken,
      uid: firebaseUser.uid,
      needsPassword,
    });
  } catch (err) {
    console.error('[Auth] verify-otp error:', err);
    const message = err.response?.data?.message || err.message || 'Terjadi kesalahan server';
    res.status(500).json({ success: false, message });
  }
});

/**
 * POST /api/auth/link-phone
 * Body: { phone: string, otp: string }
 * Header: Authorization: Bearer <Firebase ID Token>
 * Menghubungkan nomor WA ke akun yang sudah login (misal via Google),
 * asalkan nomor tersebut belum dipakai oleh akun lain.
 */
router.post('/link-phone', verifyIdToken, async (req, res) => {
  try {
    const { phone, otp } = req.body;
    const { uid } = req;

    if (!phone || !otp) {
      return res.status(400).json({ success: false, message: 'Nomor telepon dan OTP wajib diisi' });
    }

    const normalizedPhone = normalizePhone(phone);
    if (!isValidIndonesianPhone(normalizedPhone)) {
      return res.status(400).json({ success: false, message: 'Format nomor tidak valid' });
    }

    const db = getFirestore();
    const auth = getAuth();

    // Verifikasi OTP
    const otpDoc = await db.collection('otps').doc(normalizedPhone).get();
    if (!otpDoc.exists) {
      return res.status(400).json({ success: false, message: 'Kode OTP tidak ditemukan atau sudah kedaluwarsa' });
    }
    const { code, expiresAt, attempts = 0 } = otpDoc.data();
    if (expiresAt.toDate() < new Date()) {
      await db.collection('otps').doc(normalizedPhone).delete();
      return res.status(400).json({ success: false, message: 'Kode OTP telah kedaluwarsa' });
    }
    if (attempts >= OTP_MAX_ATTEMPTS) {
      await db.collection('otps').doc(normalizedPhone).delete();
      return res.status(429).json({ success: false, message: 'Terlalu banyak percobaan OTP salah. Silakan minta kode OTP baru.' });
    }
    if (String(otp).trim() !== String(code)) {
      const nextAttempts = attempts + 1;
      if (nextAttempts >= OTP_MAX_ATTEMPTS) {
        await db.collection('otps').doc(normalizedPhone).delete();
        return res.status(429).json({ success: false, message: 'Terlalu banyak percobaan OTP salah. Silakan minta kode OTP baru.' });
      }
      await db.collection('otps').doc(normalizedPhone).update({ attempts: nextAttempts });
      return res.status(400).json({ success: false, message: `Kode OTP tidak valid (sisa percobaan: ${OTP_MAX_ATTEMPTS - nextAttempts})` });
    }

    // Cek apakah nomor sudah dipakai user lain
    try {
      const existingUser = await auth.getUserByPhoneNumber(`+${normalizedPhone}`);
      if (existingUser && existingUser.uid !== uid) {
        return res.status(400).json({ success: false, message: 'Nomor ini sudah terdaftar di akun lain. Silakan gunakan nomor berbeda.' });
      }
    } catch {
      // Error berarti nomor belum dipakai (ideal)
    }

    // Hapus OTP
    await db.collection('otps').doc(normalizedPhone).delete();

    // Update Firebase Auth user
    await auth.updateUser(uid, {
      phoneNumber: `+${normalizedPhone}`
    });

    // Update Firestore User Document
    await db.collection('users').doc(uid).set({
      phone: normalizedPhone,
      phoneNumber: normalizedPhone,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

    res.json({ success: true, message: 'Nomor WhatsApp berhasil ditautkan' });
  } catch (err) {
    console.error('[Auth] link-phone error:', err);
    res.status(500).json({ success: false, message: err.message || 'Gagal menautkan nomor' });
  }
});

module.exports = router;
