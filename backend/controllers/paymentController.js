const midtransClient = require('midtrans-client');
const crypto = require('crypto');
const axios = require('axios');
const { getFirestore } = require('../config/firebase');
const admin = require('firebase-admin');

// Konfigurasi Midtrans
const snap = new midtransClient.Snap({
    isProduction: process.env.MIDTRANS_IS_PRODUCTION === 'true',
    serverKey: process.env.MIDTRANS_SERVER_KEY,
    clientKey: process.env.NEXT_PUBLIC_MIDTRANS_CLIENT_KEY
});

/**
 * Create Transaction
 * POST /api/payment/create-transaction
 */
exports.createTransaction = async (req, res) => {
    try {
        const { uid } = req;
        const db = getFirestore();

        // Ambil data user dari Firestore
        const userDoc = await db.collection('users').doc(uid).get();
        if (!userDoc.exists) {
            return res.status(404).json({ success: false, message: 'User tidak ditemukan' });
        }

        const userData = userDoc.data();
        let phone = userData.phone || userData.phoneNumber || '';
        let name = userData.displayName || userData.fullName || 'Member LMP';
        let email = userData.email || '';

        // ROBUSTNESS: Trim data
        phone = phone.trim();
        name = name.trim();
        email = email.trim();

        // FALLBACK EMAIL: Midtrans requires an email address
        if (!email) {
            // Use phone number or UID as fallback local part
            const localPart = phone.replace(/\D/g, '') || uid;
            email = `${localPart}@lmp-member.or.id`.toLowerCase();
        }

        // Generate Order ID: LMP-PAY-DDMMYYYY-RANDOM
        const date = new Date();
        const dateStr = `${String(date.getDate()).padStart(2, '0')}${String(date.getMonth() + 1).padStart(2, '0')}${date.getFullYear()}`;
        const random = Math.random().toString(36).substring(2, 6).toUpperCase();
        const orderId = `LMP-PAY-${dateStr}-${random}`;

        const grossAmount = 25000;

        const parameter = {
            transaction_details: {
                order_id: orderId,
                gross_amount: grossAmount
            },
            item_details: [{
                id: 'MEMBERSHIP_2Y',
                price: grossAmount,
                quantity: 1,
                name: 'Iuran Keanggotaan LMP (2 Tahun)'
            }],
            customer_details: {
                first_name: name,
                email: email,
                phone: phone
            }
        };

        const transaction = await snap.createTransaction(parameter);

        // Update user status to pending
        await db.collection('users').doc(uid).update({
            membershipStatus: 'pending',
            updatedAt: admin.firestore.FieldValue.serverTimestamp()
        });

        // Simpan transaksi ke Firestore
        await db.collection('transactions').doc(orderId).set({
            uid,
            orderId,
            grossAmount,
            status: 'pending',
            snapToken: transaction.token,
            token: transaction.token,
            redirect_url: transaction.redirect_url,
            customerDetails: { name, phone, email },
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
            updatedAt: admin.firestore.FieldValue.serverTimestamp()
        });

        res.status(200).json({
            success: true,
            token: transaction.token,
            snapToken: transaction.token,
            redirect_url: transaction.redirect_url,
            orderId
        });

    } catch (error) {
        console.error('Error in createTransaction:', error);
        res.status(500).json({ success: false, message: 'Gagal membuat transaksi: ' + error.message });
    }
};

/**
 * Midtrans Webhook
 * POST /api/payment/webhook
 * 
 * PETUNJUK NGROK:
 * 1. Jalankan ngrok: ngrok http 5000
 * 2. Salin URL Forwarding (misal: https://abcd-123.ngrok-free.app)
 * 3. Buka Dashboard Midtrans -> Settings -> Configuration
 * 4. Tempel di 'Payment Notification URL': https://abcd-123.ngrok-free.app/api/payment/webhook
 */
