/** The pages a user sees after coming back from an email provider. */

const STYLE = `
  body { font-family: Arial, sans-serif; max-width: 560px; margin: 50px auto; padding: 20px; background: #f5f5f5; color: #212121; }
  main { background: white; padding: 30px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,.1); }
  h1 { margin-top: 0; font-size: 1.5rem; }
  small { color: #595959; overflow-wrap: anywhere; }
`;

function escapeHtml(text: string): string {
  const entities: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  };
  return text.replace(/[&<>"']/g, (char) => entities[char]);
}

function page(title: string, content: string): string {
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title}</title>
    <style>${STYLE}</style>
  </head>
  <body><main><h1>${title}</h1>${content}</main></body>
</html>`;
}

export function renderLinkedPage(email: string): string {
  return page(
    'Mailbox linked',
    `<p>New bank emails from <strong>${escapeHtml(email)}</strong> will now be added to your wallet.</p>
     <p>You can close this page and return to the app.</p>`,
  );
}

export function renderLinkFailedPage(requestId = ''): string {
  return page(
    'Mailbox not linked',
    `<p>The link request was not completed, expired or was already used. Nothing was linked.</p>
     <p>Return to the app and start again, and choose the same mailbox you entered there.</p>
     <small>Reference: ${escapeHtml(requestId)}</small>`,
  );
}
