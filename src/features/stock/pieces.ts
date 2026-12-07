import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { supabase } from '@/lib/supabase/client'

const db = supabase as any

export type Product = { id: string; name: string; emoji: string; yield_label: string; per_batch: number; price: number | null; hand: number }
export type PieceEntry = { id: string; pieces: number; notes: string | null; recipe_id: string | null; created_at: string; stock_recipes: { name: string; emoji: string } | null }
export type PieceGive = {
  id: string; group_id: string; pieces: number; price_per_piece: number; amount: number; outstanding_id: string | null
  created_at: string; customer_id: string; customers: { name: string } | null; stock_recipes: { name: string; emoji: string } | null
}
export type PriceCustomer = { id: string; name: string }
export type GiveItem = { recipe_id: string; pieces: number; price: number; save: boolean }

export const inr = (n: number) => '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })
export const money = (pieces: number, price: number) => Math.round(pieces * price * 100) / 100
const msg = (e: any) => e?.message || 'Something went wrong'

/** Products sold in pieces (recipes with "Sell in pieces" on) and how many pieces of each are available. */
export const useProducts = () => useQuery({
  queryKey: ['pieces', 'products'],
  queryFn: async (): Promise<Product[]> => {
    const [r, s] = await Promise.all([
      db.from('stock_recipes').select('id, name, emoji, yield_label, pieces_per_batch, piece_price').eq('track_pieces', true).order('created_at'),
      db.rpc('piece_stock'),
    ])
    if (r.error) throw r.error
    if (s.error) throw s.error
    const hand = new Map<string, number>((s.data ?? []).map((x: any) => [x.recipe_id, Number(x.in_hand)]))
    return (r.data ?? []).map((x: any) => ({
      id: x.id, name: x.name, emoji: x.emoji, yield_label: x.yield_label, per_batch: x.pieces_per_batch,
      price: x.piece_price == null ? null : Number(x.piece_price), hand: hand.get(x.id) ?? 0,
    }))
  },
})
export const usePieceEntries = () => useQuery({
  queryKey: ['pieces', 'entries'],
  queryFn: async () => {
    const { data, error } = await db.from('tray_batches').select('id, pieces, notes, recipe_id, created_at, stock_recipes(name, emoji)').order('created_at', { ascending: false }).limit(100)
    if (error) throw error
    return data as PieceEntry[]
  },
})
export const usePieceGives = () => useQuery({
  queryKey: ['pieces', 'gives'],
  queryFn: async () => {
    const { data, error } = await db.from('tray_allocations').select('id, group_id, pieces, price_per_piece, amount, outstanding_id, created_at, customer_id, customers(name), stock_recipes(name, emoji)').order('created_at', { ascending: false }).limit(200)
    if (error) throw error
    return data as PieceGive[]
  },
})
export const usePriceCustomers = (enabled = true) => useQuery({
  queryKey: ['pieces', 'customers'],
  enabled,
  queryFn: async () => {
    const { data, error } = await db.from('customers').select('id, name').order('name')
    if (error) throw error
    return data as PriceCustomer[]
  },
})
/** This customer's own prices (recipe_id → price), which override the product's default price. */
export const useCustomerPrices = (customerId: string | null) => useQuery({
  queryKey: ['pieces', 'customer-prices', customerId],
  enabled: !!customerId,
  queryFn: async () => {
    const { data, error } = await db.from('customer_piece_prices').select('recipe_id, price').eq('customer_id', customerId)
    if (error) throw error
    return Object.fromEntries((data ?? []).map((x: any) => [x.recipe_id, Number(x.price)])) as Record<string, number>
  },
})

function useRefresh() {
  const qc = useQueryClient()
  return () => ['pieces', 'stock-items', 'stock-history', 'stock-recipes', 'customers', 'customer_outstanding',
    'accounts_customer_outstanding', 'dashboard_customer_outstanding', 'notif-dues']
    .forEach((k) => qc.invalidateQueries({ queryKey: [k] }))
}

export function useAddPieces() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: async (v: { recipe: string; delta: number; notes?: string }) => {
      const { error } = await db.rpc('add_pieces', { p_recipe: v.recipe, p_delta: v.delta, p_notes: v.notes || null })
      if (error) throw error
    },
    onSuccess: (_d, v) => { toast.success(v.delta > 0 ? `Added ${v.delta} pcs` : `Removed ${-v.delta} pcs`); refresh() },
    onError: (e) => toast.error(msg(e)),
  })
}
export function useGivePieces() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: async (v: { customer: string; items: GiveItem[]; owed: boolean; notes?: string }) => {
      const { error } = await db.rpc('give_pieces', { p_customer: v.customer, p_items: v.items, p_add_to_owed: v.owed, p_notes: v.notes || null })
      if (error) throw error
    },
    onSuccess: () => refresh(),
    onError: (e) => toast.error(msg(e)),
  })
}
export function useUndoPieces() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: async (v: { kind: 'give' | 'entry'; id: string }) => {
      const { error } = v.kind === 'give'
        ? await db.rpc('undo_tray_allocation', { p_id: v.id })
        : await db.rpc('delete_tray_batch', { p_id: v.id })
      if (error) throw error
    },
    onSuccess: () => { toast.success('Entry removed'); refresh() },
    onError: (e) => toast.error(msg(e)),
  })
}
export function useSetProductPrice() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: async (v: { id: string; price: number | null }) => {
      const { error } = await db.from('stock_recipes').update({ piece_price: v.price }).eq('id', v.id)
      if (error) throw error
    },
    onSuccess: () => { toast.success('Price saved'); refresh() },
    onError: (e) => toast.error(msg(e)),
  })
}
export async function createCustomer(name: string): Promise<PriceCustomer> {
  const { data, error } = await db.from('customers').insert({ name: name.trim() }).select('id, name').single()
  if (error) throw error
  return data as PriceCustomer
}

/** Save a customer's prices. A number sets/updates their own price; null removes it (back to the product's default). */
export async function saveCustomerPrices(customer: string, prices: Record<string, number | null>) {
  const set = Object.entries(prices).filter(([, v]) => v != null).map(([recipe_id, price]) => ({ customer_id: customer, recipe_id, price, updated_at: new Date().toISOString() }))
  const del = Object.entries(prices).filter(([, v]) => v == null).map(([id]) => id)
  if (set.length) { const { error } = await db.from('customer_piece_prices').upsert(set, { onConflict: 'customer_id,recipe_id' }); if (error) throw error }
  if (del.length) { const { error } = await db.from('customer_piece_prices').delete().eq('customer_id', customer).in('recipe_id', del); if (error) throw error }
}
export function useSaveCustomerPrices(customer: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (prices: Record<string, number | null>) => saveCustomerPrices(customer, prices),
    onSuccess: () => { toast.success('Prices saved'); qc.invalidateQueries({ queryKey: ['pieces', 'customer-prices'] }) },
    onError: (e) => toast.error(msg(e)),
  })
}
/** Total pieces this customer has received, per product. */
export const useCustomerGiven = (customerId: string) => useQuery({
  queryKey: ['pieces', 'customer-given', customerId],
  queryFn: async () => {
    const { data, error } = await db.from('tray_allocations').select('recipe_id, pieces, amount').eq('customer_id', customerId)
    if (error) throw error
    const out: Record<string, { pieces: number; amount: number }> = {}
    ;(data ?? []).forEach((r: any) => { const o = (out[r.recipe_id] ||= { pieces: 0, amount: 0 }); o.pieces += r.pieces; o.amount += Number(r.amount) })
    return out
  },
})
