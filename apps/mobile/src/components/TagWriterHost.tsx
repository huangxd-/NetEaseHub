import { useEffect, useRef } from 'react'
import { StyleSheet, View } from 'react-native'
import { WebView, type WebViewMessageEvent } from 'react-native-webview'
import { mobileTagWriter } from '../services/tag-writer'

export function TagWriterHost() {
  const source = mobileTagWriter.source
  const ref = useRef<unknown>(null)

  useEffect(() => {
    if (!source) return
    mobileTagWriter.attach(script => {
      ;(ref.current as { injectJavaScript?: (value: string) => void } | null)
        ?.injectJavaScript?.(script)
    })
    return () => {
      mobileTagWriter.detach()
    }
  }, [source])

  if (!source) return null

  return (
    <View pointerEvents="none" style={styles.hidden}>
      <WebView
        ref={instance => {
          ref.current = instance
        }}
        javaScriptEnabled
        domStorageEnabled={false}
        originWhitelist={['*']}
        source={{ html: source, baseUrl: 'https://localhost/' }}
        onMessage={(event: WebViewMessageEvent) =>
          mobileTagWriter.handleMessage(event.nativeEvent.data)
        }
        style={styles.hidden}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0, left: -10, top: -10 }
})
