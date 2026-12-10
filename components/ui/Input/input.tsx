import { clsx } from 'clsx';
import styles from './input.module.css';

export interface InputProps {
  id: string;
  name: string;
  label: string;
  type?: 'text' | 'email' | 'password';
  value: string;
  onChange: (value: string) => void;
  error?: string | null;
  required?: boolean;
  placeholder?: string;
  autoComplete?: string;
  minLength?: number;
  maxLength?: number;
}

export default function Input({
  id,
  name,
  label,
  type = 'text',
  value,
  onChange,
  error,
  required = false,
  placeholder,
  autoComplete,
  minLength,
  maxLength,
}: InputProps) {
  return (
    <div className={styles.inputGroup}>
      <label className={styles.label} htmlFor={id}>
        {label}
        {required && <span className={styles.requiredIndicator}>*</span>}
      </label>
      <input
        id={id}
        name={name}
        type={type}
        className={clsx(styles.input, error && styles.inputError)}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required={required}
        placeholder={placeholder}
        autoComplete={autoComplete}
        minLength={minLength}
        maxLength={maxLength}
      />
      {error && <span className={styles.errorMessage}>{error}</span>}
    </div>
  );
}
