'use client';

import { type ReactNode, useState } from 'react';
import Link from 'next/link';
import { clsx } from 'clsx';
import {
  ExternalLink as ExternalLinkIcon,
  UserCheck as UserCheckIcon,
  Users as UsersIcon,
  X as XIcon,
} from 'lucide-react';
import Badge from '@/components/ui/Badge/badge';
import Button from '@/components/ui/Button/button';
import Disclosure from '@/components/ui/Disclosure/disclosure';
import Headshot from '@/components/ui/Headshot/headshot';
import Modal from '@/components/ui/Modal/modal';
import { BioText } from '@/components/performances/bio-text/bio-text';
import { formatDate, formatRole } from '@/lib/format';
import type { MatchStrength, PersonMatch } from '@/types/people';
import { getOpenMatches, type MatchDecision } from './match-decisions';
import styles from './person-match.module.css';

const STRENGTH_LABELS: Record<MatchStrength, string> = {
  exact: 'Same name',
  loose: 'Same name, apart from accents or punctuation',
  similar: 'Similar name',
};

/** The name a person was billed as most recently, since appearances are most recent first */
const getLatestName = ({ appearances }: PersonMatch) =>
  appearances[0]?.nameAsBilled ?? '';

interface PersonMatchProps {
  /** The name being checked, as it is in the form */
  name: string;
  /** Everyone suggested for the name, including anyone already linked or marked as different */
  matches: PersonMatch[];
  decision: MatchDecision;
  /** People linked to other names in the form, who can't be this one too */
  linkedElsewhere: Set<string>;
  /** This member's own headshot, shown beside the others to compare */
  ownHeadshot?: ReactNode;
  disabled?: boolean;
  /** Makes the button that opens the matches fill the space it's in, for narrow tiles */
  fullWidth?: boolean;
  /** Why an answer couldn't be saved, where each is saved right away while the dialog may be open */
  error?: string | null;
  /** What "Same person" does, when it's saved right away rather than with the form */
  linkNote?: string;
  onLink: (match: PersonMatch) => void;
  /** Leave out where a link is saved right away, so it can't be undone here */
  onUnlink?: () => void;
  onReject: (match: PersonMatch) => void;
  /**
   * Takes back a "Not them" that hasn't been saved. Leave out where each answer is saved right
   * away, so it can't be undone here.
   */
  onUnreject?: (personId: string) => void;
  /** Changes the name in the form, to use the spelling of the person it's linked to */
  onRename?: (name: string) => void;
}

/**
 * Asks whether a name is someone from another show. Shows who it's linked to once the user says
 * so, and otherwise a button that opens the people to compare. In a form, nothing is saved until
 * the form is, so the user can decide in any order, or not at all.
 */
