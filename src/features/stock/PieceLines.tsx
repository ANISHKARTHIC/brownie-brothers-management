import { useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Spinner } from './StockTab'
import { inr, money, useProducts, useCustomerPrices, useGivePieces, type GiveItem } from './pieces'

export function Counter({ value, onChange, max, label, compact }: { value: number; onChange: (n: number) => void; max?: number; label: string; compact?: boolean }) {
  const set = (n: number) => onChange(Math.max(0, max != null ? Math.min(max, n) : n))
  const b = compact ? 'h-10 w-10' : 'h-14 w-14'
  return (
    <div className="flex items-center justify-center gap-2" role="group" aria-label={label}>
      <button type="button" aria-label={`Fewer ${label}`} disabled={value <= 0} onClick={() => set(value - 1)}
        className={`${b} rounded-full bg-[#faf4ee] text-[#8b5a2b] flex items-center justify-center disabled:opacity-40 press`}><Minus className="h-5 w-5" /></button>
      <input type="number" inputMode="numeric" min={0} value={value || ''} placeholder="0" aria-label={label}
        onChange={(e) => set(Math.floor(Number(e.target.value)) || 0)} onFocus={(e) => e.target.select()}
        className={`no-spin text-center font-display font-bold text-[#3d2b20] bg-transparent outline-none ${compact ? 'h-10 w-14 text-2xl' : 'h-14 w-28 text-5xl'}`} />
      <button type="button" aria-label={`More ${label}`} disabled={max != null && value >= max} onClick={() => set(value + 1)}
        className={`${b} rounded-full bg-[#f4e8d8] text-[#8b5a2b] flex items-center justify-center disabled:opacity-40 press`}><Plus className="h-5 w-5" /></button>
    </div>
  )
}

export function Chips({ steps, onAdd, max, value }: { steps: [number, string][]; onAdd: (n: number) => void; max?: number; value: number }) {
  return (
    <div className="flex justify-center gap-2 flex-wrap">
      {steps.map(([n, l]) => (
        <button key={l} type="button" disabled={max != null && value + n > max} onClick={() => onAdd(n)}
          className="press h-9 px-3.5 rounded-full bg-[#faf4ee] text-[#8b5a2b] text-[13px] font-semibold disabled:opacity-40">{l}</button>
      ))}
    </div>
  )
}

/** State for "give pieces of several products to a customer". Price = customer's own price → product price → blank. */
export function useGiveLines(customerId: string | null) {
  const products = useProducts()
  const prices = useCustomerPrices(customerId)
  const [lines, setLines] = useState<Record<string, { pieces: number; price?: string }>>({})
  const list = products.data ?? []
  const base = (id: string) => prices.data?.[id] ?? list.find((p) => p.id === id)?.price ?? null
  const priceOf = (id: string) => lines[id]?.price ?? (base(id) == null ? '' : String(base(id)))
  const items: GiveItem[] = list.filter((p) => (lines[p.id]?.pieces ?? 0) > 0).map((p) => ({
    recipe_id: p.id, pieces: lines[p.id].pieces, price: Number(priceOf(p.id)),
    save: lines[p.id].price !== undefined && lines[p.id].price !== '' && Number(lines[p.id].price) !== (base(p.id) ?? -1),
  }))
  const total = items.reduce((s, i) => s + money(i.pieces, i.price), 0)
  const pieces = items.reduce((s, i) => s + i.pieces, 0)
  const valid = items.length > 0 && items.every((i) => priceOf(i.recipe_id) !== '' && i.price >= 0 && i.pieces <= (list.find((p) => p.id === i.recipe_id)?.hand ?? 0))
  return {
    products, list, lines, items, total, pieces, valid, priceOf, saving: items.some((i) => i.save),
    setPieces: (id: string, n: number) => setLines((l) => ({ ...l, [id]: { ...l[id], pieces: n } })),
    setPrice: (id: string, v: string) => setLines((l) => ({ ...l, [id]: { pieces: l[id]?.pieces ?? 0, price: v } })),
    reset: () => setLines({}),
  }
}
export type GiveLines = ReturnType<typeof useGiveLines>

