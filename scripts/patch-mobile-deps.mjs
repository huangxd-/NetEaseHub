import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const mobileRequire = createRequire(resolve(root, 'apps/mobile/package.json'))

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

function resolvePackageDir(requireFrom, packageJsonSpecifier) {
  return realpathSync(dirname(requireFrom.resolve(packageJsonSpecifier)))
}

function patchAndroidCookies() {
  const packageDir = resolvePackageDir(
    mobileRequire,
    '@react-native-cookies/cookies/package.json'
  )
  const version = readJson(resolve(packageDir, 'package.json')).version
  const buildGradle = resolve(packageDir, 'android/build.gradle')
  const original = readFileSync(buildGradle, 'utf8')
  const patched = original.replace(/^(\s*)jcenter\(\)\s*$/gm, '$1mavenCentral()')

  if (patched === original) {
    if (/^\s*jcenter\(\)\s*$/m.test(original)) {
      throw new Error(`未能修补 ${buildGradle} 中的 jcenter()`)
    }
    console.log(
      `[patch-mobile-deps] @react-native-cookies/cookies@${version} 无需修补 Android 仓库配置`
    )
    return
  }

  writeFileSync(buildGradle, patched)
  console.log(
    `[patch-mobile-deps] 已将 @react-native-cookies/cookies@${version} 的 jcenter() 替换为 mavenCentral()`
  )
}

function patchIosExpoModulesJSI() {
  const expoPackageJson = mobileRequire.resolve('expo/package.json')
  const expoRequire = createRequire(expoPackageJson)
  const packageDir = resolvePackageDir(
    expoRequire,
    'expo-modules-jsi/package.json'
  )
  const version = readJson(resolve(packageDir, 'package.json')).version
  const sourceFile = resolve(
    packageDir,
    'apple/Sources/ExpoModulesJSI/Runtime/Values/JavaScriptObject.swift'
  )
  const original = readFileSync(sourceFile, 'utf8')
  const patchedMarker = 'let slot = UncheckedSendable(buffer.baseAddress!)'

  if (original.includes(patchedMarker)) {
    console.log(
      `[patch-mobile-deps] expo-modules-jsi@${version} 已包含 Swift 并发修复`
    )
    return
  }

  const target = `    nonisolated(unsafe) let slot = buffer.baseAddress!
    expo.emplaceUndefined(slot)
    defer {
      expo.destroyValues(slot, 1)
    }
    // The runtime can't be deallocated during a call on its JavaScript thread, so it's borrowed without
    // a retain.
    try runtime._withUnsafeGuaranteedRef { runtime in
      try JavaScriptActor.assumeIsolated {
        try encode(JavaScriptValue.Slot(slot), runtime)
      }
    }
    body(slot.pointee)`

  const replacement = `    // The isolated closure below runs synchronously on this thread. Wrap the pointer so
    // Swift 6.2 doesn't report capturing a task-isolated local in the actor-isolated closure.
    let slot = UncheckedSendable(buffer.baseAddress!)
    expo.emplaceUndefined(slot.value)
    defer {
      expo.destroyValues(slot.value, 1)
    }
    // The runtime can't be deallocated during a call on its JavaScript thread, so it's borrowed without
    // a retain.
    try runtime._withUnsafeGuaranteedRef { runtime in
      try JavaScriptActor.assumeIsolated {
        try encode(JavaScriptValue.Slot(slot.value), runtime)
      }
    }
    body(slot.value.pointee)`

  if (!original.includes(target)) {
    throw new Error(
      `无法在 expo-modules-jsi@${version} 中定位需要修补的 withEncodedValue 代码`
    )
  }

  writeFileSync(sourceFile, original.replace(target, replacement))
  console.log(
    `[patch-mobile-deps] 已修补 expo-modules-jsi@${version} 的 Swift 6.2 并发检查问题`
  )
}

function patchAndroidReactNativeSvg() {
  const packageDir = resolvePackageDir(
    mobileRequire,
    'react-native-svg/package.json'
  )
  const version = readJson(resolve(packageDir, 'package.json')).version
  const sourceFile = resolve(packageDir, 'android/src/main/jni/rnsvg.cpp')
  const original = readFileSync(sourceFile, 'utf8')

  if (!original.includes('cachedMethodId')) {
    console.log(
      `[patch-mobile-deps] react-native-svg@${version} 无需修补 Android JNI 废弃调用`
    )
    return
  }

  const patched = original
    .replace(/^ {2}static jmethodID cachedMethodId = nullptr;\n/gm, '')
    .replace(/, args, count, cachedMethodId\);/g, ', args, count);')

  if (patched.includes('cachedMethodId')) {
    throw new Error(
      `未能修补 ${sourceFile} 中已废弃的 invokeJavaMethod cachedMethodId 参数`
    )
  }

  writeFileSync(sourceFile, patched)
  console.log(
    `[patch-mobile-deps] 已修补 react-native-svg@${version} Android JNI 的废弃 invokeJavaMethod 调用`
  )
}

export function patchMainActivitySource(source) {
  return source
    .replace(
      /^import com\.facebook\.react\.defaults\.DefaultNewArchitectureEntryPoint\.fabricEnabled\r?\n/m,
      ''
    )
    .replace(
      /(object\s*:\s*DefaultReactActivityDelegate\(\s*this,\s*mainComponentName)\s*,\s*fabricEnabled(\s*\))/m,
      '$1$2'
    )
}

function patchAndroidMainActivity() {
  const appJson = readJson(resolve(root, 'apps/mobile/app.json'))
  const packageName = appJson.expo?.android?.package
  if (!packageName) {
    console.log('[patch-mobile-deps] app.json 未配置 Android package，跳过 MainActivity 修补')
    return
  }

  const mainActivity = resolve(
    root,
    'apps/mobile/android/app/src/main/java',
    ...packageName.split('.'),
    'MainActivity.kt'
  )

  if (!existsSync(mainActivity)) {
    console.log('[patch-mobile-deps] 未生成 Android MainActivity.kt，跳过 RN 0.89 兼容修补')
    return
  }

  const original = readFileSync(mainActivity, 'utf8')
  const patched = patchMainActivitySource(original)

  if (patched === original) {
    if (
      original.includes(
        'DefaultNewArchitectureEntryPoint.fabricEnabled'
      ) ||
      /\bmainComponentName\s*,\s*fabricEnabled\b/.test(original)
    ) {
      throw new Error(
        `未能修补 ${mainActivity} 中 RN 0.89 已移除的 fabricEnabled 引用`
      )
    }
    console.log('[patch-mobile-deps] Android MainActivity.kt 无需修补 fabricEnabled')
    return
  }

  writeFileSync(mainActivity, patched)
  console.log('[patch-mobile-deps] 已修补 Android MainActivity.kt 的 RN 0.89 fabricEnabled 引用')
}

const entry = process.argv[1] ? resolve(process.argv[1]) : ''
if (entry === fileURLToPath(import.meta.url)) {
  patchAndroidCookies()
  patchIosExpoModulesJSI()
  patchAndroidReactNativeSvg()
  patchAndroidMainActivity()
}
