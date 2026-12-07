import { useMemo, useState } from 'react'
import { Minus, Plus, ChefHat, HandCoins, Trash2 } from 'lucide-react'
import { format, isToday, isYesterday } from 'date-fns'
import { Sheet } from '@/components/ui/Sheet'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { askConfirm } from '@/components/ui/Confirm'
import { useRecipes } from './api'
import { Spinner, SetupNotice } from './StockTab'
import {
  PIECES_PER_TRAY as PPT, trayLabel, trayAmount, inr,
  useTrayInHand, useTrayBatches, useTrayAllocations, useRateCustomers, useLogTrays, useGiveTrays, useUndoTray,
  type TrayBatch, type TrayAlloc,
} from './trays'

const dayLabel = (d: Date) => (isToday(d) ? 'Today' : isYesterday(d) ? 'Yesterday' : format(d, 'EEE, d MMM'))

function Stepper({ value, onChange, min = 0, max, label }: { value: number; onChange: (n: number) => void; min?: number; max?: number; label: string }) {
  const set = (n: number) => onChange(Math.max(min, max != null ? Math.min(max, n) : n))
  return (
    <div className="flex items-center gap-3" role="group" aria-label={label}>
      <button type="button" aria-label={`Fewer ${label}`} disabled={value <= min} onClick={() => set(value - 1)}
        className="h-12 w-12 rounded-full bg-[#faf4ee] text-[#8b5a2b] flex items-center justify-center disabled:opacity-40 press"><Minus className="h-5 w-5" /></button>
      <input type="number" inputMode="numeric" min={min} max={max} value={value} aria-label={label}
        onChange={(e) => set(Math.floor(Number(e.target.value)) || 0)}
        onFocus={(e) => e.target.select()}
        className="no-spin h-12 w-20 text-center font-display text-3xl font-bold text-[#3d2b20] bg-transparent outline-none" />
      <button type="button" aria-label={`More ${label}`} disabled={max != null && value >= max} onClick={() => set(value + 1)}
        className="h-12 w-12 rounded-full bg-[#f4e8d8] text-[#8b5a2b] flex items-center justify-center disabled:opacity-40 press"><Plus className="h-5 w-5" /></button>
    </div>
  )
}

export function TraysTab() {
  const inHand = useTrayInHand()
  const batches = useTrayBatches()
  const allocs = useTrayAllocations()
  const undo = useUndoTray()
  const [sheet, setSheet] = useState<'make' | 'give' | null>(null)

  const feed = useMemo(() => {
    const rows = [
      ...(batches.data ?? []).map((b) => ({ kind: 'batch' as const, at: b.created_at, b })),
      ...(allocs.data ?? []).map((a) => ({ kind: 'alloc' as const, at: a.created_at, a })),
    ].sort((x, y) => +new Date(y.at) - +new Date(x.at))
    return rows.reduce<Record<string, typeof rows>>((acc, r) => { (acc[dayLabel(new Date(r.at))] ||= []).push(r); return acc }, {})
  }, [batches.data, allocs.data])

  const err = inHand.error || batches.error || allocs.error
  if (err) return <SetupNotice error={{ message: (err as Error).message, hint: 'tray' }} />
  if (inHand.isLoading || batches.isLoading || allocs.isLoading) return <Spinner />

  const madeToday = (batches.data ?? []).filter((b) => isToday(new Date(b.created_at))).reduce((s, b) => s + b.trays, 0)
  const givenToday = (allocs.data ?? []).filter((a) => isToday(new Date(a.created_at))).reduce((s, a) => s + a.pieces, 0)
  const hand = inHand.data ?? 0

  return (
    <div className="space-y-5">
      <div className="bg-[#3d2b20] text-white rounded-3xl p-5">
        <p className="text-xs uppercase tracking-wider text-white/60 font-semibold">In hand</p>
        <p className="font-display text-4xl font-bold mt-1">{trayLabel(hand)}</p>
        <p className="text-sm text-white/70 mt-1">{hand} pieces · {PPT} per tray</p>
        <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
          <div className="bg-white/10 rounded-xl px-3 py-2"><span className="text-white/60">Made today</span><br /><b>{madeToday} tray{madeToday === 1 ? '' : 's'}</b></div>
          <div className="bg-white/10 rounded-xl px-3 py-2"><span className="text-white/60">Given today</span><br /><b>{trayLabel(givenToday)}</b></div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Button className="h-14 gap-2" onClick={() => setSheet('make')}><ChefHat className="h-5 w-5" />Trays made</Button>
        <Button variant="secondary" className="h-14 gap-2" disabled={hand <= 0} onClick={() => setSheet('give')}><HandCoins className="h-5 w-5" />Give to customer</Button>
      </div>

      {Object.keys(feed).length === 0 ? (
        <p className="text-center text-sm text-gray-400 py-10">No trays logged yet — tap “Trays made” after each bake.</p>
      ) : Object.entries(feed).map(([day, rows]) => (
        <div key={day}>
          <p className="text-xs font-bold text-gray-400 mb-2 px-1">{day}</p>
          <div className="bg-white rounded-2xl border border-[#eadfd4] divide-y divide-gray-50 overflow-hidden">
            {rows.map((r) => r.kind === 'batch'
              ? <BatchRow key={r.b.id} b={r.b} onDelete={async () => { if (await askConfirm('Delete this batch? Ingredients already deducted are not restored.')) undo.mutate({ kind: 'batch', id: r.b.id }) }} />
              : <AllocRow key={r.a.id} a={r.a} onDelete={async () => { if (await askConfirm('Undo this hand-over? The owed amount is removed too.', 'Undo')) undo.mutate({ kind: 'alloc', id: r.a.id }) }} />)}
          </div>
        </div>
      ))}

      <MakeSheet open={sheet === 'make'} onClose={() => setSheet(null)} />
      <GiveSheet open={sheet === 'give'} onClose={() => setSheet(null)} inHand={hand} />
    </div>
  )
}

