const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const projectRoot = path.resolve(__dirname, '..', '..');
const config = getDefaultConfig(__dirname);

// The scheduling engine and the store live in sibling workspace packages as
// plain TypeScript. Metro only watches the app folder by default, so the repo
// root has to be added or every shared import fails to resolve on a cold start.
config.watchFolders = [projectRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(__dirname, 'node_modules'),
  path.resolve(projectRoot, 'node_modules'),
];
config.resolver.disableHierarchicalLookup = true;

module.exports = config;
