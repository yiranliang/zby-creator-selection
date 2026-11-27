import { useEffect, useState } from 'react'

/**
 * 加购飞入动画：从「Add to selection」按钮飞向右下角购物车。
 * 只做 transform/opacity 过渡；用户开启「减少动态效果」时页面不会渲染它。
 */
export default function FlyingToCart({ fly, onDone }) {
  const [moved, setMoved] = useState(false)

  useEffect(() => {
    if (!fly) return undefined
    setMoved(false)
    const raf = requestAnimationFrame(() => setMoved(true))
    const timer = setTimeout(() => onDone?.(), 640)
    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(timer)
    }
  }, [fly, onDone])

  if (!fly) return null

  const { from, to, image } = fly
  const startX = from.x + from.width / 2 - 24
  const startY = from.y + from.height / 2 - 32
  const endX = to.x + to.width / 2 - 12
  const endY = to.y + to.height / 2 - 12

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[60]">
      <div
        className="absolute left-0 top-0 h-16 w-12 overflow-hidden rounded-lg bg-white shadow-lg transition-transform duration-[560ms] ease-out"
        style={{
          transform: moved
            ? `translate3d(${endX}px, ${endY}px, 0) scale(0.25)`
            : `translate3d(${startX}px, ${startY}px, 0) scale(1)`,
          opacity: moved ? 0 : 1,
          transitionProperty: 'transform, opacity',
        }}
      >
        {image ? <img src={image} alt="" className="h-full w-full object-contain" /> : null}
      </div>
    </div>
  )
}
