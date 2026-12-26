import { NextRequest, NextResponse } from 'next/server';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { initializeApp, getApps, cert, App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

/**
 * Inisialisasi Firebase Admin SDK (lazy, singleton).
 * Mengembalikan null jika FIREBASE_SERVICE_ACCOUNT_JSON / FIREBASE_SERVICE_ACCOUNT belum diset.
 */
function getAdminApp(): App | null {
    if (getApps().length > 0) {
        return getApps()[0] as App;
    }
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON || process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!raw) {
        return null;
    }
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.private_key === 'string') {
        parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
    }
    return initializeApp({
        credential: cert(parsed),
    });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validateKtaConfigPayload(body: unknown): { valid: true; data: Record<string, unknown> } | { valid: false; error: string } {
    if (!isPlainObject(body)) {
        return { valid: false, error: 'Invalid config payload' };
    }

    if (body.canvas !== undefined) {
        if (!isPlainObject(body.canvas)) {
            return { valid: false, error: 'Field canvas harus berupa objek' };
        }
        for (const dim of ['width', 'height'] as const) {
            if (body.canvas[dim] !== undefined) {
                const v = body.canvas[dim];
                if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > 5000) {
                    return { valid: false, error: `Field canvas.${dim} harus berupa angka valid (1-5000)` };
                }
            }
        }
    }

    if (body.background !== undefined) {
        if (!isPlainObject(body.background)) {
            return { valid: false, error: 'Field background harus berupa objek' };
        }
        if (body.background.imageUrl !== undefined) {
            const url = body.background.imageUrl;
            if (typeof url !== 'string') {
                return { valid: false, error: 'Field background.imageUrl harus berupa string' };
            }
            const trimmed = url.trim();
            if (
                trimmed !== '' &&
                !trimmed.startsWith('https://') &&
                !trimmed.startsWith('http://') &&
                !trimmed.startsWith('/')
            ) {
                return { valid: false, error: 'Field background.imageUrl harus menggunakan URL https://, http://, atau path relatif /' };
            }
        }
    }

    if (body.layers !== undefined && !isPlainObject(body.layers)) {
        return { valid: false, error: 'Field layers harus berupa objek' };
    }

    const sanitized = { ...body };
    delete sanitized._updatedAt;
    delete sanitized._updatedBy;
    return { valid: true, data: sanitized };
}

const COLLECTION = 'config';
const DOC_ID = 'kta';
const MAX_PAYLOAD_BYTES = 100 * 1024;

/**
 * POST /api/kta-config
 * Simpan KtaCardConfig ke Firestore: config/kta (khusus admin terverifikasi)
 */
export async function POST(req: NextRequest) {
    try {
        const app = getAdminApp();
        if (!app) {
            return NextResponse.json(
                { error: 'Firebase Admin belum dikonfigurasi pada environment ini' },
                { status: 503 }
            );
        }

        const authHeader = req.headers.get('authorization') || '';
        if (!authHeader.startsWith('Bearer ')) {
            return NextResponse.json(
                { error: 'Token otentikasi Bearer diperlukan' },
                { status: 401 }
            );
        }
        const token = authHeader.slice(7).trim();
        if (!token) {
            return NextResponse.json(
                { error: 'Token otentikasi tidak valid' },
                { status: 401 }
            );
        }

        let uid: string;
        try {
            const decoded = await getAuth(app).verifyIdToken(token);
            uid = decoded.uid;
        } catch {
            return NextResponse.json(
                { error: 'Token otentikasi tidak valid atau kadaluarsa' },
                { status: 401 }
            );
        }

        const db = getFirestore(app);
        const userDoc = await db.collection('users').doc(uid).get();
        if (!userDoc.exists || userDoc.data()?.role !== 'admin') {
            return NextResponse.json(
                { error: 'Akses ditolak. Hanya admin yang dapat mengubah konfigurasi KTA' },
                { status: 403 }
            );
        }

        const rawText = await req.text();
        if (Buffer.byteLength(rawText, 'utf-8') > MAX_PAYLOAD_BYTES) {
            return NextResponse.json(
                { error: 'Ukuran payload melebihi batas maksimum (100 KB)' },
                { status: 413 }
            );
        }

        let parsedBody: unknown;
        try {
            parsedBody = JSON.parse(rawText);
        } catch {
            return NextResponse.json({ error: 'Format JSON tidak valid' }, { status: 400 });
        }

        const validation = validateKtaConfigPayload(parsedBody);
        if (!validation.valid) {
            return NextResponse.json({ error: validation.error }, { status: 400 });
        }

        const payload = {
            ...validation.data,
            _updatedAt: new Date().toISOString(),
            _updatedBy: uid,
        };
        await db.collection(COLLECTION).doc(DOC_ID).set(payload);

        return NextResponse.json({
            success: true,
            message: 'Config berhasil disimpan ke Firestore',
            updatedAt: payload._updatedAt,
        });
    } catch (error) {
        console.error('[kta-config POST]', error);
        return NextResponse.json(
            { error: 'Gagal menyimpan config' },
            { status: 500 }
        );
    }
}

/**
 * GET /api/kta-config
 * Baca KtaCardConfig dari Firestore: config/kta
 * Fallback ke public/kta-config.json jika Firebase Admin belum dikonfigurasi.
 */
export async function GET() {
    try {
        const app = getAdminApp();
        if (!app) {
            const raw = await readFile(join(process.cwd(), 'public', 'kta-config.json'), 'utf-8');
            return NextResponse.json(JSON.parse(raw));
        }
        const db = getFirestore(app);
        const snap = await db.collection(COLLECTION).doc(DOC_ID).get();
        if (!snap.exists) {
            return NextResponse.json({ error: 'Config tidak ditemukan' }, { status: 404 });
        }
        return NextResponse.json(snap.data());
    } catch (error) {
        console.error('[kta-config GET]', error);
        return NextResponse.json(
            { error: 'Gagal membaca config' },
            { status: 500 }
        );
    }
}
