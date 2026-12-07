import { useMemo, useState } from 'react'
import { Minus, Plus, ChefHat, HandCoins, Trash2, Search, UserPlus, ChevronLeft, PackageMinus, PackagePlus } from 'lucide-react'
import { format, isToday, isYesterday } from 'date-fns'
import toast from 'react-hot-toast'
import { useQueryClient } from '@tanstack/react-query'
import { Sheet } from '@/components/ui/Sheet'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { askConfirm } from '@/components/ui/Confirm'
import { Spinner, SetupNotice } from './StockTab'
import {
  PIECES_PER_TRAY as PPT, trayLabel, inr, money, createCustomer,
  usePiecesInHand, usePieceEntries, usePieceGives, usePriceCustomers, useAddPieces, useGivePieces, useUndoPieces,
  type PieceEntry, type PieceGive, type PriceCustomer,
} from './pieces'

const dayLabel = (d: Date) => (isToday(d) ? 'Today' : isYesterday(d) ? 'Yesterday' : format(d, 'EEE, d MMM'))

function Counter({ value, onChange, max, label }: { value: number; onChange: (n: number) => void; max?: number; label: string }) {
  const set = (n: number) => onChange(Math.max(0, max != null ? Math.min(max, n) : n))
  return (
    <div className="flex items-center justify-center gap-3" role="group" aria-label={label}>
      <button type="button" aria-label="Fewer" disabled={value <= 0} onClick={() => set(value - 1)}
        className="h-14 w-14 rounded-full bg-[#faf4ee] text-[#8b5a2b] flex items-center justify-center disabled:opacity-40 press"><Minus className="h-6 w-6" /></button>
      <input type="number" inputMode="numeric" min={0} value={value || ''} placeholder="0" aria-label={label}
        onChange={(e) => set(Math.floor(Number(e.target.value)) || 0)}
        className="no-spin h-14 w-28 text-center font-display text-5xl font-bold text-[#3d2b20] bg-transparent outline-none" />
      <button type="button" aria-label="More" disabled={max != null && value >= max} onClick={() => set(value + 1)}
        className="h-14 w-14 rounded-full bg-[#f4e8d8] text-[#8b5a2b] flex items-center justify-center disabled:opacity-40 press"><Plus className="h-6 w-6" /></button>
    </div>
  )
}

function Chips({ onAdd, max, value }: { onAdd: (n: number) => void; max?: number; value: number }) {
  return (
    <div className="flex justify-center gap-2 flex-wrap">
      {[1, 5, PPT, PPT * 2].map((n) => (
        <button key={n} type="button" disabled={max != null && value + n > max} onClick={() => onAdd(n)}
          className="press h-10 px-4 rounded-full bg-[#faf4ee] text-[#8b5a2b] text-sm font-semibold disabled:opacity-40">
          +{n}{n === PPT ? ' (1 tray)' : n === PPT * 2 ? ' (2)' : ''}
        </button>
      ))}
    </div>
  )
}

