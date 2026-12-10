import { clsx } from 'clsx';
import styles from './button.module.css';

export default function Button({
  className,
  children,
  disabled = false,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      className={clsx(styles.button, disabled && styles.buttonDisabled, className)}
      disabled={disabled}
      {...props}
    >
      {children}
    </button>
  );
}
