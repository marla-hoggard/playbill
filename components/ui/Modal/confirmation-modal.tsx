import { type ReactNode } from 'react';
import { clsx } from 'clsx';
import { X as XIcon } from 'lucide-react';
import Modal from '@/components/ui/Modal/modal';
import Button from '@/components/ui/Button/button';
import styles from './confirmation-modal.module.css';

interface ConfirmationModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children?: ReactNode;
  confirmText?: string;
  cancelText?: string;
  onConfirm?: () => void;
  isConfirmLoading?: boolean;
  variant?: 'danger' | 'default';
  size?: 'sm' | 'md' | 'lg';
}

export default function ConfirmationModal({
  isOpen,
  onClose,
  title,
  description,
  children,
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  onConfirm,
  isConfirmLoading = false,
  variant = 'default',
  size = 'md',
}: ConfirmationModalProps) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} size={size}>
      <div className={styles.container}>
        <header className={styles.header}>
          <h2 className={styles.title}>{title}</h2>
          <Button
            className={styles.closeButton}
            onClick={onClose}
            aria-label="Close"
            disabled={isConfirmLoading}
            variant="ghost"
            size="sm"
          >
            <XIcon size={18} />
          </Button>
        </header>
        {description && <p className={styles.description}>{description}</p>}
        {children && <div className={styles.body}>{children}</div>}
        <footer className={styles.footer}>
          <Button
            className={clsx(styles.button, styles.buttonCancel)}
            onClick={onClose}
            disabled={isConfirmLoading}
            variant="secondary"
          >
            {cancelText}
          </Button>
          <Button
            className={clsx(
              styles.button,
              styles.buttonConfirm,
              variant === 'danger' && styles.buttonDanger,
            )}
            onClick={onConfirm}
            disabled={isConfirmLoading}
            variant={variant === 'danger' ? 'destructive' : 'primary'}
            loading={isConfirmLoading}
          >
            {confirmText}
          </Button>
        </footer>
      </div>
    </Modal>
  );
}
