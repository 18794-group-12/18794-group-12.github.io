import { RootProvider } from 'fumadocs-ui/provider/next';
import './global.css';
import { Google_Sans } from 'next/font/google';

export const metadata = {
  metadataBase: new URL('https://18794-group-12.github.io'),
};

const googleSans = Google_Sans({
  subsets: ['latin'],
  variable: '--font-google-sans',
});

export default function Layout({ children }: LayoutProps<'/'>) {
  return (
    <html
      lang="en"
      className={`${googleSans.className} ${googleSans.variable}`}
      suppressHydrationWarning
    >
      <body className="flex flex-col min-h-screen font-sans">
        <RootProvider search={{ options: { type: 'static' } }}>{children}</RootProvider>
      </body>
    </html>
  );
}
