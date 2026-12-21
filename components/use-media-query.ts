// Source MIT © 2024 Sadman Sakib, tablecn, ce1f2dab. Voir licences/tablecn.md.
import * as React from 'react'

export function useMediaQuery(query: string) {
  const subscribe = React.useCallback(
    (onStoreChange: () => void) => {
      const result = matchMedia(query)
      result.addEventListener('change', onStoreChange)
      return () => result.removeEventListener('change', onStoreChange)
    },
    [query],
  )

  return React.useSyncExternalStore(
    subscribe,
    () => matchMedia(query).matches,
    () => false,
  )
}
