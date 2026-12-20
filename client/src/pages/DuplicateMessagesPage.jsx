import React from 'react';
import { CheckCircle2, CopyX } from 'lucide-react';
import MessageQueueView from '../components/MessageQueueView';
import api, { getErrorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';

export default function DuplicateMessagesPage() {
  const { isAdmin } = useAuth();
  const { pushToast } = useSocket();

  const resolveDuplicate = async (messageId, resolution, reload) => {
    try {
      await api.post(`/messages/${messageId}/resolve-duplicate`, {
        resolution,
        runAI: resolution === 'marked_not_duplicate',
      });
      pushToast({
        title:
          resolution === 'marked_not_duplicate'
            ? 'Cleared & Sent to Approval Queue'
            : 'Confirmed Duplicate',
        severity: resolution === 'marked_not_duplicate' ? 'success' : 'info',
      });
      reload();
    } catch (err) {
      pushToast({ title: 'Resolution failed', body: getErrorMessage(err), severity: 'error' });
    }
  };

  return (
    <MessageQueueView
      title="Duplicate Messages"
      subtitle="Automatically blocked notices matched via Source ID, SHA-256 hash, image dHash, notice number, or cross-channel caption similarity."
      statusFilter="Duplicate"
      emptyMessage="No duplicate messages currently blocked."
      renderRowExtra={(m, reload) =>
        isAdmin ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] px-2.5 py-1 rounded-lg bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300 border border-orange-200 dark:border-orange-800">
              {m.duplicateInfo?.matchType || 'duplicate'} ({Math.round((m.duplicateInfo?.similarityScore || 0) * 100)}%)
            </span>
            <button
              type="button"
              onClick={() => resolveDuplicate(m._id, 'marked_not_duplicate', reload)}
              className="btn-success text-xs"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Not Duplicate → AI Review
            </button>
            {m.duplicateInfo?.reviewResolution !== 'confirmed_duplicate' && (
              <button
                type="button"
                onClick={() => resolveDuplicate(m._id, 'confirmed_duplicate', reload)}
                className="btn-secondary text-xs"
              >
                <CopyX className="w-3.5 h-3.5" /> Confirm Duplicate
              </button>
            )}
          </div>
        ) : null
      }
    />
  );
}
