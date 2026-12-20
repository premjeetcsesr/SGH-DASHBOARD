import React from 'react';
import { Copy, ExternalLink } from 'lucide-react';
import MessageQueueView from '../components/MessageQueueView';
import { useSocket } from '../context/SocketContext';

export default function PendingApprovalsPage() {
  const { pushToast } = useSocket();

  const quickCopy = async (m) => {
    const text = m.finalCaption || m.aiResult?.generatedCaption || m.originalText || '';
    try {
      await navigator.clipboard.writeText(text);
      pushToast({
        title: 'Caption Copied!',
        body: 'Paste directly into your Study Group Hub WhatsApp Channel.',
        severity: 'success',
      });
    } catch {
      pushToast({ title: 'Copy failed', severity: 'error' });
    }
  };

  return (
    <MessageQueueView
      title="Pending Approvals"
      subtitle="Mandatory Admin Approval Gate — Review AI captions, copy & open WhatsApp Channel (Safe Semi-Automation), schedule, reject, or approve & publish."
      statusFilter="Pending Approval,Approved,Failed"
      emptyMessage="All caught up! No notices are currently waiting for admin approval."
      renderRowExtra={(m) => (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => quickCopy(m)}
            className="btn-secondary text-xs py-1.5 px-2.5"
            title="Copy Ready Caption"
          >
            <Copy className="w-3.5 h-3.5" /> Copy
          </button>
          {m.selectedDestination?.channelUrl && (
            <a
              href={m.selectedDestination.channelUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary text-xs py-1.5 px-2.5"
              title={`Open ${m.selectedDestination.name}`}
            >
              <ExternalLink className="w-3.5 h-3.5" /> Channel
            </a>
          )}
        </div>
      )}
    />
  );
}