export function PieceLines({ g }: { g: GiveLines }) {
  if (g.products.isLoading) return <Spinner />
  if (g.list.length === 0) return <p className="text-sm text-center text-[#84766c] py-6">No product is sold in pieces yet. Open a recipe and turn on “Sell in pieces”.</p>
  return (
    <div className="space-y-3">
      {g.list.map((p) => {
        const n = g.lines[p.id]?.pieces ?? 0
        const pr = g.priceOf(p.id)
        return (
          <div key={p.id} className={`rounded-2xl border p-3 space-y-2.5 ${n > 0 ? 'border-[#8b5a2b] bg-[#fffaf4]' : 'border-[#eadfd4] bg-white'} ${p.hand <= 0 ? 'opacity-50' : ''}`}>
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold text-[#3f3027] truncate">{p.emoji} {p.name}</p>
              <p className="text-xs font-semibold text-[#84766c] shrink-0">{p.hand} pcs available</p>
            </div>
            <div className="flex items-center justify-between gap-2">
              <Counter compact value={n} max={p.hand} onChange={(v) => g.setPieces(p.id, v)} label={`${p.name} pieces`} />
              <button type="button" disabled={p.hand <= 0 || n + p.per_batch > p.hand} onClick={() => g.setPieces(p.id, n + p.per_batch)}
                className="press h-9 px-3 rounded-full bg-[#faf4ee] text-[#8b5a2b] text-xs font-semibold disabled:opacity-40">+{p.per_batch}</button>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm text-[#84766c]">₹</span>
              <input type="number" inputMode="decimal" min="0" step="any" value={pr} placeholder="price" aria-label={`${p.name} price per piece`}
                onChange={(e) => g.setPrice(p.id, e.target.value)}
                className={`h-10 w-24 rounded-xl border px-2 text-sm ${pr === '' && n > 0 ? 'border-red-400' : 'border-gray-300'}`} />
              <span className="text-sm text-[#84766c]">per pc</span>
              {n > 0 && pr !== '' && <span className="ml-auto font-display text-lg font-bold text-[#3d2b20]">{inr(money(n, Number(pr)))}</span>}
            </div>
          </div>
        )
      })}
    </div>
  )
}

/** Used inside a customer's "Add entry": pick pieces per product → amount is calculated and added to their dues. */
export function PieceEntryForm({ customerId, customerName, onDone, onCancel, onEditPrices }: { customerId: string; customerName: string; onDone: () => void; onCancel: () => void; onEditPrices?: () => void }) {
  const g = useGiveLines(customerId)
  const give = useGivePieces()
  const [notes, setNotes] = useState('')
  const submit = () => give.mutate({ customer: customerId, items: g.items, owed: true, notes }, { onSuccess: () => { g.reset(); setNotes(''); onDone() } })
  return (
    <div className="space-y-4 my-4">
      <PieceLines g={g} />
      {g.saving && <p className="text-xs text-[#84766c]">Changed prices are remembered for {customerName}.</p>}
      {onEditPrices && <button type="button" onClick={onEditPrices} className="text-xs font-semibold text-[#8b5a2b] underline">Edit {customerName}’s prices</button>}
      <Input label="Note (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Party order" />
      <div className="flex gap-3 pt-1">
        <Button type="button" variant="outline" className="flex-1" onClick={onCancel} disabled={give.isPending}>Cancel</Button>
        <Button type="button" className="flex-1" disabled={!g.valid || give.isPending} onClick={submit}>
          {give.isPending ? 'Saving…' : g.valid ? `Add ${inr(g.total)} to dues` : 'Pick pieces'}
        </Button>
      </div>
    </div>
  )
}
