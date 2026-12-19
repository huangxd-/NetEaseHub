import {
  getArtistTracks,
  resolveCatalog,
  searchAllEntities,
  searchAllProviders,
  searchEntities,
  searchProvider
} from '@neteasehub/core'
import type { ProviderId, SearchEntityKind } from '@neteasehub/shared'

export async function searchTracks(
  query: string,
  provider: ProviderId | 'all',
  page: number,
  limit = 30
) {
  return provider === 'all'
    ? searchAllProviders(query, page, limit)
    : [await searchProvider(provider, query, page, limit)]
}

export async function searchMusicEntities(
  query: string,
  provider: ProviderId | 'all',
  kind: SearchEntityKind,
  page: number,
  limit = 20
) {
  return provider === 'all'
    ? searchAllEntities(query, kind, page, limit)
    : [await searchEntities(provider, kind, query, page, limit)]
}

export { getArtistTracks, resolveCatalog }
