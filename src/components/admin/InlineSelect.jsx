import { useEffect, useRef, useState } from 'react'
import { ChevronDown } from '../icons.jsx'

/**
 * 行内下拉（设置里那种小尺寸）
 * ═════════════════════════════
 *
 * 原生 `<select>` 的弹层由系统绘制，中文和圆角都对不上这套界面 —— 这里换成
 * 按钮 + 面板，外观和商品库的筛选用同一套，只是尺寸更小。
 *
 * 选项多（分类动辄几百个）时面板顶部带搜索框：打开即可输入，
 * ↑/↓ 选、Enter 确认、Esc 关闭；关闭状态下直接敲字母也会打开并带上筛选词。
 *
 * 受控：`value` / `onChange` 由调用方持有。
 */
export default function InlineSelect({
  value,
  options = [],
  /* 可选：按分组渲染（分组名不可点，成员缩进）。传了它就忽略 options。 */
  groups = [],
  onChange,
  placeholder = '未分组',
  ariaLabel,
  width = 'w-[8.5rem]',
  /* 面板可以比触发器宽：PC 上空间够，选项名（比如 Long Cardigans）不该被截断。 */
  panelWidth = 'w-64',
  align = 'right',
  /* 可选：面板底部的动作行（例如「＋ 新建分类…」） */
  footer = null,
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const boxRef = useRef(null)
  const inputRef = useRef(null)

  const totalOptions = groups.length
    ? groups.reduce((sum, group) => sum + (group.items?.length || 0), 0)
    : options.length
  const searchable = totalOptions > 8

  const normaliseOption = (raw) =>
    typeof raw === 'string'
      ? { value: raw, label: raw }
      : {
          value: String(raw?.value ?? raw?.name ?? ''),
          label: String(raw?.label ?? raw?.name ?? raw?.value ?? ''),
          count: raw?.count,
        }

  /* 触发器上的文字要能反映"分组模式"下选中的值 —— 之前只看 options，
   * 用 groups 渲染时永远显示占位符（选了 T-shirts 还显示 Uncategorised）。 */
  const allOptions = groups.length
    ? groups.flatMap((group) => (group.items || []).map(normaliseOption))
    : options.map(normaliseOption)
  const current = allOptions.find((option) => option.value === value)

  /* 过滤后的分组：搜索词命中分类名 / 分组名都保留该组 */
  const visibleGroups = (groups.length ? groups : [{ title: '', items: options }])
    .map((group) => {
      const needle = query.trim().toLowerCase()
      const items = (group.items || []).filter((raw) => {
        if (!needle) return true
        const label = String(raw?.label ?? raw?.name ?? raw?.value ?? raw ?? '')
        /* 只匹配分类名。之前还匹配分组名，于是搜 "p" 时 "TOPS" 命中，
         * 整个 TOPS 组的所有分类都被保留 —— 看起来像没过滤。 */
        return label.toLowerCase().includes(needle)
      })
      return { title: group.title, items }
    })
    .filter((group) => group.items.length > 0)

  const flat = visibleGroups.flatMap((group) =>
    group.items.map((raw) => ({
      group: group.title,
      option:
        typeof raw === 'string'
          ? { value: raw, label: raw }
          : {
              value: String(raw?.value ?? raw?.name ?? ''),
              label: String(raw?.label ?? raw?.name ?? raw?.value ?? ''),
              count: raw?.count,
            },
    })),
  )

  useEffect(() => {
    if (!open) return undefined
    setCursor(0)
    if (searchable) {
      const timer = setTimeout(() => inputRef.current?.focus(), 0)
      return () => clearTimeout(timer)
    }
    return undefined
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, searchable])

  useEffect(() => {
    if (!open) return undefined
    const onDown = (event) => {
      if (!boxRef.current?.contains(event.target)) setOpen(false)
    }
    const onKey = (event) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('touchstart', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  /* 把命中的字母高亮出来：一眼看出这条为什么被留下。 */
  const highlight = (label, needle) => {
    const text = String(label ?? '')
    const query = needle.trim()
    if (!query) return text
    const index = text.toLowerCase().indexOf(query.toLowerCase())
    if (index < 0) return text
    return (
      <>
        {text.slice(0, index)}
        <mark className="rounded-[2px] bg-amber-200/70 px-px text-charcoal">
          {text.slice(index, index + query.length)}
        </mark>
        {text.slice(index + query.length)}
      </>
    )
  }

  const commit = (option) => {
    onChange?.(option.value)
    setOpen(false)
    setQuery('')
  }

  const onPanelKeyDown = (event) => {
    if (!flat.length) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setCursor((index) => (index + 1) % flat.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setCursor((index) => (index - 1 + flat.length) % flat.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const hit = flat[cursor] || flat[0]
      if (hit) commit(hit.option)
    } else if (event.key === 'Home') {
      event.preventDefault()
      setCursor(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      setCursor(flat.length - 1)
    }
  }

  return (
    <div className="relative shrink-0" ref={boxRef}>
      <button
        type="button"
        onClick={() => {
          setOpen((prev) => !prev)
          setQuery('')
        }}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={ariaLabel}
        onKeyDown={(event) => {
          /* 关闭状态直接敲字母/汉字：打开面板并把它当搜索词。 */
          if (open) return
          if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
            event.preventDefault()
            setQuery(event.key)
            setOpen(true)
          }
        }}
        className={`flex ${width} items-center justify-between gap-1 rounded-lg bg-white px-2 py-1 text-[12px] text-charcoal ring-1 ring-charcoal/10 transition hover:ring-charcoal/25`}
      >
        <span className={`min-w-0 truncate ${current ? '' : 'text-charcoal-light/70'}`}>
          {current?.label || placeholder}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-charcoal-light transition ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          className={`absolute top-full z-40 mt-1 max-h-[22rem] overflow-y-auto rounded-xl bg-white p-1 shadow-xl shadow-charcoal/10 ring-1 ring-charcoal/10 ${panelWidth} ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {searchable && (
            <div className="sticky top-0 z-10 bg-white px-1 pb-1 pt-1">
              <input
                ref={inputRef}
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value)
                  setCursor(0)
                }}
                onKeyDown={onPanelKeyDown}
                placeholder="搜索分类…"
                aria-label="搜索分类"
                className="w-full rounded-lg border border-charcoal/15 bg-white px-2 py-1.5 text-[12px] text-charcoal outline-none placeholder:text-charcoal-light/60 focus:border-charcoal/40"
              />
            </div>
          )}

          {visibleGroups.length === 0 && (
            <p className="px-2 py-3 text-center text-[12px] text-charcoal-light">没有匹配的分类</p>
          )}

          {footer && (
            <div className="sticky bottom-0 mt-1 border-t border-charcoal/10 bg-white px-1 pb-1 pt-1">
              <button
                type="button"
                onClick={() => {
                  setOpen(false)
                  setQuery('')
                  footer.onClick?.()
                }}
                className="w-full rounded-lg px-2 py-1.5 text-left text-[12px] text-charcoal/70 transition hover:bg-charcoal/[0.04] hover:text-charcoal"
              >
                {footer.label}
              </button>
            </div>
          )}

          {visibleGroups.map((group) => (
            <div key={group.title || '__flat'}>
              {group.title && (
                <div className="px-2 pb-0.5 pt-1.5 text-[9.5px] font-medium uppercase tracking-[0.14em] text-charcoal-light/60">
                  {group.title}
                </div>
              )}
              {group.items.map((raw, index) => {
                const option =
                  typeof raw === 'string'
                    ? { value: raw, label: raw }
                    : {
                        value: String(raw?.value ?? raw?.name ?? ''),
                        label: String(raw?.label ?? raw?.name ?? raw?.value ?? ''),
                        count: raw?.count,
                      }
                const active = option.value === value
                const cursorIndex = flat.findIndex(
                  (entry) => entry.option.value === option.value && entry.group === group.title,
                )
                const highlighted = cursorIndex === cursor
                return (
                  <button
                    key={`${option.value}-${index}`}
                    type="button"
                    onMouseEnter={() => setCursor(cursorIndex)}
                    onClick={() => commit(option)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] transition ${
                      active
                        ? 'bg-charcoal/[0.06] font-medium text-charcoal'
                        : highlighted
                          ? 'bg-charcoal/[0.04] text-charcoal'
                          : 'text-charcoal/75 hover:bg-charcoal/[0.04]'
                    }`}
                  >
                    <span className="min-w-0 truncate">{highlight(option.label, query)}</span>
                    {option.count !== undefined && (
                      <span className="shrink-0 tabular-nums text-charcoal-light/60">
                        {option.count}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
