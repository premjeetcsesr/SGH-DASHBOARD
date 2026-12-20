import React from 'react';
import MessageQueueView from '../components/MessageQueueView';

export default function PublishedMessagesPage() {
  return (
    <MessageQueueView
      title="Published Messages"
      subtitle="Complete audit trail of all approved educational notices delivered to Study Group Hub WhatsApp Channels."
      statusFilter="Published"
      emptyMessage="No messages have been published yet."
    />
  );
}
