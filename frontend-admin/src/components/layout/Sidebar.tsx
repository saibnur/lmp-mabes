'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import {
    LayoutDashboard,
    Users,
    ShieldCheck,
    Newspaper,
    LogOut,
    X,
    Building2,
    Palette,
} from 'lucide-react';
import { useAuth } from '@/viewmodels/useAuth';
import { adminPaymentService } from '@/services/adminPaymentService';

// ─── Feature Flag ────────────────────────────────────────────────────────────
const PAYMENT_MODE = process.env.NEXT_PUBLIC_PAYMENT_MODE || 'midtrans';

const NAV_ITEMS = [
    { href: '/dashboard', label: 'Home', icon: LayoutDashboard },
    { href: '/dashboard/members', label: 'Data Member', icon: Users },
    { href: '/dashboard/verification', label: 'Verifikasi KTP', icon: ShieldCheck },
    { href: '/dashboard/news', label: 'Berita & CMS', icon: Newspaper },
    { href: '/dashboard/kta-format-editor', label: 'Desain KTA', icon: Palette },
    ...(PAYMENT_MODE === 'manual'
        ? [{ href: '/dashboard/pembayaran-manual', label: 'Pembayaran Manual', icon: Building2 }]
        : []),
];

interface SidebarProps {
    open: boolean;
    onClose: () => void;
}

export default function Sidebar({ open, onClose }: SidebarProps) {
    const pathname = usePathname();
    const { logout, user } = useAuth();
    const [pendingCount, setPendingCount] = useState(0);

    // Fetch pending payment count for badge
    const fetchPendingCount = useCallback(async () => {
        if (PAYMENT_MODE !== 'manual' || !user) return;
        try {
            const token = await user.getIdToken();
            const count = await adminPaymentService.getPendingCount(token);
            setPendingCount(count);
        } catch {
            // Silently fail — badge just won't show
        }
    }, [user]);

    useEffect(() => { fetchPendingCount(); }, [fetchPendingCount]);

    useEffect(() => {
        if (open) {
            document.body.style.overflow = 'hidden';
        } else {
            document.body.style.overflow = 'unset';
        }
        return () => {
            document.body.style.overflow = 'unset';
        };
    }, [open]);

    /** Shared sidebar inner content — do NOT extract into a component
     *  to avoid rendering the logout button twice (desktop + mobile). */
    const renderSidebarContent = () => (
        <div className="flex h-full flex-col bg-slate-900 text-white">
            {/* Mobile Header */}
            <div className="flex items-center justify-between p-4 lg:hidden border-b border-slate-800">
                <Link href="/dashboard" className="flex items-center gap-3">
                    <div className="relative h-8 w-10 shrink-0 overflow-hidden rounded-md bg-white p-1">
                        <img src="/logo-lmp.svg" alt="LMP" className="h-full w-full object-contain" />
                    </div>
                    <span className="text-lg font-black tracking-tighter uppercase italic">
                        LMP <span className="text-red-600">Admin</span>
                    </span>
                </Link>
                <button onClick={onClose} className="p-2 text-slate-400 hover:text-white">
                    <X className="h-6 w-6" />
                </button>
            </div>

            {/* Logo / Header for Desktop */}
            <div className="hidden lg:flex h-16 items-center gap-3 border-b border-slate-800 px-4 mt-6 mb-2 mx-2">
                <div className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white p-1">
                    <img src="/logo-lmp.svg" alt="LMP Logo" className="h-full w-full object-contain" />
                </div>
                <div>
                    <h1 className="text-sm font-black tracking-tight text-white uppercase italic">LMP Mabes</h1>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-red-500">Admin Panel</p>
                </div>
            </div>

            {/* Navigation */}
            <nav className="flex-1 overflow-y-auto px-4 py-6 space-y-8 no-scrollbar">
                <div>
                    <h3 className="mb-3 px-4 text-xs font-bold uppercase tracking-widest text-slate-500">
                        Menu Utama
                    </h3>
                    <ul className="space-y-1">
                        {NAV_ITEMS.map((item) => {
                            const isActive =
                                item.href === '/dashboard'
                                    ? pathname === '/dashboard'
                                    : pathname.startsWith(item.href);
                            const Icon = item.icon;
                            const showBadge = item.href === '/dashboard/pembayaran-manual' && pendingCount > 0;
                            return (
                                <li key={item.href}>
                                    <Link
                                        href={item.href}
                                        onClick={onClose}
                                        className={`flex items-center justify-between rounded-xl px-4 py-3 text-sm font-bold transition-all duration-200 group ${isActive
                                            ? 'bg-red-600 text-white shadow-lg shadow-red-900/20'
                                            : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                                            }`}
                                    >
                                        <div className="flex items-center gap-3">
                                            <Icon className={`h-5 w-5 shrink-0 transition-colors ${isActive ? 'text-white' : 'group-hover:text-red-500'}`} />
                                            {item.label}
                                        </div>
                                        {showBadge && (
                                            <span className="inline-flex items-center justify-center min-w-[1.2rem] h-5 px-1 rounded-full bg-amber-400 text-slate-900 text-[10px] font-black">
                                                {pendingCount > 99 ? '99+' : pendingCount}
                                            </span>
                                        )}
                                    </Link>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            </nav>

            {/* Bottom: version + logout */}
            <div className="border-t border-slate-800 p-4 pb-6">
                <div className="px-4 mb-2 text-[10px] text-slate-500 font-mono">LMP Admin v2.0</div>
                <button
                    onClick={logout}
                    className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-bold text-slate-400
                               hover:bg-red-600/10 hover:text-red-400 transition-all duration-200 group"
                >
                    <LogOut className="h-5 w-5 shrink-0 group-hover:text-red-400" />
                    Keluar / Logout
                </button>
            </div>
        </div>
    );

    return (
        <>
            {/* Desktop Sidebar (lg:flex) */}
            <aside className="hidden lg:flex fixed left-0 top-0 z-40 h-screen w-72 flex-col bg-slate-900 transition-transform shadow-xl shadow-slate-900/10">
                {renderSidebarContent()}
            </aside>

            {/* Mobile Drawer (Overlay + Sidebar) */}
            {open && (
                <div className="fixed inset-0 z-[60] lg:hidden">
                    <div
                        className="absolute inset-0 bg-slate-900/80 backdrop-blur-sm transition-opacity"
                        onClick={onClose}
                    />
                    <div className="absolute inset-y-0 left-0 w-4/5 max-w-sm bg-slate-900 shadow-2xl transition-transform transform translate-x-0">
                        {renderSidebarContent()}
                    </div>
                </div>
            )}
        </>
    );
}