exports.midtransWebhook = async (req, res) => {
    try {
        const data = req.body;
        console.log('[Midtrans Webhook] Notifikasi Masuk:', JSON.stringify(data, null, 2));

        const {
            order_id,
            status_code,
            gross_amount,
            signature_key,
            transaction_status,
            fraud_status
        } = data;

        // 1. Verifikasi Signature Key
        // SHA512(order_id + status_code + gross_amount + server_key)
        const serverKey = process.env.MIDTRANS_SERVER_KEY;
        if (!serverKey || !order_id || !status_code || gross_amount === undefined || !signature_key) {
            console.warn('[Payment Webhook] Missing required signature fields');
            return res.status(400).json({ success: false, message: 'Missing required signature fields' });
        }

        const stringToHash = String(order_id) + String(status_code) + String(gross_amount) + serverKey;
        const hashed = crypto.createHash('sha512').update(stringToHash).digest('hex');
        const hashedBuf = Buffer.from(hashed, 'utf8');
        const sigBuf = Buffer.from(String(signature_key), 'utf8');

        if (hashedBuf.length !== sigBuf.length || !crypto.timingSafeEqual(hashedBuf, sigBuf)) {
            console.warn('[Payment Webhook] Invalid Signature Key');
            return res.status(403).json({ success: false, message: 'Invalid Signature Key' });
        }

        const db = getFirestore();
        const transactionRef = db.collection('transactions').doc(String(order_id));

        let finalStatus = 'pending';

        // 2. Logic Status
        if (transaction_status === 'capture') {
            if (fraud_status === 'challenge') {
                finalStatus = 'challenge';
            } else if (fraud_status === 'accept') {
                finalStatus = 'success';
            }
        } else if (transaction_status === 'settlement') {
            finalStatus = 'success';
        } else if (transaction_status === 'cancel' || transaction_status === 'deny' || transaction_status === 'expire') {
            finalStatus = 'failure';
        } else if (transaction_status === 'pending') {
            finalStatus = 'pending';
        }

        const expiryDate = new Date();
        expiryDate.setFullYear(expiryDate.getFullYear() + 2);
        const expiryTimestamp = admin.firestore.Timestamp.fromDate(expiryDate);

        let txOutcome = null;

        // 3. Atomic Transaction + Idempotency Check (semua baca sebelum tulis)
        await db.runTransaction(async (txn) => {
            const transactionDoc = await txn.get(transactionRef);
            if (!transactionDoc.exists) {
                txOutcome = { notFound: true };
                return;
            }

            const transactionData = transactionDoc.data();
            const uid = transactionData.uid;

            // Idempotency: jangan proses ulang transaksi yang sudah sukses
            if (transactionData.status === 'success') {
                txOutcome = { alreadyProcessed: true, uid, orderId: order_id };
                return;
            }

            const userRef = db.collection('users').doc(uid);
            const userDoc = finalStatus === 'success' ? await txn.get(userRef) : null;

            txn.update(transactionRef, {
                status: finalStatus,
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                midtransRawResponse: data
            });

            if (finalStatus === 'success') {
                const userData = userDoc && userDoc.exists ? userDoc.data() : {};
                const userUpdate = {
                    status: 'active',
                    membershipStatus: 'active',
                    membershipExpiry: expiryTimestamp,
                    lastPaymentDate: admin.firestore.FieldValue.serverTimestamp(),
                    orderId: order_id,
                    updatedAt: admin.firestore.FieldValue.serverTimestamp()
                };
                if (!userData.role) {
                    userUpdate.role = 'member';
                }

                // Directly activate membership (KTA is already generated at Step 2)
                txn.update(userRef, userUpdate);

                txOutcome = {
                    activated: true,
                    uid,
                    generatedKta: userData.no_kta || null,
                    customerDetails: transactionData.customerDetails || {}
                };
            } else {
                txOutcome = { updated: true, uid, finalStatus };
            }
        });

        if (txOutcome?.notFound) {
            console.warn(`[Payment Webhook] Transaction ${order_id} not found`);
            return res.status(404).json({ success: false, message: 'Transaction not found' });
        }

        if (txOutcome?.alreadyProcessed) {
            console.log(`[Payment Webhook] Duplicate notification ignored for already-settled order_id=${order_id}`);
            return res.status(200).json({ status: 'OK', alreadyProcessed: true });
        }

        if (txOutcome?.activated) {
            console.log(`[Webhook] Membership activated for uid=${txOutcome.uid}. Existing KTA: ${txOutcome.generatedKta || 'N/A'}`);

            // Kirim Notifikasi WA via Fonnte (dengan no_kta yang sudah ada)
            await sendWaNotification(
                txOutcome.customerDetails.phone,
                txOutcome.customerDetails.name,
                expiryDate,
                txOutcome.generatedKta
            );
        }

        res.status(200).json({ status: 'OK' });

    } catch (error) {
        console.error('Error in payment webhook:', error);
        res.status(500).json({ success: false, message: 'Internal Server Error' });
    }
};

