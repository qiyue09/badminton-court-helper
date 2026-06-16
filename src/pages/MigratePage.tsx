import React, { useState } from 'react'
import { Database, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react'
import { api } from '../lib/api'
import { toast } from 'sonner'

export default function MigratePage() {
  const [migrating, setMigrating] = useState(false)
  const [result, setResult] = useState<{ success: boolean; message: string } | null>(null)

  const handleMigrate = async () => {
    setMigrating(true)
    setResult(null)
    try {
      const res = await api.adminMigrate()
      setResult(res)
      if (res.success) {
        toast.success('迁移成功', { description: res.message })
      } else {
        toast.error('迁移失败', { description: res.message })
      }
    } catch (e: any) {
      const msg = e.message || '未知错误'
      setResult({ success: false, message: msg })
      toast.error('迁移失败', { description: msg })
    } finally {
      setMigrating(false)
    }
  }

  return (
    <div className="flex flex-col h-full bg-wechat-bg overflow-y-auto no-scrollbar pb-6">
      {/* 页面标题 */}
      <div className="px-4 pt-4 pb-2">
        <h1 className="text-page-title text-text-primary">数据库迁移</h1>
      </div>

      {/* 迁移卡片 */}
      <div className="mx-4 mt-4 bg-white rounded-xl shadow-card p-6">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 bg-brand-primary-light rounded-xl flex items-center justify-center">
            <Database size={20} className="text-brand-primary" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-text-primary">添加 xjtu_detail_status 列</h2>
            <p className="text-sm text-text-secondary">为 bookings 表添加 XJTU 订单状态字段</p>
          </div>
        </div>

        <div className="bg-surface-hover rounded-lg p-4 mb-5">
          <code className="text-xs text-text-secondary break-all">
            ALTER TABLE bookings ADD COLUMN xjtu_detail_status INTEGER
          </code>
        </div>

        <button
          onClick={handleMigrate}
          disabled={migrating}
          className="w-full py-3.5 bg-brand-primary text-white rounded-xl font-semibold text-sm shadow-button active:bg-brand-primary-dark active:scale-[0.98] transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
        >
          {migrating ? (
            <>
              <Loader2 size={18} className="animate-spin" />
              <span>迁移中...</span>
            </>
          ) : (
            <>
              <Database size={18} />
              <span>执行迁移</span>
            </>
          )}
        </button>

        {/* 结果展示 */}
        {result && (
          <div className={`mt-5 p-4 rounded-xl flex items-start gap-3 ${
            result.success ? 'bg-green-50' : 'bg-red-50'
          }`}>
            {result.success ? (
              <CheckCircle2 size={20} className="text-green-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle size={20} className="text-red-600 shrink-0 mt-0.5" />
            )}
            <div>
              <p className={`text-sm font-semibold ${
                result.success ? 'text-green-700' : 'text-red-700'
              }`}>
                {result.success ? '迁移完成' : '迁移失败'}
              </p>
              <p className={`text-xs mt-1 ${
                result.success ? 'text-green-600' : 'text-red-600'
              }`}>
                {result.message}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* 说明 */}
      <div className="mx-4 mt-4 bg-white rounded-xl shadow-card p-4">
        <h3 className="text-sm font-semibold text-text-primary mb-2">为什么要迁移？</h3>
        <ul className="text-xs text-text-secondary space-y-1.5 list-disc list-inside">
          <li>xjtu_detail_status 字段用于区分「已预约」(1) 和「已使用」(3) 的场地</li>
          <li>已使用的场地不显示取消按钮，避免误操作</li>
          <li>如果列已存在，系统会提示"无需迁移"</li>
        </ul>
      </div>
    </div>
  )
}
