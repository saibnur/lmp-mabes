import { NextRequest, NextResponse } from 'next/server';
import {
    getOptionalAdminDb,
    getOptionalPostAuthContext,
    canReadPostForContext,
} from '@/lib/server/firebaseAdmin';

const COLLECTION = 'posts';

export async function GET(req: NextRequest) {
    try {
        const db = getOptionalAdminDb();
        if (!db) {
            return NextResponse.json({ success: true, post: null });
        }

        const ctx = await getOptionalPostAuthContext(req, db);
        const fetchLimit = ctx.uid ? 10 : 20;

        const snapshot = await db
            .collection(COLLECTION)
            .where('status', '==', 'published')
            .where('is_pinned', '==', true)
            .orderBy('created_at', 'desc')
            .limit(fetchLimit)
            .get();

        const visibleDoc = snapshot.docs.find((d) =>
            canReadPostForContext(d.data() as Record<string, unknown>, ctx)
        );
        if (!visibleDoc) {
            return NextResponse.json({ success: true, post: null });
        }

        return NextResponse.json({ success: true, post: { id: visibleDoc.id, ...visibleDoc.data() } });
    } catch (error) {
        console.error('[GET /api/posts/pinned]', error);
        return NextResponse.json({ success: true, post: null });
    }
}
