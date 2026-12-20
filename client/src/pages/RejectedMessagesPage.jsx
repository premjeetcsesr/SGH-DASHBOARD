import React from 'react';
import MessageQueueView from '../components/MessageQueueView';

export default function RejectedMessagesPage() {
  return (
    <MessageQueueView
      title="Rejected Messages"
      subtitle="Notices rejected by Admins during review along with recorded rejection reasons."
      statusFilter="Rejected"
      emptyMessage="No rejected messages."
    />
  );
}
