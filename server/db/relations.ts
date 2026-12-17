import { relations } from 'drizzle-orm';
import {
  users,
  performances,
  people,
  castMembers,
  castCredits,
  seen,
} from './schema';

export const usersRelations = relations(users, ({ many }) => ({
  seen: many(seen),
}));

export const performancesRelations = relations(performances, ({ many }) => ({
  seen: many(seen),
  castMembers: many(castMembers),
}));

export const seenRelations = relations(seen, ({ one }) => ({
  user: one(users, {
    fields: [seen.userId],
    references: [users.id],
  }),
  performance: one(performances, {
    fields: [seen.performanceId],
    references: [performances.id],
  }),
}));

export const peopleRelations = relations(people, ({ many }) => ({
  castMembers: many(castMembers),
}));

export const castMembersRelations = relations(castMembers, ({ one, many }) => ({
  performance: one(performances, {
    fields: [castMembers.performanceId],
    references: [performances.id],
  }),
  person: one(people, {
    fields: [castMembers.personId],
    references: [people.id],
  }),
  castCredits: many(castCredits),
}));

export const castCreditsRelations = relations(castCredits, ({ one }) => ({
  castMember: one(castMembers, {
    fields: [castCredits.castMemberId],
    references: [castMembers.id],
  }),
}));
