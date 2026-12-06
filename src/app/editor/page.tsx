'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Editor from '@/components/Editor';

function EditorRoute() {
  const id = useSearchParams().get('id');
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
