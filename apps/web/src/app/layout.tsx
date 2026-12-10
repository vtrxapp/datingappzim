import type { Metadata, Viewport } from 'next';
import { Fraunces, Karla } from 'next/font/google';
import { AuthProvider } from '@/lib/auth-context';
import './globals.css';

const fraunces = Fraunces({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-fraunces',
  display: 'swap',
});

const karla = Karla({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-karla',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Tariro: Marriage-minded matches',
  description: 'Curated, safety-first matchmaking for Zimbabweans ready to settle down.',
  manifest: '/manifest.json',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#2B6157',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${fraunces.variable} ${karla.variable}`}>
      <body className="h-full bg-brand-50">
        <AuthProvider>
          <div className="mx-auto flex h-full max-w-app flex-col overflow-y-auto overscroll-none">{children}</div>
        </AuthProvider>
      </body>
    </html>
  );
}
