import { useEffect, useState } from 'react'
import { Close } from '../icons.jsx'
import { clearUndo, useUndo } from '../../utils/undoStore.js'

/** 右下角的“可撤销”提示，20 秒后自动消失。 */
export default function UndoToast() {
  const undo = useUndo()
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!undo) return undefined
    const timer = setTimeout(() => clearUndo(), 20000)
    return () => clearTimeout(timer)
  }, [undo])

  if (!undo) return null

  return (
    <div className="fixed bottom-5 left-1/2 z-[80] flex -translate-x-1/2 items-center gap-3 rounded-full bg-charcoal px-4 py-2.5 text-[12px] text-cream shadow-2xl">
      <span className="max-w-[60vw] truncate">{undo.label}</span>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          try {
            await undo.undo()
          } finally {
            setBusy(false)
            clearUndo()
          }
        }}
        className="shrink-0 rounded-full bg-cream px-3 py-1 text-[12px] font-medium text-charcoal disabled:opacity-60"
      >
        {busy ? '撤销中…' : '撤销'}
      </button>
      <button
        type="button"
        onClick={() => clearUndo()}
        aria-label="关闭撤销提示"
        className="shrink-0 text-cream/70 transition hover:text-cream"
      >
        <Close className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}
