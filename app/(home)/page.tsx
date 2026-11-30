import { redirect } from 'next/navigation';

export default function HomePage() {
  // a static export cannot send a redirect, so the page forwards the browser itself
  if (process.env.STATIC_EXPORT) {
    return (
      <>
        <meta httpEquiv="refresh" content="0; url=/overview/" />
        <a href="/overview/">Go to the overview</a>
      </>
    );
  }
  redirect('/overview');
}
