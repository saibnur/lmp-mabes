import axios from 'axios';

/**
 * Standard API Client for LMP Admin Dashboard.
 */

function resolveApiBaseUrl(): string {
    const rawBaseUrl = (process.env.NEXT_PUBLIC_API_URL || '').trim();
    const cleaned = rawBaseUrl.replace(/\/+$/, '').replace(/\/api$/i, '');
    if (!cleaned) return '';

    try {
        const parsed = new URL(cleaned);
        const isLoopbackTarget = ['localhost', '127.0.0.1', '0.0.0.0', '[::1]'].includes(parsed.hostname);
        const isLegacyAdminOrMemberPath = /\/(member|admin)$/i.test(parsed.pathname);

        if (isLoopbackTarget && isLegacyAdminOrMemberPath) {
            return '';
        }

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
        console.error('[Admin API Error]:', error.response?.data || error.message);
        return Promise.reject(error);
    }
);

export default apiClient;
