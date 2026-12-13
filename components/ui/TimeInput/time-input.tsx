import { useCallback } from 'react';
import styles from './time-input.module.css';

export interface TimeInputProps {
  id: string;
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | null;
  required?: boolean;
}

type Period = 'AM' | 'PM';

const HOURS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const MINUTES = [
  '00', '05', '10', '15', '20', '25', '30', '35', '40', '45',
  '50', '55',
];

function pad(number: number): string {
  return number.toString().padStart(2, '0');
}

/** Converts a 12-hour clock hour and period to a 24-hour hour. */
function to24Hour(hour12: number, period: Period): number {
  if (period === 'AM') {
    return hour12 === 12 ? 0 : hour12;
  }
  return hour12 === 12 ? 12 : hour12 + 12;
}

/** Parses a "HH:mm" 24-hour value into 12-hour hour, minute, and period. */
function parseTime(value: string): { hour12: number; minute: string; period: Period } {
  const [hour24, minute] = value.split(':').map((part) => Number(part));
  const period: Period = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 === 0 || hour24 === 12 ? 12 : hour24 % 12;
  return { hour12, minute: pad(minute), period };
}

export default function TimeInput({
  id,
  name,
  label,
  value,
  onChange,
  error,
  required = false,
}: TimeInputProps) {
  const { hour12, minute, period } = parseTime(value);

  const twentyFourHour = to24Hour(hour12, period);
  const canonicalValue = `${pad(twentyFourHour)}:${minute}`;

  const handleChange = useCallback(
    (nextHour12: number, nextMinute: string, nextPeriod: Period) => {
      const hour24 = to24Hour(nextHour12, nextPeriod);
      onChange(`${pad(hour24)}:${nextMinute}`);
    },
    [onChange],
  );

  return (
    <div className={styles.inputGroup}>
      <label className={styles.label} htmlFor={id}>
        {label}
        {required && <span className={styles.requiredIndicator}>*</span>}
      </label>
      <div className={styles.timeControls}>
        <select
          id={`${id}-hour`}
          name={`${id}-hour`}
          value={hour12}
          onChange={(event) =>
            handleChange(Number(event.target.value), minute, period)
          }
          required={required}
        >
          {HOURS.map((hour) => (
            <option key={hour} value={hour}>
              {hour}
            </option>
          ))}
        </select>
        <span className={styles.separator}>:</span>
        <select
          id={`${id}-minute`}
          name={`${id}-minute`}
          value={minute}
          onChange={(event) =>
            handleChange(hour12, event.target.value, period)
          }
          required={required}
        >
          {MINUTES.map((min) => (
            <option key={min} value={min}>
              {min}
            </option>
          ))}
        </select>
        <select
          id={`${id}-period`}
          name={`${id}-period`}
          value={period}
          onChange={(event) =>
            handleChange(hour12, minute, event.target.value as Period)
          }
          required={required}
        >
          <option value="AM">AM</option>
          <option value="PM">PM</option>
        </select>
      </div>
      <input type="hidden" name={name} value={canonicalValue} />
      {error && <span className={styles.errorMessage}>{error}</span>}
    </div>
  );
}
