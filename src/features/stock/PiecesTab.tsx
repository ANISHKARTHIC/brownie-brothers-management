import { useMemo, useState } from 'react'
import { ChefHat, HandCoins, Trash2, Search, UserPlus, ChevronLeft, PackageMinus, PackagePlus, Pencil } from 'lucide-react'
import { format, isToday, isYesterday } from 'date-fns'
import toast from 'react-hot-toast'
import { useQueryClient } from '@tanstack/react-query'
import { Sheet } from '@/components/ui/Sheet'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { askConfirm } from '@/components/ui/Confirm'
import { Spinner, SetupNotice } from './StockTab'
import { Counter, Chips, PieceLines, useGiveLines } from './PieceLines'
import {
  inr, createCustomer, useProducts, usePieceEntries, usePieceGives, usePriceCustomers, useAddPieces, useGivePieces, useUndoPieces, useSetProductPrice,
  type PieceEntry, type PieceGive, type PriceCustomer, type Product,
} from './pieces'

const dayLabel = (d: Date) => (isToday(d) ? 'Today' : isYesterday(d) ? 'Yesterday' : format(d, 'EEE, d MMM'))
const trays = (p: Product) => (p.hand >= p.per_batch ? `${Math.floor(p.hand / p.per_batch)} ${p.yield_label}${Math.floor(p.hand / p.per_batch) > 1 ? 's' : ''}${p.hand % p.per_batch ? ` + ${p.hand % p.per_batch} pcs` : ''}` : '')

