import axios from 'axios';

/**
 * API Client standard untuk LMP Superapp.
 * Secara otomatis menggunakan NEXT_PUBLIC_API_URL sebagai base,
 * atau same-origin Next.js API routes jika env tidak diset.
 */
function resolveApiBaseUrl(): string {
    const rawBaseUrl = (process.env.NEXT_PUBLIC_API_URL || '').trim();
    const cleaned = rawBaseUrl.replace(/\/+$/, '').replace(/\/api$/i, '');
    if (!cleaned) return '';

    try {
        const parsed = new URL(cleaned);
        const isLoopbackTarget = ['localhost', '127.0.0.1', '0.0.0.0', '[::1]'].includes(parsed.hostname);
        const isLegacyMemberPath = /\/member$/i.test(parsed.pathname);

        // Path legacy /member tidak ada di backend Express (route ada di /api/*)
        if (isLoopbackTarget && isLegacyMemberPath) {
            return '';
        }

        // Saat dibuka dari domain remote (preview/cloud/produksi), loopback tidak bisa diakses dari browser
        if (typeof window !== 'undefined' && isLoopbackTarget) {
            const isWindowLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
            if (!isWindowLoopback) {
                return '';
            }
        }
    } catch {
        // Jika bukan URL absolut valid, gunakan nilai yang sudah dibersihkan
    }

    return cleaned;
}

const baseURL = resolveApiBaseUrl();

export const apiClient = axios.create({
    baseURL,
    headers: {
        'Content-Type': 'application/json',
    },
    withCredentials: true,
});

apiClient.interceptors.response.use(
    (response) => response,
    (error) => {
        console.error('[API Error]:', error.response?.data || error.message);
        return Promise.reject(error);
    }
);

export default apiClient;
