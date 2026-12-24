import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { GeistMono } from 'geist/font/mono';
import { Providers } from '@/components/providers';
import { SiteHeader } from '@/components/site-header';
import { SiteFooter } from '@/components/site-footer';
import { DemoBanner } from '@/components/demo-banner';
import { dataMode } from '@/lib/config';
import './globals.css';

// Inter and Inter Display (SIL OFL 1.1), self-hosted and subset to Latin. See src/fonts/LICENSE-Inter.txt.
const text = localFont({
  variable: '--font-text',
  display: 'swap',
  src: [
    { path: '../fonts/Inter-Regular.woff2', weight: '400', style: 'normal' },
    { path: '../fonts/Inter-Medium.woff2', weight: '500', style: 'normal' },
    { path: '../fonts/Inter-SemiBold.woff2', weight: '600', style: 'normal' },
  ],
});
const display = localFont({
  variable: '--font-display-face',
  display: 'swap',
  src: [
    { path: '../fonts/InterDisplay-Regular.woff2', weight: '400', style: 'normal' },
    { path: '../fonts/InterDisplay-Medium.woff2', weight: '500', style: 'normal' },
    { path: '../fonts/InterDisplay-SemiBold.woff2', weight: '600', style: 'normal' },
  ],
});

export const metadata: Metadata = {
  metadataBase: new URL('https://lenstrade.vercel.app'),
  title: { default: 'LENS — Every trade, in plain sight', template: '%s · LENS' },
  description:
    'Discover Solana traders with verified on-chain records and mirror their spot trades with your own wallet, your own sizing and your own limits.',
  openGraph: { siteName: 'LENS', type: 'website' },
  twitter: { card: 'summary_large_image' },
};

export const viewport: Viewport = { themeColor: '#0b0b26', colorScheme: 'light' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const demo = dataMode() === 'demo';
  return (
    <html lang="en" suppressHydrationWarning className={`${text.variable} ${display.variable} ${GeistMono.variable}`}>
      <body className="flex min-h-dvh flex-col font-sans">
        {/* Marks the document as JS-capable so scroll reveals can start hidden. */}
        <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
        <Providers>
          <SiteHeader />
          {demo && <DemoBanner />}
          <main className="flex-1">{children}</main>
          <SiteFooter />
        </Providers>
      </body>
    </html>
  );
}
