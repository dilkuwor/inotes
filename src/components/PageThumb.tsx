'use client';

import { useEffect, useState } from 'react';
import type { Page } from '@/lib/db';
import { PAGE_H, PAGE_W } from '@/lib/ink';
import { renderPageCanvas } from '@/lib/files';

/** Rendered preview of a page; re-renders whenever the page changes. */
export default function PageThumb({
  page,
  scale = 0.3,
  className = '',
}: {
  page: Page;
  scale?: number;
  className?: string;
}) {
  const [url, setUrl] = useState<string>();

  useEffect(() => {
    let alive = true;
    renderPageCanvas(page.id, scale).then((c) => alive && setUrl(c.toDataURL('image/png')));
    return () => {
      alive = false;
    };
  }, [page.id, page.updatedAt, page.template, page.backgroundId, scale]);

  return (
    <div className={`bg-white overflow-hidden ${className}`} style={{ aspectRatio: `${PAGE_W} / ${PAGE_H}` }}>
      {url && <img src={url} alt="" className="w-full h-full object-cover" draggable={false} />}
    </div>
  );
}
