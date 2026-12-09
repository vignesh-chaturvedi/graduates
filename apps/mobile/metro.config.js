const { getDefaultConfig } = require('expo/metro-config')
const { withUniwindConfig } = require('uniwind/metro') // make sure this import exists
const path = require('path')

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname)

// Game rules, message formats and API types live in packages/shared, shared with the API Worker.
// That package has no dependencies, so Metro only needs to watch it.
const sharedRoot = path.resolve(__dirname, '../../packages/shared')
config.watchFolders = [...(config.watchFolders ?? []), sharedRoot]
config.resolver.extraNodeModules = { ...(config.resolver.extraNodeModules ?? {}), '@graduates/shared': sharedRoot }

// Apply uniwind modifications before exporting
const uniwindConfig = withUniwindConfig(config, {
  // relative path to your global.css file
  cssEntryFile: './src/global.css',
  // optional: path to typings
  dtsFile: './src/uniwind-types.d.ts',
})

// Cache transforms per project; the machine-wide Metro cache can serve stale transforms from other projects.
uniwindConfig.cacheStores = ({ FileStore }) => [
  new FileStore({ root: path.join(__dirname, 'node_modules', '.cache', 'metro') }),
]

module.exports = uniwindConfig