export function PiecesTab() {
  const inHand = usePiecesInHand()
  const entries = usePieceEntries()
  const gives = usePieceGives()
  const undo = useUndoPieces()
  const [sheet, setSheet] = useState<'give' | 'add' | 'remove' | null>(null)

  const feed = useMemo(() => {
    const rows = [
      ...(entries.data ?? []).map((e) => ({ kind: 'entry' as const, at: e.created_at, e })),
      ...(gives.data ?? []).map((g) => ({ kind: 'give' as const, at: g.created_at, g })),
    ].sort((x, y) => +new Date(y.at) - +new Date(x.at))
    return rows.reduce<Record<string, typeof rows>>((acc, r) => { (acc[dayLabel(new Date(r.at))] ||= []).push(r); return acc }, {})
  }, [entries.data, gives.data])

  const err = inHand.error || entries.error || gives.error
  if (err) return <SetupNotice error={{ message: (err as Error).message, hint: 'pieces' }} />
  if (inHand.isLoading || entries.isLoading || gives.isLoading) return <Spinner />

  const hand = inHand.data ?? 0
  const madeToday = (entries.data ?? []).filter((e) => e.pieces > 0 && isToday(new Date(e.created_at))).reduce((s, e) => s + e.pieces, 0)
  const givenToday = (gives.data ?? []).filter((g) => isToday(new Date(g.created_at))).reduce((s, g) => s + g.pieces, 0)

  return (
    <div className="space-y-5">
      <div className="bg-[#3d2b20] text-white rounded-3xl p-5">
        <p className="text-xs uppercase tracking-wider text-white/60 font-semibold">Pieces available</p>
        <p className="font-display text-6xl font-bold mt-1 leading-none">{hand}</p>
        <p className="text-sm text-white/70 mt-2">{hand >= PPT ? `${trayLabel(hand)} · ` : ''}{PPT} pieces per tray</p>
        <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
          <div className="bg-white/10 rounded-xl px-3 py-2"><span className="text-white/60">Made today</span><br /><b>{madeToday} pcs</b></div>
          <div className="bg-white/10 rounded-xl px-3 py-2"><span className="text-white/60">Given today</span><br /><b>{givenToday} pcs</b></div>
        </div>
      </div>

      <Button className="w-full h-14 text-base gap-2" disabled={hand <= 0} onClick={() => setSheet('give')}><HandCoins className="h-5 w-5" />Give to customer</Button>
      {hand <= 0 && <p className="-mt-3 text-center text-xs text-[#84766c]">No pieces yet — make a tray from Recipes, or tap Add pieces.</p>}
      <div className="grid grid-cols-2 gap-3">
        <Button variant="secondary" className="gap-2" onClick={() => setSheet('add')}><PackagePlus className="h-4 w-4" />Add pieces</Button>
        <Button variant="secondary" className="gap-2" disabled={hand <= 0} onClick={() => setSheet('remove')}><PackageMinus className="h-4 w-4" />Remove</Button>
      </div>

      {Object.keys(feed).length === 0 ? (
        <p className="text-center text-sm text-gray-400 py-8">Nothing yet. Pieces appear here when you make trays in Recipes.</p>
      ) : Object.entries(feed).map(([day, rows]) => (
        <div key={day}>
          <p className="text-xs font-bold text-gray-400 mb-2 px-1">{day}</p>
          <div className="bg-white rounded-2xl border border-[#eadfd4] divide-y divide-gray-50 overflow-hidden">
            {rows.map((r) => r.kind === 'entry'
              ? <EntryRow key={r.e.id} e={r.e} onDelete={async () => { if (await askConfirm('Delete this entry? Ingredients already deducted are not restored.')) undo.mutate({ kind: 'entry', id: r.e.id }) }} />
              : <GiveRow key={r.g.id} g={r.g} onDelete={async () => { if (await askConfirm('Undo this hand-over? The owed amount is removed too.', 'Undo')) undo.mutate({ kind: 'give', id: r.g.id }) }} />)}
          </div>
        </div>
      ))}

      <AdjustSheet mode={sheet === 'add' || sheet === 'remove' ? sheet : null} hand={hand} onClose={() => setSheet(null)} />
      <GiveSheet open={sheet === 'give'} hand={hand} recents={gives.data ?? []} onClose={() => setSheet(null)} />
    </div>
  )
}

