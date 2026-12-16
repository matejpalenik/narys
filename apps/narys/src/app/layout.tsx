import type { Metadata } from 'next';
import type { PropsWithChildren } from 'react';
import '@narys/ui/globals.css';

export const metadata: Metadata = { title: 'Narys' };

export default function RootLayout({ children }: PropsWithChildren) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
