import { useEffect, useState } from 'react'
import type { Notice } from './appTypes'

export function useNoticeState(showNotifications: boolean) {
  const [notice, setNotice] = useState<Notice>(null)

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 4800)
    return () => clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (!showNotifications) {
      setNotice(null)
    }
  }, [showNotifications])

  function pushNotice(next: Exclude<Notice, null>) {
    if (showNotifications) {
      setNotice(next)
    }
  }

  return { notice, pushNotice, setNotice }
}
