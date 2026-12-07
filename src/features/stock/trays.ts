import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { supabase } from '@/lib/supabase/client'

const db = supabase as any
export const PIECES_PER_TRAY = 9

export type TrayBatch = { id: string; trays: number; pieces_per_tray: number; notes: string | null; created_at: string; recipe_id: string | null }
export type TrayAlloc = {
  id: string; pieces: number; price_per_tray: number; amount: number; outstanding_id: string | null
  notes: string | null; created_at: string; customer_id: string; customers: { name: string } | null
}
export type RateCustomer = { id: string; name: string; tray_price: number | null }

/** 21 → "2 trays + 3 pcs" */
export function trayLabel(pieces: number) {
  const t = Math.floor(pieces / PIECES_PER_TRAY), p = pieces % PIECES_PER_TRAY
  const parts = [t > 0 && `${t} tray${t > 1 ? 's' : ''}`, p > 0 && `${p} pc${p > 1 ? 's' : ''}`].filter(Boolean)
  return parts.length ? parts.join(' + ') : '0 trays'
}
export const trayAmount = (pieces: number, pricePerTray: number) =>
  Math.round((pieces / PIECES_PER_TRAY) * pricePerTray * 100) / 100
export const inr = (n: number) => '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })

const msg = (e: any) => e?.message || 'Something went wrong'

export const useTrayInHand = () => useQuery({
  queryKey: ['trays', 'in-hand'],
  queryFn: async () => { const { data, error } = await db.rpc('tray_pieces_in_hand'); if (error) throw error; return Number(data) },
})
export const useTrayBatches = () => useQuery({
  queryKey: ['trays', 'batches'],
  queryFn: async () => {
    const { data, error } = await db.from('tray_batches').select('*').order('created_at', { ascending: false }).limit(100)
    if (error) throw error
    return data as TrayBatch[]
  },
})
export const useTrayAllocations = () => useQuery({
  queryKey: ['trays', 'allocations'],
  queryFn: async () => {
    const { data, error } = await db.from('tray_allocations').select('*, customers(name)').order('created_at', { ascending: false }).limit(100)
    if (error) throw error
    return data as TrayAlloc[]
  },
})
export const useRateCustomers = () => useQuery({
  queryKey: ['trays', 'customers'],
  queryFn: async () => {
    const { data, error } = await db.from('customers').select('id, name, tray_price').order('name')
    if (error) throw error
    return data as RateCustomer[]
  },
})

function useRefresh() {
  const qc = useQueryClient()
  return () => ['trays', 'stock-items', 'stock-history', 'customers', 'customer_outstanding',
    'accounts_customer_outstanding', 'dashboard_customer_outstanding', 'notif-dues']
    .forEach((k) => qc.invalidateQueries({ queryKey: [k] }))
}

export function useLogTrays() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: async (v: { trays: number; recipe?: string | null; notes?: string }) => {
      const { error } = await db.rpc('log_tray_batch', { p_trays: v.trays, p_recipe: v.recipe || null, p_notes: v.notes || null })
      if (error) throw error
    },
    onSuccess: (_d, v) => { toast.success(`Logged ${v.trays} tray${v.trays > 1 ? 's' : ''} (${v.trays * PIECES_PER_TRAY} pcs)`); refresh() },
    onError: (e) => toast.error(msg(e)),
  })
}
export function useGiveTrays() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: async (v: { customer: string; pieces: number; price: number; owed: boolean; saveRate: boolean; notes?: string }) => {
      const { error } = await db.rpc('give_trays', {
        p_customer: v.customer, p_pieces: v.pieces, p_price_per_tray: v.price,
        p_add_to_owed: v.owed, p_save_rate: v.saveRate, p_notes: v.notes || null,
      })
      if (error) throw error
    },
    onSuccess: (_d, v) => { toast.success(v.owed ? 'Given and added to owed' : 'Given to customer'); refresh() },
    onError: (e) => toast.error(msg(e)),
  })
}
export function useUndoTray() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: async (v: { kind: 'alloc' | 'batch'; id: string }) => {
      const { error } = v.kind === 'alloc'
        ? await db.rpc('undo_tray_allocation', { p_id: v.id })
        : await db.rpc('delete_tray_batch', { p_id: v.id })
      if (error) throw error
    },
    onSuccess: () => { toast.success('Entry removed'); refresh() },
    onError: (e) => toast.error(msg(e)),
  })
}
