import type { Post } from '@/models/member.types';

type LegacyPostMediaFields = Post & {
    header_image?: { url?: unknown } | string;
    thumbnail?: unknown;
    imageUrl?: unknown;
    coverImage?: unknown;
    featuredImage?: unknown;
    image?: unknown;
    media?: Post['media'] & {
        url?: unknown;
        cover_url?: unknown;
        thumbnail?: unknown;
    };
};

/**
 * Normalisasi URL gambar agar aman dirender di browser (HTTPS untuk CDN dikenal).
 * Mengembalikan null bila URL kosong atau formatnya tidak valid.
 */
export function normalizeImageUrl(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;

    // Izinkan preview lokal blob/data atau path relatif root
    if (
        trimmed.startsWith('blob:') ||
        trimmed.startsWith('data:image/') ||
        trimmed.startsWith('/')
    ) {
        return trimmed;
    }

    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === 'http:') {
            const shouldUpgrade =
                parsed.hostname.endsWith('cloudinary.com') ||
                parsed.hostname.endsWith('googleusercontent.com');
            if (shouldUpgrade) {
                parsed.protocol = 'https:';
                return parsed.toString();
            }
            return parsed.toString();
        }
        if (parsed.protocol === 'https:') {
            return parsed.toString();
        }
        return null;
    } catch {
        return null;
    }
}

/**
 * Helper tunggal untuk membaca URL foto cover berita di CMS Admin.
 * Mendukung skema aktif `media.header_image.url` dan fallback field legacy.
 */
export function getPostCoverUrl(post?: Partial<Post> | null): string | null {
    if (!post) return null;
    const p = post as Partial<LegacyPostMediaFields>;

    const candidates: unknown[] = [
        p.media?.header_image?.url,
        typeof p.header_image === 'string' ? p.header_image : p.header_image?.url,
        p.media?.cover_url,
        p.media?.thumbnail,
        p.media?.url,
        p.thumbnail,
        p.imageUrl,
        p.coverImage,
        p.featuredImage,
        p.image,
    ];

    for (const candidate of candidates) {
        const normalized = normalizeImageUrl(candidate);
        if (normalized) return normalized;
    }

    return null;
}

/**
 * Optimasi transformasi lebar gambar untuk URL Cloudinary.
 * Aman dipakai untuk URL non-Cloudinary (mengembalikan URL apa adanya).
 */
export function optimizeCloudinaryUrl(url: string | null | undefined, width = 1200): string | null {
    const normalized = normalizeImageUrl(url);
    if (!normalized) return null;
    if (!normalized.includes('res.cloudinary.com') || !normalized.includes('/upload/')) {
        return normalized;
    }
    // Hindari menyisipkan transformasi ganda
    if (/\/upload\/[^/]*[whc]_\d+/.test(normalized)) {
        return normalized;
    }
    return normalized.replace('/upload/', `/upload/w_${width},c_scale,q_auto,f_auto/`);
}
