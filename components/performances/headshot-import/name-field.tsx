'use client';

import Badge from '@/components/ui/Badge/badge';
import Input from '@/components/ui/Input/input';
import { findByName } from '@/lib/match-names';
import type { PerformanceCastMember } from '@/types/performance';
import styles from './headshot-import.module.css';

interface NameFieldProps {
  id: string;
  name: string;
  label: string;
  value: string;
  castMembers: PerformanceCastMember[];
  error: string | undefined;
  onChange: (name: string) => void;
}

/** A headshot's name, with whether it matches someone already in the cast */
export default function NameField({ castMembers, ...input }: NameFieldProps) {
  const member = findByName(input.value, castMembers);
  return (
    <div className={styles.nameField}>
      <Input {...input} />
      <div className={styles.badges}>
        {castMembers.length > 0 && !member && <Badge variant="warning">New</Badge>}
        {member && !member.headshotUrl && <Badge variant="success">In cast</Badge>}
        {member?.headshotUrl && <Badge variant="warning">Replaces headshot</Badge>}
      </div>
    </div>
  );
}
