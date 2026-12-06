import type { Metadata, Viewport } from 'next';
import ClientInit from '@/components/ClientInit';
import './globals.css';

export const metadata: Metadata = {
  title: 'iNotes',
  description: 'Handwritten notes for iPad and Apple Pencil, right in your browser.',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'iNotes', statusBarStyle: 'default' },
  icons: { icon: '/icon.svg', apple: '/apple-touch-icon.png' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: '#f8fafc',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <ClientInit />
        {children}
      </body>
    </html>
  );
}
