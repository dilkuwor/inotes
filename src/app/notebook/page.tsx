'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import NotebookView from '@/components/NotebookView';

function NotebookRoute() {
  const id = useSearchParams().get('id');
  if (!id) return <div className="p-8">No notebook selected.</div>;
  return <NotebookView notebookId={id} />;
}

export default function NotebookPage() {
  return (
    <Suspense>
      <NotebookRoute />
    </Suspense>
  );
}
