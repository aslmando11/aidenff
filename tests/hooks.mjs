import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');

export async function resolve(specifier, context, next) {
  if (specifier.startsWith('/') && !specifier.startsWith(PUBLIC) && !specifier.startsWith('/home') && !specifier.startsWith('/tmp')) {
    return next(pathToFileURL(path.join(PUBLIC, specifier)).href, context);
  }
  return next(specifier, context);
}
