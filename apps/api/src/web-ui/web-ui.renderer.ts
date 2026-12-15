import { NestExpressApplication } from '@nestjs/platform-express';
import { renderFile } from 'ejs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

type Manifest = Record<
  string,
  { file: string; css?: string[]; imports?: string[] }
>;

export async function configureWebUi(
  app: NestExpressApplication,
  webDist = join(__dirname, '../../../web/dist'),
) {
  const manifestFile = join(webDist, '.vite', 'manifest.json');
  let manifest: Manifest;

  try {
    manifest = JSON.parse(await readFile(manifestFile, 'utf8')) as Manifest;
  } catch (cause) {
    throw new Error(
      `Cannot load the Web UI manifest at ${manifestFile}. Run pnpm build first.`,
      { cause },
    );
  }

  const entry = manifest['index.html'];
  if (!entry?.file) {
    throw new Error(`Missing index.html entry in ${manifestFile}.`);
  }

  const css = new Set<string>();
  const visited = new Set<string>();
  function collectStyles(key: string) {
    if (visited.has(key)) return;
    visited.add(key);
    const chunk = manifest[key];
    if (!chunk) throw new Error(`Missing Vite manifest chunk: ${key}`);

    for (const file of chunk.css ?? []) css.add(`/${file}`);
    for (const imported of chunk.imports ?? []) collectStyles(imported);
  }
  collectStyles('index.html');

  app.engine('ejs', renderFile);
  app.setBaseViewsDir(join(__dirname, '../../views'));
  app.setViewEngine('ejs');
  app.setLocal('entryScript', `/${entry.file}`);
  app.setLocal('stylesheets', [...css]);
  app.useStaticAssets(join(webDist, 'assets'), {
    prefix: '/assets',
    index: false,
    immutable: true,
    maxAge: '1y',
  });
}
