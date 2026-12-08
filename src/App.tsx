import React from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider, useAuth } from '@/features/auth/AuthContext'
import { PinLock } from '@/features/auth/PinLock'
import { useState } from 'react'
import { Login } from '@/features/auth/Login'
import { AppLayout } from '@/components/layout/AppLayout'
import { Dashboard } from '@/features/dashboard/Dashboard'
import { CustomerList } from '@/features/customers/CustomerList'
import { ProductList } from '@/features/products/ProductList'
import { Stock } from '@/features/stock/Stock'
import { Toaster } from 'react-hot-toast'
import { OrderList } from '@/features/orders/OrderList'
import { OrderForm } from '@/features/orders/OrderForm'
import { OrderDetails } from '@/features/orders/OrderDetails'
import { MoreMenu } from '@/features/settings/MoreMenu'
import { ComingSoon } from '@/components/layout/ComingSoon'
import { PreparationBoard } from '@/features/production/PreparationBoard'
import { Settings } from '@/features/settings/Settings'
import { ProfileSetup } from '@/features/auth/ProfileSetup'
import { Reports } from '@/features/settings/Reports'
import { Accounts } from '@/features/accounts/Accounts'

import { CustomerForm } from '@/features/customers/CustomerForm'
import { CustomerDetails } from '@/features/customers/CustomerDetails'
import { CustomerStatement } from '@/features/customers/CustomerStatement'
import { ProductForm } from '@/features/products/ProductForm'
import { ProductDetails } from '@/features/products/ProductDetails'

import { ConfirmHost } from '@/components/ui/Confirm'
import { ErrorBoundary } from '@/components/layout/ErrorBoundary'

const queryClient = new QueryClient()

// Protected route wrapper
function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { session, profile, isLoading } = useAuth()
  const [isUnlocked, setIsUnlocked] = useState(false)
  
  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#8b5a2b] border-t-transparent"></div>
      </div>
    )
  }
  
  if (!session) {
    return <Navigate to="/login" replace />
  }

  // Force profile completion if missing
  if (!profile || !profile.full_name) {
    return <ProfileSetup onComplete={() => window.location.reload()} />
  }
  
  const pinEnabled = localStorage.getItem('brownie_pin_enabled') === 'true'
  if (pinEnabled && !isUnlocked) {
    return <PinLock onUnlock={() => setIsUnlocked(true)} />
  }
  
  return <>{children}</>
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Toaster
        position="bottom-center"
        containerStyle={{ bottom: 'calc(env(safe-area-inset-bottom) + 84px)' }}
        toastOptions={{
          duration: 3000,
          style: { background: '#3d2b20', color: '#fffdfa', borderRadius: '16px', padding: '12px 16px', fontSize: '14px', fontWeight: 500, boxShadow: '0 10px 30px rgba(61,43,32,0.3)', maxWidth: '92vw' },
          success: { iconTheme: { primary: '#8fbf86', secondary: '#3d2b20' } },
          error: { iconTheme: { primary: '#f0a39b', secondary: '#3d2b20' } },
        }}
      />
      <ConfirmHost />
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<Login />} />
            
            <Route path="/" element={
              <ProtectedRoute>
                <ErrorBoundary>
                  <AppLayout />
                </ErrorBoundary>
              </ProtectedRoute>
            }>
              <Route index element={<Dashboard />} />
              <Route path="orders" element={<OrderList />} />
              <Route path="orders/new" element={<OrderForm />} />
              <Route path="orders/:id" element={<OrderDetails />} />
              <Route path="customers" element={<CustomerList />} />
              <Route path="customers/new" element={<CustomerForm />} />
              <Route path="customers/:id/statement" element={<CustomerStatement />} />
              <Route path="customers/:id" element={<CustomerDetails />} />
              <Route path="products" element={<ProductList />} />
              <Route path="stock" element={<Stock />} />
              <Route path="inventory" element={<Navigate to="/stock" replace />} />
              <Route path="products/new" element={<ProductForm />} />
              <Route path="products/:id" element={<ProductDetails />} />
              <Route path="more" element={<MoreMenu />} />
              
              <Route path="production" element={<PreparationBoard />} />
              <Route path="payments" element={<ComingSoon title="Payments" />} />
              <Route path="deliveries" element={<ComingSoon title="Deliveries" />} />
              <Route path="expenses" element={<ComingSoon title="Expenses" />} />
              <Route path="reports" element={<Reports />} />
              <Route path="staff" element={<ComingSoon title="Staff Management" />} />
              <Route path="accounts" element={<Accounts />} />
              <Route path="settings" element={<Settings />} />

            </Route>
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  )
}
