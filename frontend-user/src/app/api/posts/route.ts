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
            return NextResponse.json({
                success: true,
                posts: [],
                nextCursor: null,
                hasMore: false,
            });
        }

        const ctx = await getOptionalPostAuthContext(req, db);
        const { searchParams } = new URL(req.url);
        const pageSize = Math.min(parseInt(searchParams.get('limit') || '20', 10) || 20, 50);
        const category = searchParams.get('category') || null;
        const cursorDocId = searchParams.get('cursor') || null;

        let q = category
            ? db.collection(COLLECTION)
                  .where('status', '==', 'published')
                  .where('category', '==', category)
                  .orderBy('created_at', 'desc')
            : db.collection(COLLECTION)
                  .where('status', '==', 'published')
                  .orderBy('is_pinned', 'desc')
                  .orderBy('created_at', 'desc');

        if (cursorDocId) {
            const cursorDoc = await db.collection(COLLECTION).doc(cursorDocId).get();
            if (cursorDoc.exists) {
                q = q.startAfter(cursorDoc);
            }
        }

        const snapshot = await q.limit(pageSize + 1).get();
        const hasMore = snapshot.docs.length > pageSize;
        const docs = hasMore ? snapshot.docs.slice(0, pageSize) : snapshot.docs;
        const posts = docs
            .map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }))
            .filter((post) => canReadPostForContext(post, ctx));
        const nextCursor = hasMore ? docs[docs.length - 1].id : null;

        return NextResponse.json({ success: true, posts, nextCursor, hasMore });
    } catch (error) {
        console.error('[GET /api/posts]', error);
        return NextResponse.json({
            success: true,
            posts: [],
            nextCursor: null,
            hasMore: false,
        });
    }
}
