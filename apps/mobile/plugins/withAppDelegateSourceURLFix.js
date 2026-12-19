const { withAppDelegate } = require('expo/config-plugins')

const SOURCE_URL_OVERRIDE =
  /\n[ \t]*override func sourceURL\(for bridge: RCTBridge\) -> URL\? \{[\s\S]*?\n[ \t]*\}\n/

module.exports = function withAppDelegateSourceURLFix(config) {
  return withAppDelegate(config, (config) => {
    config.modResults.contents = config.modResults.contents.replace(
      SOURCE_URL_OVERRIDE,
      '\n'
    )
    return config
  })
}
