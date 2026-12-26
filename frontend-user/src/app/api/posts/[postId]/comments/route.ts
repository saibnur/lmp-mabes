import { NextRequest, NextResponse } from 'next/server';
import {
    getOptionalAdminDb,
    getOptionalPostAuthContext,
    canReadPostForContext,
} from '@/lib/server/firebaseAdmin';

const COLLECTION = 'posts';

export async function GET(
    req: NextRequest,
    context: { params: Promise<{ postId: string }> }
) {
    try {
        const { postId } = await context.params;
        const db = getOptionalAdminDb();
        if (!db) {
            return NextResponse.json({ success: true, comments: [], nextCursor: null, hasMore: false });
        }

        const postDoc = await db.collection(COLLECTION).doc(postId).get();
        if (!postDoc.exists) {
            return NextResponse.json({ success: true, comments: [], nextCursor: null, hasMore: false });
        }

        const ctx = await getOptionalPostAuthContext(req, db);
        if (!canReadPostForContext(postDoc.data() as Record<string, unknown>, ctx)) {
            return NextResponse.json(
                { success: false, message: 'Akses ke komentar artikel ini dibatasi' },
                { status: 403 }
            );
        }

        const { searchParams } = new URL(req.url);
        const pageSize = Math.min(parseInt(searchParams.get('limit') || '50', 10) || 50, 100);
        const cursorDocId = searchParams.get('cursor') || null;

        let q = db
            .collection(COLLECTION)
            .doc(postId)
            .collection('comments')
            .orderBy('created_at', 'asc')
            .limit(pageSize + 1);

        if (cursorDocId) {
            const cursorDoc = await db
                .collection(COLLECTION)
                .doc(postId)
                .collection('comments')
                .doc(cursorDocId)
                .get();
            if (cursorDoc.exists) {
                q = q.startAfter(cursorDoc);
            }
        }

        const snapshot = await q.get();
        const hasMore = snapshot.docs.length > pageSize;
        const docs = hasMore ? snapshot.docs.slice(0, pageSize) : snapshot.docs;
        const comments = docs.map((d) => ({ id: d.id, ...d.data() }));
        const nextCursor = hasMore ? docs[docs.length - 1].id : null;

        return NextResponse.json({ success: true, comments, nextCursor, hasMore });
    } catch (error) {
        console.error('[GET /api/posts/[postId]/comments]', error);
        return NextResponse.json({ success: true, comments: [], nextCursor: null, hasMore: false });
    }
}
