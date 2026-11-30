import { redirect } from 'next/navigation';

export default function HomePage() {
  // a static export cannot send a redirect, so the page forwards the browser itself
  if (process.env.STATIC_EXPORT) {
    return (
      <>
        <meta httpEquiv="refresh" content="0; url=/docs/" />
        <a href="/docs/">Go to the docs</a>
      </>
    );
  }
  redirect('/docs');
}
