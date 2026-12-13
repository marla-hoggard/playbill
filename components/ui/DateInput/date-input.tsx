import { clsx } from 'clsx';
import styles from './date-input.module.css';

export interface DateInputProps {
  id: string;
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | null;
  required?: boolean;
}

export default function DateInput({
  id,
  name,
  label,
  value,
  onChange,
  error,
  required = false,
}: DateInputProps) {
  return (
    <div className={styles.inputGroup}>
      <label className={styles.label} htmlFor={id}>
        {label}
        {required && <span className={styles.requiredIndicator}>*</span>}
      </label>
      <input
        id={id}
        name={name}
        type="date"
        className={clsx(styles.input, error && styles.inputError)}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onDoubleClick={(e) => e.currentTarget.showPicker?.()}
        required={required}
      />
      {error && <span className={styles.errorMessage}>{error}</span>}
    </div>
  );
}
