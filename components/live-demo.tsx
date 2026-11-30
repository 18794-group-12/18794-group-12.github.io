'use client';

/* The Gradio live demo (project/gradio) inside the Demo page.
   Local = the app running on this laptop (fast, works offline, used in the talk);
   Online = a public copy, once one is hosted (set ONLINE_URL). */

import { ExternalLink, Laptop, Globe } from 'lucide-react';
import { useEffect, useState } from 'react';

// Set ONLINE_URL once the app is hosted somewhere public (Hugging Face Spaces now needs a paid plan for Gradio).
const ONLINE_URL: string | null = null;

const SOURCES = {
  local: { label: 'Local', url: 'http://127.0.0.1:7860', icon: Laptop },
  online: { label: 'Online', url: ONLINE_URL, icon: Globe },
} as const;
type Source = keyof typeof SOURCES;

export function LiveDemo() {
  const [source, setSource] = useState<Source>('online');
  const [up, setUp] = useState<boolean | null>(null);

  // on the presenter's laptop, start with the local app
  useEffect(() => {
    if (['localhost', '127.0.0.1'].includes(window.location.hostname)) setSource('local');
  }, []);

  // is the local app running? (an opaque no-cors request is enough to tell)
  useEffect(() => {
    if (source !== 'local') return;
    setUp(null);
    fetch(`${SOURCES.local.url}/config`, { mode: 'no-cors' })
      .then(() => setUp(true))
      .catch(() => setUp(false));
  }, [source]);

  const s = SOURCES[source];
  return (
    <figure className="fig not-prose">
      <div className="demo-bar">
        <div className="demo-switch">
          {(Object.keys(SOURCES) as Source[]).map((k) => {
            const Icon = SOURCES[k].icon;
            return (
              <button key={k} type="button" className={k === source ? 'on' : ''} onClick={() => setSource(k)}>
                <Icon size={14} />
                {SOURCES[k].label}
              </button>
            );
          })}
        </div>
        {s.url ? (
          <a href={s.url} target="_blank" rel="noreferrer" className="demo-open">
            Open in a new tab <ExternalLink size={13} />
          </a>
        ) : null}
      </div>
      <div className="fig-card demo-frame">
        {!s.url ? (
          <div className="demo-off">
            <b>The online copy is not up yet.</b>
            <p>During the talk the demo runs live on the presenter&apos;s laptop.</p>
          </div>
        ) : source === 'local' && up === false ? (
          <div className="demo-off">
            <b>The local demo is not running.</b>
            <p>Start it on this laptop, then reload:</p>
            <code>~/.venvs/18794-demo/bin/python project/gradio/app.py</code>
            <p>
              Or switch to <button type="button" onClick={() => setSource('online')}>Online</button>.
            </p>
          </div>
        ) : (
          <iframe key={source} src={s.url ?? undefined} title="Live demo" allow="clipboard-write" />
        )}
      </div>
      <div className="fig-foot">
        <figcaption className="fig-cap">
          Every model behind this site, run on your image: ResNet-18, filters, crop sizes, CLIP / DINOv2 probes and the α sweep.
          The local version runs on this laptop&apos;s GPU, about 4 seconds per image.
        </figcaption>
      </div>
    </figure>
  );
}