export function PiecesTab() {
  const products = useProducts()
  const entries = usePieceEntries()
  const gives = usePieceGives()
  const undo = useUndoPieces()
  const [give, setGive] = useState(false)
  const [adjust, setAdjust] = useState<{ p: Product; mode: 'add' | 'remove' } | null>(null)
  const [priceFor, setPriceFor] = useState<Product | null>(null)

  const feed = useMemo(() => {
    // One row per hand-over (several products in one go are grouped)
    const grouped = new Map<string, PieceGive[]>()
    ;(gives.data ?? []).forEach((g) => grouped.set(g.group_id, [...(grouped.get(g.group_id) ?? []), g]))
    const rows = [
      ...(entries.data ?? []).map((e) => ({ kind: 'entry' as const, at: e.created_at, key: e.id, e })),
      ...[...grouped.values()].map((gs) => ({ kind: 'give' as const, at: gs[0].created_at, key: gs[0].group_id, gs })),
    ].sort((x, y) => +new Date(y.at) - +new Date(x.at))
    return rows.reduce<Record<string, typeof rows>>((acc, r) => { (acc[dayLabel(new Date(r.at))] ||= []).push(r); return acc }, {})
  }, [entries.data, gives.data])

  const err = products.error || entries.error || gives.error
  if (err) return <SetupNotice error={{ message: (err as Error).message, hint: 'pieces' }} />
  if (products.isLoading || entries.isLoading || gives.isLoading) return <Spinner />

  const list = products.data ?? []
  const totalHand = list.reduce((s, p) => s + p.hand, 0)
  const todayMade = (entries.data ?? []).filter((e) => e.pieces > 0 && isToday(new Date(e.created_at))).reduce((s, e) => s + e.pieces, 0)
  const todayGiven = (gives.data ?? []).filter((g) => isToday(new Date(g.created_at))).reduce((s, g) => s + g.pieces, 0)

  if (list.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-[#eadfd4] p-6 text-center space-y-2">
        <p className="font-semibold text-[#3d2b20]">No products sold in pieces yet</p>
        <p className="text-sm text-[#84766c]">Open a recipe (e.g. Fudge Brownie Tray) in the Recipes tab and turn on “Sell in pieces”. Each product then gets its own pieces count and price.</p>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <div className="bg-[#3d2b20] text-white rounded-3xl p-4 flex items-center justify-between">
        <div><p className="text-xs uppercase tracking-wider text-white/60 font-semibold">All pieces available</p><p className="font-display text-4xl font-bold leading-none mt-1">{totalHand}</p></div>
        <div className="text-right text-sm text-white/70"><p>Made today <b className="text-white">{todayMade}</b></p><p>Given today <b className="text-white">{todayGiven}</b></p></div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {list.map((p) => (
          <div key={p.id} className="bg-white rounded-2xl border border-[#eadfd4] p-4 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold text-[#3d2b20] truncate">{p.emoji} {p.name}</p>
              <button onClick={() => setPriceFor(p)} aria-label={`Edit price of ${p.name}`}
                className={`press shrink-0 flex items-center gap-1 text-xs font-semibold rounded-full px-2.5 py-1 ${p.price != null ? 'bg-[#f4e8d8] text-[#8b5a2b]' : 'bg-red-50 text-red-600'}`}>
                {p.price != null ? `${inr(p.price)}/pc` : 'Set price'}<Pencil className="h-3 w-3" />
              </button>
            </div>
            <p className={`font-display text-5xl font-bold mt-2 leading-none ${p.hand === 0 ? 'text-[#b4382f]' : 'text-[#3d2b20]'}`}>{p.hand}<span className="text-sm font-medium text-gray-400 ml-1.5">pcs</span></p>
            <p className="text-xs text-[#84766c] mt-1 h-4">{trays(p)}</p>
            <div className="grid grid-cols-2 gap-2 mt-3">
              <button onClick={() => setAdjust({ p, mode: 'add' })} className="press h-11 rounded-xl bg-[#f4e8d8] text-[#8b5a2b] text-sm font-semibold flex items-center justify-center gap-1.5"><PackagePlus className="h-4 w-4" />Add</button>
              <button disabled={p.hand <= 0} onClick={() => setAdjust({ p, mode: 'remove' })} className="press h-11 rounded-xl bg-[#faf4ee] text-[#8b5a2b] text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40"><PackageMinus className="h-4 w-4" />Remove</button>
            </div>
          </div>
        ))}
      </div>
      <p className="text-xs text-center text-[#84766c] -mt-2">Making a tray in Recipes adds its pieces here automatically.</p>

      <Button className="w-full h-14 text-base gap-2" disabled={totalHand <= 0} onClick={() => setGive(true)}><HandCoins className="h-5 w-5" />Give to customer</Button>

      {Object.keys(feed).length > 0 && Object.entries(feed).map(([day, rows]) => (
        <div key={day}>
          <p className="text-xs font-bold text-gray-400 mb-2 px-1">{day}</p>
          <div className="bg-white rounded-2xl border border-[#eadfd4] divide-y divide-gray-50 overflow-hidden">
            {rows.map((r) => r.kind === 'entry'
              ? <EntryRow key={r.key} e={r.e} onDelete={async () => { if (await askConfirm('Delete this entry? Ingredients already deducted are not restored.')) undo.mutate({ kind: 'entry', id: r.e.id }) }} />
              : <GiveRow key={r.key} gs={r.gs} onDelete={async () => { if (await askConfirm('Undo this hand-over? The owed amount is removed too.', 'Undo')) undo.mutate({ kind: 'give', id: r.gs[0].group_id }) }} />)}
          </div>
        </div>
      ))}

      <AdjustSheet state={adjust} onClose={() => setAdjust(null)} />
      <PriceSheet product={priceFor} onClose={() => setPriceFor(null)} />
      <GiveSheet open={give} recents={gives.data ?? []} onClose={() => setGive(false)} />
    </div>
  )
}

function EntryRow({ e, onDelete }: { e: PieceEntry; onDelete: () => void }) {
  const add = e.pieces > 0
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <span className={`h-9 w-9 rounded-full flex items-center justify-center ${add ? 'bg-green-50 text-green-600' : 'bg-red-50 text-red-600'}`}>{add ? <ChefHat className="h-4 w-4" /> : <PackageMinus className="h-4 w-4" />}</span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-[#3f3027] truncate">{add ? '+' : '−'}{Math.abs(e.pieces)} pcs <span className="font-normal text-gray-400">· {e.stock_recipes ? `${e.stock_recipes.emoji} ${e.stock_recipes.name}` : 'Unassigned'}</span></p>
        <p className="text-xs text-gray-400 truncate">{format(new Date(e.created_at), 'h:mm a')}{e.notes ? ` · ${e.notes}` : ''}</p>
      </div>
      <button aria-label="Delete entry" onClick={onDelete} className="p-2.5 text-gray-300 hover:text-red-500"><Trash2 className="h-4 w-4" /></button>
    </div>
  )
}
function GiveRow({ gs, onDelete }: { gs: PieceGive[]; onDelete: () => void }) {
  const total = gs.reduce((s, g) => s + Number(g.amount), 0)
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <span className="h-9 w-9 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center"><HandCoins className="h-4 w-4" /></span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-[#3f3027] truncate">{gs[0].customers?.name ?? 'Customer'} <span className="font-normal text-gray-400">· {inr(total)}{gs[0].outstanding_id ? ' · owed' : ''}</span></p>
        <p className="text-xs text-gray-400 truncate">{format(new Date(gs[0].created_at), 'h:mm a')} · {gs.map((g) => `${g.pieces} ${g.stock_recipes?.name ?? ''} @ ${inr(g.price_per_piece)}`).join(', ')}</p>
      </div>
      <button aria-label="Undo hand-over" onClick={onDelete} className="p-2.5 text-gray-300 hover:text-red-500"><Trash2 className="h-4 w-4" /></button>
    </div>
  )
}

function AdjustSheet({ state, onClose }: { state: { p: Product; mode: 'add' | 'remove' } | null; onClose: () => void }) {
  const add = useAddPieces()
  const [n, setN] = useState(0)
  const [notes, setNotes] = useState('')
  if (!state) return null
  const { p, mode } = state
  const adding = mode === 'add'
  const max = adding ? undefined : p.hand
  const done = () => { setN(0); setNotes(''); onClose() }
  const steps: [number, string][] = [[1, '+1'], [5, '+5'], [p.per_batch, `+${p.per_batch} (1 ${p.yield_label})`], [p.per_batch * 2, `+${p.per_batch * 2}`]]
  return (
    <Sheet open onClose={onClose} title={`${adding ? 'Add' : 'Remove'} · ${p.emoji} ${p.name}`}>
      <Counter value={n} onChange={setN} max={max} label="pieces" />
      <Chips steps={steps} value={n} max={max} onAdd={(k) => setN(n + k)} />
      <p className="text-center text-sm text-[#84766c]">{n > 0 ? <>New total: <b className="text-[#3d2b20]">{adding ? p.hand + n : p.hand - n} pcs</b></> : `Now ${p.hand} pcs`}</p>
      <Input label="Reason (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={adding ? 'e.g. Baked extra' : 'e.g. Damaged / tasting'} />
      <Button className="w-full h-12 text-base" disabled={n < 1 || add.isPending}
        onClick={() => add.mutate({ recipe: p.id, delta: adding ? n : -n, notes }, { onSuccess: done })}>{adding ? `Add ${n || ''} pcs` : `Remove ${n || ''} pcs`}</Button>
    </Sheet>
  )
}

function PriceSheet({ product, onClose }: { product: Product | null; onClose: () => void }) {
  const set = useSetProductPrice()
  const [v, setV] = useState('')
  const [id, setId] = useState<string | null>(null)
  if (product && product.id !== id) { setId(product.id); setV(product.price != null ? String(product.price) : '') }
  if (!product) return null
  return (
    <Sheet open onClose={onClose} title={`${product.emoji} ${product.name} price`}>
      <Input label="Default price per piece (₹)" type="number" inputMode="decimal" min="0" step="any" autoFocus value={v} onChange={(e) => setV(e.target.value)} />
      <p className="text-xs text-[#84766c]">Used for every customer unless you give one a different price when handing over pieces.</p>
      <Button className="w-full h-12" disabled={v === '' || Number(v) < 0 || set.isPending} onClick={() => set.mutate({ id: product.id, price: Number(v) }, { onSuccess: onClose })}>Save price</Button>
    </Sheet>
  )
}

/** Step 1: tap the customer. Step 2: pieces per product (prices pre-filled) → Give. */
function GiveSheet({ open, onClose, recents }: { open: boolean; onClose: () => void; recents: PieceGive[] }) {
  const qc = useQueryClient()
  const give = useGivePieces()
  const { data: customers = [], isLoading } = usePriceCustomers(open)
  const [cust, setCust] = useState<PriceCustomer | null>(null)
  const [q, setQ] = useState('')
  const [owed, setOwed] = useState(true)
  const [busy, setBusy] = useState(false)
  const g = useGiveLines(cust?.id ?? null)

  const list = useMemo(() => {
    const last = new Map<string, number>()
    recents.forEach((r) => { if (!last.has(r.customer_id)) last.set(r.customer_id, +new Date(r.created_at)) })
    const term = q.trim().toLowerCase()
    return customers.filter((c) => c.name.toLowerCase().includes(term)).sort((a, b) => (last.get(b.id) ?? 0) - (last.get(a.id) ?? 0) || a.name.localeCompare(b.name))
  }, [customers, recents, q])

  if (!open) return null
  const reset = () => { setCust(null); setQ(''); setOwed(true); g.reset(); onClose() }
  const addNew = async () => {
    setBusy(true)
    try { const c = await createCustomer(q); qc.invalidateQueries({ queryKey: ['pieces', 'customers'] }); qc.invalidateQueries({ queryKey: ['customers'] }); setCust(c) }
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
                <button key={c.id} onClick={() => setCust(c)} className="press w-full flex items-center rounded-2xl border border-[#eadfd4] bg-white px-4 h-14 text-left">
                  <span className="font-semibold text-[#3f3027] truncate">{c.name}</span>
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
          <button onClick={() => { setCust(null); g.reset() }} className="flex items-center gap-1 text-sm font-semibold text-[#84766c] -mt-1"><ChevronLeft className="h-4 w-4" />{cust.name}</button>
          <PieceLines g={g} />
          {g.saving && <p className="text-xs text-[#84766c]">Changed prices are remembered for {cust.name}.</p>}
          <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={owed} onChange={(e) => setOwed(e.target.checked)} className="h-5 w-5 accent-[#8b5a2b]" />Add to what {cust.name} owes</label>
          <Button className="w-full h-14 text-base" disabled={!g.valid || give.isPending}
            onClick={() => give.mutate({ customer: cust.id, items: g.items, owed }, {
              onSuccess: () => { toast.success(`${g.pieces} pcs → ${cust.name}${owed && g.total > 0 ? ` · ${inr(g.total)} added to owed` : ''}`); reset() },
            })}>
            {give.isPending ? 'Saving…' : g.valid ? `Give ${g.pieces} pcs · ${inr(g.total)}` : 'Choose pieces'}
          </Button>
        </>
      )}
    </Sheet>
  )
}