function BatchRow({ b, onDelete }: { b: TrayBatch; onDelete: () => void }) {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <span className="h-9 w-9 rounded-full bg-green-50 text-green-600 flex items-center justify-center"><ChefHat className="h-4 w-4" /></span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-[#3f3027]">Made {b.trays} tray{b.trays > 1 ? 's' : ''} <span className="font-normal text-gray-400">· {b.trays * b.pieces_per_tray} pcs</span></p>
        <p className="text-xs text-gray-400">{format(new Date(b.created_at), 'h:mm a')}{b.notes ? ` · ${b.notes}` : ''}</p>
      </div>
      <button aria-label="Delete batch" onClick={onDelete} className="p-2.5 text-gray-300 hover:text-red-500"><Trash2 className="h-4 w-4" /></button>
    </div>
  )
}
function AllocRow({ a, onDelete }: { a: TrayAlloc; onDelete: () => void }) {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <span className="h-9 w-9 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center"><HandCoins className="h-4 w-4" /></span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-[#3f3027] truncate">{a.customers?.name ?? 'Customer'} <span className="font-normal text-gray-400">· {trayLabel(a.pieces)}</span></p>
        <p className="text-xs text-gray-400">{format(new Date(a.created_at), 'h:mm a')} · {inr(a.amount)} @ {inr(a.price_per_tray)}/tray{a.outstanding_id ? ' · owed' : ''}</p>
      </div>
      <button aria-label="Undo hand-over" onClick={onDelete} className="p-2.5 text-gray-300 hover:text-red-500"><Trash2 className="h-4 w-4" /></button>
    </div>
  )
}

function MakeSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const log = useLogTrays()
  const { data: recipes = [] } = useRecipes()
  const [trays, setTrays] = useState(1)
  const [recipe, setRecipe] = useState('')
  const [notes, setNotes] = useState('')
  if (!open) return null
  const done = () => { setTrays(1); setRecipe(''); setNotes(''); onClose() }
  return (
    <Sheet open onClose={onClose} title="Trays made">
      <div className="flex flex-col items-center gap-1">
        <Stepper value={trays} min={1} onChange={setTrays} label="trays" />
        <p className="text-sm text-[#84766c]">{trays} tray{trays > 1 ? 's' : ''} = <b>{trays * PPT} pieces</b></p>
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1.5">Deduct ingredients using recipe (optional)</label>
        <select value={recipe} onChange={(e) => setRecipe(e.target.value)} className="h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm">
          <option value="">Don’t deduct</option>
          {recipes.map((r) => <option key={r.id} value={r.id}>{r.emoji} {r.name} × {trays}</option>)}
        </select>
      </div>
      <Input label="Note (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Fudge batch" />
      <Button className="w-full h-12 text-base" disabled={trays < 1 || log.isPending}
        onClick={() => log.mutate({ trays, recipe, notes }, { onSuccess: done })}>Log {trays} tray{trays > 1 ? 's' : ''}</Button>
    </Sheet>
  )
}