function EntryRow({ e, onDelete }: { e: PieceEntry; onDelete: () => void }) {
  const add = e.pieces > 0
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <span className={`h-9 w-9 rounded-full flex items-center justify-center ${add ? 'bg-green-50 text-green-600' : 'bg-red-50 text-red-600'}`}>{add ? <ChefHat className="h-4 w-4" /> : <PackageMinus className="h-4 w-4" />}</span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-[#3f3027]">{add ? '+' : '−'}{Math.abs(e.pieces)} pcs <span className="font-normal text-gray-400">{Math.abs(e.pieces) >= PPT ? `· ${trayLabel(Math.abs(e.pieces))}` : ''}</span></p>
        <p className="text-xs text-gray-400 truncate">{format(new Date(e.created_at), 'h:mm a')}{e.notes ? ` · ${e.notes}` : ''}</p>
      </div>
      <button aria-label="Delete entry" onClick={onDelete} className="p-2.5 text-gray-300 hover:text-red-500"><Trash2 className="h-4 w-4" /></button>
    </div>
  )
}
function GiveRow({ g, onDelete }: { g: PieceGive; onDelete: () => void }) {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <span className="h-9 w-9 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center"><HandCoins className="h-4 w-4" /></span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-[#3f3027] truncate">{g.customers?.name ?? 'Customer'} <span className="font-normal text-gray-400">· {g.pieces} pcs</span></p>
        <p className="text-xs text-gray-400">{format(new Date(g.created_at), 'h:mm a')} · {inr(g.amount)} @ {inr(g.price_per_piece)}/pc{g.outstanding_id ? ' · owed' : ''}</p>
      </div>
      <button aria-label="Undo hand-over" onClick={onDelete} className="p-2.5 text-gray-300 hover:text-red-500"><Trash2 className="h-4 w-4" /></button>
    </div>
  )
}

function AdjustSheet({ mode, hand, onClose }: { mode: 'add' | 'remove' | null; hand: number; onClose: () => void }) {
  const add = useAddPieces()
  const [n, setN] = useState(0)
  const [notes, setNotes] = useState('')
  if (!mode) return null
  const adding = mode === 'add'
  const done = () => { setN(0); setNotes(''); onClose() }
  return (
    <Sheet open onClose={onClose} title={adding ? 'Add pieces' : 'Remove pieces'}>
      <Counter value={n} onChange={setN} max={adding ? undefined : hand} label="pieces" />
      <Chips value={n} max={adding ? undefined : hand} onAdd={(k) => setN(n + k)} />
      <p className="text-center text-sm text-[#84766c]">{n > 0 ? <>New total: <b className="text-[#3d2b20]">{adding ? hand + n : hand - n} pcs</b></> : `Now ${hand} pcs`}</p>
      <Input label="Reason (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={adding ? 'e.g. Baked extra' : 'e.g. Damaged / tasting'} />
      <Button className="w-full h-12 text-base" disabled={n < 1 || add.isPending}
        onClick={() => add.mutate({ delta: adding ? n : -n, notes }, { onSuccess: done })}>{adding ? `Add ${n || ''} pcs` : `Remove ${n || ''} pcs`}</Button>
    </Sheet>
  )
}

