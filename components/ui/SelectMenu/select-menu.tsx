import { clsx } from 'clsx';
import styles from './select-menu.module.css';

export interface SelectMenuProps {
  id: string;
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | null;
  required?: boolean;
  children: React.ReactNode;
}

export default function SelectMenu({
  id,
  name,
  label,
  value,
  onChange,
  error,
  required = false,
  children,
}: SelectMenuProps) {
  return (
    <div className={styles.selectGroup}>
      <label className={styles.label} htmlFor={id}>
        {label}
        {required && <span className={styles.requiredIndicator}>*</span>}
      </label>
      <select
        id={id}
        name={name}
        className={clsx(styles.select, error && styles.selectError)}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required={required}
      >
        {children}
      </select>
      {error && <span className={styles.errorMessage}>{error}</span>}
    </div>
  );
}