/**
 * Get Transaction Status
 * GET /api/payment/status/:orderId
 * Private — hanya pemilik order atau admin.
 */
exports.getTransactionStatus = async (req, res) => {
    try {
        const { orderId } = req.params;
        if (!orderId || !String(orderId).trim()) {
            return res.status(400).json({ success: false, message: 'orderId wajib diisi' });
        }

        const cleanOrderId = String(orderId).trim();
        const db = getFirestore();

        let orderDoc = await db.collection('transactions').doc(cleanOrderId).get();
        let source = 'midtrans';

        if (!orderDoc.exists) {
            orderDoc = await db.collection('payment_confirmations').doc(cleanOrderId).get();
            source = 'manual';
        }

        if (!orderDoc.exists) {
            return res.status(404).json({ success: false, message: 'Transaksi tidak ditemukan' });
        }

        const orderData = orderDoc.data() || {};

        if (orderData.uid !== req.uid) {
            const callerDoc = await db.collection('users').doc(req.uid).get();
            const isAdmin = callerDoc.exists && callerDoc.data()?.role === 'admin';
            if (!isAdmin) {
                return res.status(403).json({
                    success: false,
                    message: 'Akses ditolak. Anda tidak berhak melihat transaksi ini.',
                });
            }
        }

        const toIso = (ts) => (ts && typeof ts.toDate === 'function' ? ts.toDate().toISOString() : null);

        return res.status(200).json({
            success: true,
            data: {
                orderId: orderData.orderId || orderDoc.id,
                status: orderData.status || 'pending',
                grossAmount: orderData.grossAmount ?? null,
                paymentMethod: orderData.paymentMethod || source,
                createdAt: toIso(orderData.createdAt),
                updatedAt: toIso(orderData.updatedAt),
            },
        });
    } catch (error) {
        console.error('[Payment] getTransactionStatus error:', error);
        return res.status(500).json({ success: false, message: 'Gagal memeriksa status transaksi' });
    }
};

/**
 * Utility to send WA notification via Fonnte
 */
async function sendWaNotification(phone, name, expiryDate, no_kta = null) {
    try {
        const fonnteToken = process.env.FONNTE_TOKEN;
        if (!fonnteToken) {
            console.warn('[Fonnte] Token tidak ditemukan di .env');
            return;
        }

        const formattedDate = expiryDate.toLocaleDateString('id-ID', {
            day: 'numeric',
            month: 'long',
            year: 'numeric'
        });

        const ktaLine = no_kta
            ? `\n🪪 *No. KTA Anda:* ${no_kta}`
            : '';

        const message = `Assalamualaikum ${name},\n\n✅ *Pembayaran Iuran Keanggotaan LMP Berhasil!*${ktaLine}\n\nAkun Anda kini aktif sebagai *Kader Resmi LMP* hingga *${formattedDate}*.\n\nSilakan buka aplikasi untuk melihat *KTA Digital* Anda.\n\nTetap semangat membangun negeri! 🇮🇩\n\n- *Mabes LMP*`;

        await axios.post('https://api.fonnte.com/send', {
            target: phone,
            message: message
        }, {
            headers: {
                Authorization: fonnteToken
            }
        });

        console.log(`[Fonnte] Notifikasi berhasil dikirim ke ${phone}`);
    } catch (err) {
        console.error('[Fonnte] Gagal mengirim notifikasi:', err.message);
    }
}
