'use client';

import { useActionState, startTransition } from 'react';
import ConfirmationModal from '@/components/ui/Modal/confirmation-modal';
import { deletePerformance } from '@/actions/performances';

interface DeletePerformanceModalProps {
  isOpen: boolean;
  onClose: () => void;
  performanceId: string;
  performanceName: string;
}

export function DeletePerformanceModal({
  isOpen,
  onClose,
  performanceId,
  performanceName,
}: DeletePerformanceModalProps) {
  const [deleteState, deleteAction] = useActionState(deletePerformance, {
    message: null,
    fieldErrors: {},
    success: false,
  });

  const handleDelete = () => {
    const formData = new FormData();
    formData.append('id', performanceId);
    startTransition(() => {
      deleteAction(formData);
      onClose();
    });
  };

  return (
    <ConfirmationModal
      isOpen={isOpen}
      onClose={onClose}
      title="Delete Performance?"
      description={`Are you sure you want to delete "${performanceName}"? This action cannot be undone.`}
      confirmText="Delete"
      cancelText="Cancel"
      onConfirm={handleDelete}
      isConfirmLoading={deleteState.message === 'Deleting...'}
      variant="danger"
      size="sm"
    />
  );
}
