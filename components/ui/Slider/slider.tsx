'use client';

import { useId } from 'react';
import { Minus as MinusIcon, Plus as PlusIcon } from 'lucide-react';
import Button from '@/components/ui/Button/button';
import styles from './slider.module.css';

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  formatValue?: (value: number) => string;
  disabled?: boolean;
}

/** A slider with buttons for moving one step at a time, which is hard to do by dragging */
export default function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  formatValue = String,
  disabled = false,
}: SliderProps) {
  const id = useId();

  const moveBy = (steps: number) => {
    // Rounding avoids results like 0.30000000000000004
    const next = Number(((Math.round(value / step) + steps) * step).toFixed(6));
    onChange(Math.min(Math.max(next, min), max));
  };

  return (
    <div className={styles.slider}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        aria-label={`Decrease ${label.toLowerCase()}`}
        disabled={disabled || value <= min}
        onClick={() => moveBy(-1)}
      >
        <MinusIcon size={16} aria-hidden />
      </Button>
      <input
        id={id}
        className={styles.input}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={formatValue(value)}
        disabled={disabled}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
      <Button
        type="button"
        variant="secondary"
        size="sm"
        aria-label={`Increase ${label.toLowerCase()}`}
        disabled={disabled || value >= max}
        onClick={() => moveBy(1)}
      >
        <PlusIcon size={16} aria-hidden />
      </Button>
      <output htmlFor={id} className={styles.value}>
        {formatValue(value)}
      </output>
    </div>
  );
}
