import React from 'react';
import MessageQueueView from '../components/MessageQueueView';

export default function DraftMessagesPage() {
  return (
    <MessageQueueView
      title="Draft Messages"
      subtitle="Saved drafts under preparation by Moderators and Admins. Submit to Pending Approvals when ready."
      statusFilter="Draft"
      emptyMessage="No saved draft messages."
    />
  );
}
