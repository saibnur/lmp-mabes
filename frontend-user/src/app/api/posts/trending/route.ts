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
            return NextResponse.json({ success: true, posts: [] });
        }

        const ctx = await getOptionalPostAuthContext(req, db);
        const { searchParams } = new URL(req.url);
        const limit = Math.min(parseInt(searchParams.get('limit') || '5', 10) || 5, 10);
        const fetchLimit = Math.min(limit * 4, 40);

        const snapshot = await db
            .collection(COLLECTION)
            .where('status', '==', 'published')
            .orderBy('metrics.view_count', 'desc')
            .limit(fetchLimit)
            .get();

        const posts = snapshot.docs
            .map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }))
            .filter((post) => canReadPostForContext(post, ctx))
            .slice(0, limit);

        return NextResponse.json({ success: true, posts });
    } catch (error) {
        console.error('[GET /api/posts/trending]', error);
        return NextResponse.json({ success: true, posts: [] });
    }
}