/** Two quick steps: 1) tap the customer  2) pieces → Give. Price is pre-filled from the customer's saved price. */
function GiveSheet({ open, onClose, hand, recents }: { open: boolean; onClose: () => void; hand: number; recents: PieceGive[] }) {
  const qc = useQueryClient()
  const give = useGivePieces()
  const { data: customers = [], isLoading } = usePriceCustomers(open)
  const [cust, setCust] = useState<PriceCustomer | null>(null)
  const [q, setQ] = useState('')
  const [n, setN] = useState(0)
  const [price, setPrice] = useState('')
  const [owed, setOwed] = useState(true)
  const [savePrice, setSavePrice] = useState(false)
  const [busy, setBusy] = useState(false)

  const list = useMemo(() => {
    const last = new Map<string, number>()
    recents.forEach((g) => { if (!last.has(g.customer_id)) last.set(g.customer_id, +new Date(g.created_at)) })
    const term = q.trim().toLowerCase()
    return customers
      .filter((c) => c.name.toLowerCase().includes(term))
      .sort((a, b) => (last.get(b.id) ?? 0) - (last.get(a.id) ?? 0) || a.name.localeCompare(b.name))
  }, [customers, recents, q])

  if (!open) return null
  const reset = () => { setCust(null); setQ(''); setN(0); setPrice(''); setOwed(true); setSavePrice(false); onClose() }
  const choose = (c: PriceCustomer) => { setCust(c); setPrice(c.piece_price != null ? String(c.piece_price) : ''); setSavePrice(c.piece_price == null) }
  const p = Number(price)
  const total = money(n, p)
  const priceChanged = !!cust && cust.piece_price != null && price !== '' && Number(cust.piece_price) !== p
  const valid = !!cust && n > 0 && n <= hand && price !== '' && p >= 0

  const addNew = async () => {
    setBusy(true)
    try { const c = await createCustomer(q); qc.invalidateQueries({ queryKey: ['pieces', 'customers'] }); qc.invalidateQueries({ queryKey: ['customers'] }); choose(c) }
    catch (e: any) { toast.error(e?.message || 'Could not add customer') }
    finally { setBusy(false) }
  }

  return (
    <Sheet open onClose={reset} title={cust ? 'Give pieces' : 'Who is it for?'}>
      {!cust ? (
        <>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input autoFocus placeholder="Search or type a new name" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {isLoading ? <Spinner /> : (
            <div className="space-y-2 max-h-[48vh] overflow-y-auto -mx-1 px-1">
              {list.map((c) => (
                <button key={c.id} onClick={() => choose(c)} className="press w-full flex items-center justify-between gap-3 rounded-2xl border border-[#eadfd4] bg-white px-4 h-14 text-left">
                  <span className="font-semibold text-[#3f3027] truncate">{c.name}</span>
                  <span className={`text-xs font-semibold shrink-0 ${c.piece_price != null ? 'text-[#8b5a2b]' : 'text-gray-300'}`}>{c.piece_price != null ? `${inr(c.piece_price)}/pc` : 'no price'}</span>
                </button>
              ))}
              {q.trim() && !list.some((c) => c.name.toLowerCase() === q.trim().toLowerCase()) && (
                <button onClick={addNew} disabled={busy} className="press w-full flex items-center gap-2 rounded-2xl border border-dashed border-[#c9a989] px-4 h-14 text-[#8b5a2b] font-semibold">
                  <UserPlus className="h-4 w-4" />Add “{q.trim()}” as new customer
                </button>
              )}
              {list.length === 0 && !q.trim() && <p className="text-center text-sm text-gray-400 py-6">No customers yet — type a name above.</p>}
            </div>
          )}
        </>
      ) : (
        <>
          <button onClick={() => setCust(null)} className="flex items-center gap-1 text-sm font-semibold text-[#84766c] -mt-1"><ChevronLeft className="h-4 w-4" />{cust.name}</button>
          <Counter value={n} onChange={setN} max={hand} label="pieces" />
          <Chips value={n} max={hand} onAdd={(k) => setN(n + k)} />
          <p className="text-center text-xs text-[#84766c]">{n > 0 ? `${trayLabel(n)} · ` : ''}{hand} pcs available</p>

          <div className="flex items-end gap-3">
            <div className="flex-1"><Input label="Price per piece (₹)" type="number" inputMode="decimal" min="0" step="any" value={price} onChange={(e) => setPrice(e.target.value)}
              autoFocus={cust.piece_price == null} placeholder="e.g. 30" /></div>
            <div className="text-right pb-1">
              <p className="text-xs text-[#84766c]">Total</p>
              <p className="font-display text-3xl font-bold text-[#3d2b20] leading-none">{inr(total)}</p>
            </div>
          </div>
          {cust.piece_price == null && <p className="text-xs text-[#84766c]">This price will be saved for {cust.name} next time.</p>}
          {priceChanged && (
            <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={savePrice} onChange={(e) => setSavePrice(e.target.checked)} className="h-5 w-5 accent-[#8b5a2b]" />Use {inr(p)}/pc as {cust.name}’s price from now on</label>
          )}
          <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={owed} onChange={(e) => setOwed(e.target.checked)} className="h-5 w-5 accent-[#8b5a2b]" />Add to what {cust.name} owes</label>
          <Button className="w-full h-14 text-base" disabled={!valid || give.isPending}
            onClick={() => give.mutate({ customer: cust.id, pieces: n, price: p, owed, savePrice }, {
              onSuccess: () => { toast.success(`${n} pcs → ${cust.name}${owed && total > 0 ? ` · ${inr(total)} added to owed` : ''}`); reset() },
            })}>
            {give.isPending ? 'Saving…' : n > 0 ? `Give ${n} pcs${owed && total > 0 ? ` · ${inr(total)}` : ''}` : 'Choose how many'}
          </Button>
        </>
      )}
    </Sheet>
  )
}
