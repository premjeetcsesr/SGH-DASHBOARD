import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { AlertTriangle, X } from 'lucide-react';

export default function ConfirmDialog({
  open,
  title = 'Confirm Action',
  description = '',
  confirmLabel = 'Confirm',
  variant = 'primary',
  requireInput = false,
  inputLabel = 'Reason',
  inputPlaceholder = 'Enter reason...',
  loading = false,
  onConfirm,
  onClose,
}) {
  const [inputValue, setInputValue] = useState('');

  useEffect(() => {
    if (!open) setInputValue('');
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="w-full max-w-md glass-card p-6 bg-white dark:bg-slate-900 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-3">
                <div
                  className={`p-2 rounded-xl ${
                    variant === 'danger'
                      ? 'bg-rose-100 text-rose-600 dark:bg-rose-900/40 dark:text-rose-400'
                      : 'bg-sgh-100 text-sgh-600 dark:bg-sgh-900/40 dark:text-sgh-400'
                  }`}
                >
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <h3 className="text-lg font-semibold">{title}</h3>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {description && (
              <p className="text-sm text-slate-600 dark:text-slate-400 mb-4 leading-relaxed">
                {description}
              </p>
            )}

            {requireInput && (
              <div className="mb-4">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  {inputLabel}
                </label>
                <textarea
                  rows={3}
                  className="input-field"
                  placeholder={inputPlaceholder}
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                />
              </div>
            )}

            <div className="flex items-center justify-end gap-2 mt-5">
              <button type="button" className="btn-secondary" onClick={onClose} disabled={loading}>
                Cancel
              </button>
              <button
                type="button"
                className={variant === 'danger' ? 'btn-danger' : 'btn-primary'}
                disabled={loading || (requireInput && !inputValue.trim())}
                onClick={() => onConfirm(inputValue.trim())}
              >
                {loading ? 'Processing...' : confirmLabel}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
