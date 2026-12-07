import { useEffect, useState } from 'react'
import { Spinner } from './StockTab'
import { Button } from '@/components/ui/Button'
import { inr, useProducts, useCustomerPrices, useSaveCustomerPrices, useCustomerGiven, type Product } from './pieces'

/** Editable price list. Empty field = use the product's default price. */
export function PriceFields({ products, values, onChange }: { products: Product[]; values: Record<string, string>; onChange: (id: string, v: string) => void }) {
  if (products.length === 0) return <p className="text-sm text-[#84766c] py-4">No product is sold in pieces yet. In Stock → Recipes, open a recipe and turn on “Sell in pieces”.</p>
  return (
    <div className="space-y-2.5">
      {products.map((p) => {
        const v = values[p.id] ?? ''
        const custom = v !== '' && Number(v) !== (p.price ?? -1)
        return (
          <div key={p.id} className="flex items-center gap-3 rounded-2xl border border-gray-100 bg-white px-4 py-3">
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-[#3f3027] truncate">{p.emoji} {p.name}</p>
              <p className="text-xs text-[#84766c]">Default {p.price != null ? `${inr(p.price)}/pc` : 'not set'}{custom && <span className="ml-1.5 font-semibold text-[#8b5a2b]">· custom price</span>}</p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-sm text-gray-400">₹</span>
              <input type="number" inputMode="decimal" min="0" step="any" value={v} placeholder={p.price != null ? String(p.price) : '0'}
                aria-label={`${p.name} price per piece`} onChange={(e) => onChange(p.id, e.target.value)}
                className="h-11 w-24 rounded-xl border border-gray-300 px-2 text-right text-sm focus:outline-none focus:ring-2 focus:ring-[#8b5a2b]" />
              <span className="text-xs text-gray-400">/pc</span>
            </div>
          </div>
        )
      })}
    </div>
  )
}

/** "Prices" tab on a customer: set a price per product for this customer + see how much they've taken. */
export function CustomerPrices({ customerId, customerName }: { customerId: string; customerName: string }) {
  const products = useProducts()
  const saved = useCustomerPrices(customerId)
  const given = useCustomerGiven(customerId)
  const save = useSaveCustomerPrices(customerId)
  const [vals, setVals] = useState<Record<string, string>>({})
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    if (saved.data && !loaded) { setVals(Object.fromEntries(Object.entries(saved.data).map(([k, v]) => [k, String(v)]))); setLoaded(true) }
  }, [saved.data, loaded])

  if (products.isLoading || saved.isLoading) return <Spinner />
  const list = products.data ?? []
  const dirty = list.some((p) => (vals[p.id] ?? '') !== (saved.data?.[p.id] != null ? String(saved.data[p.id]) : ''))
  const submit = () => save.mutate(Object.fromEntries(list.map((p) => [p.id, (vals[p.id] ?? '') === '' ? null : Number(vals[p.id])])))

  return (
    <div className="space-y-4">
      <div className="rounded-3xl bg-[#faf4ee] border border-[#eadfd4] p-4">
        <p className="font-bold text-[#3d2b20]">{customerName}’s prices</p>
        <p className="text-xs text-[#84766c] mt-0.5">Set the price per piece for each product. Leave a field empty to use the default price. These prices are filled in automatically whenever you add pieces for this customer.</p>
      </div>
      <PriceFields products={list} values={vals} onChange={(id, v) => setVals((x) => ({ ...x, [id]: v }))} />
      {list.length > 0 && (
        <div className="flex gap-2">
          <Button type="button" variant="outline" className="flex-1" disabled={!dirty} onClick={() => setVals(Object.fromEntries(Object.entries(saved.data ?? {}).map(([k, v]) => [k, String(v)])))}>Discard</Button>
          <Button type="button" className="flex-1" disabled={!dirty || save.isPending} onClick={submit}>{save.isPending ? 'Saving…' : 'Save prices'}</Button>
        </div>
      )}
      {list.some((p) => given.data?.[p.id]) && (
        <div className="rounded-2xl border border-gray-100 bg-white divide-y divide-gray-50">
          <p className="px-4 pt-3 pb-2 text-xs font-bold text-gray-400">TAKEN SO FAR</p>
          {list.filter((p) => given.data?.[p.id]).map((p) => (
            <div key={p.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
              <span className="text-[#3f3027]">{p.emoji} {p.name}</span>
              <span className="text-[#84766c]"><b className="text-[#3d2b20]">{given.data![p.id].pieces} pcs</b> · {inr(given.data![p.id].amount)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
