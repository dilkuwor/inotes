import type { Metadata } from 'next';
import SharedNotebook from '@/components/SharedNotebook';

export const metadata: Metadata = { title: 'Shared notebook · iNotes', robots: { index: false, follow: false } };

export default async function SharePage({ params }: PageProps<'/share/[token]'>) {
  const { token } = await params;
  return <SharedNotebook token={token} />;
}
