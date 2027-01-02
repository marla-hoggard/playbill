import { describe, it, expect } from 'vitest';
import type { PersonMatch } from '@/types/people';
import {
  getDecision,
  getLinkedElsewhere,
  getOpenMatches,
  hasAnswers,
  linkPerson,
  type MatchDecisions,
  rejectPerson,
  renameDecision,
  toPersonFields,
  unlinkPerson,
  unrejectPerson,
} from './match-decisions';

const person = (personId: string): PersonMatch => ({
  personId,
  strength: 'exact',
  appearances: [],
});

describe('match decisions', () => {
  it('should link a person, and undo it without forgetting who was marked as different', () => {
    let decisions = rejectPerson({}, 'Jane Doe', person('sam'));
    decisions = linkPerson(decisions, 'Jane Doe', person('jane'));

    expect(toPersonFields(decisions, 'jane doe')).toEqual({
      personId: 'jane',
      rejectedPersonIds: ['sam'],
    });
    expect(toPersonFields(unlinkPerson(decisions, 'Jane Doe'), 'Jane Doe')).toEqual({
      rejectedPersonIds: ['sam'],
    });
  });

  it('should count a link or a "Not them" as an answer, and nothing else', () => {
    expect(hasAnswers(getDecision({}, 'Jane Doe'))).toBe(false);
    expect(hasAnswers(getDecision(rejectPerson({}, 'Jane Doe', person('sam')), 'Jane Doe'))).toBe(
      true,
    );
    const linked = linkPerson({}, 'Jane Doe', person('jane'));
    expect(hasAnswers(getDecision(linked, 'Jane Doe'))).toBe(true);
    expect(hasAnswers(getDecision(unlinkPerson(linked, 'Jane Doe'), 'Jane Doe'))).toBe(false);
  });

  it('should unlink a person who is then marked as different', () => {
    const decisions = rejectPerson(
      linkPerson({}, 'Jane Doe', person('jane')),
      'Jane Doe',
      person('jane'),
    );

    expect(toPersonFields(decisions, 'Jane Doe')).toEqual({ rejectedPersonIds: ['jane'] });
  });

  it('should take back a "Not them", keeping the other answers', () => {
    let decisions = rejectPerson({}, 'Jane Doe', person('sam'));
    decisions = rejectPerson(decisions, 'Jane Doe', person('pat'));

    expect(toPersonFields(unrejectPerson(decisions, 'Jane Doe', 'sam'), 'Jane Doe')).toEqual({
      rejectedPersonIds: ['pat'],
    });
  });

  it('should save nothing for a name without decisions', () => {
    expect(toPersonFields({}, 'Jane Doe')).toEqual({});
  });

  describe('renameDecision', () => {
    const decisions = linkPerson({}, 'Jane Doh', person('jane'));

    it('should move a decision to the new spelling', () => {
      const renamed = renameDecision(decisions, 'Jane Doh', 'Jane Doe');

      expect(getDecision(renamed, 'Jane Doe').linked?.personId).toBe('jane');
      expect(getDecision(renamed, 'Jane Doh')).toEqual({ rejected: [] });
    });

    it('should keep a decision already made for the new spelling', () => {
      const both = rejectPerson(decisions, 'Jane Doe', person('sam'));

      expect(renameDecision(both, 'Jane Doh', 'Jane Doe')).toEqual({
        'jane doe': { rejected: [person('sam')] },
      });
    });

    it('should change nothing when only the case or spaces change', () => {
      expect(renameDecision(decisions, 'Jane Doh', ' JANE DOH ')).toBe(decisions);
    });

    it('should drop the decision when the name is cleared', () => {
      expect(renameDecision(decisions, 'Jane Doh', '')).toEqual({});
    });
  });

  describe('getOpenMatches', () => {
    const matches = [person('jane'), person('sam'), person('pat')];

    it('should leave out people marked as different, and people linked to another name', () => {
      let decisions: MatchDecisions = rejectPerson({}, 'Jane Doe', person('sam'));
      decisions = linkPerson(decisions, 'Pat Lee', person('pat'));

      const open = getOpenMatches(
        matches,
        getDecision(decisions, 'Jane Doe'),
        getLinkedElsewhere(decisions, 'Jane Doe', ['Jane Doe', 'Pat Lee']),
      );

      expect(open.map(({ personId }) => personId)).toEqual(['jane']);
    });

    it('should offer a person again once the name linked to them is removed', () => {
      const decisions = linkPerson({}, 'Pat Lee', person('pat'));

      expect(getLinkedElsewhere(decisions, 'Jane Doe', ['Jane Doe'])).toEqual(new Set());
    });

    it('should have nothing to ask about once a name is linked', () => {
      const decisions = linkPerson({}, 'Jane Doe', person('jane'));

      expect(getOpenMatches(matches, getDecision(decisions, 'Jane Doe'), new Set())).toEqual([]);
    });
  });
});
