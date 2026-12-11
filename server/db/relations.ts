import { relations } from 'drizzle-orm';
import {
  users,
  performances,
  people,
  castCredits,
  seen,
} from './schema';

export const usersRelations = relations(users, ({ many }) => ({
  seen: many(seen),
}));

export const performancesRelations = relations(performances, ({ many }) => ({
  seen: many(seen),
  castCredits: many(castCredits),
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
  castCredits: many(castCredits),
}));

export const castCreditsRelations = relations(castCredits, ({ one }) => ({
  performance: one(performances, {
    fields: [castCredits.performanceId],
    references: [performances.id],
  }),
  person: one(people, {
    fields: [castCredits.personId],
    references: [people.id],
  }),
}));
