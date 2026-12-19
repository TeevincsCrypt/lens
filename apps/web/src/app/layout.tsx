import type { Metadata, Viewport } from 'next';
import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import { Providers } from '@/components/providers';
import { SiteHeader } from '@/components/site-header';
import { SiteFooter } from '@/components/site-footer';
import { DemoBanner } from '@/components/demo-banner';
import { dataMode } from '@/lib/config';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'LENS — Discover strategies. Follow traders. Stay in control.', template: '%s · LENS' },
  description:
    'LENS is a Solana social trading protocol: discover verifiable on-chain spot strategies and mirror eligible trades with your own capital and your own limits.',
};

export const viewport: Viewport = { themeColor: '#0a0b0d', colorScheme: 'dark' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const demo = dataMode() === 'demo';
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="min-h-dvh font-sans">
        <Providers>
          <SiteHeader />
          {demo && <DemoBanner />}
          <main>{children}</main>
          <SiteFooter />
        </Providers>
      </body>
    </html>
  );
}
