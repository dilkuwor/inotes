import { Suspense } from 'react';
import Library from '@/components/Library';

export default function Home() {
  return (
    <Suspense>
      <Library />
    </Suspense>
  );
}
