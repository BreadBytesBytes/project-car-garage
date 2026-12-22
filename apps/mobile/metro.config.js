import metroConfig from 'expo/metro-config.js';
import { resolve } from 'node:path';

const { getDefaultConfig } = metroConfig;

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(import.meta.dirname);

// Generated exports/caches must not feed back into the development file watcher.
const generatedDirectories = ['.expo', 'dist', '../../.expo'].map((path) =>
  resolve(import.meta.dirname, path).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
);
config.resolver.blockList = [config.resolver.blockList].flat().filter(Boolean);
config.resolver.blockList.push(
  new RegExp(`^(${generatedDirectories.join('|')})(?:[\\\\/]|$)`),
);

config.resolver.assetExts.push('wasm');
config.server.enhanceMiddleware = (middleware) => (request, response, next) => {
  response.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
  response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  return middleware(request, response, next);
};

export default config;
