import { useEffect, useState } from 'react'

/**
 * 导入时的颜色翻译弹窗
 * ═════════════════════
 * 表格里出现词库没有的中文颜色 → 这里让 BD 填英文，确认后写回词库。
 * 不做自动猜测：颜色对错了，前台胶囊和 ASIN 会一起错。
 */
export default function ColourGlossaryDialog({ open, values = [], samples = [], busy = false, onCancel, onConfirm }) {
  const [draft, setDraft] = useState({})

  useEffect(() => {
    if (!open) return
    const next = {}
    for (const value of values) next[value] = ''
    setDraft(next)
  }, [open, values.join('|')])

  if (!open) return null

  const missing = values.filter((value) => !String(draft[value] || '').trim())

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-charcoal/30 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl">
        <h2 className="text-base font-semibold tracking-tight text-charcoal">翻译颜色</h2>
        <p className="mt-1 text-[12px] leading-relaxed text-charcoal-light">
          这些中文颜色还不在词库里。填好英文后会记下来，下次导入自动使用。
        </p>

        <div className="mt-4 max-h-[45vh] space-y-2 overflow-y-auto pr-1">
          {values.map((value) => {
            const asin = String(samples.find((item) => item.value === value)?.asin || '').trim()
            return (
            <label key={value} className="flex items-center gap-3">
              <span className="w-32 shrink-0 text-[13px] text-charcoal">
                <span className="block truncate">{value}</span>
                {asin && (
                  <a
                    href={`https://www.amazon.com/dp/${encodeURIComponent(asin)}`}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(event) => event.stopPropagation()}
                    className="mt-0.5 block truncate font-mono text-[10.5px] text-charcoal/45 underline-offset-2 hover:underline"
                    title="在亚马逊查看这个颜色的英文名"
                  >
                    {asin}
                  </a>
                )}
              </span>
              <span className="text-charcoal/25">→</span>
              <input
                type="text"
                value={draft[value] || ''}
                onChange={(event) => setDraft((current) => ({ ...current, [value]: event.target.value }))}
                placeholder="English colour, e.g. Black"
                className="input-field min-w-0 flex-1 text-[13px]"
              />
            </label>
            )
          })}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-full bg-cream-dark px-4 py-2 text-[12px] font-medium text-charcoal"
          >
            取消
          </button>
          <button
            type="button"
            disabled={missing.length > 0 || busy}
            onClick={() => onConfirm(draft)}
            className={`rounded-full px-4 py-2 text-[12px] font-medium text-white ${
              missing.length || busy ? 'cursor-not-allowed bg-charcoal/30' : 'bg-charcoal'
            }`}
          >
            {busy ? '保存中…' : '保存并继续导入'}
          </button>
        </div>
      </div>
    </div>
  )
}
