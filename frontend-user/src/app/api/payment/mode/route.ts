import { NextResponse } from 'next/server';

export async function GET() {
    const mode = process.env.PAYMENT_MODE || process.env.NEXT_PUBLIC_PAYMENT_MODE || 'manual';
    return NextResponse.json({ success: true, mode });
}
