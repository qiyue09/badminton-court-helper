import React from 'react'
import { useLocation } from 'react-router-dom'
import PickupPage from './pages/PickupPage'
import PlanPage from './pages/PlanPage'
import MigratePage from './pages/MigratePage'
import { Toaster } from 'sonner'
import { SwipeNavigator } from './components/SwipeNavigator'

const pages = [
  { path: '/', component: PickupPage, title: '捡漏' },
  { path: '/plan', component: PlanPage, title: '计划' }
]

export default function App() {
  const location = useLocation()

  // Direct route for migration page
  if (location.pathname === '/migrate') {
    return (
      <div className="flex flex-col h-full max-w-[500px] mx-auto bg-wechat-bg relative overflow-hidden">
        <main className="flex-1 overflow-hidden relative">
          <MigratePage />
        </main>
        <Toaster position="top-center" expand={false} richColors />
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full max-w-[500px] mx-auto bg-wechat-bg relative overflow-hidden">
      {/* Main Content with Swipe Navigation */}
      <main className="flex-1 overflow-hidden relative">
        <SwipeNavigator pages={pages} />
      </main>

      {/* Global Toast */}
      <Toaster position="top-center" expand={false} richColors />
    </div>
  )
}
