'use client';

import { useEffect, useState } from 'react';
import type { Page } from '@/lib/db';
import { PAGE_H, PAGE_W } from '@/lib/ink';
import { renderPageCanvas } from '@/lib/files';

/** Small rendered preview of a page; re-renders whenever the page changes. */
export default function PageThumb({ page }: { page: Page }) {
  const [url, setUrl] = useState<string>();

  useEffect(() => {
    let alive = true;
    renderPageCanvas(page.id, 0.3).then((c) => alive && setUrl(c.toDataURL('image/png')));
    return () => {
      alive = false;
    };
  }, [page.id, page.updatedAt, page.template, page.backgroundId]);

  return (
    <div className="bg-white rounded-md shadow ring-1 ring-black/5 overflow-hidden" style={{ aspectRatio: `${PAGE_W} / ${PAGE_H}` }}>
      {url && <img src={url} alt="" className="w-full h-full object-cover" draggable={false} />}
    </div>
  );
}
