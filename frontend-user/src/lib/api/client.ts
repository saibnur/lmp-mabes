import axios from 'axios';

/**
 * API Client standard untuk LMP Superapp.
 * Secara otomatis menggunakan NEXT_PUBLIC_API_URL sebagai base,
 * atau same-origin Next.js API routes jika env tidak diset.
 */
const rawBaseUrl = process.env.NEXT_PUBLIC_API_URL || '';
const baseURL = rawBaseUrl.replace(/\/+$/, '').replace(/\/api$/, '');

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
