'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Editor from '@/components/Editor';

function EditorRoute() {
  const params = useSearchParams();
  // The editor scrolls between pages itself and keeps the URL in sync with
  // history.replaceState, so only read the starting page once.
  const [id] = useState(() => params.get('id'));
  if (!id) return <div className="p-8">No page selected.</div>;
  return <Editor pageId={id} />;
}

export default function EditorPage() {
  return (
    <Suspense>
      <EditorRoute />
    </Suspense>
  );
}
