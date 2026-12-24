import { CopyButton } from './CopyButton.tsx';

export function InstallSnippet({ siteKey, appUrl }: { siteKey: string; appUrl: string }) {
  const script = `<script src="${appUrl}/v.js" data-site="${siteKey}" data-release="YOUR_COMMIT_SHA" defer></script>`;
  const npm = `npm install deployvitals

import { init } from 'deployvitals';
init({
  siteKey: '${siteKey}',
  endpoint: '${appUrl}/api/ingest',
  release: process.env.NEXT_PUBLIC_COMMIT_SHA, // optional, enables release comparison
});`;
  return (
    <div className="grid" style={{ gridTemplateColumns: '1fr' }}>
      <div>
        <div className="row" style={{ justifyContent: 'space-between' }}><strong>Script tag</strong><CopyButton text={script} /></div>
        <pre>{script}</pre>
      </div>
      <div>
        <div className="row" style={{ justifyContent: 'space-between' }}><strong>npm</strong><CopyButton text={npm} /></div>
        <pre>{npm}</pre>
      </div>
    </div>
  );
}
