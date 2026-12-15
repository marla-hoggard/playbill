import styles from './radio-group.module.css';

type RadioValue = string | number | boolean | null;

export interface RadioGroupProps<T extends RadioValue> {
  /** Shared by the group's radio inputs, so it must be unique on the page */
  name: string;
  label: string;
  options: readonly { label: string; value: T }[];
  value: T;
  onChange: (value: T) => void;
}

/** A single choice from a few options, shown inline. */
export default function RadioGroup<T extends RadioValue>({
  name,
  label,
  options,
  value,
  onChange,
}: RadioGroupProps<T>) {
  return (
    <fieldset className={styles.radioGroup}>
      <legend className={styles.legend}>{label}</legend>
      {options.map((option) => (
        <label key={option.label} className={styles.option}>
          <input
            type="radio"
            name={name}
            value={String(option.value)}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}