function GiveSheet({ open, onClose, inHand }: { open: boolean; onClose: () => void; inHand: number }) {
  const give = useGiveTrays()
  const { data: customers = [] } = useRateCustomers()
  const [cid, setCid] = useState('')
  const [price, setPrice] = useState('')
  const [trays, setTrays] = useState(1)
  const [extra, setExtra] = useState(0)
  const [owed, setOwed] = useState(true)
  const [saveRate, setSaveRate] = useState(false)
  const [notes, setNotes] = useState('')
  if (!open) return null

  const cust = customers.find((c) => c.id === cid)
  const pieces = trays * PPT + extra
  const p = Number(price)
  const amount = trayAmount(pieces, p)
  const rateChanged = !!cust && price !== '' && Number(cust.tray_price ?? -1) !== p
  const tooMany = pieces > inHand
  const valid = !!cid && pieces > 0 && price !== '' && p >= 0 && !tooMany

  const pick = (id: string) => {
    setCid(id)
    const c = customers.find((x) => x.id === id)
    setPrice(c?.tray_price != null ? String(c.tray_price) : '') // load the customer's saved price
    setSaveRate(false)
  }
  const reset = () => { setCid(''); setPrice(''); setTrays(1); setExtra(0); setOwed(true); setSaveRate(false); setNotes(''); onClose() }

  return (
    <Sheet open onClose={onClose} title="Give to customer">
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1.5">Customer</label>
        <select value={cid} onChange={(e) => pick(e.target.value)} className="h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm">
          <option value="">Select customer…</option>
          {customers.map((c) => <option key={c.id} value={c.id}>{c.name}{c.tray_price != null ? ` — ${inr(c.tray_price)}/tray` : ''}</option>)}
        </select>
      </div>
      <Input label="Price per tray (₹)" type="number" inputMode="decimal" min="0" step="any" value={price} onChange={(e) => setPrice(e.target.value)}
        placeholder={cust && cust.tray_price == null ? 'No saved price — enter one' : '0'} />
      {price !== '' && p > 0 && <p className="-mt-2 text-xs text-[#84766c]">≈ {inr(p / PPT)} per piece</p>}

      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col items-center gap-1"><p className="text-xs font-semibold text-gray-500">Trays</p><Stepper value={trays} onChange={setTrays} label="trays" /></div>
        <div className="flex flex-col items-center gap-1"><p className="text-xs font-semibold text-gray-500">Extra pcs</p><Stepper value={extra} onChange={setExtra} max={PPT - 1} label="extra pieces" /></div>
      </div>

      <div className="rounded-2xl bg-[#faf4ee] px-4 py-3 flex items-center justify-between">
        <span className="text-sm text-[#84766c]">{trayLabel(pieces)} · {pieces} pcs</span>
        <span className="font-display text-2xl font-bold text-[#3d2b20]">{inr(amount)}</span>
      </div>
      {tooMany && <p className="text-sm text-[#b4382f]">Only {trayLabel(inHand)} ({inHand} pcs) in hand.</p>}

      <label className="flex items-center gap-3 text-sm text-[#3f3027]">
        <input type="checkbox" checked={owed} onChange={(e) => setOwed(e.target.checked)} className="h-5 w-5 accent-[#8b5a2b]" />
        Add {inr(amount)} to what {cust?.name ?? 'the customer'} owes
      </label>
      {rateChanged && (
        <label className="flex items-center gap-3 text-sm text-[#3f3027]">
          <input type="checkbox" checked={saveRate} onChange={(e) => setSaveRate(e.target.checked)} className="h-5 w-5 accent-[#8b5a2b]" />
          Save {inr(p)}/tray as {cust?.name}’s price
        </label>
      )}
      <Input label="Note (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
      <Button className="w-full h-12 text-base" disabled={!valid || give.isPending}
        onClick={() => give.mutate({ customer: cid, pieces, price: p, owed, saveRate, notes }, { onSuccess: reset })}>
        {give.isPending ? 'Saving…' : owed ? `Give & add ${inr(amount)} to owed` : 'Give'}
      </Button>
    </Sheet>
  )
}
