import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button } from './Button'

type Req = { message: string; confirmLabel: string; resolve: (ok: boolean) => void }
let push: ((r: Req) => void) | null = null

/** Themed replacement for window.confirm. Usage: if (await askConfirm('Delete X?')) ... */
export function askConfirm(message: string, confirmLabel?: string): Promise<boolean> {
  if (!push) return Promise.resolve(window.confirm(message))
  const label = confirmLabel ?? (/delete/i.test(message) ? 'Delete' : /reverse/i.test(message) ? 'Reverse' : 'Confirm')
  return new Promise((resolve) => push!({ message, confirmLabel: label, resolve }))
}

export function ConfirmHost() {
  const [req, setReq] = useState<Req | null>(null)
  useEffect(() => { push = setReq; return () => { push = null } }, [])
  useEffect(() => {
    if (!req) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && done(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  if (!req) return null
  const done = (ok: boolean) => { req.resolve(ok); setReq(null) }
  return createPortal(
    <div className="fixed inset-0 z-[200] bg-[#2b1c12]/45 backdrop-blur-[2px] flex items-center justify-center p-5" onClick={() => done(false)}>
      <div role="alertdialog" aria-label={req.message} onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm bg-white rounded-3xl p-5 shadow-2xl animate-slide-up space-y-4">
        <p className="text-[15px] font-medium text-[#3f3027]">{req.message}</p>
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" autoFocus onClick={() => done(false)}>Cancel</Button>
          <Button variant="danger" className="flex-1" onClick={() => done(true)}>{req.confirmLabel}</Button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
