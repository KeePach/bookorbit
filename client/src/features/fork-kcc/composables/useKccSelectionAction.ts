import { getCurrentInstance } from 'vue'

/**
 * For the selection bar: the KCC item shows only on pages that listen for `kcc-convert`
 * (they open the KCC dialog), and an empty selection emits nothing.
 */
export function useKccSelectionAction(count: () => number, emitConvert: () => void) {
  const kccConvertHandled = Boolean(getCurrentInstance()?.vnode.props?.onKccConvert)

  function onKccConvert(): void {
    if (count() === 0) return
    emitConvert()
  }

  return { kccConvertHandled, onKccConvert }
}
