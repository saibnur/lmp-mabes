'use client';

import Link from 'next/link';
import { ArrowLeft, ExternalLink, Palette } from 'lucide-react';

const ADMIN_EDITOR_URL = 'https://lmp-admin.vercel.app/dashboard/kta-format-editor';

export default function KtaFormatEditorMovedPage() {
    return (
        <div className="min-h-[70vh] flex items-center justify-center px-4 py-12">
            <div className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-8 shadow-sm text-center space-y-5">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-50 text-red-600">
                    <Palette className="h-7 w-7" />
                </div>

                <div className="space-y-2">
                    <h1 className="text-xl font-black text-slate-900 tracking-tight">
                        Editor Desain KTA Telah Dipindahkan
                    </h1>
                    <p className="text-sm text-slate-600 leading-relaxed">
                        Untuk keamanan dan kemudahan pengelolaan, pengaturan desain kartu KTA kini dipusatkan di
                        <strong> Panel Admin LMP</strong>. Kartu KTA anggota di halaman ini tetap otomatis membaca
                        konfigurasi terbaru.
                    </p>
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
                    <a
                        href={ADMIN_EDITOR_URL}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-5 py-3 text-sm font-bold text-white hover:bg-red-700 transition-colors shadow-sm"
                    >
                        Buka di Admin Panel
                        <ExternalLink className="h-4 w-4" />
                    </a>
                    <Link
                        href="/dashboard/status-keanggotaan"
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50 transition-colors"
                    >
                        <ArrowLeft className="h-4 w-4" />
                        Kembali ke KTA Saya
                    </Link>
                </div>
            </div>
        </div>
    );
}
