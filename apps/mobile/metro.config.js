const path = require('node:path')
const { getDefaultConfig } = require('expo/metro-config')

const projectRoot = __dirname
const workspaceRoot = path.resolve(projectRoot, '../..')
const config = getDefaultConfig(projectRoot)

config.watchFolders = [workspaceRoot]
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules')
]
config.resolver.assetExts = Array.from(
  new Set([...config.resolver.assetExts, 'wasm', 'txt'])
)
config.resolver.unstable_conditionNames = [
  'browser',
  'react-native',
  'require',
  'import',
  'default'
]
config.resolver.extraNodeModules = {
  ...config.resolver.extraNodeModules,
  '@shared': path.resolve(workspaceRoot, 'packages/shared/src'),
  '@core': path.resolve(workspaceRoot, 'packages/core/src')
}
config.resolver.unstable_enablePackageExports = true

module.exports = config
