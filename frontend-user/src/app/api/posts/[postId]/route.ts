import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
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
            return NextResponse.json({ success: false, message: 'Post tidak ditemukan' }, { status: 404 });
        }

        const postRef = db.collection(COLLECTION).doc(postId);
        const postDoc = await postRef.get();
        if (!postDoc.exists) {
            return NextResponse.json({ success: false, message: 'Post tidak ditemukan' }, { status: 404 });
        }

        const postData = postDoc.data() as Record<string, unknown>;
        const ctx = await getOptionalPostAuthContext(req, db);
        if (!canReadPostForContext(postData, ctx)) {
            if (postData.status !== 'published') {
                return NextResponse.json({ success: false, message: 'Post tidak ditemukan' }, { status: 404 });
            }
            return NextResponse.json(
                { success: false, message: 'Silakan masuk untuk melihat artikel wilayah ini' },
                { status: 403 }
            );
        }

        postRef.update({
            'metrics.view_count': FieldValue.increment(1),
        }).catch(() => {});

        return NextResponse.json({ success: true, post: { id: postDoc.id, ...postData } });
    } catch (error) {
        console.error('[GET /api/posts/[postId]]', error);
        return NextResponse.json({ success: false, message: 'Gagal memuat post' }, { status: 500 });
    }
}
