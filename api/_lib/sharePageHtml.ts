import type { ShareSummary } from '../../src/library/shareValidate.js';

export const SHARE_PAGE_CSP = "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function taskLabel(task: string): string {
  return task
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export type SharePageState =
  | { kind: 'ok'; summary: Omit<ShareSummary, 'id'> }
  | { kind: 'not_found' }
  | { kind: 'invalid' }
  | { kind: 'unsupported_version' };

export function renderSharePageHtml(opts: {
  origin: string;
  id: string;
  state: SharePageState;
}): string {
  const { origin, id, state } = opts;
  const openUrl = `/?share=${encodeURIComponent(id)}`;
  const shareUrl = `${origin}/share/${encodeURIComponent(id)}`;
  const apiUrl = `/api/share/${encodeURIComponent(id)}`;

  if (state.kind !== 'ok') {
    const title = 'Shared creature — Solemn Sandbox';
    const message =
      state.kind === 'not_found'
        ? 'This shared creature could not be found.'
        : state.kind === 'unsupported_version'
          ? 'This creature was created with an incompatible version of Solemn Sandbox.'
          : 'This shared file is not a valid Solemn Sandbox creature.';
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(message)}" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(message)}" />
  <meta property="og:type" content="website" />
  <meta property="og:url" content="${escapeHtml(shareUrl)}" />
  <meta name="twitter:card" content="summary" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@0,9..40,400;0,9..40,500;0,9..40,650&family=Fraunces:opsz,wght@9..144,600;9..144,700&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="/share-preview.css" />
</head>
<body>
  <main class="share-page">
    <p class="eyebrow">Solemn Sandbox</p>
    <h1>Shared creature</h1>
    <p class="error-msg">${escapeHtml(message)}</p>
    <p class="actions"><a class="btn" href="/">Open Solemn Sandbox</a></p>
  </main>
</body>
</html>`;
  }

  const s = state.summary;
  const name = s.name.trim() || 'Creature';
  const title = `${name} — Solemn Sandbox`;
  const description = `A shared Solemn Sandbox creature trained for ${taskLabel(s.task)}. Fitness: ${s.fitness.toFixed(2)}.`;
  const filename = name.replace(/[^\p{L}\p{N}._-]+/gu, '_') + '_shared.json';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}" />
  <meta property="og:site_name" content="Solemn Sandbox" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(description)}" />
  <meta property="og:type" content="website" />
  <meta property="og:url" content="${escapeHtml(shareUrl)}" />
  <meta name="twitter:card" content="summary" />
  <meta name="twitter:title" content="${escapeHtml(title)}" />
  <meta name="twitter:description" content="${escapeHtml(description)}" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@0,9..40,400;0,9..40,500;0,9..40,650&family=Fraunces:opsz,wght@9..144,600;9..144,700&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="/share-preview.css" />
</head>
<body>
  <main class="share-page">
    <p class="eyebrow">Solemn Sandbox</p>
    <p class="kicker">Shared creature</p>
    <canvas id="preview" width="420" height="260" aria-label="Creature preview"></canvas>
    <h1>${escapeHtml(name)}</h1>
    <dl class="stats">
      <div><dt>Task</dt><dd>${escapeHtml(taskLabel(s.task))}</dd></div>
      <div><dt>Fitness</dt><dd>${escapeHtml(s.fitness.toFixed(2))}</dd></div>
      <div><dt>Joints</dt><dd>${s.joints}</dd></div>
      <div><dt>Bones</dt><dd>${s.bones}</dd></div>
      <div><dt>Muscles</dt><dd>${s.muscles}</dd></div>
      <div><dt>Neural controller</dt><dd>${s.inputCount} inputs · ${s.hiddenCount} hidden · ${s.outputCount} outputs</dd></div>
      <div><dt>Save version</dt><dd>${s.version}</dd></div>
    </dl>
    <p class="actions">
      <a class="btn primary" href="${escapeHtml(openUrl)}">Open in Solemn Sandbox</a>
      <a class="btn" id="download" href="${escapeHtml(apiUrl)}" download="${escapeHtml(filename)}">Download JSON</a>
    </p>
    <p class="hint">Shared creatures contain their saved design and trained controller. Opening does not delete your own saved creatures.</p>
    <p id="status" class="status" role="status" hidden></p>
  </main>
  <script type="module" src="/share-preview.js"></script>
</body>
</html>`;
}
