const express = require('express');
const router = express.Router();
const cloudinary = require('cloudinary').v2;
const { getFirestore } = require('../config/firebase');
const { verifyToken } = require('../middleware/authMiddleware');

function extractPublicId(url) {
    if (!url || typeof url !== 'string' || !url.includes('/upload/')) return null;
    const afterUpload = url.split('/upload/')[1];
    if (!afterUpload) return null;
    const withoutQuery = afterUpload.split('?')[0];
    const withoutVersion = withoutQuery.replace(/^v\d+\//, '');
    const lastDot = withoutVersion.lastIndexOf('.');
    return lastDot > 0 ? withoutVersion.slice(0, lastDot) : withoutVersion;
}

// Configure Cloudinary
cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
});

/**
 * GET /api/media/sign-upload
 * Generate signature for secure Cloudinary upload from client
 */
router.get('/sign-upload', verifyToken, (req, res) => {
    try {
        const folder = req.query.folder || 'members';
        const timestamp = Math.round(new Date().getTime() / 1000);
        const signature = cloudinary.utils.api_sign_request(
            {
                timestamp: timestamp,
                upload_preset: process.env.CLOUDINARY_UPLOAD_PRESET || 'LMPweb',
                folder: folder,
            },
            process.env.CLOUDINARY_API_SECRET
        );

        res.json({
            success: true,
            signature,
            timestamp,
            folder,
            cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
            api_key: process.env.CLOUDINARY_API_KEY,
            upload_preset: process.env.CLOUDINARY_UPLOAD_PRESET || 'LMPweb',
        });
    } catch (error) {
        console.error('Cloudinary signature error:', error);
        res.status(500).json({ success: false, message: 'Gagal membuat signature media' });
    }
});

/**
 * DELETE /api/media/asset
 * Server-side delete of a Cloudinary asset by public_id.
 * Restricted to admins or the verified owner of the asset.
 * Body: { public_id: string }
 */
router.delete('/asset', verifyToken, async (req, res) => {
    try {
        const rawPublicId = req.body && req.body.public_id;
        if (typeof rawPublicId !== 'string') {
            return res.status(400).json({ success: false, message: 'public_id diperlukan' });
        }
        const public_id = rawPublicId.trim();
        if (
            !public_id ||
            public_id.length > 256 ||
            public_id.startsWith('/') ||
            public_id.includes('..')
        ) {
            return res.status(400).json({ success: false, message: 'public_id tidak valid' });
        }

        const db = getFirestore();
        const userDoc = await db.collection('users').doc(req.uid).get();
        const userData = userDoc.exists ? userDoc.data() || {} : {};
        const isAdmin = userData.role === 'admin';

        if (!isAdmin) {
            const ownedIds = new Set(
                [
                    extractPublicId(userData.photoURL),
                    extractPublicId(userData.ktpURL),
                ].filter(Boolean)
            );

            if (!ownedIds.has(public_id)) {
                const paymentsSnap = await db
                    .collection('payment_confirmations')
                    .where('uid', '==', req.uid)
                    .get();

                paymentsSnap.forEach((doc) => {
                    const data = doc.data() || {};
                    const buktiUrl = (data.confirmation && data.confirmation.buktiUrl) || data.buktiUrl;
                    const id = extractPublicId(buktiUrl);
                    if (id) ownedIds.add(id);
                });
            }

            if (!ownedIds.has(public_id)) {
                return res.status(403).json({
                    success: false,
                    message: 'Tidak memiliki izin untuk menghapus aset ini',
                });
            }
        }

        const result = await cloudinary.uploader.destroy(public_id, { invalidate: true });
        res.json({ success: true, result });
    } catch (error) {
        console.error('Cloudinary delete error:', error);
        res.status(500).json({ success: false, message: 'Gagal menghapus aset dari Cloudinary' });
    }
});

module.exports = router;
