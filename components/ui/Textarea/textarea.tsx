import { clsx } from 'clsx';
import styles from './textarea.module.css';

export interface TextareaProps {
  id: string;
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | null;
  required?: boolean;
  rows?: number;
  autoFocus?: boolean;
}

export default function Textarea({
  id,
  name,
  label,
  value,
  onChange,
  error,
  required = false,
  rows = 4,
  autoFocus = false,
}: TextareaProps) {
  return (
    <div className={styles.textareaGroup}>
      <label className={styles.label} htmlFor={id}>
        {label}
        {required && <span className={styles.requiredIndicator}>*</span>}
      </label>
      <textarea
        id={id}
        name={name}
        className={clsx(styles.textarea, error && styles.textareaError)}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required={required}
        rows={rows}
        autoFocus={autoFocus}
      />
      {error && <span className={styles.errorMessage}>{error}</span>}
    </div>
  );
}
