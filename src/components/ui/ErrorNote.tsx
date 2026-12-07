import { AlertTriangle } from 'lucide-react'

/** Shown when a query fails, so a load error is never mistaken for "no data" / "all cleared". */
export function ErrorNote({ what, error, onRetry }: { what: string; error?: unknown; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-2xl border border-[#f0c9c5] bg-[#fbeceb] p-4 text-sm text-[#7a2a23]">
      <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5 text-[#b4382f]" />
      <div className="flex-1 min-w-0">
        <p className="font-semibold">Couldn’t load {what}</p>
        {(error as any)?.message && <p className="text-xs mt-0.5 break-words opacity-80">{(error as any).message}</p>}
      </div>
      {onRetry && <button onClick={onRetry} className="shrink-0 h-9 px-3 rounded-xl bg-white border border-[#f0c9c5] font-semibold text-[#b4382f]">Retry</button>}
    </div>
  )
}
