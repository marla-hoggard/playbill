import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { Providers } from './providers';
import Header from '@/components/layout/header';
import { getCurrentUser } from '@/server/auth/session';
import styles from './layout.module.css';

const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-inter',
});

export const metadata: Metadata = {
  title: { template: 'Playbill · %s', default: 'Playbill' },
  description: 'Playbill tracker',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={inter.variable}>
      <body>
        {/* Not awaited: only the components that read the user wait for the session */}
        <Providers userPromise={getCurrentUser()}>
          <Header />
          <main className={styles.main}>{children}</main>
        </Providers>
      </body>
    </html>
  );
}
