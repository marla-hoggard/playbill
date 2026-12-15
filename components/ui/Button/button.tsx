import { clsx } from 'clsx';
import { Loader2 } from 'lucide-react';
import styles from './button.module.css';

type ButtonVariant = 'primary' | 'secondary' | 'destructive' | 'ghost';
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  ref?: React.Ref<HTMLButtonElement>;
}

export default function Button({
  className,
  children,
  disabled = false,
  variant = 'primary',
  size = 'md',
  loading = false,
  ...props
}: ButtonProps) {
  return (
    <button
      className={clsx(
        styles.button,
        styles[variant],
        styles[size],
        disabled && styles.buttonDisabled,
        loading && styles.buttonLoading,
        className
      )}
      disabled={disabled || loading}
      {...props}
    >
      {loading && <Loader2 className={styles.spinner} size={16} />}
      <span className={clsx(styles.buttonText, loading && styles.buttonTextLoading)}>
        {children}
      </span>
    </button>
  );
}