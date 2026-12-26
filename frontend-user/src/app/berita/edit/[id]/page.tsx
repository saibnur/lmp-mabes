'use client';

import { useState, useEffect, use } from 'react';
import { useRouter } from 'next/navigation';
import { useUserProfile } from '@/store/UserProfileProvider';
import { getFirebaseAuth } from '@/lib/firebase';
import { mediaApi } from '@/lib/api/media.api';
import { uploadToCloudinary } from '@/lib/cloudinary';
import { getArticleById } from '@/lib/beritaService';
import { apiClient } from '@/lib/api/client';
import BeritaEditor from '@/features/berita/components/BeritaEditor';
import Toast from '@/app/components/Toast';
import { ArrowLeft, Image as ImageIcon, Loader2, ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import type { Post } from '@/lib/types';

export default function EditBeritaPage({ params }: { params: Promise<{ id: string }> }) {
    const router = useRouter();
    const { id } = use(params);
    const { profile, uid, loading: profileLoading } = useUserProfile();

    const [postItem, setPostItem] = useState<{ id: string; title: string; category: string; htmlBody: string; headerUrl: string; authorUid?: string; isLegacy?: boolean } | null>(null);
    const [isLoading, setIsLoading] = useState(true);

    const [title, setTitle] = useState('');
    const [category, setCategory] = useState('berita');
    const [content, setContent] = useState('');
    const [headerImage, setHeaderImage] = useState<File | null>(null);
    const [headerImagePreview, setHeaderImagePreview] = useState<string | null>(null);

    const [isSubmitting, setIsSubmitting] = useState(false);
    const [headerUploading, setHeaderUploading] = useState(false);
    const [toast, setToast] = useState<{ show: boolean; message: string; type: 'success' | 'error' }>({
        show: false,
        message: '',
        type: 'error',
    });

    useEffect(() => {
        async function fetchArticle() {
            try {
                const headers: Record<string, string> = {};
                const currentUser = getFirebaseAuth().currentUser;
                if (currentUser) {
                    const token = await currentUser.getIdToken();
                    headers.Authorization = `Bearer ${token}`;
                }
                const res = await apiClient.get(`/api/posts/${id}`, { headers });
                const p: Post | undefined = res.data?.post;
                if (p) {
                    const headerUrl = p.media?.header_image?.url || '';
                    setPostItem({
                        id: p.id || id,
                        title: p.title,
                        category: p.category || 'berita',
                        htmlBody: p.content?.html_body || '',
                        headerUrl,
                        authorUid: p.author?.uid,
                        isLegacy: false,
                    });
                    setTitle(p.title);
                    setCategory(p.category || 'berita');
                    setContent(p.content?.html_body || '');
                    if (headerUrl) setHeaderImagePreview(headerUrl);
                    return;
                }
            } catch {
                // Fallback baca artikel lama (read-only) untuk kompatibilitas URL lama
                try {
                    const legacy = await getArticleById(id);
                    if (legacy) {
                        setPostItem({
                            id: legacy.id || id,
                            title: legacy.title,
                            category: legacy.category || 'berita',
                            htmlBody: legacy.content || '',
                            headerUrl: legacy.headerImage || '',
                            authorUid: legacy.authorId,
                            isLegacy: true,
                        });
                        setTitle(legacy.title);
                        setCategory(legacy.category || 'berita');
                        setContent(legacy.content || '');
                        if (legacy.headerImage) setHeaderImagePreview(legacy.headerImage);
                        return;
                    }
                } catch (legacyErr) {
                    console.error('Error fetching legacy article:', legacyErr);
                }
            } finally {
                setIsLoading(false);
            }
            router.push('/berita');
        }
        if (id) {
            fetchArticle();
        }
    }, [id, router]);

    if (profileLoading || isLoading) return <div className="p-8 text-center pt-32">Memuat...</div>;

    if (!uid || !profile) {
        if (typeof window !== 'undefined') {
            router.replace('/login');
        }
        return null;
    }

    if (profile.role !== 'admin') {
        return (
            <div className="bg-slate-50 min-h-screen pt-28 pb-20 px-4">
                <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
                    <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-red-50 text-red-600">
                        <ShieldAlert className="h-7 w-7" />
                    </div>
                    <h1 className="text-xl font-bold text-slate-900 mb-2">Fitur Khusus Admin</h1>
                    <p className="text-sm text-slate-500 mb-6">
                        Pengubahan berita saat ini hanya tersedia untuk pengurus atau admin melalui sistem utama.
                    </p>
                    <Link
                        href="/berita"
                        className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-6 py-3 text-sm font-bold text-white hover:bg-red-600 transition"
                    >
                        <ArrowLeft className="h-4 w-4" />
                        Kembali ke Berita
                    </Link>
                </div>
            </div>
        );
    }

    if (!postItem) return <div className="p-8 text-center pt-32">Artikel tidak ditemukan</div>;

    if (postItem.isLegacy) {
        return (
            <div className="bg-slate-50 min-h-screen pt-28 pb-20 px-4">
                <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
                    <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
                        <ShieldAlert className="h-7 w-7" />
                    </div>
                    <h1 className="text-xl font-bold text-slate-900 mb-2">Artikel Arsip (Read-Only)</h1>
                    <p className="text-sm text-slate-500 mb-6">
                        Artikel ini berasal dari koleksi lama yang telah dibekukan. Silakan buat post baru pada sistem berita utama (posts).
                    </p>
                    <Link
                        href="/berita"
                        className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-6 py-3 text-sm font-bold text-white hover:bg-red-600 transition"
                    >
                        <ArrowLeft className="h-4 w-4" />
                        Kembali ke Berita
                    </Link>
                </div>
            </div>
        );
    }

    const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            setHeaderImage(file);
            setHeaderImagePreview(URL.createObjectURL(file));
        }
    };

    const generateExcerpt = (html: string) => {
        const tempDiv = document.createElement('div');
        tempDiv.innerHTML = html;
        const text = tempDiv.textContent || tempDiv.innerText || '';
        return text.length > 150 ? text.substring(0, 150) + '...' : text;
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!title.trim() || !content.trim()) {
            setToast({ show: true, message: 'Judul dan konten berita tidak boleh kosong.', type: 'error' });
            return;
        }

        setIsSubmitting(true);
        try {
            const auth = getFirebaseAuth();
            const user = auth.currentUser;
            if (!user) throw new Error('Pengguna tidak terautentikasi.');
            const token = await user.getIdToken(true);

            let headerUrl = postItem.headerUrl;
            if (headerImage) {
                setHeaderUploading(true);
                const { data: signRes } = await mediaApi.getSignUpload(token, 'berita/headers');
                if (!signRes.success) throw new Error('Gagal mendapatkan izin unggahan Header.');

                headerUrl = await uploadToCloudinary(headerImage, 'berita/headers', signRes);
                setHeaderUploading(false);
            }

            const excerpt = generateExcerpt(content);

            await apiClient.put(
                `/api/posts/${id}`,
                {
                    title: title.trim(),
                    content: { html_body: content, excerpt, format: 'tiptap_html' },
                    media: { header_image: { url: headerUrl, public_id: '' }, inline_assets: [] },
                    category: category.toLowerCase(),
                },
                { headers: { Authorization: `Bearer ${token}` } }
            );

            setToast({ show: true, message: 'Perubahan berita berhasil disimpan.', type: 'success' });
            router.push(`/berita/${id}`);
        } catch (error) {
            console.error('Error updating post:', error);
            setToast({ show: true, message: 'Gagal menyimpan perubahan. Pastikan Anda login sebagai admin.', type: 'error' });
        } finally {
            setIsSubmitting(false);
            setHeaderUploading(false);
        }
    };

    return (
        <div className="bg-slate-50 min-h-screen pt-24 pb-20">
            <div className="container mx-auto px-4 max-w-4xl">
                <div className="mb-6">
                    <button onClick={() => router.back()} className="inline-flex items-center text-sm font-bold text-slate-500 hover:text-slate-800 transition">
                        <ArrowLeft className="h-4 w-4 mr-2" />
                        Kembali
                    </button>
                </div>

                <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
                    <div className="p-6 md:p-8">
                        <h1 className="text-2xl font-bold text-slate-900 mb-6">Edit Berita</h1>

                        <form onSubmit={handleSubmit} className="space-y-6">
                            {/* Header Image */}
                            <div className="space-y-2">
                                <label className="block text-sm font-bold text-slate-700">
                                    Gambar Header
                                </label>
                                <div className="relative border-2 border-dashed border-slate-300 rounded-xl overflow-hidden bg-slate-50 hover:bg-slate-100 transition h-64 flex flex-col items-center justify-center cursor-pointer">
                                    {headerImagePreview ? (
                                        <>
                                            <img
                                                src={headerImagePreview}
                                                alt="Header preview"
                                                className="w-full h-full object-cover"
                                            />
                                            <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 hover:opacity-100 transition-opacity">
                                                <span className="text-white font-bold px-4 py-2 rounded-lg bg-black/50 backdrop-blur-sm">Ganti Gambar</span>
                                            </div>
                                        </>
                                    ) : (
                                        <div className="flex flex-col items-center gap-3 text-slate-400">
                                            <ImageIcon className="h-10 w-10 text-slate-300" />
                                            <span className="text-sm font-medium">Klik untuk upload gambar header</span>
                                        </div>
                                    )}
                                    <input
                                        type="file"
                                        accept="image/*"
                                        onChange={handleImageChange}
                                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                                    />
                                </div>
                            </div>

                            <div className="grid md:grid-cols-3 gap-6">
                                {/* Judul */}
                                <div className="space-y-2 md:col-span-2">
                                    <label htmlFor="title" className="block text-sm font-bold text-slate-700">
                                        Judul Berita *
                                    </label>
                                    <input
                                        type="text"
                                        id="title"
                                        value={title}
                                        onChange={(e) => setTitle(e.target.value)}
                                        className="w-full rounded-xl border-slate-200 shadow-sm focus:border-red-500 focus:ring-red-500 transition px-4 py-3 bg-white text-slate-900"
                                        placeholder="Masukkan judul..."
                                        maxLength={100}
                                        required
                                    />
                                </div>

                                {/* Kategori */}
                                <div className="space-y-2 md:col-span-1">
                                    <label htmlFor="category" className="block text-sm font-bold text-slate-700">
                                        Kategori
                                    </label>
                                    <select
                                        id="category"
                                        value={category}
                                        onChange={(e) => setCategory(e.target.value)}
                                        className="w-full rounded-xl border-slate-200 shadow-sm focus:border-red-500 focus:ring-red-500 transition px-4 py-3 bg-white text-slate-900"
                                    >
                                        <option value="Berita">Berita</option>
                                        <option value="Kegiatan">Kegiatan</option>
                                        <option value="Sosial">Sosial</option>
                                        <option value="Organisasi">Organisasi</option>
                                    </select>
                                </div>
                            </div>

                            {/* Konten */}
                            <div className="space-y-2">
                                <label className="block text-sm font-bold text-slate-700">
                                    Isi Konten *
                                </label>
                                {content ? (
                                    <BeritaEditor content={content} onChange={setContent} />
                                ) : (
                                    <BeritaEditor content="" onChange={setContent} />
                                )}
                            </div>

                            {/* Actions */}
                            <div className="pt-6 border-t border-slate-100 flex justify-end gap-4">
                                <button
                                    type="button"
                                    onClick={() => router.back()}
                                    className="px-6 py-3 rounded-xl font-bold text-slate-600 hover:bg-slate-100 transition"
                                    disabled={isSubmitting}
                                >
                                    Batal
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSubmitting}
                                    className="px-8 py-3 rounded-xl font-bold text-white bg-red-600 hover:bg-red-700 transition shadow-lg shadow-red-200 disabled:opacity-70 flex items-center gap-2"
                                >
                                    {isSubmitting ? (
                                        <>
                                            <Loader2 className="h-5 w-5 animate-spin" />
                                            {headerUploading ? 'Upload Gambar...' : 'Menyimpan...'}
                                        </>
                                    ) : (
                                        'Simpan Perubahan'
                                    )}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            </div>
            <Toast
                message={toast.message}
                visible={toast.show}
                type={toast.type}
                onClose={() => setToast(t => ({ ...t, show: false }))}
            />
        </div>
    );
}
