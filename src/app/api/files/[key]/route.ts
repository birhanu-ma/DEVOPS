import { NextRequest, NextResponse } from 'next/server';
import { readStoredFile } from '@/lib/storage';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ key: string }> }
) {
  try {
    const { key: rawKey } = await params;
    const key = decodeURIComponent(rawKey);
    const stored = await readStoredFile(key);

    if (!stored) {
      return NextResponse.json({ error: 'File not found.' }, { status: 404 });
    }

    const forceDownload = request.nextUrl.searchParams.get('download') === '1';
    const isSafeInlineImage =
      stored.mimeType.startsWith('image/') && stored.mimeType !== 'image/svg+xml';
    const isInlineType = isSafeInlineImage || stored.mimeType === 'application/pdf';
    const dispositionType = forceDownload || !isInlineType ? 'attachment' : 'inline';

    // Strip the UUID prefix when presenting the download filename.
    const cleanName = key.replace(/^[0-9a-f-]{36}-/i, '') || key;

    return new NextResponse(new Uint8Array(stored.buffer), {
      status: 200,
      headers: {
        'Content-Type': stored.mimeType,
        'Content-Disposition': `${dispositionType}; filename="${cleanName}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch (err) {
    console.error('GET /api/files/[key] error:', err);
    return NextResponse.json({ error: 'Failed to read file.' }, { status: 500 });
  }
}
