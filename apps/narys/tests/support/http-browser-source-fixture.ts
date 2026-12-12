/** A rendered guarded submit with two HTTP methods registered at the same address. */
export class HttpBrowserSourceFixture {
  public static readonly workspaceRoot = 'request-journey/' as const;
  public static readonly panel = 'src/panel.tsx' as const;
  public static readonly page = 'src/app/page.tsx' as const;
  public static readonly route = 'src/app/api/items/[itemId]/route.ts' as const;
  public static readonly sources = {
    'package.json': '{"dependencies":{"next":"16.0.0"}}',
    'src/app/page.tsx':
      'import { Panel } from "../panel.js";\nexport default function Page() { return <Panel item="item-1" />; }\n',
    'src/panel.tsx': [
      '"use client";',
      'export function Panel({ item }: { item: string }) {',
      '  return <form onSubmit={async (event) => {',
      '    event.preventDefault();',
      '    if (!item) return;',
      '    await send(item);',
      '  }}><button type="submit">Save item</button></form>;',
      '}',
      'async function send(item: string) {',
      '  return await fetch(`/api/items/${encodeURIComponent(item)}`, { method: "POST" });',
      '}',
    ].join('\n'),
    'src/app/api/items/[itemId]/route.ts': [
      'export function GET() { return Response.json({ accepted: false }); }',
      'export function POST() { return Response.json({ accepted: true }); }',
    ].join('\n'),
  } as const;
}