export default function PersonMatchSuggestion({
  name,
  matches,
  decision,
  linkedElsewhere,
  ownHeadshot,
  disabled,
  fullWidth = false,
  error,
  linkNote,
  onLink,
  onUnlink,
  onReject,
  onUnreject,
  onRename,
}: PersonMatchProps) {
  const [isOpen, setIsOpen] = useState(false);
  const open = getOpenMatches(matches, decision, linkedElsewhere);
  const ruledOut = onUnreject ? decision.rejected : [];

  if (decision.linked) {
    const linkedName = getLatestName(decision.linked);
    return (
      <div className={styles.linked}>
        <Badge variant="success" className={styles.linkedBadge}>
          <UserCheckIcon size={12} aria-hidden /> Same person as {linkedName}
        </Badge>
        {onRename && linkedName && linkedName !== name.trim() && (
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={() => onRename(linkedName)}
          >
            Use “{linkedName}”
          </Button>
        )}
        {onUnlink && (
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled}
            aria-label={`Undo linking ${name} to ${linkedName}`}
            onClick={onUnlink}
          >
            Undo
          </Button>
        )}
      </div>
    );
  }
  if (!open.length && !ruledOut.length) return null;

  return (
    <>
      {open.length > 0 && (
        <div className={styles.open}>
          <Button
            variant="secondary"
            size="sm"
            className={clsx(fullWidth && styles.fullWidth)}
            disabled={disabled}
            onClick={() => setIsOpen(true)}
          >
            <span className={styles.openLabel}>
              <UsersIcon size={14} aria-hidden />
              Seen before?
              <span className={styles.viewMatches}>
                View {open.length === 1 ? 'match' : 'matches'}
              </span>
            </span>
          </Button>
        </div>
      )}
      {onUnreject && ruledOut.length > 0 && (
        <ul className={styles.ruledOut}>
          {ruledOut.map((match) => (
            <li key={match.personId}>
              Not {getLatestName(match)}
              <Button
                variant="ghost"
                size="sm"
                disabled={disabled}
                aria-label={`Undo “Not them” for ${getLatestName(match)}`}
                onClick={() => onUnreject(match.personId)}
              >
                Undo
              </Button>
            </li>
          ))}
        </ul>
      )}

      <Modal isOpen={isOpen} onClose={() => setIsOpen(false)} size="xl">
        <div className={styles.dialog}>
          <header className={styles.header}>
            <h2 className={styles.title}>
              Is “{name.trim()}” someone from another show?
            </h2>
            <Button
              variant="ghost"
              size="sm"
              aria-label="Close"
              onClick={() => setIsOpen(false)}
            >
              <XIcon size={18} aria-hidden />
            </Button>
          </header>
          <p className={styles.hint}>
            Compare the headshots, and check any bios for a mention of this
            show. “Not them” stops suggesting that person for {name.trim()}.
            Anyone you don’t answer about is suggested again next time.
            {linkNote && ` ${linkNote}`}
          </p>

          <div className={styles.compare}>
            {ownHeadshot && (
              <figure className={styles.own}>
                {ownHeadshot}
                <figcaption>{name.trim()}, in this show</figcaption>
              </figure>
            )}
            <ul className={styles.candidates}>
              {open.map((match) => (
                <Candidate
                  key={match.personId}
                  match={match}
                  disabled={disabled}
                  onLink={() => {
                    onLink(match);
                    setIsOpen(false);
                  }}
                  onReject={() => {
                    onReject(match);
                    if (open.length === 1) setIsOpen(false);
                  }}
                />
              ))}
            </ul>
          </div>

          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
          <footer className={styles.footer}>
            <Button variant="secondary" onClick={() => setIsOpen(false)}>
              Decide later
            </Button>
          </footer>
        </div>
      </Modal>
    </>
  );
}

interface CandidateProps {
  match: PersonMatch;
  disabled?: boolean;
  onLink: () => void;
  onReject: () => void;
}

/** One suggested person, with every show they're in, to compare their headshots and read their bios */
function Candidate({ match, disabled, onLink, onReject }: CandidateProps) {
  const latestName = getLatestName(match);
  return (
    <li className={styles.candidate}>
      <div className={styles.candidateHeader}>
        <span className={styles.candidateName}>{latestName}</span>
        <span className={styles.strength}>
          {STRENGTH_LABELS[match.strength]}
        </span>
        {match.wasRejected && (
          <Badge variant="warning">You said “Not them” before</Badge>
        )}
        {/* A new tab, so the form and its unsaved changes stay as they are */}
        <Link
          href={`/performers/${match.personId}`}
          target="_blank"
          rel="noopener"
          className={styles.performerLink}
        >
          Performer page <ExternalLinkIcon size={12} aria-hidden />
        </Link>
      </div>
      <ul className={styles.appearances}>
        {match.appearances.map((appearance) => (
          <li key={appearance.id} className={styles.appearance}>
            <Headshot
              name={appearance.nameAsBilled}
              imageUrl={appearance.headshotUrl}
              alt={`${appearance.nameAsBilled} in ${appearance.name}`}
              size="lg"
            />
            <span className={styles.showName}>{appearance.name}</span>
            <span className={styles.detail}>
              {formatDate(appearance.datePerformed)}
            </span>
            {appearance.nameAsBilled !== latestName && (
              <span className={styles.detail}>
                as {appearance.nameAsBilled}
              </span>
            )}
            {appearance.roles.length > 0 && (
              <span className={styles.detail}>
                {appearance.roles.map(formatRole).join(', ')}
              </span>
            )}
          </li>
        ))}
      </ul>
      {match.appearances.map(
        ({ id, name, bio }) =>
          bio && (
            <Disclosure key={id} label={`Bio from ${name}`} open>
              <BioText text={bio} className={styles.bio} />
            </Disclosure>
          ),
      )}
      <div className={styles.actions}>
        <Button size="sm" disabled={disabled} onClick={onLink}>
          Same person
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled}
          onClick={onReject}
        >
          Not them
        </Button>
      </div>
    </li>
  );
}
