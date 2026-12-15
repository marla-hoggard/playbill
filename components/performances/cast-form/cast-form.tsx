'use client';

import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { type CastCreditErrors, setCastList } from '@/actions/cast';
import Button from '@/components/ui/Button/button';
import { useToast } from '@/components/ui/Toast/toast';
import type { PerformanceCastCredit } from '@/types/performance';
import { CastFormRow } from './cast-form-row';
import {
  type CastRow,
  createBlankRow,
  creditFromRow,
  isUnusedRow,
  rowFromCredit,
} from './cast-row';
import styles from './cast-form.module.css';

const EMPTY_CAST_ROW_COUNT = 10;

function getInitialRows(castList: PerformanceCastCredit[]): CastRow[] {
  return castList.length > 0
    ? castList.map(rowFromCredit)
    : Array.from({ length: EMPTY_CAST_ROW_COUNT }, (_, i) =>
        createBlankRow(`blank-${i}`),
      );
}

interface CastFormProps {
  performanceId: string;
  performanceName: string;
  /** Credits in billing order */
  castList: PerformanceCastCredit[];
}

export function CastForm({
  performanceId,
  performanceName,
  castList,
}: CastFormProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [isPending, startTransition] = useTransition();
  const [rows, setRows] = useState(() => getInitialRows(castList));
  const [errorsByRow, setErrorsByRow] = useState<
    Record<string, CastCreditErrors>
  >({});
  const addedRowCount = useRef(0);

  // Next keeps this form's state when the user navigates away, so start over
  // from the saved cast whenever the server sends it again
  const [prevCastList, setPrevCastList] = useState(castList);
  if (castList !== prevCastList) {
    setPrevCastList(castList);
    setRows(getInitialRows(castList));
    setErrorsByRow({});
  }

  const updateRow = (key: string, changes: Partial<CastRow>) => {
    setRows((prev) =>
      prev.map((row) => (row.key === key ? { ...row, ...changes } : row)),
    );
  };

  const moveRow = (index: number, offset: -1 | 1) => {
    setRows((prev) => {
      const next = [...prev];
      const [row] = next.splice(index, 1);
      next.splice(index + offset, 0, row);
      return next;
    });
  };

  const deleteRow = (key: string) => {
    setRows((prev) => prev.filter((row) => row.key !== key));
  };

  const addRow = () => {
    addedRowCount.current += 1;
    const key = `added-${addedRowCount.current}`;
    setRows((prev) => [...prev, createBlankRow(key)]);
  };

  // Uses onSubmit rather than a form action because React resets the form after
  // an action, which visually resets controlled checkboxes and selects on a failed save
  const handleSubmit = (event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const submittedRows = rows.filter((row) => !isUnusedRow(row));

    startTransition(async () => {
      const { message, creditErrors } = await setCastList({
        performanceId,
        castList: submittedRows.map(creditFromRow),
      });
      setErrorsByRow(
        Object.fromEntries(
          creditErrors.map((errors, i) => [submittedRows[i].key, errors]),
        ),
      );
      toast({
        title: 'Could not save cast',
        description: message,
        type: 'error',
      });
    });
  };

  return (
    <form onSubmit={handleSubmit} className={styles.form} noValidate>
      <header>
        <h1 className={styles.title}>Edit Cast</h1>
        <p className={styles.subtitle}>{performanceName}</p>
      </header>

      <ol className={styles.rows}>
        {rows.map((row, index) => (
          <CastFormRow
            key={row.key}
            row={row}
            errors={errorsByRow[row.key]}
            isFirst={index === 0}
            isLast={index === rows.length - 1}
            onChange={(changes) => updateRow(row.key, changes)}
            onMove={(offset) => moveRow(index, offset)}
            onDelete={() => deleteRow(row.key)}
          />
        ))}
      </ol>

      <Button type="button" variant="secondary" onClick={addRow}>
        Add cast member
      </Button>

      <div className={styles.formActions}>
        <Button
          type="button"
          variant="secondary"
          onClick={() => router.push(`/performances/${performanceId}`)}
          disabled={isPending}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={isPending}>
          {isPending ? 'Saving...' : 'Save cast'}
        </Button>
      </div>
    </form>
  );
}
