import { useEffect, useState } from 'react'
import { Close } from '../icons.jsx'
import { getCategoryGroupStatus } from '../../utils/categoryStore.js'
import {
  setBestsellerLimit,
  setNavTags,
  setHiddenCategories,
  setHiddenTags,
  setHiddenGroups,
} from '../../utils/settingsStore.js'
import CategoryLayoutEditor from './CategoryLayoutEditor.jsx'

/**
 * 站点设置（分 tab）
 * ══════════════════
 *
 * 前台展示：专区名称 + 分类与分组布局
 * 商品设置：BEST SELLER 上限、自定义标签导航、品牌选款上限
 *
 * 之前是"一长条 + 折叠面板"，运营反馈像表单堆叠；这里按 tab 分区，
 * 每个 tab 内用卡片分组，一屏只处理一类事情。
 */
export default function SettingsDialog({
  open,
  onClose,
  brandLimit = null,
  onSaveBrandLimit,
  settings,
  status,
  defaults,
  normalise,
  drafts,
  saving,
  onSave,
  onReset,
  categories,
}) {
  const [tab, setTab] = useState('storefront')
  const [draftLimit, setDraftLimit] = useState('')
  const [limitDraft, setLimitDraft] = useState(String(settings?.bestsellerLimit ?? 20))
  const [navTagList, setNavTagList] = useState(() =>
    (settings?.navTags || []).map((item) => item.name),
  )
  const [navTagInput, setNavTagInput] = useState('')
  const [navSaving, setNavSaving] = useState(false)
  const [hiddenDraft, setHiddenDraft] = useState(() => new Set(settings?.hiddenCategories || []))
  const [hiddenTagDraft, setHiddenTagDraft] = useState(() => new Set(settings?.hiddenTags || []))
  const [hiddenGroupDraft, setHiddenGroupDraft] = useState(() => new Set(settings?.hiddenGroups || []))
  const FIXED_TAG_ENTRIES = ['NEW', 'BEST SELLER', "AMAZON'S CHOICE", '节日特选']
  const groupColumnStatus = getCategoryGroupStatus()

  /* 打开时锁住页面滚动：滚轮只作用在弹窗里。 */
  useEffect(() => {
    if (!open) return undefined
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [open])

  if (!open) return null

  const fields = [
    {
      key: 'deals',
      title: '秒杀专区名称',
      hint: '',
      draft: drafts.deals,
      setDraft: drafts.setDeals,
      placeholder: defaults.deals,
      maxLength: 32,
      normalise: normalise.deals,
      saved: settings.dealsTabLabel,
      resetDisabled: settings.dealsTabLabel === defaults.deals,
      busy: saving.deals,
      save: onSave.deals,
      reset: onReset.deals,
    },
    {
      key: 'holiday',
      title: '节日专区名称',
      hint: '',
      draft: drafts.holiday,
      setDraft: drafts.setHoliday,
      placeholder: defaults.holiday,
      maxLength: 24,
      normalise: normalise.holiday,
      saved: settings.holidayLabel,
      resetDisabled: settings.holidayLabel === defaults.holiday,
      busy: saving.holiday,
      save: onSave.holiday,
      reset: onReset.holiday,
    },
  ]

  const TABS = [
    { id: 'storefront', label: '前台展示' },
    { id: 'product', label: '商品设置' },
  ]

  const card = 'rounded-xl border border-charcoal/15 bg-white p-4'
  const cardTitle = 'text-[12px] font-semibold uppercase tracking-[0.14em] text-charcoal/45'

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-charcoal/30 p-4 backdrop-blur-sm sm:p-8">
      <div className="mx-auto my-4 w-full max-w-2xl rounded-2xl bg-white p-6 shadow-2xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 className="text-lg font-semibold tracking-tight text-charcoal">设置</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭设置"
            className="rounded-full p-1.5 text-charcoal-light transition hover:bg-cream-dark hover:text-charcoal"
          >
            <Close className="h-4 w-4" />
          </button>
        </div>

        {/* tab：一次只处理一类事情 */}
        <div className="mb-4 flex gap-1 rounded-full border border-charcoal/15 p-1">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              aria-pressed={tab === item.id}
              className={`flex-1 rounded-full px-3 py-2 text-[13px] font-medium transition ${
                tab === item.id ? 'bg-charcoal text-white' : 'text-charcoal/60 hover:text-charcoal'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === 'storefront' && (
          <div className="space-y-4">
            <section className={card}>
              <h3 className={cardTitle}>显示名称</h3>
              <div className="mt-3 space-y-4">
                {fields.map((field) => (
                  <div key={field.key}>
                    <div className="text-[12px] font-medium text-charcoal/70">{field.title}</div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-charcoal/45">
                      {field.hint}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={field.draft}
                        onChange={(event) => field.setDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') field.save()
                          if (event.key === 'Escape') field.setDraft(field.saved)
                        }}
                        maxLength={field.maxLength}
                        placeholder={field.placeholder}
                        aria-label={field.title}
                        className="min-w-0 flex-1 rounded-lg border border-charcoal/15 px-3 py-2 text-[13px] text-charcoal placeholder:text-charcoal/40 focus:outline-none focus:ring-1 focus:ring-charcoal/25"
                      />
                      <button
                        type="button"
                        onClick={field.save}
                        disabled={field.busy || field.normalise(field.draft) === field.saved}
                        className="shrink-0 rounded-full bg-charcoal px-3.5 py-2 text-[12px] font-medium text-white transition hover:bg-charcoal/85 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {field.busy ? '保存中…' : '改名'}
                      </button>
                      <button
                        type="button"
                        onClick={field.reset}
                        disabled={field.busy || field.resetDisabled}
                        className="shrink-0 rounded-full border border-charcoal/20 px-3 py-2 text-[12px] font-medium text-charcoal transition hover:border-charcoal/40 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        恢复默认
                      </button>
                    </div>
                  </div>
                ))}

                {status === 'missing' && (
                  <p className="rounded-lg bg-amber-50 px-2.5 py-2 text-[11px] leading-relaxed text-amber-800 ring-1 ring-amber-200">
                    settings 表不存在，改名存不进去。先在 Supabase 跑一次 supabase/12-settings.sql。
                  </p>
                )}
              </div>
            </section>

            <section className={card}>
              <h3 className={cardTitle}>导航入口</h3>

              <p className="mt-3 text-[11px] font-medium uppercase tracking-[0.12em] text-charcoal/40">特殊入口</p>
              <div className="mt-1 grid grid-cols-2 gap-x-4 gap-y-1">
                {[
                  ...FIXED_TAG_ENTRIES,
                  ...((settings?.navTags || []).map((item) => item.name)),
                ].map((name) => {
                  const visible = !hiddenTagDraft.has(name)
                  return (
                    <label
                      key={name}
                      className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-[12px] text-charcoal/75 hover:bg-charcoal/[0.04]"
                    >
                      <input
                        type="checkbox"
                        checked={visible}
                        onChange={(event) => {
                          setHiddenTagDraft((current) => {
                            const next = new Set(current)
                            if (event.target.checked) next.delete(name)
                            else next.add(name)
                            return next
                          })
                        }}
                        className="h-3.5 w-3.5 accent-charcoal"
                      />
                      <span className="truncate">{name}</span>
                    </label>
                  )
                })}
              </div>

              <p className="mt-4 text-[11px] font-medium uppercase tracking-[0.12em] text-charcoal/40">分组</p>
              <div className="mt-1 grid grid-cols-2 gap-x-4 gap-y-1">
                {[...new Set(Object.values(categories?.groupsOf || {}).filter(Boolean))].map((title) => {
                  const visible = !hiddenGroupDraft.has(title)
                  return (
                    <label
                      key={title}
                      className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-[12px] text-charcoal/75 hover:bg-charcoal/[0.04]"
                    >
                      <input
                        type="checkbox"
                        checked={visible}
                        onChange={(event) => {
                          setHiddenGroupDraft((current) => {
                            const next = new Set(current)
                            if (event.target.checked) next.delete(title)
                            else next.add(title)
                            return next
                          })
                        }}
                        className="h-3.5 w-3.5 accent-charcoal"
                      />
                      <span className="truncate">{title}</span>
                    </label>
                  )
                })}
              </div>

              <p className="mt-4 text-[11px] font-medium uppercase tracking-[0.12em] text-charcoal/40">常规分类</p>
  <div className="mt-1 grid max-h-56 grid-cols-2 gap-x-4 gap-y-1 overflow-y-auto">
                  {Object.keys(categories?.groupsOf || {})
                    .sort((a, b) => a.localeCompare(b))
                    .map((name) => {
                      const visible = !hiddenDraft.has(name)
                      return (
                        <label
                          key={name}
                          className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-[12px] text-charcoal/75 hover:bg-charcoal/[0.04]"
                        >
                          <input
                            type="checkbox"
                            checked={visible}
                            onChange={(event) => {
                              setHiddenDraft((current) => {
                                const next = new Set(current)
                                if (event.target.checked) next.delete(name)
                                else next.add(name)
                                return next
                              })
                            }}
                            className="h-3.5 w-3.5 accent-charcoal"
                          />
                          <span className="truncate">{name}</span>
                        </label>
                      )
                    })}
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setHiddenCategories([...hiddenDraft])}
                    className="rounded-full bg-charcoal px-3 py-1.5 text-[12px] font-medium text-white"
                  >
                    保存显示设置
                  </button>
                </div>

              <div className="mt-3 flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setHiddenCategories([...hiddenDraft])
                    setHiddenTags([...hiddenTagDraft])
                    setHiddenGroups([...hiddenGroupDraft])
                  }}
                  className="rounded-full bg-charcoal px-4 py-1.5 text-[12px] font-medium text-white"
                >
                  保存
                </button>
              </div>
            </section>


          </div>
        )}

        {tab === 'product' && (
          <div className="space-y-4">
            <section className={card}>
              <h3 className={cardTitle}>BEST SELLER 数量上限</h3>
              <div className="mt-2 flex items-center gap-2">
                <input
                  type="number"
                  min="1"
                  max="200"
                  value={limitDraft}
                  onChange={(event) => setLimitDraft(event.target.value)}
                  className="w-24 rounded-md border border-charcoal/20 px-2 py-1.5 text-[13px] tabular-nums text-charcoal"
                />
                <span className="text-[12px] text-charcoal/60">件</span>
                <button
                  type="button"
                  disabled={navSaving}
                  onClick={async () => {
                    setNavSaving(true)
                    try {
                      await setBestsellerLimit(limitDraft)
                    } finally {
                      setNavSaving(false)
                    }
                  }}
                  className="ml-auto rounded-full bg-charcoal px-3 py-1.5 text-[12px] font-medium text-white disabled:opacity-50"
                >
                  保存
                </button>
              </div>
            </section>

            {brandLimit && (
              <section className={card}>
                <h3 className={cardTitle}>品牌选款上限 · {brandLimit.name}</h3>
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    step="1"
                    defaultValue={brandLimit.maxItems ?? ''}
                    placeholder="不限"
                    onChange={(event) => setDraftLimit(event.target.value)}
                    className="w-24 rounded-md border border-charcoal/20 px-2 py-1.5 text-[13px] tabular-nums text-charcoal"
                  />
                  <span className="text-[12px] text-charcoal/60">件（留空 = 不限）</span>
                  <button
                    type="button"
                    onClick={() => onSaveBrandLimit?.(draftLimit)}
                    className="ml-auto rounded-full bg-charcoal px-3 py-1.5 text-[12px] font-medium text-white"
                  >
                    保存
                  </button>
                </div>
              </section>
            )}

            <section className={card}>
              <h3 className={cardTitle}>自定义标签导航</h3>
              <div className="mt-3 space-y-1">
                {["NEW", "BEST SELLER", "AMAZON'S CHOICE"].map((name) => (
                  <div
                    key={name}
                    className="flex items-center justify-between rounded-lg px-2 py-1.5 text-[12px] text-charcoal/50"
                  >
                    <span>{name}</span>
                  </div>
                ))}
                {navTagList.map((name) => (
                  <div
                    key={name}
                    className="flex items-center justify-between rounded-lg bg-charcoal/[0.03] px-2 py-1.5 text-[12px] text-charcoal"
                  >
                    <span className="truncate">{name}</span>
                    <button
                      type="button"
                      aria-label={`删除 ${name}`}
                      onClick={() => setNavTagList((current) => current.filter((item) => item !== name))}
                      className="shrink-0 text-[12px] text-charcoal/40 hover:text-charcoal"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>

              <div className="mt-3 flex items-center gap-2">
                <input
                  type="text"
                  value={navTagInput}
                  onChange={(event) => setNavTagInput(event.target.value)}
                  placeholder="新增标签"
                  maxLength={32}
                  className="min-w-0 flex-1 rounded-md border border-charcoal/20 px-2 py-1.5 text-[12px] text-charcoal"
                />
                <button
                  type="button"
                  onClick={() => {
                    const raw = navTagInput.trim()
                    const words = raw.split(/\s+/).filter(Boolean)
                    if (!/^[A-Za-z0-9 ]+$/.test(raw) || words.length === 0 || words.length > 3) return
                    if (navTagList.some((item) => item.toLowerCase() === raw.toLowerCase())) return
                    setNavTagList((current) => [...current, raw])
                    setNavTagInput('')
                  }}
                  className="shrink-0 rounded-full border border-charcoal/20 px-3 py-1.5 text-[12px] font-medium text-charcoal"
                >
                  添加
                </button>
                <button
                  type="button"
                  disabled={navSaving}
                  onClick={async () => {
                    setNavSaving(true)
                    try {
                      await setNavTags(navTagList)
                    } finally {
                      setNavSaving(false)
                    }
                  }}
                  className="shrink-0 rounded-full bg-charcoal px-3 py-1.5 text-[12px] font-medium text-white disabled:opacity-50"
                >
                  保存
                </button>
              </div>
            </section>

            <section className={card}>
              <h3 className={cardTitle}>分类与分组顺序</h3>
              {groupColumnStatus === 'missing' && (
                <p className="mt-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-800 ring-1 ring-amber-200">
                  分组暂时存不进去：数据库里没有 <code className="font-mono">group_name</code> 列。
                </p>
              )}
              <div className="mt-2">
                <CategoryLayoutEditor model={categories} />
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  )
}
