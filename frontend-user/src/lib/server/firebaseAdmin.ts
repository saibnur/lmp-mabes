import { initializeApp, getApps, cert, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import type { NextRequest } from 'next/server';

export function getOptionalAdminApp(): App | null {
    const raw =
        process.env.FIREBASE_SERVICE_ACCOUNT_JSON ||
        process.env.FIREBASE_SERVICE_ACCOUNT;

    if (!raw) {
        return null;
    }

    try {
        if (getApps().length > 0) {
            return getApps()[0] as App;
        }
        const parsed = JSON.parse(raw.trim());
        if (typeof parsed.private_key === 'string') {
            parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
        }
        return initializeApp({
            credential: cert(parsed),
        });
    } catch (error) {
        console.error('[firebaseAdmin] Failed to initialize:', error);
        return null;
    }
}

export function getOptionalAdminDb(): Firestore | null {
    const app = getOptionalAdminApp();
    return app ? getFirestore(app) : null;
}

export interface PostAuthContext {
    uid: string | null;
    role: string | null;
    regionId: string | null;
    regionLevel: string | null;
}

export async function getOptionalPostAuthContext(
    req: NextRequest,
    db: Firestore
): Promise<PostAuthContext> {
    const guest: PostAuthContext = {
        uid: null,
        role: null,
        regionId: null,
        regionLevel: null,
    };

    const app = getOptionalAdminApp();
    if (!app) return guest;

    const authHeader = req.headers.get('authorization') || '';
    if (!authHeader.startsWith('Bearer ')) return guest;

    const token = authHeader.slice(7).trim();
    if (!token) return guest;

    try {
        const decoded = await getAuth(app).verifyIdToken(token);
        const userDoc = await db.collection('users').doc(decoded.uid).get();
        const userData = userDoc.exists ? (userDoc.data() as Record<string, unknown>) : {};
        const kepengurusan = (userData.kepengurusan || {}) as Record<string, unknown>;
        return {
            uid: decoded.uid,
            role: typeof userData.role === 'string' ? userData.role : 'member',
            regionId: typeof kepengurusan.region_id === 'string' ? kepengurusan.region_id : '00',
            regionLevel: typeof kepengurusan.level === 'string' ? kepengurusan.level : 'pusat',
        };
    } catch {
        return guest;
    }
}

function isRegionPrefix(prefix: unknown, fullId: unknown): boolean {
    return (
        typeof prefix === 'string' &&
        typeof fullId === 'string' &&
        prefix.length > 0 &&
        prefix !== '00' &&
        fullId.length >= prefix.length &&
        fullId.startsWith(prefix)
    );
}

export function canReadPostForContext(
    postData: Record<string, unknown> | undefined,
    ctx: PostAuthContext
): boolean {
    if (!postData) return false;

    const author = (postData.author || {}) as Record<string, unknown>;
    const isAdminOrAuthor = Boolean(ctx.uid && (ctx.role === 'admin' || author.uid === ctx.uid));
    const isPublished = postData.status === 'published';

    if (!isPublished && !isAdminOrAuthor) {
        return false;
    }

    const v = (postData.visibility || null) as Record<string, unknown> | null;

    // Pengunjung belum login hanya boleh melihat berita published berskala nasional
    if (!ctx.uid) {
        return isPublished && v?.scope === 'national';
    }

    if (isAdminOrAuthor) return true;
    if (!v) return false;
    if (v.scope === 'national') return true;
    if (ctx.regionLevel === 'pusat') return true;
    if (v.region_id === ctx.regionId) return true;
    if (v.visible_to_ancestors && isRegionPrefix(ctx.regionId, v.region_id)) return true;
    if (v.visible_to_descendants && isRegionPrefix(v.region_id, ctx.regionId)) return true;
    return false;
}
