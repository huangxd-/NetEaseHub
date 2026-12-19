import { useEffect, useRef } from 'react'
import { StyleSheet, View } from 'react-native'
import { WebView, type WebViewMessageEvent } from 'react-native-webview'
import type { SourceScriptInfo } from '@neteasehub/shared'
import { sourceRuntime } from '../services/source-runtime'
import { useMobileStore } from '../store'

function SourceHost({ source }: { source: SourceScriptInfo }) {
  const ref = useRef<unknown>(null)

  useEffect(() => {
    sourceRuntime.register(source.id, {
      injectJavaScript: script =>
        (ref.current as { injectJavaScript?: (value: string) => void } | null)
          ?.injectJavaScript?.(script)
    })
    return () => {
      sourceRuntime.unregister(source.id)
    }
  }, [source.id])

  return (
    <View pointerEvents="none" style={styles.hidden}>
      <WebView
        ref={instance => {
          ref.current = instance
        }}
        javaScriptEnabled
        onMessage={(event: WebViewMessageEvent) =>
          sourceRuntime.handleMessage(source.id, event.nativeEvent.data)
        }
        originWhitelist={['*']}
        source={{ html: sourceRuntime.html(source) }}
        style={styles.hidden}
      />
    </View>
  )
}

export function SourceHosts() {
  const sources = useMobileStore(state => state.sources)
  useEffect(() => {
    sourceRuntime.setSources(sources)
  }, [sources])
  useEffect(() => {
    sourceRuntime.setStatusListener(status => {
      const current = useMobileStore.getState().sources
      const index = current.findIndex(item => item.id === status.scriptId)
      if (index < 0) return
      const previous = current[index]
      if (
        previous.lastError ===
          (status.status === 'failed' ? status.message : undefined) &&
        JSON.stringify(previous.capabilities) === JSON.stringify(status.capabilities)
      ) {
        return
      }
      const next = current.slice()
      next[index] = {
        ...previous,
        capabilities: status.capabilities,
        lastError: status.status === 'failed' ? status.message : undefined,
        lastCheckedAt: Date.now()
      }
      void useMobileStore.getState().setSources(next)
    })
    return () => sourceRuntime.setStatusListener(undefined)
  }, [])

  return (
    <>
      {sources
        .filter(source => source.enabled && source.script)
        .slice(0, 3)
        .map(source => (
          <SourceHost key={`${source.id}:${source.script?.length ?? 0}`} source={source} />
        ))}
    </>
  )
}

const styles = StyleSheet.create({
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0, left: -10, top: -10 }
})
