import { execFileSync } from 'node:child_process'
import { readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const script = resolve(root, 'scripts/patch-mobile-deps.mjs')

function readPatchedFiles() {
  const mobileRequire = createRequire(
    resolve(root, 'apps/mobile/package.json')
  )
  const cookieDir = realpathSync(
    dirname(
      mobileRequire.resolve('@react-native-cookies/cookies/package.json')
    )
  )
  const expoRequire = createRequire(mobileRequire.resolve('expo/package.json'))
  const jsiDir = realpathSync(
    dirname(expoRequire.resolve('expo-modules-jsi/package.json'))
  )
  const svgDir = realpathSync(
    dirname(mobileRequire.resolve('react-native-svg/package.json'))
  )

  return {
    cookieGradle: readFileSync(
      resolve(cookieDir, 'android/build.gradle'),
      'utf8'
    ),
    jsiSource: readFileSync(
      resolve(
        jsiDir,
        'apple/Sources/ExpoModulesJSI/Runtime/Values/JavaScriptObject.swift'
      ),
      'utf8'
    ),
    svgJni: readFileSync(
      resolve(svgDir, 'android/src/main/jni/rnsvg.cpp'),
      'utf8'
    )
  }
}

describe('patch-mobile-deps', () => {
  it('patches Android cookies and ExpoModulesJSI idempotently', () => {
    execFileSync(process.execPath, [script], { cwd: root, encoding: 'utf8' })
    const firstPass = readPatchedFiles()
    const secondOutput = execFileSync(process.execPath, [script], {
      cwd: root,
      encoding: 'utf8'
    })
    const secondPass = readPatchedFiles()

    expect(firstPass.cookieGradle).not.toMatch(/^\s*jcenter\(\)\s*$/m)
    expect(firstPass.cookieGradle).toContain('mavenCentral()')
    expect(firstPass.jsiSource).toContain(
      'UncheckedSendable(buffer.baseAddress!)'
    )
    expect(firstPass.svgJni).not.toContain('cachedMethodId')
    expect(firstPass.svgJni).toContain('invokeJavaMethod(')
    expect(secondPass).toEqual(firstPass)
    expect(secondOutput).toContain('无需修补 Android 仓库配置')
    expect(secondOutput).toContain('已包含 Swift 并发修复')
    expect(secondOutput).toContain('无需修补 Android JNI 废弃调用')
  })

  it('removes the removed fabricEnabled reference from generated MainActivity', () => {
    const fixture = `package com.huangxd.neteasehub.mobile

import com.facebook.react.ReactActivity
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

class MainActivity : ReactActivity() {
  override fun createReactActivityDelegate(): ReactActivityDelegate {
    return ReactActivityDelegateWrapper(
          this,
          BuildConfig.IS_NEW_ARCHITECTURE_ENABLED,
          object : DefaultReactActivityDelegate(
              this,
              mainComponentName,
              fabricEnabled
          ){})
  }
}
`
    const scriptUrl = JSON.stringify(pathToFileURL(script).href)
    const output = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { patchMainActivitySource } from ${scriptUrl}; process.stdout.write(patchMainActivitySource(${JSON.stringify(fixture)}))`
      ],
      { cwd: root, encoding: 'utf8' }
    )

    expect(output).not.toContain('fabricEnabled')
    expect(output).toContain(
      'object : DefaultReactActivityDelegate(\n              this,\n              mainComponentName\n          ){}'
    )
  })
})
