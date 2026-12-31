import React, { useRef } from 'react'
import { useVirtualRows } from '../hooks/useVirtualRows'

/**
 * Renders only the visible slice of `items` inside the scroller `scrollRef`.
 * Every row slot must be exactly `rowHeight` px tall (renderRow is responsible).
 * keepIndex: a row that stays rendered even out of sight (the one being dragged: removing it
 * from the page would end the gesture).
 */
export default function VirtualRows({ items, rowHeight, scrollRef, renderRow, className = '', overscan, keepIndex = null }) {
  const listRef = useRef(null)
  let { start, end, padTop, padBottom } = useVirtualRows({
    scrollRef, listRef, count: items.length, rowHeight, overscan,
  })

  const rows = items.slice(start, end).map((item, i) => renderRow(item, start + i))
  if (keepIndex !== null && keepIndex < items.length) {
    const gap = (key, count) => count > 0 && <div key={key} style={{ height: count * rowHeight }} aria-hidden />
    if (keepIndex < start) {
      rows.unshift(renderRow(items[keepIndex], keepIndex), gap('keep-gap', start - keepIndex - 1))
      padTop = keepIndex * rowHeight
    } else if (keepIndex >= end) {
      rows.push(gap('keep-gap', keepIndex - end), renderRow(items[keepIndex], keepIndex))
      padBottom = (items.length - keepIndex - 1) * rowHeight
    }
  }

  return (
    <div ref={listRef} className={className}>
      {padTop > 0 && <div style={{ height: padTop }} aria-hidden />}
      {rows}
      {padBottom > 0 && <div style={{ height: padBottom }} aria-hidden />}
    </div>
  )
}
