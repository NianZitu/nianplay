import { useCallback, useEffect, useRef, useState } from 'react'

const START_PX = 5        // mouse travel that turns a press into a drag (clicks keep working)
const EDGE_PX = 70        // distance from the top/bottom of the list that starts the auto scroll
const MAX_SPEED = 16      // px per frame

/**
 * Drag to reorder for the virtualized lists (<VirtualRows keepIndex={drag?.from}>), with mouse or touch.
 *
 * - rowHeight: height of each slot, the same given to VirtualRows
 * - insets:    { top, bottom } px of the scroller covered by floating bars
 * - onMove(from, to): called once, when the row is dropped in another place
 *
 * Every row needs data-drag-row and style={rowStyle(i)}; the drag starts in the element that
 * gets onPointerDown={e => startDrag(e, i)}. The dragged row moves through the DOM directly
 * (no render per movement); React only renders when the target position changes.
 */
export function useDragReorder({ scrollRef, items, rowHeight, onMove, insets }) {
  const [drag, setDrag] = useState(null)      // { from, over }
  const session = useRef(null)
  const latest = useRef({})
  latest.current = { onMove, insets, count: items.length }

  const finish = useCallback(commit => {
    const s = session.current
    if (!s) return
    session.current = null
    cancelAnimationFrame(s.frame)
    s.unlisten()
    s.row.style.transform = ''
    document.body.style.userSelect = s.userSelect
    setDrag(null)
    if (commit && s.active && s.over !== s.from) latest.current.onMove(s.from, s.over)
  }, [])

  // The list changed under the finger (a song was removed, a sync finished): give up
  useEffect(() => () => finish(false), [items, finish])

  const startDrag = useCallback((e, index) => {
    if (e.button !== 0 || !e.isPrimary || session.current) return
    const row = e.currentTarget.closest('[data-drag-row]')
    const scroller = scrollRef.current
    if (!row || !scroller) return
    const s = {
      row, from: index, over: index, active: false, frame: 0,
      startY: e.clientY, y: e.clientY, startScroll: scroller.scrollTop,
      userSelect: document.body.style.userSelect,
    }
    session.current = s

    function place() {
      const max = latest.current.count - 1
      const raw = s.y - s.startY + scroller.scrollTop - s.startScroll
      const dy = Math.max(-s.from * rowHeight, Math.min((max - s.from) * rowHeight, raw))
      s.row.style.transform = `translateY(${dy}px)`
      const over = s.from + Math.round(dy / rowHeight)
      if (over !== s.over) { s.over = over; setDrag({ from: s.from, over }) }
    }
    function tick() {
      if (session.current !== s) return
      const box = scroller.getBoundingClientRect()
      const { top = 0, bottom = 0 } = latest.current.insets || {}
      const above = box.top + top + EDGE_PX - s.y
      const below = s.y - (box.bottom - bottom - EDGE_PX)
      const push = above > 0 ? -above : below > 0 ? below : 0
      if (push) {
        const before = scroller.scrollTop
        scroller.scrollTop += Math.sign(push) * Math.max(1, Math.min(MAX_SPEED, Math.abs(push) / EDGE_PX * MAX_SPEED))
        if (scroller.scrollTop !== before) place()
      }
      s.frame = requestAnimationFrame(tick)
    }
    function move(ev) {
      if (ev.pointerId !== e.pointerId) return
      s.y = ev.clientY
      if (!s.active) {
        if (Math.abs(s.y - s.startY) < START_PX) return
        s.active = true
        document.body.style.userSelect = 'none'
        window.getSelection()?.removeAllRanges()
        setDrag({ from: s.from, over: s.over })
        s.frame = requestAnimationFrame(tick)
      }
      place()
    }
    const up = ev => { if (ev.pointerId === e.pointerId) finish(true) }
    const cancel = ev => { if (ev.pointerId === e.pointerId) finish(false) }
    const key = ev => { if (ev.key === 'Escape' && s.active) { ev.stopPropagation(); finish(false) } }
    const blur = () => finish(false)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', key, true)
    window.addEventListener('blur', blur)
    s.unlisten = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('blur', blur)
    }
  }, [scrollRef, rowHeight, finish])

  // The dragged row's transform belongs to place(); the rows it passes open the gap
  const rowStyle = index => {
    if (!drag) return undefined
    if (index === drag.from) return { zIndex: 20, position: 'relative' }
    const shift = index > drag.from && index <= drag.over ? -rowHeight
      : index < drag.from && index >= drag.over ? rowHeight : 0
    return { transform: `translateY(${shift}px)`, transition: 'transform 140ms ease-out' }
  }

  return { drag, startDrag, rowStyle }
}
