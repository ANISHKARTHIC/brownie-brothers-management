import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { supabase } from '@/lib/supabase/client'

const db = supabase as any
export const PIECES_PER_TRAY = 9

export type PieceEntry = { id: string; pieces: number; notes: string | null; recipe_id: string | null; created_at: string }
export type PieceGive = {
  id: string; pieces: number; price_per_piece: number; amount: number; outstanding_id: string | null
  notes: string | null; created_at: string; customer_id: string; customers: { name: string } | null
}
export type PriceCustomer = { id: string; name: string; piece_price: number | null }

/** 21 → "2 trays + 3 pcs" */
export function trayLabel(pieces: number) {
  const t = Math.floor(pieces / PIECES_PER_TRAY), p = pieces % PIECES_PER_TRAY
  const parts = [t > 0 && `${t} tray${t > 1 ? 's' : ''}`, p > 0 && `${p} pc${p > 1 ? 's' : ''}`].filter(Boolean)
  return parts.length ? parts.join(' + ') : '0 pcs'
}
export const inr = (n: number) => '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })
export const money = (pieces: number, price: number) => Math.round(pieces * price * 100) / 100
const msg = (e: any) => e?.message || 'Something went wrong'

export const usePiecesInHand = () => useQuery({
  queryKey: ['pieces', 'in-hand'],
  queryFn: async () => { const { data, error } = await db.rpc('tray_pieces_in_hand'); if (error) throw error; return Number(data) },
})
export const usePieceEntries = () => useQuery({
  queryKey: ['pieces', 'entries'],
  queryFn: async () => {
    const { data, error } = await db.from('tray_batches').select('id, pieces, notes, recipe_id, created_at').order('created_at', { ascending: false }).limit(100)
    if (error) throw error
    return data as PieceEntry[]
  },
})
export const usePieceGives = () => useQuery({
  queryKey: ['pieces', 'gives'],
  queryFn: async () => {
    const { data, error } = await db.from('tray_allocations').select('id, pieces, price_per_piece, amount, outstanding_id, notes, created_at, customer_id, customers(name)').order('created_at', { ascending: false }).limit(100)
    if (error) throw error
    return data as PieceGive[]
  },
})
export const usePriceCustomers = (enabled = true) => useQuery({
  queryKey: ['pieces', 'customers'],
  enabled,
  queryFn: async () => {
    const { data, error } = await db.from('customers').select('id, name, piece_price').order('name')
    if (error) throw error
    return data as PriceCustomer[]
  },
})

function useRefresh() {
  const qc = useQueryClient()
  return () => ['pieces', 'stock-items', 'stock-history', 'customers', 'customer_outstanding',
    'accounts_customer_outstanding', 'dashboard_customer_outstanding', 'notif-dues']
    .forEach((k) => qc.invalidateQueries({ queryKey: [k] }))
}

export function useAddPieces() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: async (v: { delta: number; notes?: string }) => {
      const { error } = await db.rpc('add_pieces', { p_delta: v.delta, p_notes: v.notes || null })
      if (error) throw error
    },
    onSuccess: (_d, v) => { toast.success(v.delta > 0 ? `Added ${v.delta} pcs` : `Removed ${-v.delta} pcs`); refresh() },
    onError: (e) => toast.error(msg(e)),
  })
}
export function useGivePieces() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: async (v: { customer: string; pieces: number; price: number; owed: boolean; savePrice: boolean }) => {
      const { error } = await db.rpc('give_pieces', {
        p_customer: v.customer, p_pieces: v.pieces, p_price: v.price, p_add_to_owed: v.owed, p_save_price: v.savePrice,
      })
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
export async function createCustomer(name: string): Promise<PriceCustomer> {
  const { data, error } = await db.from('customers').insert({ name: name.trim() }).select('id, name, piece_price').single()
  if (error) throw error
  return data as PriceCustomer
}
